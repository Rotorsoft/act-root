import { log, SNAP_EVENT } from "@rotorsoft/act";
import type pg from "pg";
import { isolate_tenants } from "./isolation.js";
import {
  date_tenants,
  seed_tenants,
  stream_tenant,
  TENANT_FROZEN,
  TENANT_UNKNOWN,
  TENANTS,
} from "./tenants.js";
import type { Tables } from "./types.js";

const logger = log();

// Creates the store's tables and indexes, and brings the ones an earlier
// version made up to date. Runs inside the caller's transaction.
export async function seed_tables(
  client: pg.PoolClient,
  tables: Tables
): Promise<void> {
  const { schema, table, cell, events, streams, correlated, check } = tables;
  // Serialize concurrent cold boots. IF NOT EXISTS DDL is not
  // race-safe while the objects are first being created — two
  // connections creating the same table simultaneously can trip
  // catalog unique-key errors — so N workers booting an empty
  // schema at once serialize here instead. Transaction-scoped:
  // the lock releases at COMMIT/ROLLBACK, and steady-state
  // re-seeds pass through in microseconds.
  // Two locks, because two different scopes are being guarded. The
  // schema-scoped one covers `CREATE SCHEMA` below: keying only on
  // `schema.table` let stores sharing a schema but using different table
  // names hash to different keys, so their CREATE SCHEMA calls raced the
  // catalog and all but one failed with a duplicate-key error on
  // pg_namespace — `IF NOT EXISTS` is not atomic against a concurrent
  // creator. The table-scoped one keeps the per-table DDL below
  // concurrent across tables in the same schema.
  await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [schema]);
  await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
    `${schema}.${table}`,
  ]);

  // Waiting on an advisory lock processes no catalog invalidations, so a
  // connection that looked the schema up before another worker created
  // it would trust that stale entry and fail CREATE SCHEMA with 23505.
  // Reading pg_namespace takes a relation lock, which refreshes it.
  await client.query("SELECT 1 FROM pg_catalog.pg_namespace LIMIT 1");

  // Create schema
  await client.query(`CREATE SCHEMA IF NOT EXISTS "${schema}";`);

  // What the tables already have. `IF NOT EXISTS` alone isn't enough: the
  // DDL locks its table before it looks, and seed keeps that lock until it
  // commits. A worker that boots while a backup reads the events would
  // wait for the backup, and every commit would wait for the worker.
  const { rows } = await client.query<{ name: string }>(
    `SELECT '"' || table_schema || '"."' || table_name || '".' || column_name AS name
     FROM information_schema.columns WHERE table_schema = $1
     UNION ALL
     SELECT indexname FROM pg_indexes WHERE schemaname = $1`,
    [schema]
  );
  const present = new Set(rows.map(({ name }) => name));
  // Columns that tables made by earlier versions lack.
  const column = async (on: string, name: string, type: string) => {
    if (!present.has(`${on}.${name}`))
      await client.query(
        `ALTER TABLE ${on} ADD COLUMN IF NOT EXISTS ${name} ${type};`
      );
  };
  const index = async (name: string, on: string, kind = "INDEX") => {
    if (!present.has(`${table}_${name}`))
      await client.query(
        `CREATE ${kind} IF NOT EXISTS "${table}_${name}" ON ${on};`
      );
  };

  // Events table
  await client.query(
    `CREATE TABLE IF NOT EXISTS ${events} (
      id serial PRIMARY KEY,
      name text COLLATE pg_catalog."default" NOT NULL,
      data jsonb,
      stream text COLLATE pg_catalog."default" NOT NULL,
      version int NOT NULL,
      created timestamptz NOT NULL DEFAULT now(),
      meta jsonb,
      pii jsonb
    ) TABLESPACE pg_default;`
  );
  // Migration for tables created before pii_isolation.
  // Variable-length encoding skips NULL columns entirely, so events
  // without sensitive declarations pay zero extra bytes on disk.
  await column(events, "pii", `jsonb`);

  // Indexes on events
  await index(
    "stream_ix",
    `${events} (stream COLLATE pg_catalog."default", version)`,
    "UNIQUE INDEX"
  );
  await index("name_ix", `${events} (name COLLATE pg_catalog."default")`);
  await index("created_id_ix", `${events} (created, id)`);
  await index(
    "correlation_ix",
    `${events} ((meta ->> 'correlation') COLLATE pg_catalog."default")`
  );
  // Partial index over snapshot rows only, so the with_snaps "resume
  // at the latest snapshot" floor (MAX(id) WHERE stream=? AND
  // name='__snapshot__') is an O(log) lookup and costs nothing for
  // streams that have no snapshot (the index has no rows for them).
  await index(
    "snapshot_ix",
    `${events} (stream COLLATE pg_catalog."default", id)
    WHERE name = '${SNAP_EVENT}'`
  );
  // The complement of the snapshot index, and the one the drain fetch
  // seeks on: "this stream's non-snapshot events past the watermark".
  // Without it the fetch falls back to the pk and scans forward from the
  // watermark, a tail that grows with the table for a dormant stream.
  // Partial over non-snapshot rows so the two indexes partition the
  // table rather than overlapping.
  await index(
    "stream_id_ix",
    `${events} (stream COLLATE pg_catalog."default", id)
    WHERE name <> '${SNAP_EVENT}'`
  );
  // The tenant in the stream's name, as a column: row-level security keeps
  // Postgres from using an index on an expression, but not on a column.
  if (cell) {
    await column(
      events,
      "tenant",
      `text
         GENERATED ALWAYS AS (${stream_tenant("stream")}) STORED`
    );
    await index("tenant_id_ix", `${events} (tenant, id)`);
  }

  // Streams table
  await client.query(
    `CREATE TABLE IF NOT EXISTS ${streams} (
      stream text COLLATE pg_catalog."default" PRIMARY KEY,
      source text COLLATE pg_catalog."default",
      at int NOT NULL DEFAULT -1,
      retry int NOT NULL DEFAULT -1,
      blocked boolean NOT NULL DEFAULT false,
      error text,
      leased_by text,
      leased_until timestamptz,
      priority int NOT NULL DEFAULT 0,
      lane text NOT NULL DEFAULT 'default',
      deferred_at timestamptz,
      correlated_at int
    ) TABLESPACE pg_default;`
  );
  // Correlate checkpoint, keyed per correlator.
  //
  // Its own relation rather than a reserved subscription: a subscription
  // row is counted by every stream-scoped operator surface
  // (`prioritize`, `reset`, `unblock`, `query_streams`,
  // `blocked_streams`) and would inflate the counts they report.
  //
  // Keyed because correlators that look for different things read the log
  // for different reasons. One row let a worker running partial behaviour
  // inherit another's position, and would let one hold a lease the other
  // needs. The empty key is the shared row a caller with no correlator
  // reads, and the floor a brand-new key inherits.
  await client.query(
    `CREATE TABLE IF NOT EXISTS ${correlated} (
      key text PRIMARY KEY,
      at int NOT NULL DEFAULT -1,
      leased_by text,
      leased_until timestamptz
    ) TABLESPACE pg_default;`
  );
  // Migration from the older single-row shape. Every step is guarded,
  // so a seed against either shape converges on the keyed one and the
  // existing checkpoint survives as the shared row.
  await client.query(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM information_schema.columns
         WHERE table_schema = '${schema}'
           AND table_name = '${table}_correlated'
           AND column_name = 'id'
      ) THEN
        ALTER TABLE ${correlated} ADD COLUMN IF NOT EXISTS key text;
        ALTER TABLE ${correlated} ADD COLUMN IF NOT EXISTS leased_by text;
        ALTER TABLE ${correlated} ADD COLUMN IF NOT EXISTS leased_until timestamptz;
        UPDATE ${correlated} SET key = '' WHERE key IS NULL;
        ALTER TABLE ${correlated}
          DROP CONSTRAINT IF EXISTS ${table}_correlated_singleton;
        ALTER TABLE ${correlated}
          DROP CONSTRAINT IF EXISTS ${table}_correlated_pkey;
        ALTER TABLE ${correlated} DROP COLUMN IF EXISTS id;
        ALTER TABLE ${correlated} ALTER COLUMN key SET NOT NULL;
        ALTER TABLE ${correlated} ADD PRIMARY KEY (key);
      END IF;
    END $$;`);
  await client.query(
    `INSERT INTO ${correlated} (key) VALUES ('') ON CONFLICT (key) DO NOTHING;`
  );

  // Migration for tables created before priority lanes.
  await column(streams, "priority", `int NOT NULL DEFAULT 0`);
  // Migration for tables created before drain lanes.
  await column(streams, "lane", `text NOT NULL DEFAULT 'default'`);
  // Migration for tables created before deferred reactions.
  await column(streams, "deferred_at", `timestamptz`);
  // Migration for tables created before the work set.
  await column(streams, "correlated_at", `int`);
  // Rows that predate the mark get one, at the log's head.
  // `claim` is mark-only now, so a row left at NULL would silently stop
  // being served, and correlate cannot rescue it — its checkpoint is
  // long past those events.
  //
  // This is the one mark the system writes without having resolved an
  // event to the target, and it is deliberately an over-estimate: it
  // says "worth one look", not "there is work here". The first drain
  // pass claims each such stream once, fetches its window, handles
  // whatever is really there, and acks — after which the watermark
  // catches up to the mark and the stream leaves the claimable set with
  // an honest position. One extra cycle per pre-existing subscription,
  // paid once, in exchange for a schema step with no per-row probing.
  //
  // NULL rows created *after* the upgrade (a static target subscribed
  // but not yet correlated) are picked up by the same statement on a
  // later seed, which costs them the same single empty cycle.
  await client.query(
    `UPDATE ${streams}
     SET correlated_at = (SELECT COALESCE(MAX(id), -1) FROM ${events})
     WHERE correlated_at IS NULL;`
  );
  // Migration for tables created before the retry widening.
  // `claim()` increments `retry` on every acquisition and never
  // resets it for a zero-progress `blockOnError: false` stream, so a
  // poison stream marches the counter up without bound. The original
  // `smallint` column overflowed at 32768, throwing "smallint out of
  // range" and killing every claim in the lane. Widen to `int` so PG
  // matches the unbounded SQLite/InMemory adapters, preserving every
  // existing value (smallint ⊂ int). Guarded on the current type so
  // steady-state re-seeds skip the DDL — and its brief ACCESS
  // EXCLUSIVE lock — entirely once the column is already `integer`.
  await client.query(
    `DO $$
     BEGIN
       IF EXISTS (
         SELECT 1 FROM information_schema.columns
         WHERE table_schema = '${schema}'
           AND table_name = '${table}_streams'
           AND column_name = 'retry'
           AND data_type = 'smallint'
       ) THEN
         EXECUTE 'ALTER TABLE ${streams} ALTER COLUMN retry TYPE integer';
       END IF;
     END
     $$;`
  );

  // Migration for tables created before the identifier widening.
  // `stream` / `source` / `name` were `varchar(100)`, while InMemory is
  // unbounded and SQLite uses TEXT. The framework DERIVES identifiers that
  // can exceed the cap — `.autocloses` synthesizes a target of
  // `"__autoclose__:" + stream` (14 chars), so an 87-char stream commits
  // fine and then its subscribe fails. `correlate-cycle` only advances its
  // checkpoint after subscribe succeeds, so that throw pins the checkpoint
  // and stalls EVERY dynamic-resolver reaction app-wide, restart included.
  // `text` and `varchar` are byte-identical in PG storage and indexing, so
  // this costs nothing. Guarded on the current type so steady-state
  // re-seeds skip the DDL and its brief ACCESS EXCLUSIVE lock.
  for (const [name, columns] of [
    [table, ["stream", "name"]],
    [`${table}_streams`, ["stream", "source"]],
  ] as const) {
    for (const column of columns) {
      await client.query(
        `DO $$
         BEGIN
           IF EXISTS (
             SELECT 1 FROM information_schema.columns
             WHERE table_schema = '${schema}'
               AND table_name = '${name}'
               AND column_name = '${column}'
               AND data_type = 'character varying'
           ) THEN
             EXECUTE 'ALTER TABLE "${schema}"."${name}" ALTER COLUMN ${column} TYPE text';
           END IF;
         END
         $$;`
      );
    }
  }

  // Composite index for `claim()` — `(blocked, priority DESC, at)`
  // matches the lagging-frontier ORDER BY exactly so the planner
  // can serve the lag CTE from the index without a sort. The
  // `_streams_fetch_ix` index is dropped because the new one
  // supersedes it (`(blocked, at)` is a prefix of the new key
  // when the planner reads `priority` as fixed).
  await client.query(
    `DROP INDEX IF EXISTS "${schema}"."${table}_streams_fetch_ix"`
  );
  await index("streams_claim_ix", `${streams} (blocked, priority DESC, at)`);
  // Lane filter index.
  await index("streams_lane_ix", `${streams} (lane)`);
  // The correlated set IS the index. `at < correlated_at` is a legal
  // partial-index predicate — immutable, single-row, no cross-row
  // reference — so the index holds only streams with work: `LIMIT` pushes
  // into it, a stream leaves when `ack` advances `at` to `correlated_at`,
  // and re-enters when correlate raises the mark. That makes `claim` an
  // index scan of at most `lagging + leading` rows, independent of how
  // many streams are subscribed.
  await index(
    "streams_correlated_at_ix",
    `${streams} (lane, priority DESC, at)
    WHERE blocked = false AND at < correlated_at`
  );
  // The same set ordered by watermark alone. `claim`'s fairness
  // reserve and its leading frontier both order by `at` with the priority
  // column ignored, which the index above cannot serve — its leading key
  // is `lane`, and `priority` sits between that and `at`. Without this,
  // those two arms fall back to sorting the whole eligible set: 19.9 ms
  // for a claim returning 8 rows at 100k subscriptions, against 2.0 ms
  // with it.
  //
  // It costs a second index entry per `ack`, on a table whose write churn
  // is already the measured pathology — worth it because a claim happens
  // once per cycle and pays tens of milliseconds, while the extra
  // maintenance is tens of microseconds on the same cycle.
  await index(
    "streams_at_ix",
    `${streams} (at)
    WHERE blocked = false AND at < correlated_at`
  );

  if (cell) {
    await seed_tenants(client);
    // Takes the commit lock, then looks. VOLATILE gives each statement
    // inside a new snapshot, so a commit that waited here sees a freeze
    // that finished meanwhile. The commit's own snapshot is older.
    await client.query(
      `CREATE OR REPLACE FUNCTION ${check}(wanted text)
      RETURNS void LANGUAGE plpgsql VOLATILE AS $check$
      DECLARE frozen timestamptz;
      BEGIN
        PERFORM pg_advisory_xact_lock(hashtext('${events}'));
        SELECT o.frozen_at INTO frozen FROM ${TENANTS} o
          WHERE o.tenant = wanted AND o.cell = '${cell}';
        IF NOT FOUND THEN
          RAISE EXCEPTION 'tenant not admitted' USING ERRCODE = '${TENANT_UNKNOWN}';
        ELSIF frozen IS NOT NULL THEN
          RAISE EXCEPTION 'tenant frozen' USING ERRCODE = '${TENANT_FROZEN}';
        END IF;
      END
      $check$;`
    );
    const ignored = await isolate_tenants(client, { ...tables, name: cell });
    if (ignored) logger.warn(ignored);
    await date_tenants(client, { ...tables, name: cell });
  }
}

export async function drop_tables(
  pool: pg.Pool,
  tables: Tables
): Promise<void> {
  const { schema, cell, events, streams, correlated, check, tenant } = tables;
  const tenants = cell
    ? `IF to_regclass('${TENANTS}') IS NOT NULL THEN
          EXECUTE 'DELETE FROM ${TENANTS} WHERE cell = ''${cell}''';
        END IF;
        EXECUTE 'DROP FUNCTION IF EXISTS ${check}(text)';
        EXECUTE 'DROP FUNCTION IF EXISTS ${tenant}() CASCADE';`
    : "";
  await pool.query(
    `
    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM information_schema.schemata
        WHERE schema_name = '${schema}'
      ) THEN
        EXECUTE 'DROP TABLE IF EXISTS ${events}';
        EXECUTE 'DROP TABLE IF EXISTS ${correlated}, ${streams}';
        ${tenants}
        IF '${schema}' <> 'public' THEN
          EXECUTE 'DROP SCHEMA "${schema}" CASCADE';
        END IF;
      END IF;
    END
    $$;
  `
  );
}
