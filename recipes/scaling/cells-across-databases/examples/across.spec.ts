/**
 * Two deployments, each a database of its own on the docker Postgres (:5431),
 * and a directory in a third, with the edge in front.
 */
import { readFile } from "node:fs/promises";
import { PostgresStore } from "@rotorsoft/act-pg";
import { Pool } from "pg";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { database, ordinary } from "../../../../libs/act-pg/test/database.js";
import { type OpenDeployment, openDeployment } from "./deployment.js";
import { migrateDirectory, directory as openDirectory } from "./directory.js";
import { finishSignUps, openEdge } from "./edge.js";
import { mover as openMover, type Step } from "./move.js";
import { busiest, gauge, leastLoaded, review } from "./placement.js";

const EAST = ["ea1", "ea2"];
const WEST = ["we1", "we2"];
const server = {
  host: "localhost",
  port: 5431,
  connectionTimeoutMillis: 10_000,
};
const login = async (name: string) => ({
  ...server,
  ...(await ordinary(await database(name))),
});
const [dirLogin, eastLogin, westLogin] = await Promise.all([
  login("xdir"),
  login("xeast"),
  login("xwest"),
]);
const superuser = (of: typeof eastLogin) =>
  new Pool({ ...of, user: "postgres", password: "postgres", max: 2 });
const user = (request: Request) => {
  const tenant = request.headers.get("x-tenant");
  if (!tenant) throw new Error("no user");
  return { id: "u1", name: "Ann", tenant };
};

class Stopped extends Error {}

describe("cells across databases", () => {
  const admins = {
    dir: superuser(dirLogin),
    east: superuser(eastLogin),
    west: superuser(westLogin),
  };
  const dirPool = new Pool({ ...dirLogin, max: 6 });
  const directory = openDirectory(dirPool);
  let east: OpenDeployment;
  let west: OpenDeployment;
  let deployments: Map<string, OpenDeployment>;
  let pick = (accepting: string[]) => accepting[0];
  const edge = () =>
    openEdge({ directory, deployments, user, pick: (a) => pick(a) });
  const movers: ReturnType<typeof openMover>[] = [];
  const mover = (progress?: (tenant: string, step: Step) => unknown) => {
    const opened = openMover({ directory, sides: deployments, progress });
    movers.push(opened);
    return opened;
  };
  const stopAt = (at: Step) => (_: string, step: Step) => {
    if (step === at) throw new Stopped(at);
  };

  const drop = async () => {
    await admins.dir.query("DROP SCHEMA IF EXISTS directory CASCADE");
    for (const [admin, cells] of [
      [admins.east, EAST],
      [admins.west, WEST],
    ] as const)
      await admin.query(
        [...cells, "act"]
          .map((s) => `DROP SCHEMA IF EXISTS "${s}" CASCADE;`)
          .join("")
      );
  };

  const send = (
    web: {
      request: (
        path: string,
        init: RequestInit
      ) => Response | Promise<Response>;
    },
    tenant: string,
    action: string,
    stream: string,
    body: object = {}
  ) =>
    Promise.resolve(
      web.request(`/api/${tenant}/actions/${action}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-tenant": tenant,
          "x-stream": stream,
        },
        body: JSON.stringify(body),
      })
    );
  const signUp = (web: ReturnType<typeof edge>["web"], tenant: string) =>
    Promise.resolve(
      web.request("/signup", {
        method: "POST",
        headers: { "x-tenant": tenant },
      })
    );
  const bill = async (
    web: ReturnType<typeof edge>["web"],
    tenant: string,
    stream: string
  ) => {
    expect(
      (await send(web, tenant, "sendInvoice", stream, { amount: 10 })).status
    ).toBe(200);
    expect((await send(web, tenant, "payInvoice", stream)).status).toBe(200);
  };

  // What each database holds of a tenant.
  const holds = async (tenant: string) => {
    const found: Record<
      string,
      { cell: string; frozen: boolean; events: number }
    > = {};
    for (const [name, admin, cells] of [
      ["east", admins.east, EAST],
      ["west", admins.west, WEST],
    ] as const) {
      const { rows } = await admin.query<{ cell: string; frozen: boolean }>(
        "SELECT cell, frozen_at IS NOT NULL AS frozen FROM act.tenants WHERE tenant = $1",
        [tenant]
      );
      let events = 0;
      for (const cell of cells)
        events += (
          await admin.query<{ n: number }>(
            `SELECT count(*)::int AS n FROM "${cell}".events WHERE tenant = $1`,
            [tenant]
          )
        ).rows[0].n;
      if (rows[0] || events) found[name] = { ...rows[0], events };
    }
    return found;
  };
  const versions = async (admin: Pool, cells: string[], tenant: string) => {
    const all: string[] = [];
    for (const cell of cells)
      all.push(
        ...(
          await admin.query<{ key: string }>(
            `SELECT stream || '/' || version AS key FROM "${cell}".events
             WHERE tenant = $1 ORDER BY key`,
            [tenant]
          )
        ).rows.map(({ key }) => key)
      );
    return all.sort();
  };
  const invoiceRows = async (admin: Pool, cells: string[], tenant: string) => {
    let n = 0;
    for (const cell of cells)
      n += (
        await admin.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM "${cell}".invoices WHERE tenant = $1`,
          [tenant]
        )
      ).rows[0].n;
    return n;
  };

  beforeAll(drop);
  beforeEach(async () => {
    await migrateDirectory(admins.dir);
    await admins.dir.query(
      `GRANT USAGE ON SCHEMA directory TO "${dirLogin.user}";
       GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA directory TO "${dirLogin.user}";`
    );
    east = await openDeployment({
      name: "east",
      cells: EAST,
      connection: eastLogin,
      user,
    });
    west = await openDeployment({
      name: "west",
      cells: WEST,
      connection: westLogin,
      user,
    });
    deployments = new Map([
      ["east", east],
      ["west", west],
    ]);
    await directory.add("east");
    await directory.add("west");
    pick = (accepting) => accepting[0];
  });
  afterEach(async () => {
    for (const m of movers.splice(0)) await m.close();
    await east?.close();
    await west?.close();
    await drop();
  });
  afterAll(async () => {
    await dirPool.end();
    for (const admin of Object.values(admins)) await admin.end();
  });

  it("works on the directory the README's SQL creates", async () => {
    const readme = await readFile(
      new URL("../README.md", import.meta.url),
      "utf8"
    );
    const sql = readme
      .split("## The directory")[1]
      .split("```sql")[1]
      .split("```")[0];
    await admins.dir.query("DROP SCHEMA directory CASCADE");
    await admins.dir.query(sql);
    await admins.dir.query(
      `GRANT USAGE ON SCHEMA directory TO "${dirLogin.user}";
       GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA directory TO "${dirLogin.user}";`
    );
    await directory.add("east");
    await directory.add("west");
    const { web } = edge();
    expect((await signUp(web, "acme")).status).toBe(201);
    await bill(web, "acme", "inv-1");
    await directory.claim("zeta", () => "west");
    expect(await finishSignUps({ directory, deployments }, 0)).toBe(1);
    await bill(web, "zeta", "inv-1");
  });

  it("signs a tenant up in the database the directory names, and serves it there", async () => {
    const { web } = edge();
    pick = () => "west";
    expect((await signUp(web, "acme")).status).toBe(201);
    expect(await directory.find("acme")).toMatchObject({
      database: "west",
      ready: true,
    });
    await bill(web, "acme", "inv-1");
    expect(await holds("acme")).toEqual({
      west: { cell: expect.stringMatching(/^we/), frozen: false, events: 2 },
    });
    // A second sign-up finds the first one's database.
    pick = () => "east";
    expect((await signUp(web, "acme")).status).toBe(200);
    expect((await directory.find("acme"))?.database).toBe("west");
  });

  it("gives two sign-ups of one tenant at once one database", async () => {
    const { web } = edge();
    let turn = 0;
    pick = () => (turn++ % 2 ? "west" : "east");
    const answers = await Promise.all(
      Array.from({ length: 6 }, () => signUp(web, "acme"))
    );
    expect(
      answers.every(({ status }) => status === 201 || status === 200)
    ).toBe(true);
    const named = (await directory.find("acme"))!.database;
    expect(Object.keys(await holds("acme"))).toEqual([named]);
  });

  it("finishes a sign-up that stopped between the directory and the database", async () => {
    const { web } = edge();
    // The crash: the directory has the row, the database has nothing.
    await directory.claim("acme", () => "east");
    expect(
      (await send(web, "acme", "sendInvoice", "inv-1", { amount: 1 })).status
    ).toBe(503);
    expect(await holds("acme")).toEqual({});
    // The sign-up sent again finishes it; so would the sweep.
    expect((await signUp(web, "acme")).status).toBe(201);
    await bill(web, "acme", "inv-1");

    await directory.claim("zeta", () => "west");
    expect(await finishSignUps({ directory, deployments }, 0)).toBe(1);
    await bill(web, "zeta", "inv-1");
    expect(Object.keys(await holds("zeta"))).toEqual(["west"]);
  });

  it("refuses a request for a tenant nobody signed up, without signing it up", async () => {
    const { web } = edge();
    expect(
      (await send(web, "ghost", "sendInvoice", "inv-1", { amount: 1 })).status
    ).toBe(404);
    expect(await directory.find("ghost")).toBeUndefined();
    expect(await holds("ghost")).toEqual({});
  });

  it("moves a tenant between databases, with its events, reactions and read models", async () => {
    const { web } = edge();
    await signUp(web, "acme"); // east
    await signUp(web, "zeta"); // east, stays
    for (const n of [1, 2, 3]) await bill(web, "acme", `inv-${n}`);
    await bill(web, "zeta", "inv-1");
    await vi.waitFor(async () =>
      expect(await invoiceRows(admins.east, EAST, "acme")).toBe(3)
    );
    const before = await versions(admins.east, EAST, "acme");

    await mover().moveTenant("acme", "west");

    expect(await directory.find("acme")).toMatchObject({
      database: "west",
      moving_from: null,
      moving_to: null,
    });
    expect(await holds("acme")).toEqual({
      west: { cell: expect.stringMatching(/^we/), frozen: false, events: 6 },
    });
    expect(await versions(admins.west, WEST, "acme")).toEqual(before);
    // The old database's read models are cleared; the new one's fill themselves.
    expect(await invoiceRows(admins.east, EAST, "acme")).toBe(0);
    // No commit tells the new database's workers; their poll finds the copy.
    await vi.waitFor(
      async () => expect(await invoiceRows(admins.west, WEST, "acme")).toBe(3),
      { timeout: 15_000, interval: 200 }
    );
    // It works from its new database, and its neighbour never noticed.
    await bill(web, "acme", "inv-4");
    await bill(web, "zeta", "inv-2");
    expect((await holds("acme")).west.events).toBe(8);
    expect(Object.keys(await holds("zeta"))).toEqual(["east"]);
    // One receipt in the new database: the three paid before the move weren't sent again.
    const cell = (await holds("acme")).west.cell;
    await vi.waitFor(async () => {
      const { rows } = await admins.west.query<{ sent: number }>(
        `SELECT sent FROM "${cell}".receipts WHERE tenant = 'acme'`
      );
      expect(rows.map(({ sent }) => sent)).toEqual([1]);
    });
  }, 30_000);

  // What a request answers after the mover stopped before each step, and that
  // running it again finishes the move with nothing lost or repeated.
  it.each([
    ["copy", 200, "east"],
    ["point", 503, "east"],
    ["admit", 503, "west"],
    ["purge", 200, "west"],
    ["settle", 200, "west"],
  ] as const)(
    "finishes a move that stopped before %s",
    async (step, status, routed) => {
      const { web } = edge();
      await signUp(web, "acme");
      await bill(web, "acme", "inv-1");
      const before = await versions(admins.east, EAST, "acme");

      await expect(
        mover(stopAt(step)).moveTenant("acme", "west")
      ).rejects.toThrow(Stopped);
      expect((await directory.find("acme"))?.database).toBe(routed);
      expect((await directory.moving()).map(({ tenant }) => tenant)).toEqual([
        "acme",
      ]);
      const answer = await send(web, "acme", "sendInvoice", "inv-2", {
        amount: 5,
      });
      expect(answer.status).toBe(status);
      if (status === 503)
        expect(answer.headers.get("retry-after")).toBeTruthy();
      const extra = status === 200 ? ["acme:inv-2/0"] : [];

      expect(await mover().finishMoves()).toEqual(["acme"]);
      expect(await directory.moving()).toEqual([]);
      expect(await holds("acme")).toEqual({
        west: {
          cell: expect.stringMatching(/^we/),
          frozen: false,
          events: before.length + extra.length,
        },
      });
      expect(await versions(admins.west, WEST, "acme")).toEqual(
        [...before, ...extra].sort()
      );
      await bill(web, "acme", "inv-3");
    }
  );

  it("repeats in the new database a forget that stayed in the old one", async () => {
    const { web } = edge();
    await signUp(web, "acme"); // east
    const cell = (await holds("acme")).east.cell;
    const raw = new PostgresStore({ pool: admins.east, cell });
    await raw.commit(
      [
        {
          stream: "acme:profile",
          msgs: [{ name: "Noted", data: {}, pii: { email: "a@b.c" } as never }],
        },
      ],
      { correlation: "c", causation: {} }
    );
    await expect(
      mover(stopAt("purge")).moveTenant("acme", "west")
    ).rejects.toThrow(Stopped);
    // Reached the old database as the copy finished.
    expect(await raw.forget_pii("acme:profile")).toBe(1);
    await raw.dispose();
    await mover().finishMoves();
    const there = (await holds("acme")).west.cell;
    const { rows } = await admins.west.query(
      `SELECT pii FROM "${there}".events WHERE stream = 'acme:profile'`
    );
    expect(rows).toEqual([{ pii: null }]);
  });

  it("calls a move off before the directory points to the new database", async () => {
    const { web } = edge();
    await signUp(web, "acme");
    await bill(web, "acme", "inv-1");
    await expect(
      mover(stopAt("point")).moveTenant("acme", "west")
    ).rejects.toThrow(Stopped);
    expect(await holds("acme")).toEqual({
      east: { cell: expect.stringMatching(/^ea/), frozen: true, events: 2 },
      west: { cell: expect.stringMatching(/^we/), frozen: true, events: 2 },
    });

    await mover().callOff("acme");
    expect(await directory.find("acme")).toMatchObject({
      database: "east",
      moving_to: null,
    });
    expect(await holds("acme")).toEqual({
      east: { cell: expect.stringMatching(/^ea/), frozen: false, events: 2 },
    });
    // The copy's read-model rows went with it.
    expect(await invoiceRows(admins.west, WEST, "acme")).toBe(0);
    await bill(web, "acme", "inv-2");
  });

  it("won't call a move off once requests go to the new database", async () => {
    const { web } = edge();
    await signUp(web, "acme");
    await expect(
      mover(stopAt("admit")).moveTenant("acme", "west")
    ).rejects.toThrow(Stopped);
    await expect(mover().callOff("acme")).rejects.toThrow(/finish the move/);
    await mover().finishMoves();
    expect(Object.keys(await holds("acme"))).toEqual(["west"]);
  });

  it("never recreates a moved tenant in the database it left", async () => {
    const { web } = edge();
    await signUp(web, "acme");
    await bill(web, "acme", "inv-1");
    await mover().moveTenant("acme", "west");

    // A request that went straight to the old database, as a stale route would.
    const stale = await send(east.machine.web, "acme", "sendInvoice", "inv-9", {
      amount: 1,
    });
    expect(stale.status).toBe(404);
    // Signing up again finds the directory's answer.
    pick = () => "east";
    expect((await signUp(web, "acme")).status).toBe(200);
    expect(Object.keys(await holds("acme"))).toEqual(["west"]);
    // Through the edge, it is served where it lives.
    await bill(web, "acme", "inv-2");
  });

  it("follows a move that lands while a request is on its way", async () => {
    const { web } = edge();
    await signUp(web, "acme");
    const mine = mover();
    // The edge reads the directory, then the move finishes, then the request
    // reaches the old database: the edge looks again and goes to the new one.
    const find = directory.find;
    let once = true;
    directory.find = async (tenant) => {
      const entry = await find(tenant);
      if (once && entry?.database === "east") {
        once = false;
        await mine.moveTenant("acme", "west");
      }
      return entry;
    };
    try {
      expect(
        (await send(web, "acme", "sendInvoice", "inv-1", { amount: 1 })).status
      ).toBe(200);
    } finally {
      directory.find = find;
    }
    expect(await holds("acme")).toEqual({
      west: { cell: expect.stringMatching(/^we/), frozen: false, events: 1 },
    });
  });

  it("lets one mover at a time work on a tenant", async () => {
    const { web } = edge();
    await signUp(web, "acme");
    let release!: () => void;
    const parked = new Promise<void>((resolve) => {
      release = resolve;
    });
    const first = mover(async (_, step) => {
      if (step === "copy") await parked;
    }).moveTenant("acme", "west");
    await vi.waitFor(async () =>
      expect((await directory.moving()).length).toBe(1)
    );
    await expect(mover().moveTenant("acme", "west")).rejects.toThrow(
      /Another mover/
    );
    release();
    await first;
    expect(Object.keys(await holds("acme"))).toEqual(["west"]);
  });

  it("closes a busy database to sign-ups, and finds the tenants to move out", async () => {
    const { web } = edge();
    await signUp(web, "acme"); // east
    await signUp(web, "zeta"); // east
    const gauges = new Map([
      ["east", gauge(east)],
      ["west", gauge(west)],
    ]);
    const read = async () => Promise.all([...gauges.values()].map((g) => g()));
    await read(); // the first reading starts the rate
    for (let n = 0; n < 6; n++) await bill(web, "acme", `inv-${n}`);
    await bill(web, "zeta", "inv-0");
    const loads = await read();
    const at = new Map(loads.map((l) => [l.database, l]));
    expect(at.get("east")!.commitsPerSecond).toBeGreaterThan(0);
    expect(at.get("west")!.commitsPerSecond).toBe(0);
    expect(at.get("east")!.tenants).toBe(2);
    expect(at.get("east")!.bytes).toBeGreaterThan(0);

    const decisions = await review(directory, loads, {
      commitsPerSecond: 0.001,
      bytes: Number.MAX_SAFE_INTEGER,
      lagging: 1_000,
    });
    expect(decisions.find((d) => d.database === "east")?.reasons).toHaveLength(
      1
    );
    expect(await directory.databases()).toEqual([
      { name: "east", accepting: false },
      { name: "west", accepting: true },
    ]);
    // New tenants go where there is room, by load.
    pick = leastLoaded(() => at);
    expect((await signUp(web, "beta")).status).toBe(201);
    expect((await directory.find("beta"))?.database).toBe("west");
    // The busiest tenant is the one to move.
    expect((await busiest(east))[0]).toEqual({ tenant: "acme", commits: 12 });
    await mover().moveTenant("acme", "west");
    expect(Object.keys(await holds("acme"))).toEqual(["west"]);
    // Every database full: the last open one stays open.
    await review(directory, loads, {
      commitsPerSecond: -1,
      bytes: 0,
      lagging: -1,
    });
    expect((await directory.databases()).every((d) => d.accepting)).toBe(true);
  });

  it("puts the directory right after it was restored from an older backup", async () => {
    const { web } = edge();
    await signUp(web, "acme"); // east
    await signUp(web, "zeta"); // east
    await bill(web, "acme", "inv-1");
    // The backup: taken before acme moved, and before beta signed up.
    const backup = await directory.all();
    await mover().moveTenant("acme", "west");
    pick = () => "west";
    await signUp(web, "beta");
    await bill(web, "beta", "inv-1");
    // A move left frozen in both databases, which the backup knows nothing of.
    await signUp(web, "gamma");
    await bill(web, "gamma", "inv-1");
    await expect(
      mover(stopAt("point")).moveTenant("gamma", "east")
    ).rejects.toThrow(Stopped);

    await admins.dir.query("DELETE FROM directory.tenants");
    for (const { tenant, database } of backup)
      await directory.restore(tenant, database);
    // The stale answer sends acme to the database it left: refused, not recreated.
    expect(
      (await send(web, "acme", "sendInvoice", "inv-2", { amount: 1 })).status
    ).toBe(404);
    expect(await holds("acme")).toEqual({
      west: { cell: expect.stringMatching(/^we/), frozen: false, events: 2 },
    });

    const { fixed, undecided } = await mover().reconcile();
    expect(fixed).toEqual([
      { tenant: "acme", was: "east", now: "west" },
      { tenant: "beta", was: undefined, now: "west" },
    ]);
    expect(undecided).toEqual([
      { tenant: "gamma", working: [], frozen: ["east", "west"] },
    ]);
    await bill(web, "acme", "inv-2");
    await bill(web, "beta", "inv-2");
    await bill(web, "zeta", "inv-2");
    // Decided by hand: both hold the same events, so keep either. West.
    const kept = await versions(admins.west, WEST, "gamma");
    expect(kept).toHaveLength(2);
    expect(await versions(admins.east, EAST, "gamma")).toEqual(kept);
    await admins.dir.query(
      "INSERT INTO directory.tenants (tenant, database, ready, moving_from, moving_to) VALUES ('gamma', 'west', true, 'west', 'east')"
    );
    await mover().callOff("gamma");
    await bill(web, "gamma", "inv-2");
    expect(await mover().reconcile()).toEqual({ fixed: [], undecided: [] });
  });

  it("serves every tenant from exactly one database, the one the directory names", async () => {
    const { web } = edge();
    let turn = 0;
    pick = (accepting) => accepting[turn++ % accepting.length];
    const tenants = ["t1", "t2", "t3", "t4", "t5", "t6"];
    for (const tenant of tenants) await signUp(web, tenant);
    for (const tenant of tenants) await bill(web, tenant, "inv-1");
    await mover().moveTenant("t1", "west");
    await mover().moveTenant("t2", "east");
    for (const tenant of tenants) {
      const named = (await directory.find(tenant))!.database;
      const held = await holds(tenant);
      expect(Object.keys(held)).toEqual([named]);
      expect(held[named]).toMatchObject({ frozen: false, events: 2 });
    }
  });
});
