import type { InStatement, ResultSet } from "@libsql/client";
import type {
  Committed,
  Query,
  QueryStatsOptions,
  Schemas,
  StreamFilter,
  StreamStats,
} from "@rotorsoft/act";
import { stream_glob } from "./stream-glob.js";
import { to_committed } from "./utils.js";

// The SELECT for one page of `query` (its `limit` is the page size), no row above `head`.
export function event_query(
  query: Query,
  head?: number
): { sql: string; args: any[] } {
  let sql = "SELECT * FROM events WHERE 1=1";
  const args: any[] = [];
  const bound = head === undefined ? [] : [head];
  const bound_sql = bound.length ? " AND id <= ?" : "";
  sql += bound_sql;
  args.push(...bound);

  if (query.stream) {
    if (query.stream_exact) {
      sql += " AND stream = ?";
      args.push(query.stream);
    } else {
      sql += " AND stream GLOB ?";
      args.push(stream_glob(query.stream));
    }
  }
  if (query.names !== undefined) {
    // `names: []` means "match no event names". An empty
    // placeholder list yields `name IN ()` which SQLite evaluates as
    // always-false — matching the PG (`= ANY('{}')`) / InMemory
    // semantics. `!== undefined` (not truthiness) keeps that explicit.
    sql += ` AND name IN (${query.names.map(() => "?").join(",")})`;
    args.push(...query.names);
  }
  if (query.correlation) {
    sql += " AND json_extract(meta, '$.correlation') = ?";
    args.push(query.correlation);
  }
  if (query.after !== undefined) {
    sql += " AND id > ?";
    args.push(query.after);
  } else if (query.with_snaps && query.stream_exact && query.stream) {
    // Resume at the latest snapshot for this stream so pre-snapshot
    // events aren't scanned. No snapshot → -1 → full stream. An explicit
    // `after` (above) wins. The orchestrator only sets `with_snaps` for an
    // unbounded current-state load — it suppresses the flag under any
    // `asOf` bound — so the floor never needs to re-check
    // `before`/`created_*`/`limit` here. The floor is the snapshot's
    // version, so the unique (stream, version) index seeks to it; versions
    // and ids rise together within a stream.
    sql +=
      " AND version >= COALESCE((SELECT version FROM events WHERE stream = ? AND name = '__snapshot__'" +
      bound_sql +
      " ORDER BY id DESC LIMIT 1), -1)";
    args.push(query.stream, ...bound);
  }
  if (query.before !== undefined) {
    sql += " AND id < ?";
    args.push(query.before);
  }
  if (query.created_after) {
    sql += " AND created > ?";
    args.push(query.created_after.toISOString());
  }
  if (query.created_before) {
    sql += " AND created < ?";
    args.push(query.created_before.toISOString());
  }
  if (!query.with_snaps) {
    sql += " AND name != '__snapshot__'";
  }

  sql += query.backward ? " ORDER BY id DESC" : " ORDER BY id ASC";

  sql += " LIMIT ?";
  args.push(query.limit);

  return { sql, args };
}

// Translate a {@link StreamFilter} to a SQLite `WHERE` clause fragment
// plus positional args. Returns `"1"` (always true) when empty so
// callers can compose it unconditionally.
export function filter_clause(filter: StreamFilter): {
  clause: string;
  args: any[];
} {
  const conditions: string[] = [];
  const args: any[] = [];
  if (filter.stream !== undefined) {
    if (filter.stream_exact) {
      conditions.push("stream = ?");
      args.push(filter.stream);
    } else {
      conditions.push("stream GLOB ?");
      args.push(stream_glob(filter.stream));
    }
  }
  if (filter.source !== undefined) {
    conditions.push("source IS NOT NULL");
    if (filter.source_exact) {
      conditions.push("source = ?");
      args.push(filter.source);
    } else {
      conditions.push("source GLOB ?");
      args.push(stream_glob(filter.source));
    }
  }
  if (filter.blocked !== undefined) {
    conditions.push("blocked = ?");
    args.push(filter.blocked ? 1 : 0);
  }
  if (filter.lane !== undefined) {
    conditions.push("lane = ?");
    args.push(filter.lane);
  }
  return { clause: conditions.length ? conditions.join(" AND ") : "1", args };
}

// Heads only when no `count`/`names` is asked for; otherwise one full scan.
// This surface has no actor and no disclosure gate, so it never reads `pii`.
export async function stream_stats<E extends Schemas>(
  exec: (stmt: InStatement) => Promise<ResultSet>,
  input: string[] | Pick<StreamFilter, "stream" | "stream_exact">,
  options: QueryStatsOptions<E> = {}
): Promise<Map<string, StreamStats<E>>> {
  const { exclude = [], tail, count, names, before, after, limit } = options;
  if (Array.isArray(input) && input.length === 0) return new Map();

  // Build WHERE clause + positional args. Subscription-level filters
  // (source, blocked) are intentionally not accepted — events live in
  // the events table; subscription state in the streams table. For
  // "stats for blocked subscriptions" callers compose with
  // query_streams. So no JOIN here.
  const where: string[] = [];
  const args: any[] = [];

  if (Array.isArray(input)) {
    const placeholders = input.map(() => "?").join(",");
    where.push(`e.stream IN (${placeholders})`);
    args.push(...input);
  } else if (input.stream !== undefined) {
    if (input.stream_exact) {
      where.push(`e.stream = ?`);
      args.push(input.stream);
    } else {
      where.push(`e.stream GLOB ?`);
      args.push(stream_glob(input.stream));
    }
  }
  if (exclude.length) {
    const placeholders = exclude.map(() => "?").join(",");
    where.push(`e.name NOT IN (${placeholders})`);
    args.push(...exclude);
  }
  if (before !== undefined) {
    where.push(`e.id < ?`);
    args.push(before);
  }
  // Keyset pagination cursor: exclusive — return only streams
  // whose name sorts strictly after `after`. Applied at the event level
  // so the per-stream head/agg rows downstream only cover the page.
  if (after !== undefined) {
    where.push(`e.stream > ?`);
    args.push(after);
  }

  // Always emit a WHERE clause — `WHERE 1=1` short-circuits the
  // empty-filter case without a conditional branch on the generation
  // side. SQLite optimizes the trivial predicate out.
  const from = `events e WHERE ${where.length ? where.join(" AND ") : "1=1"}`;
  // Every read below yields one row per stream, in stream order, so this caps
  // the streams, and the heads and the tails are of the same ones.
  const limit_clause = limit !== undefined ? " LIMIT ?" : "";
  if (limit !== undefined) args.push(limit);

  if (!count && !names) {
    // ROW_NUMBER() over the `(stream, version)` unique index, since SQLite
    // lacks PG's `DISTINCT ON`.
    const ends = async (order: "ASC" | "DESC") => {
      const { rows } = await exec({
        sql: `SELECT * FROM (
            SELECT e.id, e.stream, e.version, e.name, e.data, e.created, e.meta,
              ROW_NUMBER() OVER (PARTITION BY e.stream ORDER BY e.version ${order}) AS rn
            FROM ${from}
          ) WHERE rn = 1 ORDER BY stream${limit_clause}`,
        args,
      });
      return rows.map((row) => to_committed<E>(row));
    };
    const [heads, tails] = await Promise.all([
      ends("DESC"),
      tail ? ends("ASC") : undefined,
    ]);
    const tail_of = new Map(tails?.map((row) => [row.stream, row]));
    return new Map(
      heads.map((head) => [
        head.stream,
        tail ? { head, tail: tail_of.get(head.stream) } : { head },
      ])
    );
  }

  // One CTE scan gives counts, the name map, heads and tails together.
  const tail_cte = tail
    ? `, tails AS (
          SELECT * FROM (
            SELECT *, ROW_NUMBER() OVER (PARTITION BY stream ORDER BY version ASC) AS rn FROM ef
          ) WHERE rn = 1
        )`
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
               SUM(n) AS cnt,
               json_group_object(name, n) AS names
        FROM (
          SELECT stream, name, COUNT(*) AS n
          FROM ef
          GROUP BY stream, name
        )
        GROUP BY stream
      ),
      heads AS (
        SELECT * FROM (
          SELECT *, ROW_NUMBER() OVER (PARTITION BY stream ORDER BY version DESC) AS rn FROM ef
        ) WHERE rn = 1
        ORDER BY stream${limit_clause}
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
    `;

  // Keyset pagination: the `heads` CTE is ordered by stream and
  // capped with LIMIT (when set); the final SELECT re-asserts stream
  // order so the returned Map's key order is the next cursor. The LIMIT
  // arg binds last when present (unbounded otherwise).
  const res = await exec({ sql, args });

  const out = new Map<string, StreamStats<E>>();
  for (const row of res.rows) {
    const r = row as unknown as Record<string, unknown>;
    const stats: {
      head: Committed<E, keyof E>;
      tail?: Committed<E, keyof E>;
      count?: number;
      names?: Record<string, number>;
    } = {
      head: to_committed<E>(r),
    };
    if (tail && r.t_id !== null && r.t_id !== undefined) {
      stats.tail = to_committed<E>(r, "t_");
    }
    if (count) stats.count = Number(r.agg_count);
    // `agg_names` is non-null when this row exists: heads and agg are
    // both built from the same `ef` CTE, so any stream in heads has
    // at least one matching event and `json_group_object` returns a
    // JSON string (never null) for that group.
    if (names) stats.names = JSON.parse(r.agg_names as string);
    out.set(r.stream as string, stats as StreamStats<E>);
  }
  return out;
}
