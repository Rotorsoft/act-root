/**
 * One machine: it opens the cells it is told to serve, and nothing else.
 *
 * Start more with the same `cells` for more capacity, or give groups of them
 * different `cells` to split the app. A cell never knows how many there are.
 */
import {
  asActor,
  type EventSink,
  type EventSource,
  InMemoryCache,
  type Schemas,
} from "@rotorsoft/act";
import { hono } from "@rotorsoft/act-http/hono";
import { instrument } from "@rotorsoft/act-otel";
import { PostgresStore, relocate, type TenantHome } from "@rotorsoft/act-pg";
import { type Context, Hono } from "hono";
import { Pool, type PoolConfig } from "pg";
import { Registry } from "prom-client";
import { billing, eraseReadModels, seedReadModels } from "./billing.js";

export type User = { id: string; name: string; tenant: string };

export type MachineOptions = {
  /** `process.env.CELLS.split(",")` */
  cells: string[];
  /** The cells here that take sign-ups. Leave a full one out. Default: all. */
  openCells?: string[];
  /**
   * One pool for every cell here, so `max` must exceed their number. Connect as
   * an ordinary user: Postgres doesn't keep tenants apart for a superuser.
   */
  connection: PoolConfig;
  /** Who is calling. Throws when nobody is. */
  user: (request: Request) => User | Promise<User>;
  /** `false` on machines that only serve requests. */
  worker?: boolean;
};

// Tenants go into stream patterns, so they hold no special characters.
const TENANT = /^[a-z0-9][a-z0-9-]*$/;

type Machine = Awaited<ReturnType<typeof openMachine>>;
type Cell = Machine["cells"] extends Map<string, infer C> ? C : never;

export async function openMachine({
  cells,
  openCells = cells,
  connection,
  user,
  worker = true,
}: MachineOptions) {
  for (const cell of openCells)
    if (!cells.includes(cell)) throw new Error(`Not serving ${cell}`);
  const pool = new Pool(connection);
  const metrics = new Registry();

  const blueprint = billing(pool);
  const open = async (cell: string) => {
    const store = new PostgresStore({ pool, cell, notify: true });
    // First the read models, so `seed` keeps their tenants apart too.
    await seedReadModels(pool, cell);
    await store.seed();
    const app = blueprint.build({
      scoped: { store, cache: new InMemoryCache({ maxSize: 5000 }) },
      drain: worker,
      listen: worker,
    });
    const uninstrument = instrument(app, {
      registry: metrics,
      labels: { cell },
    });
    app.settle(); // what was pending before this machine started
    // Now and then, look for work that a machine held when it crashed. No
    // commit announces it, and a quiet cell would leave it waiting.
    if (worker) app.start_correlations();
    const router = hono(app, {
      basePath: "/api/:tenant",
      actor: (c) => user(c.req.raw),
      // The tenant comes from the checked path, never from the body.
      stream: (_action, _input, c) =>
        `${c.req.param("tenant")}:${c.req.header("x-stream")}`,
    });
    router.get("/invoices", async (c) => {
      const tenant = c.req.param("tenant");
      const { rows } = await pool.query(
        `SELECT stream, amount, paid FROM "${cell}".invoices
         WHERE tenant = $1 ORDER BY stream`,
        [tenant]
      );
      return c.json(rows);
    });
    const close = async () => {
      await uninstrument();
      await app.shutdown();
      await store.dispose();
    };
    return { store, app, router, close, sql: pool.query.bind(pool) };
  };
  const opened = new Map<string, Awaited<ReturnType<typeof open>>>();
  for (const cell of cells) opened.set(cell, await open(cell));

  // Any cell can say where a tenant lives: they share one table.
  const [any] = opened.values();
  const locate = (tenant: string) => any.store.locate(tenant);
  // A new tenant goes to the one of these cells with the fewest, the first of
  // them on a tie. One that has a cell stays there.
  const place = async (tenant: string, among: string[]) => {
    if (!TENANT.test(tenant)) throw new Error(`Bad tenant id: ${tenant}`);
    const known = await locate(tenant);
    if (known) return known;
    const sizes = await Promise.all(
      among.map(async (cell) => {
        const { store } = opened.get(cell)!;
        return { store, size: (await store.tenants()).length };
      })
    );
    const [fewest] = sizes.sort((a, b) => a.size - b.size);
    if (!fewest) throw new Error(`No cell for ${tenant}`);
    try {
      await fewest.store.admit(tenant);
    } catch (error) {
      // The same sign-up, sent twice, may have just chosen another cell.
      if (!(await locate(tenant))) throw error;
    }
    return (await locate(tenant))!;
  };
  const forget = (cell: string, tenant: string) =>
    asActor({ id: "operator", name: "operator", tenant }, () =>
      eraseReadModels(pool, cell, tenant)
    );
  const caller = async (c: Context) =>
    (async () => user(c.req.raw))().catch(() => null);
  // Why this machine can't work for a tenant now, if it can't.
  const moving = (c: Context) =>
    c.text("Moving, try again soon", 503, { "Retry-After": "5" });
  const refusal = (c: Context, home: TenantHome) => {
    if (home.frozen_at) return moving(c);
    // The load balancer sent it to a machine of another group.
    if (!opened.has(home.cell)) return c.text(`Served by ${home.cell}`, 421);
  };

  const web = new Hono();
  web.get("/metrics", async (c) => c.text(await metrics.metrics()));
  web.post("/signup", async (c) => {
    const who = await caller(c);
    if (!who) return c.text("Who are you?", 401);
    const home = await place(who.tenant, openCells);
    return refusal(c, home) ?? c.json({ tenant: who.tenant }, 201);
  });
  web.all("/api/:tenant/*", async (c) => {
    const tenant = c.req.param("tenant");
    const who = await caller(c);
    if (!who) return c.text("Who are you?", 401);
    if (who.tenant !== tenant) return c.text("Not yours", 403);
    const home = await locate(tenant);
    if (!home) return c.text("No such tenant", 404);
    const refused = refusal(c, home);
    if (refused) return refused;
    // Every query from here on sees this caller's tenant and no other.
    const answer = await asActor(who, () =>
      opened.get(home.cell)!.router.fetch(c.req.raw)
    );
    if (answer.status !== 500) return answer;
    // A move that began meanwhile makes the cell refuse the commit.
    const now = await locate(tenant);
    return now?.frozen_at || now?.cell !== home.cell ? moving(c) : answer;
  });

  return {
    web,
    cells: opened,
    locate,
    /**
     * Gives a new tenant the open cell with the fewest, or the one you name.
     * Returns its cell. Repeating it changes nothing.
     */
    async onboard(tenant: string, cell?: string) {
      if (cell && !opened.has(cell)) throw new Error(`Not serving ${cell}`);
      const home = await place(tenant, cell ? [cell] : openCells);
      return home.cell;
    },
    /**
     * Moves a tenant to another cell; this machine must serve both. Throws
     * while one of its reactions is running: call it again, as after a crash.
     */
    async move(tenant: string, cell: string) {
      const home = await locate(tenant);
      const from = home && opened.get(home.cell);
      const to = opened.get(cell);
      if (!from || !to) throw new Error(`Can't move ${tenant} to ${cell}`);
      // Its requests are refused from here until `admit`.
      if (from !== to) await relocate(tenant, from.store, to.store);
      await to.store.admit(tenant);
    },
    /** Deletes the read-model rows that `move` left in the old cell. */
    async clear(tenant: string, cell: string) {
      const home = await locate(tenant);
      if (!opened.has(cell) || !home || home.cell === cell)
        throw new Error(`${tenant} may still need ${cell}`);
      await forget(cell, tenant);
    },
    /**
     * Deletes a tenant for good. Throws while one of its reactions is
     * running: call it again, as after a crash. Every step can be repeated.
     */
    async erase(tenant: string) {
      const home = await locate(tenant);
      if (home) {
        const cell = opened.get(home.cell);
        if (!cell) throw new Error(`Not serving ${home.cell}`);
        await cell.store.freeze(tenant);
        await cell.store.purge(tenant);
      }
      // In every cell: a retry no longer knows which one it was.
      for (const cell of opened.keys()) await forget(cell, tenant);
    },
    /** Finishes the work in hand. The other machines carry on. */
    async close() {
      for (const cell of opened.values()) await cell.close();
      await pool.end();
    },
  };
}

/** Writes one tenant's events to `sink`, without the tenant's prefix. */
export function exportTenant(
  { app, store }: Pick<Cell, "app" | "store">,
  tenant: string,
  sink: EventSink
) {
  const source: EventSource = {
    query: <E extends Schemas>(
      callback: Parameters<typeof store.query<E>>[0],
      query?: Parameters<typeof store.query<E>>[1]
    ) => store.query<E>(callback, { ...query, stream: `^${tenant}:` }),
    dispose: async () => {},
  };
  return app.restore(
    source,
    { stream_rename: (stream) => stream.slice(tenant.length + 1) },
    sink
  );
}
