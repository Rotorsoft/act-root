import {
  type Append,
  type EventMeta,
  NonRetryableError,
  type Schemas,
  StoreError,
} from "@rotorsoft/act";
import type pg from "pg";
import type { CellTenant, PurgeResult, TenantHome } from "./types.js";
import { lock_log } from "./utils.js";

// A cell's name and its tables, as SQL names them.
export type Cell = {
  name: string;
  events: string;
  streams: string;
  correlated: string;
  // The function that says whose rows a statement may touch.
  tenant: string;
  // Set when the store announces commits.
  channel: string | undefined;
};

// The cell each tenant of this database lives in. One table for all the cells,
// so a tenant can't live in two.
export const TENANTS = `"act"."tenants"`;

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
  client: () => Promise<pg.PoolClient>;
  tx: <T>(work: (client: pg.PoolClient) => Promise<T>) => Promise<T>;
  encode_pii: (
    stream: string,
    pii: Readonly<Record<string, unknown>> | null
  ) => Promise<string | null>;
  decode_pii: (row: { stream: string; pii?: unknown }) => Promise<void>;
};

// The tenant a stream belongs to; `undefined` for a stream of the cell itself.
export const tenant_of = (stream: string): string | undefined => {
  const end = stream.indexOf(":");
  return end < 0 ? undefined : stream.slice(0, end);
};

// The one tenant whose streams a pattern can match, when its start says so:
// `^acme:` with nothing optional about it. A `|` anywhere may match others.
export const pattern_tenant = (pattern: string): string | undefined =>
  pattern.includes("|")
    ? undefined
    : /^\^([^\\.^$*+?()[\]{}:]+):(?![*+?{])/.exec(pattern)?.[1];

// SQLSTATEs the tenant check raises.
export const TENANT_UNKNOWN = "ACT01";
export const TENANT_FROZEN = "ACT02";

// Core prefixes the source stream with this to name its autoclose target.
const AUTOCLOSE_PREFIX = "__autoclose__:";

// SQL: the tenant of a stream; NULL for a stream of the cell itself.
export const stream_tenant = (stream: string): string =>
  `CASE WHEN strpos(${stream}, ':') > 0 THEN split_part(${stream}, ':', 1) END`;

// SQL: the tenant of a reaction target; NULL for a target of the cell.
export const target_tenant = (column: string): string => {
  return stream_tenant(`replace(${column}, '${AUTOCLOSE_PREFIX}', '')`);
};

// An unknown tenant can't start to work, so a reaction blocks at once. A
// freeze ends, so the reaction retries.
export function refusal(
  cell: string | undefined,
  operation: string,
  tenant: string,
  stream: string,
  frozen: boolean
): Error {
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
export function tenant_written<E extends Schemas>(
  cell: string | undefined,
  appends: readonly Append<E>[],
  meta: EventMeta
): { tenant: string; stream: string } | undefined {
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

// Gives a tenant that is new to the database its row, or takes the one it has.
// Returns since when it is frozen, if it is. The row stays locked until the
// transaction ends.
export async function claim_tenant(
  client: pg.PoolClient,
  cell: Cell,
  tenant: string,
  frozen: boolean
): Promise<Date | null> {
  // Updates nothing: it locks the row that is there, and returns it.
  const { rows } = await client.query<{ cell: string; frozen_at: Date | null }>(
    `INSERT INTO ${TENANTS} (tenant, cell, frozen_at)
     VALUES ($1, $2, CASE WHEN $3 THEN now() END)
     ON CONFLICT (tenant) DO UPDATE SET tenant = excluded.tenant
     RETURNING cell, frozen_at`,
    [tenant, cell.name, frozen]
  );
  if (rows[0].cell !== cell.name)
    throw new NonRetryableError(
      `Cell "${cell.name}" can't take "${tenant}", which lives in cell "${rows[0].cell}"`
    );
  return rows[0].frozen_at;
}

export async function admit_tenant(
  client: pg.PoolClient,
  cell: Cell,
  tenant: string
): Promise<void> {
  if (!(await claim_tenant(client, cell, tenant, false))) return;
  await client.query(
    `UPDATE ${TENANTS} SET frozen_at = NULL WHERE tenant = $1`,
    [tenant]
  );
  if (!cell.channel) return;
  // A drain that claimed nothing sleeps until an event it reacts to is
  // announced, so announce what waited, and what a relocate brought that
  // correlate hasn't read, once per event name. No `by`:
  // this store's own app has to hear it too.
  await client.query(
    `WITH since AS (
       SELECT LEAST(min(s.at), (SELECT at FROM ${cell.correlated} WHERE key = '')) AS at
       FROM ${cell.streams} s
       WHERE ${target_tenant("s.stream")} = $1
         AND blocked = false AND at < correlated_at
     ), waited AS (
       SELECT DISTINCT ON (e.name) e.id, e.name, e.stream
       FROM ${cell.events} e, since
       WHERE e.tenant = $1
         AND e.id > since.at
       ORDER BY e.name, e.id DESC
     )
     SELECT pg_notify($2, json_build_object(
       'stream', stream,
       'events', json_build_array(json_build_object('id', id, 'name', name))
     )::text) FROM waited`,
    [tenant, cell.channel]
  );
}

export async function freeze_tenant(
  client: pg.PoolClient,
  cell: Cell,
  tenant: string
): Promise<void> {
  // The commit lock: the commits ahead of it land first, and the ones
  // behind it check the tenant after this is committed.
  await lock_log(client, cell.events);
  const { rowCount } = await client.query(
    `UPDATE ${TENANTS} SET frozen_at = COALESCE(frozen_at, now())
     WHERE tenant = $1 AND cell = $2`,
    [tenant, cell.name]
  );
  if (!rowCount)
    throw new NonRetryableError(
      `Cell "${cell.name}" hasn't admitted "${tenant}", so there is nothing to freeze`
    );
}

export async function purge_tenant(
  client: pg.PoolClient,
  cell: Cell,
  tenant: string
): Promise<PurgeResult> {
  // No commit lock: the freeze keeps the tenant's writes out, and the row
  // lock `resting` takes keeps `admit` from lifting it before the end.
  await resting(client, cell, "purge", tenant);
  const purged = await erase(client, cell, "purge", tenant);
  await client.query(`DELETE FROM ${TENANTS} WHERE tenant = $1`, [tenant]);
  return purged;
}

// Deletes what a cell holds of a tenant, wherever the tenant lives.
export async function erase(
  client: pg.PoolClient,
  cell: Cell,
  operation: string,
  tenant: string
): Promise<PurgeResult> {
  const targets = await idle(client, cell, operation, tenant);
  await client.query(`DELETE FROM ${cell.streams} WHERE stream = ANY($1)`, [
    targets.map(({ stream }) => stream),
  ]);
  const { rows } = await client.query<{ stream: string; events: number }>(
    `WITH deleted AS (
       DELETE FROM ${cell.events}
       WHERE tenant = $1
       RETURNING stream
     )
     SELECT stream, count(*)::int AS events FROM deleted
     GROUP BY stream ORDER BY stream`,
    [tenant]
  );
  return {
    events: rows.reduce((sum, { events }) => sum + events, 0),
    streams: rows.map(({ stream }) => stream),
  };
}

// A frozen tenant's subscriptions, refused while a worker runs one. In a
// transaction, their rows and the freeze stay as they are until it ends.
export async function resting(
  db: pg.Pool | pg.PoolClient,
  cell: Cell,
  operation: string,
  tenant: string
): Promise<Resting[]> {
  const { rows: admitted } = await db.query<CellTenant>(
    `SELECT frozen_at FROM ${TENANTS} WHERE tenant = $1 AND cell = $2 FOR UPDATE`,
    [tenant, cell.name]
  );
  if (!admitted[0]?.frozen_at)
    throw new NonRetryableError(
      `Cell "${cell.name}" can ${operation} only a frozen tenant, and "${tenant}" isn't one`
    );
  return idle(db, cell, operation, tenant);
}

// The tenant's subscriptions in a cell. One that is running refuses the
// operation; a blocked one isn't running, though it keeps its lease.
async function idle(
  db: pg.Pool | pg.PoolClient,
  cell: Cell,
  operation: string,
  tenant: string
): Promise<Resting[]> {
  const { rows } = await db.query<Resting>(
    `SELECT stream, source, at, retry, blocked, error, priority, lane,
            to_json(deferred_at) AS deferred_at, correlated_at,
            NOT blocked AND leased_by IS NOT NULL AND leased_until > NOW() AS leased
     FROM ${cell.streams} s WHERE ${target_tenant("s.stream")} = $1
     ORDER BY s.stream FOR UPDATE`,
    [tenant]
  );
  const running = rows.find(({ leased }) => leased);
  if (running)
    throw new StoreError(operation, {
      cause: new Error(
        `A worker of cell "${cell.name}" is still running "${running.stream}". Try again when it is done`
      ),
    });
  return rows;
}

export async function list_tenants(
  db: pg.Pool,
  cell: Cell
): Promise<CellTenant[]> {
  const { rows } = await db.query<{
    tenant: string;
    frozen_at: Date | null;
  }>(
    `SELECT tenant, frozen_at FROM ${TENANTS} WHERE cell = $1 ORDER BY tenant`,
    [cell.name]
  );
  return rows.map(({ tenant, frozen_at }) =>
    frozen_at ? { tenant, frozen_at } : { tenant }
  );
}

export async function locate_tenant(
  db: pg.Pool,
  tenant: string
): Promise<TenantHome | undefined> {
  const { rows } = await db.query<{ cell: string; frozen_at: Date | null }>(
    `SELECT cell, frozen_at FROM ${TENANTS} WHERE tenant = $1`,
    [tenant]
  );
  if (!rows[0]) return undefined;
  const { cell, frozen_at } = rows[0];
  return frozen_at ? { tenant, cell, frozen_at } : { tenant, cell };
}

// Makes the table, and moves in the list that this cell kept by itself before.
// A tenant that two such lists name, in the middle of a move, lives where it
// wasn't frozen.
export async function seed_tenants(
  client: pg.PoolClient,
  cell: string,
  list: string | undefined
): Promise<void> {
  const { rows } = await client.query<{ missing: boolean }>(
    `SELECT to_regclass('${TENANTS}') IS NULL AS missing`
  );
  if (rows[0].missing) {
    // Two cells may start at once. The read refreshes the catalog, as in `seed`.
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('${TENANTS}'))`);
    await client.query("SELECT 1 FROM pg_catalog.pg_namespace LIMIT 1");
    await client.query(
      `CREATE SCHEMA IF NOT EXISTS "act";
       CREATE TABLE IF NOT EXISTS ${TENANTS} (
         tenant text PRIMARY KEY,
         cell text NOT NULL,
         frozen_at timestamptz
       );
       CREATE INDEX IF NOT EXISTS tenants_cell_ix ON ${TENANTS} (cell, tenant);
       CREATE INDEX IF NOT EXISTS tenants_frozen_ix ON ${TENANTS} (tenant)
         WHERE frozen_at IS NOT NULL;`
    );
  }
  if (!list) return;
  await client.query(
    `INSERT INTO ${TENANTS} AS t (tenant, cell, frozen_at)
     SELECT tenant, $1, frozen_at FROM ${list}
     ON CONFLICT (tenant) DO UPDATE SET cell = excluded.cell, frozen_at = NULL
       WHERE t.frozen_at IS NOT NULL AND excluded.frozen_at IS NULL`,
    [cell]
  );
  await client.query(`DROP TABLE ${list}`);
}
