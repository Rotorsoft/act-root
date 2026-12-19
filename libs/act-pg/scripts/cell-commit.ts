/**
 * What the tenant check costs a commit: the same commits on a store with
 * `cell` and on one without, in turns, so drift hits both alike.
 *
 * Run against the docker Postgres on :5431, with nothing else running:
 *
 *   npx tsx libs/act-pg/scripts/cell-commit.ts
 */
import { PostgresStore } from "../src/index.js";

const WORKERS = 10;
const COMMITS = 3000;
const ROUNDS = 7;
const meta = { correlation: "bench", causation: {} };

const stores = {
  plain: new PostgresStore({ port: 5431, schema: "bench_nocell" }),
  cell: new PostgresStore({ port: 5431, cell: "benchcell" }),
};

async function rate(store: PostgresStore, workers: number, round: number) {
  const each = Math.floor(COMMITS / workers);
  const start = performance.now();
  await Promise.all(
    Array.from({ length: workers }, async (_, w) => {
      for (let i = 0; i < each; i++)
        await store.commit(
          [
            {
              stream: `acme:${workers}-${round}-${w}`,
              msgs: [{ name: "Bench", data: { i } }],
            },
          ],
          meta
        );
    })
  );
  return (each * workers * 1000) / (performance.now() - start);
}
const median = (xs: number[]) => xs.sort((a, b) => a - b)[xs.length >> 1];

for (const store of Object.values(stores)) {
  await store.drop();
  await store.seed();
}
// A realistic number of tenants, so the check looks one up among many.
for (let i = 0; i < 2000; i++) await stores.cell.admit(`tenant-${i}`);
await stores.cell.admit("acme");
for (const store of Object.values(stores)) await rate(store, WORKERS, -1);

for (const workers of [1, WORKERS]) {
  const seen = { plain: [] as number[], cell: [] as number[] };
  for (let round = 0; round < ROUNDS; round++)
    for (const name of round % 2
      ? (["plain", "cell"] as const)
      : (["cell", "plain"] as const))
      seen[name].push(await rate(stores[name], workers, round));
  const [plain, cell] = [median(seen.plain), median(seen.cell)];
  console.log(
    `${workers} worker(s): ${plain.toFixed(0)} commits/s without, ${cell.toFixed(0)} with a cell (${((cell / plain - 1) * 100).toFixed(1)}%)`
  );
}
for (const store of Object.values(stores)) {
  await store.drop();
  await store.dispose();
}
