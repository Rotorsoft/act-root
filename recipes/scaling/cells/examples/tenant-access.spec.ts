/** Tenants of live cells, kept apart by Postgres, on the docker one (:5431). */
import { asActor } from "@rotorsoft/act";
import { hono } from "@rotorsoft/act-http/hono";
import { BroadcastChannel } from "@rotorsoft/act-http/sse";
import { trpc } from "@rotorsoft/act-http/trpc";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { database } from "../../../../libs/act-pg/test/database.js";
import { openMachine } from "./machine.js";
import { migrate } from "./migrate.js";

const suffix = process.env.ACT_TEST_SCHEMA_SUFFIX ?? "local";
const CELL = `tenants${suffix}`;
const OTHER = `tenants2${suffix}`;
const DATABASE = await database("cell_tenants");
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
    const cells = [CELL, OTHER];
    const connection = as(APP, "test", 10);
    await migrate({ cells, connection });
    machine = await openMachine({
      cells,
      connection,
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

  it("sends live updates only to the tenant they belong to", async () => {
    const { app } = machine.cells.get(CELL)!;
    const serve = (channel: BroadcastChannel<any>) =>
      hono(app, {
        actor: (c) => ({
          id: "u1",
          name: "Ann",
          tenant: c.req.header("x-tenant"),
        }),
        stream: () => "unused",
        sse: { channel, publish: true, live: true },
      });
    const channel = new BroadcastChannel<any>();
    const api = serve(channel);
    const follow = async (stream: string, tenant?: string, from = api) => {
      const response = await from.request(`/api/sse/Invoice?stream=${stream}`, {
        headers: tenant ? { "x-tenant": tenant } : {},
      });
      let seen = "";
      const reader = response
        .body!.pipeThrough(new TextDecoderStream())
        .getReader();
      const done = (async () => {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) return;
          seen += value;
        }
      })();
      return {
        status: response.status,
        seen: () => seen,
        done,
        stop: () => reader.cancel(),
      };
    };
    const bill = (amount: number) =>
      app.do(
        "sendInvoice",
        { stream: "zeta:live", actor: ann("zeta") },
        { amount }
      );
    await bill(41); // now the channel holds zeta's state
    expect(channel.state("zeta:live")).toBeDefined();

    const own = await follow("zeta:live", "zeta");
    const other = await follow("zeta:live", "acme");
    const nobody = await follow("zeta:live");
    await vi.waitFor(() => expect(own.seen()).toContain("41"));
    await bill(42);
    await vi.waitFor(() => expect(own.seen()).toContain("42"));
    expect(other.status).toBe(422);
    await Promise.all([other.done, nobody.done]); // both were closed
    for (const { seen } of [other, nobody]) expect(seen()).not.toMatch(/4[12]/);

    // After a restart the channel is empty, so the state comes from Postgres.
    const restarted = serve(new BroadcastChannel<any>());
    const again = await follow("zeta:live", "zeta", restarted);
    await vi.waitFor(() => expect(again.seen()).toContain("42"));
    for (const { stop } of [own, again]) await stop();
  });

  it("keeps tenants apart over tRPC too", async () => {
    const { app } = machine.cells.get(CELL)!;
    const router = trpc(app, {
      actor: ({ tenant }: { tenant?: string; stream?: string }) => ({
        id: "u1",
        name: "Ann",
        tenant,
      }),
      stream: (_action, _input, { stream }) => stream!,
      sse: { channel: new BroadcastChannel<any>(), publish: true },
    });
    const send = (stream: string, amount: number, tenant?: string) =>
      router.createCaller({ tenant, stream }).sendInvoice({ amount });
    const first = async (stream: string, tenant?: string) => {
      const stop = new AbortController();
      const caller = router.createCaller({ tenant }, { signal: stop.signal });
      for await (const frame of await caller.subscribe.Invoice({ stream })) {
        stop.abort();
        return JSON.stringify(frame);
      }
    };
    await send("zeta:rpc", 51, "zeta");
    expect(await first("zeta:rpc", "zeta")).toContain("51");
    await expect(first("zeta:rpc", "acme")).rejects.toThrow("not a stream of");
    await expect(first("zeta:rpc")).rejects.toThrow("no tenant named");
    for (const tenant of ["acme", undefined])
      await expect(send("zeta:rpc", 52, tenant)).rejects.toThrow();
    const { rows } = await admin.query(
      `SELECT data FROM "${CELL}".events WHERE stream = 'zeta:rpc'`
    );
    expect(rows).toEqual([{ data: { amount: 51 } }]);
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
