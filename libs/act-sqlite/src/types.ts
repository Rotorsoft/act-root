import type { InStatement, ResultSet } from "@libsql/client";
import type { Encryption } from "@rotorsoft/act-crypto";

/**
 * SQLite store configuration
 */
export interface SqliteConfig {
  /**
   * libSQL connection URL. **Required — there is no default.**
   *
   * Accepted forms:
   *
   * - `file:myapp.db` — a local database file, relative or absolute.
   *   This is the shape an embedded deployment wants.
   * - `libsql://…` / `https://…` — a remote libSQL server, paired with
   *   {@link SqliteConfig.authToken}.
   * - `:memory:` / `file::memory:` — an in-memory database. Normalized
   *   to `file::memory:?cache=shared`, because libSQL hands every
   *   *connection* its own private database otherwise and the client
   *   does not pin statements to one connection — DDL would land in a
   *   database later statements cannot see, so writes would be accepted
   *   and then silently lost. Shared cache is the only in-memory mode
   *   that round-trips, and it comes with a caveat worth knowing: it is
   *   **one database per process**, shared by every store pointed at
   *   it, and it outlives {@link SqliteStore.dispose}. For isolated
   *   throwaway state prefer `InMemoryStore` from `@rotorsoft/act`, or
   *   give each store its own `file:` path.
   *
   * `file::memory:?cache=private` is rejected at construction — it is
   * the failure mode above, spelled out explicitly.
   */
  url: string;
  /** Auth token for libSQL server connections (optional) */
  authToken?: string;
  /**
   * Adapter-layer encryption for the `events.pii` column.
   * Optional — when present, every non-null PII payload is encrypted
   * before INSERT and decrypted on every read; when absent, the
   * column is stored and read as plaintext (the framework's default
   * behavior).
   *
   * Cipher and wire format come from `@rotorsoft/act-crypto`:
   * AES-256-GCM with a versioned, base64-encoded format. The TEXT
   * column stores `JSON.stringify(...)`-ed values either way, so
   * encrypted writes land as a JSON-stringified base64 string and
   * plaintext writes as a JSON-stringified object. The read path
   * discriminates by `typeof` after `JSON.parse` — strings get
   * decrypted, objects pass through — which makes mixed-data
   * rollouts transparent.
   *
   * With `keyId`, each group of streams (one customer's, say) has its own
   * key. Deleting a key makes its values read as erased, in backups too,
   * and refuses new writes that need it.
   *
   * `forget_pii` semantics are unchanged: the column is set to
   * `NULL` regardless of whether the prior value was plaintext or
   * ciphertext.
   *
   * Encryption at rest at the **storage** layer (SQLite SEE, an
   * encrypted volume, OS-level FDE) composes orthogonally with
   * adapter-layer encryption. See
   * `docs/docs/guides/pii-encryption-at-rest.md` for the decision
   * matrix.
   */
  pii_encryption?: Encryption;
}

/** Runs one statement in its turn. Internal. */
export type Exec = (stmt: InStatement) => Promise<ResultSet>;
