import { randomInt, randomUUID } from "node:crypto";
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
  ValidationError,
} from "@rotorsoft/act";
import {
  checkAppends,
  checkVersion,
  concurrencyError,
  fairSlots,
  parseNotification,
  seedEvent,
} from "@rotorsoft/act/adapter";
import { DEFAULT_QUERY_STREAMS_LIMIT } from "@rotorsoft/act/types";
import {
  decrypt,
  type Encryption,
  encrypt,
  makeKeyring,
} from "@rotorsoft/act-crypto";
import pg from "pg";
import Cursor from "pg-cursor";
import { z } from "zod";

// Rows a query reads per round trip; the client holds one page at a time.
const QUERY_PAGE_SIZE = 1000;

const logger: Logger = log();

const { Pool } = pg;

type Config = Readonly<{
  schema: string;
  table: string;
  /**
   * Opt in to cross-process commit notifications via `LISTEN`/`NOTIFY`.
   * Optional — defaults to `false` so existing callers keep their
   * current behavior. Setting it to `true` is the only behavior change
   * an upgrading deployment needs to make to enable cross-process
   * reaction wakeup.
   *
   * When `true`:
   * - `commit()` issues `pg_notify` after each successful insert.
   * - `notify(handler)` checks out a dedicated long-lived `LISTEN`
   *   client from the pool and delivers cross-process notifications.
   *
   * When `false` (default):
   * - `commit()` skips the notify SQL entirely — zero per-write
   *   overhead.
   * - The `notify` method is **not present on the instance**, so the
   *   orchestrator's `if (store.notify)` auto-wire short-circuits and
   *   no LISTEN client is allocated.
   *
   * Single-instance deployments should leave this off. Multi-process
   * deployments that need sub-poll reaction latency turn it on
   * **on every store instance** (writers and listeners both).
   */
  notify?: boolean;
  /**
   * Adapter-layer encryption for the `events.pii` column.
   * Optional — when present, every non-null PII payload is encrypted
   * before INSERT and decrypted on every read; when absent, the
   * column is stored and read as plaintext (the framework's default
   * behavior).
   *
   * Cipher and wire format come from `@rotorsoft/act-crypto`:
   * AES-256-GCM with a versioned, base64-encoded format. The
   * jsonb column distinguishes encrypted from plaintext rows by
   * type — encrypted writes land as JSONB strings, plaintext writes
   * as JSONB objects — so existing data continues to read through
   * transparently after enabling encryption on new commits.
   *
   * With `keyId`, each group of streams (one customer's, say) has its own
   * key. Deleting a key makes its values read as erased, in backups too,
   * and refuses new writes that need it.
   *
   * `forget_pii` semantics are unchanged: the column is set to
   * `NULL` regardless of whether the prior value was plaintext or
   * ciphertext.
   *
   * Encryption at rest at the **storage** layer (`pgcrypto`, RDS
   * TDE, Cloud SQL TDE) composes orthogonally — defense in depth
   * without coordination. See `docs/docs/guides/pii-encryption-at-rest.md`
   * for the full decision matrix.
   */
  pii_encryption?: Encryption;
  /**
   * An open `pg.Pool` to use instead of one of the store's own, so several
   * stores in one database share their connections. The caller owns it:
   * `dispose()` leaves it open, and its size and timeouts are set on it, so
   * a connection field beside it is refused. Each store with `notify` keeps
   * one of its connections for good, so `max` has to exceed their number.
   */
  pool?: pg.Pool;
  /**
   * This store's name as a cell: one of a few stores that hold many tenants
   * each, in streams named `<tenant>:<rest>`. 1 to 16 lowercase letters and
   * digits, starting with a letter. `schema` defaults to it.
   *
   * With it, the store refuses to write for a tenant it hasn't admitted or
   * has frozen, to two tenants in one commit, and to a tenant because of
   * another tenant's event. Streams without a `:` belong to the cell and are
   * always accepted. Reads aren't checked.
   */
  cell?: string;
}> &
  pg.PoolConfig;

/** A tenant a cell has admitted; `frozen_at` is set while it is frozen. */
export type CellTenant = {
  readonly tenant: string;
  readonly frozen_at?: Date;
};

/** What {@link PostgresStore.purge} deleted. */
export type PurgeResult = {
  readonly events: number;
  /** The streams they were in, by name. */
  readonly streams: string[];
};

/** What {@link relocate} copied. */
export type RelocateResult = {
  readonly events: number;
  readonly subscriptions: number;
  /**
   * The targets in the new cell that serve every tenant and may read these
   * events, by name. They see the copied events as new.
   */
  readonly shared_targets: string[];
};

// A frozen tenant's subscription, as `_resting` reads it.
type Resting = {
  stream: string;
  source: string | null;
  at: number;
  retry: number;
  blocked: boolean;
  error: string | null;
  priority: number;
  lane: string;
  deferred_at: string | null;
  correlated_at: number | null;
  leased: boolean;
};

// The tenant a stream belongs to; `undefined` for a stream of the cell itself.
const tenant_of = (stream: string): string | undefined => {
  const end = stream.indexOf(":");
  return end < 0 ? undefined : stream.slice(0, end);
};

// SQLSTATEs the tenant check raises.
// The one tenant whose streams a pattern can match, when its start says so:
// `^acme:` with nothing optional about it. A `|` anywhere may match others.
const pattern_tenant = (pattern: string): string | undefined =>
  pattern.includes("|")
    ? undefined
    : /^\^([^\\.^$*+?()[\]{}:]+):(?![*+?{])/.exec(pattern)?.[1];

const TENANT_UNKNOWN = "ACT01";
const TENANT_FROZEN = "ACT02";

// Core prefixes the source stream with this to name its autoclose target.
const AUTOCLOSE_PREFIX = "__autoclose__:";

// SQL: the tenant of a reaction target; NULL for a target of the cell.
const target_tenant = (column: string): string => {
  const stream = `replace(${column}, '${AUTOCLOSE_PREFIX}', '')`;
  return `CASE WHEN strpos(${stream}, ':') > 0 THEN split_part(${stream}, ':', 1) END`;
};

const SAFE_IDENTIFIER = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

// PostgreSQL SQLSTATE for `unique_violation` — surfaces when a concurrent
// commit beats us between the version SELECT and the INSERT, hitting the
// unique index on (stream, version). Stable across PG versions per the
// SQL standard. See: https://www.postgresql.org/docs/current/errcodes-appendix.html
const PG_UNIQUE_VIOLATION = "23505";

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
const PG_NUL_BYTE = new Set(["22P05", "22021"]);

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
const NOTIFY_MAX_PAYLOAD_BYTES = 8000;

// Capped exponential backoff for re-establishing the LISTEN subscription
// after the dedicated client emits `error` (backend restart, failover,
// network drop). Between attempts the store degrades to the poll
// path, so callers never miss events — they just fall back to the next
// drain cycle for cross-process wakeups until the LISTEN client is back.
const NOTIFY_RECONNECT_BASE_MS = 250;
const NOTIFY_RECONNECT_MAX_MS = 30_000;

// Keeps a destroyed LISTEN client from re-raising a late socket `error` as an
// uncaught exception. Attached to the dead client through `release(true)` so it
// is never listener-less during the reconnect backoff window.
const swallow_error = (): void => {};

// Lowercased because an unquoted `LISTEN` folds the name to lowercase while
// `pg_notify` keeps it as given, so an uppercase schema or table would never
// hear its own commits.
function notify_channel(schema: string, table: string): string {
  return `${NOTIFY_CHANNEL_PREFIX}_${schema}_${table}`.toLowerCase();
}

// PG truncates a longer identifier for `LISTEN` and refuses it in
// `pg_notify`, so a longer channel would fail every commit.
const NOTIFY_CHANNEL_MAX_BYTES = 63;
/**
 * The event columns of a row; `prefix` reads the `t_` tail columns of a
 * `query_stats` row.
 */
const to_committed = <E extends Schemas>(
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

// Schema and table names go into SQL unquoted. The pool numbers are
// defaulted: an env var parsed with `Number()` gives NaN, which pg reads as
// "no limit", so a typo would silently turn a timeout off.
const identifier = (label: string) =>
  z.string().regex(SAFE_IDENTIFIER, {
    error: (issue) => `Unsafe SQL identifier for ${label}: "${issue.input}"`,
  });

const CellSchema = z
  .string()
  .regex(/^[a-z][a-z0-9]{0,15}$/, {
    message:
      "cell must be 1 to 16 lowercase letters and digits, starting with a letter",
  })
  .optional();

const TenantSchema = z.string().regex(/^[^:]+$/, {
  message: 'tenant must be a name without ":"',
});

const PostgresOptionsSchema = z.object({
  cell: CellSchema,
  schema: identifier("schema"),
  table: identifier("table"),
  max: z.number().min(0),
  connectionTimeoutMillis: z.number().min(0),
  idleTimeoutMillis: z.number().min(0).nullable(),
  statement_timeout: z.union([z.number().min(0), z.literal(false)]),
});

const SharedPoolOptionsSchema = z.strictObject(
  {
    cell: CellSchema,
    schema: identifier("schema"),
    table: identifier("table"),
    notify: z.unknown().optional(),
    pii_encryption: z.unknown().optional(),
    // Not `instanceof`: the caller's pg may be another copy. A `pg.Client`
    // also has `connect` and `query`, but no `totalCount`.
    pool: z.custom<pg.Pool>(
      (value) =>
        typeof (value as pg.Pool | null)?.connect === "function" &&
        typeof (value as pg.Pool).totalCount === "number",
      { error: "pool must be a pg.Pool" }
    ),
  },
  {
    // The bag is always an object, so an unknown key is its only own issue.
    error: (issue) =>
      `Set ${(issue.keys as string[]).join(", ")} on the pool, not beside it`,
  }
);

// Pools that already have the listener below, so stores sharing one log an
// ended connection once.
const guarded_pools = new WeakSet<pg.Pool>();

// node-postgres emits `error` on the pool when an idle client's connection
// ends (a server restart, a serverless database scaling to zero, an admin
// terminating the backend). Unheard, Node throws it and the process exits.
// The pool has already dropped that client; the next checkout opens a new
// connection. The listener outlives the store: a shared pool does too.
const guard_pool = (pool: pg.Pool): pg.Pool => {
  if (!guarded_pools.has(pool)) {
    guarded_pools.add(pool);
    pool.on("error", (err) =>
      logger.error(
        err,
        "act-pg: an idle connection ended; the pool replaces it"
      )
    );
  }
  return pool;
};

const DEFAULT_CONFIG: Config = {
  host: "localhost",
  port: 5432,
  database: "postgres",
  user: "postgres",
  password: "postgres",
  schema: "public",
  table: "events",
  notify: false,
  // Opinionated pool defaults. node-postgres ships `max: 10`
  // with no acquisition timeout and no statement timeout — a saturated
  // pool makes every caller hang indefinitely instead of failing with
  // a diagnosable error. Nearly every store method holds a client for
  // a multi-statement transaction, so multi-lane drains plus API
  // traffic can exhaust a 10-client pool quickly. All four values are
  // plain `pg.PoolConfig` fields — caller config overrides any of them
  // via the constructor spread.
  //
  // - `max: 20` — floor for the default lane's parallel handler budget
  //   (streamLimit 10, each commit holds a client) plus API commits,
  //   the optional LISTEN client, and headroom. Sizing rule in the
  //   README: Σ per-lane streamLimit + API concurrency + notify + 2–4.
  // - `connectionTimeoutMillis: 10_000` — fail acquisition fast (the
  //   pg default of 0 waits forever); surfaces as StoreError via
  //   `_client()` so operators see *which* operation starved.
  // - `idleTimeoutMillis: 30_000` — keep idle clients warm across
  //   drain cycles (cycleMs can exceed the pg default of 10s in
  //   low-traffic deployments) without pinning connections for long.
  // - `statement_timeout: 60_000` — per-statement (not per-transaction)
  //   ceiling; every statement the store issues (claim CTE, seed DDL,
  //   truncate, restore's per-event inserts) legitimately completes
  //   orders of magnitude faster, so 60s only fires on a wedged server
  //   or a lost lock instead of holding the client hostage. A `query`
  //   that isn't one exact stream is one cursor statement, so the time
  //   its callbacks take counts too.
  max: 20,
  connectionTimeoutMillis: 10_000,
  idleTimeoutMillis: 30_000,
  statement_timeout: 60_000,
};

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
  private _fqt: string;
  private _fqs: string;
  // Correlate checkpoint table — one row, id 0.
  private _fqc: string;
  // With `cell`: the admitted tenants, and the function that checks one.
  private readonly _fqn: string;
  private readonly _fqn_check: string;
  // Rides every NOTIFY payload so this store's own commits never echo back.
  private readonly _by: string = randomUUID();
  // Per `(schema, table)`, so stores sharing a database stay isolated.
  private readonly _channel: string;
  // Active LISTEN client (one per `notify()` subscription).
  private _listen_client: pg.PoolClient | undefined;
  // Detached before destroy, or a reused connection re-fires a stale handler.
  private _listen_handler: ((msg: pg.Notification) => void) | undefined;
  // A checked-out client with no `error` listener crashes the process on a blip.
  private _listen_error_handler: ((err: Error) => void) | undefined;
  // Kept for reconnects; clearing it is what cancels a pending one.
  private _notify_handler:
    | ((notification: StoreNotification) => void)
    | undefined;
  private _reconnect_timer: ReturnType<typeof setTimeout> | undefined;
  // Consecutive reconnect attempts; grows the backoff.
  private _reconnect_attempts = 0;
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
    this._fqt = `"${this.config.schema}"."${this.config.table}"`;
    this._fqs = `"${this.config.schema}"."${this.config.table}_streams"`;
    this._fqc = `"${this.config.schema}"."${this.config.table}_correlated"`;
    this._fqn = `"${this.config.schema}"."${this.config.table}_tenants"`;
    this._fqn_check = `"${this.config.schema}"."${this.config.table}_check_tenant"`;
    this._channel = notify_channel(this.config.schema, this.config.table);
    if (this.config.notify) {
      if (Buffer.byteLength(this._channel) > NOTIFY_CHANNEL_MAX_BYTES)
        throw new Error(
          `Notify channel "${this._channel}" is over ${NOTIFY_CHANNEL_MAX_BYTES} bytes; shorten the schema or table name, or turn notify off`
        );
      this.notify = this._subscribe_notifications.bind(this);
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

  // A saturated pool fails here as a {@link StoreError} naming the operation.
  // Each stream's head version, -1 for a stream with no events.
  private async _heads(
    client: pg.PoolClient,
    streams: string[]
  ): Promise<Map<string, number>> {
    const { rows } = await client.query<{ stream: string; version: number }>(
      `SELECT s.stream,
         (SELECT version FROM ${this._fqt} WHERE stream = s.stream
          ORDER BY version DESC LIMIT 1) AS version
       FROM unnest($1::text[]) AS s(stream)`,
      [streams]
    );
    return new Map(rows.map((r) => [r.stream, r.version ?? -1]));
  }

  private async _client(operation: string): Promise<pg.PoolClient> {
    try {
      return await this._pool.connect();
    } catch (error) {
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
      await client.query("BEGIN");
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      // A tenant refusal already says what it is.
      if (error instanceof NonRetryableError || error instanceof StoreError)
        throw error;
      throw new StoreError(operation, { cause: error });
    } finally {
      client.release();
    }
  }

  // An unknown tenant can't start to work, so a reaction blocks at once. A
  // freeze ends, so the reaction retries.
  private _refusal(
    operation: string,
    tenant: string,
    stream: string,
    frozen: boolean
  ): Error {
    const { cell } = this.config;
    return frozen
      ? new StoreError(operation, {
          cause: new Error(
            `Cell "${cell}" has frozen "${tenant}", so "${stream}" can't be written until it is admitted again`
          ),
        })
      : new NonRetryableError(
          `Cell "${cell}" hasn't admitted "${tenant}", so "${stream}" can't be written`
        );
  }

  // The one tenant these appends write to, if any. What the streams and the
  // cause say by themselves is refused here, before a connection is taken.
  private _tenant_written<E extends Schemas>(
    appends: readonly Append<E>[],
    meta: EventMeta
  ): { tenant: string; stream: string } | undefined {
    const { cell } = this.config;
    if (!cell) return undefined;
    let written: { tenant: string; stream: string } | undefined;
    for (const { stream } of appends) {
      const tenant = tenant_of(stream);
      if (tenant === undefined) continue;
      if (written && written.tenant !== tenant)
        throw new NonRetryableError(
          `Cell "${cell}" writes to one tenant per commit, not to "${written.stream}" and "${stream}"`
        );
      written = { tenant, stream };
    }
    const cause = meta.causation.event?.stream;
    const from = cause === undefined ? undefined : tenant_of(cause);
    if (written && from !== undefined && from !== written.tenant)
      throw new NonRetryableError(
        `Cell "${cell}" refuses "${written.stream}": it was caused by "${cause}", another tenant's stream`
      );
    return written;
  }

  private _tenant_command<T>(
    operation: string,
    tenant: string,
    work: (client: pg.PoolClient) => Promise<T>
  ): Promise<T> {
    this._require_cell(operation);
    TenantSchema.parse(tenant);
    return this._tx(operation, work);
  }

  private _require_cell(operation: string) {
    if (!this.config.cell)
      throw new Error(`${operation} needs a store with the "cell" option`);
  }

  /**
   * Accepts writes for `tenant` from now on, and lets its reactions run again
   * after a {@link freeze}. With `notify`, every machine on this cell is told
   * at once; without it, they resume with the next event their lane reacts
   * to. Repeating it changes nothing.
   *
   * @throws ZodError when `tenant` is empty or contains `:`
   */
  async admit(tenant: string): Promise<void> {
    await this._tenant_command("admit", tenant, async (client) => {
      await client.query(
        `INSERT INTO ${this._fqn} (tenant) VALUES ($1) ON CONFLICT DO NOTHING`,
        [tenant]
      );
      const { rowCount: thawed } = await client.query(
        `UPDATE ${this._fqn} SET frozen_at = NULL
         WHERE tenant = $1 AND frozen_at IS NOT NULL`,
        [tenant]
      );
      if (!thawed || !this.config.notify) return;
      // A drain that claimed nothing sleeps until an event it reacts to is
      // announced, so announce what waited, and what a relocate brought that
      // correlate hasn't read, once per event name. No `by`:
      // this store's own app has to hear it too.
      await client.query(
        `WITH since AS (
           SELECT LEAST(min(s.at), (SELECT at FROM ${this._fqc} WHERE key = '')) AS at
           FROM ${this._fqs} s
           WHERE ${target_tenant("s.stream")} = $1
             AND blocked = false AND at < correlated_at
         ), waited AS (
           SELECT DISTINCT ON (e.name) e.id, e.name, e.stream
           FROM ${this._fqt} e, since
           WHERE split_part(e.stream, ':', 1) = $1 AND strpos(e.stream, ':') > 0
             AND e.id > since.at
           ORDER BY e.name, e.id DESC
         )
         SELECT pg_notify($2, json_build_object(
           'stream', stream,
           'events', json_build_array(json_build_object('id', id, 'name', name))
         )::text) FROM waited`,
        [tenant, this._channel]
      );
    });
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
    await this._tenant_command("freeze", tenant, async (client) => {
      // The commit lock: the commits ahead of it land first, and the ones
      // behind it check the tenant after this is committed.
      await this._lock_log(client);
      const { rowCount } = await client.query(
        `UPDATE ${this._fqn} SET frozen_at = COALESCE(frozen_at, now())
         WHERE tenant = $1`,
        [tenant]
      );
      if (!rowCount)
        throw new NonRetryableError(
          `Cell "${this.config.cell}" hasn't admitted "${tenant}", so there is nothing to freeze`
        );
    });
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
    return this._tenant_command("purge", tenant, (client) =>
      // No commit lock: the freeze keeps the tenant's writes out, and the row
      // lock `_erase` takes keeps `admit` from lifting it before the end.
      this._erase(client, "purge", tenant)
    );
  }

  private async _erase(
    client: pg.PoolClient,
    operation: string,
    tenant: string
  ): Promise<PurgeResult> {
    const targets = await this._resting(client, operation, tenant);
    await client.query(`DELETE FROM ${this._fqs} WHERE stream = ANY($1)`, [
      targets.map(({ stream }) => stream),
    ]);
    const { rows } = await client.query<{ stream: string; events: number }>(
      `WITH deleted AS (
         DELETE FROM ${this._fqt}
         WHERE split_part(stream, ':', 1) = $1 AND strpos(stream, ':') > 0
         RETURNING stream
       )
       SELECT stream, count(*)::int AS events FROM deleted
       GROUP BY stream ORDER BY stream`,
      [tenant]
    );
    await client.query(`DELETE FROM ${this._fqn} WHERE tenant = $1`, [tenant]);
    return {
      events: rows.reduce((sum, { events }) => sum + events, 0),
      streams: rows.map(({ stream }) => stream),
    };
  }

  // A frozen tenant's subscriptions, refused while a worker runs one. (A
  // blocked one isn't running, though it keeps its lease until that ends.) In a
  // transaction, their rows and the freeze stay as they are until it ends.
  private async _resting(
    db: pg.Pool | pg.PoolClient,
    operation: string,
    tenant: string
  ): Promise<Resting[]> {
    const { rows: admitted } = await db.query<CellTenant>(
      `SELECT frozen_at FROM ${this._fqn} WHERE tenant = $1 FOR UPDATE`,
      [tenant]
    );
    if (!admitted[0]?.frozen_at)
      throw new NonRetryableError(
        `Cell "${this.config.cell}" can ${operation} only a frozen tenant, and "${tenant}" isn't one`
      );
    const { rows } = await db.query<Resting>(
      `SELECT stream, source, at, retry, blocked, error, priority, lane,
              to_json(deferred_at) AS deferred_at, correlated_at,
              NOT blocked AND leased_by IS NOT NULL AND leased_until > NOW() AS leased
       FROM ${this._fqs} s WHERE ${target_tenant("s.stream")} = $1 FOR UPDATE`,
      [tenant]
    );
    const running = rows.find(({ leased }) => leased);
    if (running)
      throw new StoreError(operation, {
        cause: new Error(
          `A worker of cell "${this.config.cell}" is still running "${running.stream}". Try again when it is done`
        ),
      });
    return rows;
  }

  // The receiving half of `relocate`, which documents it.
  // biome-ignore lint/correctness/noUnusedPrivateClassMembers: `relocate` calls it
  private async _receive(
    tenant: string,
    from: PostgresStore
  ): Promise<RelocateResult> {
    from._require_cell("relocate");
    return this._tenant_command("relocate", tenant, async (client) => {
      // Both may be one store under two connection strings, where replacing
      // the copy would delete the original. Only a connection to the same
      // database sees this lock.
      const probe = randomInt(2 ** 47);
      await client.query("SELECT pg_advisory_xact_lock($1)", [probe]);
      const { rows: seen } = await from._pool.query<{ free: boolean }>(
        "SELECT pg_try_advisory_xact_lock($1) AS free",
        [probe]
      );
      if (!seen[0].free && from._fqt === this._fqt)
        throw new NonRetryableError(
          `Can't relocate "${tenant}": both stores are cell "${this.config.cell}"`
        );

      const arrive = () =>
        client.query(
          `INSERT INTO ${this._fqn} (tenant, frozen_at) VALUES ($1, now())
           ON CONFLICT DO NOTHING`,
          [tenant]
        );
      const { rowCount: arrived } = await arrive();
      if (!arrived) {
        const { rows } = await client.query<CellTenant>(
          `SELECT frozen_at FROM ${this._fqn} WHERE tenant = $1 FOR UPDATE`,
          [tenant]
        );
        if (!rows[0].frozen_at)
          throw new NonRetryableError(
            `Cell "${this.config.cell}" already writes for "${tenant}", so it can't receive a copy`
          );
        await this._erase(client, "relocate", tenant);
        await arrive();
      }
      await from.freeze(tenant);
      await from._resting(from._pool, "relocate", tenant);
      const old_ids = await this._stage(client, tenant, from);
      // Read again: the copy took a while, and a claim that had started
      // before the freeze may have leased one meanwhile.
      const targets = await from._resting(from._pool, "relocate", tenant);

      // From here on the cell's commits wait, so the ids are consecutive and
      // become visible in order.
      await this._lock_log(client);
      const { rows: ids } = await client.query<{ last: string }>(
        `SELECT setval(seq, nextval(seq) + $2 - 1) AS last
         FROM pg_get_serial_sequence($1, 'id') AS seq`,
        [this._fqt, Math.max(old_ids.length, 1)]
      );
      const base = Number(ids[0].last) - old_ids.length;
      // A cause that stays behind has no id here; -1, as in a restore.
      await client.query(
        `INSERT INTO ${this._fqt} (id, name, data, pii, stream, version, created, meta)
         SELECT $1::int + m.ord, m.name, m.data, m.pii, m.stream, m.version, m.created,
                CASE WHEN m.meta #> '{causation,event}' IS NULL THEN m.meta
                     ELSE jsonb_set(m.meta, '{causation,event,id}',
                                    to_jsonb(COALESCE($1::int + c.ord, -1))) END
         FROM relocated m
         LEFT JOIN relocated c ON to_jsonb(c.old) = m.meta #> '{causation,event,id}'
         ORDER BY m.ord`,
        [base]
      );

      // Each target keeps its place: the last copied event at or below it.
      const place = (id: number | null) => {
        if (id === null) return null;
        let [low, high] = [0, old_ids.length];
        while (low < high) {
          const middle = (low + high) >> 1;
          if (old_ids[middle] <= id) low = middle + 1;
          else high = middle;
        }
        return low ? base + low : -1;
      };
      await client.query(
        `INSERT INTO ${this._fqs} (stream, source, at, retry, blocked, error,
                                   priority, lane, deferred_at, correlated_at)
         SELECT stream, source, at, retry, blocked, error,
                priority, lane, deferred_at, correlated_at
         FROM jsonb_populate_recordset(NULL::${this._fqs}, $1::jsonb)`,
        [
          JSON.stringify(
            targets.map((target) => ({
              ...target,
              at: place(target.at),
              correlated_at: place(target.correlated_at),
            }))
          ),
        ]
      );
      const { rows: shared } = await client.query<{ stream: string }>(
        `SELECT stream FROM ${this._fqs} s
         WHERE COALESCE(${target_tenant("s.stream")}, '') <> ALL (ARRAY(SELECT tenant FROM ${this._fqn}))
           AND (source IS NULL OR EXISTS (
             SELECT 1 FROM (SELECT DISTINCT stream FROM relocated) r
             WHERE r.stream ~ s.source))
         ORDER BY stream`
      );
      return {
        events: old_ids.length,
        subscriptions: targets.length,
        shared_targets: shared.map(({ stream }) => stream),
      };
    });
  }

  // Copies the tenant's events from `from` into a temporary table, in order and
  // with this store's encryption. Returns their old ids.
  private async _stage(
    client: pg.PoolClient,
    tenant: string,
    from: PostgresStore
  ): Promise<number[]> {
    await client.query(
      `CREATE TEMP TABLE relocated (
         ord int, old int, name text, data jsonb, pii jsonb,
         stream text, version int, created timestamptz, meta jsonb
       ) ON COMMIT DROP`
    );
    const old_ids: number[] = [];
    const source = await from._client("relocate");
    try {
      // As text, so nothing is rounded or reformatted on the way.
      const cursor = source.query(
        new Cursor<{
          id: number;
          name: string;
          data: string;
          pii: unknown;
          stream: string;
          version: number;
          created: string;
          meta: string;
        }>(
          `SELECT id, name, data::text, pii, stream, version,
                  to_json(created) #>> '{}' AS created, meta::text
           FROM ${from._fqt}
           WHERE split_part(stream, ':', 1) = $1 AND strpos(stream, ':') > 0
           ORDER BY id`,
          [tenant]
        )
      );
      while (true) {
        const rows = await cursor.read(QUERY_PAGE_SIZE);
        if (!rows.length) break;
        const piis: (string | null)[] = [];
        for (const row of rows) {
          await from._decode_pii(row);
          if (typeof row.pii === "string")
            throw new NonRetryableError(
              `Can't relocate "${tenant}": the sensitive data of "${row.stream}" is encrypted, and the store it comes from has no key`
            );
          piis.push(
            await this._encode_pii(
              row.stream,
              row.pii as Record<string, unknown> | null
            )
          );
        }
        await client.query(
          `INSERT INTO relocated
           SELECT $1::int + r.n, r.old, r.name, r.data, r.pii, r.stream, r.version, r.created, r.meta
           FROM unnest($2::int[], $3::text[], $4::jsonb[], $5::jsonb[], $6::text[],
                       $7::int[], $8::timestamptz[], $9::jsonb[])
             WITH ORDINALITY AS r(old, name, data, pii, stream, version, created, meta, n)`,
          [
            old_ids.length,
            rows.map((r) => r.id),
            rows.map((r) => r.name),
            rows.map((r) => r.data),
            piis,
            rows.map((r) => r.stream),
            rows.map((r) => r.version),
            rows.map((r) => r.created),
            rows.map((r) => r.meta),
          ]
        );
        for (const { id } of rows) old_ids.push(id);
      }
    } finally {
      // Closes the cursor with it, however the read ended.
      source.release(true);
    }
    await client.query("ANALYZE relocated");
    return old_ids;
  }

  /** Every tenant this cell has admitted, by name. */
  async tenants(): Promise<CellTenant[]> {
    this._require_cell("tenants");
    const { rows } = await this._pool.query<{
      tenant: string;
      frozen_at: Date | null;
    }>(`SELECT tenant, frozen_at FROM ${this._fqn} ORDER BY tenant`);
    return rows.map(({ tenant, frozen_at }) =>
      frozen_at ? { tenant, frozen_at } : { tenant }
    );
  }

  // Held until the transaction ends; see `commit` for what it protects.
  private async _lock_log(client: pg.PoolClient): Promise<void> {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
      this._fqt,
    ]);
  }

  async dispose() {
    await this._teardown_listen();
    // A shared pool is the caller's to end.
    if (!this.config.pool) await this._pool.end();
  }

  // Cancels any reconnect, forgets the handler, UNLISTENs and destroys the
  // client (never returned to the pool). Clearing the handler makes a
  // scheduled `_reconnect` bail; an open already in flight is caught at
  // the end of `_open_listen` instead.
  private async _teardown_listen() {
    if (this._reconnect_timer) {
      clearTimeout(this._reconnect_timer);
      this._reconnect_timer = undefined;
    }
    this._notify_handler = undefined;
    this._reconnect_attempts = 0;
    if (!this._listen_client) return;
    // Both handlers are set in lockstep with the client.
    this._listen_client.removeListener("notification", this._listen_handler!);
    this._listen_client.removeListener("error", this._listen_error_handler!);
    this._listen_handler = undefined;
    this._listen_error_handler = undefined;
    try {
      await this._listen_client.query(`UNLISTEN ${this._channel}`);
    } catch {
      // best-effort — pool end (or destroy) tears the connection down
    }
    this._listen_client.release(true);
    this._listen_client = undefined;
  }

  async seed() {
    const client = await this._client("seed");

    try {
      await client.query("BEGIN");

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
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
        this.config.schema,
      ]);
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
        `${this.config.schema}.${this.config.table}`,
      ]);

      // Waiting on an advisory lock processes no catalog invalidations, so a
      // connection that looked the schema up before another worker created
      // it would trust that stale entry and fail CREATE SCHEMA with 23505.
      // Reading pg_namespace takes a relation lock, which refreshes it.
      await client.query("SELECT 1 FROM pg_catalog.pg_namespace LIMIT 1");

      // Create schema
      await client.query(
        `CREATE SCHEMA IF NOT EXISTS "${this.config.schema}";`
      );

      // Events table
      await client.query(
        `CREATE TABLE IF NOT EXISTS ${this._fqt} (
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
      await client.query(
        `ALTER TABLE ${this._fqt} ADD COLUMN IF NOT EXISTS pii jsonb;`
      );

      // Indexes on events
      await client.query(
        `CREATE UNIQUE INDEX IF NOT EXISTS "${this.config.table}_stream_ix" 
        ON ${this._fqt} (stream COLLATE pg_catalog."default", version);`
      );
      await client.query(
        `CREATE INDEX IF NOT EXISTS "${this.config.table}_name_ix" 
        ON ${this._fqt} (name COLLATE pg_catalog."default");`
      );
      await client.query(
        `CREATE INDEX IF NOT EXISTS "${this.config.table}_created_id_ix" 
        ON ${this._fqt} (created, id);`
      );
      await client.query(
        `CREATE INDEX IF NOT EXISTS "${this.config.table}_correlation_ix"
        ON ${this._fqt} ((meta ->> 'correlation') COLLATE pg_catalog."default");`
      );
      // Partial index over snapshot rows only, so the with_snaps "resume
      // at the latest snapshot" floor (MAX(id) WHERE stream=? AND
      // name='__snapshot__') is an O(log) lookup and costs nothing for
      // streams that have no snapshot (the index has no rows for them).
      await client.query(
        `CREATE INDEX IF NOT EXISTS "${this.config.table}_snapshot_ix"
        ON ${this._fqt} (stream COLLATE pg_catalog."default", id)
        WHERE name = '${SNAP_EVENT}';`
      );
      // The complement of the snapshot index, and the one the drain fetch
      // seeks on: "this stream's non-snapshot events past the watermark".
      // Without it the fetch falls back to the pk and scans forward from the
      // watermark, a tail that grows with the table for a dormant stream.
      // Partial over non-snapshot rows so the two indexes partition the
      // table rather than overlapping.
      await client.query(
        `CREATE INDEX IF NOT EXISTS "${this.config.table}_stream_id_ix"
        ON ${this._fqt} (stream COLLATE pg_catalog."default", id)
        WHERE name <> '${SNAP_EVENT}';`
      );
      // One tenant's events, in order, for the reads that name a tenant.
      if (this.config.cell)
        await client.query(
          `CREATE INDEX IF NOT EXISTS "${this.config.table}_tenant_ix"
          ON ${this._fqt} (split_part(stream, ':', 1), id);`
        );

      // Streams table
      await client.query(
        `CREATE TABLE IF NOT EXISTS ${this._fqs} (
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
        `CREATE TABLE IF NOT EXISTS ${this._fqc} (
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
             WHERE table_schema = '${this.config.schema}'
               AND table_name = '${this.config.table}_correlated'
               AND column_name = 'id'
          ) THEN
            ALTER TABLE ${this._fqc} ADD COLUMN IF NOT EXISTS key text;
            ALTER TABLE ${this._fqc} ADD COLUMN IF NOT EXISTS leased_by text;
            ALTER TABLE ${this._fqc} ADD COLUMN IF NOT EXISTS leased_until timestamptz;
            UPDATE ${this._fqc} SET key = '' WHERE key IS NULL;
            ALTER TABLE ${this._fqc}
              DROP CONSTRAINT IF EXISTS ${this.config.table}_correlated_singleton;
            ALTER TABLE ${this._fqc}
              DROP CONSTRAINT IF EXISTS ${this.config.table}_correlated_pkey;
            ALTER TABLE ${this._fqc} DROP COLUMN IF EXISTS id;
            ALTER TABLE ${this._fqc} ALTER COLUMN key SET NOT NULL;
            ALTER TABLE ${this._fqc} ADD PRIMARY KEY (key);
          END IF;
        END $$;`);
      await client.query(
        `INSERT INTO ${this._fqc} (key) VALUES ('') ON CONFLICT (key) DO NOTHING;`
      );

      // Migration for tables created before priority lanes.
      // `ADD COLUMN IF NOT EXISTS` is a no-op when the column is
      // already present, so this is safe on every seed call.
      await client.query(
        `ALTER TABLE ${this._fqs}
         ADD COLUMN IF NOT EXISTS priority int NOT NULL DEFAULT 0;`
      );
      // Migration for tables created before drain lanes.
      await client.query(
        `ALTER TABLE ${this._fqs}
         ADD COLUMN IF NOT EXISTS lane text NOT NULL DEFAULT 'default';`
      );
      // Migration for tables created before deferred reactions.
      await client.query(
        `ALTER TABLE ${this._fqs}
         ADD COLUMN IF NOT EXISTS deferred_at timestamptz;`
      );
      // Migration for tables created before the work set.
      await client.query(
        `ALTER TABLE ${this._fqs}
         ADD COLUMN IF NOT EXISTS correlated_at int;`
      );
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
        `UPDATE ${this._fqs}
         SET correlated_at = (SELECT COALESCE(MAX(id), -1) FROM ${this._fqt})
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
             WHERE table_schema = '${this.config.schema}'
               AND table_name = '${this.config.table}_streams'
               AND column_name = 'retry'
               AND data_type = 'smallint'
           ) THEN
             EXECUTE 'ALTER TABLE ${this._fqs} ALTER COLUMN retry TYPE integer';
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
      for (const [table, columns] of [
        [this.config.table, ["stream", "name"]],
        [`${this.config.table}_streams`, ["stream", "source"]],
      ] as const) {
        for (const column of columns) {
          await client.query(
            `DO $$
             BEGIN
               IF EXISTS (
                 SELECT 1 FROM information_schema.columns
                 WHERE table_schema = '${this.config.schema}'
                   AND table_name = '${table}'
                   AND column_name = '${column}'
                   AND data_type = 'character varying'
               ) THEN
                 EXECUTE 'ALTER TABLE "${this.config.schema}"."${table}" ALTER COLUMN ${column} TYPE text';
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
        `DROP INDEX IF EXISTS "${this.config.schema}"."${this.config.table}_streams_fetch_ix"`
      );
      await client.query(
        `CREATE INDEX IF NOT EXISTS "${this.config.table}_streams_claim_ix"
        ON ${this._fqs} (blocked, priority DESC, at);`
      );
      // Lane filter index.
      await client.query(
        `CREATE INDEX IF NOT EXISTS "${this.config.table}_streams_lane_ix"
        ON ${this._fqs} (lane);`
      );
      // The correlated set IS the index. `at < correlated_at` is a legal
      // partial-index predicate — immutable, single-row, no cross-row
      // reference — so the index holds only streams with work: `LIMIT` pushes
      // into it, a stream leaves when `ack` advances `at` to `correlated_at`,
      // and re-enters when correlate raises the mark. That makes `claim` an
      // index scan of at most `lagging + leading` rows, independent of how
      // many streams are subscribed.
      await client.query(
        `CREATE INDEX IF NOT EXISTS "${this.config.table}_streams_correlated_at_ix"
        ON ${this._fqs} (lane, priority DESC, at)
        WHERE blocked = false AND at < correlated_at;`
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
      await client.query(
        `CREATE INDEX IF NOT EXISTS "${this.config.table}_streams_at_ix"
        ON ${this._fqs} (at)
        WHERE blocked = false AND at < correlated_at;`
      );

      if (this.config.cell) {
        await client.query(
          `CREATE TABLE IF NOT EXISTS ${this._fqn} (
            tenant text PRIMARY KEY,
            frozen_at timestamptz
          );`
        );
        // `claim` reads the frozen tenants every time; there are few.
        await client.query(
          `CREATE INDEX IF NOT EXISTS "${this.config.table}_tenants_frozen_ix"
          ON ${this._fqn} (tenant) WHERE frozen_at IS NOT NULL;`
        );
        // Takes the commit lock, then looks. VOLATILE gives each statement
        // inside a new snapshot, so a commit that waited here sees a freeze
        // that finished meanwhile. The commit's own snapshot is older.
        await client.query(
          `CREATE OR REPLACE FUNCTION ${this._fqn_check}(wanted text)
          RETURNS void LANGUAGE plpgsql VOLATILE AS $check$
          DECLARE frozen timestamptz;
          BEGIN
            PERFORM pg_advisory_xact_lock(hashtext('${this._fqt}'));
            SELECT o.frozen_at INTO frozen FROM ${this._fqn} o
              WHERE o.tenant = wanted;
            IF NOT FOUND THEN
              RAISE EXCEPTION 'tenant not admitted' USING ERRCODE = '${TENANT_UNKNOWN}';
            ELSIF frozen IS NOT NULL THEN
              RAISE EXCEPTION 'tenant frozen' USING ERRCODE = '${TENANT_FROZEN}';
            END IF;
          END
          $check$;`
        );
      }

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
    const tenants = this.config.cell
      ? `EXECUTE 'DROP TABLE IF EXISTS ${this._fqn}';
          EXECUTE 'DROP FUNCTION IF EXISTS ${this._fqn_check}(text)';`
      : "";
    await this._pool.query(
      `
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.schemata
          WHERE schema_name = '${this.config.schema}'
        ) THEN
          EXECUTE 'DROP TABLE IF EXISTS ${this._fqt}';
          EXECUTE 'DROP TABLE IF EXISTS ${this._fqc}, ${this._fqs}';
          ${tenants}
          IF '${this.config.schema}' <> 'public' THEN
            EXECUTE 'DROP SCHEMA "${this.config.schema}" CASCADE';
          END IF;
        END IF;
      END
      $$;
    `
    );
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
          `SELECT max(id) AS head FROM ${this._fqt}`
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
    const { sql, values } = this._query_sql(query, head);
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
    const { sql, values } = this._query_sql(query);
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

  // `column ~ pattern`, for the pattern pushed last to `values`. In a cell,
  // a pattern for one tenant also names it, so the read seeks the tenant's
  // index instead of testing every event.
  private _matches(column: string, pattern: string, values: unknown[]) {
    const matches = `${column} ~ $${values.length}`;
    const tenant = this.config.cell && pattern_tenant(pattern);
    if (!tenant) return matches;
    values.push(tenant);
    return `${matches} AND split_part(${column}, ':', 1) = $${values.length}`;
  }

  // The SELECT for `query`, no row above `head`; LIMIT only when it has one.
  private _query_sql(query: Query, head?: number) {
    const {
      stream,
      names,
      before,
      after,
      limit,
      created_before,
      created_after,
      backward,
      correlation,
      with_snaps = false,
    } = query;

    let sql = `SELECT * FROM ${this._fqt}`;
    const conditions: string[] = [];
    const values: any[] = [];
    let bound = "";
    if (head !== undefined) {
      values.push(head);
      bound = ` AND id<=$${values.length}`;
      conditions.push(`id<=$${values.length}`);
    }

    if (typeof after !== "undefined") {
      values.push(after);
      conditions.push(`id>$${values.length}`);
    } else if (with_snaps && query.stream_exact && stream) {
      // Resume at the latest snapshot for this stream so pre-snapshot
      // events aren't scanned. No snapshot → -1 → full stream. An
      // explicit `after` (above) wins. The orchestrator only sets
      // `with_snaps` for an unbounded current-state load — it suppresses
      // the flag under any `asOf` bound — so the floor never needs to
      // re-check `before`/`created_*`/`limit` here. The floor is the
      // snapshot's version, not its id: the unique (stream, version)
      // index then seeks to it, where an id floor reads the whole stream
      // on a table other streams share. Versions and ids rise together
      // within a stream, so the rows are the same.
      values.push(stream);
      conditions.push(
        `version >= COALESCE((SELECT version FROM ${this._fqt} WHERE stream=$${values.length} AND name='${SNAP_EVENT}'${bound} ORDER BY id DESC LIMIT 1), -1)`
      );
    } else {
      conditions.push("id>-1");
    }
    if (stream) {
      values.push(stream);
      conditions.push(
        query.stream_exact
          ? `stream = $${values.length}`
          : this._matches("stream", stream, values)
      );
    }
    if (names !== undefined) {
      // `names: []` means "match no event names" — an empty
      // allow-list. `name = ANY('{}')` is always false, matching the
      // InMemory/SQLite semantics. Historically a truthy `names?.length`
      // guard dropped the empty filter and returned ALL — the opposite.
      values.push(names);
      conditions.push(`name = ANY($${values.length})`);
    }
    if (before !== undefined) {
      // `!== undefined` so a falsy-zero `before: 0` (strictly
      // "id < 0", i.e. match nothing) is honored, not dropped.
      values.push(before);
      conditions.push(`id<$${values.length}`);
    }
    if (created_after) {
      // `created` is stored at microsecond resolution, but a caller only
      // ever sees the millisecond a JS `Date` can hold — a row stamped
      // ...976999 reads back as ...976, so `created > '...976'` matched the
      // row against its own timestamp and returned it. Millisecond
      // is the resolution the whole contract is expressed in, so
      // strictly-after means "at least the next millisecond", which is what
      // InMemory and SQLite already do. Advancing the bound rather than
      // truncating the column keeps this a plain range scan on
      // (created, id), and fixes rows already written at microseconds.
      values.push(new Date(created_after.getTime() + 1).toISOString());
      conditions.push(`created>=$${values.length}`);
    }
    if (created_before) {
      values.push(created_before.toISOString());
      conditions.push(`created<$${values.length}`);
    }
    if (correlation) {
      values.push(correlation);
      conditions.push(`meta->>'correlation'=$${values.length}`);
    }
    if (!with_snaps) {
      conditions.push(`name <> '${SNAP_EVENT}'`);
    }
    sql += " WHERE " + conditions.join(" AND ");
    // A forward read of one stream orders by version (the same order, as
    // versions and ids rise together within a stream) so the page's LIMIT
    // seeks the (stream, version) index. Ordered by id, the planner walks the
    // pk from the cursor and filters every row other streams wrote since.
    sql +=
      query.stream_exact && stream && !backward
        ? " ORDER BY version ASC"
        : ` ORDER BY id ${backward ? "DESC" : "ASC"}`;
    if (limit) {
      values.push(limit);
      sql += ` LIMIT $${values.length}`;
    }
    return { sql, values };
  }

  async commit<E extends Schemas>(
    appends: readonly Append<E>[],
    meta: EventMeta
  ) {
    checkAppends(appends);
    if (!appends.length) return [];
    const written = this._tenant_written(appends, meta);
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
            this._fqt,
          ]
        : [names, datas, piis, versions, streams, meta, this._fqt];
      const params: unknown[] = this.config.notify
        ? [...base_params, this._channel, this._by, NOTIFY_MAX_PAYLOAD_BYTES]
        : base_params;
      // The tenant check takes the lock itself, so it looks once it has it.
      const lock = written
        ? `SELECT ${this._fqn_check}($${params.push(written.tenant)}) FROM (SELECT $7::text) AS fqt`
        : "SELECT pg_advisory_xact_lock(hashtext($7))";
      const sql = `WITH l AS (${lock}),
        ins AS (
          INSERT INTO ${this._fqt}(name, data, pii, stream, version, meta)
          ${insert_select}
          RETURNING *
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
        throw this._refusal(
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
              <> ALL (ARRAY(SELECT tenant FROM ${this._fqn} WHERE frozen_at IS NOT NULL))`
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
          FROM ${this._fqs} s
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
          FROM ${this._fqs} s2
          WHERE s2.stream IN (SELECT stream FROM combined)
            AND s2.blocked = false
            AND (s2.leased_by IS NULL OR s2.leased_until <= NOW())
            AND (s2.deferred_at IS NULL OR s2.deferred_at <= to_timestamp($6 / 1000.0))
            ${not_frozen("s2")}
          FOR UPDATE OF s2 SKIP LOCKED
        )
        UPDATE ${this._fqs} s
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
          INSERT INTO ${this._fqs} (stream, source, priority, lane, retry)
          SELECT s->>'stream',
                 s->>'source',
                 COALESCE((s->>'priority')::int, 0),
                 COALESCE(s->>'lane', 'default'),
                 -1
          FROM l, jsonb_array_elements($1::jsonb) AS s
          ON CONFLICT (stream) DO NOTHING
          `,
          [ordered, `${this._fqs}:marks`]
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
        // value alone. The WHERE keeps the no-op case free of dead tuples:
        // a row is rewritten only when one of the three would change.
        await client.query(
          `
          UPDATE ${this._fqs} t
          SET priority = GREATEST(t.priority, COALESCE((s->>'priority')::int, 0)),
              lane = CASE WHEN COALESCE((s->>'priority')::int, 0) >= t.priority
                          THEN COALESCE(s->>'lane', 'default')
                          ELSE t.lane END,
              correlated_at = GREATEST(t.correlated_at, (s->>'correlated_at')::int)
          FROM jsonb_array_elements($1::jsonb) AS s
          WHERE t.stream = s->>'stream'
            AND (COALESCE((s->>'priority')::int, 0) > t.priority
                 OR (t.lane <> COALESCE(s->>'lane', 'default')
                     AND COALESCE((s->>'priority')::int, 0) >= t.priority)
                 OR (s->>'correlated_at' IS NOT NULL
                     AND (t.correlated_at IS NULL
                          OR t.correlated_at < (s->>'correlated_at')::int)))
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
             UPDATE ${this._fqc} SET at = GREATEST(at, $1::int)
             WHERE key = '' AND $1::int IS NOT NULL
             RETURNING at
           )
           SELECT (SELECT COALESCE(MAX(at), -1) FROM ${this._fqs}) AS max,
                  COALESCE((SELECT at FROM shared),
                           (SELECT at FROM ${this._fqc} WHERE key = '')) AS correlated_at`,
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
           INSERT INTO ${this._fqc} AS c (key, at, leased_by, leased_until)
           SELECT $1,
                  GREATEST($2::int, -1,
                           (SELECT at FROM ${this._fqc} WHERE key = '')),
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
           UPDATE ${this._fqc} SET at = GREATEST(at, $2::int)
           WHERE key = '' AND $2::int IS NOT NULL
         )
         SELECT (SELECT COALESCE(MAX(at), -1) FROM ${this._fqs}) AS max,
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
      )
      UPDATE ${this._fqs} AS s
      SET
        at = i.at,
        retry = CASE WHEN i.due IS NULL THEN -1 ELSE i.retry END,
        leased_by = NULL,
        leased_until = NULL,
        deferred_at = CASE WHEN i.due IS NULL THEN NULL
                           ELSE to_timestamp(i.due / 1000.0) END
      FROM input i
      WHERE s.stream = i.stream AND s.leased_by = i.by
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
      )
      UPDATE ${this._fqs} AS s
      SET blocked = true, error = i.error, deferred_at = NULL
      FROM input i
      WHERE s.stream = i.stream AND s.leased_by = i.by AND s.blocked = false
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
      : this._filter_clause(input, params.length + 1);
    try {
      const { rowCount } = await this._pool.query(
        `UPDATE ${this._fqs} ${set} WHERE ${where ? `${where} AND ` : ""}${clause}`,
        [...params, ...values]
      );
      return rowCount ?? 0;
    } catch (error) {
      throw new StoreError(operation, { cause: error });
    }
  }

  // A `WHERE` fragment (without the keyword); `true` for an empty filter.
  private _filter_clause(
    filter: StreamFilter,
    start: number
  ): { clause: string; values: unknown[] } {
    const conditions: string[] = [];
    const values: unknown[] = [];
    if (filter.stream !== undefined) {
      values.push(filter.stream);
      conditions.push(
        filter.stream_exact
          ? `stream = $${start + values.length - 1}`
          : `stream ~ $${start + values.length - 1}`
      );
    }
    if (filter.source !== undefined) {
      conditions.push(`source IS NOT NULL`);
      values.push(filter.source);
      conditions.push(
        filter.source_exact
          ? `source = $${start + values.length - 1}`
          : `source ~ $${start + values.length - 1}`
      );
    }
    if (filter.blocked !== undefined) {
      values.push(filter.blocked);
      conditions.push(`blocked = $${start + values.length - 1}`);
    }
    if (filter.lane !== undefined) {
      values.push(filter.lane);
      conditions.push(`lane = $${start + values.length - 1}`);
    }
    return {
      clause: conditions.length ? conditions.join(" AND ") : "TRUE",
      values,
    };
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
    const { clause, values } = this._filter_clause(query ?? {}, 1);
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
    let sql = `SELECT stream, source, at, retry, blocked, error, leased_by, leased_until, priority, lane, deferred_at, correlated_at FROM ${this._fqs}`;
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
          `SELECT COALESCE(MAX(id), -1) AS m FROM ${this._fqt}`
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

  /** Heads only when no `count`/`names` is asked for; otherwise one full scan. */
  async query_stats<E extends Schemas>(
    input: string[] | Pick<StreamFilter, "stream" | "stream_exact">,
    options?: QueryStatsOptions<E>
  ): Promise<Map<string, StreamStats<E>>> {
    const exclude = options?.exclude ?? [];
    const want_tail = options?.tail ?? false;
    const want_count = options?.count ?? false;
    const want_names = options?.names ?? false;
    const before = options?.before;
    const after = options?.after;
    const stats_limit = options?.limit;
    const full_scan = want_count || want_names;

    // Empty array short-circuit — saves a round trip on a no-op.
    if (Array.isArray(input) && input.length === 0) {
      return new Map<string, StreamStats<E>>();
    }

    // Build WHERE clause + parameter list. Subscription-level filters
    // (source, blocked) are intentionally not accepted — events live in
    // the events table; subscription state in the streams table. For
    // "stats for blocked subscriptions" callers compose with
    // query_streams. So no JOIN here.
    const where: string[] = [];
    const params: unknown[] = [];

    if (Array.isArray(input)) {
      params.push(input);
      where.push(`e.stream = ANY($${params.length})`);
    } else if (input.stream !== undefined) {
      params.push(input.stream);
      where.push(
        input.stream_exact
          ? `e.stream = $${params.length}`
          : this._matches("e.stream", input.stream, params)
      );
    }
    if (exclude.length) {
      params.push(exclude);
      where.push(`e.name <> ALL($${params.length})`);
    }
    if (before !== undefined) {
      params.push(before);
      where.push(`e.id < $${params.length}`);
    }
    if (after !== undefined) {
      // Keyset pagination cursor — exclusive on stream name. Results are
      // ordered by stream ascending so callers chain
      // `[...map.keys()].at(-1)` as the next cursor.
      params.push(after);
      where.push(`e.stream > $${params.length}`);
    }

    const from_clause = `${this._fqt} e`;
    // Always emit a WHERE clause — `WHERE TRUE` short-circuits the
    // empty-filter case without a conditional branch on the generation
    // side. PG optimizes the trivial predicate out.
    const where_clause = `WHERE ${where.length ? where.join(" AND ") : "TRUE"}`;

    return full_scan
      ? this._query_stats_full_scan<E>(
          from_clause,
          where_clause,
          params,
          want_tail,
          want_count,
          want_names,
          stats_limit
        )
      : this._query_stats_heads_only<E>(
          from_clause,
          where_clause,
          params,
          want_tail,
          stats_limit
        );
  }

  // Index-only `DISTINCT ON` over `(stream, version)`: one row per stream,
  // not per event. Version order equals id order within a stream.
  private async _query_stats_heads_only<E extends Schemas>(
    from_clause: string,
    where_clause: string,
    params: unknown[],
    want_tail: boolean,
    stats_limit?: number
  ): Promise<Map<string, StreamStats<E>>> {
    const cols = `e.id, e.stream, e.version, e.name, e.data, e.created, e.meta`;
    // `DISTINCT ON (e.stream) ... ORDER BY e.stream` already yields one row
    // per stream in stream-name order, so a trailing LIMIT caps the number
    // of streams returned. The head and tail queries share the same
    // ordering, so the same LIMIT selects the identical first-N streams.
    const args = stats_limit !== undefined ? [...params, stats_limit] : params;
    const limit_clause =
      stats_limit !== undefined ? ` LIMIT $${args.length}` : "";
    const head_sql = `SELECT DISTINCT ON (e.stream) ${cols} FROM ${from_clause} ${where_clause} ORDER BY e.stream, e.version DESC${limit_clause}`;
    const tail_sql = want_tail
      ? `SELECT DISTINCT ON (e.stream) ${cols} FROM ${from_clause} ${where_clause} ORDER BY e.stream, e.version ASC${limit_clause}`
      : null;

    const [headRes, tailRes] = await Promise.all([
      this._pool.query<Committed<E, keyof E>>(head_sql, args),
      tail_sql
        ? this._pool.query<Committed<E, keyof E>>(tail_sql, args)
        : Promise.resolve(null),
    ]);

    const out = new Map<string, StreamStats<E>>();
    for (const row of headRes.rows) {
      out.set(row.stream, { head: row });
    }
    if (tailRes) {
      for (const row of tailRes.rows) {
        // Head and tail share the same WHERE, so any stream returning a
        // tail must also have returned a head — no null check needed.
        (
          out.get(row.stream) as {
            head: Committed<E, keyof E>;
            tail?: Committed<E, keyof E>;
          }
        ).tail = row;
      }
    }
    return out;
  }

  // One CTE scan gives counts, the name map, heads and tails together.
  private async _query_stats_full_scan<E extends Schemas>(
    from_clause: string,
    where_clause: string,
    params: unknown[],
    want_tail: boolean,
    want_count: boolean,
    want_names: boolean,
    stats_limit?: number
  ): Promise<Map<string, StreamStats<E>>> {
    const tail_cte = want_tail
      ? `, tails AS (SELECT DISTINCT ON (stream) * FROM ef ORDER BY stream, version ASC)`
      : "";
    const tail_join = want_tail
      ? `LEFT JOIN tails t ON t.stream = h.stream`
      : "";
    const tail_cols = want_tail
      ? `, t.id AS t_id, t.stream AS t_stream, t.version AS t_version,
           t.name AS t_name, t.data AS t_data, t.created AS t_created, t.meta AS t_meta`
      : "";

    const sql = `
      WITH ef AS (
        SELECT e.id, e.stream, e.version, e.name, e.data, e.created, e.meta
        FROM ${from_clause}
        ${where_clause}
      ),
      agg AS (
        SELECT stream,
               SUM(n)::int AS cnt,
               jsonb_object_agg(name, n) AS names
        FROM (
          SELECT stream, name, COUNT(*)::int AS n
          FROM ef
          GROUP BY stream, name
        ) t
        GROUP BY stream
      ),
      heads AS (
        SELECT DISTINCT ON (stream) * FROM ef ORDER BY stream, version DESC
      )
      ${tail_cte}
      SELECT
        h.id, h.stream, h.version, h.name, h.data, h.created, h.meta,
        a.cnt AS agg_count,
        a.names AS agg_names
        ${tail_cols}
      FROM heads h
      LEFT JOIN agg a ON a.stream = h.stream
      ${tail_join}
      ORDER BY h.stream
      ${stats_limit !== undefined ? `LIMIT $${params.length + 1}` : ""}
    `;

    const res = await this._pool.query<
      Record<string, unknown> & {
        stream: string;
        agg_count: number;
        agg_names: Record<string, number> | null;
      }
    >(sql, stats_limit !== undefined ? [...params, stats_limit] : params);

    const out = new Map<string, StreamStats<E>>();
    for (const row of res.rows) {
      const stats: {
        head: Committed<E, keyof E>;
        tail?: Committed<E, keyof E>;
        count?: number;
        names?: Record<string, number>;
      } = {
        head: to_committed<E>(row),
      };
      if (want_tail && row.t_id !== undefined && row.t_id !== null)
        stats.tail = to_committed<E>(row, "t_");
      if (want_count) stats.count = row.agg_count;
      // `agg_names` is non-null when this row exists: heads and agg are
      // both built from the same `ef` CTE, so any stream in heads has
      // at least one matching event and `jsonb_object_agg` returns an
      // object (never null) for that group.
      if (want_names) stats.names = row.agg_names as Record<string, number>;
      out.set(row.stream, stats as StreamStats<E>);
    }
    return out;
  }

  // `Store.notify`, bound only when `config.notify` is set. One dedicated
  // LISTEN client per store (a new call replaces the old); this store's own
  // commits are skipped by `_by`. Self-heals after a client `error` with
  // capped backoff, polling in between.
  private async _subscribe_notifications(
    handler: (notification: StoreNotification) => void
  ): Promise<NotifyDisposer> {
    // Close any prior subscription so callers don't silently double-listen.
    await this._teardown_listen();

    // Remember the caller's handler so the self-healing reconnect path
    // can re-establish LISTEN on a fresh client after a
    // connection blip without the caller re-subscribing.
    this._notify_handler = handler;
    try {
      await this._open_listen(handler);
    } catch (err) {
      // Initial LISTEN failed — leave no half-set state behind so the
      // orchestrator's wireNotify sees a clean rejection.
      this._notify_handler = undefined;
      throw err;
    }

    return async () => {
      // No-op when this disposer is stale (a later notify() call already
      // tore the subscription down and replaced the handler).
      if (this._notify_handler !== handler) return;
      await this._teardown_listen();
    };
  }

  // Shared by subscribe and reconnect; a failure destroys the client so nothing leaks.
  private async _open_listen(
    handler: (notification: StoreNotification) => void
  ): Promise<void> {
    const client = await this._client("notify");
    const on_notification = (msg: pg.Notification) => {
      // Channel filter: this client only `LISTEN`s on `this._channel`,
      // but pg-pool can in theory deliver buffered notifications when a
      // connection is reused — guard rather than trust.
      if (msg.channel !== this._channel) return;
      if (!msg.payload) return;
      let parsed: { by?: unknown };
      try {
        parsed = JSON.parse(msg.payload);
      } catch (err) {
        // A malformed payload is a bug somewhere upstream — log and skip
        // instead of tearing down the listener.
        logger.error(
          { err, payload: msg.payload },
          "act_commit: malformed payload, skipping"
        );
        return;
      }
      // Self-filter: skip notifications that originated from this same
      // store instance. This is what gives `notified` its cross-process
      // semantic — local commits already arm the drain via `do()`.
      if (parsed.by === this._by) return;
      const notification = parseNotification(parsed);
      if (!notification) {
        logger.error(
          { payload: msg.payload },
          "act_commit: payload holds no notification, skipping"
        );
        return;
      }
      // Adapter-level robustness: a throwing handler must not tear
      // down the dedicated LISTEN client. The orchestrator wraps its
      // own `notified` emit + drain wakeup separately
      // (`Act._wire_notify`) — defense in depth, with each layer
      // protecting its own resources. Direct callers of
      // `store.notify(handler)` (tests, custom integrations) inherit
      // the adapter wrap.
      try {
        handler(notification);
      } catch (err) {
        logger.error(err, "act_commit: handler threw, listener preserved");
      }
    };
    // The dedicated LISTEN client loses node-postgres's idle-error guard
    // on checkout, so an unhandled `error` (backend restart, failover,
    // network drop) would crash the process. Handle it: log,
    // tear the dead client down, and schedule a re-LISTEN with capped
    // backoff. Between attempts the store degrades to the poll path.
    const on_error = (err: Error) => {
      logger.error(err, "act_commit: LISTEN client errored, reconnecting");
      this._reconnect();
    };
    client.on("notification", on_notification);
    client.on("error", on_error);
    try {
      await client.query(`LISTEN ${this._channel}`);
    } catch (err) {
      client.removeListener("notification", on_notification);
      client.removeListener("error", on_error);
      client.release(true);
      throw err;
    }
    // Disposal may have won the race while this open was in flight.
    // `_teardown_listen` answers "is there a subscription?" by
    // looking at `_listen_client`, which is undefined for the whole
    // duration of an open — so a teardown landing in this window returned
    // early, and `pool.end()` is now waiting on the very client held here.
    // Handing it back is what lets `dispose()` finish; keeping it would
    // also resurrect a LISTEN on a store that was already disposed.
    //
    // `_notify_handler` is the signal because teardown clears it first and
    // `_subscribe_notifications` sets it before calling this, so it is
    // present on both the initial and the reconnect path.
    if (this._notify_handler === undefined) {
      client.removeListener("notification", on_notification);
      client.removeListener("error", on_error);
      client.release(true);
      return;
    }
    this._listen_client = client;
    this._listen_handler = on_notification;
    this._listen_error_handler = on_error;
    // A healthy LISTEN resets the backoff so the next blip starts fresh.
    this._reconnect_attempts = 0;
  }

  // Bails once disposed (`_notify_handler` cleared), so nothing fires after teardown.
  private _reconnect(): void {
    const handler = this._notify_handler;
    // Disposed (or torn down by a re-subscribe) while the error fired —
    // nothing to reconnect.
    if (!handler) return;
    // Detach and destroy the dead client. Its listeners are gone once
    // `_teardown_listen` runs, but the error already fired, so just drop
    // it — do not run UNLISTEN on a broken connection.
    if (this._listen_client) {
      const dead = this._listen_client;
      dead.removeListener("notification", this._listen_handler!);
      dead.removeListener("error", this._listen_error_handler!);
      // A node-postgres socket routinely emits `error` more than once on
      // teardown (in-flight LISTEN rejection, then the ECONNRESET/end that
      // follows). `release(true)` destroys the connection but does not
      // synchronously silence the socket, so the client must never be
      // listener-less: an unhandled second `error` re-raises as an uncaught
      // exception — a process crash. Attach a
      // swallow listener that lives until the destroyed client is GC'd.
      dead.on("error", swallow_error);
      this._listen_handler = undefined;
      this._listen_error_handler = undefined;
      this._listen_client = undefined;
      dead.release(true);
    }
    const delay = Math.min(
      NOTIFY_RECONNECT_MAX_MS,
      NOTIFY_RECONNECT_BASE_MS * 2 ** this._reconnect_attempts
    );
    this._reconnect_attempts++;
    // A second error (or the recursive `.catch` reconnect) must not leave two
    // live timers racing to re-LISTEN — cancel any pending one before we
    // reassign. `_teardown_listen` clears it on disposal.
    if (this._reconnect_timer) clearTimeout(this._reconnect_timer);
    this._reconnect_timer = setTimeout(() => {
      this._reconnect_timer = undefined;
      // Re-check: disposal may have won the race after the timer fired.
      const current = this._notify_handler;
      if (!current) return;
      this._open_listen(current).catch((err) => {
        logger.error(err, "act_commit: LISTEN reconnect failed, retrying");
        this._reconnect();
      });
    }, delay);
    // Don't keep the event loop alive purely for a reconnect attempt —
    // a process that has nothing else to do should still be able to exit.
    this._reconnect_timer.unref?.();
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
      await this._lock_log(client);
      if (this.config.cell) {
        const { rows } = await client.query<CellTenant>(
          `SELECT tenant, frozen_at FROM ${this._fqn} WHERE tenant = ANY($1)`,
          [targets.map(({ stream }) => tenant_of(stream))]
        );
        const known = new Map(rows.map((row) => [row.tenant, row]));
        for (const { stream } of targets) {
          const tenant = tenant_of(stream);
          if (tenant === undefined) continue;
          const row = known.get(tenant);
          if (!row || row.frozen_at)
            throw this._refusal("truncate", tenant, stream, !!row);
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
           FROM ${this._fqt}
           WHERE stream = $1 AND name = $2 AND created < $3
             AND ($4::int IS NULL OR id <= $4)
           ORDER BY id DESC LIMIT 1`,
          [stream, SNAP_EVENT, before, max_id ?? null]
        );
        if (!rows.length) continue;
        const boundary = rows[0] as Committed<Schemas, keyof Schemas>;
        const { rowCount } = await client.query(
          `DELETE FROM ${this._fqt} WHERE stream = $1 AND id < $2`,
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
          `DELETE FROM ${this._fqt} WHERE stream = $1`,
          [stream]
        );
        const seed = seedEvent(snapshot, meta);
        const { rows } = await client.query(
          `INSERT INTO ${this._fqt}(name, data, stream, version, created, meta)
           VALUES($1, $2, $3, 0, now(), $4) RETURNING *`,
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
        await this._lock_log(client);
        const { rows } = await client.query<CellTenant>(
          `SELECT tenant, frozen_at FROM ${this._fqn}`
        );
        // A restore replaces the whole log, a frozen tenant's part too.
        const frozen = rows.find((row) => row.frozen_at);
        if (frozen)
          throw this._refusal(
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
        `TRUNCATE TABLE ${this._fqt} RESTART IDENTITY CASCADE`
      );
      await client.query(`TRUNCATE TABLE ${this._fqs}`);
      // The restored log is renumbered from 1, so every correlate checkpoint
      // (an event id) starts over in the same transaction, or correlate
      // would resume above the restored events and never resolve their
      // reactions. Correlator leases are kept.
      await client.query(`UPDATE ${this._fqc} SET at = -1`);
      await driver(async (event) => {
        const tenant = tenant_of(event.stream);
        if (admitted && tenant !== undefined && !admitted.has(tenant))
          throw this._refusal("restore", tenant, event.stream, false);
        // The source yields plaintext events; encode them like commit.
        const { rows } = await client.query<{ id: number }>(
          `INSERT INTO ${this._fqt}(name, data, pii, stream, version, created, meta)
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

  /** Row-level locks only. Disk space returns via autovacuum (`VACUUM FULL` for strict deletion). */
  async forget_pii(stream: string): Promise<number> {
    const r = await this._pool.query(
      `UPDATE ${this._fqt} SET pii = NULL WHERE stream = $1 AND pii IS NOT NULL`,
      [stream]
    );
    return r.rowCount ?? 0;
  }
}

/**
 * Copies a frozen tenant from one cell to another, which may be in another
 * database. Freezes it in `from`, and copies its events and subscriptions to
 * `to` in one transaction, where it arrives frozen. `admit` it in `to` when
 * requests go there, then `purge` it from `from`, which this never deletes.
 *
 * Events keep their version and time, and get new ids. Every reaction keeps
 * its place, with its retries, timers and blocks: what it has done isn't done
 * again. A timer fires with the next work of its lane once it is due, or by
 * itself on a machine started after the move. Sensitive data is read with the key of `from` and written with the
 * key of `to`. The cell's commits wait only while the copy is inserted.
 *
 * If it fails, `from` has everything and `to` has what it had before. Call it
 * again: a frozen copy in `to` is replaced. To call the move off, `purge` it
 * from `to` and `admit` it in `from`.
 *
 * @throws NonRetryableError when `from` hasn't admitted the tenant, when `to`
 *   already writes for it, or when both are the same store
 * @throws StoreError while one of its reactions is running; try again
 */
export function relocate(
  tenant: string,
  from: PostgresStore,
  to: PostgresStore
): Promise<RelocateResult> {
  // biome-ignore lint/complexity/useLiteralKeys: reaches a private method
  return to["_receive"](tenant, from);
}
