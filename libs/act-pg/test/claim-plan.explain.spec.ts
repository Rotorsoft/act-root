/**
 * `claim` reads its eligible rows through one CTE that three arms share. If
 * Postgres materializes it, every claim builds the whole eligible set before
 * the first LIMIT applies, so its cost grows with the work waiting. The plan
 * shows that on a table of any size.
 */
import pg from "pg";
import { PostgresStore } from "../src/postgres-store.js";
import { schema } from "./schema.js";

describe("claim's plan", () => {
  const store = new PostgresStore({
    port: 5431,
    schema: schema("claim_plan"),
    table: "events",
  });
  const pool = (store as unknown as { _pool: pg.Pool })._pool;

  beforeAll(async () => {
    await store.drop();
    await store.seed();
  });

  afterAll(async () => {
    await store.drop();
    await store.dispose();
  });

  it.each([
    ["every lane", undefined],
    ["one lane", "default"],
  ])("never builds the whole eligible set, for %s", async (_, lane) => {
    const query = vi.spyOn(pg.Client.prototype, "query");
    await store.claim(8, 4, "w", 1000, lane);
    const sent = query.mock.calls.find(([sql]) =>
      String(sql).includes("SKIP LOCKED")
    ) as unknown as [string, unknown[]];
    query.mockRestore();

    const { rows } = await pool.query<{ "QUERY PLAN": string }>(
      `EXPLAIN ${sent[0]}`,
      sent[1]
    );
    const plan = rows.map((r) => r["QUERY PLAN"]).join("\n");
    // The small candidate slices are built on purpose; the eligible set isn't.
    expect(plan).toContain("CTE combined");
    expect(plan).not.toContain("CTE eligible");
  });
});
