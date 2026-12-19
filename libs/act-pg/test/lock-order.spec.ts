/**
 * Every statement that updates several subscription rows locks them in stream
 * order, so two workers never wait on each other. While another connection
 * holds the first stream's row, an operation that follows the order waits
 * there and holds none of the rows after it.
 *
 * Requires Postgres on :5431 — same contract as every other act-pg spec.
 */
import type { Pool } from "pg";
import { PostgresStore } from "../src/index.js";
import { schema } from "./schema.js";

const PG = {
  port: 5431,
  schema: schema("lock_order_test"),
  table: "events",
} as const;
const NAMES = Array.from({ length: 12 }, (_, i) => `s-${10 + i}`);
const BACKWARDS = [...NAMES].reverse();

describe("the order subscription rows are locked in", () => {
  let store: PostgresStore;
  let db: Pool;

  beforeAll(async () => {
    store = new PostgresStore({ ...PG });
    db = (store as unknown as { _pool: Pool })._pool;
    await store.drop();
    await store.seed();
  });

  afterAll(async () => {
    await store.drop();
    await store.dispose();
  });

  it.each(["ack", "block", "reset", "subscribe"] as const)(
    "%s waits for the first stream and holds no other",
    async (operation) => {
      await db.query(`TRUNCATE "${PG.schema}"."events_streams"`);
      // Stored backwards, so no plan meets the rows in order by chance.
      for (const stream of BACKWARDS)
        await store.subscribe([{ stream, correlated_at: 1 }]);
      await db.query(`ANALYZE "${PG.schema}"."events_streams"`);
      const leases = (await store.claim(100, 0, "me", 60_000)).sort((a, b) =>
        a.stream < b.stream ? 1 : -1
      );
      expect(leases).toHaveLength(NAMES.length);

      const other = await db.connect();
      await other.query("BEGIN");
      const { rows } = await other.query<{ pid: number }>(
        `SELECT pg_backend_pid() AS pid FROM "${PG.schema}"."events_streams"
         WHERE stream = $1 FOR UPDATE`,
        [NAMES[0]]
      );
      const working: Promise<unknown> =
        operation === "ack"
          ? store.ack(leases.map((lease) => ({ ...lease, at: 1 })))
          : operation === "block"
            ? store.block(leases.map((lease) => ({ ...lease, error: "no" })))
            : operation === "reset"
              ? store.reset(BACKWARDS)
              : store.subscribe(
                  BACKWARDS.map((stream) => ({ stream, correlated_at: 2 }))
                );
      try {
        await vi.waitFor(async () => {
          const waiting = await db.query(
            "SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))",
            [rows[0].pid]
          );
          expect(waiting.rowCount).toBe(1);
        });
        const free = await db.query<{ stream: string }>(
          `SELECT stream FROM "${PG.schema}"."events_streams"
           ORDER BY stream FOR UPDATE SKIP LOCKED`
        );
        expect(free.rows.map((row) => row.stream)).toEqual(NAMES.slice(1));
      } finally {
        await other.query("COMMIT");
        other.release();
        await working;
      }
    }
  );
});
