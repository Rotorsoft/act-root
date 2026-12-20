/**
 * `cells` opens several cells of a database, each with its own app, and places
 * new tenants by the app's rule. Restarting with another list never loses or
 * breaks a cell. Requires Postgres on :5431.
 */
import {
  act,
  asActor,
  dispose,
  log,
  projection,
  state,
  ZodEmpty,
} from "@rotorsoft/act";
import { Pool } from "pg";
import { z } from "zod";
import {
  type CellStatus,
  cell,
  cells,
  PostgresStore,
  relocate,
} from "../src/index.js";
import { database, ordinary } from "./database.js";
import { schema } from "./schema.js";

const suffix = schema("").slice(1);
const [A, B, C] = ["a", "b", "c"].map((n) => `${n}${suffix}`);
const server = {
  host: "localhost",
  port: 5431,
  connectionTimeoutMillis: 10_000,
};
const login = { ...server, ...(await ordinary(await database("cells_list"))) };
const pool = new Pool({ ...login, max: 20 });
// A superuser, so it sees every tenant's rows.
const admin = new Pool({
  ...login,
  user: "postgres",
  password: "postgres",
  max: 2,
});

const Counter = state({ Counter: z.object({ n: z.number() }) })
  .init(() => ({ n: 0 }))
  .emits({ Added: ZodEmpty })
  .patch({ Added: (_, { n }) => ({ n: n + 1 }) })
  .on({ add: ZodEmpty })
  .emit(() => ["Added", {}])
  .build();

// Writes to the tables of whichever cell it runs in.
const builder = act()
  .withState(Counter)
  .withProjection(
    projection("counters")
      .of(Counter)
      .flush(async (rows) => {
        for (const { stream, state } of rows)
          await pool.query(
            `INSERT INTO "${cell()}".counters VALUES ($1, split_part($1, ':', 1), $2)
             ON CONFLICT (stream) DO UPDATE SET n = $2`,
            [stream, state.n]
          );
      })
      .build()
  );
type Options = Parameters<typeof builder.build>[0];
const build = (options: Options) => builder.build(options);

// The app's own tables, made before any process starts.
const migrate = async (...names: string[]) => {
  for (const name of names)
    await pool.query(
      `CREATE SCHEMA IF NOT EXISTS "${name}";
       CREATE TABLE IF NOT EXISTS "${name}".counters (
         stream text PRIMARY KEY, tenant text NOT NULL, n int NOT NULL);`
    );
};

type Saas = Awaited<ReturnType<typeof start>>;
const started: { close(): Promise<void> }[] = [];
const start = async (
  names: string[],
  more: Partial<Parameters<typeof cells<ReturnType<typeof build>>>[0]> = {}
) => {
  const saas = await cells({ pool, names, build, ...more });
  started.push(saas);
  return saas;
};
const count = async (saas: Saas, tenant: string) => {
  const home = (await saas.locate(tenant))!;
  const up = saas.open.get(home.cell);
  if (!up) return 503;
  const actor = { id: "u", name: "u", tenant };
  const [snap] = await up.app.do("add", { stream: `${tenant}:x`, actor }, {});
  return snap.state.n;
};
const rows = async (name: string) =>
  (await admin.query(`SELECT stream, n FROM "${name}".counters ORDER BY 1`))
    .rows;
const limit = (most: number) => (status: readonly CellStatus[]) => {
  const free = status.find(({ tenants }) => tenants < most);
  if (!free) throw new Error("every cell is full");
  return free.cell;
};
const up = (name: string, tenants: number, frozen = 0) => ({
  cell: name,
  tenants,
  frozen,
  up: true,
});

const clean = () =>
  admin.query(
    [A, B, C, "act"]
      .map((name) => `DROP SCHEMA IF EXISTS "${name}" CASCADE;`)
      .join("")
  );
beforeEach(async () => {
  await clean();
  await migrate(A, B, C);
});
afterEach(async () => {
  for (const saas of started.splice(0)) await saas.close();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await clean();
  await Promise.all([pool.end(), admin.end()]);
});

describe("new tenants", () => {
  it("go to the cell with the fewest, the first on a tie", async () => {
    const saas = await start([B, A]);
    const homes: string[] = [];
    for (const tenant of ["t1", "t2", "t3"])
      homes.push((await saas.add(tenant)).cell);
    expect(homes).toEqual([B, A, B]);
    expect(await saas.list()).toEqual([up(B, 2), up(A, 1)]);
  });

  it("never pass the rule's limit, from two processes at once", async () => {
    const other = new Pool({ ...login, max: 20 });
    try {
      const one = await start([A, B, C], { place: limit(10) });
      const two = await start([A, B, C], { pool: other, place: limit(10) });
      // 40 tenants for 30 places, and the first 20 sign up twice.
      const answers = await Promise.allSettled(
        Array.from({ length: 60 }, (_, i) =>
          (i % 2 ? one : two).add(`t${i % 40}`)
        )
      );
      expect(await one.list()).toEqual([up(A, 10), up(B, 10), up(C, 10)]);
      for (const answer of answers)
        if (answer.status === "rejected")
          expect(answer.reason.message).toBe("every cell is full");
        else
          expect(await one.locate(answer.value.tenant)).toEqual(answer.value);
      await two.close();
    } finally {
      await other.end();
    }
  });

  it("get the same home when they sign up twice at once", async () => {
    const saas = await start([A, B]);
    const [one, two] = await Promise.all([
      saas.add("acme", { turn: 1 }),
      saas.add("acme", { turn: 2 }),
    ]);
    expect(two).toEqual(one);
    expect(await saas.list()).toEqual([up(A, 1), up(B, 0)]);
  });

  it("keep their cell, freeze, date and details when they sign up again", async () => {
    const saas = await start([A, B]);
    const before = Date.now() - 60_000;
    const home = await saas.add("acme", { terms: "2026-12", seats: 2 });
    expect(home).toEqual({
      tenant: "acme",
      cell: A,
      created_at: expect.any(Date),
      details: { terms: "2026-12", seats: 2 },
    });
    expect(home.created_at!.getTime()).toBeGreaterThan(before);
    await saas.open.get(A)!.store.freeze("acme");
    expect(await saas.add("acme", { terms: "later" })).toEqual({
      ...home,
      frozen_at: expect.any(Date),
    });
    expect(await saas.list()).toEqual([up(A, 1, 1), up(B, 0)]);
    expect(await saas.open.get(A)!.store.tenants()).toEqual([
      {
        tenant: "acme",
        created_at: home.created_at,
        details: home.details,
        frozen_at: expect.any(Date),
      },
    ]);
  });

  it("aren't saved when the rule fails or names a cell that isn't up", async () => {
    const saas = await start([A], { place: () => B });
    await expect(saas.add("acme")).rejects.toThrow(
      `Can't place "acme" in "${B}": the cells here are ${A}`
    );
    const full = await start([A], { place: limit(0) });
    await expect(full.add("acme")).rejects.toThrow("every cell is full");
    expect(await saas.locate("acme")).toBeUndefined();
  });

  it("aren't saved when the connection ends meanwhile, and can try again", async () => {
    const unhandled: unknown[] = [];
    const on_uncaught = (err: unknown) => unhandled.push(err);
    process.prependListener("uncaughtException", on_uncaught);
    const saas = await start([A]);
    // Holds the sign-up's turn, so it waits in its transaction.
    const other = await admin.connect();
    try {
      await other.query(`SELECT pg_advisory_lock(hashtext('"act"."tenants"'))`);
      const refused = expect(saas.add("acme")).rejects.toThrow();
      await vi.waitFor(async () => {
        const { rowCount } = await admin.query(
          `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
           WHERE usename = $1 AND wait_event_type = 'Lock'`,
          [login.user]
        );
        expect(rowCount).toBe(1);
      });
      await refused;
      // The ended connection's error reaches the client asynchronously.
      await new Promise((r) => setTimeout(r, 300));
    } finally {
      await other.query("SELECT pg_advisory_unlock_all()");
      other.release();
      process.removeListener("uncaughtException", on_uncaught);
    }
    expect(unhandled).toEqual([]);
    expect(await saas.locate("acme")).toBeUndefined();
    expect((await saas.add("acme")).cell).toBe(A);
  });

  it("need a name that can start a stream, and details that are an object", async () => {
    const saas = await start([A]);
    await expect(saas.add("a:b")).rejects.toThrow("tenant must be");
    await expect(saas.add("acme", "x" as never)).rejects.toThrow("record");
    expect(await saas.list()).toEqual([up(A, 0)]);
  });

  it("can sign up inside a request that names no tenant yet", async () => {
    const saas = await start([A]);
    const home = await asActor({ id: "new", name: "new" }, () =>
      saas.add("acme")
    );
    expect(home.cell).toBe(A);
  });
});

describe("a cell", () => {
  it("has its own app, which writes to its own tables", async () => {
    const saas = await start([A, B]);
    await saas.add("acme");
    await saas.add("zeta");
    expect(await count(saas, "acme")).toBe(1);
    expect(await count(saas, "zeta")).toBe(1);
    await vi.waitFor(async () => {
      expect(await rows(A)).toEqual([{ stream: "acme:x", n: 1 }]);
      expect(await rows(B)).toEqual([{ stream: "zeta:x", n: 1 }]);
    });
    expect([...saas.open.keys()]).toEqual([A, B]);
  });

  it("is named only inside its app", () => {
    expect(() => cell()).toThrow("only inside the app of a cell");
  });

  it("keeps tenants apart in the app's tables", async () => {
    const saas = await start([A]);
    await saas.add("acme");
    await saas.add("zeta");
    await count(saas, "acme");
    await count(saas, "zeta");
    await vi.waitFor(async () => expect(await rows(A)).toHaveLength(2));
    const seen = await asActor({ id: "u", name: "u", tenant: "acme" }, () =>
      pool.query(`SELECT stream FROM "${A}".counters`)
    );
    expect(seen.rows).toEqual([{ stream: "acme:x" }]);
  });

  it("gets the options for every store, and its name for the app", async () => {
    const built: string[] = [];
    const saas = await start([A, B], {
      store: { table: "log", notify: true },
      build: (options, name) => {
        built.push(name);
        return build(options);
      },
    });
    expect(built).toEqual([A, B]);
    for (const [name, { store }] of saas.open)
      expect(store.config).toMatchObject({
        cell: name,
        table: "log",
        notify: true,
      });
  });
});

describe("after a restart", () => {
  it("with the same list, nothing changed", async () => {
    const first = await start([A, B]);
    await first.add("acme");
    await count(first, "acme");
    await first.close();
    const next = await start([A, B]);
    expect(await count(next, "acme")).toBe(2);
    expect(await next.list()).toEqual([up(A, 1), up(B, 0)]);
  });

  it("with a new cell, new tenants go there and nobody moves", async () => {
    const first = await start([A]);
    await first.add("acme");
    await first.close();
    const next = await start([A, B]);
    expect((await next.add("zeta")).cell).toBe(B);
    expect((await next.locate("acme"))!.cell).toBe(A);
  });

  it("without a cell, it is down with all it has, and goes on when it is back", async () => {
    const all = await start([A, B]);
    await all.add("acme");
    await all.add("zeta");
    await all.close();
    // Takes a commit, and stops before any reaction to it.
    const web = await start([A, B], {
      build: (options) => builder.build({ ...options, drain: false }),
    });
    await count(web, "zeta");
    await web.close();

    const warn = vi.spyOn(log(), "warn");
    const without = await start([A]);
    expect(warn.mock.calls).toEqual([
      [expect.stringContaining(`"${B}" isn't open here`)],
    ]);
    expect(warn.mock.calls[0][0]).toContain("its 1 tenants");
    expect(await without.list()).toEqual([
      up(A, 1),
      { ...up(B, 1), up: false },
    ]);
    expect(await count(without, "acme")).toBe(1);
    expect(await count(without, "zeta")).toBe(503);
    // Its tenants aren't new, and nobody new goes there.
    expect((await without.add("zeta")).cell).toBe(B);
    expect((await without.add("fresh")).cell).toBe(A);
    expect(await rows(B)).toEqual([]);
    await without.close();

    const back = await start([B, A]);
    await vi.waitFor(async () =>
      expect(await rows(B)).toEqual([{ stream: "zeta:x", n: 1 }])
    );
    expect(await count(back, "zeta")).toBe(2);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("two groups with different lists keep one limit", async () => {
    const one = await start([A, B], { place: limit(1) });
    const two = await start([B, C], { place: limit(1) });
    const homes = [
      (await two.add("t1")).cell,
      (await one.add("t2")).cell,
      (await two.add("t3")).cell,
    ];
    expect(homes).toEqual([B, A, C]);
    await expect(one.add("t4")).rejects.toThrow("full");
    await expect(two.add("t4")).rejects.toThrow("full");
  });
});

describe("different apps in one database", () => {
  const Note = state({ Note: z.object({ text: z.string() }) })
    .init(() => ({ text: "" }))
    .emits({ Written: z.object({ text: z.string() }) })
    .on({ write: z.object({ text: z.string() }) })
    .emit((data) => ["Written", data])
    .build();
  const notes = act().withState(Note);

  it("each have their own cells, tenants and limit", async () => {
    const counters = await start([A, B], { place: limit(1) });
    await counters.add("acme");
    await counters.add("zeta");
    const warn = vi.spyOn(log(), "warn");
    const other = await cells({
      pool,
      names: [C],
      build: (options) => notes.build(options),
      place: limit(1),
    });
    started.push(other);
    // The other app's cells are no fault, so the warning claims none.
    expect(warn.mock.calls).toEqual(
      [A, B].map((name) => [
        `Cell "${name}" isn't open here: its 1 tenants can work only where it is in the list`,
      ])
    );

    // The first app is full, and this one isn't.
    await expect(counters.add("hooli")).rejects.toThrow("full");
    expect((await other.add("hooli")).cell).toBe(C);
    await expect(other.add("umbrella")).rejects.toThrow("full");

    const actor = { id: "u", name: "u", tenant: "hooli" };
    const { app } = other.open.get(C)!;
    const [snap] = await app.do(
      "write",
      { stream: "hooli:n", actor },
      { text: "hi" }
    );
    expect(snap.state).toEqual({ text: "hi" });
    expect(await count(counters, "acme")).toBe(1);

    // A tenant of one app isn't let into the other.
    expect((await other.add("acme")).cell).toBe(A);
    expect(other.open.has(A)).toBe(false);
    expect(await count(counters, "hooli")).toBe(503);
  });
});

describe("starting and stopping", () => {
  it("refuses a list or an option it can't honor", async () => {
    const bad = (options: object) =>
      expect(cells({ pool, names: [A], build, ...options } as never)).rejects;
    await bad({ names: [] }).toThrow("at least one cell");
    await bad({ names: [A, A] }).toThrow("named twice");
    await bad({ names: ["Not a cell"] }).toThrow("lowercase");
    await bad({ pool: {} }).toThrow("pg.Pool");
    await bad({ store: { schema: "x" } }).toThrow("schema");
    await bad({ migrate: () => {} }).toThrow("migrate");
  });

  it("closes the cells it had opened when one fails", async () => {
    const shutdown = vi.fn();
    await expect(
      cells({
        pool,
        names: [A, B],
        build: (options, name) => {
          if (name === B) throw new Error("can't build");
          const app = build(options);
          shutdown.mockImplementation(app.shutdown.bind(app));
          return { settle: () => {}, shutdown };
        },
      })
    ).rejects.toThrow("can't build");
    expect(shutdown).toHaveBeenCalledTimes(1);
  });

  it("closes every cell when the last check fails", async () => {
    const shutdown = vi.fn(async () => {});
    const broken = new Pool({ ...login, max: 2 });
    const query = broken.query.bind(broken) as (sql: string) => unknown;
    broken.query = ((sql: string) => {
      if (sql.includes("FULL JOIN")) throw new Error("connection lost");
      return query(sql);
    }) as typeof broken.query;
    await expect(
      cells({
        pool: broken,
        names: [A, B],
        build: () => ({ settle: () => {}, shutdown }),
      })
    ).rejects.toThrow("connection lost");
    expect(shutdown).toHaveBeenCalledTimes(2);
    await broken.end();
  });

  it("closes the stores even when an app can't shut down", async () => {
    const saas = await cells({
      pool,
      names: [A, B],
      build: (_, name) => ({
        settle: () => {},
        shutdown: vi
          .fn(async () => {})
          .mockImplementationOnce(async () => {
            if (name === A) throw new Error("can't shut down");
          }),
      }),
    });
    const stopped = [...saas.open.values()].map(({ store }) =>
      vi.spyOn(store, "dispose")
    );
    await expect(saas.close()).rejects.toThrow("can't shut down");
    for (const stop of stopped) expect(stop).toHaveBeenCalledTimes(1);
  });

  it("warns that a pool is too small for every cell to listen", async () => {
    const warn = vi.spyOn(log(), "warn");
    const small = new Pool({ ...login, max: 2 });
    const store = { notify: true };
    // Only serves requests, so it works.
    const web = await start([A, B], {
      pool: small,
      store,
      build: (options) => builder.build({ ...options, listen: false }),
    });
    expect(warn.mock.calls).toEqual([
      [expect.stringContaining("a `max` over 2, not 2")],
    ]);
    await web.add("acme");
    expect(await count(web, "acme")).toBe(1);
    await web.close();
    await small.end();

    await start([A, B], { store });
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("closes with act's dispose, and leaves the pool open", async () => {
    const saas = await start([A], { store: { notify: true } });
    const { app, store } = saas.open.get(A)!;
    const stopped = [vi.spyOn(app, "shutdown"), vi.spyOn(store, "dispose")];
    await dispose()();
    for (const stop of stopped) expect(stop).toHaveBeenCalled();
    expect((await pool.query("SELECT 1 AS one")).rows).toEqual([{ one: 1 }]);
  });
});

describe("tenants from before act kept a date", () => {
  // As the versions before left the table.
  const age = () =>
    admin.query(
      `ALTER TABLE act.tenants DROP COLUMN created_at, DROP COLUMN details`
    );

  it("get the date of their first event, if they have one", async () => {
    const first = await start([A, B]);
    for (const tenant of ["acme", "zeta", "idle"]) await first.add(tenant);
    await count(first, "acme");
    await count(first, "zeta");
    await first.close();
    await age();
    await admin.query(
      `UPDATE "${A}".events SET created = '2020-01-02T00:00:00Z'`
    );
    // A process that hasn't been seeded since still finds them.
    const old = new PostgresStore({ pool, cell: A });
    expect(await old.locate("acme")).toEqual({ tenant: "acme", cell: A });

    const next = await start([A, B]);
    expect((await next.locate("acme"))!.created_at).toEqual(
      new Date("2020-01-02T00:00:00Z")
    );
    expect((await next.locate("zeta"))!.created_at).toBeInstanceOf(Date);
    expect(await next.locate("idle")).toEqual({ tenant: "idle", cell: A });
    // The ones to come are dated by the table.
    expect((await next.add("fresh")).created_at).toBeInstanceOf(Date);
  });

  it("can be seeded by two processes at once", async () => {
    const first = await start([A, B]);
    await first.close();
    await age();
    await Promise.all([start([A, B]), start([B, A])]);
    const { rows: columns } = await admin.query(
      `SELECT attname FROM pg_attribute
       WHERE attrelid = 'act.tenants'::regclass AND attnum > 0 AND NOT attisdropped
       ORDER BY 1`
    );
    expect(columns.map((c) => c.attname)).toEqual([
      "cell",
      "created_at",
      "details",
      "frozen_at",
      "tenant",
    ]);
  });
});

it("keeps the date and the details of a tenant that moves", async () => {
  const saas = await start([A, B]);
  const { cell: _, ...facts } = await saas.add("acme", { terms: "1" });
  const [a, b] = [A, B].map((name) => saas.open.get(name)!.store);
  await relocate("acme", a, b);
  await b.admit("acme");
  expect(await saas.locate("acme")).toEqual({ ...facts, cell: B });

  const there = new Pool({
    ...server,
    ...(await ordinary(await database("cells_away"))),
    max: 4,
  });
  const away = new PostgresStore({ pool: there, cell: C });
  try {
    await away.drop();
    await away.seed();
    await relocate("acme", b, away);
    expect(await away.locate("acme")).toEqual({
      ...facts,
      cell: C,
      frozen_at: expect.any(Date),
    });
    await saas.add("plain");
    const home = (await saas.locate("plain"))!;
    await relocate("plain", saas.open.get(home.cell)!.store, away);
    expect(await away.locate("plain")).not.toHaveProperty("details");
  } finally {
    await there.end();
  }
});
