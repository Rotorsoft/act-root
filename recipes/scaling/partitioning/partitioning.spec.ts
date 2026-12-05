import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ConcurrencyError, TOMBSTONE_EVENT } from "@rotorsoft/act";
import { PostgresStore } from "@rotorsoft/act-pg";
import { afterAll, describe, expect, it } from "vitest";

/**
 * Runs the partitioning recipes' own scripts (run.sh, rollback.sql,
 * drop-partition.sql) through psql against the test Postgres, on a table a
 * PostgresStore seeded and wrote, then checks what each README promises.
 */

const PORT = 5431;
const URL = `postgres://postgres:postgres@localhost:${PORT}/postgres`;
const TABLE = "events";
const dir = import.meta.dirname;
const suffix = process.env.ACT_TEST_SCHEMA_SUFFIX ?? "local";
const schemas: string[] = [];
const meta = { correlation: "c", causation: {} };

const new_schema = (name: string) => {
  const s = `${name}_${suffix}`;
  schemas.push(s);
  psql(`DROP SCHEMA IF EXISTS "${s}" CASCADE`);
  return s;
};

// One statement, its rows as `a|b` lines.
const psql = (sql: string) =>
  execFileSync("psql", ["-X", "-At", "-v", "ON_ERROR_STOP=1", URL, "-c", sql], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
const value = (sql: string) => psql(sql).split("\n")[0];

// A recipe file with its placeholders substituted, the way the README runs it.
const run_file = (
  file: string,
  vars: Record<string, string>,
  args: string[] = []
) => {
  let sql = readFileSync(resolve(dir, file), "utf8");
  for (const [k, v] of Object.entries(vars))
    sql = sql.split(`{{${k}}}`).join(v);
  return execFileSync("psql", ["-X", "-q", ...args, URL], {
    input: sql,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
  });
};

const run_sh = (
  recipe: string,
  schema: string,
  env: Record<string, string> = {}
) =>
  execFileSync("bash", [resolve(dir, recipe, "run.sh")], {
    env: { ...process.env, SCHEMA: schema, TABLE, DATABASE_URL: URL, ...env },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });

// The stderr of a command expected to fail.
const failure = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    return String((error as { stderr?: string }).stderr);
  }
  throw new Error("expected the command to fail");
};

const open = async (schema: string) => {
  const store = new PostgresStore({ port: PORT, schema, table: TABLE });
  await store.seed();
  return store;
};

// A store with streams a, b, c at two events each, closed again, as in the
// maintenance window the recipes require.
const seeded = async (schema: string) => {
  const store = await open(schema);
  for (const stream of ["a", "b", "c"])
    await store.commit(
      [
        {
          stream,
          msgs: [
            { name: "Hit", data: {} },
            { name: "Hit", data: {} },
          ],
        },
      ],
      meta
    );
  await store.dispose();
};

const events_of = async (store: PostgresStore, stream: string) => {
  const names: string[] = [];
  await store.query((e) => names.push(e.name as string), {
    stream,
    stream_exact: true,
  });
  return names;
};

const count = (schema: string, table: string) =>
  Number(value(`SELECT count(*) FROM "${schema}"."${table}"`));

const partitions = (schema: string) =>
  Number(
    value(
      `SELECT count(*) FROM pg_inherits WHERE inhparent = '"${schema}"."${TABLE}"'::regclass`
    )
  );

afterAll(() => {
  for (const s of schemas) psql(`DROP SCHEMA IF EXISTS "${s}" CASCADE`);
});

describe("hash-on-stream partitioning", () => {
  it("migrates a seeded store, which boots, commits and guards versions after", async () => {
    const schema = new_schema("recipe_hash");
    await seeded(schema);

    run_sh("hash-on-stream", schema, { PARTITIONS: "4" });

    expect(partitions(schema)).toBe(4);
    expect(count(schema, TABLE)).toBe(6);
    expect(count(schema, `${TABLE}_pre_partition_backup`)).toBe(6);

    const store = await open(schema);
    try {
      const [next] = await store.commit(
        [
          {
            stream: "a",
            msgs: [{ name: "Hit", data: {} }],
            expectedVersion: 1,
          },
        ],
        meta
      );
      expect(next.version).toBe(2);
      expect(next.id).toBeGreaterThan(5);
      await expect(
        store.commit(
          [
            {
              stream: "a",
              msgs: [{ name: "Hit", data: {} }],
              expectedVersion: 1,
            },
          ],
          meta
        )
      ).rejects.toThrow(ConcurrencyError);
      expect(await events_of(store, "a")).toEqual(["Hit", "Hit", "Hit"]);
      // The unique (stream, version) index survived, under its standard name
      // on the live table, where seed() looks for it.
      expect(
        failure(() =>
          psql(
            `INSERT INTO "${schema}"."${TABLE}" (name, data, stream, version, meta) VALUES ('Hit', '{}', 'a', 0, '{}')`
          )
        )
      ).toMatch("duplicate key value violates unique constraint");
      expect(
        value(
          `SELECT tablename FROM pg_indexes WHERE schemaname = '${schema}' AND indexname = '${TABLE}_stream_ix'`
        )
      ).toBe(TABLE);
    } finally {
      await store.dispose();
    }

    // The backup drops without CASCADE, and the live id default stays.
    psql(`DROP TABLE "${schema}"."${TABLE}_pre_partition_backup"`);
    const store2 = await open(schema);
    await store2.commit(
      [{ stream: "d", msgs: [{ name: "Hit", data: {} }] }],
      meta
    );
    await store2.dispose();
    expect(count(schema, TABLE)).toBe(8);
  });

  it("rolls back to an unpartitioned table that keeps every write", async () => {
    const schema = new_schema("recipe_hash_rb");
    await seeded(schema);
    run_sh("hash-on-stream", schema, { PARTITIONS: "2" });

    const store = await open(schema);
    await store.commit(
      [{ stream: "b", msgs: [{ name: "Hit", data: {} }] }],
      meta
    );
    await store.dispose();

    run_file("hash-on-stream/rollback.sql", { schema, table: TABLE }, [
      "-v",
      "ON_ERROR_STOP=1",
    ]);

    expect(
      value(
        `SELECT relkind FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = '${schema}' AND c.relname = '${TABLE}'`
      )
    ).toBe("r");
    expect(count(schema, TABLE)).toBe(7);
    expect(count(schema, `${TABLE}_post_partition_backup`)).toBe(7);

    const after = await open(schema);
    try {
      const [next] = await after.commit(
        [
          {
            stream: "b",
            msgs: [{ name: "Hit", data: {} }],
            expectedVersion: 2,
          },
        ],
        meta
      );
      expect(next.version).toBe(3);
      expect(next.id).toBeGreaterThan(6);
    } finally {
      await after.dispose();
    }
    psql(`DROP TABLE "${schema}"."${TABLE}_post_partition_backup"`);
    psql(`DROP TABLE "${schema}"."${TABLE}_pre_partition_backup"`);
  });
});

describe("range-on-created partitioning", () => {
  it("migrates, refuses a PostgresStore, and drops old partitions only when safe", async () => {
    const schema = new_schema("recipe_range");
    const store = await open(schema);
    for (const stream of ["old-live", "old-closed", "new"])
      await store.commit(
        [
          {
            stream,
            msgs: [
              { name: "Hit", data: {} },
              { name: "Hit", data: {} },
            ],
          },
        ],
        meta
      );
    // The old streams' events fall 20 months back; old-closed was retired since.
    psql(
      `UPDATE "${schema}"."${TABLE}" SET created = date_trunc('month', now()) - interval '20 months' + interval '1 day' WHERE stream LIKE 'old-%'`
    );
    await store.commit(
      [{ stream: "old-closed", msgs: [{ name: TOMBSTONE_EVENT, data: {} }] }],
      meta
    );
    await store.dispose();

    run_sh("range-on-created", schema);

    // 24 months back, the current one, 12 forward.
    expect(partitions(schema)).toBe(37);
    expect(count(schema, TABLE)).toBe(7);
    expect(count(schema, `${TABLE}_pre_partition`)).toBe(7);
    expect(
      psql(
        `SELECT stream || ':' || version FROM "${schema}"."${TABLE}_heads" ORDER BY stream`
      ).split("\n")
    ).toEqual(["new:1", "old-closed:2", "old-live:1"]);

    // The unique (stream, version) guard can't exist here: seed() refuses.
    await expect(open(schema)).rejects.toThrow(/unique/i);

    // A cutoff 18 months back: six partitions are behind it, one holding
    // old-live's only events.
    const cutoff = value(
      `SELECT to_char(date_trunc('month', now()) - interval '18 months', 'YYYY-MM-DD')`
    );
    const drop = (args: string[] = []) =>
      run_file(
        "range-on-created/drop-partition.sql",
        { schema, table: TABLE, cutoff },
        ["--set", "ON_ERROR_STOP=1", ...args]
      );

    expect(failure(() => drop())).toMatch("1 stream(s) have events before");
    expect(partitions(schema)).toBe(37);

    // Snapshot old-live forward, as app.close with restart would.
    psql(
      `INSERT INTO "${schema}"."${TABLE}" (name, data, stream, version, meta) VALUES ('__snapshot__', '{}', 'old-live', 2, '{}')`
    );
    drop();
    expect(partitions(schema)).toBe(31);
    expect(
      Number(
        value(
          `SELECT count(*) FROM "${schema}"."${TABLE}" WHERE stream LIKE 'old-%' AND name = 'Hit'`
        )
      )
    ).toBe(0);
    const detached = value(
      `SELECT to_char(date_trunc('month', now()) - interval '20 months', '"${TABLE}_p"YYYY_MM')`
    );
    expect(count(schema, detached)).toBe(4);

    drop(["--set", "drop=1"]);
    expect(
      value(
        `SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = '${schema}' AND c.relname ~ '^${TABLE}_p[0-9]{4}_[0-9]{2}$' AND c.relkind = 'r' AND NOT EXISTS (SELECT 1 FROM pg_inherits WHERE inhrelid = c.oid)`
      )
    ).toBe("0");
    expect(partitions(schema)).toBe(31);
    expect(count(schema, `${TABLE}_pre_partition`)).toBe(7);
  });
});
