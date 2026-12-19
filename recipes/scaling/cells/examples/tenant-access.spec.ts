/** Tenants of live cells, kept apart by Postgres, on the docker one (:5431). */
import { asActor } from "@rotorsoft/act";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openMachine } from "./machine.js";
import { testDatabase } from "./test-database.js";

const suffix = process.env.ACT_TEST_SCHEMA_SUFFIX ?? "local";
const CELL = `tenants${suffix}`;
const OTHER = `tenants2${suffix}`;
const DATABASE = await testDatabase("cell_tenants");
const APP = `cell_app_${suffix}`;
const TENANTS = ["acme", "acmetwo", "zeta"];

const as = (user = "postgres", password = "postgres", max = 3) => ({
  host: "localhost",
  port: 5431,
  database: DATABASE,
  user,
  password,
  max,
  connectionTimeoutMillis: 10_000,
});
const ann = (tenant: string) => ({ id: "u1", name: "Ann", tenant });

describe("tenants of one cell, kept apart by Postgres", () => {
  const admin = new Pool(as()); // a superuser, so it sees every row
  let machine: Awaited<ReturnType<typeof openMachine>>;

  const clean = async () => {
    for (const schema of [CELL, OTHER, "act"])
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    const { rowCount } = await admin.query(
      "SELECT 1 FROM pg_roles WHERE rolname = $1",
      [APP]
    );
    if (rowCount)
      await admin.query(`DROP OWNED BY "${APP}"; DROP ROLE "${APP}"`);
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
  const tenants = async (cell: string, table: string) => {
    const { rows } = await admin.query<{ tenant: string }>(
      `SELECT DISTINCT tenant FROM "${cell}".${table} ORDER BY 1`
    );
    return rows.map((r) => r.tenant);
  };

  beforeAll(async () => {
    await clean();
    await admin.query(`
      CREATE ROLE "${APP}" LOGIN PASSWORD 'test';
      GRANT CREATE ON DATABASE "${DATABASE}" TO "${APP}";`);
    machine = await openMachine({
      cells: [CELL, OTHER],
      connection: as(APP, "test", 10),
      user: (request) => ann(request.headers.get("x-tenant")!),
    });
    for (const tenant of TENANTS) {
      await machine.onboard(tenant, CELL);
      for (const [action, body] of [
        ["sendInvoice", { amount: 10 }],
        ["payInvoice", {}],
      ] as const)
        expect(
          (await call(tenant, `actions/${action}`, "inv-1", body)).status
        ).toBe(200);
    }
  });
  afterAll(async () => {
    await machine.close();
    await clean();
    await admin.end();
  });

  it("runs the app: requests commit, and workers react for every tenant", async () => {
    await vi.waitFor(async () => {
      expect(await tenants(CELL, "receipts")).toEqual(TENANTS);
      for (const tenant of TENANTS)
        expect(await (await call(tenant, "invoices")).json()).toEqual([
          { stream: `${tenant}:inv-1`, amount: "10", paid: true },
        ]);
    });
    const metrics = await (await machine.web.request("/metrics")).text();
    expect(metrics).toContain(`act_streams_blocked{cell="${CELL}"} 0`);
  });

  it("shows and changes only the caller's rows, whatever the code asks for", async () => {
    const { app } = machine.cells.get(CELL)!;
    const actor = ann("acme");
    const found = new Set<string>();
    await asActor(actor, () => app.query({}, (e) => found.add(e.stream)));
    expect([...found]).toEqual(["acme:inv-1"]);
    const other = await app.load("Invoice", { stream: "zeta:inv-1", actor });
    expect(other.state).toEqual({ amount: 0, paid: false });
    for (const stream of ["zeta:inv-1", "zeta:inv-2"])
      await expect(
        app.do("sendInvoice", { stream, actor }, { amount: 1 }),
        stream
      ).rejects.toThrow();
  });

  it("keeps a tenant's settings, and their projection, to that tenant", async () => {
    for (const [tenant, currency] of [
      ["acme", "EUR"],
      ["zeta", "GBP"],
    ] as const)
      expect(
        (
          await call(tenant, "actions/chooseCurrency", "settings", {
            currency,
          })
        ).status
      ).toBe(200);
    await vi.waitFor(async () =>
      expect(await tenants(CELL, "settings")).toEqual(["acme", "zeta"])
    );
    const { app, sql } = machine.cells.get(CELL)!;
    const actor = ann("acme");
    const { rows } = await asActor(actor, () =>
      sql(`SELECT * FROM "${CELL}".settings`)
    );
    expect(rows).toEqual([{ tenant: "acme", currency: "EUR" }]);
    for (const [stream, currency] of [
      ["acme:settings", "EUR"],
      ["zeta:settings", "USD"], // not zeta's choice, only the initial state
    ] as const)
      expect((await app.load("Settings", { stream, actor })).state).toEqual({
        currency,
      });
  });

  it("still moves and erases a tenant", async () => {
    await vi.waitFor(() => machine.move("zeta", OTHER));
    await vi.waitFor(async () =>
      expect(await tenants(OTHER, "invoices")).toEqual(["zeta"])
    );
    await machine.clear("zeta", CELL);
    await vi.waitFor(() => machine.erase("acmetwo"));
    for (const table of ["events", "invoices", "receipts"])
      expect(await tenants(CELL, table), table).toEqual(["acme"]);
  });
});
