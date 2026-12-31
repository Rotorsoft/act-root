/**
 * A short-lived client for the readers that query the framework's own
 * tables, on the same terms the store connected with.
 */
import pg from "pg";

/** What a reader needs to reach the connected Postgres. */
export type PgTarget = {
  readonly host: string;
  readonly port: number;
  readonly database: string;
  readonly user: string;
  readonly password: string;
  /** TLS as the store connected: without it, a managed Postgres refuses. */
  readonly ssl?: boolean;
  readonly sslInsecure?: boolean;
};

export function pgClient(config: PgTarget): pg.Client {
  return new pg.Client({
    host: config.host,
    port: config.port,
    database: config.database,
    user: config.user,
    password: config.password,
    connectionTimeoutMillis: 3_000,
    // Mapped here rather than shared with the router's `resolveSslConfig` on
    // purpose: that one warns about the verification opt-out, and these
    // clients are rebuilt on every poll of a panel.
    ...(config.ssl ? { ssl: { rejectUnauthorized: !config.sslInsecure } } : {}),
  });
}
