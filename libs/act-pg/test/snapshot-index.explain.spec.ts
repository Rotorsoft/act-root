/**
 * Guard the partial snapshot index.
 *
 * A partial index covers snapshot rows only, so the
 * `with_snaps` "resume at the latest snapshot" floor —
 *   `SELECT COALESCE(MAX(id), -1) FROM events WHERE stream=? AND name='__snapshot__'`
 * — is an O(log n) index seek instead of a per-stream scan. The index
 * lives in `seed()`:
 *   `CREATE INDEX <table>_snapshot_ix ON <table> (stream, id)
 *      WHERE name = '__snapshot__';`
 *
 * The believed optimization is "the planner actually uses that index."
 * This test proves it the only way that survives a silent regression
 * (e.g. someone drops the index, or changes the floor query so the
 * partial index no longer matches): EXPLAIN the floor subquery against a
 * populated, ANALYZE'd table and assert the plan is an INDEX scan on
 * `<table>_snapshot_ix`, not a Seq Scan on the events table.
 *
 * Uses one Postgres on :5431 with a dedicated schema; short run, dropped
 * on teardown.
 */
import { SNAP_EVENT } from "@rotorsoft/act";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PostgresStore } from "../src/postgres-store.js";
import { schema } from "./schema.js";

const PORT = 5431;
const SCHEMA = schema("act_snapshot_explain");
const TABLE = "events";
const FQT = `"${SCHEMA}"."${TABLE}"`;
const SNAPSHOT_IX = `${TABLE}_snapshot_ix`;
const TARGET = "stream-with-snaps";

describe("PostgresStore partial snapshot index (EXPLAIN)", () => {
  let store: PostgresStore;
  // `_pool` is private; the test reaches in to run raw EXPLAIN / seed SQL.
  let pool: { query: (sql: string, params?: unknown[]) => Promise<any> };

  beforeAll(async () => {
    store = new PostgresStore({ port: PORT, schema: SCHEMA, table: TABLE });
    pool = (store as unknown as { _pool: typeof pool })._pool;
    await store.drop();
    await store.seed();

    // Populate enough rows that a sequential scan is a genuinely worse
    // plan than the index seek — so the planner choosing the index is a
    // real signal, not a small-table accident.
    //   - 5000 noise events spread across 100 streams (no snapshots)
    //   - 200 regular events on the target stream
    //   - 50 snapshot events on the target stream (versions offset so the
    //     UNIQUE(stream, version) index isn't violated)
    await pool.query(
      `INSERT INTO ${FQT} (name, data, stream, version, meta)
       SELECT 'Incremented', '{}'::jsonb, 'noise-' || (g % 100), g, '{}'::jsonb
       FROM generate_series(1, 5000) g`
    );
    await pool.query(
      `INSERT INTO ${FQT} (name, data, stream, version, meta)
       SELECT 'Incremented', '{}'::jsonb, $1, g, '{}'::jsonb
       FROM generate_series(1, 200) g`,
      [TARGET]
    );
    await pool.query(
      `INSERT INTO ${FQT} (name, data, stream, version, meta)
       SELECT $1, '{}'::jsonb, $2, 1000 + g, '{}'::jsonb
       FROM generate_series(1, 50) g`,
      [SNAP_EVENT, TARGET]
    );
    // The planner needs fresh stats to cost the index vs the seq scan.
    await pool.query(`ANALYZE ${FQT}`);
  });

  afterAll(async () => {
    await store.drop();
    await store.dispose();
  });

  it("the index exists with the expected partial predicate", async () => {
    const { rows } = await pool.query(
      `SELECT indexdef FROM pg_indexes
       WHERE schemaname = $1 AND indexname = $2`,
      [SCHEMA, SNAPSHOT_IX]
    );
    expect(rows).toHaveLength(1);
    // Partial index keyed on (stream, id), predicate on the snapshot name.
    expect(rows[0].indexdef).toContain("(stream");
    expect(rows[0].indexdef.toLowerCase()).toContain("where");
    expect(rows[0].indexdef).toContain(SNAP_EVENT);
  });

  it("EXPLAIN of the snapshot floor query uses the partial index, not a seq scan", async () => {
    // The exact subquery PostgresStore.query() runs for the with_snaps
    // resume floor.
    const { rows } = await pool.query(
      `EXPLAIN SELECT COALESCE(MAX(id), -1) FROM ${FQT}
       WHERE stream = $1 AND name = '${SNAP_EVENT}'`,
      [TARGET]
    );
    const plan = rows
      .map((r: { "QUERY PLAN": string }) => r["QUERY PLAN"])
      .join("\n");

    // The optimization: the planner reaches the snapshot's MAX(id) through
    // the partial index, never a full-table sequential scan.
    expect(plan).toContain(SNAPSHOT_IX);
    expect(plan).not.toMatch(/Seq Scan on .*events/i);
  });

  it("a warm load's page seeks the stream's index, not the pk from its cursor", async () => {
    // One long stream that other streams wrote 20x as much after: ordered by
    // id, a LIMITed page walks the pk from the cursor and filters them all.
    await pool.query(
      `INSERT INTO ${FQT} (name, data, stream, version, meta)
       SELECT 'Incremented', '{}'::jsonb, 'long', g, '{}'::jsonb
       FROM generate_series(1, 10000) g`
    );
    const { rows: head } = await pool.query(`SELECT max(id) AS id FROM ${FQT}`);
    await pool.query(
      `INSERT INTO ${FQT} (name, data, stream, version, meta)
       SELECT 'Incremented', '{}'::jsonb, 'tail-' || (g % 1000), 100 + g / 1000, '{}'::jsonb
       FROM generate_series(1, 200000) g`
    );
    await pool.query(`ANALYZE ${FQT}`);

    // Capture the page SQL a warm load sends (cache hit: `after` its last id).
    const sent: [string, unknown[]][] = [];
    const query = pool.query.bind(pool);
    pool.query = (sql: string, params?: unknown[]) => {
      sent.push([sql, params ?? []]);
      return query(sql, params);
    };
    try {
      await store.query(() => {}, {
        stream: "long",
        stream_exact: true,
        with_snaps: true,
        after: head[0].id,
      });
    } finally {
      pool.query = query;
    }
    const [sql, params] = sent[0];
    const { rows } = await pool.query(`EXPLAIN ${sql}`, params);
    const plan = rows
      .map((r: { "QUERY PLAN": string }) => r["QUERY PLAN"])
      .join("\n");
    expect(plan).toContain(`${TABLE}_stream_ix`);
    expect(plan).not.toContain(`${TABLE}_pkey`);
  });
  it("a filtered read's cursor seeks the filter's index, not the pk from the start", async () => {
    // An event name that appears only at the end of a large log: walked
    // from the start of the pk, the read filters every older row first.
    await pool.query(
      `INSERT INTO ${FQT} (name, data, stream, version, meta)
       SELECT 'Filler', '{}'::jsonb, 'filler-' || (g % 1000), 1000 + g / 1000, '{}'::jsonb
       FROM generate_series(1, 200000) g`
    );
    await pool.query(
      `INSERT INTO ${FQT} (name, data, stream, version, meta)
       SELECT 'Late_v2', '{}'::jsonb, 'late-' || g, 0, '{}'::jsonb
       FROM generate_series(1, 4000) g`
    );
    await pool.query(`ANALYZE ${FQT}`);

    // Capture the statements the read sends on its connection.
    const sent: [string, unknown[]][] = [];
    const checkout = (
      store as unknown as { _client: (op: string) => Promise<any> }
    )._client.bind(store);
    const spy = vi
      .spyOn(store as unknown as { _client: typeof checkout }, "_client")
      .mockImplementation(async (op: string) => {
        const client = await checkout(op);
        const query = client.query.bind(client);
        client.query = (sql: string, params?: unknown[]) => {
          sent.push([sql, params ?? []]);
          return query(sql, params);
        };
        return client;
      });
    try {
      expect(await store.query(() => {}, { names: ["Late_v2"] })).toBe(4000);
    } finally {
      spy.mockRestore();
    }

    // Replay its setup and EXPLAIN its cursor the way it was planned.
    const declare = sent.findIndex(([sql]) => sql.startsWith("DECLARE"));
    const client = await checkout("explain");
    try {
      for (const [sql, params] of sent.slice(0, declare))
        await client.query(sql, params);
      const { rows } = await client.query(
        `EXPLAIN ${sent[declare][0]}`,
        sent[declare][1]
      );
      const plan = rows
        .map((r: { "QUERY PLAN": string }) => r["QUERY PLAN"])
        .join("\n");
      expect(plan).toContain(`${TABLE}_name_ix`);
      expect(plan).not.toContain(`${TABLE}_pkey`);
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  });
});
