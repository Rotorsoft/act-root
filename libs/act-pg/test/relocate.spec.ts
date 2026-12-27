/**
 * Moving a tenant from one cell to another: nothing is lost, repeated or
 * half done, between two databases with different keys.
 */
import { randomBytes } from "node:crypto";
import {
  act,
  type EventMeta,
  InMemoryCache,
  NonRetryableError,
  StoreError,
  sensitive,
  state,
  ZodEmpty,
} from "@rotorsoft/act";
import { Client, Pool } from "pg";
import { z } from "zod";
import { PostgresStore, relocate } from "../src/index.js";
import { database, ordinary } from "./database.js";
import { schema } from "./schema.js";

const suffix = schema("").slice(1);
const [HERE, OTHER] = [await database("move1"), await database("move2")];
const connection = {
  host: "localhost",
  port: 5431,
  user: "postgres",
  password: "postgres",
  max: 10,
  connectionTimeoutMillis: 10_000,
};
// The stores connect as ordinary users, so row-level security is on. `here` and
// `there` look at the rows of every tenant.
const own_here = new Pool({ ...connection, ...(await ordinary(HERE)) });
const own_there = new Pool({ ...connection, ...(await ordinary(OTHER)) });
const here = new Pool({ ...connection, database: HERE });
const there = new Pool({ ...connection, database: OTHER });
const encrypted = (key: Buffer) => ({
  keyProvider: () => key,
  algorithm: "aes-256-gcm" as const,
});
const as = (stream: string) => ({
  id: "a",
  name: "a",
  tenant: stream.split(":")[0],
});
const meta: EventMeta = { correlation: "c", causation: {} };
const rows = async (pool: Pool, sql: string) => (await pool.query(sql)).rows;
// A store of `cell` whose key, the first time it is asked for, holds a copy
// halfway until `go()`.
const parked = (pool: Pool, cell: string) => {
  let go!: () => void;
  const held = new Promise<void>((resolve) => {
    go = resolve;
  });
  let copying!: () => void;
  const reached = new Promise<void>((resolve) => {
    copying = resolve;
  });
  const key = randomBytes(32);
  const store = new PostgresStore({
    pool,
    cell,
    pii_encryption: {
      keyProvider: async () => {
        copying();
        await held;
        return key;
      },
      algorithm: "aes-256-gcm",
    },
  });
  return { store, reached, go };
};
const sensitive_of = (pool: Pool, cell: string, stream: string) =>
  rows(
    pool,
    `SELECT pii IS NOT NULL AS kept FROM "${cell}".events WHERE stream = '${stream}' ORDER BY id`
  );

const Item = state({ Item: z.object({ n: z.number(), note: z.string() }) })
  .init(() => ({ n: 0, note: "" }))
  .emits({
    Added: z.object({ n: z.number(), note: sensitive(z.string()) }),
    Pinged: ZodEmpty,
  })
  .patch({
    Added: ({ data }, s) => ({ n: s.n + data.n, note: data.note }),
    Pinged: () => ({}),
  })
  .on({ add: z.object({ n: z.number(), note: z.string() }) })
  .emit((a) => ["Added", a])
  .on({ ping: ZodEmpty })
  .emit(() => ["Pinged", {}])
  .discloses(() => true)
  .build();

describe("relocate", () => {
  const FROM = `mvfrom${suffix}`.slice(0, 16);
  const TO = `mvto${suffix}`.slice(0, 16);
  let from: PostgresStore;
  let to: PostgresStore;
  const opened: { shutdown: () => Promise<unknown> }[] = [];

  afterAll(async () => {
    for (const pool of [own_here, own_there, here, there]) await pool.end();
  });
  beforeEach(async () => {
    from = new PostgresStore({
      pool: own_here,
      cell: FROM,
      notify: true,
      pii_encryption: encrypted(randomBytes(32)),
    });
    to = new PostgresStore({
      pool: own_there,
      cell: TO,
      notify: true,
      pii_encryption: encrypted(randomBytes(32)),
    });
    for (const store of [from, to]) {
      await store.drop();
      await store.seed();
    }
    await from.admit("acme");
    await from.admit("acmetwo");
    await to.admit("zeta");
  });
  afterEach(async () => {
    for (const app of opened.splice(0)) await app.shutdown();
    for (const store of [from, to]) {
      await store.drop();
      await store.dispose();
    }
  });

  // An app with an outside effect per tenant, and one shared by the cell.
  const open = (
    store: PostgresStore,
    effect: (event: { stream: string; data: { n: number } }) => Promise<void>,
    { autoSettle = false, projected = [] as string[] } = {}
  ) => {
    const tenant = (stream: string) => stream.split(":")[0];
    const app = act()
      .withState(Item)
      .on("Added")
      .do(
        async function send(event) {
          await effect(event);
        },
        { maxRetries: 1, backoff: { strategy: "fixed", baseMs: 1 } }
      )
      .to(({ stream }) => ({
        target: `${tenant(stream)}:mail`,
        source: `^${tenant(stream)}:`,
      }))
      .on("Added")
      .do(async function project(event) {
        projected.push(`${event.stream}@${event.version}`);
      })
      .to("everyone")
      .build({ scoped: { store, cache: new InMemoryCache() }, autoSettle });
    opened.push(app);
    return {
      app,
      add: (stream: string, n = 1) =>
        app.do("add", { stream, actor: as(stream) }, { n, note: `note ${n}` }),
      pass: async () => {
        await app.correlate();
        await app.drain();
      },
      load: async (stream: string) =>
        (await app.load(Item, { stream, actor: as(stream) })).state,
    };
  };
  const everything = async (pool: Pool, cell: string) => ({
    events: await rows(pool, `SELECT * FROM "${cell}".events ORDER BY id`),
    targets: await rows(
      pool,
      `SELECT * FROM "${cell}".events_streams ORDER BY stream`
    ),
    tenants: await rows(
      pool,
      `SELECT tenant FROM act.tenants WHERE cell = '${cell}' ORDER BY 1`
    ),
  });
  const target = async (pool: Pool, cell: string, stream: string) =>
    (
      await rows(
        pool,
        `SELECT at, retry, blocked, error, lane, priority, source,
                deferred_at::text, correlated_at
         FROM "${cell}".events_streams WHERE stream = '${stream}'`
      )
    )[0];

  it("copies versions, times, sensitive data and causes, and nothing of others", async () => {
    const caused = (id: number, stream: string): EventMeta => ({
      correlation: "c",
      causation: { event: { id, name: "Added", stream } },
    });
    const commit = async (stream: string, by: EventMeta, pii?: object) =>
      (
        await from.commit(
          [
            {
              stream,
              msgs: [{ name: "Added", data: { n: 1 }, pii: pii as never }],
            },
          ],
          by
        )
      )[0];
    const shared = await commit("shared", meta);
    const first = await commit("acme:1", meta, { note: "ünï ☃" });
    await commit("acmetwo:1", meta);
    await commit("acme:2", caused(first.id, "acme:1"));
    await commit("acme:1", caused(shared.id, "shared"));
    // Something is ahead of it in the other cell, so ids can't match.
    for (let i = 0; i < 7; i++)
      await to.commit(
        [{ stream: "zeta:1", msgs: [{ name: "Added", data: {} }] }],
        meta
      );
    const before = await everything(there, TO);

    expect(await relocate("acme", from, to)).toEqual({
      events: 3,
      subscriptions: 0,
      shared_targets: [],
    });
    const select = (cell: string) =>
      `SELECT stream, version, name, data, created::text
       FROM "${cell}".events WHERE stream ~ '^acme:' ORDER BY id`;
    expect(await rows(there, select(TO))).toEqual(
      await rows(here, select(FROM))
    );
    const after = await everything(there, TO);
    expect(after.events.slice(0, 7)).toEqual(before.events);
    const copied = after.events.slice(7);
    expect(copied.map((e) => e.meta.causation.event?.id)).toEqual([
      undefined,
      copied[0].id,
      -1, // the cell's own event stayed behind
    ]);
    const read: unknown[] = [];
    await to.query((e) => void read.push(e.pii), { stream: "^acme:" });
    expect(read).toEqual([{ note: "ünï ☃" }, null, null]);
    expect(copied[0].pii).not.toEqual(
      (await everything(here, FROM)).events[1].pii
    );

    // It arrives frozen, and stays frozen where it was.
    for (const store of [from, to]) {
      const acme = (await store.tenants()).find((o) => o.tenant === "acme");
      expect(acme?.frozen_at).toBeInstanceOf(Date);
    }
    // New events follow the copied ones.
    await to.admit("acme");
    const [next] = await to.commit(
      [{ stream: "acme:1", msgs: [{ name: "Added", data: {} }] }],
      meta
    );
    expect(next.id).toBeGreaterThan(copied[2].id);
    expect(next.version).toBe(2);
  });

  it("loses and repeats no delivery while the new cell works", async () => {
    const sent: string[] = [];
    const effect = async (event: { stream: string; data: { n: number } }) => {
      sent.push(`${event.stream}#${event.data.n}`);
    };
    const old_cell = open(from, effect);
    const projected: string[] = [];
    const new_cell = open(to, effect, { autoSettle: true, projected });
    // Delivered, then found but not delivered, then not even found.
    for (const n of [1, 2, 3]) await old_cell.add("acme:1", n);
    await old_cell.pass();
    await vi.waitFor(() => expect(sent).toHaveLength(3));
    await old_cell.add("acme:1", 4);
    await old_cell.add("acmetwo:1", 5);
    await old_cell.app.correlate();
    await old_cell.add("acme:2", 6);

    let busy = true;
    let zeta = 0;
    const traffic = (async () => {
      while (busy) await new_cell.add("zeta:1", ++zeta);
    })();
    await vi.waitFor(() => expect(zeta).toBeGreaterThan(3));
    const moved = await relocate("acme", from, to);
    expect(moved).toEqual({
      events: 5,
      subscriptions: 1,
      shared_targets: ["everyone"],
    });
    await to.admit("acme");
    await new_cell.add("acme:1", 7);
    busy = false;
    await traffic;
    await old_cell.pass(); // the old cell does nothing more for it

    const expected = [
      ...[1, 2, 3, 4, 7].map((n) => `acme:1#${n}`),
      "acme:2#6",
      "acmetwo:1#5",
      ...Array.from({ length: zeta }, (_, i) => `zeta:1#${i + 1}`),
    ].sort();
    await vi.waitFor(() => expect([...sent].sort()).toEqual(expected), {
      timeout: 5000,
    });
    // The shared projection reads what came, from the start.
    await vi.waitFor(() =>
      expect(projected.filter((p) => p.startsWith("acme:1"))).toEqual(
        [0, 1, 2, 3, 4].map((v) => `acme:1@${v}`)
      )
    );
  }, 15_000);

  it("wakes the new cell at admit, for events no reaction had seen", async () => {
    const sent: number[] = [];
    const effect = async (e: { data: { n: number } }) => {
      sent.push(e.data.n);
    };
    await open(from, effect).add("acme:1", 1);
    const { app } = open(to, effect, { autoSettle: true });
    const settled = new Promise((resolve) => app.on("settled", resolve));
    app.settle();
    await settled;
    await relocate("acme", from, to);
    await to.admit("acme");
    await vi.waitFor(() => expect(sent).toEqual([1]));
  });

  it("keeps blocks, retries and timers", async () => {
    const sent: string[] = [];
    let fail = true;
    const effect = async ({ stream }: { stream: string }) => {
      if (fail) throw new Error("no luck");
      sent.push(stream);
    };
    const old_cell = open(from, effect);
    await old_cell.add("acme:1");
    await old_cell.pass();
    await vi.waitFor(async () => {
      await old_cell.pass();
      expect((await target(here, FROM, "acme:mail")).blocked).toBe(true);
    });
    // A timer on another target, and one that waits for its first event.
    await from.subscribe([{ stream: "acme:timer", source: "^acme:" }]);
    await here.query(
      `UPDATE "${FROM}".events_streams
       SET deferred_at = now() + interval '1 second', correlated_at = 1, retry = 2,
           priority = 4, lane = 'slow' WHERE stream = 'acme:timer'`
    );
    await from.subscribe([{ stream: "acme:idle" }]);
    const names = ["acme:idle", "acme:mail", "acme:timer"];
    const read = (pool: Pool, cell: string) =>
      Promise.all(names.map((name) => target(pool, cell, name)));
    const before = await read(here, FROM);
    expect((await relocate("acme", from, to)).subscriptions).toBe(3);
    const after = await read(there, TO);
    // The ids are the same here: both cells start at 1.
    expect(after).toEqual(before);

    await to.admit("acme");
    fail = false;
    const new_cell = open(to, effect);
    await new_cell.pass();
    expect(sent).toEqual([]);
    expect(await to.claim(5, 5, "early", 10, "slow")).toEqual([]);
    await vi.waitFor(
      async () => {
        const [due] = await to.claim(5, 5, "probe", 1000, "slow");
        expect(due).toMatchObject({ stream: "acme:timer", retry: 3, at: -1 });
      },
      { timeout: 3000 }
    );
    await new_cell.app.unblock(["acme:mail"]);
    await vi.waitFor(async () => {
      await new_cell.pass();
      expect(sent).toEqual(["acme:1"]);
    });
  });

  it("either happens whole or not at all, whatever fails", async () => {
    const old_cell = open(from, async () => {});
    await old_cell.add("acme:1", 1);
    await old_cell.add("acme:1", 2);
    await old_cell.pass();
    const original = await everything(here, FROM);
    const untouched = await everything(there, TO);

    // Fails the nth statement, for every n until none is left to fail.
    const query = Client.prototype.query as (...args: any[]) => any;
    let failed = 0;
    for (let done = false; !done; ) {
      let statements = 0;
      const spy = vi
        .spyOn(Client.prototype, "query")
        .mockImplementation(function (this: Client, ...args: any[]) {
          if (args[0] !== "ROLLBACK" && ++statements > failed)
            args[0] = "SELECT broken_on_purpose()";
          return query.apply(this, args);
        } as never);
      try {
        await relocate("acme", from, to);
        done = true;
      } catch (error) {
        expect(error).toBeInstanceOf(Error);
        failed++;
      } finally {
        spy.mockRestore();
      }
      if (!done) {
        expect(await everything(here, FROM)).toEqual(original);
        expect(await everything(there, TO)).toEqual(untouched);
      }
    }
    expect(failed).toBeGreaterThan(15);
    expect((await everything(there, TO)).events).toHaveLength(2);
  }, 20_000);

  it("carries a forget that lands while it copies", async () => {
    const secret = [{ name: "Added", data: { n: 1 }, pii: { note: "x" } }];
    await from.commit([{ stream: "acme:1", msgs: secret as never }], meta);
    await from.commit([{ stream: "acme:2", msgs: secret as never }], meta);
    const { store, reached, go } = parked(own_there, TO);
    const moving = relocate("acme", from, store);
    await reached; // halfway through the copy
    expect(await from.forget_pii("acme:1")).toBe(1);
    go();
    await moving;
    expect(await sensitive_of(there, TO, "acme:1")).toEqual([{ kept: false }]);
    expect(await sensitive_of(there, TO, "acme:2")).toEqual([{ kept: true }]);
    await store.dispose();
  });

  it("replaces a frozen copy, and refuses a tenant the cell writes for", async () => {
    const old_cell = open(from, async () => {});
    await old_cell.add("acme:1", 1);
    await old_cell.pass();
    await relocate("acme", from, to);
    // Called off, so it goes on in the old cell, and moves again later.
    await from.admit("acme");
    await old_cell.add("acme:1", 2);
    expect((await relocate("acme", from, to)).events).toBe(2);
    expect((await everything(there, TO)).events).toHaveLength(2);

    await to.admit("acme");
    const now = await everything(there, TO);
    await from.admit("acme");
    await expect(relocate("acme", from, to)).rejects.toThrow("already writes");
    expect(await everything(there, TO)).toEqual(now);
    // Refused before it was frozen, so the old cell carries on.
    await old_cell.add("acme:1", 3);
  });

  it("clears a reaction row that a worker wrote back after a purge", async () => {
    const late = () =>
      to.subscribe([
        { stream: "acme:mail", source: "^acme:", correlated_at: 1 },
        { stream: "zeta:mail", source: "^zeta:", correlated_at: 1 },
      ]);
    const { add, pass } = open(from, async () => {});
    await add("acme:1");
    await pass(); // so a reaction row moves too, onto the one left here
    await late();
    // A worker that runs it would read the copied events from the start.
    const leases = await to.claim(10, 0, "late", 60_000);
    expect(leases).toHaveLength(2);
    await expect(relocate("acme", from, to)).rejects.toThrow("relocate");
    await to.ack(leases.map((lease) => ({ ...lease, at: 1 })));

    await relocate("acme", from, to);
    const { rows: head } = await there.query(
      `SELECT max(id) AS id FROM "${TO}".events`
    );
    expect(await target(there, TO, "acme:mail")).toMatchObject({
      at: head[0].id,
    });
    expect(await target(there, TO, "zeta:mail")).toBeDefined();
    expect(await to.tenants()).toContainEqual(
      expect.objectContaining({ tenant: "acme", frozen_at: expect.any(Date) })
    );
  });

  describe("within one database", () => {
    let next: PostgresStore;
    const NEXT = `mvnext${suffix}`.slice(0, 16);
    beforeEach(async () => {
      next = new PostgresStore({
        pool: own_here,
        cell: NEXT,
        notify: true,
        pii_encryption: encrypted(randomBytes(32)),
      });
      await next.drop();
      await next.seed();
      await next.admit("zeta");
    });
    afterEach(async () => {
      for (const app of opened.splice(0)) await app.shutdown();
      await next.drop();
      await next.dispose();
    });

    it("moves everything, and leaves nothing behind", async () => {
      const sent: string[] = [];
      const effect = async (event: { stream: string; data: { n: number } }) => {
        sent.push(`${event.stream}#${event.data.n}`);
      };
      const old_cell = open(from, effect);
      const new_cell = open(next, effect, { autoSettle: true });
      await old_cell.add("acme:1", 1);
      await old_cell.pass();
      await vi.waitFor(() => expect(sent).toEqual(["acme:1#1"]));
      await old_cell.add("acme:1", 2); // not delivered yet
      await old_cell.add("acmetwo:1", 3);
      await old_cell.app.correlate();

      let busy = true;
      let zeta = 0;
      const traffic = (async () => {
        while (busy) await new_cell.add("zeta:1", ++zeta);
      })();
      expect(await relocate("acme", from, next)).toEqual({
        events: 2,
        subscriptions: 1,
        shared_targets: expect.any(Array),
      });
      // It arrives frozen, in one place, and neither cell writes for it yet.
      expect(await from.locate("acme")).toEqual({
        tenant: "acme",
        cell: NEXT,
        created_at: expect.any(Date),
        frozen_at: expect.any(Date),
      });
      await expect(new_cell.add("acme:1", 0)).rejects.toThrow();
      await next.admit("acme");
      await new_cell.add("acme:1", 4);
      busy = false;
      await traffic;
      // A request that was routed just before the move.
      await expect(old_cell.add("acme:1", 9)).rejects.toThrow(
        "hasn't admitted"
      );
      await old_cell.pass();

      await vi.waitFor(() => {
        const acme = sent.filter((s) => s.startsWith("acme:"));
        expect(acme.sort()).toEqual(["acme:1#1", "acme:1#2", "acme:1#4"]);
      });
      expect(sent).toContain("acmetwo:1#3");
      expect(await new_cell.load("acme:1")).toEqual({ n: 7, note: "note 4" });
      const left = await everything(here, FROM);
      expect(left.events.map((e) => e.stream)).toEqual(["acmetwo:1"]);
      expect(left.targets.map((t) => t.stream)).not.toContain("acme:mail");
      expect(left.tenants).toEqual([{ tenant: "acmetwo" }]);
    }, 15_000);

    it("happens whole or not at all, whatever fails, and can be tried again", async () => {
      const old_cell = open(from, async () => {});
      await old_cell.add("acme:1", 1);
      await old_cell.add("acme:1", 2);
      await old_cell.pass();
      const original = await everything(here, FROM);
      const untouched = await everything(here, NEXT);
      const query = Client.prototype.query as (...args: any[]) => any;
      let failed = 0;
      for (let done = false; !done; ) {
        let statements = 0;
        const spy = vi
          .spyOn(Client.prototype, "query")
          .mockImplementation(function (this: Client, ...args: any[]) {
            if (args[0] !== "ROLLBACK" && ++statements > failed)
              args[0] = "SELECT broken_on_purpose()";
            return query.apply(this, args);
          } as never);
        try {
          await relocate("acme", from, next);
          done = true;
        } catch (error) {
          expect(error).toBeInstanceOf(Error);
          failed++;
        } finally {
          spy.mockRestore();
        }
        if (!done) {
          expect(await everything(here, FROM)).toEqual(original);
          expect(await everything(here, NEXT)).toEqual(untouched);
        }
      }
      expect(failed).toBeGreaterThan(15);
      expect((await everything(here, NEXT)).events).toHaveLength(2);
      expect((await everything(here, FROM)).events).toEqual([]);
    }, 20_000);

    it("carries a forget that lands while it copies", async () => {
      const secret = [{ name: "Added", data: { n: 1 }, pii: { note: "x" } }];
      await from.commit([{ stream: "acme:1", msgs: secret as never }], meta);
      const { store, reached, go } = parked(own_here, NEXT);
      const moving = relocate("acme", from, store);
      await reached;
      expect(await from.forget_pii("acme:1")).toBe(1);
      go();
      await moving;
      expect(await sensitive_of(here, NEXT, "acme:1")).toEqual([
        { kept: false },
      ]);
      await store.dispose();
    });

    it("makes a forget that comes as it finishes wait, then say where the tenant went", async () => {
      const secret = [{ name: "Added", data: { n: 1 }, pii: { note: "x" } }];
      await from.commit([{ stream: "acme:1", msgs: secret as never }], meta);
      // The move takes the tenant's row, then waits for the new cell's commits.
      const holder = await here.connect();
      await holder.query("BEGIN");
      await holder.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
        `"${NEXT}"."events"`,
      ]);
      const waiting = (what: string) =>
        vi.waitFor(async () => {
          const { rows: found } = await here.query(
            `SELECT count(*)::int AS n FROM pg_stat_activity
             WHERE wait_event_type = 'Lock' AND query LIKE $1`,
            [what]
          );
          expect(found[0].n).toBe(1);
        });
      try {
        const moving = relocate("acme", from, next);
        await waiting("%pg_advisory_xact_lock(hashtext%");
        const forgetting = from.forget_pii("acme:1").catch((error) => error);
        await waiting("%FOR SHARE%");
        await holder.query("ROLLBACK");
        await moving;
        const refused = await forgetting;
        expect(refused).toBeInstanceOf(NonRetryableError);
        expect(refused.message).toContain(`lives in cell "${NEXT}"`);
      } finally {
        holder.release();
      }
      // Where it lives now, it forgets.
      expect(await sensitive_of(here, NEXT, "acme:1")).toEqual([
        { kept: true },
      ]);
      expect(await next.forget_pii("acme:1")).toBe(1);
      expect(await sensitive_of(here, NEXT, "acme:1")).toEqual([
        { kept: false },
      ]);
    });

    it("can be called off before, and moved back after", async () => {
      const old_cell = open(from, async () => {});
      const new_cell = open(next, async () => {});
      await old_cell.add("acme:1", 1);
      await from.freeze("acme"); // a move that failed leaves it so
      await from.admit("acme");
      await old_cell.add("acme:1", 2);
      expect(await old_cell.load("acme:1")).toEqual({ n: 3, note: "note 2" });

      await relocate("acme", from, next);
      await next.admit("acme");
      await new_cell.add("acme:1", 4);
      await relocate("acme", next, from);
      await from.admit("acme");
      expect(await old_cell.load("acme:1")).toEqual({ n: 7, note: "note 4" });
      expect((await everything(here, NEXT)).events).toEqual([]);
    });

    it("clears a reaction row that a worker wrote back after it left", async () => {
      const old_cell = open(from, async () => {});
      await old_cell.add("acme:1");
      await old_cell.pass();
      await next.subscribe([
        { stream: "acme:mail", source: "^acme:", correlated_at: 1 },
      ]);
      await relocate("acme", from, next);
      const { events, targets } = await everything(here, NEXT);
      expect(targets.find((t) => t.stream === "acme:mail")).toMatchObject({
        at: events[0].id,
      });
    });

    it("refuses a tenant that lives elsewhere, and deletes nothing", async () => {
      const { add } = open(next, async () => {});
      await add("zeta:1", 1);
      const before = await everything(here, NEXT);
      await expect(relocate("zeta", from, next)).rejects.toThrow(
        'hasn\'t admitted "zeta"'
      );
      await expect(relocate("nobody", from, next)).rejects.toThrow(
        'hasn\'t admitted "nobody"'
      );
      expect(await everything(here, NEXT)).toEqual(before);
      await add("zeta:1", 2);

      // From another database, when a third cell here writes for it.
      await to.freeze("zeta");
      await expect(relocate("zeta", to, from)).rejects.toThrow(
        `lives in cell "${NEXT}"`
      );
    });
  });

  it("gives the right state to a machine that had it cached, called off or back", async () => {
    const old_cell = open(from, async () => {});
    const new_cell = open(to, async () => {});
    const at = (n: number, note: string) => ({ n, note });
    await old_cell.add("acme:1", 1);
    expect(await old_cell.load("acme:1")).toEqual(at(1, "note 1"));

    // Called off.
    await relocate("acme", from, to);
    expect(await new_cell.load("acme:1")).toEqual(at(1, "note 1"));
    await to.purge("acme");
    await from.admit("acme");
    await old_cell.add("acme:1", 2);
    expect(await old_cell.load("acme:1")).toEqual(at(3, "note 2"));

    // Moved, changed there, and back again.
    await relocate("acme", from, to);
    await to.admit("acme");
    await from.purge("acme");
    await new_cell.add("acme:1", 4);
    expect(await new_cell.load("acme:1")).toEqual(at(7, "note 4"));
    await relocate("acme", to, from);
    await from.admit("acme");
    expect(await old_cell.load("acme:1")).toEqual(at(7, "note 4"));
    const [snap] = await old_cell.add("acme:1", 10);
    expect(snap.event?.version).toBe(3);
    expect(await old_cell.load("acme:1")).toEqual(at(17, "note 10"));
  });

  it("waits for a reaction that is running", async () => {
    let finish!: () => void;
    let started!: () => void;
    const running = new Promise<void>((resolve) => {
      started = resolve;
    });
    const { add, pass } = open(from, () => {
      started();
      return new Promise<void>((resolve) => {
        finish = resolve;
      });
    });
    await add("acme:1");
    const work = pass();
    await running;
    const error: any = await relocate("acme", from, to).catch((e) => e);
    expect(error).toBeInstanceOf(StoreError);
    expect(error.cause.message).toContain('still running "acme:mail"');
    expect(await to.tenants()).toEqual([
      { tenant: "zeta", created_at: expect.any(Date) },
    ]);
    finish();
    await work;
    expect((await relocate("acme", from, to)).events).toBe(1);
  });

  it("recovers a tenant from a backup of the same cell in another database", async () => {
    const backup = new PostgresStore({ pool: own_there, cell: FROM });
    try {
      await backup.seed();
      await backup.admit("acme");
      await backup.commit(
        [{ stream: "acme:1", msgs: [{ name: "Added", data: { n: 1 } }] }],
        meta
      );
      await from.freeze("acme");
      await from.purge("acme");
      expect((await relocate("acme", backup, from)).events).toBe(1);
      // Without the key, sensitive data would arrive unreadable.
      await to.admit("beta");
      await to.commit(
        [
          {
            stream: "beta:1",
            msgs: [{ name: "Added", data: {}, pii: { note: "x" } }],
          },
        ],
        meta
      );
      const keyless = new PostgresStore({ pool: own_there, cell: TO });
      await expect(relocate("beta", keyless, from)).rejects.toThrow("no key");
      expect((await from.tenants()).map((o) => o.tenant)).toEqual([
        "acme",
        "acmetwo",
      ]);
    } finally {
      await backup.drop();
    }
  });

  it("refuses one store as both ends, unknown tenants and stores without a cell", async () => {
    const before = await everything(here, FROM);
    const refused = async (work: Promise<unknown>, says: string) => {
      const error: any = await work.catch((e) => e);
      expect(error).toBeInstanceOf(NonRetryableError);
      expect(error.message).toContain(says);
    };
    // The same store through another pool, frozen: its copy is the original.
    await from.freeze("acme");
    const pool = new Pool({ ...connection, database: HERE });
    const same = new PostgresStore({ pool, cell: FROM });
    await refused(relocate("acme", from, same), "both stores are cell");
    await pool.end();
    await refused(relocate("nobody", from, to), 'hasn\'t admitted "nobody"');
    await from.freeze("acmetwo");
    expect((await relocate("acmetwo", from, to)).events).toBe(0);
    expect((await everything(here, FROM)).events).toEqual(before.events);

    const plain = new PostgresStore({ pool: own_here, schema: FROM });
    for (const work of [
      () => relocate("acme", plain, to),
      () => relocate("acme", to, plain),
    ])
      await expect((async () => work())()).rejects.toThrow("cell");
    await expect((async () => relocate("a:b", from, to))()).rejects.toThrow(
      "must be a name"
    );
  });
});
