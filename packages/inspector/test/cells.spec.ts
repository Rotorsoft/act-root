/**
 * The cells of a database, as the inspector reads them: a cell's own events
 * through a store that names it, and the tenant directory, `act.tenants`.
 *
 * Real Postgres and real cells, opened with an ordinary login as an app
 * should have: Postgres applies row-level security to it, as it doesn't to a
 * superuser.
 */
import { act, asActor, state } from "@rotorsoft/act";
import { cells, PostgresStore } from "@rotorsoft/act-pg";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { database, ordinary } from "../../../libs/act-pg/test/database.js";
import { schema } from "../../../libs/act-pg/test/schema.js";
import { inspectorRouter } from "../src/server/router.js";

const caller = inspectorRouter.createCaller({});
const suffix = schema("").slice(1);
const [A, B] = ["ia", "ib"].map((name) => `${name}${suffix}`);
const server = { host: "localhost", port: 5431 };
const login = {
  ...server,
  ...(await ordinary(await database("inspector_cells"))),
};
const plain = {
  ...server,
  ...(await ordinary(await database("inspector_plain"))),
};
const admin = new Pool({ ...login, user: "postgres", password: "postgres" });
const pool = new Pool({ ...login, max: 10 });

const Counter = state({ Counter: z.object({ n: z.number() }) })
  .init(() => ({ n: 0 }))
  .emits({ Added: z.object({}) })
  .patch({ Added: (_, s) => ({ n: s.n + 1 }) })
  .on({ add: z.object({}) })
  .emit(() => ["Added", {}])
  .build();
const builder = act().withState(Counter);

const connect = (to: typeof login, schema: string) =>
  caller.connect({ adapter: "pg", ...to, schema, table: "events" });

beforeAll(async () => {
  await admin.query(
    [A, B, "act"]
      .map((name) => `DROP SCHEMA IF EXISTS "${name}" CASCADE;`)
      .join("")
  );
  const saas = await cells({
    pool,
    names: [A, B],
    build: (options) => builder.build(options),
    place: (status) => (status.some((s) => s.tenants) ? B : A),
  });
  await saas.add("acme");
  await saas.add("zeta");
  const actor = { id: "u", name: "u", tenant: "acme" };
  await asActor(actor, () =>
    saas.open.get(A)!.app.do("add", { stream: "acme:x", actor }, {})
  );
  await saas.open.get(B)!.store.freeze("zeta");
  await saas.close();
  await new PostgresStore({ ...plain, table: "events" }).seed();
});

afterEach(async () => {
  await caller.disconnect();
});

afterAll(async () => {
  await Promise.all([pool.end(), admin.end()]);
});

describe("a cell", () => {
  it("opens with the app's login and shows every tenant's events", async () => {
    await connect(login, A);
    const { events } = await caller.query({ limit: 10 });
    expect(events.map((e) => e.stream)).toEqual(["acme:x"]);
  });

  it("is read by a transfer from it", async () => {
    const { result } = await caller.transfer({
      source: { adapter: "pg", ...login, schema: A, table: "events" },
      target: { adapter: "csv", file: "cells-dry-run.csv" },
      dry_run: true,
    });
    expect(result.kept).toBe(1);
  });
});

describe("the cells of a database", () => {
  it("are counted, with the cell this connection is on", async () => {
    await connect(login, A);
    expect(await caller.cells()).toEqual({
      cells: [
        { cell: A, tenants: 1, frozen: 0 },
        { cell: B, tenants: 1, frozen: 1 },
      ],
      here: A,
    });
  });

  it("show where a tenant lives, and whether it is frozen", async () => {
    await connect(login, A);
    const { tenants, total } = await caller.cellTenants({ search: "ZE" });
    expect(total).toBe(1);
    expect(tenants).toEqual([
      {
        tenant: "zeta",
        cell: B,
        createdAt: expect.any(Number),
        frozenAt: expect.any(Number),
      },
    ]);
  });

  it("list one cell's tenants, at most as many as asked", async () => {
    await connect(login, B);
    expect(await caller.cellTenants({ cell: A, limit: 1 })).toEqual({
      tenants: [expect.objectContaining({ tenant: "acme", frozenAt: null })],
      total: 1,
    });
    expect(await caller.cellTenants({ search: "nobody" })).toEqual({
      tenants: [],
      total: 0,
    });
  });

  it("are none in a database that runs no cells", async () => {
    await connect(plain, "public");
    expect(await caller.cells()).toBeNull();
  });

  it("are none, and not listed, without a Postgres connection", async () => {
    await caller.connect({ adapter: "inmemory" });
    expect(await caller.cells()).toBeNull();
    await expect(caller.cellTenants({})).rejects.toThrow(
      "Cells are read from a Postgres connection"
    );
  });
});
