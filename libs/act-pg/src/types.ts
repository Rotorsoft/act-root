import type { Encryption } from "@rotorsoft/act-crypto";
import type pg from "pg";

/** The public types of this package. */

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
