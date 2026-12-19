/**
 * A store with `cell` writes only for the tenants it has admitted, and a
 * freeze is exact: nothing of the tenant lands after it.
 *
 * Requires Postgres on :5431, like every other act-pg spec.
 */
import {
  act,
  asActor,
  type EventMeta,
  InMemoryCache,
  InMemoryStore,
  NonRetryableError,
  StoreError,
  sensitive,
  state,
  ZodEmpty,
} from "@rotorsoft/act";
import { runStoreTck } from "@rotorsoft/act-tck";
import { Pool, type PoolClient } from "pg";
import { aroundEach } from "vitest";
import { z } from "zod";
import { PostgresStore } from "../src/index.js";
import { database } from "./database.js";
import { schema, table } from "./schema.js";

const suffix = schema("").slice(1);
const CELL = `own${suffix}`;
const pool = new Pool({
  host: "localhost",
  port: 5431,
  database: await database("tenants"),
  user: "postgres",
  password: "postgres",
  max: 20,
  connectionTimeoutMillis: 10_000,
});
afterAll(() => pool.end());

// Streams without a tenant work as in any other store.
// Its actors name no tenant, which a cell refuses.
describe("for a tenant", () => {
  aroundEach((run) => asActor({ id: "t", name: "t", tenant: "tck" }, run));
  runStoreTck({
    name: "PostgresStore with a cell",
    factory: () =>
      new PostgresStore({ pool, cell: `tck${suffix}`, notify: true }),
    capabilities: {
      notify: true,
      restore: true,
      lease_correlation: true,
      pii_isolation: true,
      concurrent_claim: true,
      shared_storage: true,
      source_matches: true,
      work_set: true,
    },
  });
});

const meta: EventMeta = { correlation: "c", causation: {} };
const caused_by = (stream: string): EventMeta => ({
  correlation: "c",
  causation: { event: { id: 1, name: "E", stream } },
});
const write = (...streams: string[]) =>
  streams.map((stream) => ({ stream, msgs: [{ name: "E", data: {} }] }));

describe("tenants of a cell", () => {
  let store: PostgresStore;
  const streams = async () => {
    const found: string[] = [];
    await store.query((e) => found.push(e.stream));
    return found;
  };

  beforeEach(async () => {
    store = new PostgresStore({ pool, cell: CELL, notify: true });
    await store.drop();
    await store.seed();
  });
  afterEach(async () => {
    await store.drop();
    await store.dispose();
  });

  it("are admitted, frozen and listed, and repeating either changes nothing", async () => {
    expect(store.config.schema).toBe(CELL);
    expect(await store.tenants()).toEqual([]);
    await store.admit("zeta");
    await store.admit("acme");
    await store.admit("acme");
    expect(await store.tenants()).toEqual([
      { tenant: "acme" },
      { tenant: "zeta" },
    ]);

    await store.freeze("acme");
    const [{ frozen_at }] = await store.tenants();
    expect(frozen_at).toBeInstanceOf(Date);
    await store.freeze("acme");
    await store.seed(); // a restart keeps them
    expect(await store.tenants()).toEqual([
      { tenant: "acme", frozen_at },
      { tenant: "zeta" },
    ]);
    await store.admit("acme");
    expect(await store.tenants()).toEqual([
      { tenant: "acme" },
      { tenant: "zeta" },
    ]);

    await expect(store.freeze("nobody")).rejects.toThrow(
      'hasn\'t admitted "nobody"'
    );
    for (const bad of ["", "a:b"]) {
      await expect(store.admit(bad)).rejects.toThrow("tenant must be a name");
      await expect(store.freeze(bad)).rejects.toThrow("tenant must be a name");
    }
  });

  it("are the only ones written for, with a refusal that says why", async () => {
    await store.admit("acme");
    await store.admit("zeta");
    await store.commit(write("acme:1"), meta);
    await store.commit(write("acme:1", "acme:2", "shared"), meta);
    await store.commit(write("acme:1"), caused_by("acme:2"));
    await store.commit(write("acme:1"), caused_by("shared"));
    await store.commit(write("shared"), caused_by("acme:1"));
    const before = await streams();

    const refused = async (work: Promise<any>, ...says: string[]) => {
      const error = await work.catch((e) => e);
      expect(error).toBeInstanceOf(NonRetryableError);
      for (const text of [CELL, ...says]) expect(error.message).toContain(text);
    };
    await refused(
      store.commit(write("nobody:1"), meta),
      "nobody:1",
      "admitted"
    );
    await refused(store.commit(write(":1"), meta), "admitted");
    await refused(
      store.commit(write("acme:1", "zeta:1"), meta),
      "acme:1",
      "zeta:1",
      "one tenant per commit"
    );
    await refused(
      store.commit(write("zeta:1"), caused_by("acme:1")),
      "zeta:1",
      "acme:1",
      "another tenant"
    );
    await refused(store.truncate([{ stream: "nobody:1" }]), "nobody:1");

    await store.freeze("acme");
    for (const [operation, work] of [
      ["commit", store.commit(write("acme:1"), meta)],
      [
        "truncate",
        store.truncate([{ stream: "zeta:1" }, { stream: "acme:1" }]),
      ],
    ] as const) {
      const error = await (work as Promise<any>).catch((e) => e);
      expect(error).toBeInstanceOf(StoreError);
      expect(error.operation).toBe(operation);
      expect(error.cause.message).toContain(`Cell "${CELL}" has frozen "acme"`);
      expect(error.cause.message).toContain("acme:1");
    }
    expect(await streams()).toEqual(before);

    // Its sensitive data can still be erased, and other tenants carry on.
    await expect(store.forget_pii("acme:1")).resolves.toBe(0);
    await store.commit(write("zeta:1"), meta);
    await store.truncate([{ stream: "zeta:1" }, { stream: "shared" }]);
    await store.admit("acme");
    await store.commit(write("acme:1"), meta);
  });

  it("live in one cell of a database, whichever cell you ask", async () => {
    const other = new PostgresStore({ pool, cell: `two${suffix}` });
    await other.drop();
    await other.seed();
    await store.admit("acme");
    await other.admit("zeta");
    for (const ask of [store, other]) {
      expect(await ask.locate("acme")).toEqual({ tenant: "acme", cell: CELL });
      expect(await ask.locate("zeta")).toEqual({
        tenant: "zeta",
        cell: other.config.cell,
      });
      expect(await ask.locate("nobody")).toBeUndefined();
    }
    expect(await store.tenants()).toEqual([{ tenant: "acme" }]);
    expect(await other.tenants()).toEqual([{ tenant: "zeta" }]);

    // The other cell can do nothing with it.
    await expect(other.admit("acme")).rejects.toThrow(
      `which lives in cell "${CELL}"`
    );
    await expect(other.commit(write("acme:1"), meta)).rejects.toThrow(
      "hasn't admitted"
    );
    await expect(other.truncate([{ stream: "acme:1" }])).rejects.toThrow(
      "hasn't admitted"
    );
    await expect(other.freeze("acme")).rejects.toThrow("hasn't admitted");
    await store.freeze("acme");
    await expect(other.purge("acme")).rejects.toThrow("isn't one");
    expect(await other.locate("acme")).toMatchObject({
      cell: CELL,
      frozen_at: expect.any(Date),
    });
    // Two cells that admit it at once: one gets it, and one is told.
    const [first, second] = await Promise.allSettled([
      store.admit("new"),
      other.admit("new"),
    ]);
    expect([first.status, second.status].sort()).toEqual([
      "fulfilled",
      "rejected",
    ]);
    // Dropping a cell takes its own tenants only.
    await other.drop();
    expect(await store.locate("zeta")).toBeUndefined();
    expect(await store.locate("acme")).toBeDefined();
    await other.dispose();
  });

  it("move in from the list that each cell kept before", async () => {
    const other = new PostgresStore({ pool, cell: `two${suffix}` });
    await other.drop();
    await other.seed();
    // As the two cells were in the middle of a move of `acme`.
    for (const [cell, tenants] of [
      [CELL, "('acme', now()), ('idle', now()), ('here', NULL)"],
      [other.config.cell, "('acme', NULL), ('zeta', NULL)"],
    ])
      await pool.query(
        `CREATE TABLE "${cell}".events_tenants (
           tenant text PRIMARY KEY, frozen_at timestamptz);
         INSERT INTO "${cell}".events_tenants VALUES ${tenants}`
      );
    for (let boot = 0; boot < 2; boot++)
      for (const each of [store, other]) await each.seed();
    expect(await store.tenants()).toEqual([
      { tenant: "here" },
      { tenant: "idle", frozen_at: expect.any(Date) },
    ]);
    expect(await other.tenants()).toEqual([
      { tenant: "acme" },
      { tenant: "zeta" },
    ]);
    const { rows } = await pool.query(
      "SELECT 1 FROM pg_class WHERE relname = 'events_tenants'"
    );
    expect(rows).toEqual([]);
    await other.drop();
    await other.dispose();
  });

  it("are kept for cells that start together in an empty database", async () => {
    const cells = [1, 2, 3, 4].map(
      (n) => new PostgresStore({ pool, cell: `n${n}${suffix}` })
    );
    await pool.query("DROP SCHEMA act CASCADE");
    await Promise.all(cells.map((cell) => cell.seed()));
    await Promise.all(cells.map((cell, n) => cell.admit(`tenant-${n}`)));
    for (const cell of cells) {
      expect(await cell.tenants()).toHaveLength(1);
      await cell.drop();
      await cell.dispose();
    }
    // A cell that never started has nothing to take from it.
    await pool.query("DROP SCHEMA act CASCADE");
    await store.drop();
  });

  it("are checked by a restore, which replaces everyone's events", async () => {
    const restore = (stream: string) =>
      store.restore(async (callback) => {
        const source = new InMemoryStore();
        const [event] = await source.commit(write(stream), meta);
        await callback(event as never);
      });
    await store.admit("acme");
    await restore("acme:1");
    await restore("shared");
    await expect(restore("nobody:1")).rejects.toThrow(NonRetryableError);
    await store.freeze("acme");
    const error = await (restore("shared") as Promise<any>).catch((e) => e);
    expect(error).toBeInstanceOf(StoreError);
    expect(error.cause.message).toContain('has frozen "acme"');
    expect(await streams()).toEqual(["shared"]);
  });

  describe("a freeze is exact", () => {
    const fqt = `"${CELL}"."events"`;
    const waiting = (n: number) =>
      vi.waitFor(async () => {
        const { rows } = await pool.query(
          `SELECT count(*)::int AS n FROM pg_locks l
           WHERE locktype = 'advisory' AND NOT granted
             AND objid = (hashtext($1)::bigint & 4294967295)::oid`,
          [fqt]
        );
        expect(rows[0].n).toBe(n);
      });
    let holder: PoolClient;
    beforeEach(async () => {
      await store.admit("acme");
      await store.commit(write("acme:1"), meta);
      holder = await pool.connect();
      await holder.query("BEGIN");
      await holder.query("SELECT pg_advisory_xact_lock(hashtext($1))", [fqt]);
    });
    afterEach(() => holder.release());

    it("writes that waited for the lock through it are refused", async () => {
      // They have started, so their own snapshot is from before the freeze.
      const writes = [
        store.commit(write("acme:1"), meta),
        store.truncate([{ stream: "acme:1" }]),
        store.restore(async () => {}),
      ].map((work) => (work as Promise<any>).catch((e) => e));
      await waiting(3);
      await holder.query(
        "UPDATE act.tenants SET frozen_at = now() WHERE tenant = 'acme'"
      );
      await holder.query("COMMIT");
      for (const error of await Promise.all(writes)) {
        expect(error).toBeInstanceOf(StoreError);
        expect(error.cause.message).toContain("frozen");
      }
      expect(await streams()).toEqual(["acme:1"]);
    });

    it("a commit ahead of it lands before it resolves", async () => {
      const commit = store.commit(write("acme:2"), meta);
      await waiting(1);
      let seen: string[] = [];
      const frozen = store.freeze("acme").then(async () => {
        seen = await streams();
      });
      await waiting(2);
      await holder.query("COMMIT");
      await Promise.all([commit, frozen]);
      expect(seen).toEqual(["acme:1", "acme:2"]);
    });
  });

  describe("reactions", () => {
    const Item = state({ Item: z.object({ done: z.boolean() }) })
      .init(() => ({ done: false }))
      .emits({
        Added: z.object({ note: sensitive(z.string()) }),
        Finished: ZodEmpty,
      })
      .patch({ Added: () => ({}), Finished: () => ({ done: true }) })
      .on({ add: z.object({ note: z.string() }) })
      .emit((a) => ["Added", a])
      .on({ finish: ZodEmpty })
      .emit(() => ["Finished", {}])
      .autocloses({ is: "Finished" })
      .build();
    const as = (stream: string) => ({
      id: "a",
      name: "a",
      tenant: stream.split(":")[0],
    });
    const row = async (stream: string) => {
      const { rows } = await pool.query(
        `SELECT at, retry, blocked, error, deferred_at FROM "${CELL}".events_streams WHERE stream = $1`,
        [stream]
      );
      return rows[0];
    };
    const build = (
      handler: (stream: string) => Promise<void>,
      target = (stream: string) => `${stream.split(":")[0]}:todo`,
      { store: own = store, autoSettle = false, baseMs = 1 } = {}
    ) => {
      const app = act()
        .withState(Item)
        .on("Added")
        .do(
          async function react(event) {
            await handler(event.stream);
          },
          { backoff: { strategy: "fixed", baseMs } }
        )
        .to(({ stream }) => ({
          target: target(stream),
          source: `^${stream.split(":")[0]}:`,
        }))
        .build({
          scoped: { store: own, cache: new InMemoryCache() },
          autoSettle,
        });
      const pass = async () => {
        await app.correlate();
        return app.drain();
      };
      return { app, pass };
    };

    it("wait through a freeze as they were, and run after admit", async () => {
      for (const tenant of ["acme", "late", "zeta"]) await store.admit(tenant);
      const ran: string[] = [];
      let fail = true;
      const { app, pass } = build(
        async (stream) => {
          if (fail && stream.startsWith("acme")) throw new Error("not yet");
          ran.push(stream);
        },
        undefined,
        // Long enough that the retry can't start before the freeze.
        { baseMs: 1000 }
      );
      const add = (stream: string) =>
        app.do("add", { stream, actor: as(stream) }, { note: "n" });
      await add("acme:1");
      await pass();
      const before = await row("acme:todo");
      expect(before.retry).toBe(0);
      expect(before.deferred_at).not.toBeNull();

      await add("late:1"); // its target isn't subscribed when it freezes
      await store.freeze("acme");
      await store.freeze("late");
      fail = false;
      await add("zeta:1");
      const due = new Date(before.deferred_at).getTime();
      await vi.waitFor(() => expect(Date.now()).toBeGreaterThan(due + 20), {
        timeout: 3000,
      });
      for (let i = 0; i < 3; i++) await pass();
      expect(ran).toEqual(["zeta:1"]);
      expect(await row("acme:todo")).toEqual(before);
      // Operator commands on its targets don't let them out either.
      await app.reset(["acme:todo"]);
      await pass();
      expect(ran).toEqual(["zeta:1"]);

      await store.admit("acme");
      await store.admit("late");
      await vi.waitFor(async () => {
        await pass();
        expect([...ran].sort()).toEqual(["acme:1", "late:1", "zeta:1"]);
      });
      await app.shutdown();
    });

    it("run again by themselves on every machine after admit", async () => {
      await store.admit("acme");
      const writer = build(async () => {});
      const add = (stream: string) =>
        writer.app.do("add", { stream, actor: as(stream) }, { note: "n" });
      await add("acme:1");
      await add("acme:2");
      await writer.app.correlate();
      await store.freeze("acme");

      // Two machines start meanwhile, find nothing to do and go idle.
      const ran: string[] = [];
      const stores = [1, 2].map(
        () => new PostgresStore({ pool, cell: CELL, notify: true })
      );
      const woken: number[] = [];
      const apps = stores.map((own, i) => {
        const { app } = build(
          async (stream) => {
            ran.push(stream);
          },
          undefined,
          { store: own, autoSettle: true }
        );
        app.on("notified", () => woken.push(i));
        return app;
      });
      for (const app of apps) {
        const settled = new Promise((resolve) => app.on("settled", resolve));
        app.settle();
        await settled;
      }
      expect(ran).toEqual([]);

      await stores[0].admit("acme");
      await vi.waitFor(() => {
        expect(ran).toEqual(["acme:1", "acme:2"]);
        expect(woken.sort()).toEqual([0, 1]);
      });
      for (const app of [writer.app, ...apps]) await app.shutdown();
      for (const own of stores) await own.dispose();
    });

    it("without notify, resume with the next event that wakes them", async () => {
      const quiet = new PostgresStore({ pool, cell: CELL });
      await quiet.admit("acme");
      await quiet.admit("zeta");
      const ran: string[] = [];
      const { app, pass } = build(
        async (stream) => {
          ran.push(stream);
        },
        undefined,
        { store: quiet }
      );
      const add = (stream: string) =>
        app.do("add", { stream, actor: as(stream) }, { note: "n" });
      await add("acme:1");
      await quiet.freeze("acme");
      await pass();
      await quiet.admit("acme");
      await pass();
      expect(ran).toEqual([]);
      await add("zeta:1");
      await pass();
      expect(ran.sort()).toEqual(["acme:1", "zeta:1"]);
      await app.shutdown();
      await quiet.dispose();
    });

    it("block at once on a write the cell will never take", async () => {
      await store.admit("acme");
      await store.admit("zeta");
      const { app, pass } = build(async () => {
        await app.do(
          "add",
          { stream: "zeta:1", actor: as("zeta:1") },
          { note: "n" }
        );
      });
      await app.do(
        "add",
        { stream: "acme:1", actor: as("acme:1") },
        { note: "n" }
      );
      const { blocked } = await pass();
      expect(blocked).toHaveLength(1);
      expect(blocked[0].error).toContain("another tenant's stream");
      // A freeze leaves a block alone.
      const before = await row("acme:todo");
      await store.freeze("acme");
      await store.admit("acme");
      expect(await row("acme:todo")).toEqual(before);
      await app.shutdown();
    });

    it("of a target shared by the cell run on, whatever it is named", async () => {
      await store.admit("acme");
      const ran: string[] = [];
      const { app, pass } = build(
        async (stream) => {
          ran.push(stream);
        },
        () => "acme" // a cell target with the name of a tenant
      );
      await app.do(
        "add",
        { stream: "acme:1", actor: as("acme:1") },
        { note: "n" }
      );
      await store.freeze("acme");
      await pass();
      expect(ran).toEqual(["acme:1"]);
      await app.shutdown();
    });

    it("that close a stream wait too, and forget doesn't", async () => {
      await store.admit("acme");
      const { app, pass } = build(async () => {});
      const closed: string[] = [];
      app.on("closed", ({ truncated }) => closed.push(...truncated.keys()));
      await app.do(
        "add",
        { stream: "acme:1", actor: as("acme:1") },
        { note: "secret" }
      );
      await app.do("finish", { stream: "acme:1", actor: as("acme:1") }, {});
      await store.freeze("acme");
      for (let i = 0; i < 2; i++) await pass();
      expect(closed).toEqual([]);
      expect((await app.forget("acme:1")).eventCount).toBe(1);

      await store.admit("acme");
      await vi.waitFor(async () => {
        await pass();
        expect(closed).toEqual(["acme:1"]);
      });
      await app.shutdown();
    });

    describe("purge", () => {
      const rows = async (table: string) => {
        const { rows } = await pool.query(
          `SELECT * FROM "${CELL}".${table} ORDER BY 1`
        );
        return rows;
      };

      it("deletes everything of one tenant and nothing else", async () => {
        const { app, pass } = build(async () => {});
        const add = (stream: string) =>
          app.do("add", { stream, actor: as(stream) }, { note: "n" });
        // Ids that start alike, a stream of the cell named like a tenant,
        // and a closing stream, whose target has a prefix.
        for (const tenant of ["c7", "c7f3"]) {
          await store.admit(tenant);
          await add(`${tenant}:1`);
          await add(`${tenant}:1`);
          await add(`${tenant}:2`);
          await app.do(
            "finish",
            { stream: `${tenant}:2`, actor: as(`${tenant}:2`) },
            {}
          );
          await app.correlate();
        }
        await store.commit(write("c7"), caused_by("c7:1"));
        await pass();
        const targets = (await rows("events_streams")).map((r) => r.stream);
        expect(targets).toContain("__autoclose__:c7:2");
        const not_c7 = (r: { stream: string }) =>
          !r.stream.replace("__autoclose__:", "").startsWith("c7:");
        const [events, subscriptions] = [
          (await rows("events")).filter(not_c7),
          (await rows("events_streams")).filter(not_c7),
        ];

        await expect(store.purge("c7")).rejects.toBeInstanceOf(
          NonRetryableError
        );
        await store.freeze("c7");
        const deleted = (await rows("events")).length - events.length;
        expect(deleted).toBeGreaterThan(0);
        expect(await store.purge("c7")).toEqual({
          events: deleted,
          streams: ["c7:1", "c7:2"],
        });
        expect(await rows("events")).toEqual(events);
        expect(await rows("events_streams")).toEqual(subscriptions);
        expect(await store.tenants()).toEqual([{ tenant: "c7f3" }]);

        // It is unknown again, so neither a write nor a second purge works.
        await expect(add("c7:1")).rejects.toThrow("hasn't admitted");
        await expect(store.purge("c7")).rejects.toThrow("isn't one");
        await expect(store.purge("c7.*")).rejects.toThrow("isn't one");
        await expect(store.purge("a:b")).rejects.toThrow("must be a name");
        await app.shutdown();
      });

      it("of a tenant without events deletes its admission", async () => {
        await store.admit("acme");
        await store.freeze("acme");
        expect(await store.purge("acme")).toEqual({ events: 0, streams: [] });
        expect(await store.tenants()).toEqual([]);
      });

      it("waits for a reaction that is running", async () => {
        await store.admit("acme");
        let finish!: () => void;
        let started!: () => void;
        const running = new Promise<void>((resolve) => {
          started = resolve;
        });
        const { app, pass } = build(() => {
          started();
          return new Promise<void>((resolve) => {
            finish = resolve;
          });
        });
        await app.do(
          "add",
          { stream: "acme:1", actor: as("acme:1") },
          { note: "n" }
        );
        const work = pass();
        await running;
        await store.freeze("acme");
        const error = await store.purge("acme").catch((e) => e);
        expect(error).toBeInstanceOf(StoreError);
        expect(error.cause.message).toContain('still running "acme:todo"');
        expect(await streams()).toEqual(["acme:1"]);
        finish();
        await work;
        expect((await store.purge("acme")).events).toBe(1);
        expect(await rows("events_streams")).toEqual([]);
        await app.shutdown();
      });

      it("doesn't wait for a reaction that is blocked", async () => {
        await store.admit("acme");
        const { app, pass } = build(async () => {
          throw new NonRetryableError("no");
        });
        await app.do(
          "add",
          { stream: "acme:1", actor: as("acme:1") },
          { note: "n" }
        );
        expect((await pass()).blocked).toHaveLength(1);
        await store.freeze("acme");
        expect((await store.purge("acme")).events).toBe(1);
        await app.shutdown();
      });

      it("keeps the other tenants' commits and reactions going", async () => {
        await store.admit("acme");
        await store.admit("zeta");
        const ran: string[] = [];
        const all = act()
          .withState(Item)
          .on("Added")
          .do(async function count(event) {
            ran.push(event.stream);
          })
          .to("everyone")
          .build({
            scoped: { store, cache: new InMemoryCache() },
            autoSettle: false,
          });
        const add = (stream: string) =>
          all.do("add", { stream, actor: as(stream) }, { note: "n" });
        const settle = async () => {
          for (let i = 0; i < 3; i++) {
            await all.correlate();
            await all.drain();
          }
        };
        await add("zeta:1");
        await add("acme:1");
        await settle();
        // Still undelivered when they are purged, at the end of the log.
        await add("zeta:2");
        await add("acme:2");
        await all.correlate();
        await store.freeze("acme");

        // Held open by a lock on one of its events, the purge is in progress.
        const holder = await pool.connect();
        await holder.query("BEGIN");
        await holder.query(
          `SELECT 1 FROM "${CELL}".events WHERE stream = 'acme:1' FOR UPDATE`
        );
        let done = false;
        const purge = store.purge("acme").then((result) => {
          done = true;
          return result;
        });
        try {
          await vi.waitFor(async () => {
            const { rows } = await pool.query(
              `SELECT 1 FROM pg_stat_activity
               WHERE wait_event_type = 'Lock' AND query LIKE '%DELETE FROM "${CELL}"%'`
            );
            expect(rows).toHaveLength(1);
          });
          await add("zeta:3");
          await settle();
          expect(ran).toContain("zeta:3");
          expect(done).toBe(false);
        } finally {
          await holder.query("COMMIT");
          holder.release();
        }
        expect(await purge).toEqual({
          events: 2,
          streams: ["acme:1", "acme:2"],
        });
        await add("zeta:4");
        await settle();
        expect(ran.filter((s) => s.startsWith("zeta"))).toEqual([
          "zeta:1",
          "zeta:2",
          "zeta:3",
          "zeta:4",
        ]);
        // Nothing is left to claim for the events that are gone.
        expect(await store.claim(10, 10, "probe", 1000)).toEqual([]);
        await all.shutdown();
      });

      it("leaves a log that restores, with causes that are gone", async () => {
        await store.admit("acme");
        await store.admit("zeta");
        const [cause] = await store.commit(write("acme:1"), meta);
        const because: EventMeta = {
          correlation: "c",
          causation: { event: { id: cause.id, name: "E", stream: "acme:1" } },
        };
        await store.commit(write("shared"), because);
        await store.commit(write("zeta:1"), meta);
        await store.freeze("acme");
        await store.purge("acme");

        const { app } = build(async () => {});
        const copy = new InMemoryStore();
        const { kept } = await app.restore(store, {}, copy);
        expect(kept).toBe(2);
        const copied: string[] = [];
        await copy.query((e) => copied.push(e.stream));
        expect(copied).toEqual(["shared", "zeta:1"]);
        await app.shutdown();
      });

      it("lets a tenant that comes back start from nothing", async () => {
        const { app } = build(async () => {});
        const add = () =>
          app.do(
            "add",
            { stream: "acme:1", actor: as("acme:1") },
            { note: "n" }
          );
        await store.admit("acme");
        await add();
        await app.do("finish", { stream: "acme:1", actor: as("acme:1") }, {});
        await store.freeze("acme");
        await store.purge("acme");
        await store.admit("acme");
        const snap = await app.load(Item, {
          stream: "acme:1",
          actor: as("acme:1"),
        });
        expect(snap.state).toEqual({ done: false });
        const [added] = await add();
        expect(added.event?.version).toBe(0);
        await app.shutdown();
      });
    });
  });
});

describe("the cell option", () => {
  const objects = async (name: string) => {
    const { rows } = await pool.query<{ name: string }>(
      `SELECT c.relname AS name FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = $1 AND c.relname LIKE '%tenants%'
       UNION ALL
       SELECT p.proname FROM pg_proc p
         JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = $1 AND p.proname LIKE '%tenant%'`,
      [name]
    );
    return rows.map((r) => r.name).sort();
  };

  it("without it there is nothing extra, and the tenant methods refuse", async () => {
    const plain = new PostgresStore({ pool, schema: schema("nocell") });
    await plain.drop();
    await plain.seed();
    expect(await objects(schema("nocell"))).toEqual([]);
    await plain.commit(write("acme:1", "zeta:1"), caused_by("other:1"));
    await plain.truncate([{ stream: "acme:1" }]);
    for (const call of [
      () => plain.admit("acme"),
      () => plain.freeze("acme"),
      () => plain.tenants(),
      () => plain.locate("acme"),
    ])
      await expect((async () => call())()).rejects.toThrow('"cell" option');
    await plain.drop();
    await plain.dispose();
  });

  it("works beside an explicit schema, and drop removes what it made", async () => {
    const name = table("cell_public");
    const store = new PostgresStore({
      pool,
      cell: CELL,
      schema: "public",
      table: name,
    });
    await store.drop();
    await store.seed();
    const mine = async () =>
      (await objects("public")).filter((o) => o.startsWith(name));
    expect(await mine()).toHaveLength(2); // two functions
    await store.admit("acme");
    await store.commit(write("acme:1"), meta);
    await store.drop();
    expect(await mine()).toEqual([]);
    await store.dispose();
  });

  it("refuses a name that isn't short, lowercase and plain", () => {
    for (const cell of ["", "US1", "us-1", "us_1", "1us", "a".repeat(17)]) {
      expect(() => new PostgresStore({ pool, cell })).toThrow("cell must be");
      expect(() => new PostgresStore({ cell })).toThrow("cell must be");
    }
  });
});
