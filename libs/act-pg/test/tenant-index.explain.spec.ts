/** Reads of one tenant in a cell: the same rows as before, through an index. */
import { readFileSync } from "node:fs";
import { PostgresStore } from "../src/index.js";
import { event_query } from "../src/queries.js";
import { tables_of } from "../src/utils.js";
import { schema } from "./schema.js";

const SCHEMA = schema("tenant_index");
const EVENTS = `"${SCHEMA}"."events"`;
const INDEX = "events_tenant_id_ix";

type Pool = {
  query: (
    sql: string,
    params?: unknown[]
  ) => Promise<{ rows: Record<string, string>[] }>;
};

describe("reading one tenant of a cell", () => {
  const cell = new PostgresStore({ port: 5431, cell: "us1", schema: SCHEMA });
  // The same table without `cell`: the pattern alone, as reads were before.
  const plain = new PostgresStore({ port: 5431, schema: SCHEMA });
  const pool = (cell as unknown as { _pool: Pool })._pool;

  const insert = (streams: string[]) =>
    pool.query(
      `INSERT INTO ${EVENTS} (name, data, stream, version, meta)
       SELECT 'E', '{}', s, v, '{}' FROM unnest($1::text[]) s, generate_series(0, 1) v`,
      [streams]
    );
  const read = async (store: PostgresStore, stream: string) => {
    const seen: string[] = [];
    await store.query((e) => void seen.push(`${e.id} ${e.stream}`), { stream });
    return seen;
  };
  const indexdef = async () => {
    const { rows } = await pool.query(
      "SELECT indexdef FROM pg_indexes WHERE schemaname = $1 AND indexname = $2",
      [SCHEMA, INDEX]
    );
    return rows.map((r) => r.indexdef);
  };

  beforeAll(async () => {
    await cell.drop();
    await cell.seed();
  });
  afterAll(async () => {
    await cell.drop();
    await cell.dispose();
    await plain.dispose();
  });

  it("returns the same events and stats whatever the pattern", async () => {
    await insert([
      "acme:1",
      "acme:2",
      "acme:",
      "acme::1",
      "acme",
      "acmetwo:1",
      "acm:1",
      "ACME:1",
      "a.b:1",
      "axb:1",
      "a|b:1",
      "x-acme:1",
      "my shop:1",
      "zeta:1",
      ":1",
    ]);
    // Each matches streams of other tenants too, though it starts like `^acme:`.
    const several = [
      "^acme:|^zeta:",
      "^acme:1$|zeta",
      "^(acme|zeta):",
      "^acme:*",
      "^acme:?",
      "^acme:{0}",
      "^acme:{0,1}",
      "^acme*:",
      "^acme?:",
      "^a.b:",
      "(?i)^acme:",
      "^acme",
      "acme:",
      "^",
    ];
    const one = [
      "^acme:",
      "^acme:1$",
      "^acme:(1|2)$",
      "^acme:+1",
      "^acme::",
      "^acme:\\d",
      "^a\\.b:",
      "^a\\|b:",
      "^acm[e]:",
      "^my shop:",
      "^zeta:",
      "^:1",
      "^nobody:",
    ];
    for (const pattern of [...several, ...one]) {
      const expected = await read(plain, pattern);
      expect(await read(cell, pattern), pattern).toEqual(expected);
      if (several.includes(pattern))
        expect(
          new Set(expected.map((e) => e.split(" ")[1].split(":")[0])).size,
          pattern
        ).toBeGreaterThan(1);
      for (const options of [{ tail: true }, { count: true, names: true }])
        expect(
          await cell.query_stats({ stream: pattern }, options),
          pattern
        ).toEqual(await plain.query_stats({ stream: pattern }, options));
    }
    expect(await read(cell, "^acme:")).toHaveLength(8);
    expect(await read(cell, "^nobody:")).toEqual([]);
  });

  it("finds a tenant's events through the index", async () => {
    await pool.query(
      `INSERT INTO ${EVENTS} (name, data, stream, version, meta)
       SELECT 'E', '{}', 'o' || (g % 1000) || ':' || (g % 7), 10 + g, '{}'
       FROM generate_series(1, 100000) g`
    );
    await pool.query(`ANALYZE ${EVENTS}`);
    const explain = async (sql: string, values: unknown[]) => {
      const { rows } = await pool.query(`EXPLAIN ${sql}`, values);
      return rows.map((r) => r["QUERY PLAN"]).join("\n");
    };
    const query_sql = (store: PostgresStore, query: object) =>
      event_query(tables_of(store.config), query);

    for (const query of [
      { stream: "^o7:" },
      { stream: "^o7:", limit: 50 },
      { stream: "^o7:", limit: 50, after: 5000 },
      { stream: "^o7:", limit: 1, backward: true },
    ]) {
      const { sql, values } = query_sql(cell, query);
      expect(await explain(sql, values)).toContain(INDEX);
      // Control: without `cell` the same read doesn't use it.
      const before = query_sql(plain, query);
      expect(await explain(before.sql, before.values)).not.toContain(INDEX);
    }

    const sent: [string, unknown[]][] = [];
    const run = pool.query.bind(pool);
    pool.query = (sql, params = []) => {
      sent.push([sql, params]);
      return run(sql, params);
    };
    try {
      await cell.query_stats({ stream: "^o7:" }, { tail: true });
      await cell.query_stats({ stream: "^o7:" }, { count: true });
    } finally {
      pool.query = run;
    }
    expect(sent).toHaveLength(3);
    for (const [sql, values] of sent)
      expect(await explain(sql, values)).toContain(INDEX);
  }, 30_000);

  it("keeps the index made ahead of time with the README's statement", async () => {
    const seeded = await indexdef();
    expect(seeded).toHaveLength(1);
    await pool.query(`DROP INDEX "${SCHEMA}"."${INDEX}"`);
    const readme = readFileSync(
      new URL("../README.md", import.meta.url),
      "utf8"
    );
    const [statement] = /CREATE INDEX CONCURRENTLY[^;]+;/.exec(readme)!;
    await pool.query(statement.replace('"us1"', `"${SCHEMA}"`));
    expect(await indexdef()).toEqual(seeded);
    await cell.seed();
    expect(await indexdef()).toEqual(seeded);
  }, 30_000); // the index waits for every open transaction of the database

  it("isn't created without `cell`", async () => {
    await pool.query(`DROP INDEX "${SCHEMA}"."${INDEX}"`);
    await plain.seed();
    expect(await indexdef()).toEqual([]);
    await cell.seed();
    expect(await indexdef()).toHaveLength(1);
  });
});
