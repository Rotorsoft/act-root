import type { StoreNotification } from "@rotorsoft/act";
import type { Encryption } from "@rotorsoft/act-crypto";
import type pg from "pg";

/** The types of this package. `index.ts` lists the public ones. */

/** The options of `PostgresStore`. */
export type Config = Readonly<{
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
   * digits, starting with a letter. `schema` defaults to it. The cells of one
   * database share the table `act.tenants`, which says where each tenant lives,
   * so a name belongs to one cell.
   *
   * With it, the store refuses to write for a tenant it hasn't admitted or
   * has frozen, to two tenants in one commit, and to a tenant because of
   * another tenant's event. Streams without a `:` belong to the cell and are
   * always accepted.
   *
   * It also keeps the tenants apart with row-level security: while an actor
   * with a `tenant` is acting, the events and every table of the cell with a
   * `tenant` column show and accept only that tenant's rows. An actor without
   * one is refused. Connect as an ordinary user, since Postgres skips the
   * policies for a superuser.
   */
  cell?: string;
}> &
  pg.PoolConfig;

/** A tenant a cell has admitted; `frozen_at` is set while it is frozen. */
export type CellTenant = {
  readonly tenant: string;
  readonly frozen_at?: Date;
};

/** Where a tenant lives. */
export type TenantHome = CellTenant & { readonly cell: string };

/** What `PostgresStore.purge` deleted. */
export type PurgeResult = {
  readonly events: number;
  /** The streams they were in, by name. */
  readonly streams: string[];
};

/** What `relocate` copied. */
export type RelocateResult = {
  readonly events: number;
  readonly subscriptions: number;
  /**
   * The targets in the new cell that serve every tenant and may read these
   * events, by name. They see the copied events as new.
   */
  readonly shared_targets: string[];
};

// Internal from here on.

// A store's tables and functions, as SQL names them.
export type Tables = {
  schema: string;
  table: string;
  cell: string | undefined;
  events: string;
  streams: string;
  // Correlate checkpoint table — one row per correlator.
  correlated: string;
  // With `cell`: the function that checks a tenant, and the one that says whose
  // rows a statement may touch.
  check: string;
  tenant: string;
  // Set when the store announces its commits.
  channel: string | undefined;
};

// The tables of a store with a cell, and the name of that cell.
export type Cell = Tables & { name: string };

// A frozen tenant's subscription, as `resting` reads it.
export type Resting = {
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

// One store of a `relocate`.
export type Side = {
  cell: Cell;
  pool: pg.Pool;
  client: Connect;
  tx: <T>(work: (client: pg.PoolClient) => Promise<T>) => Promise<T>;
  encode_pii: (
    stream: string,
    pii: Readonly<Record<string, unknown>> | null
  ) => Promise<string | null>;
  decode_pii: (row: { stream: string; pii?: unknown }) => Promise<void>;
};

// Takes a connection from a pool.
export type Connect = () => Promise<pg.PoolClient>;
// How `pool.query` takes one.
export type Done = (
  error: Error | undefined,
  client: pg.PoolClient | undefined,
  done: (release?: any) => void
) => void;

// Receives the commits of other stores.
export type Handler = (notification: StoreNotification) => void;

// Where a `Listener` hears them.
export type ListenSource = {
  channel: string;
  // Marks this store's own commits, which are skipped.
  by: string;
  connect: Connect;
};
