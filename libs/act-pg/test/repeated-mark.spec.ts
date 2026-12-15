/**
 * Two workers that scan the same event write the same mark. The second one
 * waits for the first, finds nothing to change, and must not keep the row
 * locked: a claim skips locked rows, so the first worker would read its own
 * work as caught up and leave it waiting.
 */
import type { PoolClient } from "pg";
import { PostgresStore } from "../src/postgres-store.js";
import { schema } from "./schema.js";

const config = {
  port: 5431,
  schema: schema("repeated_mark"),
  table: "events",
};
const signal = () => {
  let fire!: () => void;
  const fired = new Promise<void>((r) => {
    fire = r;
  });
  return { fired, fire: () => fire() };
};

/** Pauses the store's next transaction before each of these statements. */
const pause = (store: PostgresStore, ...before: string[]) => {
  const points = before.map((text) => ({
    text,
    reached: signal(),
    resume: signal(),
  }));
  const pool = (
    store as unknown as { _pool: { connect: () => Promise<PoolClient> } }
  )._pool;
  const connect = pool.connect.bind(pool);
  vi.spyOn(pool, "connect").mockImplementationOnce(async () => {
    const client = await connect();
    const query = client.query.bind(client) as (
      ...args: unknown[]
    ) => Promise<unknown>;
    const spy = vi.spyOn(client, "query").mockImplementation((async (
      ...args: unknown[]
    ) => {
      const point = points.find((p) => String(args[0]).includes(p.text));
      if (point?.text === "COMMIT") spy.mockRestore();
      point?.reached.fire();
      await point?.resume.fired;
      return query(...args);
    }) as never);
    return client;
  });
  return points;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("two workers writing the same mark", () => {
  const first = new PostgresStore(config);
  const second = new PostgresStore(config);

  beforeEach(async () => {
    await first.drop();
    await first.seed();
    await first.subscribe([{ stream: "target" }, { stream: "other" }]);
  });

  afterAll(async () => {
    await first.drop();
    await first.dispose();
    await second.dispose();
  });

  // Lines the two up the way the race does: `second` is one statement away
  // from its UPDATE when `first` writes the mark, so it waits for `first`.
  // `first` claims as soon as its own write returns, while `second` hasn't
  // committed. When the writes take turns `first` waits for `second` instead.
  const claim_while_second_marks = async (stream: string) => {
    const [update, commit] = pause(second, "SET priority", "COMMIT");
    const repeated = second.subscribe([{ stream, correlated_at: 5 }], 5);
    await update.reached.fired;
    const [first_commit] = pause(first, "COMMIT");
    const claimed = first
      .subscribe([{ stream: "target", correlated_at: 5 }], 5)
      .then(() => first.claim(5, 5, "first", 10_000));
    await Promise.race([first_commit.reached.fired, sleep(300)]);
    update.resume.fire();
    await sleep(100);
    first_commit.resume.fire();
    await Promise.race([claimed, sleep(300)]);
    commit.resume.fire();
    await repeated;
    return (await claimed).map((l) => l.stream);
  };

  it("a claim finds the work while another worker writes the same mark", async () => {
    expect(await claim_while_second_marks("target")).toContain("target");
  });

  it("control — another worker marking a different stream", async () => {
    expect(await claim_while_second_marks("other")).toContain("target");
  });
});
