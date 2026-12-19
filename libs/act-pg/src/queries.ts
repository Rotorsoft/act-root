import {
  type Committed,
  type Query,
  type QueryStatsOptions,
  type Schemas,
  SNAP_EVENT,
  type StreamFilter,
  type StreamStats,
} from "@rotorsoft/act";
import type pg from "pg";
import { pattern_tenant } from "./tenants.js";
import type { Tables } from "./types.js";
import { EVENT_COLUMNS, to_committed } from "./utils.js";

// `column ~ pattern`, for the pattern pushed last to `values`. In a cell,
// a pattern for one tenant also names it, so the read seeks the tenant's
// index instead of testing every event.
const matches = (
  cell: string | undefined,
  column: string,
  pattern: string,
  values: unknown[]
): string => {
  const match = `${column} ~ $${values.length}`;
  const tenant = cell && pattern_tenant(pattern);
  if (!tenant) return match;
  values.push(tenant);
  return `${match} AND ${column.replace("stream", "tenant")} = $${values.length}`;
};

// The SELECT for `query`, no row above `head`; LIMIT only when it has one.
export function event_query(
  { events, cell }: Tables,
  query: Query,
  head?: number
): { sql: string; values: unknown[] } {
  const {
    stream,
    names,
    before,
    after,
    limit,
    created_before,
    created_after,
    backward,
    correlation,
    with_snaps = false,
  } = query;

  let sql = `SELECT ${EVENT_COLUMNS} FROM ${events}`;
  const conditions: string[] = [];
  const values: unknown[] = [];
  let bound = "";
  if (head !== undefined) {
    values.push(head);
    bound = ` AND id<=$${values.length}`;
    conditions.push(`id<=$${values.length}`);
  }

  if (typeof after !== "undefined") {
    values.push(after);
    conditions.push(`id>$${values.length}`);
  } else if (with_snaps && query.stream_exact && stream) {
    // Resume at the latest snapshot for this stream so pre-snapshot
    // events aren't scanned. No snapshot → -1 → full stream. An
    // explicit `after` (above) wins. The orchestrator only sets
    // `with_snaps` for an unbounded current-state load — it suppresses
    // the flag under any `asOf` bound — so the floor never needs to
    // re-check `before`/`created_*`/`limit` here. The floor is the
    // snapshot's version, not its id: the unique (stream, version)
    // index then seeks to it, where an id floor reads the whole stream
    // on a table other streams share. Versions and ids rise together
    // within a stream, so the rows are the same.
    values.push(stream);
    conditions.push(
      `version >= COALESCE((SELECT version FROM ${events} WHERE stream=$${values.length} AND name='${SNAP_EVENT}'${bound} ORDER BY id DESC LIMIT 1), -1)`
    );
  } else {
    conditions.push("id>-1");
  }
  if (stream) {
    values.push(stream);
    conditions.push(
      query.stream_exact
        ? `stream = $${values.length}`
        : matches(cell, "stream", stream, values)
    );
  }
  if (names !== undefined) {
    // `names: []` means "match no event names" — an empty
    // allow-list. `name = ANY('{}')` is always false, matching the
    // InMemory/SQLite semantics. Historically a truthy `names?.length`
    // guard dropped the empty filter and returned ALL — the opposite.
    values.push(names);
    conditions.push(`name = ANY($${values.length})`);
  }
  if (before !== undefined) {
    // `!== undefined` so a falsy-zero `before: 0` (strictly
    // "id < 0", i.e. match nothing) is honored, not dropped.
    values.push(before);
    conditions.push(`id<$${values.length}`);
  }
  if (created_after) {
    // `created` is stored at microsecond resolution, but a caller only
    // ever sees the millisecond a JS `Date` can hold — a row stamped
    // ...976999 reads back as ...976, so `created > '...976'` matched the
    // row against its own timestamp and returned it. Millisecond
    // is the resolution the whole contract is expressed in, so
    // strictly-after means "at least the next millisecond", which is what
    // InMemory and SQLite already do. Advancing the bound rather than
    // truncating the column keeps this a plain range scan on
    // (created, id), and fixes rows already written at microseconds.
    values.push(new Date(created_after.getTime() + 1).toISOString());
    conditions.push(`created>=$${values.length}`);
  }
  if (created_before) {
    values.push(created_before.toISOString());
    conditions.push(`created<$${values.length}`);
  }
  if (correlation) {
    values.push(correlation);
    conditions.push(`meta->>'correlation'=$${values.length}`);
  }
  if (!with_snaps) {
    conditions.push(`name <> '${SNAP_EVENT}'`);
  }
  sql += " WHERE " + conditions.join(" AND ");
  // A forward read of one stream orders by version (the same order, as
  // versions and ids rise together within a stream) so the page's LIMIT
  // seeks the (stream, version) index. Ordered by id, the planner walks the
  // pk from the cursor and filters every row other streams wrote since.
  sql +=
    query.stream_exact && stream && !backward
      ? " ORDER BY version ASC"
      : ` ORDER BY id ${backward ? "DESC" : "ASC"}`;
  if (limit) {
    values.push(limit);
    sql += ` LIMIT $${values.length}`;
  }
  return { sql, values };
}

// A `WHERE` fragment (without the keyword); `true` for an empty filter.
export function filter_clause(
  filter: StreamFilter,
  start: number
): { clause: string; values: unknown[] } {
  const conditions: string[] = [];
  const values: unknown[] = [];
  if (filter.stream !== undefined) {
    values.push(filter.stream);
    conditions.push(
      filter.stream_exact
        ? `stream = $${start + values.length - 1}`
        : `stream ~ $${start + values.length - 1}`
    );
  }
  if (filter.source !== undefined) {
    conditions.push(`source IS NOT NULL`);
    values.push(filter.source);
    conditions.push(
      filter.source_exact
        ? `source = $${start + values.length - 1}`
        : `source ~ $${start + values.length - 1}`
    );
  }
  if (filter.blocked !== undefined) {
    values.push(filter.blocked);
    conditions.push(`blocked = $${start + values.length - 1}`);
  }
  if (filter.lane !== undefined) {
    values.push(filter.lane);
    conditions.push(`lane = $${start + values.length - 1}`);
  }
  return {
    clause: conditions.length ? conditions.join(" AND ") : "TRUE",
    values,
  };
}

// Heads only when no `count`/`names` is asked for; otherwise one full scan.
export async function stream_stats<E extends Schemas>(
  pool: pg.Pool,
  { events, cell }: Tables,
  input: string[] | Pick<StreamFilter, "stream" | "stream_exact">,
  options: QueryStatsOptions<E> = {}
): Promise<Map<string, StreamStats<E>>> {
  const { exclude = [], tail, count, names, before, after, limit } = options;
  // Empty array short-circuit — saves a round trip on a no-op.
  if (Array.isArray(input) && input.length === 0) return new Map();

  // Build WHERE clause + parameter list. Subscription-level filters
  // (source, blocked) are intentionally not accepted — events live in
  // the events table; subscription state in the streams table. For
  // "stats for blocked subscriptions" callers compose with
  // query_streams. So no JOIN here.
  const where: string[] = [];
  const params: unknown[] = [];

  if (Array.isArray(input)) {
    params.push(input);
    where.push(`e.stream = ANY($${params.length})`);
  } else if (input.stream !== undefined) {
    params.push(input.stream);
    where.push(
      input.stream_exact
        ? `e.stream = $${params.length}`
        : matches(cell, "e.stream", input.stream, params)
    );
  }
  if (exclude.length) {
    params.push(exclude);
    where.push(`e.name <> ALL($${params.length})`);
  }
  if (before !== undefined) {
    params.push(before);
    where.push(`e.id < $${params.length}`);
  }
  if (after !== undefined) {
    // Keyset pagination cursor — exclusive on stream name. Results are
    // ordered by stream ascending so callers chain
    // `[...map.keys()].at(-1)` as the next cursor.
    params.push(after);
    where.push(`e.stream > $${params.length}`);
  }

  // Always emit a WHERE clause — `WHERE TRUE` short-circuits the
  // empty-filter case without a conditional branch on the generation
  // side. PG optimizes the trivial predicate out.
  const from = `${events} e WHERE ${where.length ? where.join(" AND ") : "TRUE"}`;
  // Every read below yields one row per stream, in stream order, so this caps
  // the streams, and the heads and the tails are of the same ones.
  const limit_clause =
    limit !== undefined ? ` LIMIT $${params.push(limit)}` : "";

  if (!count && !names) {
    // Index-only `DISTINCT ON` over `(stream, version)`: one row per stream,
    // not per event. Version order equals id order within a stream.
    const ends = (order: "ASC" | "DESC") =>
      pool.query<Committed<E, keyof E>>(
        `SELECT DISTINCT ON (e.stream) e.id, e.stream, e.version, e.name, e.data, e.created, e.meta FROM ${from} ORDER BY e.stream, e.version ${order}${limit_clause}`,
        params
      );
    const [heads, tails] = await Promise.all([
      ends("DESC"),
      tail ? ends("ASC") : undefined,
    ]);
    const tail_of = new Map(tails?.rows.map((row) => [row.stream, row]));
    return new Map(
      heads.rows.map((head) => [
        head.stream,
        tail ? { head, tail: tail_of.get(head.stream) } : { head },
      ])
    );
  }

  // One CTE scan gives counts, the name map, heads and tails together.
  const tail_cte = tail
    ? `, tails AS (SELECT DISTINCT ON (stream) * FROM ef ORDER BY stream, version ASC)`
    : "";
  const tail_join = tail ? `LEFT JOIN tails t ON t.stream = h.stream` : "";
  const tail_cols = tail
    ? `, t.id AS t_id, t.stream AS t_stream, t.version AS t_version,
         t.name AS t_name, t.data AS t_data, t.created AS t_created, t.meta AS t_meta`
    : "";

  const sql = `
    WITH ef AS (
      SELECT e.id, e.stream, e.version, e.name, e.data, e.created, e.meta
      FROM ${from}
    ),
    agg AS (
      SELECT stream,
             SUM(n)::int AS cnt,
             jsonb_object_agg(name, n) AS names
      FROM (
        SELECT stream, name, COUNT(*)::int AS n
        FROM ef
        GROUP BY stream, name
      ) t
      GROUP BY stream
    ),
    heads AS (
      SELECT DISTINCT ON (stream) * FROM ef ORDER BY stream, version DESC
    )
    ${tail_cte}
    SELECT
      h.id, h.stream, h.version, h.name, h.data, h.created, h.meta,
      a.cnt AS agg_count,
      a.names AS agg_names
      ${tail_cols}
    FROM heads h
    LEFT JOIN agg a ON a.stream = h.stream
    ${tail_join}
    ORDER BY h.stream
    ${limit_clause}
  `;

  const res = await pool.query<
    Record<string, unknown> & {
      stream: string;
      agg_count: number;
      agg_names: Record<string, number> | null;
    }
  >(sql, params);

  const out = new Map<string, StreamStats<E>>();
  for (const row of res.rows) {
    const stats: {
      head: Committed<E, keyof E>;
      tail?: Committed<E, keyof E>;
      count?: number;
      names?: Record<string, number>;
    } = {
      head: to_committed<E>(row),
    };
    if (tail && row.t_id !== undefined && row.t_id !== null)
      stats.tail = to_committed<E>(row, "t_");
    if (count) stats.count = row.agg_count;
    // `agg_names` is non-null when this row exists: heads and agg are
    // both built from the same `ef` CTE, so any stream in heads has
    // at least one matching event and `jsonb_object_agg` returns an
    // object (never null) for that group.
    if (names) stats.names = row.agg_names as Record<string, number>;
    out.set(row.stream, stats as StreamStats<E>);
  }
  return out;
}
