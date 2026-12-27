import { randomUUID } from "node:crypto";
import type {
  Append,
  BlockedLease,
  Committed,
  EventMeta,
  Lease,
  Logger,
  NotifyDisposer,
  Query,
  QueryStatsOptions,
  QueryStreams,
  QueryStreamsResult,
  Schema,
  Schemas,
  Store,
  StoreNotification,
  StreamFilter,
  StreamPosition,
  StreamStats,
  SubscribeInput,
  SubscribeResult,
} from "@rotorsoft/act";
import {
  ConcurrencyError,
  log,
  NonRetryableError,
  SNAP_EVENT,
  StoreError,
  tenantOf,
  ValidationError,
} from "@rotorsoft/act";
import {
  checkAppends,
  checkVersion,
  concurrencyError,
  fairSlots,
  seedEvent,
} from "@rotorsoft/act/adapter";
import { DEFAULT_QUERY_STREAMS_LIMIT } from "@rotorsoft/act/types";
import { decrypt, encrypt, makeKeyring } from "@rotorsoft/act-crypto";
import pg from "pg";
import Cursor from "pg-cursor";
import {
  DEFAULT_CONFIG,
  PostgresOptionsSchema,
  SharedPoolOptionsSchema,
  TenantSchema,
} from "./config.js";
import { tenant_pool } from "./isolation.js";
import { Listener } from "./listen.js";
import { event_query, filter_clause, stream_stats } from "./queries.js";
import { drop_tables, seed_tables } from "./schema.js";
import {
  admit_tenant,
  freeze_tenant,
  list_tenants,
  locate_tenant,
  purge_tenant,
  refusal,
  TENANT_FROZEN,
  TENANT_UNKNOWN,
  TENANTS,
  target_tenant,
  tenant_written,
} from "./tenants.js";
import type {
  Cell,
  CellTenant,
  Config,
  PurgeResult,
  Side,
  Tables,
  TenantHome,
} from "./types.js";
import {
  EVENT_COLUMNS,
  guard_pool,
  lock_log,
  NOTIFY_CHANNEL_MAX_BYTES,
  NOTIFY_MAX_PAYLOAD_BYTES,
  PG_NUL_BYTE,
  PG_UNIQUE_VIOLATION,
  QUERY_PAGE_SIZE,
  tables_of,
  transact,
} from "./utils.js";

const logger: Logger = log();

const { Pool } = pg;

/**
 * Production-ready PostgreSQL event store implementation.
 *
 * PostgresStore provides persistent, scalable event storage using PostgreSQL.
 * It implements the full {@link Store} interface with production-grade features:
 *
 * **Features:**
 * - Persistent event storage with ACID guarantees
 * - Optimistic concurrency control via version numbers
 * - Distributed stream processing with leasing
 * - Snapshot support for performance optimization
 * - Connection pooling for scalability
 * - Automatic table and index creation
 *
 * **Database Schema:**
 * - Events table: Stores all committed events
 * - Streams table: Tracks stream metadata and leases
 * - Indexes on stream, version, and timestamps for fast queries
 *
 * @example Basic setup
 * ```typescript
 * import { store } from "@rotorsoft/act";
 * import { PostgresStore } from "@rotorsoft/act-pg";
 *
 * store(new PostgresStore({
 *   host: "localhost",
 *   port: 5432,
 *   database: "myapp",
 *   user: "postgres",
 *   password: "secret"
 * }));
 *
 * const app = act()
 *   .withState(Counter)
 *   .build();
 * ```
 *
 * @example With custom schema and table
 * ```typescript
 * import { PostgresStore } from "@rotorsoft/act-pg";
 *
 * const pgStore = new PostgresStore({
 *   host: process.env.DB_HOST || "localhost",
 *   port: parseInt(process.env.DB_PORT || "5432"),
 *   database: process.env.DB_NAME || "myapp",
 *   user: process.env.DB_USER || "postgres",
 *   password: process.env.DB_PASSWORD,
 *   schema: "events",      // Custom schema
 *   table: "act_events"    // Custom table name
 * });
 *
 * // Initialize tables
 * await pgStore.seed();
 * ```
 *
 * @example Connection pooling configuration
 * ```typescript
 * // PostgresStore uses node-postgres (pg) connection pooling with
 * // opinionated defaults: max 20, connectionTimeoutMillis 10s,
 * // idleTimeoutMillis 30s, statement_timeout 60s. Any pg.PoolConfig
 * // field passed to the constructor overrides the default.
 *
 * const pgStore = new PostgresStore({
 *   host: "db.example.com",
 *   port: 5432,
 *   database: "production",
 *   user: "app_user",
 *   password: process.env.DB_PASSWORD,
 *   max: 40  // lanes × streamLimit + API concurrency + headroom
 * });
 * ```
 *
 * @example Several stores on one pool
 * ```typescript
 * // Stores in one database share its connections. The pool is yours:
 * // set its size and timeouts, and end it after disposing the stores.
 * const pool = new pg.Pool({
 *   connectionString: process.env.DATABASE_URL,
 *   max: 40,
 *   connectionTimeoutMillis: 10_000,
 *   statement_timeout: 60_000,
 * });
 *
 * const us1 = new PostgresStore({ pool, schema: "us1" });
 * const us2 = new PostgresStore({ pool, schema: "us2" });
 * ```
 *
 * @example Querying PostgreSQL directly
 * ```typescript
 * // For advanced queries, you can access pg client
 * const pgStore = new PostgresStore(config);
 * await pgStore.seed();
 *
 * // Use the store's query method for standard queries
 * await pgStore.query(
 *   (event) => console.log(event),
 *   { stream: "user-123", limit: 100 }
 * );
 * ```
 *
 * @see {@link Store} for the interface definition
 * @see {@link InMemoryStore} for development/testing
 * @see {@link store} for injecting stores
 * @see {@link https://node-postgres.com/ | node-postgres documentation}
 *
 * @category Adapters
 */
export class PostgresStore implements Store {
  private _pool: pg.Pool;
  readonly config: Config;
  private readonly _tables: Tables;
  // Rides every NOTIFY payload so this store's own commits never echo back.
  private readonly _by: string = randomUUID();
  private readonly _listener: Listener | undefined;
  /** Present only when `config.notify` is set. See {@link Config.notify}. */
  notify?: (
    handler: (notification: StoreNotification) => void
  ) => Promise<NotifyDisposer>;

  // A stream's key, kept as `pii_encryption` says.
  private readonly _pii_key:
    | ((stream: string) => Promise<Buffer | undefined>)
    | undefined;

  constructor(config: Partial<Config> = {}) {
    // A key set to `undefined` (an unset env var) keeps its default.
    const defined = Object.fromEntries(
      Object.entries(config).filter(([, value]) => value !== undefined)
    );
    const base = {
      ...DEFAULT_CONFIG,
      schema: (defined.cell as string) ?? DEFAULT_CONFIG.schema,
    };
    if (defined.pool === undefined) {
      this.config = { ...base, ...defined } as Config;
      PostgresOptionsSchema.parse(this.config);
      const {
        schema: _,
        table: __,
        pii_encryption: ___,
        cell: ____,
        ...poolConfig
      } = this.config;
      this._pool = guard_pool(new Pool(poolConfig));
    } else {
      const { schema, table, notify } = base;
      this.config = { schema, table, notify, ...defined } as Config;
      this._pool = guard_pool(SharedPoolOptionsSchema.parse(this.config).pool);
    }
    this._tables = tables_of(this.config);
    if (this.config.cell)
      this._pool = tenant_pool(this._pool, this.config.cell);
    const { channel } = this._tables;
    if (channel) {
      if (Buffer.byteLength(channel) > NOTIFY_CHANNEL_MAX_BYTES)
        throw new Error(
          `Notify channel "${channel}" is over ${NOTIFY_CHANNEL_MAX_BYTES} bytes; shorten the schema or table name, or turn notify off`
        );
      const listener = new Listener({
        channel,
        by: this._by,
        connect: () => this._client("notify"),
      });
      this._listener = listener;
      this.notify = (handler) => listener.listen(handler);
    }
    this._pii_key = this.config.pii_encryption
      ? makeKeyring(this.config.pii_encryption)
      : undefined;
  }

  // The `pii` column's text for a write: encrypted when `pii_encryption` is
  // set, JSON either way (an encrypted value casts to a jsonb string), and
  // `null` kept so `forget_pii` semantics hold.
  private async _encode_pii(
    stream: string,
    pii: Readonly<Record<string, unknown>> | null | undefined
  ): Promise<string | null> {
    if (pii == null) return null;
    if (!this._pii_key) return JSON.stringify(pii);
    const key = await this._pii_key(stream);
    if (!key)
      throw new Error(
        `"${stream}" has no encryption key, so its sensitive data can't be written`
      );
    return JSON.stringify(await encrypt(pii, async () => key));
  }

  // Decrypts a row's `pii` in place when it was stored encrypted (a jsonb
  // string). Plaintext rows, including ones written before encryption was
  // enabled, pass through, so mixed-data rollouts read cleanly. A deleted
  // key leaves `null`, as `forget_pii` does.
  private async _decode_pii(row: {
    stream: string;
    pii?: unknown;
  }): Promise<void> {
    if (!this._pii_key || typeof row.pii !== "string") return;
    const key = await this._pii_key(row.stream);
    row.pii = key ? await decrypt(row.pii, async () => key) : null;
  }

  // Each stream's head version, -1 for a stream with no events.
  private async _heads(
    client: pg.PoolClient,
    streams: string[]
  ): Promise<Map<string, number>> {
    const { rows } = await client.query<{ stream: string; version: number }>(
      `SELECT s.stream,
         (SELECT version FROM ${this._tables.events} WHERE stream = s.stream
          ORDER BY version DESC LIMIT 1) AS version
       FROM unnest($1::text[]) AS s(stream)`,
      [streams]
    );
    return new Map(rows.map((r) => [r.stream, r.version ?? -1]));
  }

  // A saturated pool fails here as a {@link StoreError} naming the operation.
  private async _client(operation: string): Promise<pg.PoolClient> {
    try {
      return await this._pool.connect();
    } catch (error) {
      if (error instanceof NonRetryableError) throw error; // names no tenant
      throw new StoreError(operation, { cause: error });
    }
  }

  // One transaction: any failure rolls back and throws a {@link StoreError} naming the operation.
  private async _tx<T>(
    operation: string,
    work: (client: pg.PoolClient) => Promise<T>
  ): Promise<T> {
    const client = await this._client(operation);
    try {
      return await transact(client, work);
    } catch (error) {
      // A tenant refusal already says what it is.
      if (error instanceof NonRetryableError || error instanceof StoreError)
        throw error;
      throw new StoreError(operation, { cause: error });
    }
  }

  private _cell(operation: string): Cell {
    const { cell: name } = this.config;
    if (!name)
      throw new Error(`${operation} needs a store with the "cell" option`);
    return { ...this._tables, name };
  }

  // What `relocate` needs of a store.
  // biome-ignore lint/correctness/noUnusedPrivateClassMembers: `relocate` calls it
  private _side(operation: string): Side {
    return {
      cell: this._cell(operation),
      pool: this._pool,
      client: () => this._client(operation),
      tx: (work) => this._tx(operation, work),
      encode_pii: this._encode_pii.bind(this),
      decode_pii: this._decode_pii.bind(this),
    };
  }

  private _tenant_command<T>(
    operation: string,
    tenant: string,
    work: (client: pg.PoolClient, cell: Cell, tenant: string) => Promise<T>
  ): Promise<T> {
    const cell = this._cell(operation);
    TenantSchema.parse(tenant);
    return this._tx(operation, (client) => work(client, cell, tenant));
  }

  /**
   * Accepts writes for `tenant` from now on, and lets its reactions run again
   * after a {@link freeze}. With `notify`, every machine on this cell is told
   * at once; without it, they resume with the next event their lane reacts
   * to. Repeating it changes nothing. A tenant lives in one cell of a database
   * at a time.
   *
   * @throws NonRetryableError when the tenant lives in another cell
   * @throws ZodError when `tenant` is empty or contains `:`
   */
  async admit(tenant: string): Promise<void> {
    return this._tenant_command("admit", tenant, admit_tenant);
  }

  /**
   * Refuses writes for `tenant` until it is admitted again. Once this
   * resolves, every earlier commit of the tenant has landed and no later one
   * can. Its reactions wait, with their retries, timers and blocks as they
   * are; one that is running may fail once. `forget` still works. Repeating
   * it keeps the first `frozen_at`.
   *
   * @throws NonRetryableError when the tenant isn't admitted
   * @throws ZodError when `tenant` is empty or contains `:`
   */
  async freeze(tenant: string): Promise<void> {
    return this._tenant_command("freeze", tenant, freeze_tenant);
  }

  /**
   * Deletes everything this store holds of a frozen tenant, in one
   * transaction: its events, its subscriptions and its admission. This can't
   * be undone, and its pending reactions never run. The other tenants' commits
   * and reactions carry on meanwhile. Read models are the app's to delete.
   *
   * @throws NonRetryableError when the tenant isn't admitted and frozen
   * @throws StoreError while one of its reactions is running; try again
   * @throws ZodError when `tenant` is empty or contains `:`
   */
  async purge(tenant: string): Promise<PurgeResult> {
    return this._tenant_command("purge", tenant, purge_tenant);
  }

  /** Every tenant this cell has admitted, by name. */
  async tenants(): Promise<CellTenant[]> {
    return list_tenants(this._pool, this._cell("tenants"));
  }

  /**
   * The cell `tenant` lives in, whichever cell of this database you ask, or
   * `undefined` when none has admitted it. Ask on every request: a remembered
   * answer would outlive a move. `frozen_at` is set while it can't write.
   */
  async locate(tenant: string): Promise<TenantHome | undefined> {
    this._cell("locate");
    return locate_tenant(this._pool, tenant);
  }

  async dispose() {
    await this._listener?.stop();
    // A shared pool is the caller's to end.
    if (!this.config.pool) await this._pool.end();
  }

  async seed() {
    const client = await this._client("seed");
    try {
      await client.query("BEGIN");
      await seed_tables(client, this._tables);
      await client.query("COMMIT");
      logger.info(
        `Seeded schema "${this.config.schema}" with table "${this.config.table}"`
      );
    } catch (error) {
      await client.query("ROLLBACK");
      logger.error(error);
      throw error;
    } finally {
      client.release();
    }
  }

  async drop() {
    await drop_tables(this._pool, this._tables);
  }

  async query<E extends Schemas>(
    callback: (event: Committed<E, keyof E>) => void,
    query?: Query
  ) {
    const emit = async (row: Committed<E, keyof E>) => {
      if (query?.with_pii === false) {
        // The caller declined the payload, so never decrypt it — an
        // unreadable row cannot fail a read that did not ask for it. `null`
        // rather than the stored ciphertext: `pii_gate` treats any non-null
        // `pii` as discloseable and would merge base64 into `data`.
        (row as { pii: unknown }).pii = null;
      } else await this._decode_pii(row);
      await Promise.resolve(callback(row));
    };
    // Every read hands the client one batch of QUERY_PAGE_SIZE rows at a time,
    // however long the result. A read of one stream (a load) pages by id on
    // the stream's index, one round trip for most loads; any other read
    // streams through a cursor, since a per-page LIMIT on a filter lets the
    // planner walk the pk from the start of the log.
    if (!(query?.stream_exact && query.stream))
      return this._query_cursor(emit, query ?? {});
    // Each page resumes past the last id read, and the pages after the first
    // stop at the head read before any callback runs, so rows committed
    // during the read (the callback's own included) never extend it.
    let count = 0;
    let remaining = query?.limit || Number.POSITIVE_INFINITY;
    let page: Query = { ...query, limit: Math.min(QUERY_PAGE_SIZE, remaining) };
    let head: number | undefined;
    while (true) {
      const rows = await this._query_page<E>(page, head);
      const more = rows.length === page.limit && remaining > rows.length;
      if (more && head === undefined) {
        const { rows: max } = await this._pool.query<{ head: number }>(
          `SELECT max(id) AS head FROM ${this._tables.events}`
        );
        head = max[0].head;
      }
      for (const row of rows) await emit(row);
      count += rows.length;
      remaining -= rows.length;
      if (!more) return count;
      const cursor = rows[rows.length - 1].id;
      page = {
        ...page,
        ...(query?.backward ? { before: cursor } : { after: cursor }),
        limit: Math.min(QUERY_PAGE_SIZE, remaining),
      };
    }
  }

  // One page of `query` (its `limit` is the page size), no row above `head`.
  private async _query_page<E extends Schemas>(
    query: Query,
    head?: number
  ): Promise<Committed<E, keyof E>[]> {
    const { sql, values } = event_query(this._tables, query, head);
    const { rows } = await this._pool.query<Committed<E, keyof E>>(sql, values);
    return rows;
  }

  // Streams `query` as one statement whose rows arrive QUERY_PAGE_SIZE at a
  // time through a protocol-level cursor (pg-cursor): one snapshot, so rows
  // committed during the read stay out of it, and planned for the whole
  // result like any statement, so a filter seeks its index. A failed read
  // drops its connection, which closes the cursor.
  private async _query_cursor<E extends Schemas>(
    emit: (row: Committed<E, keyof E>) => Promise<void>,
    query: Query
  ): Promise<number> {
    const { sql, values } = event_query(this._tables, query);
    const client = await this._client("query");
    try {
      const cursor = client.query(
        new Cursor<Committed<E, keyof E>>(sql, values)
      );
      let count = 0;
      while (true) {
        const rows = await cursor.read(QUERY_PAGE_SIZE);
        for (const row of rows) await emit(row);
        count += rows.length;
        if (rows.length < QUERY_PAGE_SIZE) break;
      }
      await cursor.close();
      client.release();
      return count;
    } catch (error) {
      client.release(true);
      throw error;
    }
  }

  async commit<E extends Schemas>(
    appends: readonly Append<E>[],
    meta: EventMeta
  ) {
    checkAppends(appends);
    if (!appends.length) return [];
    const written = tenant_written(this.config.cell, appends, meta);
    // Serialize commit VISIBILITY, not just id assignment. `id` is a
    // serial: it is assigned at INSERT time but the row appears at
    // COMMIT time, and every watermark consumer (the correlate
    // checkpoint and work marks, fetch's `after`) assumes id
    // order equals visibility order. Without a fence two concurrent
    // commits to different streams can surface out of id order, and a
    // reader that acks past the higher id permanently skips the lower
    // one — the classic event-store gap problem. Same-stream commits
    // are serialized by the (stream, version) unique index; the advisory
    // lock below extends the guarantee across streams.
    //
    // The whole commit is TWO round trips with NO client round trip
    // inside the lock window: an unlocked probe of every stream's head
    // (its own implicit transaction — optimistic concurrency is guarded
    // by the unique index, not the probe), then ONE autocommit statement
    // that acquires the xact-scoped lock in a CTE, inserts every append's
    // rows, and (when enabled) raises the NOTIFY — the lock is held only
    // for server-side execution plus the implicit COMMIT, never across a
    // client round trip. Every append inserts at least one row, so the
    // index catches a race on any stream appended to. The pooled client is
    // checked out through `_client` so acquisition failures keep their
    // StoreError context; checkout itself is in-process, not a round trip.
    const client = await this._client("commit");
    try {
      const head_of = await this._heads(
        client,
        appends.map((a) => a.stream)
      );
      for (const append of appends)
        checkVersion(append, head_of.get(append.stream)!);

      // Data/pii travel as text[] and cast to jsonb in SQL — the pg driver
      // can't serialize object elements inside a jsonb[] parameter.
      const names: string[] = [];
      const datas: string[] = [];
      const piis: (string | null)[] = [];
      const versions: number[] = [];
      const streams: string[] = [];
      for (const { stream, msgs } of appends) {
        let version = head_of.get(stream)!;
        for (const { name, data, pii } of msgs) {
          names.push(name as string);
          datas.push(JSON.stringify(data));
          piis.push(await this._encode_pii(stream, pii));
          versions.push(++version);
          streams.push(stream);
        }
      }

      // The cross join on the lock CTE forces the advisory lock to be
      // acquired before any row (and therefore any serial id) is
      // produced. Single-event commits (the overwhelmingly common
      // shape) skip the unnest machinery for a leaner plan. The NOTIFY
      // rides the same statement as a CTE: one notification per stream
      // written, with that stream's events, delivered at the implicit
      // COMMIT, skipped in SQL when a payload would exceed PG's cap
      // (listeners fall back to the poll path — degraded latency,
      // never lost events), and skipped entirely when
      // `config.notify === false` (the default). The notify CTE counts the
      // `pg_notify` calls, so it yields one row however many streams were
      // written, and the final select LEFT JOINs it so it is referenced (a
      // bare SELECT CTE would otherwise be skipped) without changing row
      // multiplicity. A `count(*)` would let Postgres skip the calls.
      const single = names.length === 1;
      const insert_select = single
        ? `SELECT $1, $2::jsonb, $3::jsonb, $5, $4::int, $6 FROM l`
        : `SELECT u.name, u.data::jsonb, u.pii::jsonb, u.stream, u.version, $6
           FROM l, unnest($1::text[], $2::text[], $3::text[], $4::int[], $5::text[])
             WITH ORDINALITY AS u(name, data, pii, version, stream, ord)
           ORDER BY u.ord`;
      const notify_ctes = this.config.notify
        ? `,
           payload AS (
             SELECT json_build_object(
               'stream', ins.stream,
               'events', json_agg(json_build_object('id', ins.id, 'name', ins.name) ORDER BY ins.id),
               'by', $9::text
             )::text AS p
             FROM ins GROUP BY ins.stream
           ),
           n AS (
             SELECT count(pg_notify($8, payload.p)) AS sent FROM payload
             WHERE octet_length(payload.p) < $10
           )`
        : "";
      const final_select = this.config.notify
        ? "SELECT ins.* FROM ins LEFT JOIN n ON true ORDER BY ins.id"
        : "SELECT * FROM ins ORDER BY id";
      const base_params = single
        ? [
            names[0],
            datas[0],
            piis[0],
            versions[0],
            streams[0],
            meta,
            this._tables.events,
          ]
        : [names, datas, piis, versions, streams, meta, this._tables.events];
      const params: unknown[] = this.config.notify
        ? [
            ...base_params,
            this._tables.channel,
            this._by,
            NOTIFY_MAX_PAYLOAD_BYTES,
          ]
        : base_params;
      // The tenant check takes the lock itself, so it looks once it has it.
      const lock = written
        ? `SELECT ${this._tables.check}($${params.push(written.tenant)}) FROM (SELECT $7::text) AS fqt`
        : "SELECT pg_advisory_xact_lock(hashtext($7))";
      const sql = `WITH l AS (${lock}),
        ins AS (
          INSERT INTO ${this._tables.events}(name, data, pii, stream, version, meta)
          ${insert_select}
          RETURNING ${EVENT_COLUMNS}
        )${notify_ctes}
        ${final_select}`;

      try {
        const { rows } = await client.query<Committed<E, keyof E>>(sql, params);
        // Decrypt before handing back to the caller — the committed
        // event the framework returns must carry the cleartext payload
        // (the reducer chain runs against `event.pii`). The encrypted
        // value only lives at rest in the column; never in memory past
        // this point.
        for (const row of rows) await this._decode_pii(row);
        return rows;
      } catch (error) {
        // PG unique-violation on (stream, version) — a concurrent commit
        // beat us between the head probe and this INSERT. Surface as
        // ConcurrencyError, naming the stream the violation's detail
        // reports (`Key (stream, version)=(<stream>, <n>)`), so callers
        // retry on the framework signal instead of an adapter-specific
        // error. The statement is its own transaction, so there is
        // nothing to roll back. The head is read again for the error: the
        // probe's is the one the winner moved past.
        if ((error as { code?: string })?.code === PG_UNIQUE_VIOLATION) {
          const detail = (error as { detail?: string }).detail ?? "";
          const key = /=\((.*), \d+\)/s.exec(detail)?.[1];
          const hit = appends.find((a) => a.stream === key) ?? appends[0];
          const head = await this._heads(client, [hit.stream]);
          throw concurrencyError(hit, head.get(hit.stream)!);
        }
        throw error;
      }
    } catch (error) {
      // The head probe and the insert both reach here with a NUL byte: a
      // stream name carries one to the probe first.
      if (error instanceof ConcurrencyError || error instanceof ValidationError)
        throw error;
      const code = (error as { code?: string })?.code ?? "";
      if (written && (code === TENANT_UNKNOWN || code === TENANT_FROZEN))
        throw refusal(
          this.config.cell,
          "commit",
          written.tenant,
          written.stream,
          code === TENANT_FROZEN
        );
      if (PG_NUL_BYTE.has(code)) {
        const all = appends.flatMap((a) => a.msgs);
        const where = appends.map((a) => `"${a.stream}"`).join(", ");
        throw new ValidationError(
          appends.map((a) => a.stream).join(", "),
          all as unknown as Readonly<unknown>,
          `Postgres cannot store a NUL byte (\\u0000). One of the ${all.length} event(s) committed to ${where} (${all.map((m) => String(m.name)).join(", ")}) carries one in its name, data, meta or pii. InMemory and SQLite accept it, so this commit would have succeeded there — strip NUL bytes at the edge where the data enters. Driver: ${(error as Error).message}`
        );
      }
      // Every other driver error is a StoreError, per the port contract.
      throw new StoreError("commit", { cause: error });
    } finally {
      client.release();
    }
  }

  /** `FOR UPDATE SKIP LOCKED`: workers never block each other. */
  async claim(
    lagging: number,
    leading: number,
    by: string,
    millis: number,
    lane?: string
  ): Promise<Lease[]> {
    return this._tx("claim", async (client) => {
      const lane_clause = lane !== undefined ? `AND s.lane = $7` : "";
      // Fairness reserve: carve `fair` slots off the lagging
      // budget for pure watermark-order claims so a default-priority
      // lagging stream is never starved out by sustained higher-priority
      // load. `fair` is always $5; the optional `lane` bind is last ($7).
      const fair = fairSlots(lagging);
      // A frozen tenant's targets wait. Judged here, not by holding their
      // leases: a lease that a worker gives back, a new target and an
      // unblock would all slip past that.
      const not_frozen = (alias: string) =>
        this.config.cell
          ? `AND COALESCE(${target_tenant(`${alias}.stream`)}, '')
              <> ALL (ARRAY(SELECT tenant FROM ${TENANTS} WHERE frozen_at IS NOT NULL))`
          : "";
      // A defer is due by THIS worker's clock ($6), not the database's
      // `NOW()`: the worker's process-local timer wakes the drain on its own
      // clock, so judging `deferred_at` on a second clock made a worker
      // running ahead of the database wake early, claim nothing, and lose
      // the wake. InMemory and SQLite already compare against the
      // caller's clock. Leases stay on `NOW()`: their expiry is a duration
      // set and checked by the database, and judging it per worker would
      // let a fast clock take a lease another worker still holds.
      const params: unknown[] =
        lane !== undefined
          ? [lagging, leading, by, millis, fair, Date.now(), lane]
          : [lagging, leading, by, millis, fair, Date.now()];
      const { rows } = await client.query<{
        stream: string;
        source: string | null;
        at: number;
        retry: number;
        lagging: boolean;
        lane: string;
      }>(
        `
        WITH
        -- Plain read of the eligible frontier — no row lock here. A CTE
        -- carrying FOR UPDATE never inlines, so locking it would materialize
        -- and lock EVERY claimable stream for this transaction, starving
        -- overlapping competing consumers. We only lock the small
        -- lagging+leading candidate slice, down in the "locked" CTE.
        --
        -- Eligibility is a pure subscription-table predicate.
        -- claim does not read the event log at all: correlate marks the
        -- highest event id that resolves to a target, and at <
        -- correlated_at is the whole question, so a claim costs the lease
        -- budget, not the number of subscribed streams.
        --
        -- NOT MATERIALIZED is load-bearing. Three arms read this CTE, and
        -- Postgres builds a CTE read more than once in full before any LIMIT
        -- applies: 75.6 ms for a claim of 8 rows out of 100,000. Inlined, each
        -- arm stops at its limit on a partial index.
        --
        -- A row with no mark compares unknown and is excluded by SQL's own
        -- rules. That is definitional: a subscription is claimable iff
        -- a mark says so. seed() marks rows that predate the column.
        --
        -- Priority lanes: higher priority first, then
        -- lagging-watermark order. With everyone at priority=0 the ORDER BY
        -- collapses to plain at ASC, so existing workloads see no change.
        --
        -- The lagging frontier is a UNION of two portions: the
        -- priority portion takes the first (lagging - fair) slots by
        -- priority DESC, at ASC; a fairness reserve then fills fair more
        -- by pure at ASC (priority ignored), excluding the ones already
        -- chosen, so a default-priority lagging stream is never starved out
        -- by sustained higher-priority load.
        eligible AS NOT MATERIALIZED (
          SELECT stream, source, at, lane, priority
          FROM ${this._tables.streams} s
          WHERE s.blocked = false
            AND s.at < s.correlated_at
            ${lane_clause}
            AND (s.leased_by IS NULL OR s.leased_until <= NOW())
            AND (s.deferred_at IS NULL OR s.deferred_at <= to_timestamp($6 / 1000.0))
            ${not_frozen("s")}
        ),
        prio AS (
          SELECT stream, source, at, lane, TRUE AS lagging
          FROM eligible
          ORDER BY priority DESC, at ASC
          LIMIT ($1::int - $5::int)
        ),
        fair AS (
          SELECT stream, source, at, lane, TRUE AS lagging
          FROM eligible
          WHERE stream NOT IN (SELECT stream FROM prio)
          ORDER BY at ASC
          LIMIT $5
        ),
        lag AS (
          SELECT * FROM prio UNION SELECT * FROM fair
        ),
        lead AS (
          SELECT stream, source, at, lane, FALSE AS lagging
          FROM eligible
          ORDER BY at DESC
          LIMIT $2
        ),
        combined AS (
          SELECT DISTINCT ON (stream) stream, source, at, lane, lagging
          FROM (SELECT * FROM lag UNION ALL SELECT * FROM lead) t
          ORDER BY stream, at
        ),
        -- Lock ONLY the <= lagging+leading candidate rows. The
        -- lease-eligibility predicate is re-asserted here under the lock so a
        -- lease acquired by a competing worker between the unlocked read and
        -- this lock is never stolen. Competing workers SKIP-LOCK just this
        -- slice, not the whole frontier, and claim other eligible streams.
        locked AS (
          SELECT s2.stream
          FROM ${this._tables.streams} s2
          WHERE s2.stream IN (SELECT stream FROM combined)
            AND s2.blocked = false
            AND (s2.leased_by IS NULL OR s2.leased_until <= NOW())
            AND (s2.deferred_at IS NULL OR s2.deferred_at <= to_timestamp($6 / 1000.0))
            ${not_frozen("s2")}
          FOR UPDATE OF s2 SKIP LOCKED
        )
        UPDATE ${this._tables.streams} s
        SET
          leased_by = $3,
          leased_until = NOW() + ($4::integer || ' milliseconds')::interval,
          retry = s.retry + 1
        FROM combined c
        WHERE s.stream = c.stream
          AND s.stream IN (SELECT stream FROM locked)
        RETURNING s.stream, s.source, s.at, s.retry, c.lagging, s.lane
        `,
        params
      );

      return rows.map(({ stream, source, at, retry, lagging, lane }) => ({
        stream,
        source: source ?? undefined,
        at,
        by,
        retry,
        lagging,
        lane,
      }));
    });
  }

  async subscribe(
    streams: SubscribeInput[],
    correlated_at?: number,
    correlator?: { key: string; by: string; millis: number }
  ): Promise<SubscribeResult> {
    return this._tx("subscribe", async (client) => {
      let subscribed = 0;
      if (streams.length) {
        // The INSERT takes new rows in this order, so two workers subscribing
        // to the same new streams can't wait on each other and deadlock.
        const ordered = JSON.stringify(
          [...streams].sort((a, b) => (a.stream < b.stream ? -1 : 1))
        );
        // Two statements, because `subscribed` means "newly registered
        // streams" and not "rows touched":
        //  1. INSERT ... ON CONFLICT DO NOTHING — rowCount = inserts.
        //  2. One UPDATE over the existing rows, carrying all three
        //     mutable columns. Correlate re-subscribes every target it
        //     marks, so this is a per-scan round trip on the
        //     steady-state path — worth one statement rather than three.
        //
        // Marking writes take turns, on a lock that rides the INSERT. An
        // UPDATE that waits for a row and then finds its mark already there
        // still keeps the row locked until COMMIT, and the claim of the
        // worker that wrote it would skip that row and read as caught up.
        // After its turn, the UPDATE's own snapshot sees the mark and leaves
        // the row alone.
        const { rowCount: inserted } = await client.query(
          `
          WITH l AS (SELECT pg_advisory_xact_lock(hashtext($2)))
          INSERT INTO ${this._tables.streams} (stream, source, priority, lane, retry)
          SELECT s->>'stream',
                 s->>'source',
                 COALESCE((s->>'priority')::int, 0),
                 COALESCE(s->>'lane', 'default'),
                 -1
          FROM l, jsonb_array_elements($1::jsonb) AS s
          ON CONFLICT (stream) DO NOTHING
          `,
          [ordered, `${this._tables.streams}:marks`]
        );
        subscribed = inserted ?? 0;
        // Priority keeps the max (the highest-priority registered
        // reaction wins; operator overrides, which may *decrease*, go through
        // `prioritize()`), the lane rides that same max (a
        // subscribe at or above the stored priority sets the lane, one
        // below leaves it alone, so a caller that has forgotten what a
        // stream carries cannot re-lane it from underneath the
        // highest-priority reaction that owns it), and the work mark never
        // regresses — `GREATEST` reads through a NULL on either
        // side, so a first mark lands and an omitted one leaves the stored
        // value alone. The lock's condition keeps the no-op case free of dead
        // tuples: a row is rewritten only when one of the three would change.
        await client.query(
          `
          WITH ${this._in_order(
            `i.stream = s.stream
             AND (i.priority > s.priority
                  OR (s.lane <> i.lane AND i.priority >= s.priority)
                  OR (i.correlated_at IS NOT NULL
                      AND (s.correlated_at IS NULL
                           OR s.correlated_at < i.correlated_at)))`,
            `, (SELECT stream, COALESCE(priority, 0) AS priority,
                       COALESCE(lane, 'default') AS lane, correlated_at
                FROM jsonb_to_recordset($1::jsonb)
                  AS x(stream text, priority int, lane text, correlated_at int)) i`,
            ", i.priority, i.lane, i.correlated_at"
          )}
          UPDATE ${this._tables.streams} s
          SET priority = GREATEST(s.priority, i.priority),
              lane = CASE WHEN i.priority >= s.priority THEN i.lane ELSE s.lane END,
              correlated_at = GREATEST(s.correlated_at, i.correlated_at)
          FROM locked i
          WHERE s.stream = i.stream
          `,
          [ordered]
        );
      }
      // The checkpoint, the lease and the watermark in one statement: a
      // marking call holds the marks lock until COMMIT, so a round trip here
      // is one every other worker waits for. GREATEST keeps a checkpoint
      // monotonic, and reads through a NULL when the call carries none.
      //
      // The shared row (key '') tracks how far *any* correlator has read. It
      // is the floor a brand-new key starts from, and what a caller without a
      // correlator sees.
      if (!correlator) {
        const { rows } = await client.query<{
          max: number | null;
          correlated_at: string | null;
        }>(
          `WITH shared AS (
             UPDATE ${this._tables.correlated} SET at = GREATEST(at, $1::int)
             WHERE key = '' AND $1::int IS NOT NULL
             RETURNING at
           )
           SELECT (SELECT COALESCE(MAX(at), -1) FROM ${this._tables.streams}) AS max,
                  COALESCE((SELECT at FROM shared),
                           (SELECT at FROM ${this._tables.correlated} WHERE key = '')) AS correlated_at`,
          [correlated_at ?? null]
        );
        return {
          subscribed,
          watermark: rows[0]?.max ?? -1,
          correlated_at: Number(rows[0]?.correlated_at ?? -1),
        };
      }
      // With a correlator the position and the lease are per key. One upsert
      // rather than a read then a write: two workers that both saw an expired
      // lease before either wrote would both believe they hold it. A refused
      // worker leaves the lease alone and still advances the position past
      // what it read, or its marks and its position disagree.
      //
      // A non-positive millis releases outright: an expiry a hair in the
      // future would still refuse a successor asking in the same instant.
      // The row then names no holder, and a refusal always leaves another
      // worker's name on it, so `correlating` is "nobody else holds it".
      const free = `(c.leased_until IS NULL OR c.leased_until < now()
                     OR c.leased_by = $3)`;
      const { rows } = await client.query<{
        max: number | null;
        correlated_at: string | null;
        correlating: boolean;
      }>(
        `WITH keyed AS (
           INSERT INTO ${this._tables.correlated} AS c (key, at, leased_by, leased_until)
           SELECT $1,
                  GREATEST($2::int, -1,
                           (SELECT at FROM ${this._tables.correlated} WHERE key = '')),
                  CASE WHEN $4::int > 0 THEN $3 END,
                  CASE WHEN $4::int > 0
                       THEN now() + ($4::int * interval '1 millisecond') END
           ON CONFLICT (key) DO UPDATE
              SET at = GREATEST(c.at, $2::int),
                  leased_by = CASE WHEN ${free}
                                   THEN EXCLUDED.leased_by ELSE c.leased_by END,
                  leased_until = CASE WHEN ${free}
                                      THEN EXCLUDED.leased_until ELSE c.leased_until END
           RETURNING at, COALESCE(leased_by, $3) = $3 AS correlating
         ), shared AS (
           UPDATE ${this._tables.correlated} SET at = GREATEST(at, $2::int)
           WHERE key = '' AND $2::int IS NOT NULL
         )
         SELECT (SELECT COALESCE(MAX(at), -1) FROM ${this._tables.streams}) AS max,
                at AS correlated_at, correlating
         FROM keyed`,
        [
          correlator.key,
          correlated_at ?? null,
          correlator.by,
          correlator.millis,
        ]
      );
      return {
        subscribed,
        watermark: rows[0]?.max ?? -1,
        correlated_at: Number(rows[0]?.correlated_at ?? -1),
        correlating: rows[0]?.correlating ?? false,
      };
    });
  }

  async ack(leases: Lease[]): Promise<Lease[]> {
    return this._tx("ack", async (client) => {
      // One statement finalizes the whole batch, so acks and defer
      // schedules land all-or-nothing per the Store.ack contract. Every
      // entry advances the watermark to its `at` (the last event handled
      // this cycle); an entry without `due` also clears retry + schedule,
      // while an entry with `due` additionally sets the schedule and the
      // entry's own `retry` — advance and defer are independent legs,
      // so a partial-progress defer keeps the handled prefix.
      // An explicit defer passes retry -1 (not a failure); a backoff retry
      // passes the climbing counter so the budget keeps accruing across
      // windows. Deferred rows are filtered out of the returned acks.
      const { rows } = await client.query<{
        stream: string;
        source: string | null;
        at: number;
        by: string;
        retry: number;
        lagging: boolean;
        lane: string;
        due: string | null;
      }>(
        `
      WITH input AS (
        SELECT * FROM jsonb_to_recordset($1::jsonb)
        AS x(stream text, by text, at int, lagging boolean, due bigint, retry int)
      ), ${this._in_order(
        "i.stream = s.stream AND i.by = s.leased_by",
        ", input i",
        ", i.by, i.at, i.lagging, i.due, i.retry"
      )}
      UPDATE ${this._tables.streams} AS s
      SET
        at = i.at,
        retry = CASE WHEN i.due IS NULL THEN -1 ELSE i.retry END,
        leased_by = NULL,
        leased_until = NULL,
        deferred_at = CASE WHEN i.due IS NULL THEN NULL
                           ELSE to_timestamp(i.due / 1000.0) END
      FROM locked i
      WHERE s.stream = i.stream
      RETURNING s.stream, s.source, s.at, i.by, s.retry, i.lagging, s.lane, i.due
      `,
        [JSON.stringify(leases)]
      );

      return rows
        .filter((row) => row.due === null)
        .map((row) => ({
          stream: row.stream,
          source: row.source ?? undefined,
          at: row.at,
          by: row.by,
          retry: row.retry,
          lagging: row.lagging,
          lane: row.lane,
        }));
    });
  }

  async block(leases: BlockedLease[]): Promise<BlockedLease[]> {
    return this._tx("block", async (client) => {
      const { rows } = await client.query<{
        stream: string;
        source: string | null;
        at: number;
        by: string;
        retry: number;
        lagging: boolean;
        error: string;
        lane: string;
      }>(
        `
      WITH input AS (
        SELECT * FROM jsonb_to_recordset($1::jsonb)
        AS x(stream text, by text, error text, lagging boolean)
      ), ${this._in_order(
        "i.stream = s.stream AND i.by = s.leased_by AND NOT s.blocked",
        ", input i",
        ", i.by, i.error, i.lagging"
      )}
      UPDATE ${this._tables.streams} AS s
      SET blocked = true, error = i.error, deferred_at = NULL
      FROM locked i
      WHERE s.stream = i.stream
      RETURNING s.stream, s.source, s.at, i.by, s.retry, s.error, i.lagging, s.lane
      `,
        [JSON.stringify(leases)]
      );

      return rows.map((row) => ({
        stream: row.stream,
        source: row.source ?? undefined,
        at: row.at,
        by: row.by,
        retry: row.retry,
        lagging: row.lagging,
        error: row.error,
        lane: row.lane,
      }));
    });
  }

  /** `claim` compares `deferred_at` with the worker's clock, the one its defer timer uses. */
  async defer(
    input: string[] | StreamFilter,
    deferred_at: number
  ): Promise<number> {
    // Reset retry too: a defer is a deliberate "come back later," not a
    // failure, so the redelivery after the due-time is a fresh attempt.
    return this._update(
      "defer",
      input,
      "SET deferred_at = to_timestamp($1 / 1000.0), retry = -1",
      [deferred_at]
    );
  }

  // A CTE that locks the subscription rows `where` selects, in stream order.
  // Statements that update several rows start with it: in an order of their
  // own, two workers could each hold a row the other waits for, and Postgres
  // would cancel one, such as an `ack` whose reactions then run again.
  private _in_order(where: string, from = "", columns = ""): string {
    return `locked AS (
        SELECT s.stream${columns} FROM ${this._tables.streams} s${from}
        WHERE ${where}
        ORDER BY s.stream
        FOR NO KEY UPDATE OF s
      )`;
  }

  // `UPDATE ... <set>` on the selected streams. `set`/`where` use `$1..$n`
  // for `params`; the selection's parameters are numbered after them. A
  // failure throws a {@link StoreError} naming the operation.
  private async _update(
    operation: string,
    input: string[] | StreamFilter,
    set: string,
    params: unknown[] = [],
    where?: string
  ): Promise<number> {
    if (Array.isArray(input) && !input.length) return 0;
    const { clause, values } = Array.isArray(input)
      ? { clause: `stream = ANY($${params.length + 1})`, values: [input] }
      : filter_clause(input, params.length + 1);
    try {
      const { rowCount } = await this._pool.query(
        `WITH ${this._in_order(where ? `${where} AND ${clause}` : clause)}
         UPDATE ${this._tables.streams} ${set} WHERE stream IN (SELECT stream FROM locked)`,
        [...params, ...values]
      );
      return rowCount ?? 0;
    } catch (error) {
      throw new StoreError(operation, { cause: error });
    }
  }

  reset(input: string[] | StreamFilter): Promise<number> {
    return this._update(
      "reset",
      input,
      `SET at = -1, retry = -1, blocked = false, error = NULL,
           leased_by = NULL, leased_until = NULL, deferred_at = NULL`
    );
  }

  /** `retry = -1`, so the first claim after unblock reports attempt 0. */
  unblock(input: string[] | StreamFilter): Promise<number> {
    // Always restricted to blocked rows, whatever the filter says: there is
    // no use case for "unblock unblocked streams."
    return this._update(
      "unblock",
      Array.isArray(input) ? input : { ...input, blocked: undefined },
      `SET retry = -1, blocked = false, error = NULL,
           leased_by = NULL, leased_until = NULL, deferred_at = NULL`,
      [],
      "blocked = true"
    );
  }

  prioritize(filter: StreamFilter, priority: number): Promise<number> {
    return this._update(
      "prioritize",
      filter,
      "SET priority = $1",
      [priority],
      "priority <> $1"
    );
  }

  async query_streams(
    callback: (position: StreamPosition) => void,
    query?: QueryStreams
  ): Promise<QueryStreamsResult> {
    const limit = query?.limit ?? DEFAULT_QUERY_STREAMS_LIMIT;
    const { clause, values } = filter_clause(query ?? {}, 1);
    const conditions = [clause];
    if (query?.source_matches?.length) {
      // Reverse-match narrowing: the inverse of the `source` filter.
      // The stored `source` is treated as the regex pattern, and a row
      // qualifies when any supplied candidate name matches it (`n ~ source`).
      // A NULL/empty source has no source constraint — it consumes from
      // every stream, so it always qualifies. Composes (AND) with others.
      values.push(query.source_matches);
      conditions.push(
        `(source IS NULL OR source = '' OR EXISTS (
          SELECT 1 FROM unnest($${values.length}::text[]) AS n WHERE n ~ source
        ))`
      );
    }
    if (query?.after !== undefined) {
      values.push(query.after);
      conditions.push(`stream > $${values.length}`);
    }
    let sql = `SELECT stream, source, at, retry, blocked, error, leased_by, leased_until, priority, lane, deferred_at, correlated_at FROM ${this._tables.streams}`;
    sql += " WHERE " + conditions.join(" AND ");
    values.push(limit);
    sql += ` ORDER BY stream LIMIT $${values.length}`;

    const client = await this._client("query_streams");
    try {
      const [streamsResult, maxResult] = await Promise.all([
        client.query<{
          stream: string;
          source: string | null;
          at: number;
          retry: number;
          blocked: boolean;
          error: string | null;
          leased_by: string | null;
          leased_until: Date | null;
          priority: number;
          lane: string;
          deferred_at: Date | null;
          correlated_at: number | null;
        }>(sql, values),
        client.query<{ m: number | null }>(
          `SELECT COALESCE(MAX(id), -1) AS m FROM ${this._tables.events}`
        ),
      ]);

      let count = 0;
      for (const row of streamsResult.rows) {
        callback({
          stream: row.stream,
          source: row.source ?? undefined,
          at: row.at,
          retry: row.retry,
          blocked: row.blocked,
          error: row.error ?? "",
          priority: row.priority,
          leased_by: row.leased_by ?? undefined,
          leased_until: row.leased_until ?? undefined,
          lane: row.lane,
          // Persisted as timestamptz; surface as ms since epoch so
          // the cold-start re-seed can re-arm the drain at the due-time.
          deferred_at: row.deferred_at ? row.deferred_at.getTime() : undefined,
          // NULL means "no mark yet" — unknown, not "no work".
          correlated_at: row.correlated_at ?? undefined,
        });
        count++;
      }

      return { maxEventId: Number(maxResult.rows[0].m), count };
    } finally {
      client.release();
    }
  }

  async query_stats<E extends Schemas>(
    input: string[] | Pick<StreamFilter, "stream" | "stream_exact">,
    options?: QueryStatsOptions<E>
  ): Promise<Map<string, StreamStats<E>>> {
    return stream_stats(this._pool, this._tables, input, options);
  }

  async truncate(
    targets: Array<{
      stream: string;
      snapshot?: Schema;
      meta?: EventMeta;
      before?: Date;
      max_id?: number;
    }>
  ): Promise<
    Map<
      string,
      {
        deleted: number;
        committed: Committed<Schemas, keyof Schemas>;
        before?: Date;
      }
    >
  > {
    if (!targets.length) return new Map();
    const full = targets.filter((t) => t.before === undefined);
    const windowed = targets.filter((t) => t.before !== undefined);
    return this._tx("truncate", async (client) => {
      // Seeds (snapshots/tombstones) produce watermark-relevant ids, so
      // truncate takes the same visibility lock as commit — see the
      // commit path for the id-order-vs-visibility-order rationale.
      await lock_log(client, this._tables.events);
      if (this.config.cell) {
        const { rows } = await client.query<CellTenant>(
          `SELECT tenant, frozen_at FROM ${TENANTS}
           WHERE tenant = ANY($1) AND cell = $2`,
          [targets.map(({ stream }) => tenantOf(stream)), this.config.cell]
        );
        const known = new Map(rows.map((row) => [row.tenant, row]));
        for (const { stream } of targets) {
          const tenant = tenantOf(stream);
          if (tenant === undefined) continue;
          const row = known.get(tenant);
          if (!row || row.frozen_at)
            throw refusal(this.config.cell, "truncate", tenant, stream, !!row);
        }
      }
      const result = new Map<
        string,
        {
          deleted: number;
          committed: Committed<Schemas, keyof Schemas>;
          before?: Date;
        }
      >();
      // Windowed targets run BEFORE full ones, so a stream listed as both
      // returns its full entry, as in every adapter (the TCK pins it).
      for (const { stream, before, max_id } of windowed) {
        // Closest safe boundary: latest snapshot older than the cutoff and
        // at/below the consumer watermark cap. No qualifying snapshot →
        // no-op, stream absent from the result.
        const { rows } = await client.query(
          `SELECT id, stream, version, name, data, created, meta
           FROM ${this._tables.events}
           WHERE stream = $1 AND name = $2 AND created < $3
             AND ($4::int IS NULL OR id <= $4)
           ORDER BY id DESC LIMIT 1`,
          [stream, SNAP_EVENT, before, max_id ?? null]
        );
        if (!rows.length) continue;
        const boundary = rows[0] as Committed<Schemas, keyof Schemas>;
        const { rowCount } = await client.query(
          `DELETE FROM ${this._tables.events} WHERE stream = $1 AND id < $2`,
          [stream, boundary.id]
        );
        result.set(stream, {
          deleted: rowCount ?? 0,
          committed: boundary,
          before,
        });
      }

      // Subscriptions are deliberately untouched, for restart *and* retire
      // targets alike. A tombstoned stream's subscription is inert — the
      // framework refuses new commits on it, so no scan can raise its work
      // mark and `at < correlated_at` never becomes true again. Removing it
      // here bought nothing and cost a coupling: it is the one step that
      // spans the event log and the subscription table, which is what forced
      // a store whose halves live apart into a distributed transaction.
      // Reaping the inert rows is the operator's maintenance (the production
      // checklist's statements).
      for (const { stream, snapshot, meta } of full) {
        const { rowCount } = await client.query(
          `DELETE FROM ${this._tables.events} WHERE stream = $1`,
          [stream]
        );
        const seed = seedEvent(snapshot, meta);
        const { rows } = await client.query(
          `INSERT INTO ${this._tables.events}(name, data, stream, version, created, meta)
           VALUES($1, $2, $3, 0, now(), $4) RETURNING ${EVENT_COLUMNS}`,
          [seed.name, seed.data, stream, seed.meta]
        );
        result.set(stream, {
          deleted: rowCount ?? 0,
          committed: rows[0] as Committed<Schemas, keyof Schemas>,
        });
      }
      return result;
    });
  }

  /** One transaction; `RESTART IDENTITY` makes the serial assign dense ids from 1. */
  async restore(
    driver: (
      callback: (event: Committed<Schemas, keyof Schemas>) => Promise<number>
    ) => Promise<void>
  ): Promise<void> {
    const client = await this._client("restore");
    try {
      await client.query("BEGIN");
      let admitted: Set<string> | undefined;
      if (this.config.cell) {
        await lock_log(client, this._tables.events);
        const { rows } = await client.query<CellTenant>(
          `SELECT tenant, frozen_at FROM ${TENANTS} WHERE cell = $1`,
          [this.config.cell]
        );
        // A restore replaces the whole log, a frozen tenant's part too.
        const frozen = rows.find((row) => row.frozen_at);
        if (frozen)
          throw refusal(
            this.config.cell,
            "restore",
            frozen.tenant,
            `${frozen.tenant}:`,
            true
          );
        admitted = new Set(rows.map(({ tenant }) => tenant));
      }
      // RESTART IDENTITY resets the id sequence; CASCADE handles any
      // future FK refs (none today, but cheap insurance).
      await client.query(
        `TRUNCATE TABLE ${this._tables.events} RESTART IDENTITY CASCADE`
      );
      await client.query(`TRUNCATE TABLE ${this._tables.streams}`);
      // The restored log is renumbered from 1, so every correlate checkpoint
      // (an event id) starts over in the same transaction, or correlate
      // would resume above the restored events and never resolve their
      // reactions. Correlator leases are kept.
      await client.query(`UPDATE ${this._tables.correlated} SET at = -1`);
      await driver(async (event) => {
        const tenant = tenantOf(event.stream);
        if (admitted && tenant !== undefined && !admitted.has(tenant))
          throw refusal(
            this.config.cell,
            "restore",
            tenant,
            event.stream,
            false
          );
        // The source yields plaintext events; encode them like commit.
        const { rows } = await client.query<{ id: number }>(
          `INSERT INTO ${this._tables.events}(name, data, pii, stream, version, created, meta)
           VALUES($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
          [
            event.name,
            event.data,
            await this._encode_pii(event.stream, event.pii),
            event.stream,
            event.version,
            event.created,
            event.meta,
          ]
        );
        return rows[0]!.id;
      });
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Row-level locks only. Disk space returns via autovacuum (`VACUUM FULL` for
   * strict deletion). In a cell, a tenant's stream waits for a `relocate` of
   * the tenant that is finishing, so the copy can't keep what this erases.
   *
   * @throws NonRetryableError when the stream's tenant lives in another cell of
   *   this database, such as after a move: forget it there
   */
  async forget_pii(stream: string): Promise<number> {
    const forget = async (on: pg.Pool | pg.PoolClient) =>
      (
        await on.query(
          `UPDATE ${this._tables.events} SET pii = NULL WHERE stream = $1 AND pii IS NOT NULL`,
          [stream]
        )
      ).rowCount ?? 0;
    const { cell } = this.config;
    const at = stream.indexOf(":");
    if (!cell || at < 1) return forget(this._pool);
    const tenant = stream.slice(0, at);
    return this._tx("forget_pii", async (client) => {
      // A move holds this row while it finishes.
      const { rows } = await client.query<{ cell: string }>(
        `SELECT cell FROM ${TENANTS} WHERE tenant = $1 FOR SHARE`,
        [tenant]
      );
      if (rows[0] && rows[0].cell !== cell)
        throw new NonRetryableError(
          `Cell "${cell}" can't forget "${stream}": "${tenant}" lives in cell "${rows[0].cell}", so forget it there`
        );
      return forget(client);
    });
  }
}
