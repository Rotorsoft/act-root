import { randomInt } from "node:crypto";
import { NonRetryableError } from "@rotorsoft/act";
import type pg from "pg";
import Cursor from "pg-cursor";
import { TenantSchema } from "./config.js";
import type { PostgresStore } from "./postgres-store.js";
import {
  claim_tenant,
  copy_facts,
  erase,
  resting,
  TENANTS,
  target_tenant,
} from "./tenants.js";
import type { RelocateResult, Side } from "./types.js";
import { lock_log, QUERY_PAGE_SIZE } from "./utils.js";

/**
 * Moves a tenant from one cell to another, in one transaction. Freezes it, moves
 * its events and subscriptions, and makes `to` its home, where it arrives
 * frozen. `admit` it there to let it work again.
 *
 * Between two databases, such as a cell and its backup, it copies: `from` keeps
 * the tenant, frozen, for you to `purge`.
 *
 * Events keep their version and time, and get new ids. Every reaction keeps
 * its place, with its retries, timers and blocks: what it has done isn't done
 * again. A timer fires with the next work of its lane once it is due, or by
 * itself on a machine started after the move. Sensitive data is read with the
 * key of `from` and written with the key of `to`. The cell's commits wait only
 * while the copy is inserted. A `forget` in `from` during the copy is carried
 * to `to`; one that comes as it finishes waits for it, and is then refused
 * within one database, or stays in `from` between two.
 *
 * If it fails, `from` has everything and `to` has what it had before. Call it
 * again, or `admit` the tenant in `from` to call the move off. A frozen copy that
 * came to `to` from another database is replaced.
 *
 * @throws NonRetryableError when the tenant doesn't live in `from`, when the
 *   database of `to` already writes for it, or when both are the same store
 * @throws StoreError while one of its reactions is running; try again
 */
export async function relocate(
  tenant: string,
  from: PostgresStore,
  to: PostgresStore
): Promise<RelocateResult> {
  // biome-ignore lint/complexity/useLiteralKeys: reaches a private method
  const old = from["_side"]("relocate");
  // biome-ignore lint/complexity/useLiteralKeys: reaches a private method
  const home = to["_side"]("relocate");
  TenantSchema.parse(tenant);
  // Between databases, holds the tenant's row in `from` until `to` commits.
  let holding: pg.PoolClient | undefined;
  try {
    return await move(tenant, old, home, from, (held) => {
      holding = held;
    });
  } finally {
    // Ends its transaction with it, however the move ended.
    holding?.release(true);
  }
}

async function move(
  tenant: string,
  old: Side,
  home: Side,
  from: PostgresStore,
  hold: (client: pg.PoolClient) => void
): Promise<RelocateResult> {
  return home.tx(async (client) => {
    // Only a connection to the same database sees this lock. There, a move is
    // whole: the old copy goes in the same transaction. Both may also be one
    // store under two connection strings.
    const probe = randomInt(2 ** 47);
    await client.query("SELECT pg_advisory_xact_lock($1)", [probe]);
    const { rows: seen } = await old.pool.query<{ free: boolean }>(
      "SELECT pg_try_advisory_xact_lock($1) AS free",
      [probe]
    );
    const same_database = !seen[0].free;
    if (same_database && old.cell.name === home.cell.name)
      throw new NonRetryableError(
        `Can't relocate "${tenant}": both stores are cell "${home.cell.name}"`
      );

    // One that comes from another database gets its row here.
    if (
      !same_database &&
      !(await claim_tenant(client, home.cell, tenant, true))
    )
      throw new NonRetryableError(
        `Cell "${home.cell.name}" already writes for "${tenant}", so it can't receive it`
      );
    // Refuses a tenant that doesn't live there, before anything is deleted.
    await from.freeze(tenant);
    if (!same_database) await copy_facts(client, old.pool, tenant);
    // An earlier copy, or a reaction row that a worker wrote back after the
    // tenant had left.
    await erase(client, home.cell, "relocate", tenant);
    await resting(old.pool, old.cell, "relocate", tenant);
    const old_ids = await stage(client, tenant, old, home);
    // From here a `forget` of the tenant in `from` waits for the move, so one
    // that landed during the copy is carried, and none comes after.
    const source = same_database ? client : await begin(old, hold);
    await source.query(
      `SELECT 1 FROM ${TENANTS} WHERE tenant = $1 FOR UPDATE`,
      [tenant]
    );
    const { rows: kept } = await client.query<{ old: number }>(
      "SELECT old FROM relocated WHERE pii IS NOT NULL"
    );
    const { rows: forgotten } = await source.query<{ id: number }>(
      `SELECT id FROM ${old.cell.events} WHERE id = ANY($1) AND pii IS NULL`,
      [kept.map((k) => k.old)]
    );
    await client.query("UPDATE relocated SET pii = NULL WHERE old = ANY($1)", [
      forgotten.map((f) => f.id),
    ]);
    // Read again: the copy took a while, and a claim that had started
    // before the freeze may have leased one meanwhile.
    const targets = await resting(source, old.cell, "relocate", tenant);
    if (same_database) {
      await erase(client, old.cell, "relocate", tenant);
      await client.query(`UPDATE ${TENANTS} SET cell = $2 WHERE tenant = $1`, [
        tenant,
        home.cell.name,
      ]);
    }

    // From here on the cell's commits wait, so the ids are consecutive and
    // become visible in order.
    await lock_log(client, home.cell.events);
    const { rows: ids } = await client.query<{ last: string }>(
      `SELECT setval(seq, nextval(seq) + $2 - 1) AS last
       FROM pg_get_serial_sequence($1, 'id') AS seq`,
      [home.cell.events, Math.max(old_ids.length, 1)]
    );
    const base = Number(ids[0].last) - old_ids.length;
    // A cause that stays behind has no id here; -1, as in a restore.
    await client.query(
      `INSERT INTO ${home.cell.events} (id, name, data, pii, stream, version, created, meta)
       SELECT $1::int + m.ord, m.name, m.data, m.pii, m.stream, m.version, m.created,
              CASE WHEN m.meta #> '{causation,event}' IS NULL THEN m.meta
                   ELSE jsonb_set(m.meta, '{causation,event,id}',
                                  to_jsonb(COALESCE($1::int + c.ord, -1))) END
       FROM relocated m
       LEFT JOIN relocated c ON to_jsonb(c.old) = m.meta #> '{causation,event,id}'
       ORDER BY m.ord`,
      [base]
    );

    // Each target keeps its place: the last copied event at or below it.
    const place = (id: number | null) => {
      if (id === null) return null;
      let [low, high] = [0, old_ids.length];
      while (low < high) {
        const middle = (low + high) >> 1;
        if (old_ids[middle] <= id) low = middle + 1;
        else high = middle;
      }
      return low ? base + low : -1;
    };
    await client.query(
      `INSERT INTO ${home.cell.streams} (stream, source, at, retry, blocked, error,
                                 priority, lane, deferred_at, correlated_at)
       SELECT stream, source, at, retry, blocked, error,
              priority, lane, deferred_at, correlated_at
       FROM jsonb_populate_recordset(NULL::${home.cell.streams}, $1::jsonb)`,
      [
        JSON.stringify(
          targets.map((target) => ({
            ...target,
            at: place(target.at),
            correlated_at: place(target.correlated_at),
          }))
        ),
      ]
    );
    const { rows: shared } = await client.query<{ stream: string }>(
      `SELECT stream FROM ${home.cell.streams} s
       WHERE COALESCE(${target_tenant("s.stream")}, '') <> ALL (ARRAY(SELECT tenant FROM ${TENANTS}))
         AND (source IS NULL OR EXISTS (
           SELECT 1 FROM (SELECT DISTINCT stream FROM relocated) r
           WHERE r.stream ~ s.source))
       ORDER BY stream`
    );
    return {
      events: old_ids.length,
      subscriptions: targets.length,
      shared_targets: shared.map(({ stream }) => stream),
    };
  });
}

// A transaction of its own in `old`, for a move between databases.
async function begin(
  old: Side,
  hold: (client: pg.PoolClient) => void
): Promise<pg.PoolClient> {
  const client = await old.client();
  hold(client);
  await client.query("BEGIN");
  return client;
}

// Copies the tenant's events from `old` into a temporary table, in order and
// with the encryption of `home`. Returns their old ids.
async function stage(
  client: pg.PoolClient,
  tenant: string,
  old: Side,
  home: Side
): Promise<number[]> {
  await client.query(
    `CREATE TEMP TABLE relocated (
       ord int, old int, name text, data jsonb, pii jsonb,
       stream text, version int, created timestamptz, meta jsonb
     ) ON COMMIT DROP`
  );
  const old_ids: number[] = [];
  const source = await old.client();
  try {
    // As text, so nothing is rounded or reformatted on the way.
    const cursor = source.query(
      new Cursor<{
        id: number;
        name: string;
        data: string;
        pii: unknown;
        stream: string;
        version: number;
        created: string;
        meta: string;
      }>(
        `SELECT id, name, data::text, pii, stream, version,
                to_json(created) #>> '{}' AS created, meta::text
         FROM ${old.cell.events}
         WHERE tenant = $1
         ORDER BY id`,
        [tenant]
      )
    );
    while (true) {
      const rows = await cursor.read(QUERY_PAGE_SIZE);
      if (!rows.length) break;
      const piis: (string | null)[] = [];
      for (const row of rows) {
        await old.decode_pii(row);
        if (typeof row.pii === "string")
          throw new NonRetryableError(
            `Can't relocate "${tenant}": the sensitive data of "${row.stream}" is encrypted, and the store it comes from has no key`
          );
        piis.push(
          await home.encode_pii(
            row.stream,
            row.pii as Record<string, unknown> | null
          )
        );
      }
      await client.query(
        `INSERT INTO relocated
         SELECT $1::int + r.n, r.old, r.name, r.data, r.pii, r.stream, r.version, r.created, r.meta
         FROM unnest($2::int[], $3::text[], $4::jsonb[], $5::jsonb[], $6::text[],
                     $7::int[], $8::timestamptz[], $9::jsonb[])
           WITH ORDINALITY AS r(old, name, data, pii, stream, version, created, meta, n)`,
        [
          old_ids.length,
          rows.map((r) => r.id),
          rows.map((r) => r.name),
          rows.map((r) => r.data),
          piis,
          rows.map((r) => r.stream),
          rows.map((r) => r.version),
          rows.map((r) => r.created),
          rows.map((r) => r.meta),
        ]
      );
      for (const { id } of rows) old_ids.push(id);
    }
  } finally {
    // Closes the cursor with it, however the read ended.
    source.release(true);
  }
  await client.query("ANALYZE relocated");
  return old_ids;
}
