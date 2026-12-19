/**
 * Several stores on one pool the caller owns: each store keeps to its own
 * schema, and none of them ends the pool or crashes the process with it.
 *
 * Requires Postgres on :5431, like every other act-pg spec.
 */
import { log, type StoreNotification } from "@rotorsoft/act";
import { runStoreTck } from "@rotorsoft/act-tck";
import { Client, Pool } from "pg";
import { PostgresStore } from "../src/index.js";
import { schema } from "./schema.js";

const open_pool = (name: string, max = 20) =>
  new Pool({
    host: "localhost",
    port: 5431,
    database: "postgres",
    user: "postgres",
    password: "postgres",
    max,
    connectionTimeoutMillis: 10_000,
    application_name: `act-${name}-${process.pid}`,
  });

const tck_pool = open_pool("tck-pool");
afterAll(() => tck_pool.end());

for (const cell of ["sp_tck1", "sp_tck2"])
  runStoreTck({
    name: `PostgresStore ${cell} on a shared pool`,
    factory: () =>
      new PostgresStore({
        pool: tck_pool,
        schema: schema(cell),
        table: "events",
        notify: true,
      }),
    capabilities: {
      notify: true,
      restore: true,
      lease_correlation: true,
      pii_isolation: true,
      concurrent_claim: true,
      shared_storage: true,
      source_matches: true,
      work_set: true,
    },
  });

describe("stores on a shared pool", () => {
  const meta = { correlation: "c", causation: {} };
  const commit = (store: PostgresStore, by: number) =>
    store.commit([{ stream: "s", msgs: [{ name: "E", data: { by } }] }], meta);
  const read = async (store: PostgresStore) => {
    const data: unknown[] = [];
    await store.query((e) => data.push(e.data));
    return data;
  };

  let pool: Pool;
  let us1: PostgresStore;
  let us2: PostgresStore;

  beforeEach(async () => {
    pool = open_pool("shared-pool", 5);
    us1 = new PostgresStore({ pool, schema: schema("sp1"), notify: true });
    us2 = new PostgresStore({ pool, schema: schema("sp2"), notify: true });
    for (const store of [us1, us2]) {
      await store.drop();
      await store.seed();
    }
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await us1.drop();
    await us2.drop();
    await us1.dispose();
    await us2.dispose();
    await pool.end();
  });

  it("keep their events apart and never open more than the pool allows", async () => {
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        (i % 2 ? us1 : us2).commit(
          [{ stream: `s${i}`, msgs: [{ name: "E", data: { by: i % 2 } }] }],
          meta
        )
      )
    );
    expect(await read(us1)).toEqual(Array(10).fill({ by: 1 }));
    expect(await read(us2)).toEqual(Array(10).fill({ by: 0 }));
    expect(pool.totalCount).toBeLessThanOrEqual(5);
  });

  it("disposing one leaves the pool and the other store working", async () => {
    const heard: StoreNotification[] = [];
    await us1.notify!(() => {});
    await us2.notify!((n) => heard.push(n));
    expect(pool.totalCount - pool.idleCount).toBe(2);

    await us1.dispose();
    expect(pool.ended).toBe(false);
    // Its LISTEN connection went with it; the other store's is still held.
    expect(pool.totalCount - pool.idleCount).toBe(1);

    await commit(us2, 2);
    expect(await read(us2)).toEqual([{ by: 2 }]);
    const peer = new PostgresStore({
      pool,
      schema: schema("sp2"),
      notify: true,
    });
    await commit(peer, 3);
    await vi.waitFor(() => expect(heard).toHaveLength(1));
    await peer.dispose();
  });

  it("log an idle connection that ends once, and the next query opens a new one", async () => {
    const logged = vi.spyOn(log(), "error").mockImplementation(() => {});
    // Ended from a connection outside the pool, which must not end itself.
    const admin = new Client({
      host: "localhost",
      port: 5431,
      database: "postgres",
      user: "postgres",
      password: "postgres",
    });
    await admin.connect();
    try {
      await read(us1);
      const idle = pool.idleCount;
      expect(idle).toBeGreaterThan(0);
      const { rowCount } = await admin.query(
        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = $1 AND state = 'idle'",
        [`act-shared-pool-${process.pid}`]
      );
      expect(rowCount).toBeGreaterThanOrEqual(idle);
      await vi.waitFor(() => expect(pool.totalCount).toBe(0));
      expect(logged).toHaveBeenCalledTimes(idle);
    } finally {
      await admin.end();
    }
    expect(await read(us2)).toEqual([]);
  });

  it("refuse connection fields beside the pool, and anything that isn't a pool", () => {
    expect(
      () => new PostgresStore({ pool, host: "db", max: 40, schema: "us1" })
    ).toThrow("Set host, max on the pool, not beside it");
    expect(() => new PostgresStore({ pool, schema: "drop;--" })).toThrow(
      /Unsafe SQL identifier/
    );
    for (const bad of [null, {}, new Client()])
      expect(() => new PostgresStore({ pool: bad as never })).toThrow(
        "pool must be a pg.Pool"
      );
    // An unset env var beside the pool is no field at all.
    const store = new PostgresStore({ pool, host: undefined });
    expect(store.config).toEqual({
      schema: "public",
      table: "events",
      notify: false,
      pool,
    });
  });
});
