/**
 * The cells of the connected database, read from `act.tenants`.
 *
 * A database that runs `cells()` from `@rotorsoft/act-pg` keeps one row per
 * tenant there: its cell, when it got one, and when it was frozen. The store
 * has no method for the whole table, so this reads it directly, as the
 * correlators panel reads its own table. Read only.
 */
import { is_missing_relation } from "./correlators.js";
import { type PgTarget, pgClient } from "./pg-client.js";

/** One cell, as the directory counts it. */
export type CellSummary = {
  readonly cell: string;
  /** All of them, the frozen ones included. */
  readonly tenants: number;
  readonly frozen: number;
};

/** One tenant and where it lives. */
export type CellTenant = {
  readonly tenant: string;
  readonly cell: string;
  /** When it got a cell, as epoch milliseconds. */
  readonly createdAt: number | null;
  /** When it was frozen, as epoch milliseconds. */
  readonly frozenAt: number | null;
};

async function read<T>(
  config: PgTarget,
  work: (client: ReturnType<typeof pgClient>) => Promise<T>
): Promise<T> {
  const client = pgClient(config);
  try {
    await client.connect();
    return await work(client);
  } finally {
    await client.end().catch(() => {});
  }
}

/**
 * Whether `schema.table` is the event table of a cell. A cell's tables show
 * their rows only to a store that names it, so the inspector must name it to
 * read them. The policy is the one act-pg puts on every cell's tables.
 */
export function isCell(
  config: PgTarget & { readonly schema: string; readonly table: string }
): Promise<boolean> {
  return read(config, async (client) => {
    const { rows } = await client.query<{ cell: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM pg_policy p
         JOIN pg_class c ON c.oid = p.polrelid
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = $1 AND c.relname = $2 AND p.polname = 'one_tenant'
       ) AS cell`,
      [config.schema, config.table]
    );
    return rows[0]?.cell === true;
  });
}

/**
 * The cells the directory knows, with their tenant counts. `null` when the
 * database has no directory, which means it runs no cells.
 */
export function readCells(config: PgTarget): Promise<CellSummary[] | null> {
  return read(config, async (client) => {
    try {
      const { rows } = await client.query<CellSummary>(
        `SELECT cell, count(*)::int AS tenants, count(frozen_at)::int AS frozen
         FROM act.tenants GROUP BY cell ORDER BY cell`
      );
      return rows;
    } catch (error) {
      if (is_missing_relation(error)) return null;
      throw error;
    }
  });
}

/**
 * The tenants of one cell, or of every cell, whose name holds `search`, in
 * name order: at most `limit` of them, and how many match in all.
 */
export function readTenants(
  config: PgTarget,
  { cell, search, limit }: { cell?: string; search?: string; limit: number }
): Promise<{ tenants: CellTenant[]; total: number }> {
  return read(config, async (client) => {
    const { rows } = await client.query<{
      tenant: string;
      cell: string;
      created_at: Date | null;
      frozen_at: Date | null;
      total: number;
    }>(
      `SELECT tenant, cell, created_at, frozen_at, count(*) OVER ()::int AS total
       FROM act.tenants
       WHERE ($1::text IS NULL OR cell = $1)
         AND ($2::text IS NULL OR strpos(lower(tenant), lower($2)) > 0)
       ORDER BY tenant LIMIT $3`,
      [cell ?? null, search || null, limit]
    );
    return {
      tenants: rows.map((r) => ({
        tenant: r.tenant,
        cell: r.cell,
        createdAt: r.created_at ? r.created_at.getTime() : null,
        frozenAt: r.frozen_at ? r.frozen_at.getTime() : null,
      })),
      total: rows[0]?.total ?? 0,
    };
  });
}
