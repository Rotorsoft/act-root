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
import { Hono } from "hono";
import { Pool, type PoolConfig } from "pg";
import { Registry } from "prom-client";
import { billing, eraseReadModels, seedReadModels } from "./billing.js";
import { Directory } from "./directory.js";

export type User = { id: string; name: string; owner: string };

export type MachineOptions = {
  /** `process.env.CELLS.split(",")` */
  cells: string[];
  /** One pool for every cell here, so `max` must exceed their number. */
  connection: PoolConfig;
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
  connection,
  user,
  worker = true,
  directorySchema,
}: MachineOptions) {
  const pool = new Pool(connection);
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
    const uninstrument = instrument(app, {
      registry: metrics,
      labels: { cell },
    });
    app.settle(); // what was pending before this machine started
    const router = hono(app, {
      basePath: "/api/:owner",
      actor: (c) => user(c.req.raw),
      // The owner comes from the checked path, never from the body.
      stream: (_action, _input, c) =>
        `${c.req.param("owner")}:${c.req.header("x-stream")}`,
    });
    return { store, app, router, uninstrument };
  };
  const opened = new Map<string, Awaited<ReturnType<typeof open>>>();
  for (const cell of cells) opened.set(cell, await open(cell));

  const web = new Hono();
  web.get("/metrics", async (c) => c.text(await metrics.metrics()));
  web.all("/api/:owner/*", async (c) => {
    const owner = c.req.param("owner");
    const caller = await (async () => user(c.req.raw))().catch(() => null);
    if (!caller) return c.text("Who are you?", 401);
    if (caller.owner !== owner) return c.text("Not yours", 403);
    const place = await directory.find(owner);
    if (!place) return c.text("No such owner", 404);
    if (place.moving)
      return c.text("Moving, try again soon", 503, { "Retry-After": "5" });
    const cell = opened.get(place.cell);
    // The load balancer sent it to a machine of another group.
    if (!cell) return c.text(`Served by ${place.cell}`, 421);
    return cell.router.fetch(c.req.raw);
  });

  return {
    web,
    directory,
    cells: opened,
    /** A new owner: the cell accepts it first, then requests can find it. */
    async onboard(owner: string, cell: string) {
      const home = opened.get(cell);
      if (!home) throw new Error(`Not serving ${cell}`);
      await home.store.admit(owner);
      await directory.place(owner, cell);
    },
    /**
     * Moves an owner to another cell; this machine must serve both. Throws
     * while one of its reactions is running: call it again, as after a crash.
     * The old cell keeps its copy until `clear`.
     */
    async move(owner: string, cell: string) {
      const place = await directory.find(owner);
      const from = place && opened.get(place.cell);
      const to = opened.get(cell);
      if (!from || !to || from === to)
        throw new Error(`Can't move ${owner} to ${cell}`);
      await directory.setMoving(owner, true); // refuses its requests
      const frozen = async ({ store }: typeof from) =>
        (await store.owners()).some((o) => o.owner === owner && o.frozen_at);
      const active = (await to.store.owners()).some(
        (o) => o.owner === owner && !o.frozen_at
      );
      // Active there and frozen here: a crash came after `admit`.
      if (!(active && (await frozen(from)))) {
        await relocate(owner, from.store, to.store);
        await to.store.admit(owner);
      }
      await directory.arrive(owner, cell);
    },
    /** Deletes the copy that `move` left in the old cell. */
    async clear(owner: string, cell: string) {
      const place = await directory.find(owner);
      const old = opened.get(cell);
      if (!old || !place || place.moving || place.cell === cell)
        throw new Error(`${owner} may still need ${cell}`);
      await old.store.purge(owner);
      await eraseReadModels(pool, cell, owner);
    },
    /**
     * Deletes an owner for good. Throws while one of its reactions is
     * running: call it again, as after a crash. Every step can be repeated.
     */
    async erase(owner: string) {
      const place = await directory.find(owner);
      const home = place && opened.get(place.cell);
      if (!home) throw new Error(`Not serving ${owner}`);
      await directory.setMoving(owner, true); // refuses its requests
      const admitted = await home.store.owners();
      if (admitted.some((o) => o.owner === owner)) {
        await home.store.freeze(owner);
        await home.store.purge(owner);
      }
      await eraseReadModels(pool, place.cell, owner);
      await directory.remove(owner); // last, so a retry still finds the cell
    },
    /** Finishes the work in hand. The other machines carry on. */
    async close() {
      for (const { app, store, uninstrument } of opened.values()) {
        await uninstrument();
        await app.shutdown();
        await store.dispose();
      }
      await pool.end();
    },
  };
}

/** Writes one owner's events to `sink`, without the owner's prefix. */
export function exportOwner(
  { app, store }: Pick<Cell, "app" | "store">,
  owner: string,
  sink: EventSink
) {
  const source: EventSource = {
    query: <E extends Schemas>(
      callback: Parameters<typeof store.query<E>>[0],
      query?: Parameters<typeof store.query<E>>[1]
    ) => store.query<E>(callback, { ...query, stream: `^${owner}:` }),
    dispose: async () => {},
  };
  return app.restore(
    source,
    { stream_rename: (stream) => stream.slice(owner.length + 1) },
    sink
  );
}
