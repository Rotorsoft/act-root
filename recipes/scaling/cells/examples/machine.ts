/**
 * One machine: it opens the cells it is told to serve, and nothing else.
 *
 * Start more with the same `cells` for more capacity, or give groups of them
 * different `cells` to split the app. A cell never knows how many there are.
 */
import {
  type EventSink,
  type EventSource,
  InMemoryCache,
  type Schemas,
} from "@rotorsoft/act";
import { hono } from "@rotorsoft/act-http/hono";
import { instrument } from "@rotorsoft/act-otel";
import { PostgresStore, relocate } from "@rotorsoft/act-pg";
import { type Context, Hono } from "hono";
import { Pool, type PoolConfig } from "pg";
import { Registry } from "prom-client";
import { billing, eraseReadModels, seedReadModels } from "./billing.js";
import { Directory, type Place } from "./directory.js";
import { asTenant, TenantPool } from "./tenant-pool.js";

export type User = { id: string; name: string; tenant: string };

export type MachineOptions = {
  /** `process.env.CELLS.split(",")` */
  cells: string[];
  /** The cells here that take sign-ups. Leave a full one out. Default: all. */
  openCells?: string[];
  /** One pool for every cell here, so `max` must exceed their number. */
  connection: PoolConfig;
  /**
   * What requests connect with: a user that `sql/web-access.sql` limits to one
   * tenant at a time. Without it they use `connection`, and only the code keeps
   * tenants apart.
   */
  webConnection?: PoolConfig;
  /** Who is calling. Throws when nobody is. */
  user: (request: Request) => User | Promise<User>;
  /** `false` on machines that only serve requests. */
  worker?: boolean;
  directorySchema?: string;
};

type Machine = Awaited<ReturnType<typeof openMachine>>;
type Cell = Machine["cells"] extends Map<string, infer C> ? C : never;

export async function openMachine({
  cells,
  openCells = cells,
  connection,
  webConnection,
  user,
  worker = true,
  directorySchema,
}: MachineOptions) {
  for (const cell of openCells)
    if (!cells.includes(cell)) throw new Error(`Not serving ${cell}`);
  const pool = new Pool(connection);
  const webPool = webConnection && new TenantPool(webConnection);
  const metrics = new Registry();
  const directory = new Directory(pool, directorySchema);
  await directory.seed();

  const blueprint = billing(pool);
  const open = async (cell: string) => {
    const store = new PostgresStore({ pool, cell, notify: true });
    await store.seed();
    await seedReadModels(pool, cell);
    const app = blueprint.build({
      scoped: { store, cache: new InMemoryCache({ maxSize: 5000 }) },
      drain: worker,
      listen: worker,
    });
    // Requests get an app of their own, which can't see past their tenant. It
    // leaves reactions to the workers, who hear about its commits.
    const front = webPool
      ? blueprint.build({
          scoped: {
            store: new PostgresStore({ pool: webPool, cell, notify: true }),
            cache: new InMemoryCache({ maxSize: 5000 }),
          },
          drain: false,
          listen: false,
        })
      : app;
    const apps = [...new Set([app, front])];
    const bridges = apps.map((a) =>
      instrument(a, { registry: metrics, labels: { cell } })
    );
    app.settle(); // what was pending before this machine started
    const router = hono(front, {
      basePath: "/api/:tenant",
      actor: (c) => user(c.req.raw),
      // The tenant comes from the checked path, never from the body.
      stream: (_action, _input, c) =>
        `${c.req.param("tenant")}:${c.req.header("x-stream")}`,
    });
    router.get("/invoices", async (c) => {
      const tenant = c.req.param("tenant");
      const { rows } = await (webPool ?? pool).query(
        `SELECT stream, amount, paid FROM "${cell}".invoices
         WHERE tenant = $1 ORDER BY stream`,
        [tenant]
      );
      return c.json(rows);
    });
    const close = async () => {
      for (const uninstrument of bridges) await uninstrument();
      for (const a of apps) await a.shutdown();
      await store.dispose();
    };
    return { store, app, router, close };
  };
  const opened = new Map<string, Awaited<ReturnType<typeof open>>>();
  for (const cell of cells) opened.set(cell, await open(cell));

  // The directory decides first, and once per tenant, so a sign-up sent twice
  // can't end in two cells. A tenant the cell knows is left alone: `admit`
  // would let one that is being moved write again.
  const settle = async (tenant: string, among: string[]) => {
    const place = await directory.place(tenant, ...among);
    const home = opened.get(place.cell);
    if (home && !place.moving) {
      const known = await home.store.tenants();
      if (!known.some((t) => t.tenant === tenant))
        await home.store.admit(tenant);
    }
    return place;
  };
  const caller = async (c: Context) =>
    (async () => user(c.req.raw))().catch(() => null);
  // Why this machine can't work for a tenant now, if it can't.
  const refusal = (c: Context, place: Place) => {
    if (place.moving)
      return c.text("Moving, try again soon", 503, { "Retry-After": "5" });
    // The load balancer sent it to a machine of another group.
    if (!opened.has(place.cell)) return c.text(`Served by ${place.cell}`, 421);
  };

  const web = new Hono();
  web.get("/metrics", async (c) => c.text(await metrics.metrics()));
  web.post("/signup", async (c) => {
    const who = await caller(c);
    if (!who) return c.text("Who are you?", 401);
    const place = await settle(who.tenant, openCells);
    return refusal(c, place) ?? c.json({ tenant: who.tenant }, 201);
  });
  web.all("/api/:tenant/*", async (c) => {
    const tenant = c.req.param("tenant");
    const who = await caller(c);
    if (!who) return c.text("Who are you?", 401);
    if (who.tenant !== tenant) return c.text("Not yours", 403);
    const place = await directory.find(tenant);
    if (!place) return c.text("No such tenant", 404);
    return (
      refusal(c, place) ??
      asTenant(tenant, () => opened.get(place.cell)!.router.fetch(c.req.raw))
    );
  });

  return {
    web,
    directory,
    cells: opened,
    /**
     * A new tenant, in the open cell with the fewest, or in the one you name.
     * Returns its cell. Repeating it finishes what a crash left undone.
     */
    async onboard(tenant: string, cell?: string) {
      if (cell && !opened.has(cell)) throw new Error(`Not serving ${cell}`);
      const place = await settle(tenant, cell ? [cell] : openCells);
      if (!opened.has(place.cell)) throw new Error(`Not serving ${place.cell}`);
      return place.cell;
    },
    /**
     * Moves a tenant to another cell; this machine must serve both. Throws
     * while one of its reactions is running: call it again, as after a crash.
     * The old cell keeps its copy until `clear`.
     */
    async move(tenant: string, cell: string) {
      const place = await directory.find(tenant);
      const from = place && opened.get(place.cell);
      const to = opened.get(cell);
      if (!from || !to || from === to)
        throw new Error(`Can't move ${tenant} to ${cell}`);
      await directory.setMoving(tenant, true); // refuses its requests
      const frozen = async ({ store }: typeof from) =>
        (await store.tenants()).some((o) => o.tenant === tenant && o.frozen_at);
      const active = (await to.store.tenants()).some(
        (o) => o.tenant === tenant && !o.frozen_at
      );
      // Active there and frozen here: a crash came after `admit`.
      if (!(active && (await frozen(from)))) {
        await relocate(tenant, from.store, to.store);
        await to.store.admit(tenant);
      }
      await directory.arrive(tenant, cell);
    },
    /** Deletes the copy that `move` left in the old cell. */
    async clear(tenant: string, cell: string) {
      const place = await directory.find(tenant);
      const old = opened.get(cell);
      if (!old || !place || place.moving || place.cell === cell)
        throw new Error(`${tenant} may still need ${cell}`);
      await old.store.purge(tenant);
      await eraseReadModels(pool, cell, tenant);
    },
    /**
     * Deletes a tenant for good. Throws while one of its reactions is
     * running: call it again, as after a crash. Every step can be repeated.
     */
    async erase(tenant: string) {
      const place = await directory.find(tenant);
      const home = place && opened.get(place.cell);
      if (!home) throw new Error(`Not serving ${tenant}`);
      await directory.setMoving(tenant, true); // refuses its requests
      const admitted = await home.store.tenants();
      if (admitted.some((o) => o.tenant === tenant)) {
        await home.store.freeze(tenant);
        await home.store.purge(tenant);
      }
      await eraseReadModels(pool, place.cell, tenant);
      await directory.remove(tenant); // last, so a retry still finds the cell
    },
    /** Finishes the work in hand. The other machines carry on. */
    async close() {
      for (const cell of opened.values()) await cell.close();
      await webPool?.end();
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
