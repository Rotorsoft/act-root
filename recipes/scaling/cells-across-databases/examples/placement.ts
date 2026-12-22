/**
 * Placement by load: which database takes the next sign-up, which ones are
 * full, and which tenants to move out of a busy one.
 *
 * A database is full when its Postgres is, so tenant counts don't decide it.
 * Three numbers do, each read per database:
 *
 * - commits per second, from act-otel's `act_events_committed_total`, which
 *   `instrument(app, { labels: { cell } })` counts on every machine
 * - storage, from `pg_database_size`
 * - reaction lag: targets with work they haven't done yet
 */
import type { Pool, PoolClient } from "pg";
import type { Directory } from "./directory.js";

export type Load = {
  database: string;
  commitsPerSecond: number;
  bytes: number;
  /** Reaction targets with events they haven't handled yet. */
  lagging: number;
  tenants: number;
};

/** Past any of these, a database takes no more sign-ups. */
export type Limits = {
  commitsPerSecond: number;
  bytes: number;
  lagging: number;
};

/** What `gauge` reads from one deployment. */
export type Gauged = {
  name: string;
  /** A user of that database. Operator reads here cover every tenant. */
  pool: Pool;
  cells: string[];
  /** The `/metrics` pages of its machines, as Prometheus would scrape them. */
  metrics: () => Promise<string[]>;
};

// Runs operator SQL across every tenant: outside a request, row-level security
// needs to be told so.
export async function everyTenant<T>(
  pool: Pool,
  work: (client: PoolClient) => Promise<T>
) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN READ ONLY");
    await client.query("SELECT set_config('act.tenant', ':', true)");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

// Every machine counts its own commits, so the database's count is their sum.
const COMMITTED = /^act_events_committed_total\{[^}]*\}\s+(\d+(?:\.\d+)?)/gm;
const committed = (pages: string[]) =>
  pages.reduce(
    (sum, page) =>
      sum +
      [...page.matchAll(COMMITTED)].reduce((n, [, v]) => n + Number(v), 0),
    0
  );

/**
 * Reads one database's load. The rate is over the time since the last call,
 * as Prometheus would give it with `rate(...)`; the first call reports 0.
 *
 * With Prometheus, read the same numbers there instead:
 * `sum by (database) (rate(act_events_committed_total[5m]))`, with a
 * `database` label on each deployment's scrape job.
 */
export function gauge(deployment: Gauged) {
  let last: { at: number; count: number } | undefined;
  return async (): Promise<Load> => {
    const count = committed(await deployment.metrics());
    const at = performance.now();
    const commitsPerSecond =
      last && at > last.at ? ((count - last.count) * 1000) / (at - last.at) : 0;
    last = { at, count };
    const { bytes, lagging, tenants } = await everyTenant(
      deployment.pool,
      async (client) => {
        const size = await client.query<{ bytes: string }>(
          "SELECT pg_database_size(current_database()) AS bytes"
        );
        let lagging = 0;
        for (const cell of deployment.cells) {
          const { rows } = await client.query<{ n: number }>(
            `SELECT count(*)::int AS n FROM "${cell}".events_streams
             WHERE at < correlated_at AND NOT blocked`
          );
          lagging += rows[0].n;
        }
        const { rows } = await client.query<{ n: number }>(
          "SELECT count(*)::int AS n FROM act.tenants WHERE cell = ANY($1)",
          [deployment.cells]
        );
        return {
          bytes: Number(size.rows[0].bytes),
          lagging,
          tenants: rows[0].n,
        };
      }
    );
    return {
      database: deployment.name,
      commitsPerSecond,
      bytes,
      lagging,
      tenants,
    };
  };
}

/** Why a database is full, or nothing when it isn't. */
export const full = (load: Load, limits: Limits): string[] => [
  ...(load.commitsPerSecond > limits.commitsPerSecond
    ? [`${load.commitsPerSecond.toFixed(0)} commits/s`]
    : []),
  ...(load.bytes > limits.bytes ? [`${load.bytes} bytes`] : []),
  ...(load.lagging > limits.lagging ? [`${load.lagging} targets behind`] : []),
];

/**
 * Opens and closes each database to sign-ups by its load. Run it every minute
 * or so. A database that closes keeps every tenant it has. Never closes the
 * last one that is open: sign-ups would fail, and that is a page, not a rule.
 */
export async function review(
  directory: Directory,
  loads: Load[],
  limits: Limits
) {
  const decisions = loads.map((load) => ({
    database: load.database,
    reasons: full(load, limits),
  }));
  const open = decisions.filter(({ reasons }) => !reasons.length);
  for (const { database, reasons } of decisions)
    await directory.accept(database, !reasons.length || !open.length);
  return decisions;
}

/**
 * A `pick` for the edge: of the databases that take sign-ups, the one with the
 * fewest commits per second, then the fewest tenants.
 */
export const leastLoaded =
  (latest: () => ReadonlyMap<string, Load>) => (accepting: string[]) => {
    const loads = latest();
    const rank = (name: string) => loads.get(name);
    return [...accepting].sort(
      (a, b) =>
        (rank(a)?.commitsPerSecond ?? 0) - (rank(b)?.commitsPerSecond ?? 0) ||
        (rank(a)?.tenants ?? 0) - (rank(b)?.tenants ?? 0)
    )[0];
  };

/**
 * The tenants of one database with the most commits lately: the ones to move
 * out of a busy database. Moving the busiest few frees the most for the least
 * copying.
 */
export const busiest = (
  deployment: Pick<Gauged, "pool" | "cells">,
  { minutes = 5, limit = 5 } = {}
) =>
  everyTenant(deployment.pool, async (client) => {
    const { rows } = await client.query<{ tenant: string; commits: number }>(
      `SELECT tenant, count(*)::int AS commits FROM (${deployment.cells
        .map(
          (cell) =>
            `SELECT tenant FROM "${cell}".events
             WHERE tenant IS NOT NULL
               AND created > now() - make_interval(mins => $1)`
        )
        .join(" UNION ALL ")}) recent
       GROUP BY tenant ORDER BY commits DESC, tenant LIMIT $2`,
      [minutes, limit]
    );
    return rows;
  });
