import {
  type Append,
  type EventMeta,
  NonRetryableError,
  type Schemas,
  StoreError,
  tenantOf,
} from "@rotorsoft/act";
import type pg from "pg";
import type {
  Cell,
  CellStatus,
  CellTenant,
  PurgeResult,
  Resting,
  TenantDetails,
  TenantHome,
} from "./types.js";
import { lock_log } from "./utils.js";

// The cell each tenant of this database lives in. One table for all the cells,
// so a tenant can't live in two.
export const TENANTS = `"act"."tenants"`;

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
    const tenant = tenantOf(stream);
    if (tenant === undefined) continue;
    if (written && written.tenant !== tenant)
      throw new NonRetryableError(
        `Cell "${cell}" writes to one tenant per commit, not to "${written.stream}" and "${stream}"`
      );
    written = { tenant, stream };
  }
  const cause = meta.causation.event?.stream;
  const from = cause === undefined ? undefined : tenantOf(cause);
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

type TenantRow = {
  tenant: string;
  cell: string;
  frozen_at: Date | null;
  // Missing until a `seed` of this version adds them, so reads take `*`.
  created_at?: Date | null;
  details?: TenantDetails | null;
};

const to_home = (row: TenantRow): TenantHome => ({
  tenant: row.tenant,
  cell: row.cell,
  ...(row.frozen_at && { frozen_at: row.frozen_at }),
  ...(row.created_at && { created_at: row.created_at }),
  ...(row.details && { details: row.details }),
});

export async function list_tenants(
  db: pg.Pool,
  cell: Cell
): Promise<CellTenant[]> {
  const { rows } = await db.query<TenantRow>(
    `SELECT * FROM ${TENANTS} WHERE cell = $1 ORDER BY tenant`,
    [cell.name]
  );
  return rows.map((row) => {
    const { cell: _, ...tenant } = to_home(row);
    return tenant;
  });
}

export async function locate_tenant(
  db: pg.Pool | pg.PoolClient,
  tenant: string
): Promise<TenantHome | undefined> {
  const { rows } = await db.query<TenantRow>(
    `SELECT * FROM ${TENANTS} WHERE tenant = $1`,
    [tenant]
  );
  return rows[0] && to_home(rows[0]);
}

/** How many tenants each cell of the database has, the ones `up` first. */
export async function count_tenants(
  db: pg.Pool | pg.PoolClient,
  up: readonly string[]
): Promise<CellStatus[]> {
  const { rows } = await db.query<CellStatus>(
    `SELECT u.cell IS NOT NULL AS up, COALESCE(u.cell, t.cell) AS cell,
            COALESCE(t.tenants, 0) AS tenants, COALESCE(t.frozen, 0) AS frozen
     FROM unnest($1::text[]) WITH ORDINALITY AS u(cell, ord)
     FULL JOIN (
       SELECT cell, count(*)::int AS tenants, count(frozen_at)::int AS frozen
       FROM ${TENANTS} GROUP BY cell
     ) t ON t.cell = u.cell
     ORDER BY u.ord, t.cell`,
    [up]
  );
  return rows;
}

/** Saves a new tenant, which the caller has made sure isn't there. */
export async function insert_tenant(
  client: pg.PoolClient,
  tenant: string,
  cell: string,
  details: TenantDetails | undefined
): Promise<TenantHome> {
  const { rows } = await client.query<TenantRow>(
    `INSERT INTO ${TENANTS} (tenant, cell, details) VALUES ($1, $2, $3)
     RETURNING *`,
    [tenant, cell, details && JSON.stringify(details)]
  );
  return to_home(rows[0]);
}

/** Copies what another database knows of a tenant to its row in this one. */
export async function copy_facts(
  client: pg.PoolClient,
  from: pg.Pool,
  tenant: string
): Promise<void> {
  const there = await locate_tenant(from, tenant);
  await client.query(
    `UPDATE ${TENANTS} SET created_at = COALESCE($2, created_at),
                           details = COALESCE($3, details)
     WHERE tenant = $1`,
    [tenant, there?.created_at, there?.details && JSON.stringify(there.details)]
  );
}

// Held until the transaction ends, by whoever changes the table or counts its
// rows to add one.
export async function lock_tenants(client: pg.PoolClient): Promise<void> {
  await client.query(`SELECT pg_advisory_xact_lock(hashtext('${TENANTS}'))`);
}

export async function seed_tenants(client: pg.PoolClient): Promise<void> {
  const { rows } = await client.query<{ missing: boolean }>(
    `SELECT to_regclass('${TENANTS}') IS NULL AS missing`
  );
  if (!rows[0].missing) return;
  // Two cells may start at once. The read refreshes the catalog, as in `seed`.
  await lock_tenants(client);
  await client.query("SELECT 1 FROM pg_catalog.pg_namespace LIMIT 1");
  await client.query(
    `CREATE SCHEMA IF NOT EXISTS "act";
       CREATE TABLE IF NOT EXISTS ${TENANTS} (
         tenant text PRIMARY KEY,
         cell text NOT NULL,
         frozen_at timestamptz,
         created_at timestamptz DEFAULT now(),
         details jsonb
       );
       CREATE INDEX IF NOT EXISTS tenants_cell_ix ON ${TENANTS} (cell, tenant);
       CREATE INDEX IF NOT EXISTS tenants_frozen_ix ON ${TENANTS} (tenant)
         WHERE frozen_at IS NOT NULL;`
  );
}

/**
 * Brings a table from before `created_at` up to date, and dates this cell's
 * tenants from then by their first event. Last in a seed: adding a column makes
 * every commit of every cell wait until the seed ends.
 */
export async function date_tenants(
  client: pg.PoolClient,
  cell: Cell
): Promise<void> {
  const { rows } = await client.query<{ missing: boolean }>(
    `SELECT NOT EXISTS (
       SELECT 1 FROM pg_attribute
       WHERE attrelid = '${TENANTS}'::regclass AND attname = 'created_at'
     ) AS missing`
  );
  if (rows[0].missing) {
    await lock_tenants(client);
    // The default comes after the column, or it would date the rows there are.
    await client.query(
      `ALTER TABLE ${TENANTS}
         ADD COLUMN IF NOT EXISTS created_at timestamptz,
         ADD COLUMN IF NOT EXISTS details jsonb;
       ALTER TABLE ${TENANTS} ALTER COLUMN created_at SET DEFAULT now();`
    );
  }
  await client.query(
    `UPDATE ${TENANTS} t SET created_at = first.created
     FROM ${TENANTS} o CROSS JOIN LATERAL (
       SELECT e.created FROM ${cell.events} e
       WHERE e.tenant = o.tenant ORDER BY e.id LIMIT 1
     ) first
     WHERE o.cell = $1 AND o.created_at IS NULL AND t.tenant = o.tenant`,
    [cell.name]
  );
}
