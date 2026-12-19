/** Two cells on the docker Postgres (:5431), served by machines that come and go. */
import { InMemoryStore, type StoreNotification } from "@rotorsoft/act";
import { relocate } from "@rotorsoft/act-pg";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { exportTenant, type MachineOptions, openMachine } from "./machine.js";

const suffix = process.env.ACT_TEST_SCHEMA_SUFFIX ?? "local";
const US1 = `us1${suffix}`;
const US2 = `us2${suffix}`;
const DIRECTORY = `cells_dir_${suffix}`;
const connection = {
  host: "localhost",
  port: 5431,
  database: "postgres",
  user: "postgres",
  password: "postgres",
  max: 5,
  connectionTimeoutMillis: 10_000,
};

describe("cells", () => {
  const admin = new Pool(connection);
  const drop = () =>
    admin.query(
      [US1, US2, DIRECTORY]
        .map((s) => `DROP SCHEMA IF EXISTS "${s}" CASCADE;`)
        .join("")
    );
  const machines: Awaited<ReturnType<typeof openMachine>>[] = [];
  const start = async (options: Partial<MachineOptions> = {}) => {
    const machine = await openMachine({
      cells: [US1, US2],
      connection,
      directorySchema: DIRECTORY,
      user: (request) => {
        const tenant = request.headers.get("x-tenant");
        if (!tenant) throw new Error("no user");
        return { id: "u1", name: "Ann", tenant };
      },
      ...options,
    });
    machines.push(machine);
    return machine;
  };
  type Machine = Awaited<ReturnType<typeof start>>;

  const send = (
    { web }: Machine,
    tenant: string,
    action: string,
    stream: string,
    body = {},
    caller = tenant
  ) =>
    web.request(`/api/${tenant}/actions/${action}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-tenant": caller,
        "x-stream": stream,
      },
      body: JSON.stringify(body),
    });
  const bill = async (machine: Machine, tenant: string, stream: string) => {
    const sent = await send(machine, tenant, "sendInvoice", stream, {
      amount: 10,
    });
    expect(sent.status).toBe(200);
    expect((await send(machine, tenant, "payInvoice", stream)).status).toBe(
      200
    );
  };
  const streams = async (cell: string) => {
    const { rows } = await admin.query<{ stream: string }>(
      `SELECT DISTINCT stream FROM "${cell}".events ORDER BY stream`
    );
    return rows.map((r) => r.stream);
  };
  const receipts = async (cell: string) => {
    const { rows } = await admin.query<{ stream: string; sent: number }>(
      `SELECT stream, sent FROM "${cell}".receipts ORDER BY stream`
    );
    return rows;
  };

  beforeAll(drop);
  afterEach(async () => {
    for (const machine of machines.splice(0)) await machine.close();
    await drop();
  });
  afterAll(() => admin.end());

  it("keeps each tenant in its own cell, events and read models", async () => {
    const machine = await start();
    await machine.onboard("acme", US1);
    await machine.onboard("zeta", US2);
    await bill(machine, "acme", "inv-1");
    await bill(machine, "zeta", "inv-1");

    expect(await streams(US1)).toEqual(["acme:inv-1"]);
    expect(await streams(US2)).toEqual(["zeta:inv-1"]);
    await vi.waitFor(async () => {
      for (const [cell, tenant] of [
        [US1, "acme"],
        [US2, "zeta"],
      ]) {
        const { rows } = await admin.query(
          `SELECT tenant, paid FROM "${cell}".invoices`
        );
        expect(rows).toEqual([{ tenant, paid: true }]);
      }
    });
  });

  it("refuses what it can't route", async () => {
    const machine = await start({ cells: [US1] });
    await machine.onboard("acme", US1);
    await machine.directory.place("zeta", US2);
    const status = async (tenant: string, caller = tenant) =>
      (await send(machine, tenant, "payInvoice", "inv-1", {}, caller)).status;

    expect(await status("acme", "")).toBe(401);
    expect(await status("acme", "zeta")).toBe(403);
    expect(await status("nobody")).toBe(404);
    expect(await status("zeta")).toBe(421); // lives in a cell not served here
    // The directory is wrong: the cell never admitted this tenant.
    await machine.directory.place("stray", US1);
    expect(await status("stray")).toBe(400);
    await machine.directory.setMoving("acme", true);
    expect(await status("acme")).toBe(503);
    await machine.directory.setMoving("acme", false);
    expect(await status("acme")).toBe(200);
    await expect(start({ cells: ["us-1"] })).rejects.toThrow("cell must be");
    await expect(machine.directory.place("a.*", US1)).rejects.toThrow(
      "Bad tenant id"
    );
  });

  it("wakes only the cell that was written to", async () => {
    const web = await start({ worker: false });
    const worker = await start();
    await web.onboard("acme", US1);
    await web.onboard("zeta", US2);
    const heard = { [US1]: [] as string[], [US2]: [] as string[] };
    for (const [cell, { app }] of worker.cells)
      app.on("notified", ({ stream }: StoreNotification) =>
        heard[cell].push(stream)
      );

    await bill(web, "acme", "inv-1");
    await bill(web, "zeta", "inv-2");
    await vi.waitFor(() => {
      expect(heard[US1]).toEqual(["acme:inv-1", "acme:inv-1"]);
      expect(heard[US2]).toEqual(["zeta:inv-2", "zeta:inv-2"]);
    });
    // The worker did the web machine's reactions.
    await vi.waitFor(async () =>
      expect(await receipts(US1)).toEqual([{ stream: "acme:inv-1", sent: 1 }])
    );
  });

  it("sends every receipt once while machines join, split and leave", async () => {
    const web = await start({ worker: false });
    const first = await start();
    await web.onboard("acme", US1);
    await web.onboard("zeta", US2);
    const round = async (n: number) => {
      for (let i = 0; i < 4; i++)
        for (const tenant of ["acme", "zeta"])
          await bill(web, tenant, `inv-${n}${i}`);
    };
    await round(1);
    // Two groups take over, one cell each, while work goes on.
    const during = round(2);
    await start({ cells: [US1] });
    await start({ cells: [US2] });
    await during;
    await first.close();
    machines.splice(machines.indexOf(first), 1);
    await round(3);

    const expected = (tenant: string) =>
      [1, 2, 3].flatMap((n) =>
        [0, 1, 2, 3].map((i) => ({ stream: `${tenant}:inv-${n}${i}`, sent: 1 }))
      );
    await vi.waitFor(
      async () => {
        expect(await receipts(US1)).toEqual(expected("acme"));
        expect(await receipts(US2)).toEqual(expected("zeta"));
      },
      { timeout: 10_000, interval: 100 }
    );
  }, 20_000);

  it("reports each cell's metrics under its own name", async () => {
    const machine = await start();
    await machine.onboard("acme", US1);
    await bill(machine, "acme", "inv-1");
    const text = await (await machine.web.request("/metrics")).text();
    expect(text).toContain(
      `act_events_committed_total{cell="${US1}",name="InvoicePaid"} 1`
    );
    expect(text).not.toContain(`act_events_committed_total{cell="${US2}"`);
    expect(text).toContain(`act_streams_blocked{cell="${US2}"} 0`);
  });

  it("moves a tenant while both cells work, and every receipt is sent once", async () => {
    const machine = await start();
    for (const [tenant, cell] of [
      ["acme", US1],
      ["beta", US1],
      ["zeta", US2],
    ])
      await machine.onboard(tenant, cell);
    for (const i of [1, 2, 3]) await bill(machine, "acme", `inv-${i}`);
    let busy = true;
    const others = (async () => {
      for (let i = 0; busy; i++)
        for (const tenant of ["beta", "zeta"])
          await bill(machine, tenant, `inv-${i}`);
    })();

    await vi.waitFor(() => machine.move("acme", US2));
    expect((await send(machine, "acme", "payInvoice", "inv-1")).status).toBe(
      200
    );
    await bill(machine, "acme", "inv-4");
    busy = false;
    await others;

    await vi.waitFor(async () => {
      const sent = [...(await receipts(US1)), ...(await receipts(US2))]
        .filter((r) => r.stream.startsWith("acme:"))
        .map((r) => r.stream);
      expect(sent.sort()).toEqual([
        "acme:inv-1",
        "acme:inv-1", // paid again after the move
        "acme:inv-2",
        "acme:inv-3",
        "acme:inv-4",
      ]);
      const { rows } = await admin.query(
        `SELECT stream FROM "${US2}".invoices WHERE tenant = 'acme'`
      );
      expect(rows).toHaveLength(4); // the projection filled itself
    });
    await expect(machine.clear("acme", US2)).rejects.toThrow("may still need");
    await machine.clear("acme", US1);
    expect((await streams(US1)).filter((s) => s.startsWith("acme:"))).toEqual(
      []
    );

    // A crash after `admit`, before the directory was told.
    await machine.directory.setMoving("acme", true);
    const [us1, us2] = [US1, US2].map((c) => machine.cells.get(c)!.store);
    await relocate("acme", us2, us1);
    await us1.admit("acme");
    await machine.move("acme", US1);
    expect(await machine.directory.find("acme")).toEqual({
      cell: US1,
      moving: false,
    });
    await bill(machine, "acme", "inv-5");
    await expect(machine.move("acme", US1)).rejects.toThrow("Can't move");
  }, 20_000);

  it("erases one tenant everywhere, also after a crash halfway", async () => {
    const machine = await start();
    for (const tenant of ["acme", "acmetwo", "gone"]) {
      await machine.onboard(tenant, US1);
      await bill(machine, tenant, "inv-1");
    }
    await vi.waitFor(async () => expect(await receipts(US1)).toHaveLength(3));
    // Every table of the cell that says anything about this tenant.
    const mentions = async (tenant: string) => {
      const { rows: tables } = await admin.query<{ name: string }>(
        "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = $1 ORDER BY 1",
        [US1]
      );
      const found: string[] = [];
      for (const { name } of tables) {
        const { rowCount } = await admin.query(
          `SELECT 1 FROM "${US1}"."${name}" t WHERE t::text ~ $1`,
          [`\\m${tenant}\\M`]
        );
        if (rowCount) found.push(name);
      }
      return found;
    };
    const everywhere = [
      "events",
      "events_streams",
      "events_tenants",
      "invoices",
      "receipts",
    ];
    for (const tenant of ["acme", "acmetwo", "gone"])
      expect(await mentions(tenant)).toEqual(everywhere);

    // A reaction may still be running: then it says so, and works later.
    await vi.waitFor(() => machine.erase("acme"));
    expect(await mentions("acme")).toEqual([]);
    expect(await mentions("acmetwo")).toEqual(everywhere);
    expect((await send(machine, "acme", "payInvoice", "inv-1")).status).toBe(
      404
    );
    await bill(machine, "acmetwo", "inv-2");

    // The machine stopped after the purge, before the read models.
    const { store } = machine.cells.get(US1)!;
    await store.freeze("gone");
    await vi.waitFor(() => store.purge("gone"));
    expect(await mentions("gone")).toEqual(["invoices", "receipts"]);
    await machine.erase("gone");
    expect(await mentions("gone")).toEqual([]);
    await expect(machine.erase("gone")).rejects.toThrow("Not serving gone");
  });

  it("exports one tenant, without its prefix", async () => {
    const machine = await start();
    await machine.onboard("acme", US1);
    await machine.onboard("beta", US1);
    await bill(machine, "acme", "inv-1");
    await bill(machine, "beta", "inv-1");

    const sink = new InMemoryStore();
    const { kept } = await exportTenant(machine.cells.get(US1)!, "acme", sink);
    expect(kept).toBe(2);
    const exported: [string, string][] = [];
    await sink.query((e) => exported.push([e.stream, e.name as string]));
    expect(exported).toEqual([
      ["inv-1", "InvoiceSent"],
      ["inv-1", "InvoicePaid"],
    ]);
  });
});
