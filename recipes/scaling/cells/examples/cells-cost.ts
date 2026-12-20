/**
 * Measures what more cells, more machines and more tenants do to commits,
 * reactions and connections. Every machine is a process of its own.
 *
 * Run against the docker Postgres on :5431, with nothing else running. It takes
 * about six minutes and prints a table:
 *
 *   npx tsx recipes/scaling/cells/examples/cells-cost.ts
 */
import { setTimeout as sleep } from "node:timers/promises";
import { Pool } from "pg";
import { database, ordinary } from "../../../../libs/act-pg/test/database.js";
import { MachineProcess } from "./machines.js";
import { migrate } from "./migrate.js";

const SECONDS = Number(process.env.SECONDS ?? 10);
const AT_ONCE = 32; // commits in flight, over all machines
const STEADY = 100; // commits a second, for the reaction delay
const OLD_INVOICES = 200; // that each tenant has before the run
const CASES = process.env.CASES
  ? (JSON.parse(process.env.CASES) as [number, number, number][])
  : ([
      // cells, machines, tenants
      [1, 1, 1000],
      [1, 3, 1000],
      [4, 1, 1000],
      [4, 3, 1000],
      [16, 1, 1000],
      [16, 3, 1000],
      [1, 3, 100],
      [1, 3, 5000],
    ] as [number, number, number][]);

const app = {
  host: "localhost",
  port: 5431,
  connectionTimeoutMillis: 10_000,
  ...(await ordinary(await database("cells_cost"))),
};
const admin = new Pool({
  ...app,
  user: "postgres",
  password: "postgres",
  max: 2,
});

const clean = async () => {
  const { rows } = await admin.query<{ name: string }>(
    "SELECT nspname AS name FROM pg_namespace WHERE nspname ~ '^c[0-9]+$' OR nspname = 'act'"
  );
  for (const { name } of rows)
    await admin.query(`DROP SCHEMA "${name}" CASCADE`);
};

/** A cell that has been in use: its tenants have invoices, all handled. */
async function fill(cell: string, tenants: string[]) {
  await admin.query(
    "INSERT INTO act.tenants (tenant, cell) SELECT unnest($1::text[]), $2",
    [tenants, cell]
  );
  await admin.query(
    `INSERT INTO ${cell}.events (name, data, stream, version, meta)
     SELECT 'InvoiceSent', '{"amount":1}', t || ':old-' || i, 0,
            '{"correlation":"old","causation":{}}'
     FROM generate_series(1, $2::int) i, unnest($1::text[]) t`,
    [tenants, OLD_INVOICES]
  );
  await admin.query(
    `INSERT INTO ${cell}.events_streams (stream, source)
     SELECT t || ':receipts', '^' || t || ':' FROM unnest($1::text[]) t`,
    [tenants]
  );
  await admin.query(`
    UPDATE ${cell}.events_streams SET
      at = (SELECT max(id) FROM ${cell}.events),
      correlated_at = (SELECT max(id) FROM ${cell}.events);
    UPDATE ${cell}.events_correlated SET
      at = (SELECT max(id) FROM ${cell}.events);
    ALTER TABLE ${cell}.receipts
      ADD COLUMN at timestamptz NOT NULL DEFAULT clock_timestamp();`);
}

async function measure(cells: string[], count: number, tenants: number) {
  await clean();
  const open = (name: string) =>
    new MachineProcess({
      name,
      cells,
      worker: true,
      connection: { ...app, application_name: name, max: cells.length + 10 },
    });
  await migrate({ cells, connection: app });
  const first = open("first"); // makes act's tables
  await first.ready;
  await first.stop();
  const homes = Array.from({ length: tenants }, (_, i) => ({
    tenant: `t${i}`,
    cell: cells[i % cells.length],
  }));
  for (const cell of cells)
    await fill(
      cell,
      homes.filter((h) => h.cell === cell).map((h) => h.tenant)
    );
  await admin.query("VACUUM ANALYZE");

  const machines = Array.from({ length: count }, (_, i) => open(`m${i}`));
  await Promise.all(machines.map((m) => m.ready));
  let connections = 0;
  let running = true;
  const watching = (async () => {
    while (running) {
      const { rows } = await admin.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM pg_stat_activity WHERE usename = $1",
        [app.user]
      );
      connections = Math.max(connections, rows[0].n);
      await sleep(500);
    }
  })();
  const load = async (perSecond?: number) => {
    const commits = await Promise.all(
      machines.map((m) =>
        m.order("load", {
          tenants: homes,
          seconds: SECONDS,
          atOnce: Math.ceil(AT_ONCE / count),
          perSecond: perSecond && perSecond / count,
        })
      )
    );
    return commits.reduce((a, b) => a + b, 0) / SECONDS;
  };
  const union = (sql: (cell: string) => string) =>
    cells.map(sql).join(" UNION ALL ");
  // Returns how long the last reactions took to finish.
  const caught_up = async () => {
    const start = performance.now();
    for (;;) {
      const { rows } = await admin.query<{ n: number }>(
        `SELECT sum(n)::int AS n FROM (${union(
          (c) => `SELECT
            (SELECT count(*) FROM ${c}.events WHERE name = 'InvoicePaid') -
            (SELECT count(*) FROM ${c}.receipts) AS n`
        )}) behind`
      );
      if (!rows[0].n) return (performance.now() - start) / 1000;
      if (performance.now() - start > 120_000)
        throw new Error(`${rows[0].n} receipts are missing`);
      await sleep(100);
    }
  };
  try {
    const fast = await load();
    const behind = await caught_up();
    const { rows: before } = await admin.query<{ at: Date }>(
      "SELECT clock_timestamp() AS at"
    );
    const steady = await load(STEADY);
    await caught_up();
    const { rows } = await admin.query<{ p50: number; p95: number }>(
      `SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY ms) AS p50,
              percentile_cont(0.95) WITHIN GROUP (ORDER BY ms) AS p95
       FROM (${union(
         (
           c
         ) => `SELECT extract(epoch FROM r.at - e.created)::float8 * 1000 AS ms
                 FROM ${c}.events e JOIN ${c}.receipts r ON r.event_id = e.id
                 WHERE e.name = 'InvoicePaid' AND e.created >= $1`
       )}) delays`,
      [before[0].at]
    );
    const [{ p50, p95 }] = rows;
    console.log(
      `| ${cells.length} | ${count} | ${tenants.toLocaleString("en")} | ${Math.round(fast).toLocaleString("en")} | ${behind.toFixed(1)} s | ${Math.round(p50)} / ${Math.round(p95)} ms (${Math.round(steady)}/s) | ${connections} |`
    );
  } finally {
    running = false;
    await watching;
    await Promise.all(machines.map((m) => (m.alive ? m.stop() : undefined)));
  }
}

console.log(
  "| Cells | Machines | Tenants | Commits/s | Reactions caught up in | Reaction delay p50 / p95 | Connections |\n|---|---|---|---|---|---|---|"
);
try {
  for (const [cells, machines, tenants] of CASES)
    await measure(
      Array.from({ length: cells }, (_, i) => `c${i + 1}`),
      machines,
      tenants
    );
} finally {
  await clean();
  await admin.end();
}
process.exit(0);
