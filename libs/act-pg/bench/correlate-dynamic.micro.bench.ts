/**
 * Correlate benchmark: how long a fresh process takes to correlate a log
 * whose events resolve to N distinct dynamic targets, with two lanes
 * declared.
 *
 * Two shapes, each timed from a new Act so no in-process state carries
 * over between rounds:
 *
 * - **cold** — no subscription rows yet: every target is new. Before each
 *   round the stream rows and the correlate checkpoint are deleted.
 * - **restart** — every target already has its row: a new process rescans
 *   the same log. Before each round only the correlate checkpoint is
 *   deleted.
 *
 * Correlate keeps no record of what it subscribed (#2827), so a scan sends
 * one `subscribe` per page and reads no stream rows, whatever N is. The
 * bench counts `query_streams` calls per round and fails if they grow
 * with N; the only reads left come from init's walk of existing rows.
 * Before #2827, an app with more than one lane read one row for every
 * target it had no record of, which is every target in both shapes here.
 *
 * Run: pnpm bench:micro libs/act-pg/bench/correlate-dynamic.micro.bench.ts
 */
import { act, dispose, state, store } from "@rotorsoft/act";
import pg from "pg";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { PostgresStore } from "../src/postgres-store.js";

const PORT = 5431;
const SCHEMA = "correlate_dynamic";
const TABLE = "events";
const SOURCES = 50;
const PAGE = 1000;
const ROUNDS = 5;

const fqs = `"${SCHEMA}"."${TABLE}_streams"`;
const fqc = `"${SCHEMA}"."${TABLE}_correlated"`;

const Hits = state({ Hits: z.object({ n: z.number() }) })
  .init(() => ({ n: 0 }))
  .emits({ Hit: z.object({ to: z.string() }) })
  .patch({ Hit: (_, s) => ({ n: s.n + 1 }) })
  .on({ hit: z.object({ to: z.string() }) })
  .emit("Hit")
  .build();

// A fresh Act per round: a new process with nothing remembered.
const fresh = () =>
  act()
    .withState(Hits)
    .withLane({ name: "fast" })
    .on("Hit")
    .do(async function hit() {})
    .to((e) => ({ target: e.data.to, lane: "fast" }))
    .build({ autoSettle: false });

/** One `Hit` per target, spread over SOURCES streams. */
async function seed(targets: number) {
  await dispose()();
  store(new PostgresStore({ port: PORT, schema: SCHEMA, table: TABLE }));
  await store().drop();
  await store().seed();
  for (let s = 0; s < SOURCES; s++) {
    const msgs = [];
    for (let i = s; i < targets; i += SOURCES)
      msgs.push({ name: "Hit", data: { to: `T-${i}` } });
    await store().commit([{ stream: `src-${s}`, msgs }], {
      correlation: "",
      causation: {},
    });
  }
}

/** Counts `query_streams` calls on the current store. */
function count_reads() {
  const s = store();
  const real = s.query_streams.bind(s);
  const counter = { reads: 0 };
  s.query_streams = (...args: Parameters<typeof real>) => {
    counter.reads++;
    return real(...args);
  };
  return counter;
}

async function correlate_all() {
  const app = fresh();
  let prev = -2;
  for (;;) {
    const { last_id } = await app.correlate({ limit: PAGE });
    if (last_id === prev) return;
    prev = last_id;
  }
}

for (const targets of [500, 3000, 10_000] as const) {
  describe(`${targets} dynamic targets, two lanes`, () => {
    for (const shape of ["cold", "restart"] as const) {
      it(`correlates from a ${shape} process`, async ({ bench }) => {
        await seed(targets);
        const db = new pg.Pool({
          host: "localhost",
          port: PORT,
          user: "postgres",
          password: "postgres",
          database: "postgres",
        });
        // Rows exist before the first timed restart round.
        if (shape === "restart") await correlate_all();
        const counter = count_reads();
        const reads: number[] = [];
        try {
          await bench(
            `${shape} correlate over ${targets} targets`,
            {
              async beforeEach() {
                if (shape === "cold") await db.query(`DELETE FROM ${fqs}`);
                await db.query(`DELETE FROM ${fqc}`);
                counter.reads = 0;
              },
              afterEach() {
                reads.push(counter.reads);
              },
            },
            correlate_all
          ).run({
            iterations: ROUNDS,
            time: 0,
            warmupIterations: 1,
            warmupTime: 0,
          });
          // Every target has its row.
          const { rows } = await db.query<{ n: string }>(
            `SELECT count(*) AS n FROM ${fqs} WHERE stream LIKE 'T-%'`
          );
          expect(Number(rows[0].n)).toBe(targets);
          // No read per target: what remains is init's walk of the rows.
          expect(Math.max(...reads)).toBeLessThan(targets / 10);
        } finally {
          await db.end();
        }
      });
    }
  });
}
