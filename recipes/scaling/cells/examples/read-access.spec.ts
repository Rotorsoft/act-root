/** Applies sql/read-access.sql to a live cell, on the docker Postgres (:5431). */
import { readFileSync } from "node:fs";
import { InMemoryCache, tenantOf } from "@rotorsoft/act";
import { PostgresStore } from "@rotorsoft/act-pg";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { database } from "../../../../libs/act-pg/test/database.js";
import { billing, seedReadModels } from "./billing.js";

const suffix = process.env.ACT_TEST_SCHEMA_SUFFIX ?? "local";
const CELL = `access${suffix}`;
const READERS = `readers_${suffix}`;
const APP = `app_${suffix}`;
const DATABASE = await database("cell_readers");
const ANN = `ann_${suffix}`;
const BEN = `ben_${suffix}`;

const connect = (user = "postgres", password = "postgres", max = 3) =>
  new Pool({
    host: "localhost",
    port: 5431,
    database: DATABASE,
    user,
    password,
    max,
    connectionTimeoutMillis: 10_000,
  });

describe("read-only access to some tenants", () => {
  const admin = connect();
  // Not a superuser: one skips the policies and would prove nothing.
  const own = connect(APP, "test", 10);
  const ann = connect(ANN, "test");
  const ben = connect(BEN, "test");
  const script = readFileSync(
    new URL("../sql/read-access.sql", import.meta.url),
    "utf8"
  )
    .replaceAll("{{schema}}", CELL)
    .replaceAll("{{table}}", "events")
    .replaceAll("{{readers}}", READERS);

  const clean = async () => {
    await admin.query(`DROP SCHEMA IF EXISTS "${CELL}", act CASCADE`);
    for (const role of [ANN, BEN, APP, READERS]) {
      const { rowCount } = await admin.query(
        "SELECT 1 FROM pg_roles WHERE rolname = $1",
        [role]
      );
      if (rowCount)
        await admin.query(`DROP OWNED BY "${role}"; DROP ROLE "${role}"`);
    }
  };
  const open = async () => {
    const store = new PostgresStore({ pool: own, cell: CELL });
    await seedReadModels(own, CELL);
    await store.seed();
    for (const tenant of ["acme", "acmetwo", "zeta", "newone"])
      await store.admit(tenant);
    const app = billing(own).build({
      scoped: { store, cache: new InMemoryCache() },
      autoSettle: false,
    });
    return {
      app,
      bill: async (stream: string) => {
        const actor = { id: "a", name: "a", tenant: tenantOf(stream) };
        await app.do("sendInvoice", { stream, actor }, { amount: 10 });
        await app.do("payInvoice", { stream, actor }, {});
      },
      settle: async () => {
        for (let i = 0; i < 4; i++) {
          await app.correlate();
          await app.drain();
        }
      },
    };
  };
  const seen = async (pool: Pool, table: string) => {
    const { rows } = await pool.query<{ stream: string }>(
      `SELECT DISTINCT stream FROM "${CELL}".${table} ORDER BY stream`
    );
    return rows.map((r) => r.stream);
  };

  beforeAll(async () => {
    await clean();
    await admin.query(`
      CREATE ROLE "${READERS}" NOLOGIN;
      CREATE ROLE "${APP}" LOGIN PASSWORD 'test';
      GRANT CREATE ON DATABASE "${DATABASE}" TO "${APP}";
      CREATE ROLE "${ANN}" LOGIN PASSWORD 'test' IN ROLE "${READERS}";
      CREATE ROLE "${BEN}" LOGIN PASSWORD 'test' IN ROLE "${READERS}";`);
    const { app, bill, settle } = await open();
    for (const stream of ["acme:1", "acmetwo:1", "zeta:1"]) await bill(stream);
    await settle();
    await app.shutdown();
    await own.query(script);
    await own.query(script); // a second run changes nothing
    await admin.query(
      `INSERT INTO "${CELL}".reader_grants VALUES ($1, 'acme'), ($2, 'zeta'), ($2, 'acmetwo')`,
      [ANN, BEN]
    );
  });
  afterAll(async () => {
    for (const pool of [own, ann, ben]) await pool.end();
    await clean();
    await admin.end();
  });

  it("shows each reader only the tenants granted to them", async () => {
    expect(await seen(ann, "events")).toEqual(["acme:1"]);
    expect(await seen(ann, "invoices")).toEqual(["acme:1"]);
    expect(await seen(ann, "events_streams")).toEqual(["acme:receipts"]);
    expect(await seen(ben, "events")).toEqual(["acmetwo:1", "zeta:1"]);
    const { rows } = await ann.query(
      `SELECT reader, tenant FROM "${CELL}".reader_grants`
    );
    expect(rows).toEqual([{ reader: ANN, tenant: "acme" }]);
  });

  it("ends when the grant is taken away", async () => {
    const grant = `"${CELL}".reader_grants`;
    await admin.query(`DELETE FROM ${grant} WHERE reader = $1`, [ANN]);
    expect(await seen(ann, "events")).toEqual([]);
    await admin.query(`INSERT INTO ${grant} VALUES ($1, 'acme')`, [ANN]);
    expect(await seen(ann, "events")).toEqual(["acme:1"]);
  });

  it("refuses writes, sensitive fields and everything not granted", async () => {
    for (const sql of [
      `INSERT INTO "${CELL}".reader_grants VALUES ('${ANN}', 'zeta')`,
      `UPDATE "${CELL}".events SET name = 'x'`,
      `DELETE FROM "${CELL}".events`,
      `TRUNCATE "${CELL}".events`,
      `UPDATE "${CELL}".events_streams SET at = -1`,
      `DELETE FROM "${CELL}".invoices`,
      `SELECT pii FROM "${CELL}".events`,
      `SELECT * FROM "${CELL}".events_correlated`,
      "SELECT * FROM act.tenants",
      `SELECT * FROM "${CELL}".receipts`,
      `CREATE TABLE "${CELL}".mine (a int)`,
      `ALTER TABLE "${CELL}".events DISABLE ROW LEVEL SECURITY`,
      `SET ROLE "${APP}"`,
    ])
      await expect(ann.query(sql), sql).rejects.toThrow(
        /permission denied|must be owner/
      );
  });

  it("leaves the app as it was: it seeds, commits and reacts for every tenant", async () => {
    const { app, bill, settle } = await open();
    await bill("acme:2");
    await bill("newone:1");
    await settle();
    const { rows } = await admin.query<{ stream: string }>(
      `SELECT stream FROM "${CELL}".receipts ORDER BY stream`
    );
    expect(rows.map((r) => r.stream)).toEqual([
      "acme:1",
      "acme:2",
      "acmetwo:1",
      "newone:1",
      "zeta:1",
    ]);
    expect(await seen(ann, "events")).toEqual(["acme:1", "acme:2"]);
    await app.shutdown();
  });
});
