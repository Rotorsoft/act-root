import {
  type Client,
  createClient,
  type InStatement,
  type Transaction,
} from "@libsql/client";
import type {
  Append,
  BlockedLease,
  Committed,
  EventMeta,
  Lease,
  Query,
  QueryStatsOptions,
  QueryStreams,
  QueryStreamsResult,
  Schemas,
  Store,
  StreamFilter,
  StreamPosition,
  StreamStats,
  SubscribeInput,
  SubscribeResult,
} from "@rotorsoft/act";
import { ConcurrencyError, StoreError } from "@rotorsoft/act";
import {
  checkAppends,
  checkVersion,
  concurrencyError,
  isStreamName,
  seedEvent,
  splitFrontiers,
} from "@rotorsoft/act/adapter";
import { DEFAULT_QUERY_STREAMS_LIMIT } from "@rotorsoft/act/types";
import { decrypt, encrypt, makeKeyring } from "@rotorsoft/act-crypto";
import { event_query, filter_clause, stream_stats } from "./queries.js";
import { drop_tables, seed_tables } from "./schema.js";
import { stream_glob } from "./stream-glob.js";
import type { SqliteConfig } from "./types.js";
import {
  is_unique_violation,
  parse_json,
  QUERY_PAGE_SIZE,
  resolve_url,
  to_committed,
} from "./utils.js";

/**
 * SQLite event store adapter for [@rotorsoft/act](https://www.npmjs.com/package/@rotorsoft/act).
 *
 * Provides persistent event storage using SQLite via `@libsql/client`.
 * All write operations use transactions for ACID guarantees.
 *
 * SQLite is a single-writer store. The store runs its statements and
 * transactions one at a time on its one connection, so concurrent calls
 * from one process wait their turn. A second connection to the same file
 * (another process, another `SqliteStore`) still fails with `SQLITE_BUSY`,
 * so it does not support competing consumers the way PostgreSQL's
 * `FOR UPDATE SKIP LOCKED` does (the TCK leaves `concurrent_claim` off for
 * this reason). The intended model is one store, and one drain worker, per
 * database file.
 *
 * **`Store.notify` is intentionally not implemented.** The notify hook is
 * a cross-process wake-up signal that lets a horizontally-scaled Act
 * deployment wake `settle()` immediately on remote commits. SQLite is
 * single-node by design — there is no remote writer to be notified of —
 * so the {@link Act} orchestrator falls back to the existing
 * debounce/poll path, which is correct for this topology.
 *
 * @example
 * ```typescript
 * import { store } from "@rotorsoft/act";
 * import { SqliteStore } from "@rotorsoft/act-sqlite";
 *
 * store(new SqliteStore({ url: "file:myapp.db" }));
 * await store().seed();
 * ```
 */
export class SqliteStore implements Store {
  private client: Client;
  // A stream's key, kept as `pii_encryption` says.
  private readonly _pii_key:
    | ((stream: string) => Promise<Buffer | undefined>)
    | undefined;

  constructor(config: SqliteConfig) {
    this.client = createClient({
      url: resolve_url(config?.url),
      authToken: config.authToken,
    });
    this._pii_key = config.pii_encryption
      ? makeKeyring(config.pii_encryption)
      : undefined;
  }

  // Write-side pii encoder: encrypts when `pii_encryption` is configured,
  // stringifies for the TEXT column either way. `null` passes through so
  // `forget_pii` semantics survive intact (the row format skips the
  // column entirely on a `NULL` write).
  private async _stringify_pii_for_write(
    stream: string,
    pii: Readonly<Record<string, unknown>> | null | undefined
  ): Promise<string | null> {
    if (pii == null) return null;
    if (!this._pii_key) return JSON.stringify(pii);
    const key = await this._pii_key(stream);
    if (!key)
      throw new Error(
        `"${stream}" has no encryption key, so its sensitive data can't be written`
      );
    return JSON.stringify(await encrypt(pii, async () => key));
  }

  // Read-side pii decoder: parses the TEXT column, and when
  // `pii_encryption` is configured, transparently decrypts any value
  // that came back as a JSON string. Plaintext writes deserialize to
  // objects and pass through — which is what makes mixed-data
  // rollouts (some pre-encryption rows, some post-) read cleanly. A
  // deleted key reads as `null`, as `forget_pii` leaves it.
  private async _parse_pii_from_read(
    stream: string,
    raw: unknown
  ): Promise<Record<string, unknown> | null> {
    if (raw == null) return null;
    // The framework revives dates from the declared schema, so the store
    // returns exactly what it stored, plaintext or decrypted alike.
    const parsed = parse_json(raw as string);
    if (this._pii_key && typeof parsed === "string") {
      const key = await this._pii_key(stream);
      if (!key) return null;
      return (await decrypt(parsed, async () => key)) as Record<
        string,
        unknown
      >;
    }
    return parsed as Record<string, unknown>;
  }

  async seed() {
    await seed_tables((stmt) => this._exec(stmt));
  }

  async drop() {
    await drop_tables((stmt) => this._exec(stmt));
  }

  // One connection serves the whole store, and it can't run a statement
  // while a write transaction is open on it: a second one fails at once
  // (`TRANSACTION_ACTIVE` in memory, `SQLITE_BUSY` on a file) instead of
  // waiting. So every statement and every transaction takes its turn here.
  // A turn covers only the database work, so a `query` callback that writes to
  // the store can't wait on itself. `restore` is the exception: its driver runs
  // inside the turn, because the whole restore is one transaction.
  private _turn: Promise<unknown> = Promise.resolve();
  private _serial<T>(work: () => Promise<T>): Promise<T> {
    const run = this._turn.then(work);
    this._turn = run.catch(() => undefined);
    return run;
  }

  // One statement, in its turn.
  private _exec(stmt: InStatement) {
    return this._serial(() => this.client.execute(stmt));
  }

  // Opens a write transaction: a BEGIN that fails is a {@link StoreError} too.
  private _begin(operation: string) {
    return this.client.transaction("write").catch((e: unknown) => {
      throw new StoreError(operation, { cause: e });
    });
  }

  // One write transaction, in its turn: any failure rolls back and throws a {@link StoreError} naming the operation.
  private _tx<T>(
    operation: string,
    work: (tx: Transaction) => Promise<T>
  ): Promise<T> {
    return this._serial(async () => {
      const tx = await this._begin(operation);
      try {
        const result = await work(tx);
        await tx.commit();
        return result;
      } catch (e) {
        await tx.rollback();
        throw new StoreError(operation, { cause: e });
      }
    });
  }

  async dispose() {
    await this._serial(async () => this.client.close());
  }

  // --- commit: one transaction across every append ---
  async commit<E extends Schemas>(
    appends: readonly Append<E>[],
    meta: EventMeta
  ): Promise<Committed<E, keyof E>[]> {
    checkAppends(appends);
    if (!appends.length) return [];
    return this._serial(async () => {
      const tx = await this._begin("commit");
      // The append being inserted and its head, so the catch can name the
      // stream a (stream, version) unique collision hit.
      let appending = appends[0];
      let head = -1;
      try {
        // Every head is read and checked before anything is inserted.
        const heads = new Map<string, number>();
        for (const append of appends) {
          const row = await tx.execute({
            sql: "SELECT COALESCE(MAX(version), -1) as v FROM events WHERE stream = ?",
            args: [append.stream],
          });
          const current = Number(row.rows[0].v);
          checkVersion(append, current);
          heads.set(append.stream, current);
        }

        const now = new Date().toISOString();
        const committed: Committed<E, keyof E>[] = [];
        for (const append of appends) {
          appending = append;
          head = heads.get(append.stream)!;
          let version = head + 1;
          for (const { name, data, pii } of append.msgs) {
            const pii_for_write = await this._stringify_pii_for_write(
              append.stream,
              pii
            );
            const result = await tx.execute({
              sql: "INSERT INTO events (stream, version, name, data, meta, created, pii) VALUES (?, ?, ?, ?, ?, ?, ?)",
              args: [
                append.stream,
                version,
                name as string,
                JSON.stringify(data),
                JSON.stringify(meta),
                now,
                pii_for_write,
              ],
            });
            committed.push({
              id: Number(result.lastInsertRowid),
              stream: append.stream,
              version,
              created: new Date(now),
              name,
              data,
              meta,
              ...(pii == null ? {} : { pii }),
            });
            version++;
          }
        }

        await tx.commit();
        return committed;
      } catch (e) {
        await tx.rollback();
        // Map the (stream, version) unique collision to
        // ConcurrencyError — the same signal PG raises from 23505 — so a
        // caller retries on the framework contract, not a raw libsql error.
        // This is the race where the version probe passed but a concurrent
        // INSERT (a second store on the same file, tooling, the act CLI)
        // beat this one to the row. Every other driver error is wrapped in
        // StoreError('commit') for parity with the adapter's other methods.
        if (e instanceof ConcurrencyError) throw e;
        if (is_unique_violation(e)) throw concurrencyError(appending, head);
        throw new StoreError("commit", { cause: e });
      }
    });
  }

  // --- query: read-only, no transaction needed ---
  async query<E extends Schemas>(
    callback: (event: Committed<E, keyof E>) => void,
    query?: Query
  ): Promise<number> {
    // Reads in pages of QUERY_PAGE_SIZE, so the client holds one page at a
    // time however long the result. Each page resumes past the last id read,
    // and the pages after the first stop at the head read before any callback
    // runs, so rows committed during the read (the callback's own included)
    // never extend it.
    let count = 0;
    let remaining = query?.limit || Number.POSITIVE_INFINITY;
    let page: Query = { ...query, limit: Math.min(QUERY_PAGE_SIZE, remaining) };
    let head: number | undefined;
    while (true) {
      const { rows } = await this._exec(event_query(page, head));
      const more = rows.length === page.limit && remaining > rows.length;
      if (more && head === undefined) {
        const { rows: max } = await this._exec(
          "SELECT max(id) AS head FROM events"
        );
        head = Number(max[0].head);
      }
      for (const row of rows) {
        // The caller declined the payload, so never decrypt it — an unreadable
        // row cannot fail a read that did not ask for it. `null` rather than
        // the stored ciphertext: `pii_gate` treats any non-null `pii` as
        // discloseable and would merge base64 into `data`.
        const pii_value =
          query?.with_pii === false
            ? null
            : await this._parse_pii_from_read(row.stream as string, row.pii);
        await Promise.resolve(
          callback({
            ...to_committed<E>(row as unknown as Record<string, unknown>),
            pii: pii_value,
          })
        );
      }
      count += rows.length;
      remaining -= rows.length;
      if (!more) return count;
      const cursor = Number(rows[rows.length - 1].id);
      page = {
        ...page,
        ...(query?.backward ? { before: cursor } : { after: cursor }),
        limit: Math.min(QUERY_PAGE_SIZE, remaining),
      };
    }
  }

  // --- subscribe: idempotent INSERT OR IGNORE (= PG ON CONFLICT DO NOTHING)
  //     plus a UPDATE pass to keep the *max* priority across reactions
  //     targeting the same stream. Operator overrides go
  //     through `prioritize()` instead.
  async subscribe(
    streams: SubscribeInput[],
    correlated_at?: number,
    correlator?: { key: string; by: string; millis: number }
  ): Promise<SubscribeResult> {
    // Fail loud at registration for a claim source this adapter cannot
    // match: libsql has no `REGEXP`, and the portable GLOB grammar cannot
    // express alternation/grouping. A pattern source outside the portable
    // subset (e.g. `^(A|B)$`) would otherwise silently never claim its
    // stream, so `stream_glob` throws `ValidationError` here —
    // pointing operators to InMemory/PG for full regex claim sources —
    // before any row is written. Literal sources skip the check entirely.
    for (const { stream, source } of streams) {
      if (source !== undefined && !isStreamName(source, stream))
        stream_glob(source);
    }
    return this._tx("subscribe", async (tx) => {
      let subscribed = 0;
      for (const {
        stream,
        source,
        priority = 0,
        lane = "default",
        correlated_at,
      } of streams) {
        const inserted = await tx.execute({
          sql: "INSERT OR IGNORE INTO streams (stream, source, priority, lane, retry) VALUES (?, ?, ?, ?, -1)",
          args: [stream, source ?? null, priority, lane],
        });
        if (inserted.rowsAffected > 0) {
          subscribed++;
        } else {
          // `WHERE priority < ?` is the whole max rule, for every value on
          // the number line, negatives included: a restart's re-subscribe
          // raises an operator's `prioritize(-5)` back to the declared
          // priority.
          await tx.execute({
            sql: "UPDATE streams SET priority = ? WHERE stream = ? AND priority < ?",
            args: [priority, stream, priority],
          });
          // The lane rides the priority max. `priority <=
          // ?` reads the row after the merge above, which is the same test
          // as "at or above the stored priority" — the merge only fires when
          // the incoming value is higher. A subscribe below the stored
          // priority leaves the lane alone, so a caller that has forgotten
          // what a stream carries cannot re-lane it from underneath the
          // highest-priority reaction that owns it.
          await tx.execute({
            sql: "UPDATE streams SET lane = ? WHERE stream = ? AND lane <> ? AND priority <= ?",
            args: [lane, stream, lane, priority],
          });
        }
        // The work mark never regresses. `WHERE correlated_at IS
        // NULL OR correlated_at < ?` is the whole rule: the NULL arm is first
        // mark (a comparison against NULL is unknown, so the predicate alone
        // would skip it), and it holds for every value including zero and
        // negatives. Written here rather than in the INSERT above so an
        // unmarked subscribe never names the column — a table that predates
        // it, and that `seed()` has not migrated, keeps working.
        if (correlated_at !== undefined)
          await tx.execute({
            sql: "UPDATE streams SET correlated_at = ? WHERE stream = ? AND (correlated_at IS NULL OR correlated_at < ?)",
            args: [correlated_at, stream, correlated_at],
          });
      }
      const wm = await tx.execute(
        "SELECT COALESCE(MAX(at), -1) as w FROM streams"
      );
      // The correlate checkpoint is written by its own producer, in the call
      // correlate already makes. MAX keeps it monotonic.
      // With a correlator the position and the lease are per-key,
      // both in one conditional upsert: a read then a write would let two
      // workers that both saw an expired lease believe they hold it, which is
      // the duplication the lease removes. A key with no row yet seeds from
      // the shared row, so an upgrade does not re-read history.
      let correlating: boolean | undefined;
      if (correlator) {
        const now = Date.now();
        const taken = await tx.execute({
          sql: `INSERT INTO correlated (key, at, leased_by, leased_until)
                SELECT ?,
                       MAX(COALESCE(?, -1),
                           COALESCE((SELECT at FROM correlated WHERE key = ''), -1)),
                       ?, ?
                ON CONFLICT (key) DO UPDATE
                   SET at = MAX(correlated.at, COALESCE(?, -1)),
                       leased_by = excluded.leased_by,
                       leased_until = excluded.leased_until
                 WHERE correlated.leased_until IS NULL
                    OR correlated.leased_until < ?
                    OR correlated.leased_by = excluded.leased_by`,
          args: [
            correlator.key,
            correlated_at ?? null,
            correlator.by,
            // `millis <= 0` releases outright rather than setting an expiry a
            // hair in the future, which would still refuse a successor asking
            // in the same instant.
            correlator.millis > 0 ? now + correlator.millis : null,
            correlated_at ?? null,
            now,
          ],
        });
        correlating = taken.rowsAffected > 0;
        // Losing the race must still advance the checkpoint this worker
        // already read past, or its marks and its position disagree.
        if (!correlating && correlated_at !== undefined)
          await tx.execute({
            sql: "UPDATE correlated SET at = MAX(at, ?) WHERE key = ?",
            args: [correlated_at, correlator.key],
          });
      }
      // The shared row tracks how far *any* correlator has read: the floor
      // a brand-new key inherits, and what a caller reading without a
      // correlator still sees.
      if (correlated_at !== undefined)
        await tx.execute({
          sql: "UPDATE correlated SET at = MAX(at, ?) WHERE key = ''",
          args: [correlated_at],
        });
      // Watermark and checkpoint together — correlate needs both.
      const cp = await tx.execute({
        sql: "SELECT at FROM correlated WHERE key = ?",
        args: [correlator?.key ?? ""],
      });
      return {
        subscribed,
        watermark: Number(wm.rows[0].w),
        // `seed()` always inserts the shared row, and a correlator's row is
        // created by the upsert above — or already existed, which is why the
        // lease was refused. Either way this read cannot come back empty, so
        // there is no defensive fallback to leave untested.
        correlated_at: Number(cp.rows[0].at),
        ...(correlating === undefined ? {} : { correlating }),
      };
    });
  }

  // --- claim: write transaction. Single-writer: concurrent claims from
  //     separate connections raise SQLITE_BUSY, so this assumes one drain
  //     worker per database file (see class doc; TCK `concurrent_claim` off).
  async claim(
    lagging: number,
    leading: number,
    by: string,
    millis: number,
    lane?: string
  ) {
    return this._tx("claim", async (tx) => {
      const now = new Date().toISOString();

      const lane_clause = lane !== undefined ? " AND lane = ?" : "";
      // Eligibility is a pure subscription-table predicate. `claim`
      // does not read the events table at all: correlate records the highest
      // event id that resolves to a target, and `at < correlated_at` is the
      // whole question, answered by the partial index built for it.
      //
      // A row with no mark is not claimable, by definition: NULL
      // means the row has never been correlated, not that it has no work.
      // An install upgrading from before the column needs one correlate pass
      // from a rewound checkpoint — see the runbook in
      // docs/docs/guides/production-checklist.md.
      // Three bounded reads, unioned, so the scan is O(lease budget)
      // rather than O(streams with work): the priority frontier, the
      // fairness reserve's pure-watermark order, and the leading frontier.
      // Their union is a superset of every row the split below can pick —
      // the fairness reserve needs at most `lagging` rows by `at ASC`, since
      // in the worst case every priority pick is also a lowest-watermark one.
      const elig = `blocked = 0 AND (leased_until IS NULL OR leased_until <= ?)
                AND (deferred_at IS NULL OR deferred_at <= ?)${lane_clause}
                AND at < correlated_at`;
      const cols = "stream, source, at, priority, lane";
      const where_args = lane !== undefined ? [now, now, lane] : [now, now];
      const result = await tx.execute({
        sql: `SELECT ${cols} FROM (SELECT ${cols} FROM streams WHERE ${elig}
                ORDER BY priority DESC, at ASC LIMIT ?)
              UNION
              SELECT ${cols} FROM (SELECT ${cols} FROM streams WHERE ${elig}
                ORDER BY at ASC LIMIT ?)
              UNION
              SELECT ${cols} FROM (SELECT ${cols} FROM streams WHERE ${elig}
                ORDER BY at DESC LIMIT ?)`,
        args: [
          ...where_args,
          lagging,
          ...where_args,
          lagging,
          ...where_args,
          leading,
        ],
      });

      // UNION returns rows in an order of its own, and the split keeps the
      // order of rows that tie: on one watermark, the higher priority first.
      const candidates = result.rows
        .map((row) => ({
          stream: row.stream as string,
          source: (row.source as string | null) ?? undefined,
          at: Number(row.at),
          priority: Number(row.priority),
          lane: row.lane as string,
        }))
        .sort((a, b) => b.priority - a.priority || a.at - b.at);

      const leases: Lease[] = [];
      const until = new Date(Date.now() + millis).toISOString();
      for (const { row, lagging: is_lagging } of splitFrontiers(
        candidates,
        lagging,
        leading
      )) {
        const updated = await tx.execute({
          sql: "UPDATE streams SET leased_by = ?, leased_until = ?, retry = retry + 1 WHERE stream = ? RETURNING retry",
          args: [by, until, row.stream],
        });
        leases.push({
          stream: row.stream,
          source: row.source,
          at: row.at,
          by,
          retry: Number(updated.rows[0].retry),
          lagging: is_lagging,
          lane: row.lane,
        });
      }

      return leases;
    });
  }

  // --- ack: transaction + ownership check (= PG WHERE leased_by) ---
  async ack(leases: Lease[]) {
    return this._tx("ack", async (tx) => {
      // The whole batch finalizes in one transaction, so acks and defer
      // schedules land all-or-nothing per the Store.ack contract. Every
      // entry advances the watermark to its `at` (the last event handled
      // this cycle); an entry without `due` also clears retry + schedule,
      // while an entry with `due` additionally sets the schedule and the
      // entry's own `retry` — advance and defer are independent legs,
      // so a partial-progress defer keeps the handled prefix. The
      // bound schedule doubles as the ack-vs-defer discriminator — NULL
      // means ack. An explicit defer passes retry -1 (not a failure); a
      // backoff retry passes the climbing counter so the budget keeps
      // accruing across windows. Only acked entries are returned.
      const result: Lease[] = [];
      for (const l of leases) {
        const due = l.due !== undefined ? new Date(l.due).toISOString() : null;
        const r = await tx.execute({
          // RETURNING the post-ack `retry`/`source`/`lane` from the row so the
          // returned lease reflects the authoritative state, not the caller's
          // pre-ack echo. A non-due ack sets `retry = -1`; pushing the
          // input lease verbatim leaked the claim-incremented value and
          // diverged from PG (RETURNING s.retry) and InMemory (which return the
          // reset -1). `at`/`by`/`lagging` still come from the input lease,
          // matching both other adapters.
          sql: `UPDATE streams
                SET at = ?,
                    deferred_at = ?,
                    leased_by = NULL, leased_until = NULL,
                    retry = CASE WHEN ? IS NULL THEN -1 ELSE ? END
                WHERE stream = ? AND leased_by = ?
                RETURNING source, retry, lane`,
          args: [l.at, due, due, l.retry, l.stream, l.by],
        });
        if (due === null && r.rows.length > 0) {
          const row = r.rows[0];
          result.push({
            stream: l.stream,
            source: (row.source as string | null) ?? undefined,
            at: l.at,
            by: l.by,
            retry: Number(row.retry),
            lagging: l.lagging,
            lane: row.lane as string,
          });
        }
      }
      return result;
    });
  }

  // --- block: transaction + ownership + idempotent (= PG) ---
  async block(leases: BlockedLease[]) {
    return this._tx("block", async (tx) => {
      const result: BlockedLease[] = [];
      for (const l of leases) {
        const r = await tx.execute({
          // RETURNING the post-block row so the returned lease reflects the
          // authoritative state, not the caller's echo (the `block` twin of the
          // same fix). A block leaves the watermark alone — the failing
          // event must be retried, not skipped — but `run_drain_cycle` hands
          // us a lease whose `at` was fast-forwarded to the fetch ceiling, so
          // pushing the input verbatim reported a position the row never
          // held. `by`/`error`/`lagging` still come from the input lease,
          // matching PG (`RETURNING s.stream, s.source, s.at, i.by, ...`).
          sql: `UPDATE streams SET blocked = 1, error = ?, deferred_at = NULL
                WHERE stream = ? AND leased_by = ? AND blocked = 0
                RETURNING source, at, retry, lane`,
          args: [l.error, l.stream, l.by],
        });
        if (r.rows.length > 0) {
          const row = r.rows[0];
          result.push({
            stream: l.stream,
            source: (row.source as string | null) ?? undefined,
            at: Number(row.at),
            by: l.by,
            retry: Number(row.retry),
            error: l.error,
            lagging: l.lagging,
            lane: row.lane as string,
          });
        }
      }
      return result;
    });
  }

  // --- defer: hold streams out of claim until deferred_at ---
  // Persisted as an ISO string (like leased_until) so claim's
  // `deferred_at <= now` comparison is a lexicographic string compare.
  // Cleared by ack/block/reset/unblock. See {@link Store.defer}.
  async defer(input: string[] | StreamFilter, deferred_at: number) {
    const at_iso = new Date(deferred_at).toISOString();
    return this._update("defer", input, "SET deferred_at = ?, retry = -1", [
      at_iso,
    ]);
  }

  // Runs `UPDATE streams <set>` on the streams named by `input`, in one
  // write transaction (`_tx`) that rolls back on failure. An explicit list is
  // de-duplicated, so a repeated name counts once (matching PG's set-based
  // `stream = ANY(...)`), and updated one name per statement, so a long list
  // never meets SQLite's bound-parameter limit. `set` and `where` bind
  // `params` in order; libSQL `?` placeholders are positional and can't be
  // reused, so a value used twice is passed twice.
  //
  // @returns Count of rows updated.
  private _update(
    operation: string,
    input: string[] | StreamFilter,
    set: string,
    params: unknown[] = [],
    where?: string
  ): Promise<number> {
    const selections = Array.isArray(input)
      ? [...new Set(input)].map((stream) => ({
          clause: "stream = ?",
          args: [stream] as unknown[],
        }))
      : [filter_clause(input)];
    return this._tx(operation, async (tx) => {
      let count = 0;
      for (const { clause, args } of selections) {
        const r = await tx.execute({
          sql: `UPDATE streams ${set} WHERE ${where ? `${where} AND ` : ""}${clause}`,
          args: [...params, ...args] as any[],
        });
        count += r.rowsAffected;
      }
      return count;
    });
  }

  // --- reset: transactional, accepts names or filter ---
  reset(input: string[] | StreamFilter) {
    return this._update(
      "reset",
      input,
      `SET at = -1, retry = -1, blocked = 0, error = '',
           leased_by = NULL, leased_until = NULL, deferred_at = NULL`
    );
  }

  // --- unblock: clear blocked + retry + lease without touching watermark ---
  // `retry = -1` so claim's post-bump returns retry=0 (first attempt),
  // matching the InMemoryStore convention. Always restricted to blocked
  // rows, whatever the filter says: there is no use case for "unblock
  // unblocked streams."
  unblock(input: string[] | StreamFilter) {
    return this._update(
      "unblock",
      Array.isArray(input) ? input : { ...input, blocked: undefined },
      `SET retry = -1, blocked = 0, error = '',
           leased_by = NULL, leased_until = NULL, deferred_at = NULL`,
      [],
      "blocked = 1"
    );
  }

  // --- query_streams: read-only introspection with filters ---
  async query_streams(
    callback: (position: StreamPosition) => void,
    query?: QueryStreams
  ): Promise<QueryStreamsResult> {
    const limit = query?.limit ?? DEFAULT_QUERY_STREAMS_LIMIT;
    const { clause, args } = filter_clause(query ?? {});
    let sql = `SELECT stream, source, at, retry, blocked, error, leased_by, leased_until, priority, lane, deferred_at, correlated_at FROM streams WHERE ${clause}`;
    if (query?.after !== undefined) {
      sql += " AND stream > ?";
      args.push(query.after);
    }
    sql += " ORDER BY stream LIMIT ?";
    args.push(limit);

    const [streamsResult, maxResult] = await Promise.all([
      this._exec({ sql, args: args as any[] }),
      this._exec("SELECT COALESCE(MAX(id), -1) AS m FROM events"),
    ]);

    let count = 0;
    for (const row of streamsResult.rows) {
      const leased_until = row.leased_until as string | null;
      // Persisted as an ISO string (like leased_until); surface as ms since
      // epoch so the cold-start re-seed re-arms at the due-time.
      const deferred_at = row.deferred_at as string | null;
      // NULL means "no mark yet" — unknown, not "no work".
      const correlated_at = row.correlated_at as number | null;
      callback({
        stream: row.stream as string,
        source: (row.source as string | null) ?? undefined,
        at: Number(row.at),
        retry: Number(row.retry),
        blocked: Number(row.blocked) === 1,
        error: row.error as string,
        priority: Number(row.priority),
        leased_by: (row.leased_by as string | null) ?? undefined,
        leased_until: leased_until ? new Date(leased_until) : undefined,
        lane: row.lane as string,
        deferred_at: deferred_at ? new Date(deferred_at).getTime() : undefined,
        correlated_at: correlated_at ?? undefined,
      });
      count++;
    }

    return { maxEventId: Number(maxResult.rows[0].m), count };
  }

  async query_stats<E extends Schemas>(
    input: string[] | Pick<StreamFilter, "stream" | "stream_exact">,
    options?: QueryStatsOptions<E>
  ): Promise<Map<string, StreamStats<E>>> {
    return stream_stats((stmt) => this._exec(stmt), input, options);
  }

  // --- prioritize: bulk priority update with filter ---
  prioritize(filter: StreamFilter, priority: number): Promise<number> {
    return this._update(
      "prioritize",
      filter,
      "SET priority = ?",
      [priority, priority],
      "priority <> ?"
    );
  }

  // --- truncate: transactional delete + seed ---
  // Windowed targets (`before` set) prune the prefix below the closest safe
  // `__snapshot__` instead — no seed, subscriptions untouched, no-op when no
  // snapshot qualifies.
  async truncate(
    targets: Array<{
      stream: string;
      snapshot?: Record<string, unknown>;
      meta?: EventMeta;
      before?: Date;
      max_id?: number;
    }>
  ) {
    const result = new Map<
      string,
      {
        deleted: number;
        committed: Committed<Schemas, keyof Schemas>;
        before?: Date;
      }
    >();

    await this._tx("truncate", async (tx) => {
      for (const { stream, before, max_id } of targets) {
        if (before === undefined) continue;
        // Closest safe boundary: latest snapshot older than the cutoff
        // and at/below the consumer watermark cap. ISO-8601 strings
        // compare lexicographically, so `created < ?` works on the text
        // column. No qualifying snapshot → no-op, absent from the result.
        const snap_row = await tx.execute({
          sql: `SELECT id, stream, version, name, data, meta, created
                FROM events
                WHERE stream = ? AND name = '__snapshot__' AND created < ?
                  AND (? IS NULL OR id <= ?)
                ORDER BY id DESC LIMIT 1`,
          args: [stream, before.toISOString(), max_id ?? null, max_id ?? null],
        });
        if (!snap_row.rows.length) continue;
        const row = snap_row.rows[0];
        const boundary_id = Number(row.id);
        const del = await tx.execute({
          sql: "DELETE FROM events WHERE stream = ? AND id < ?",
          args: [stream, boundary_id],
        });
        result.set(stream, {
          deleted: del.rowsAffected,
          committed: to_committed<Schemas>(
            row as unknown as Record<string, unknown>
          ),
          before,
        });
      }
      for (const { stream, snapshot, meta, before } of targets) {
        if (before !== undefined) continue;
        const count_row = await tx.execute({
          sql: "SELECT COUNT(*) as c FROM events WHERE stream = ?",
          args: [stream],
        });
        const deleted = Number(count_row.rows[0].c);
        await tx.execute({
          sql: "DELETE FROM events WHERE stream = ?",
          args: [stream],
        });
        // Subscriptions are deliberately untouched, for restart *and* retire
        // targets alike — see the note in truncate's contract. A tombstoned
        // stream's subscription is inert, and reaping it is the operator's
        // maintenance (the production checklist's statements).

        const seed = seedEvent(snapshot, meta);
        const now = new Date().toISOString();
        const ins = await tx.execute({
          sql: "INSERT INTO events (stream, version, name, data, meta, created) VALUES (?, 0, ?, ?, ?, ?)",
          args: [
            stream,
            seed.name,
            JSON.stringify(seed.data),
            JSON.stringify(seed.meta),
            now,
          ],
        });

        result.set(stream, {
          deleted,
          committed: {
            id: Number(ins.lastInsertRowid),
            stream,
            version: 0,
            created: new Date(now),
            ...seed,
          },
        });
      }
    });

    return result;
  }

  /**
   * Atomically wipe-and-rebuild the store inside a single libsql
   * `write` transaction.
   *
   * On any throw inside the driver the transaction rolls back and the
   * store is byte-for-byte unchanged. `DELETE FROM events` + `DELETE
   * FROM streams` wipe both tables; `DELETE FROM sqlite_sequence
   * WHERE name = 'events'` resets the autoincrement counter so the
   * new sequence is dense from 1. `created` is preserved verbatim
   * from the source.
   */
  // The driver runs inside this store's turn, so it must read from another
  // store: a call on this one would wait for the restore to end, forever.
  async restore(
    driver: (
      callback: (event: Committed<Schemas, keyof Schemas>) => Promise<number>
    ) => Promise<void>
  ): Promise<void> {
    return this._serial(async () => {
      const tx = await this._begin("restore");
      try {
        await tx.execute("DELETE FROM events");
        await tx.execute("DELETE FROM streams");
        // The restored log is renumbered from 1, so every correlate checkpoint
        // (an event id) starts over in the same transaction, or correlate
        // would resume above the restored events and never resolve their
        // reactions. Correlator leases are kept.
        await tx.execute("UPDATE correlated SET at = -1");
        // Reset the autoincrement counter so the new sequence is dense
        // from 1. `DELETE FROM sqlite_sequence WHERE name = '?'` is the
        // canonical SQLite reset; safe even if the row doesn't exist.
        await tx.execute("DELETE FROM sqlite_sequence WHERE name = 'events'");
        await driver(async (event) => {
          const pii_for_write = await this._stringify_pii_for_write(
            event.stream,
            event.pii
          );
          const ins = await tx.execute({
            sql: "INSERT INTO events (stream, version, name, data, meta, created, pii) VALUES (?, ?, ?, ?, ?, ?, ?)",
            args: [
              event.stream,
              event.version,
              event.name,
              JSON.stringify(event.data),
              JSON.stringify(event.meta),
              event.created.toISOString(),
              pii_for_write,
            ],
          });
          return Number(ins.lastInsertRowid);
        });
        await tx.commit();
      } catch (error) {
        await tx.rollback();
        throw error;
      }
    });
  }

  /**
   * Wipe the sensitive-data payload for every event on the stream — the
   * physical-erasure side of the sensitive-data epic. Sets
   * `events.pii` to `NULL` for the stream's events; `events.data` and
   * the rest of the row are never touched.
   *
   * Single `UPDATE` under SQLite's writer lock, bounded by events-per-
   * stream. Idempotent — the `pii IS NOT NULL` predicate filters out
   * already-wiped rows so a second call returns `0`.
   *
   * SQLite doesn't auto-reclaim space; freed pages stay in the file
   * until an operator-scheduled `PRAGMA incremental_vacuum` or a full
   * `VACUUM`. The production checklist documents the cadence.
   *
   * @param stream Target stream
   * @returns Count of events whose `pii` was set to `NULL`
   */
  async forget_pii(stream: string): Promise<number> {
    const r = await this._exec({
      sql: "UPDATE events SET pii = NULL WHERE stream = ? AND pii IS NOT NULL",
      args: [stream],
    });
    return r.rowsAffected ?? 0;
  }
}
