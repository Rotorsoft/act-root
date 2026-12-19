/**
 * How long a move takes, and how long it holds up the cell it goes to: a
 * tenant's events go from one cell to another while a writer commits there.
 *
 * Run against the docker Postgres on :5431, with nothing else running:
 *
 *   npx tsx libs/act-pg/scripts/relocate.ts
 */
import pg from "pg";
import { PostgresStore, relocate } from "../src/index.js";

const meta = { correlation: "bench", causation: {} };
const pool = new pg.Pool({
  host: "localhost",
  port: 5431,
  user: "postgres",
  password: "postgres",
  database: "postgres",
});
const from = new PostgresStore({ pool, cell: "benchfrom" });
const to = new PostgresStore({ pool, cell: "benchto" });

for (const events of [1_000, 10_000, 100_000]) {
  for (const store of [from, to]) {
    await store.drop();
    await store.seed();
  }
  await from.admit("acme");
  await to.admit("zeta");
  await pool.query(
    `INSERT INTO benchfrom.events (name, data, stream, version, meta)
     SELECT 'Bench', jsonb_build_object('i', g, 'text', repeat('x', 200)),
            'acme:' || (g % 100), g / 100,
            jsonb_build_object('correlation', 'c', 'causation', jsonb_build_object(
              'event', jsonb_build_object('id', greatest(g - 1, 1), 'name', 'Bench', 'stream', 'acme:1')))
     FROM generate_series(1, ${events}) g`
  );
  const commits: number[] = [];
  let busy = true;
  const writer = (async () => {
    while (busy) {
      const start = performance.now();
      await to.commit(
        [{ stream: "zeta:1", msgs: [{ name: "Bench", data: {} }] }],
        meta
      );
      commits.push(performance.now() - start);
    }
  })();
  const start = performance.now();
  await relocate("acme", from, to);
  const took = performance.now() - start;
  busy = false;
  await writer;
  console.log(
    `${events} events: ${took.toFixed(0)} ms, longest commit meanwhile ${Math.max(...commits).toFixed(0)} ms, ${commits.length} commits`
  );
}
for (const store of [from, to]) {
  await store.drop();
  await store.dispose();
}
await pool.end();
