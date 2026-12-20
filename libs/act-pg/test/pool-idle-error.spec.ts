/**
 * A connection that ends doesn't take the process down, idle or in use.
 *
 * node-postgres emits `error` on the pool when one of its idle clients
 * loses its connection: a server restart, a serverless database scaling to
 * zero, an admin terminating the backend. An `error` event nobody listens
 * for is thrown, and the process exits. The store listens, so the next
 * query simply gets a new connection. A client in use emits it itself, after
 * what it was running has failed.
 *
 * Requires Postgres on :5431 — same contract as every other act-pg spec.
 */
import { Pool } from "pg";
import { PostgresStore } from "../src/index.js";
import { schema } from "./schema.js";

const PG = {
  port: 5431,
  schema: schema("idle_error"),
  table: "events",
  application_name: `act-idle-error-${process.pid}`,
} as const;

describe("pg pool — a connection that ends", () => {
  let store: PostgresStore;
  let admin: Pool;

  beforeAll(async () => {
    store = new PostgresStore({ ...PG });
    await store.drop();
    await store.seed();
    admin = new Pool({
      host: "localhost",
      port: PG.port,
      database: "postgres",
      user: "postgres",
      password: "postgres",
    });
  });

  afterAll(async () => {
    await admin.end();
    await store.drop();
    await store.dispose();
  });

  it("is dropped, and the next query opens a new one", async () => {
    // A query leaves its connection idle in the pool.
    await store.query(() => {}, { limit: 1 });

    const unhandled: unknown[] = [];
    const on_uncaught = (err: unknown) => unhandled.push(err);
    process.prependListener("uncaughtException", on_uncaught);
    try {
      const { rowCount } = await admin.query(
        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = $1",
        [PG.application_name]
      );
      expect(rowCount).toBeGreaterThan(0);
      // The ended connection's error reaches the pool asynchronously.
      await new Promise((r) => setTimeout(r, 300));
    } finally {
      process.removeListener("uncaughtException", on_uncaught);
    }
    expect(unhandled).toEqual([]);

    const events: unknown[] = [];
    await store.query((e) => events.push(e), { limit: 1 });
    expect(events).toEqual([]);
  });

  it("fails the transaction it was in the middle of, and nothing else", async () => {
    const unhandled: unknown[] = [];
    const on_uncaught = (err: unknown) => unhandled.push(err);
    process.prependListener("uncaughtException", on_uncaught);
    // Holds the commit lock, so the store waits in a transaction.
    const other = await admin.connect();
    try {
      await other.query("SELECT pg_advisory_lock(hashtext($1))", [
        `"${PG.schema}"."${PG.table}"`,
      ]);
      const refused = expect(
        store.truncate([{ stream: "s" }])
      ).rejects.toThrow();
      await vi.waitFor(async () => {
        const { rowCount } = await admin.query(
          `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
           WHERE application_name = $1 AND wait_event_type = 'Lock'`,
          [PG.application_name]
        );
        expect(rowCount).toBe(1);
      });
      await refused;
      // The ended connection's error reaches the client asynchronously.
      await new Promise((r) => setTimeout(r, 300));
    } finally {
      await other.query("SELECT pg_advisory_unlock_all()");
      other.release();
      process.removeListener("uncaughtException", on_uncaught);
    }
    expect(unhandled).toEqual([]);
    expect((await store.truncate([{ stream: "s" }])).size).toBe(1);
  });
});
