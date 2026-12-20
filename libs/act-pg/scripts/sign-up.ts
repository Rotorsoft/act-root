/**
 * What a sign-up costs while others wait for the same lock: `cells().add` from
 * two processes' worth of pools, with few and many tenants already there, and
 * the commits of the cells meanwhile.
 *
 * Run against the docker Postgres on :5431, with nothing else running:
 *
 *   LOG_LEVEL=fatal npx tsx libs/act-pg/scripts/sign-up.ts
 */
import { act, state, ZodEmpty } from "@rotorsoft/act";
import { Pool } from "pg";
import { cells } from "../src/index.js";
import { database, ordinary } from "../test/database.js";

const NAMES = ["s1", "s2", "s3", "s4"];
const login = {
  host: "localhost",
  port: 5431,
  connectionTimeoutMillis: 60_000,
  ...(await ordinary(await database("sign_up"))),
};
const admin = new Pool({
  ...login,
  user: "postgres",
  password: "postgres",
  max: 1,
});
const Counter = state({ Counter: ZodEmpty })
  .init(() => ({}))
  .emits({ Added: ZodEmpty })
  .on({ add: ZodEmpty })
  .emit(() => ["Added", {}])
  .build();
const blueprint = act().withState(Counter);

const quantile = (times: number[], q: number) =>
  times.sort((a, b) => a - b)[Math.floor(times.length * q)].toFixed(1);
const clean = () =>
  admin.query(
    [...NAMES, "act"]
      .map((name) => `DROP SCHEMA IF EXISTS ${name} CASCADE;`)
      .join("")
  );
/** Runs `work` from `atOnce` callers for `ms`, and returns how long each took. */
const during = async (
  ms: number,
  atOnce: number,
  work: (n: number) => Promise<unknown>
) => {
  const times: number[] = [];
  const end = performance.now() + ms;
  let n = 0;
  await Promise.all(
    Array.from({ length: atOnce }, async () => {
      while (performance.now() < end) {
        const start = performance.now();
        await work(n++);
        times.push(performance.now() - start);
      }
    })
  );
  return times;
};

const MS = 4000;
const actor = (tenant: string) => ({ id: "u", name: "u", tenant });

console.log(
  "| Tenants before | At once | Sign-ups/s | p50 ms | p95 ms | Commits/s alone | Commits/s meanwhile |"
);
console.log("|---|---|---|---|---|---|---|");
for (const tenants of [100, 5000, 20_000]) {
  await clean();
  const pools = [1, 2].map(() => new Pool({ ...login, max: 20 }));
  const open = (pool: Pool) =>
    cells({ pool, names: NAMES, build: (options) => blueprint.build(options) });
  const servers = [await open(pools[0]), await open(pools[1])];
  await admin.query(
    `INSERT INTO act.tenants (tenant, cell)
     SELECT 't' || g, 's' || 1 + g % 4 FROM generate_series(0, $1::int - 1) g`,
    [tenants]
  );
  await admin.query("ANALYZE act.tenants");
  let streams = 0;
  const commit = () => {
    const n = streams++;
    const t = n % 100;
    return servers[n % 2].open
      .get(NAMES[t % 4])!
      .app.do("add", { stream: `t${t}:${n}`, actor: actor(`t${t}`) }, {});
  };
  let added = 0;
  const signUp = () => servers[added % 2].add(`new${added++}`);
  await during(1000, 8, commit); // warm
  const alone = await during(MS, 8, commit);
  for (const atOnce of [1, 16]) {
    const times = await during(MS, atOnce, signUp);
    await admin.query("DELETE FROM act.tenants WHERE tenant LIKE 'new%'");
    const [, meanwhile] = await Promise.all([
      during(MS, atOnce, signUp),
      during(MS, 8, commit),
    ]);
    await admin.query("DELETE FROM act.tenants WHERE tenant LIKE 'new%'");
    const rate = (all: number[]) => Math.round((all.length * 1000) / MS);
    console.log(
      `| ${tenants.toLocaleString("en")} | ${atOnce} | ${rate(times)} | ${quantile(times, 0.5)} | ${quantile(times, 0.95)} | ${rate(alone)} | ${rate(meanwhile)} |`
    );
  }
  for (const server of servers) await server.close();
  for (const pool of pools) await pool.end();
}
await clean();
await admin.end();
