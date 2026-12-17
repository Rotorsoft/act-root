/**
 * `subscribe` runs on every scan, and a marking call holds the marks lock
 * until COMMIT: each statement is a round trip the other workers wait for.
 */
import type { PoolClient } from "pg";
import { PostgresStore } from "../src/postgres-store.js";
import { schema } from "./schema.js";

const config = {
  port: 5431,
  schema: schema("subscribe_statements"),
  table: "events",
};
const lease = (by: string, millis = 10_000) => ({ key: "k", by, millis });

describe("subscribe", () => {
  const store = new PostgresStore(config);

  beforeEach(async () => {
    await store.drop();
    await store.seed();
  });

  afterAll(async () => {
    await store.drop();
    await store.dispose();
  });

  /** Statements the call sends, without BEGIN and COMMIT. */
  const statements = async (call: () => Promise<unknown>) => {
    const pool = (
      store as unknown as { _pool: { connect: () => Promise<PoolClient> } }
    )._pool;
    const client = await pool.connect();
    const query = vi.spyOn(client, "query");
    const connect = vi.spyOn(pool, "connect").mockResolvedValueOnce(client);
    try {
      await call();
      return query.mock.calls.filter(
        ([sql]) => !/^(BEGIN|COMMIT)$/.test(String(sql))
      ).length;
    } finally {
      query.mockRestore();
      connect.mockRestore();
    }
  };

  it("sends one statement to ask for the lease, and three to mark", async () => {
    const marks = [{ stream: "t", correlated_at: 5 }];
    expect(
      await statements(() => store.subscribe([], undefined, lease("a")))
    ).toBe(1);
    expect(await statements(() => store.subscribe(marks, 5, lease("a")))).toBe(
      3
    );
    // Refused: the position advances in the same statement.
    expect(await statements(() => store.subscribe(marks, 6, lease("b")))).toBe(
      3
    );
    expect(await statements(() => store.subscribe(marks, 7))).toBe(3);
    // Every call above moved the shared position, the keyed one only its own.
    expect((await store.subscribe([])).correlated_at).toBe(7);
    expect(
      (await store.subscribe([], undefined, lease("a"))).correlated_at
    ).toBe(6);
  });

  it("gives a free lease to one of the workers racing for it", async () => {
    // Open the connections first, or the callers don't overlap.
    const racers = Array.from({ length: 8 }, (_, i) => `w${i}`);
    await Promise.all(racers.map(() => store.subscribe([])));
    for (let round = 0; round < 10; round++) {
      await store.subscribe([], undefined, {
        ...lease("old"),
        key: `${round}`,
      });
      await store.subscribe([], undefined, {
        ...lease("old", 0),
        key: `${round}`,
      });
      const answers = await Promise.all(
        racers.map((by) =>
          store.subscribe([], undefined, { ...lease(by), key: `${round}` })
        )
      );
      expect(answers.filter((a) => a.correlating)).toHaveLength(1);
    }
  });
});
