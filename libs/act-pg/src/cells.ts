import { dispose, InMemoryCache, log, store } from "@rotorsoft/act";
import { CellsOptionsSchema, DetailsSchema, TenantSchema } from "./config.js";
import { PostgresStore } from "./postgres-store.js";
import {
  count_tenants,
  insert_tenant,
  locate_tenant,
  lock_tenants,
} from "./tenants.js";
import type { CellApp, CellStatus, Cells, CellsOptions } from "./types.js";
import { transact } from "./utils.js";

const logger = log();

// The first of them on a tie.
const fewest = (cells: readonly CellStatus[]): string =>
  cells.reduce((best, c) => (c.tenants < best.tenants ? c : best)).cell;

/**
 * Opens several cells of one database, each a store with an app of its own, and
 * gives new tenants a cell. The app decides which cells there are, where a new
 * tenant goes and what it is called.
 *
 * The list of names is the only switch. A new name is a new cell, and one that is
 * left out is down: its tenants and data stay, its reactions wait, and a warning
 * says how many tenants it has. Named again, it goes on where it stopped.
 * Nothing is ever dropped or moved because the list changed.
 *
 * Different apps can share a database, each with a list of its own cells. A tenant
 * belongs to one of the apps.
 *
 * Create or migrate the app's own tables in each cell first. Opening a cell keeps
 * its tenants apart in the tables it finds.
 *
 * Call it once per process. Act's `dispose()` closes the cells too.
 *
 * @example
 * ```typescript
 * const saas = await cells({
 *   pool,
 *   names: ["us1", "us2"],
 *   build: (options) => builder.build(options),
 * });
 *
 * await saas.add("acme"); // at sign-up
 *
 * const home = await saas.locate("acme"); // on every request
 * const app = home && saas.open.get(home.cell)?.app;
 * ```
 *
 * @throws ZodError on an option it can't honor, such as no names
 */
export async function cells<A extends CellApp>(
  options: CellsOptions<A>
): Promise<Cells<A>> {
  CellsOptionsSchema.parse(options);
  const { pool, names, build, place = fewest, store: each } = options;
  const open = new Map<string, { app: A; store: PostgresStore }>();
  const stores: PostgresStore[] = [];

  const close = async () => {
    try {
      await Promise.all([...open.values()].map(({ app }) => app.shutdown()));
    } finally {
      await Promise.all(stores.map((s) => s.dispose()));
    }
  };

  // Not refused: a process that only serves requests may not listen.
  if (each?.notify && pool.options.max <= names.length)
    logger.warn(
      `A cell that listens keeps a connection for good, so ${names.length} of them need a pool with a \`max\` over ${names.length}, not ${pool.options.max}, or they wait forever`
    );

  try {
    for (const cell of names) {
      const own = new PostgresStore({ ...each, pool, cell });
      stores.push(own);
      await own.seed();
      const scoped = { store: own, cache: new InMemoryCache() };
      open.set(cell, { app: build({ scoped }, cell), store: own });
    }
    for (const { cell, tenants, up } of await count_tenants(pool, names))
      if (!up)
        logger.warn(
          `Cell "${cell}" isn't open here: its ${tenants} tenants can work only where it is in the list`
        );
  } catch (error) {
    await close();
    throw error;
  }
  dispose(close);

  // What waited while a cell was down, or its process was.
  for (const { app } of open.values()) app.settle();

  return {
    open,
    close,
    locate: (tenant) => locate_tenant(pool, tenant),
    list: () => count_tenants(pool, names),
    add: async (tenant, details) => {
      TenantSchema.parse(tenant);
      DetailsSchema.parse(details);
      // Most calls are for a tenant that is there, and need no turn.
      const home = await locate_tenant(pool, tenant);
      if (home) return home;
      return transact(await pool.connect(), async (client) => {
        await lock_tenants(client);
        const meanwhile = await locate_tenant(client, tenant);
        if (meanwhile) return meanwhile;
        const status = await count_tenants(client, names);
        const cell = place(status.filter(({ up }) => up));
        if (!open.has(cell))
          throw new Error(
            `Can't place "${tenant}" in "${cell}": the cells here are ${names.join(", ")}`
          );
        return insert_tenant(client, tenant, cell, details);
      });
    },
  };
}

/**
 * The name of the cell whose app is running, for a handler that reads or writes
 * the cell's own tables.
 *
 * @example
 * ```typescript
 * await pool.query(`DELETE FROM "${cell()}".invoices WHERE stream = $1`, [id]);
 * ```
 *
 * @throws Error outside the app of a cell
 */
export function cell(): string {
  const name = (store() as Partial<PostgresStore>).config?.cell;
  if (!name) throw new Error("cell() works only inside the app of a cell");
  return name;
}
