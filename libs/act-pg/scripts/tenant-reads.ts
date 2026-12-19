/**
 * What the tenant index gives reads, and what it costs commits: 600,000 events
 * of 3,000 tenants. Reads run with and without `cell` on one table; commits on
 * two cells, one with its index dropped, in turns, so drift hits both alike.
 *
 * Run against the docker Postgres on :5431, with nothing else running:
 *
 *   npx tsx libs/act-pg/scripts/tenant-reads.ts
 */
import pg from "pg";
import { PostgresStore } from "../src/index.js";

const [WORKERS, COMMITS, ROUNDS] = [10, 3000, 7];
const meta = { correlation: "bench", causation: {} };
const pool = new pg.Pool({
  host: "localhost",
  port: 5431,
  user: "postgres",
  password: "postgres",
  database: "postgres",
});
const cells = {
  indexed: new PostgresStore({ pool, cell: "benchix" }),
  unindexed: new PostgresStore({ pool, cell: "benchnoix" }),
};
const plain = new PostgresStore({ pool, schema: "benchix" });
const median = (xs: number[]) => xs.sort((a, b) => a - b)[xs.length >> 1];

for (const [name, store] of Object.entries(cells)) {
  await store.drop();
  await store.seed();
  await store.admit(name);
}
await pool.query("DROP INDEX benchnoix.events_tenant_id_ix");
for (const schema of ["benchix", "benchnoix"]) {
  await pool.query(
    `INSERT INTO ${schema}.events (name, data, stream, version, meta)
     SELECT 'Bench', jsonb_build_object('i', g), 'o' || (g % 3000) || ':' || (g % 7), g, '{}'
     FROM generate_series(1, 600000) g`
  );
  await pool.query(`VACUUM ANALYZE ${schema}.events`);
}

for (const [name, query] of [
  ["all 200 events", {}],
  ["first 50", { limit: 50 }],
] as const) {
  const times = { before: [] as number[], after: [] as number[] };
  for (let i = 0; i < 21; i++)
    for (const [key, store] of [
      ["before", plain],
      ["after", cells.indexed],
    ] as const) {
      const start = performance.now();
      await store.query(() => {}, { stream: `^o${i * 100 + 7}:`, ...query });
      times[key].push(performance.now() - start);
    }
  console.log(
    `${name}: ${median(times.before).toFixed(1)} ms without, ${median(times.after).toFixed(1)} ms with the index`
  );
}

async function rate(name: keyof typeof cells, round: number) {
  const start = performance.now();
  await Promise.all(
    Array.from({ length: WORKERS }, async (_, w) => {
      for (let i = 0; i < COMMITS / WORKERS; i++)
        await cells[name].commit(
          [
            {
              stream: `${name}:${round}-${w}`,
              msgs: [{ name: "Bench", data: { i } }],
            },
          ],
          meta
        );
    })
  );
  return (COMMITS * 1000) / (performance.now() - start);
}
for (const name of ["indexed", "unindexed"] as const) await rate(name, -1);
const seen = { indexed: [] as number[], unindexed: [] as number[] };
for (let round = 0; round < ROUNDS; round++)
  for (const name of round % 2
    ? (["indexed", "unindexed"] as const)
    : (["unindexed", "indexed"] as const))
    seen[name].push(await rate(name, round));
const [without, with_index] = [median(seen.unindexed), median(seen.indexed)];
console.log(
  `${WORKERS} writers: ${without.toFixed(0)} commits/s without, ${with_index.toFixed(0)} with the index (${((with_index / without - 1) * 100).toFixed(1)}%)`
);
const { rows } = await pool.query(
  `SELECT pg_size_pretty(pg_relation_size('benchix.events_tenant_id_ix')) AS index,
          pg_size_pretty(pg_total_relation_size('benchix.events')) AS total`
);
console.log(`index ${rows[0].index} of ${rows[0].total}`);
for (const store of Object.values(cells)) {
  await store.drop();
  await store.dispose();
}
await pool.end();
