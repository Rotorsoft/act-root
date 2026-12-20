import { type Committed, log, type Schemas } from "@rotorsoft/act";
import type pg from "pg";
import type { Config, Tables } from "./types.js";

const logger = log();

// Rows a query reads per round trip; the client holds one page at a time.
export const QUERY_PAGE_SIZE = 1000;

// PostgreSQL SQLSTATE for `unique_violation` — surfaces when a concurrent
// commit beats us between the version SELECT and the INSERT, hitting the
// unique index on (stream, version). Stable across PG versions per the
// SQL standard. See: https://www.postgresql.org/docs/current/errcodes-appendix.html
export const PG_UNIQUE_VIOLATION = "23505";

// The two SQLSTATEs Postgres raises for a NUL byte (`\u0000`) in a committed
// payload: `22P05` from the jsonb parser (`data` / `meta` / `pii`) and
// `22021` from the UTF-8 decoder (`stream` / `name`, which are text).
//
// A NUL is legal JSON and a legal JS string, so it passes Zod and reaches the
// store, where InMemory and SQLite (TEXT) round-trip it happily and only
// Postgres refuses. The framework does not reject it up front — that would
// mean walking every payload on the framework's hottest path to enforce one
// adapter's storage limit on all three. What is worth doing is not letting
// the driver's message ("unsupported Unicode escape sequence") be the whole
// story, since it names neither the stream nor the event.
export const PG_NUL_BYTE = new Set(["22P05", "22021"]);

// Channel-name prefix for cross-process commit notifications. The
// effective channel is namespaced per `(schema, table)` so two
// PostgresStores pointed at distinct event tables in the same database
// don't cross-talk. PG channel names are case-folded unless quoted; we
// stick to lowercase identifiers so a future `LISTEN act_commit_*` from
// any client (psql, scripts, alternative consumers) matches without
// surprises.
const NOTIFY_CHANNEL_PREFIX = "act_commit";

// PG caps NOTIFY payloads at 8000 bytes — `pg_notify` raises
// "payload string too long" (SQLSTATE 54000) at or above the cap, and
// inside the commit transaction that error would abort the whole INSERT
// batch. `commit()` measures the serialized payload first and skips the
// NOTIFY when it would not fit: listeners fall back to the poll path, so
// delivery degrades to the next poll cycle but the commit never fails.
// See: https://www.postgresql.org/docs/current/sql-notify.html
export const NOTIFY_MAX_PAYLOAD_BYTES = 8000;

// Capped exponential backoff for re-establishing the LISTEN subscription
// after the dedicated client emits `error` (backend restart, failover,
// network drop). Between attempts the store degrades to the poll
// path, so callers never miss events — they just fall back to the next
// drain cycle for cross-process wakeups until the LISTEN client is back.
export const NOTIFY_RECONNECT_BASE_MS = 250;
export const NOTIFY_RECONNECT_MAX_MS = 30_000;

// Keeps a destroyed LISTEN client from re-raising a late socket `error` as an
// uncaught exception. Attached to the dead client through `release(true)` so it
// is never listener-less during the reconnect backoff window.
export const swallow_error = (): void => {};

// Lowercased because an unquoted `LISTEN` folds the name to lowercase while
// `pg_notify` keeps it as given, so an uppercase schema or table would never
// hear its own commits.
export function notify_channel(schema: string, table: string): string {
  return `${NOTIFY_CHANNEL_PREFIX}_${schema}_${table}`.toLowerCase();
}

export function tables_of({ schema, table, cell, notify }: Config): Tables {
  const named = (suffix: string) => `"${schema}"."${table}${suffix}"`;
  return {
    schema,
    table,
    cell,
    events: named(""),
    streams: named("_streams"),
    correlated: named("_correlated"),
    check: named("_check_tenant"),
    tenant: named("_tenant"),
    channel: notify ? notify_channel(schema, table) : undefined,
  };
}

// PG truncates a longer identifier for `LISTEN` and refuses it in
// `pg_notify`, so a longer channel would fail every commit.
export const NOTIFY_CHANNEL_MAX_BYTES = 63;

/**
 * The event columns of a row; `prefix` reads the `t_` tail columns of a
 * `query_stats` row.
 */
export const to_committed = <E extends Schemas>(
  row: Record<string, unknown>,
  prefix = ""
) =>
  ({
    id: row[`${prefix}id`],
    stream: row[`${prefix}stream`],
    version: row[`${prefix}version`],
    name: row[`${prefix}name`],
    data: row[`${prefix}data`],
    created: row[`${prefix}created`],
    meta: row[`${prefix}meta`],
  }) as Committed<E, keyof E>;

// What an event is read with. A cell's table has one more, for its own use.
export const EVENT_COLUMNS =
  "id, name, data, stream, version, created, meta, pii";

// Pools that already have the listener below, so stores sharing one log an
// ended connection once.
const guarded_pools = new WeakSet<pg.Pool>();

const ignore = () => {};

// node-postgres emits `error` on the pool when an idle client's connection
// ends (a server restart, a serverless database scaling to zero, an admin
// terminating the backend). Unheard, Node throws it and the process exits.
// The pool has already dropped that client; the next checkout opens a new
// connection. The listener outlives the store: a shared pool does too.
export const guard_pool = (pool: pg.Pool): pg.Pool => {
  if (!guarded_pools.has(pool)) {
    guarded_pools.add(pool);
    pool.on("error", (err) =>
      logger.error(
        err,
        "act-pg: an idle connection ended; the pool replaces it"
      )
    );
    // The pool stops listening to a client it hands out. What the client was
    // running fails by itself, so there is nothing to add.
    pool.on("acquire", (client) => {
      if (!client.listeners("error").includes(ignore))
        client.on("error", ignore);
    });
  }
  return pool;
};

// One transaction on `client`, which it releases.
export async function transact<T>(
  client: pg.PoolClient,
  work: (client: pg.PoolClient) => Promise<T>
): Promise<T> {
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

// The commit lock, held until the transaction ends; see `commit` for what it
// protects.
export async function lock_log(
  client: pg.PoolClient,
  events: string
): Promise<void> {
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [events]);
}
