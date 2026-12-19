/**
 * A cell keeps its tenants apart by itself: `seed` turns row-level security on
 * for the events and the read models, and every connection names the tenant of
 * the running actor.
 *
 * Connects as an ordinary user, since Postgres skips the policies for a
 * superuser. Requires Postgres on :5431, as every other act-pg spec.
 */
import {
  act,
  asActor,
  InMemoryCache,
  log,
  state,
  ZodEmpty,
} from "@rotorsoft/act";
import { Pool, type PoolClient } from "pg";
import { z } from "zod";
import { PostgresStore } from "../src/index.js";
import { database } from "./database.js";
import { schema } from "./schema.js";

const CELL = schema("iso").replaceAll("_", "").slice(0, 16);
const USER = `${CELL}_app`;
const DATABASE = await database("isolation");
const server = { host: "localhost", port: 5431, database: DATABASE };
const TENANTS = ["acme", "acmetwo", "zeta"];
const as = (tenant: string) => ({ id: "u", name: "u", tenant });
const system = { id: "system", name: "system" };
const is_acme = ({ stream }: { stream: string }) => stream === "acme:1";

const Invoice = state({ Invoice: z.object({ amount: z.number() }) })
  .init(() => ({ amount: 0 }))
  .emits({ Sent: z.object({ amount: z.number() }), Noted: ZodEmpty })
  .patch({ Sent: ({ data }) => data, Noted: () => ({}) })
  .on({ send: z.object({ amount: z.number() }) })
  .emit((a) => ["Sent", a])
  .on({ note: ZodEmpty })
  .emit(() => ["Noted", {}])
  .build();

describe("the tenants of a cell, kept apart by default", () => {
  const admin = new Pool({
    ...server,
    user: "postgres",
    password: "postgres",
    max: 2,
  });
  let pool: Pool;
  let store: PostgresStore;
  let app: ReturnType<typeof open>;

  const open = () =>
    act()
      .withState(Invoice)
      .on("Sent")
      .do(async function list(event) {
        const [tenant] = event.stream.split(":");
        await pool.query(
          `INSERT INTO ${CELL}.invoices VALUES ($1, $2, $3)
           ON CONFLICT (stream) DO UPDATE SET amount = $3`,
          [event.stream, tenant, event.data.amount]
        );
      })
      .to("invoices")
      .build({
        scoped: { store, cache: new InMemoryCache() },
        settleDebounceMs: 0,
      });

  const clean = async () => {
    await admin.query(`DROP SCHEMA IF EXISTS ${CELL}, act CASCADE`);
    const { rowCount } = await admin.query(
      "SELECT 1 FROM pg_roles WHERE rolname = $1",
      [USER]
    );
    if (rowCount) await admin.query(`DROP OWNED BY ${USER}; DROP ROLE ${USER}`);
  };
  const connect = (max = 5) =>
    new Pool({ ...server, user: USER, password: "x", max });
  const streams = async (table: string, from = pool) =>
    (
      await from.query<{ stream: string }>(
        `SELECT DISTINCT stream FROM ${CELL}.${table} ORDER BY 1`
      )
    ).rows.map((row) => row.stream);

  beforeAll(async () => {
    await clean();
    await admin.query(`
      CREATE ROLE ${USER} LOGIN PASSWORD 'x';
      GRANT CREATE ON DATABASE "${DATABASE}" TO ${USER};
      CREATE SCHEMA ${CELL} AUTHORIZATION ${USER};
      SET ROLE ${USER};
      CREATE TABLE ${CELL}.invoices (
        stream text PRIMARY KEY, tenant text NOT NULL, amount int NOT NULL);
      CREATE TABLE ${CELL}.settings (name text PRIMARY KEY);
      RESET ROLE;`);
    pool = connect();
    store = new PostgresStore({ pool, cell: CELL });
    await store.seed();
    for (const tenant of TENANTS) await store.admit(tenant);
    app = open();
    for (const tenant of TENANTS)
      await app.do(
        "send",
        { stream: `${tenant}:1`, actor: as(tenant) },
        { amount: 1 }
      );
  });

  afterAll(async () => {
    await app.shutdown();
    await store.dispose();
    await pool.end();
    await clean();
    await admin.end();
  });

  it("lets background work serve everyone, whoever's request started it", async () => {
    await vi.waitFor(async () =>
      expect(await asActor(as("zeta"), () => streams("invoices"))).toEqual([
        "zeta:1",
      ])
    );
    // Found and delivered inside acme's request, for all three.
    await asActor(as("acme"), async () => {
      for (const tenant of TENANTS)
        await asActor(as(tenant), () =>
          app.do(
            "send",
            { stream: `${tenant}:1`, actor: system },
            { amount: 2 }
          )
        );
      await app.correlate({ limit: 100 });
      await app.drain();
    });
    for (const tenant of TENANTS)
      await vi.waitFor(async () => {
        const { rows } = await asActor(as(tenant), () =>
          pool.query(`SELECT stream, amount FROM ${CELL}.invoices`)
        );
        expect(rows).toEqual([{ stream: `${tenant}:1`, amount: 2 }]);
      });
  });

  it("shows a query that forgot its filter only the actor's rows", async () => {
    await asActor(as("acme"), async () => {
      expect(await streams("events")).toEqual(["acme:1"]);
      expect(await streams("invoices")).toEqual(["acme:1"]);
      const found = new Set<string>();
      await app.query({}, (event) => found.add(event.stream));
      expect([...found]).toEqual(["acme:1"]);
    });
  });

  it("finds nothing in another tenant's stream, cached or not, and can't write to it", async () => {
    const cached = await app.load("Invoice", {
      stream: "zeta:1",
      actor: as("zeta"),
    });
    expect(cached.state.amount).toBe(2);
    const seen = await app.load("Invoice", {
      stream: "zeta:1",
      actor: as("acme"),
    });
    expect(seen.state.amount).toBe(0);
    for (const stream of ["zeta:1", "zeta:2"]) {
      const error: any = await app
        .do("send", { stream, actor: as("acme") }, { amount: 9 })
        .catch((e) => e);
      expect(String(error.cause), stream).toContain("row-level security");
    }
    await asActor(as("acme"), () =>
      expect(
        pool.query(`INSERT INTO ${CELL}.invoices VALUES ('zeta:9', 'zeta', 9)`)
      ).rejects.toThrow("row-level security")
    );
    // Its owner still sees it, also after acme's look.
    const own = await app.load("Invoice", {
      stream: "zeta:1",
      actor: as("zeta"),
    });
    expect(own.state.amount).toBe(2);
  });

  it("changes and deletes nothing of another tenant, whatever the query says", async () => {
    const all = async () => [
      (await admin.query(`SELECT * FROM ${CELL}.invoices ORDER BY 1`)).rows,
      (await admin.query(`SELECT * FROM ${CELL}.events ORDER BY id`)).rows,
    ];
    const before = await all();
    await asActor(as("acme"), async () => {
      const touched = async (sql: string) => (await pool.query(sql)).rowCount;
      for (const table of ["invoices", "events"]) {
        const target = `${CELL}.${table}`;
        // Without a filter, only its own row.
        expect(await touched(`UPDATE ${target} SET stream = stream`)).toBe(
          table === "invoices" ? 1 : before[1].filter(is_acme).length
        );
        expect(
          await touched(`DELETE FROM ${target} WHERE stream ~ '^zeta'`)
        ).toBe(0);
        expect(
          await touched(
            `UPDATE ${target} SET stream = 'x' WHERE stream ~ '^zeta'`
          )
        ).toBe(0);
      }
      // Nor can it give a row away, or take one over.
      for (const sql of [
        `UPDATE ${CELL}.invoices SET tenant = 'zeta'`,
        `UPDATE ${CELL}.events SET stream = 'zeta:8' WHERE stream = 'acme:1'`,
        `INSERT INTO ${CELL}.invoices VALUES ('zeta:1', 'acme', 9)
         ON CONFLICT (stream) DO UPDATE SET amount = 9`,
        `INSERT INTO ${CELL}.events (name, data, stream, version, meta)
         VALUES ('Sent', '{"amount":9}', 'zeta:9', 0, '{}')`,
      ])
        await expect(pool.query(sql), sql).rejects.toThrow(
          "row-level security"
        );
    });
    expect(await all()).toEqual(before);
  });

  it("shares the streams of the cell itself", async () => {
    await app.do("note", { stream: "shared", actor: as("acme") }, {});
    expect(await asActor(as("zeta"), () => streams("events"))).toEqual([
      "shared",
      "zeta:1",
    ]);
  });

  it("refuses a query that names no tenant, instead of returning nothing", async () => {
    const said = `no tenant named for cell "${CELL}"`;
    for (const sql of [
      `SELECT * FROM ${CELL}.invoices`,
      `DELETE FROM ${CELL}.invoices`,
      `SELECT * FROM ${CELL}.events`,
    ])
      await expect(pool.query(sql), sql).rejects.toThrow(said);
    await expect(asActor(system, () => streams("invoices"))).rejects.toThrow(
      said
    );
    // So does the app, with an actor or without one, also for a superuser.
    const superuser = new PostgresStore({ ...server, cell: CELL });
    const local = act()
      .withState(Invoice)
      .build({ scoped: { store: superuser, cache: new InMemoryCache() } });
    for (const [name, work] of Object.entries({
      do: () =>
        app.do("send", { stream: "acme:1", actor: system }, { amount: 3 }),
      load: () => app.load("Invoice", { stream: "acme:1", actor: system }),
      "load by name": () => app.load("Invoice", "acme:1"),
      query: () => app.query({}),
      query_array: () => app.query_array({ stream: "acme:1" }),
      superuser: () => local.load("Invoice", "acme:1"),
    }))
      await expect(work(), name).rejects.toThrow(said);
    await local.shutdown();
    await superuser.dispose();
    // An operator reads every tenant through the store.
    const all = new Set<string>();
    await store.query((event) => void all.add(event.stream));
    expect(all).toContain("acme:1");
    expect(all).toContain("zeta:1");
    // A client that isn't this pool, such as an older machine.
    const other = connect(1);
    await expect(streams("events", other)).rejects.toThrow(said);
    await other.end();
    // A table that belongs to no tenant is none of its business.
    expect((await pool.query(`SELECT * FROM ${CELL}.settings`)).rows).toEqual(
      []
    );
  });

  it("refuses an actor whose tenant can't be one", async () => {
    for (const tenant of [":", "", "acme:1"])
      await expect(
        asActor(as(tenant), () => streams("events")),
        tenant
      ).rejects.toThrow();
  });

  it("never mixes tenants that share two connections, also after errors", async () => {
    const few = connect(2);
    const sharing = new PostgresStore({ pool: few, cell: CELL });
    const wrong: unknown[] = [];
    let answered = 0;
    await Promise.all(
      Array.from({ length: 300 }, (_, i) => {
        const tenant = TENANTS[i % 3];
        return asActor(as(tenant), async () => {
          if (i % 5 === 0) await few.query("SELECT 1 / 0").catch(() => {});
          if (i % 7 === 0) {
            // Given back in a failed transaction: refused to the next one.
            const client = await few.connect().catch(() => undefined);
            await client?.query("BEGIN");
            await client?.query("SELECT 1 / 0").catch(() => {});
            client?.release();
          }
          const seen = await streams("invoices", few).catch(() => undefined);
          if (!seen) return;
          answered++;
          if (String(seen) !== `${tenant}:1`) wrong.push([tenant, seen]);
        });
      })
    );
    expect(wrong).toEqual([]);
    expect(answered).toBeGreaterThan(200);
    await sharing.dispose();
    await few.end();
  });

  it("works for a client taken with a callback, and says when there is none", async () => {
    await asActor(as("acme"), async () => {
      const [client, done] = await new Promise<[PoolClient, () => void]>(
        (resolve, reject) =>
          pool.connect((error, c, release) =>
            c ? resolve([c, release]) : reject(error)
          )
      );
      const { rows } = await client.query(`SELECT * FROM ${CELL}.invoices`);
      done();
      expect(rows).toHaveLength(1);
    });
    const closed = connect(1);
    const unused = new PostgresStore({ pool: closed, cell: CELL });
    await closed.end();
    await expect(closed.query("SELECT 1")).rejects.toThrow("after calling end");
    const error = await new Promise((resolve) =>
      closed.connect((failed, _, release) => {
        release();
        resolve(failed);
      })
    );
    expect(String(error)).toContain("after calling end");
    await unused.dispose();
  });

  it("still seeks one tenant's events through the index", async () => {
    // Postgres tests the policy first, and lets only safe conditions, such as
    // equality on a column, choose an index before that.
    const one = connect(1);
    await one.query("SET enable_seqscan = off");
    for (const named of [":", "acme"]) {
      await one.query(`SET act.tenant = '${named}'`);
      const { rows } = await one.query<{ "QUERY PLAN": string }>(
        `EXPLAIN SELECT * FROM ${CELL}.events
         WHERE id > 0 AND stream ~ '^acme:' AND tenant = 'acme' ORDER BY id`
      );
      expect(rows.map((row) => row["QUERY PLAN"]).join("\n")).toContain(
        "Index Cond: ((tenant = 'acme'::text) AND (id > 0))"
      );
    }
    await one.end();
  });

  it("covers a read model added later, at the next boot", async () => {
    await pool.query(
      `CREATE TABLE ${CELL}.late (stream text, tenant text NOT NULL)`
    );
    await asActor(as("zeta"), () =>
      pool.query(`INSERT INTO ${CELL}.late VALUES ('zeta:1', 'zeta')`)
    );
    expect(await asActor(as("acme"), () => streams("late"))).toHaveLength(1);
    await store.seed();
    expect(await asActor(as("acme"), () => streams("late"))).toEqual([]);
    expect(await asActor(as("zeta"), () => streams("late"))).toHaveLength(1);
  });

  it("warns when the user skips the policies", async () => {
    const warn = vi.spyOn(log(), "warn").mockImplementation(() => {});
    await store.seed();
    expect(warn).not.toHaveBeenCalled();
    const superuser = new PostgresStore({ ...server, cell: CELL });
    await superuser.seed();
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(`"postgres", a superuser`)
    );
    await superuser.dispose();
    warn.mockRestore();
  });
});
