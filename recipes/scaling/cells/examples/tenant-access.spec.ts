/** Applies sql/web-access.sql to live cells, on the docker Postgres (:5431). */
import { readFileSync } from "node:fs";
import { InMemoryCache } from "@rotorsoft/act";
import { PostgresStore } from "@rotorsoft/act-pg";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { billing } from "./billing.js";
import { openMachine } from "./machine.js";
import { asTenant, TenantPool } from "./tenant-pool.js";

const suffix = process.env.ACT_TEST_SCHEMA_SUFFIX ?? "local";
const CELL = `tenants${suffix}`;
const BARE = `bare${suffix}`;
const DIRECTORY = `tenants_dir_${suffix}`;
const OWNER = `cell_owner_${suffix}`;
const WEB = `cell_web_${suffix}`;
const READERS = `cell_readers_${suffix}`;
const ANN = `cell_ann_${suffix}`;

const as = (user = "postgres", password = "postgres", max = 3) => ({
  host: "localhost",
  port: 5431,
  database: "postgres",
  user,
  password,
  max,
  connectionTimeoutMillis: 10_000,
});
const script = (file: string) =>
  readFileSync(new URL(`../sql/${file}.sql`, import.meta.url), "utf8")
    .replaceAll("{{schema}}", CELL)
    .replaceAll("{{table}}", "events")
    .replaceAll("{{web}}", WEB)
    .replaceAll("{{readers}}", READERS);

describe("tenants of one cell, kept apart by Postgres", () => {
  const admin = new Pool(as());
  const owner = new Pool(as(OWNER, "test"));
  const web = new TenantPool(as(WEB, "test"));
  const actor = { id: "a", name: "a" };
  let machine: Awaited<ReturnType<typeof openMachine>>;
  // What a request does inside the machine, without the checks around it.
  const front = billing(web).build({
    scoped: {
      store: new PostgresStore({ pool: web, cell: CELL, notify: true }),
      cache: new InMemoryCache(),
    },
    drain: false,
    listen: false,
  });

  const clean = async () => {
    for (const schema of [CELL, BARE, DIRECTORY])
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    for (const role of [ANN, READERS, WEB, OWNER]) {
      const { rowCount } = await admin.query(
        "SELECT 1 FROM pg_roles WHERE rolname = $1",
        [role]
      );
      if (rowCount)
        await admin.query(`DROP OWNED BY "${role}"; DROP ROLE "${role}"`);
    }
  };
  const call = (tenant: string, path: string, stream?: string, body = {}) =>
    machine.web.request(`/api/${tenant}/${path}`, {
      method: stream ? "POST" : "GET",
      headers: {
        "content-type": "application/json",
        "x-tenant": tenant,
        "x-stream": stream ?? "",
      },
      ...(stream && { body: JSON.stringify(body) }),
    });
  const bill = async (tenant: string, stream: string) => {
    for (const [action, body] of [
      ["sendInvoice", { amount: 10 }],
      ["payInvoice", {}],
    ] as const)
      expect(
        (await call(tenant, `actions/${action}`, stream, body)).status
      ).toBe(200);
  };
  const distinct = async (pool: Pool, table: string, column = "stream") => {
    const { rows } = await pool.query<{ found: string }>(
      `SELECT DISTINCT ${column} AS found FROM "${CELL}".${table} ORDER BY 1`
    );
    return rows.map((r) => r.found);
  };

  beforeAll(async () => {
    await clean();
    // Neither is a superuser: one skips the policies and would prove nothing.
    await admin.query(`
      CREATE ROLE "${OWNER}" LOGIN PASSWORD 'test';
      GRANT CREATE ON DATABASE postgres TO "${OWNER}";
      CREATE ROLE "${WEB}" LOGIN PASSWORD 'test';
      CREATE ROLE "${READERS}" NOLOGIN;
      CREATE ROLE "${ANN}" LOGIN PASSWORD 'test' IN ROLE "${READERS}";`);
    machine = await openMachine({
      cells: [CELL, BARE],
      connection: as(OWNER, "test", 10),
      webConnection: as(WEB, "test"),
      directorySchema: DIRECTORY,
      user: (request) => ({
        id: "u1",
        name: "Ann",
        tenant: request.headers.get("x-tenant")!,
      }),
    });
    await owner.query(script("web-access"));
    await owner.query(script("web-access")); // a second run changes nothing
    for (const tenant of ["acme", "acmetwo", "zeta"]) {
      await machine.onboard(tenant, CELL);
      await bill(tenant, "inv-1");
    }
  });
  afterAll(async () => {
    await front.shutdown();
    await machine.close();
    for (const pool of [web, owner]) await pool.end();
    await clean();
    await admin.end();
  });

  it("runs the app: requests commit, and workers react for every tenant", async () => {
    await vi.waitFor(async () => {
      expect(await distinct(owner, "receipts", "tenant")).toEqual([
        "acme",
        "acmetwo",
        "zeta",
      ]);
      for (const tenant of ["acme", "acmetwo", "zeta"])
        expect(await (await call(tenant, "invoices")).json()).toEqual([
          { stream: `${tenant}:inv-1`, amount: "10", paid: true },
        ]);
    });
    const metrics = await (await machine.web.request("/metrics")).text();
    expect(metrics).toContain(
      `act_events_committed_total{cell="${CELL}",name="InvoicePaid"} 3`
    );
    expect(metrics).toContain(`act_streams_blocked{cell="${CELL}"} 0`);
  });

  it("shows a query that forgot its tenant only the caller's rows", async () => {
    await vi.waitFor(async () =>
      expect(await distinct(owner, "invoices")).toHaveLength(3)
    );
    await asTenant("acme", async () => {
      expect(await distinct(web, "events")).toEqual(["acme:inv-1"]);
      expect(await distinct(web, "invoices")).toEqual(["acme:inv-1"]);
      expect(await distinct(web, "events_streams")).toEqual(["acme:receipts"]);
      expect(await distinct(web, "events_tenants", "tenant")).toEqual(["acme"]);
      const found = new Set<string>();
      await front.query({}, (event) => found.add(event.stream));
      expect([...found]).toEqual(["acme:inv-1"]);
    });
  });

  it("finds nothing in another tenant's stream, and can't write to it", async () => {
    await asTenant("acme", async () => {
      const other = await front.load("Invoice", "zeta:inv-1");
      expect(other.event).toBeUndefined();
      expect(other.state).toEqual({ amount: 0, paid: false });
      for (const stream of ["zeta:inv-1", "zeta:inv-2", "shared"])
        await expect(
          front.do("sendInvoice", { stream, actor }, { amount: 1 }),
          stream
        ).rejects.toThrow();
      await front.forget("zeta:inv-1");
    });
    expect(await distinct(owner, "events")).toEqual([
      "acme:inv-1",
      "acmetwo:inv-1",
      "zeta:inv-1",
    ]);
  });

  it("shows nothing to a request without a tenant", async () => {
    for (const table of ["events", "invoices", "events_streams"])
      expect(await distinct(web, table)).toEqual([]);
    // Right after another tenant's, on the only connection.
    const single = new TenantPool(as(WEB, "test", 1));
    await asTenant("acme", async () =>
      expect(await distinct(single, "events")).toHaveLength(1)
    );
    expect(await distinct(single, "events")).toEqual([]);
    await single.end();
    await expect(
      front.do("sendInvoice", { stream: "acme:x", actor }, { amount: 1 })
    ).rejects.toThrow();
  });

  it("never mixes tenants that share a few connections, also after errors", async () => {
    const tenants = ["acme", "acmetwo", "zeta"];
    const wrong: unknown[] = [];
    let answered = 0;
    await Promise.all(
      Array.from({ length: 600 }, (_, i) => {
        const tenant = tenants[i % 3];
        return asTenant(tenant, async () => {
          if (i % 5 === 0) await web.query("SELECT 1 / 0").catch(() => {});
          if (i % 7 === 0) {
            // Given back in the middle of a failed transaction. Whoever gets
            // it next is refused, and the pool opens another.
            const client = await web.connect().catch(() => undefined);
            await client?.query("BEGIN");
            await client?.query("SELECT 1 / 0").catch(() => {});
            client?.release();
          }
          const seen = await distinct(web, "events").catch(() => "refused");
          if (seen === "refused") return;
          answered++;
          if (String(seen) !== `${tenant}:inv-1`) wrong.push([tenant, seen]);
        });
      })
    );
    expect(wrong).toEqual([]);
    expect(answered).toBeGreaterThan(400);
    await asTenant("zeta", async () =>
      expect(await distinct(web, "events")).toEqual(["zeta:inv-1"])
    );
  });

  it("gives the web user nothing else", async () => {
    await asTenant("acme", async () => {
      for (const sql of [
        `DELETE FROM "${CELL}".events`,
        `UPDATE "${CELL}".events SET data = '{}'`,
        `UPDATE "${CELL}".events_streams SET at = -1`,
        `INSERT INTO "${CELL}".events_tenants VALUES ('acme2')`,
        `DELETE FROM "${CELL}".invoices`,
        `SELECT * FROM "${CELL}".receipts`,
        `ALTER TABLE "${CELL}".events DISABLE ROW LEVEL SECURITY`,
        `SET ROLE "${OWNER}"`,
      ])
        await expect(web.query(sql), sql).rejects.toThrow(
          /permission denied|must be owner/
        );
    });
    // A cell where the script hasn't run refuses requests.
    await machine.onboard("early", BARE);
    expect((await call("early", "invoices")).status).toBe(500);
  });

  it("works beside the read-only logins", async () => {
    await owner.query(script("read-access"));
    await owner.query(
      `INSERT INTO "${CELL}".reader_grants VALUES ($1, 'zeta')`,
      [ANN]
    );
    await asTenant("acme", async () => {
      for (const table of ["events", "invoices"])
        expect(await distinct(web, table)).toEqual(["acme:inv-1"]);
      await expect(distinct(web, "reader_grants", "tenant")).rejects.toThrow(
        "permission denied"
      );
    });
    const ann = new Pool(as(ANN, "test"));
    // The setting is for the web user, so it gives a reader nothing.
    await ann.query("SELECT set_config('app.tenant', 'acme', false)");
    expect(await distinct(ann, "events")).toEqual(["zeta:inv-1"]);
    await ann.end();
  });
});
