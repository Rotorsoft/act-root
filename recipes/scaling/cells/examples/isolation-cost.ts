/**
 * What keeping tenants apart costs: the same work in two equal cells, one with
 * its policies switched off, in turns, so drift hits both alike.
 *
 * Run against the docker Postgres on :5431, with nothing else running:
 *
 *   npx tsx recipes/scaling/cells/examples/isolation-cost.ts
 */
import { asActor } from "@rotorsoft/act";
import { PostgresStore } from "@rotorsoft/act-pg";
import { Pool } from "pg";
import { database } from "../../../../libs/act-pg/test/database.js";
import { seedReadModels } from "./billing.js";

const DATABASE = await database("cell_cost");

const [OFF, ON] = ["costoff", "coston"];
const USER = "cost_app";
const [TENANTS, ROUNDS, OPS] = [200, 7, 3000];
const as = (user = "postgres", password = "postgres") => ({
  host: "localhost",
  port: 5431,
  database: DATABASE,
  user,
  password,
  max: 10,
});
const meta = { correlation: "cost", causation: {} };

const admin = new Pool(as());
const clean = async () => {
  for (const cell of [OFF, ON])
    await admin.query(`DROP SCHEMA IF EXISTS ${cell} CASCADE`);
  await admin.query("DROP SCHEMA IF EXISTS act CASCADE");
  const { rowCount } = await admin.query(
    "SELECT 1 FROM pg_roles WHERE rolname = $1",
    [USER]
  );
  if (rowCount) await admin.query(`DROP OWNED BY ${USER}; DROP ROLE ${USER}`);
};

await clean();
await admin.query(`
  CREATE ROLE ${USER} LOGIN PASSWORD 'cost';
  GRANT CREATE ON DATABASE ${DATABASE} TO ${USER};`);
const pool = new Pool(as(USER, "cost"));
const stores: Record<string, PostgresStore> = {};
for (const cell of [OFF, ON]) {
  await seedReadModels(pool, cell);
  const store = new PostgresStore({ pool, cell, notify: true });
  await store.seed();
  stores[cell] = store;
  await admin.query(`
    INSERT INTO act.tenants (tenant, cell)
    SELECT '${cell}' || g, '${cell}' FROM generate_series(0, ${TENANTS - 1}) g;
    INSERT INTO ${cell}.events (name, data, stream, version, meta)
    SELECT 'E', '{"a":1}', '${cell}' || g % ${TENANTS} || ':' || g / ${TENANTS} % 50,
           g / ${TENANTS} / 50, '{"correlation":"c","causation":{}}'
    FROM generate_series(0, 199999) g;
    INSERT INTO ${cell}.invoices
    SELECT '${cell}' || g % ${TENANTS} || ':' || g, '${cell}' || g % ${TENANTS}, g, true
    FROM generate_series(1, 100000) g;
    CREATE INDEX ON ${cell}.invoices (tenant);
    ANALYZE ${cell}.events; ANALYZE ${cell}.invoices;`);
}
for (const table of ["events", "invoices"])
  await admin.query(`ALTER TABLE ${OFF}.${table}
    DISABLE ROW LEVEL SECURITY, NO FORCE ROW LEVEL SECURITY`);

type Work = (cell: string, tenant: string, n: number) => Promise<unknown>;
const work: Record<string, Work> = {
  "load a stream": (cell, t, n) =>
    stores[cell].query(() => {}, {
      stream: `${t}:${n % 50}`,
      stream_exact: true,
      with_snaps: true,
    }),
  commit: (cell, t, n) =>
    stores[cell].commit(
      [{ stream: `${t}:new${n}`, msgs: [{ name: "E", data: {} }] }],
      meta
    ),
  "next 10 events of a tenant": (cell, t, n) =>
    stores[cell].query(() => {}, {
      stream: `^${t}:`,
      after: (n * 997) % 150_000,
      limit: 10,
    }),
};
const read_model: Work = (cell, t) =>
  pool.query(
    `SELECT * FROM ${cell}.invoices WHERE tenant = $1 ORDER BY stream LIMIT 50`,
    [t]
  );
const median = (all: number[]) => all.sort((a, b) => a - b)[all.length >> 1];

// Without `asActor` the store works for every tenant, as it does for reactions.
const cases: Record<string, [string, boolean]> = {
  off: [OFF, false],
  worker: [ON, false],
  request: [ON, true],
};
let n = 0;
async function compare(name: string, run: Work, at_once: number, all = cases) {
  const ms = Object.fromEntries(
    Object.keys(all).map((key) => [key, [] as number[]])
  );
  for (let round = 0; round < ROUNDS; round++) {
    const turns = Object.entries(all);
    if (round % 2) turns.reverse();
    for (const [key, [cell, named]] of turns) {
      const each = OPS / at_once / (at_once === 1 ? 5 : 1);
      const start = performance.now();
      await Promise.all(
        Array.from({ length: at_once }, async () => {
          for (let i = 0; i < each; i++) {
            const id = n++;
            const tenant = `${cell}${(id * 7) % TENANTS}`;
            const actor = named ? { id: "a", name: "a", tenant } : undefined;
            await asActor(actor, () => run(cell, tenant, id));
          }
        })
      );
      ms[key].push((performance.now() - start) / each);
    }
  }
  console.log(
    `${name}, ${at_once} at once:`,
    Object.entries(ms)
      .map(([key, all]) => `${key} ${median(all).toFixed(2)} ms`)
      .join(", ")
  );
}
for (const at_once of [1, 10]) {
  for (const [name, run] of Object.entries(work))
    await compare(name, run, at_once);
  await compare("read model", read_model, at_once, {
    off: [OFF, true],
    request: [ON, true],
  });
}

for (const store of Object.values(stores)) await store.dispose();
await pool.end();
await clean();
await admin.end();
