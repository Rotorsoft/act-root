/**
 * What keeping tenants apart in Postgres costs: the same work as the owner of
 * the tables and as the web user of sql/web-access.sql, in turns, so drift hits
 * both alike.
 *
 * Run against the docker Postgres on :5431, with nothing else running:
 *
 *   npx tsx recipes/scaling/cells/examples/tenant-access-cost.ts
 */
import { readFileSync } from "node:fs";
import { PostgresStore } from "@rotorsoft/act-pg";
import { Pool } from "pg";
import { seedReadModels } from "./billing.js";
import { asTenant, TenantPool } from "./tenant-pool.js";

const CELL = "costcell";
const [OWNER, WEB] = ["cost_owner", "cost_web"];
const [TENANTS, ROUNDS, OPS] = [200, 7, 3000];
const as = (user = "postgres", password = "postgres") => ({
  host: "localhost",
  port: 5431,
  database: "postgres",
  user,
  password,
  max: 10,
});
const meta = { correlation: "cost", causation: {} };

const admin = new Pool(as());
const clean = async () => {
  await admin.query(`DROP SCHEMA IF EXISTS ${CELL} CASCADE`);
  for (const role of [WEB, OWNER]) {
    const { rowCount } = await admin.query(
      "SELECT 1 FROM pg_roles WHERE rolname = $1",
      [role]
    );
    if (rowCount) await admin.query(`DROP OWNED BY ${role}; DROP ROLE ${role}`);
  }
};

await clean();
await admin.query(`
  CREATE ROLE ${OWNER} LOGIN PASSWORD 'cost';
  GRANT CREATE ON DATABASE postgres TO ${OWNER};
  CREATE ROLE ${WEB} LOGIN PASSWORD 'cost';`);
const pools = {
  owner: new Pool(as(OWNER, "cost")),
  web: new TenantPool(as(WEB, "cost")),
};
const stores = {
  owner: new PostgresStore({ pool: pools.owner, cell: CELL, notify: true }),
  web: new PostgresStore({ pool: pools.web, cell: CELL, notify: true }),
};
await stores.owner.seed();
await seedReadModels(pools.owner, CELL);
for (let i = 0; i < TENANTS; i++) await stores.owner.admit(`t${i}`);
await pools.owner.query(`
  INSERT INTO ${CELL}.events (name, data, stream, version, meta)
  SELECT 'E', '{"a":1}', 't' || g % ${TENANTS} || ':' || g / ${TENANTS} % 50,
         g / ${TENANTS} / 50, '{"correlation":"c","causation":{}}'
  FROM generate_series(0, 199999) g;
  INSERT INTO ${CELL}.invoices
  SELECT 't' || g % ${TENANTS} || ':' || g, 't' || g % ${TENANTS}, g, true
  FROM generate_series(1, 100000) g;
  CREATE INDEX ON ${CELL}.invoices (tenant);`);
await pools.owner.query(
  readFileSync(new URL("../sql/web-access.sql", import.meta.url), "utf8")
    .replaceAll("{{schema}}", CELL)
    .replaceAll("{{table}}", "events")
    .replaceAll("{{web}}", WEB)
);
await pools.owner.query(`ANALYZE ${CELL}.events; ANALYZE ${CELL}.invoices`);

type Who = keyof typeof stores;
const work: Record<
  string,
  (who: Who, t: string, n: number) => Promise<unknown>
> = {
  load: (who, t, n) =>
    stores[who].query(() => {}, {
      stream: `${t}:${n % 50}`,
      stream_exact: true,
      with_snaps: true,
    }),
  commit: (who, t, n) =>
    stores[who].commit(
      [{ stream: `${t}:new${n}`, msgs: [{ name: "E", data: {} }] }],
      meta
    ),
  "read model": (who, t) =>
    pools[who].query(
      `SELECT * FROM ${CELL}.invoices WHERE tenant = $1 ORDER BY stream LIMIT 50`,
      [t]
    ),
};
const median = (all: number[]) => all.sort((a, b) => a - b)[all.length >> 1];

let n = 0;
for (const at_once of [1, 10])
  for (const [name, run] of Object.entries(work)) {
    const ms: Record<Who, number[]> = { owner: [], web: [] };
    for (let round = 0; round < ROUNDS; round++)
      for (const who of round % 2
        ? (["web", "owner"] as const)
        : (["owner", "web"] as const)) {
        const each = OPS / at_once / (at_once === 1 ? 5 : 1);
        const start = performance.now();
        await Promise.all(
          Array.from({ length: at_once }, async () => {
            for (let i = 0; i < each; i++) {
              const id = n++;
              const tenant = `t${(id * 7) % TENANTS}`;
              await asTenant(tenant, () => run(who, tenant, id));
            }
          })
        );
        ms[who].push((performance.now() - start) / each);
      }
    console.log(
      `${name}, ${at_once} at once: ${median(ms.owner).toFixed(2)} ms without, ${median(ms.web).toFixed(2)} ms with`
    );
  }

for (const store of Object.values(stores)) await store.dispose();
for (const pool of Object.values(pools)) await pool.end();
await clean();
await admin.end();
