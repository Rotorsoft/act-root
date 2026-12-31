import { randomUUID } from "node:crypto";
import { EventEmitter, on } from "node:events";
import { readFile, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import {
  act,
  type Committed,
  CsvFile,
  type EventMigration,
  type EventSink,
  InMemoryStore,
  type Query,
  type ScanResult,
  type Schemas,
  type Store,
  type StreamPosition,
  TOMBSTONE_EVENT,
} from "@rotorsoft/act";
import { PostgresStore } from "@rotorsoft/act-pg";
import { SqliteStore } from "@rotorsoft/act-sqlite";
import { initTRPC } from "@trpc/server";
import { z } from "zod";
import { isCell, readCells, readTenants } from "./cells.js";
import { readCorrelators } from "./correlators.js";
import { browseDirectory } from "./discovery/browse.js";
import {
  PG_PORT_RANGE_END,
  PG_PORT_RANGE_START,
  runDiscovery,
} from "./discovery/index.js";
import { mutationOriginAllowed } from "./security.js";

/**
 * Request context. HTTP requests carry the `Origin` header and
 * the CORS allowlist so the mutation guard can refuse cross-site,
 * origin-less writes. In-process callers (`createCaller({})` in tests,
 * trusted server-side code) leave `viaHttp` false and skip the guard.
 */
export type InspectorContext = {
  viaHttp?: boolean;
  origin?: string;
  corsAllowlist?: string;
};

const t = initTRPC.context<InspectorContext>().create();

/**
 * Mutation procedure with the CORS origin guard. Every
 * mutating tRPC procedure builds on this so an origin-less cross-site
 * request can't reach a write. In-process callers (no `viaHttp`) pass
 * straight through — the guard only applies to real HTTP requests.
 */
const mutationProcedure = t.procedure.use(async ({ ctx, next }) => {
  if (ctx.viaHttp && !mutationOriginAllowed(ctx.origin, ctx.corsAllowlist))
    throw new Error(
      "Origin-less or cross-site mutation rejected. Set CORS_ORIGIN to allowlist your client."
    );
  return next();
});

/**
 * Write-mutation gate. Procedures that change a store (`prioritize`,
 * `unblock`, `reset`, and a `transfer` into a persistent target) refuse to
 * run unless the operator opts in with `ACT_INSPECTOR_WRITE=1`.
 *
 * Default off keeps the inspector safe to point at production from a
 * laptop. A misclick in the dashboard can no longer reorder live
 * priorities unless an operator has consciously set the env var.
 */
const writeEnabled = process.env.ACT_INSPECTOR_WRITE === "1";
const requireWrite = (): void => {
  if (!writeEnabled)
    throw new Error(
      "Inspector is in read-only mode. Set ACT_INSPECTOR_WRITE=1 on the server."
    );
};

/**
 * Cwd-relative path guard. Every client-supplied file path —
 * transfer csv/sqlite source and target slots, the `event_migrations`
 * module path — resolves through here. Absolute paths and `..`
 * traversal are rejected so a client can't coerce the server into
 * reading (`/etc/passwd`, `~/.ssh/id_rsa`) or clobbering (`~/.bashrc`)
 * files outside the inspector's working directory.
 *
 * Returns the resolved absolute path so callers can hand it straight
 * to the adapter constructor. `label` names the offending field in
 * the thrown error so the operator knows which input to fix.
 */
export function resolveUnderCwd(input: string, label: string): string {
  const root = process.cwd();
  const abs = resolve(root, input);
  const rel = relative(root, abs);
  if (isAbsolute(input) || rel.startsWith(".."))
    throw new Error(`${label} must be a relative path under the inspector cwd`);
  return abs;
}

/**
 * PG SSL config mapping. `ssl:true` means *verified* TLS —
 * `rejectUnauthorized:true`, the secure default. An operator who
 * knowingly points at a server with a self-signed / mismatched cert
 * opts out explicitly via `sslInsecure:true`, which disables cert
 * verification and emits a warning so the downgrade is never silent.
 * Returns the value to hand to `PostgresStore`'s `ssl` field, or
 * `undefined` when SSL is off entirely.
 */
export function resolveSslConfig(
  ssl: boolean,
  sslInsecure: boolean
): { rejectUnauthorized: boolean } | undefined {
  if (!ssl) return undefined;
  if (sslInsecure) {
    console.warn(
      "[inspector] sslInsecure=true — TLS certificate verification is DISABLED for this Postgres connection. Do not use against production."
    );
    return { rejectUnauthorized: false };
  }
  return { rejectUnauthorized: true };
}

/**
 * In-memory audit log. Records each successful mutation so an
 * operator can answer "who set priority=10 on which streams ten minutes
 * ago?" without persistent storage. Bounded to keep memory usage flat;
 * older entries fall off as new ones land. Cleared on process restart.
 */
type AuditEntry =
  | {
      readonly timestamp: string;
      readonly action: "prioritize";
      readonly filter: Record<string, unknown>;
      readonly priority: number;
      readonly affected: number;
    }
  | {
      readonly timestamp: string;
      readonly action: "unblock" | "reset";
      readonly streams: readonly string[];
      readonly affected: number;
    }
  | {
      readonly timestamp: string;
      readonly action: "restore";
      readonly adapter: AdapterConfig["adapter"];
      readonly result: ScanResult;
    };
const AUDIT_CAPACITY = 100;
const auditLog: AuditEntry[] = [];
const recordAudit = (entry: AuditEntry): void => {
  auditLog.push(entry);
  if (auditLog.length > AUDIT_CAPACITY)
    auditLog.splice(0, auditLog.length - AUDIT_CAPACITY);
};

/** Loosely-typed committed event for inspector queries */
type AnyEvent = Committed<Schemas, string>;

/**
 * Event-version classifier.
 *
 * The framework's `internal/event-versions.ts` owns the canonical
 * `_v<digits>` rule. The inspector can't reach into internal, so this
 * is a local copy of the same convention:
 *
 *   `Foo_v<n>` with `n >= 2` is "version n of Foo"; bare `Foo` is
 *   implicit v1; `Foo_v1` is just a literal name. Within a base
 *   group, the highest version is "current", lower versions are
 *   "deprecated", standalone bases (no siblings) are "active".
 *
 * Kept inline so the inspector stays standalone — it queries the
 * connected store directly and never needs to import the running app's
 * registry. The convention is documented in
 * `docs/docs/architecture/event-schema-evolution.md`, so duplicating
 * the rule here doesn't widen any unstable surface.
 */
const VERSION_SUFFIX_RE = /^(.+?)_v(\d+)$/;
type EventStatus = "current" | "deprecated" | "active";
type Classification = {
  status: EventStatus;
  /** Defined when `status === "deprecated"` — points at the highest version. */
  currentVersion: string | null;
};

function classifyEventVersions(
  names: Iterable<string>
): Map<string, Classification> {
  const groups = new Map<string, Array<{ name: string; version: number }>>();
  for (const name of names) {
    const m = name.match(VERSION_SUFFIX_RE);
    const v = m ? Number.parseInt(m[2], 10) : 1;
    const base = m && v >= 2 ? m[1] : name;
    const list = groups.get(base);
    if (list) list.push({ name, version: v });
    else groups.set(base, [{ name, version: v }]);
  }
  const out = new Map<string, Classification>();
  for (const [, list] of groups) {
    if (list.length < 2) {
      // Standalone — "active".
      out.set(list[0].name, { status: "active", currentVersion: null });
      continue;
    }
    list.sort((a, b) => b.version - a.version);
    const current = list[0];
    out.set(current.name, { status: "current", currentVersion: null });
    for (let i = 1; i < list.length; i++) {
      out.set(list[i].name, {
        status: "deprecated",
        currentVersion: current.name,
      });
    }
  }
  return out;
}

/** Collect events into an array */
const collect =
  (target: AnyEvent[]) =>
  (event: AnyEvent): void => {
    target.push(event);
  };

/** Parse optional ISO string to Date */
const toDate = (iso: string | undefined): Date | undefined =>
  iso ? new Date(iso) : undefined;

/**
 * Per-adapter shape of the currently-connected store's configuration.
 *
 * Three members:
 * - `pg` — production path, constructs a `PostgresStore`.
 * - `sqlite` — constructs a `SqliteStore` against a file.
 * - `inmemory` — ephemeral, single-process. Used by the test suite and
 *   for demo / playground flows.
 *   No persistent config — every connect builds a fresh empty store.
 *
 * Read-only-after-connect: mutated exclusively by `connect` /
 * `disconnect`.
 */
type PgConfig = {
  adapter: "pg";
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  schema: string;
  table: string;
  /**
   * TLS settings the store connected with. Held here because
   * everything else that talks to the same server — the correlators
   * reader, which opens its own client against the framework's
   * `*_correlated` table — has to connect the same way. Dropping them
   * after handing them to the store left that reader unable to reach any
   * managed Postgres, while the panel it feeds claimed the store simply
   * had nothing to record.
   *
   * Optional: transfer endpoints construct a `PgConfig` from per-call
   * credentials that carry no TLS fields of their own.
   */
  ssl?: boolean;
  sslInsecure?: boolean;
  /** The cell `schema` is, when it is one. See `isCell`. */
  cell?: string;
};

type SqliteConfig = {
  adapter: "sqlite";
  file: string;
  table: string;
};

type InMemoryConfig = {
  adapter: "inmemory";
};

type AdapterConfig = PgConfig | SqliteConfig | InMemoryConfig;

/**
 * One side of a transfer. The inspector's single
 * `transfer` mutation subsumes the prior backup / restore /
 * cross-adapter endpoints — both ends speak this discriminated
 * union. Some kinds are source-only (`upload`) and some are
 * target-only (`download`); the rest can be either.
 *
 *   - `current` — the inspector's connected store. No fields.
 *   - `upload` — browser-uploaded CSV blob. Source only.
 *   - `download` — write the result CSV into the response so the
 *     browser triggers a file save. Target only.
 *   - `csv` — server-side CSV file path. Read or write.
 *   - `pg` / `sqlite` — connection args, same shape the inspector's
 *     `connect` flow uses. The adapter is constructed for the call
 *     and disposed when it completes; `currentStore` is untouched.
 */
type TransferSource =
  | { adapter: "current" }
  | { adapter: "upload"; csv: string }
  | { adapter: "csv"; file: string }
  | PgConfig
  | SqliteConfig;

type TransferTarget =
  | { adapter: "current" }
  | { adapter: "download" }
  | { adapter: "csv"; file: string }
  | PgConfig
  | SqliteConfig;

/** Managed store instance — not the singleton, so we can reconnect */
let currentStore: Store | null = null;
let currentConfig: AdapterConfig | null = null;

/**
 * Construct a per-call Store-shaped adapter for one side of a
 * transfer. Maps the typed transfer endpoint to
 * a live adapter the pipeline can read from (`EventSource`) or
 * write into (`EventSink`).
 *
 * Per-call lifecycle: the caller is responsible for disposing the
 * returned `adapter` (typically in a `finally`). The inspector's
 * `currentStore` slot is untouched. CSV / SQLite / PG endpoints
 * spin up their own connection or open their own file handle for
 * this transfer and release it on dispose.
 *
 * Returns `null` for upload/download endpoints because the caller
 * needs to special-case those (upload constructs `CsvFile` from a
 * blob; download writes to a tempfile and reads it back after the
 * pipeline completes).
 */
async function buildPersistentAdapter(
  endpoint: TransferSource | TransferTarget
): Promise<Store> {
  switch (endpoint.adapter) {
    case "csv":
      // `CsvFile` doesn't satisfy the full `Store` interface (no
      // commit/claim/subscribe — it's transfer-only). The cast is
      // safe because the transfer pipeline only calls `query` and
      // `restore` on the value; the other Store methods are never
      // touched. Path is guarded so a client can't read or
      // clobber files outside the inspector cwd.
      return new CsvFile({
        path: resolveUnderCwd(endpoint.file, "csv file"),
      }) as unknown as Store;
    case "pg":
      return new PostgresStore({
        host: endpoint.host,
        port: endpoint.port,
        database: endpoint.database,
        user: endpoint.user,
        password: endpoint.password,
        schema: endpoint.schema,
        table: endpoint.table,
        // A cell's tables answer only a store that names it.
        ...((await isCell(endpoint)) && { cell: endpoint.schema }),
      });
    case "sqlite":
      return new SqliteStore({
        url: `file:${resolveUnderCwd(endpoint.file, "sqlite file")}`,
      });
    default:
      throw new Error(
        `buildPersistentAdapter cannot construct '${endpoint.adapter}' — handle current/upload/download at the call site`
      );
  }
}

/**
 * Structural-equality check between the source and target endpoints
 * of a transfer. Used to refuse self-overwrites (source = target
 * would wipe the source before restoring from it).
 *
 *   - Two `current` endpoints always match (both resolve to the
 *     same `currentStore`).
 *   - `upload` and `download` never compare-equal to anything else
 *     (they're each present on only one side of the transfer).
 *   - Otherwise: same adapter kind, same discriminating fields.
 */
function sameEndpoint(a: TransferSource, b: TransferTarget): boolean {
  if (a.adapter !== b.adapter) return false;
  if (a.adapter === "current") return true;
  if (a.adapter === "pg" && b.adapter === "pg")
    return (
      a.host === b.host &&
      a.port === b.port &&
      a.database === b.database &&
      a.schema === b.schema &&
      a.table === b.table
    );
  if (a.adapter === "sqlite" && b.adapter === "sqlite")
    return a.file === b.file;
  if (a.adapter === "csv" && b.adapter === "csv") return a.file === b.file;
  return false;
}

/**
 * Restore progress pub-sub.
 *
 * The `restore` mutation pushes a `{ processed, total? }` event each
 * time `Act.restore`'s `on_progress` fires; the `restoreProgress`
 * subscription is a server-sent-events stream that forwards them to
 * the client. Reactive (no polling), single-emitter (single-user
 * server), framework-aware (we already require Node, so `events.on`
 * with an `AbortSignal` is free).
 *
 * A multi-tenant deployment would need a per-session emitter map
 * keyed by request id; not in scope here.
 */
const restoreProgressEmitter = new EventEmitter();
restoreProgressEmitter.setMaxListeners(0);

/**
 * Test seam — direct read access to the connected store.
 *
 * Tests use this to seed events into the live `InMemoryStore` after a
 * `connect({ adapter: "inmemory" })` call without resorting to `vi.mock`
 * or module-private setters. Not part of the tRPC surface — production
 * callers go through `query` / `query_stats` etc.
 */
export function getActiveStore(): Store | null {
  return currentStore;
}

function getStore(): Store {
  if (!currentStore) throw new Error("Not connected to a store");
  return currentStore;
}

/** Drain all subscription positions from the store via query_streams pagination. */
async function loadAllStreamPositions(): Promise<{
  positions: StreamPosition[];
  maxEventId: number;
}> {
  const s = getStore();
  const pageSize = 1000;
  const fetchPage = async (after?: string) => {
    const page: StreamPosition[] = [];
    const result = await s.query_streams((p) => page.push(p), {
      after,
      limit: pageSize,
    });
    return { page, maxEventId: result.maxEventId };
  };

  const positions: StreamPosition[] = [];
  let { page, maxEventId } = await fetchPage();
  positions.push(...page);
  while (page.length === pageSize) {
    ({ page, maxEventId } = await fetchPage(page[page.length - 1].stream));
    positions.push(...page);
  }
  return { positions, maxEventId };
}

/**
 * How many retired subscription rows `drainStatus` names. The count it
 * reports is exact; this only bounds the sample that rides along with
 * it, so a store that has retired thousands of streams doesn't send
 * thousands of names on every poll.
 */
const RETIRED_SAMPLE_LIMIT = 50;

/**
 * Is this stream **retired** — closed for good, with nothing left but
 * the marker that says so?
 *
 * A full close deletes every event on the stream and seeds a single
 * `__tombstone__` in their place, so "every event this stream has left
 * is a tombstone" is the test — the same predicate the production
 * checklist's optional cleanup `DELETE` uses. With head and tail in
 * hand that reduces to "the head is a tombstone and it is also the
 * tail."
 *
 * Deliberately narrower than the existing `isClosed` (head is a
 * tombstone), which also covers a stream whose close *failed* after
 * committing its guard tombstone. That stream still holds its real
 * events, its reactions may still have work pending, and it is not
 * retired.
 */
function isRetiredStream(
  head: { name: string; id: number },
  tail: { id: number } | undefined
): boolean {
  return head.name === TOMBSTONE_EVENT && tail?.id === head.id;
}

/**
 * Does this subscription still have work waiting for it?
 *
 * The store's own claim predicate — `at < correlated_at` — with the same
 * reading of an unmarked row the adapters use: no mark, nothing claimable,
 * so nothing pending. It is the one property that decides whether a
 * consumer is finished, and the property a retired stream's subscription
 * is documented to have permanently settled (`Store.truncate`: "no scan
 * can raise its work mark, so `at < correlated_at` never becomes true
 * again").
 */
function has_pending_work(p: StreamPosition): boolean {
  return p.correlated_at !== undefined && p.at < p.correlated_at;
}

/**
 * A row parked on a future defer that isn't a backoff (`retry` -1): its
 * work isn't due yet, so it isn't lagging. `.autocloses` parks its
 * synthetic row this way for the whole `after`/`keep` window. A backoff
 * park keeps the failed attempt's `retry`, 0 after the first claim, so a
 * failing handler waiting to retry stays lagging.
 */
function is_parked(p: StreamPosition, now: Date): boolean {
  return (
    p.deferred_at !== undefined && p.deferred_at > now.getTime() && p.retry < 0
  );
}

/**
 * The stream a subscription row belongs to. `.autocloses` subscribes a
 * synthetic `__autoclose__:<stream>` target reading `<stream>`, which has
 * no events of its own, so it is retired with the aggregate it reads.
 */
function retired_by(p: StreamPosition): string {
  return p.stream.startsWith(AUTOCLOSE_PREFIX) && p.source
    ? p.source
    : p.stream;
}

const AUTOCLOSE_PREFIX = "__autoclose__:";

/**
 * Stream names whose subscription row is a leftover record of a retired
 * stream.
 *
 * A full close leaves the subscription row in place. The row
 * is inert — a tombstoned stream refuses new commits, so nothing can
 * raise its work mark and no worker can claim it — but it still shows up
 * in `query_streams`, where it reads as a live subscription that happens
 * to be permanently caught up.
 *
 * **Cost.** One `query_stats` call for the whole list, not one probe per
 * row. `tail` is the only opt-in flag, which keeps the call in
 * `query_stats`' cheap tier: an index-backed head/tail lookup per stream
 * rather than the full event scan `count`/`names` would force. The
 * unfiltered `{}` input is deliberate — passing an explicit array of the
 * subscribed stream names would bind one SQL parameter per stream and
 * blow past SQLite's variable limit on a store with thousands of
 * subscriptions.
 */
async function loadRetiredStreams(): Promise<Set<string>> {
  const s = getStore();
  const stats = await s.query_stats<Schemas>({}, { tail: true });
  const retired = new Set<string>();
  for (const [stream, { head, tail }] of stats)
    if (isRetiredStream(head, tail)) retired.add(stream);
  return retired;
}

// Discovery lives in `src/server/discovery/`; CSV parsing and emission
// in the framework's `CsvFile` (libs/act/src/csv.ts).

export const inspectorRouter = t.router({
  /**
   * List a directory's subdirectories, for picking a SQLite scan target.
   *
   * A read-only query rather than a mutation: it changes nothing, and the
   * mutation guard exists to stop a hostile page driving state changes.
   *
   * Browsing grants nothing new — `discover` has always accepted an arbitrary
   * path and read it. This only removes the need to know the path in advance.
   */
  browse: t.procedure
    .input(z.object({ path: z.string().optional() }).optional())
    .query(({ input }) => browseDirectory(input?.path)),

  /**
   * Who is looking for work, and how far they have got.
   *
   * Pairs each correlator's reading position with the newest event id, so the
   * gap between them is the honest measure of "work exists but nobody has
   * noticed yet" — a different thing from every other lag number here, which
   * are all about work already noticed.
   *
   * Empty for an in-memory store, which keeps this in memory with no table
   * behind it, and for stores without a keyed correlation checkpoint.
   */
  browse_correlators: t.procedure.query(async () => {
    const config = currentConfig;
    if (!config || config.adapter === "inmemory")
      return { correlators: [], maxEventId: -1 };

    const correlators = await readCorrelators(
      config.adapter === "pg"
        ? { ...config, adapter: "pg" }
        : { adapter: "sqlite", file: config.file }
    );
    // One cheap read for the log head; `query_streams` already reports it.
    const { maxEventId } = await getStore().query_streams(() => {}, {
      limit: 1,
    });
    return { correlators, maxEventId };
  }),

  /**
   * Scan for Act event stores.
   *
   * Discriminated input — `{ kind: "pg" }` scans a TCP port range and
   * walks credentials; `{ kind: "sqlite" }` globs a directory for SQLite
   * files and probes each one's schema. The PG variant defaults its
   * `kind` so existing frontend payloads (`{ host, portFrom, portTo }`)
   * keep working unchanged.
   */
  discover: mutationProcedure
    .input(
      z.union([
        z.object({
          kind: z.literal("pg").default("pg"),
          host: z.string().default("localhost"),
          portFrom: z.number().min(1).max(65535).default(PG_PORT_RANGE_START),
          portTo: z.number().min(1).max(65535).default(PG_PORT_RANGE_END),
        }),
        z.object({
          kind: z.literal("sqlite"),
          dir: z.string().min(1),
          glob: z.string().optional(),
        }),
      ])
    )
    .mutation(async ({ input }) => {
      try {
        const stores = await runDiscovery(input);
        return { ok: true as const, stores };
      } catch (err) {
        throw new Error(
          `Discovery failed: ${err instanceof Error ? err.message : String(err)}`,
          { cause: err }
        );
      }
    }),

  /**
   * Initialize a store connection.
   *
   * The input is a discriminated union over `adapter`:
   * - `pg` (default — backward-compatible with the existing frontend
   *   which doesn't send an `adapter` field) constructs a
   *   `PostgresStore` and verifies the connection with a 1-row probe.
   * - `sqlite` constructs a `SqliteStore` against the given file path.
   *   The file must already be an Act SQLite database (use the SQLite
   *   discovery probe to find candidates); we don't call `.seed()` on
   *   connect so a non-Act file fails the 1-row probe instead of being
   *   silently initialized.
   * - `inmemory` constructs an `InMemoryStore` — ephemeral, single
   *   process, no persistent config. Useful for demo / playground
   *   flows and for the test suite (real adapter, no mocking).
   */
  connect: mutationProcedure
    .input(
      z.union([
        z.object({
          adapter: z.literal("pg").default("pg"),
          host: z.string().default("localhost"),
          port: z.number().default(5432),
          database: z.string().default("postgres"),
          user: z.string().default("postgres"),
          password: z.string().default("postgres"),
          schema: z.string().default("public"),
          table: z.string().default("events"),
          ssl: z.boolean().default(false),
          // Explicit, separate opt-out from TLS cert verification.
          // `ssl:true` alone means *verified* TLS; an operator
          // knowingly pointing at a self-signed / mismatched cert sets
          // this to true and eats a logged warning. Keeps `ssl:true`
          // honest — it no longer silently disables verification.
          sslInsecure: z.boolean().default(false),
        }),
        z.object({
          adapter: z.literal("sqlite"),
          file: z.string().min(1),
          table: z.string().default("events"),
        }),
        z.object({
          adapter: z.literal("inmemory"),
        }),
      ])
    )
    .mutation(async ({ input }) => {
      try {
        if (currentStore) {
          await currentStore.dispose();
          currentStore = null;
        }
        if (input.adapter === "inmemory") {
          const newStore = new InMemoryStore();
          await newStore.seed();
          currentStore = newStore;
          currentConfig = { adapter: "inmemory" };
          return {
            ok: true as const,
            config: { adapter: "inmemory" as const },
          };
        }
        if (input.adapter === "sqlite") {
          const newStore = new SqliteStore({ url: `file:${input.file}` });
          // Verify the file is an Act-shaped database — the 1-row
          // probe throws on missing `events` table, which is exactly
          // what we want (a non-Act file fails connect rather than
          // being silently seeded).
          await newStore.query<Schemas>(() => {}, { limit: 1 });
          currentStore = newStore;
          currentConfig = {
            adapter: "sqlite",
            file: input.file,
            table: input.table,
          };
          return {
            ok: true as const,
            config: {
              adapter: "sqlite" as const,
              file: input.file,
              table: input.table,
            },
          };
        }
        const { adapter, ssl, sslInsecure, ...pgConfig } = input;
        const sslConfig = resolveSslConfig(ssl, sslInsecure);
        const storeConfig = sslConfig
          ? { ...pgConfig, ssl: sslConfig }
          : pgConfig;
        // A cell's tables answer only a store that names it. Outside a
        // request, such a store reads every tenant.
        const cell = (await isCell({ ...pgConfig, ssl, sslInsecure }))
          ? pgConfig.schema
          : undefined;
        const newStore = new PostgresStore({ ...storeConfig, cell });
        // Test the connection
        await newStore.query<Schemas>(() => {}, { limit: 1 });
        currentStore = newStore;
        // TLS rides along — the correlators reader opens its own
        // client from this config and has to reach the same server.
        currentConfig = {
          adapter: "pg",
          ...pgConfig,
          ssl,
          sslInsecure,
          ...(cell && { cell }),
        };
        return {
          ok: true as const,
          config: { adapter, ...pgConfig, ssl, sslInsecure, password: "***" },
        };
      } catch (err) {
        currentStore = null;
        currentConfig = null;
        throw new Error(
          `Connection failed: ${err instanceof Error ? err.message : String(err)}`,
          { cause: err }
        );
      }
    }),

  /** Disconnect from current store */
  disconnect: mutationProcedure.mutation(async () => {
    if (currentStore) {
      await currentStore.dispose();
      currentStore = null;
      currentConfig = null;
    }
    return { ok: true as const };
  }),

  /**
   * The cells of the connected Postgres database, from its tenant directory,
   * and the cell this connection is on. `null` on a database that runs no
   * cells, and on any other adapter.
   */
  cells: t.procedure.query(async () => {
    if (currentConfig?.adapter !== "pg") return null;
    const cells = await readCells(currentConfig);
    return cells && { cells, here: currentConfig.cell ?? null };
  }),

  /**
   * Tenants of one cell, or of every cell, whose name holds `search`: where a
   * tenant lives, and whether it is frozen.
   */
  cellTenants: t.procedure
    .input(
      z.object({
        cell: z.string().optional(),
        search: z.string().max(200).optional(),
        limit: z.number().int().min(1).max(500).default(200),
      })
    )
    .query(async ({ input }) => {
      if (currentConfig?.adapter !== "pg")
        throw new Error("Cells are read from a Postgres connection");
      return readTenants(currentConfig, input);
    }),

  /**
   * Check connection status.
   *
   * `adapter` is the kind of currently-connected store (null when not
   * connected). `target` is the connected store's discriminator — the
   * database name for PG, the file path for SQLite, `"memory"` for
   * the ephemeral InMemory adapter — used by the restore UI as the
   * typed-name gate on destructive operations.
   */
  status: t.procedure.query(() => {
    const target = ((): string | null => {
      if (!currentConfig) return null;
      if (currentConfig.adapter === "pg") return currentConfig.database;
      if (currentConfig.adapter === "sqlite") return currentConfig.file;
      return "memory";
    })();
    return {
      connected: currentStore !== null,
      adapter: currentConfig?.adapter ?? null,
      target,
    };
  }),

  /** Query events using the Store interface */
  query: t.procedure
    .input(
      z.object({
        stream: z.string().optional(),
        stream_exact: z.boolean().optional(),
        names: z.string().array().optional(),
        before: z.number().optional(),
        after: z.number().optional(),
        limit: z.number().min(1).max(500).default(50),
        created_before: z.string().optional(),
        created_after: z.string().optional(),
        backward: z.boolean().optional(),
        correlation: z.string().optional(),
      })
    )
    .query(async ({ input }) => {
      const s = getStore();

      const events: AnyEvent[] = [];
      await s.query<Schemas>(collect(events), {
        ...input,
        created_before: toDate(input.created_before),
        created_after: toDate(input.created_after),
        with_snaps: true,
      });

      return { events };
    }),

  /** Get aggregate stats for current filters */
  stats: t.procedure
    .input(
      z.object({
        stream: z.string().optional(),
        names: z.string().array().optional(),
        created_before: z.string().optional(),
        created_after: z.string().optional(),
        correlation: z.string().optional(),
      })
    )
    .query(async ({ input }) => {
      const s = getStore();

      const events: AnyEvent[] = [];
      await s.query<Schemas>(collect(events), {
        ...input,
        created_before: toDate(input.created_before),
        created_after: toDate(input.created_after),
        with_snaps: true,
      });

      const streams = new Set<string>();
      const names = new Set<string>();
      let minTime: Date | undefined;
      let maxTime: Date | undefined;

      for (const e of events) {
        streams.add(e.stream);
        names.add(String(e.name));
        const created =
          e.created instanceof Date ? e.created : new Date(String(e.created));
        if (!minTime || created < minTime) minTime = created;
        if (!maxTime || created > maxTime) maxTime = created;
      }

      return {
        totalEvents: events.length,
        uniqueStreams: streams.size,
        uniqueEventNames: names.size,
        timeSpan:
          minTime && maxTime
            ? { from: minTime.toISOString(), to: maxTime.toISOString() }
            : null,
      };
    }),

  /** Get distinct event names for filter dropdown */
  eventNames: t.procedure.query(async () => {
    const s = getStore();

    const events: AnyEvent[] = [];
    await s.query<Schemas>(collect(events), { with_snaps: true });

    const names = new Set<string>();
    for (const e of events) names.add(String(e.name));
    return [...names].sort();
  }),

  /** Get distinct stream names with per-stream metadata for the streams view.
   *
   * Backed by `Store.query_stats`: one round trip per adapter,
   * returns per-stream aggregates instead of streaming every event row over
   * the wire. For a store with 1M events / 10K streams this is ~100×
   * less data transferred than the previous full-event-scan path.
   *
   * `names: true` is requested so the response also includes a per-stream
   * event-name → count map, surfaced as `nameCounts` for future UI uses
   * (schema-evolution view, drill-through to legacy-event filters).
   * Sorting + limit stay client-side (the DB returns all matched streams).
   *
   * Returns `{ streams, total }` rather than a bare array. The
   * page is ordered by event count descending, so the rows the cap
   * discards are the *least* active streams — the population an
   * operator hunting a quiet or stalled stream is looking for. `total`
   * is the untruncated stream count, which lets the view say the list
   * was cut instead of letting "absent" read as "does not exist".
   */
  streams: t.procedure
    .input(
      z
        .object({
          limit: z.number().min(1).max(1000).default(100),
        })
        .optional()
    )
    .query(async ({ input }) => {
      const s = getStore();
      const stats = await s.query_stats<Schemas>(
        {},
        { count: true, names: true, tail: true }
      );
      // Streams with a synthesized autoclose reaction parked on them —
      // the framework subscribes a `__autoclose__:<aggregate>` position
      // per `.autocloses(...)` aggregate (the prefix is a framework
      // convention, not a public export). Presence means a close/prune
      // policy is scheduled against the stream.
      const { positions } = await loadAllStreamPositions();
      const autocloseTargets = new Set(
        positions
          .filter((p) => p.stream.startsWith("__autoclose__:"))
          .map((p) => p.stream.slice("__autoclose__:".length))
      );
      const rows = [...stats.entries()]
        .map(([stream, { head, tail, count, names }]) => {
          const isClosed = head.name === "__tombstone__";
          const tailIsSnapshot = tail?.name === "__snapshot__";
          return {
            stream,
            eventCount: count ?? 0,
            // ISO-8601, not `String(date)`. The Streams view
            // sorts its Age / Last columns on these strings, and
            // `Date.prototype.toString()` leads with the weekday
            // abbreviation — a lexical sort over it orders Fri, Mon,
            // Sat, … instead of chronologically. ISO sorts lexically in
            // chronological order, parses everywhere, and keeps the
            // wire format free of the server's locale and timezone.
            lastEvent: head.created.toISOString(),
            // Earliest event id + created. Lets the
            // Streams view render an "age" column and filter for stale
            // streams that haven't committed in N days. `tail` is always
            // present in this response because the query requested it.
            firstEvent: tail ? tail.created.toISOString() : null,
            currentVersion: head.version,
            isClosed,
            // Retired for good: the tombstone is the only event
            // left. Free here — the head and tail this query already
            // fetches are everything the test needs, so no extra round
            // trip and no per-row probe.
            isRetired: isRetiredStream(head, tail),
            // Stream lifecycle affordances, derived from the head
            // and tail the query already fetched:
            // - restarted: a full close reseeded it — the earliest event
            //   is a version-0 `__snapshot__`.
            // - pruned: a windowed close truncated history behind a real
            //   snapshot — the earliest event is a `__snapshot__` at a
            //   version above 0.
            isRestarted: tailIsSnapshot && tail!.version === 0,
            isPruned: tailIsSnapshot && tail!.version > 0,
            closeScheduled: autocloseTargets.has(stream) && !isClosed,
            nameCounts: names ?? {},
          };
        })
        .sort((a, b) => b.eventCount - a.eventCount);
      return {
        streams: rows.slice(0, input?.limit ?? 100),
        total: rows.length,
      };
    }),

  /**
   * Full per-stream stats for the detail panel. Fetched on
   * demand when the operator opens a stream in the Streams view —
   * cheaper than including head + tail Committed bodies in the
   * page-wide `streams` query, which would 100× the payload for the
   * common "scan the list" case.
   *
   * Returns the head + tail Committed events (id, name, version,
   * created) plus the per-stream event-name → count map and the
   * total event count.
   */
  streamStats: t.procedure
    .input(
      z.object({
        stream: z.string().min(1),
        // Time-travel: include only events with `id < before` in the
        // aggregation. Lets the detail panel answer
        // "what did this stream look like before event N?". Default
        // (omitted) returns live stats — the full stream.
        before: z.number().int().positive().optional(),
      })
    )
    .query(async ({ input }) => {
      const s = getStore();
      const stats = await s.query_stats<Schemas>([input.stream], {
        count: true,
        names: true,
        tail: true,
        before: input.before,
      });
      const entry = stats.get(input.stream);
      if (!entry) return null;
      const { head, tail, count, names } = entry;
      const project = (e: typeof head | undefined) =>
        e
          ? {
              id: e.id,
              name: String(e.name),
              version: e.version,
              created: String(e.created),
            }
          : null;
      return {
        head: project(head)!,
        // `tail` is opt-in on the query; query_stats({tail:true}) yields
        // it for every stream, but defensively guard for the empty case.
        tail: project(tail),
        eventCount: count ?? 0,
        nameCounts: names ?? {},
        // Echoed back so the UI doesn't have to thread state through
        // its own cache key — `null` means "live, no time-travel".
        asOf: input.before ?? null,
      };
    }),

  /**
   * Workspace event-name rollup with deprecation status.
   *
   * Aggregates per-stream event-name counts from
   * `query_stats({}, {names: true})` into a single workspace-wide
   * histogram, then applies the framework's `_v<digits>` deprecation
   * rule to label each name as `current` / `deprecated` /
   * `active`. Returns one row per distinct event name, sorted with
   * deprecated rows first (operator's main concern) then by count
   * descending.
   *
   * Lazy-loaded — the Schema Evolution view opens this on demand,
   * not on every page load. `query_stats({}, …)` is a single round
   * trip on durable adapters (`SELECT … GROUP BY stream` with a CTE
   * aggregation), so the cost scales with the events table size
   * rather than fetching every row over the wire.
   */
  schemaEvolution: t.procedure.query(async () => {
    const s = getStore();
    const stats = await s.query_stats<Schemas>({}, { names: true });
    const totals = new Map<string, number>();
    for (const { names } of stats.values()) {
      for (const [name, n] of Object.entries(names ?? {})) {
        totals.set(name, (totals.get(name) ?? 0) + (n ?? 0));
      }
    }
    const classification = classifyEventVersions(totals.keys());
    return {
      events: [...totals.entries()]
        .map(([name, count]) => ({
          name,
          count,
          ...(classification.get(name) ?? {
            status: "active" as EventStatus,
            currentVersion: null,
          }),
        }))
        .sort((a, b) => {
          // Deprecated first — that's the migration backlog operators
          // want to see at a glance. Within each status, sort by count
          // desc so the heaviest tables surface first.
          if (a.status !== b.status) {
            if (a.status === "deprecated") return -1;
            if (b.status === "deprecated") return 1;
          }
          return b.count - a.count;
        }),
      // Headline totals — render above the table so an operator can
      // see "of the 5.2M total events, 4.2M are deprecated" at a
      // glance without summing rows mentally.
      summary: {
        totalEvents: [...totals.values()].reduce((s, n) => s + n, 0),
        deprecatedEvents: [...totals.entries()]
          .filter(([n]) => classification.get(n)?.status === "deprecated")
          .reduce((s, [, n]) => s + n, 0),
        distinctNames: totals.size,
        deprecatedNames: [...classification.values()].filter(
          (c) => c.status === "deprecated"
        ).length,
      },
    };
  }),

  /**
   * Drill-through query: streams that still hold a given event name.
   * Used by the Schema Evolution view's modal — operator
   * clicks a deprecated event row, sees every stream where
   * `nameCounts[name] > 0`, sorted by per-stream count descending.
   *
   * The inspector itself doesn't close streams (no Act orchestrator
   * available); the modal surfaces the list + a "copy stream names"
   * affordance so the operator can run `app.close([...])` from their
   * application. Pure read surface — gated only by `getStore()`.
   *
   * Joins `query_stats({}, {names: true})` (events table aggregation)
   * with `loadAllStreamPositions` (streams table) so each row carries
   * the lane + priority operators care about when deciding what to
   * close.
   *
   * Both halves of the join are load-bearing. A failed positions
   * read used to degrade to an empty list, and every row then reported
   * the *defaults* — `priority: 0`, `lane: null` — which read exactly
   * like a stream genuinely on the default lane. The lane and priority
   * are the columns this view exists to answer on, so the read fails as
   * a whole rather than answering them wrongly.
   */
  streamsForEvent: t.procedure
    .input(z.object({ name: z.string().min(1) }))
    .query(async ({ input }) => {
      const s = getStore();
      const [stats, { positions }] = await Promise.all([
        s.query_stats<Schemas>({}, { count: true, names: true }),
        loadAllStreamPositions(),
      ]);
      const metaByStream = new Map(
        positions.map((p) => [
          p.stream,
          { lane: p.lane ?? null, priority: p.priority },
        ])
      );
      const rows: Array<{
        stream: string;
        eventCount: number;
        totalEvents: number;
        lane: string | null;
        priority: number;
      }> = [];
      let totalAcrossStreams = 0;
      for (const [stream, { count, names }] of stats.entries()) {
        const eventCount = names?.[input.name] ?? 0;
        if (eventCount === 0) continue;
        totalAcrossStreams += eventCount;
        const meta = metaByStream.get(stream);
        rows.push({
          stream,
          eventCount,
          totalEvents: count ?? 0,
          lane: meta?.lane ?? null,
          priority: meta?.priority ?? 0,
        });
      }
      rows.sort((a, b) => b.eventCount - a.eventCount);
      return {
        event: input.name,
        streams: rows,
        totalEventsOfName: totalAcrossStreams,
      };
    }),

  /**
   * Get stream processing metadata from the streams table.
   *
   * Reads fail loudly. An empty list is what a store with no
   * subscriptions returns, so a swallowed fault — or simply not being
   * connected — was indistinguishable from "nothing is subscribed here".
   */
  streamMeta: t.procedure.query(async () => {
    const { positions } = await loadAllStreamPositions();
    return positions.map((p) => ({
      stream: p.stream,
      source: p.source ?? null,
      at: p.at,
      retry: p.retry,
      blocked: p.blocked,
      error: p.error || null,
      priority: p.priority,
      // The drain lane the stream is bound to. `undefined`
      // (the implicit "default" lane) surfaces as null for the UI;
      // the Streams view dims it so non-default lanes pop.
      lane: p.lane ?? null,
      leased_by: p.leased_by ?? null,
      leased_until: p.leased_until?.toISOString() ?? null,
    }));
  }),

  /**
   * Get drain status: aggregate health + blocked streams + leases +
   * watermark histogram.
   *
   * **Retired streams are counted apart from everything else**.
   * Their subscription rows survive a full close and can never be
   * claimed again, so folding them into `healthy` / `lagging` — or into
   * the gap histogram, the priority and lane tallies, the blocked list —
   * would put finished work in front of an operator scanning for
   * problems. They come back as their own `retired` count plus a
   * `retiredStreams` sample, where each row's watermark reads as a
   * record of how far that consumer got, not as progress it might still
   * make. `total` therefore counts live subscriptions only, and the four
   * health buckets still sum to it.
   *
   * **A row is retired only if it is also finished**. The retired
   * set is built from *event-stream* names and tested against
   * *subscription-target* names — two namespaces sharing one string
   * domain, and the documented per-aggregate shape
   * `.to(e => ({target: e.stream}))` makes them collide by construction.
   * Requiring {@link has_pending_work} to be false keys the decision on
   * the property that actually matters: whether that consumer still has
   * something to do. A blocked subscription always does, so a live block
   * can no longer disappear behind an unrelated retired stream that
   * happens to share its name.
   *
   * **Faults are not answers**. The whole read fails rather than
   * returning a zeroed snapshot — an all-clear on the framework's primary
   * "what is stuck right now?" surface is exactly the wrong thing to show
   * during the kind of incident that causes store faults.
   */
  drainStatus: t.procedure.query(async () => {
    const [{ positions, maxEventId: rawMax }, retiredSet] = await Promise.all([
      loadAllStreamPositions(),
      loadRetiredStreams(),
    ]);
    const maxEventId = Math.max(0, rawMax);
    const now = new Date();

    // Aggregates
    let healthy = 0;
    let blocked = 0;
    let leased = 0;
    let lagging = 0;
    const blockedStreams: Array<{
      stream: string;
      source: string | null;
      error: string | null;
      retry: number;
      at: number;
      gap: number;
      priority: number;
      lane: string | null;
    }> = [];
    const activeLeases: Array<{
      stream: string;
      source: string | null;
      leased_by: string;
      leased_until: string;
      priority: number;
      lane: string | null;
    }> = [];
    const gaps: number[] = [];
    // Streams per priority lane — operators want a quick read of
    // "how many things are at priority > 0 right now."
    const priorityCounts = new Map<number, number>();
    // Streams per drain lane. `undefined`/`"default"`
    // normalize to `"default"` so the histogram bucket renders one
    // consistent label.
    const laneCounts = new Map<string, number>();
    // Leftover rows of streams closed for good. Kept out of every
    // aggregate above and surfaced on their own — the watermark is a
    // record of where each consumer stopped, not a backlog.
    const retiredStreams: Array<{
      stream: string;
      source: string | null;
      at: number;
      priority: number;
      lane: string | null;
    }> = [];

    for (const p of positions) {
      if (retiredSet.has(retired_by(p)) && !has_pending_work(p)) {
        retiredStreams.push({
          stream: p.stream,
          source: p.source ?? null,
          at: p.at,
          priority: p.priority,
          lane: p.lane ?? null,
        });
        continue;
      }
      // Pending work, not distance to the head. A subscription's
      // watermark advances only over events that resolve to it, so a
      // reaction handling a subset of a state's events sits permanently
      // below the head with nothing to do — and showed here as a large gap,
      // counted as `lagging`, sorted to the top of the blocked view. The
      // mark is what says whether work is actually waiting.
      //
      // An unmarked row has no mark to read (an install that predates the
      // column, before `seed()` has marked it), so it keeps the head
      // distance: an upper bound, and the same number this always showed.
      const gap =
        p.correlated_at !== undefined
          ? Math.max(0, p.correlated_at - p.at)
          : Math.max(0, maxEventId - p.at);
      gaps.push(gap);
      priorityCounts.set(p.priority, (priorityCounts.get(p.priority) ?? 0) + 1);
      const laneKey = p.lane ?? "default";
      laneCounts.set(laneKey, (laneCounts.get(laneKey) ?? 0) + 1);

      if (p.blocked) {
        blocked++;
        blockedStreams.push({
          stream: p.stream,
          source: p.source ?? null,
          error: p.error || null,
          retry: p.retry,
          at: p.at,
          gap,
          priority: p.priority,
          lane: p.lane ?? null,
        });
      } else if (p.leased_by && p.leased_until && p.leased_until > now) {
        leased++;
        activeLeases.push({
          stream: p.stream,
          source: p.source ?? null,
          leased_by: p.leased_by,
          leased_until: p.leased_until.toISOString(),
          priority: p.priority,
          lane: p.lane ?? null,
        });
      } else if (gap > 10 && !is_parked(p, now)) {
        lagging++;
      } else {
        healthy++;
      }
    }

    // Watermark histogram
    const buckets = [
      { label: "0", min: 0, max: 0, count: 0 },
      { label: "1-10", min: 1, max: 10, count: 0 },
      { label: "11-50", min: 11, max: 50, count: 0 },
      { label: "51-100", min: 51, max: 100, count: 0 },
      { label: "100+", min: 101, max: Infinity, count: 0 },
    ];
    for (const gap of gaps) {
      for (const b of buckets) {
        if (gap >= b.min && gap <= b.max) {
          b.count++;
          break;
        }
      }
    }

    const retired = retiredStreams.length;
    return {
      // Live subscriptions only — retired rows are reported below.
      total: positions.length - retired,
      healthy,
      blocked,
      leased,
      lagging,
      retired,
      // Capped sample, alphabetical. `retired` above is the real
      // count; an operator deciding whether the leftover rows are
      // worth reclaiming needs the number, not every name.
      retiredStreams: retiredStreams
        .sort((a, b) => a.stream.localeCompare(b.stream))
        .slice(0, RETIRED_SAMPLE_LIMIT),
      maxEventId,
      blockedStreams: blockedStreams.sort((a, b) => b.gap - a.gap),
      activeLeases,
      histogram: buckets,
      // Sorted highest-priority first so a UI can spot non-default
      // lanes at a glance.
      priorityCounts: [...priorityCounts.entries()]
        .sort((a, b) => b[0] - a[0])
        .map(([priority, count]) => ({ priority, count })),
      // Sorted by count desc so the busiest lane is the first chip.
      // Default lane sorts naturally alongside others — operators can
      // see "30 streams on writes, 5 on default" at a glance.
      laneCounts: [...laneCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([lane, count]) => ({ lane, count })),
      timestamp: new Date().toISOString(),
    };
  }),

  /**
   * Inspector write-mode status. Tells the UI whether mutation
   * controls should render. Read-only by default; flipped on via the
   * `ACT_INSPECTOR_WRITE=1` env var at server start. The flag is
   * server-static — the UI doesn't get to toggle it, so refresh of a
   * tab can't recover write access that the operator hasn't already
   * granted to the process.
   */
  writeMode: t.procedure.query(() => ({
    enabled: writeEnabled,
    reason: writeEnabled
      ? null
      : "Set ACT_INSPECTOR_WRITE=1 on the inspector server to enable mutations.",
  })),

  /**
   * Bulk-update the scheduling priority of streams matching a filter.
   * Wraps `Store.prioritize`. Filter shape mirrors
   * `query_streams` so the UI can preview affected counts via the
   * existing query before committing the mutation.
   *
   * Single-stream edits set `stream` + `stream_exact: true`; bulk
   * updates use regex with optional source / blocked / lane scoping.
   * Refuses to run when {@link writeEnabled} is false.
   */
  prioritize: mutationProcedure
    .input(
      z.object({
        priority: z.number().int(),
        filter: z
          .object({
            stream: z.string().optional(),
            stream_exact: z.boolean().optional(),
            source: z.string().optional(),
            source_exact: z.boolean().optional(),
            blocked: z.boolean().optional(),
            lane: z.string().optional(),
          })
          .default({}),
      })
    )
    .mutation(async ({ input }) => {
      requireWrite();
      const s = getStore();
      const affected = await s.prioritize(input.filter, input.priority);
      recordAudit({
        timestamp: new Date().toISOString(),
        action: "prioritize",
        filter: input.filter,
        priority: input.priority,
        affected,
      });
      return { ok: true as const, affected };
    }),

  /**
   * Let blocked subscriptions try again from the event that failed. Takes
   * exact names only, so one click can't reach more than it shows.
   *
   * This changes the store, not the running app: an idle app picks the
   * subscription up at its next event, or when it restarts.
   */
  unblock: mutationProcedure
    .input(z.object({ streams: z.array(z.string()).min(1) }))
    .mutation(async ({ input: { streams } }) => {
      requireWrite();
      const affected = await getStore().unblock(streams);
      recordAudit({
        timestamp: new Date().toISOString(),
        action: "unblock",
        streams,
        affected,
      });
      return { ok: true as const, affected };
    }),

  /**
   * Send subscriptions back to the first event, to rebuild a projection. A
   * reaction with an outside effect, such as sending mail, repeats it for
   * every event. The app picks it up as it does after `unblock`.
   */
  reset: mutationProcedure
    .input(z.object({ streams: z.array(z.string()).min(1) }))
    .mutation(async ({ input: { streams } }) => {
      requireWrite();
      const affected = await getStore().reset(streams);
      recordAudit({
        timestamp: new Date().toISOString(),
        action: "reset",
        streams,
        affected,
      });
      return { ok: true as const, affected };
    }),

  /** Last 100 mutations performed via the inspector. */
  audit: t.procedure.query(() => ({
    entries: [...auditLog].reverse(),
    capacity: AUDIT_CAPACITY,
  })),

  /**
   * Server-sent stream of restore progress events.
   *
   * Each `Act.restore` `on_progress` tick on the server pushes one
   * `{ processed, total? }` event to every active subscriber. The
   * client opens this subscription before kicking off the `restore`
   * mutation and renders the running `processed` count on a
   * progress bar; closing the connection cancels via `AbortSignal`
   * which detaches the listener cleanly.
   *
   * Both `restore` (CSV → connected store) and `transfer` (any →
   * any) wire their `on_progress` to the same emitter, so the
   * client uses one subscription regardless of which mutation
   * fired.
   */
  restoreProgress: t.procedure.subscription(async function* (opts) {
    for await (const [event] of on(restoreProgressEmitter, "progress", {
      signal: opts.signal,
    })) {
      yield event as { processed: number; id: number; max_id?: number };
    }
  }),

  /**
   * One unified event-transfer mutation. Subsumes
   * the prior `backup`, `restore`, and cross-adapter `transfer`
   * endpoints. Source and target are independent endpoints —
   * either side can be the connected store, an uploaded CSV blob
   * (source only), a download into the response body (target only),
   * a server-side CSV file, or per-call PG / SQLite credentials.
   *
   * Common flows expressed as source/target combinations:
   *
   *   - **Backup** — `source: current, target: download` — events
   *     leave the connected store, return as CSV bytes in the
   *     response for the browser to save.
   *   - **Restore** — `source: upload, target: current` — uploaded
   *     CSV blob lands in the connected store, atomically.
   *   - **Cross-adapter migration** — both sides per-call configs
   *     (PG → SQLite, etc.).
   *
   * Optional `filter` (Query) applies only when the source is a
   * Store (current / pg / sqlite). CSV and uploaded blob sources
   * ignore it — they're already files.
   *
   * Audit log records the destructive path. Dry-runs and `download`
   * targets are diagnostic / read-only on the inspector's side, so
   * they don't pollute the trail.
   *
   * Progress events fan out through the existing `restoreProgress`
   * subscription.
   */
  transfer: mutationProcedure
    .input(
      z.object({
        source: z.union([
          z.object({ adapter: z.literal("current") }),
          z.object({
            adapter: z.literal("upload"),
            csv: z.string(),
          }),
          z.object({
            adapter: z.literal("csv"),
            file: z.string().min(1),
          }),
          z.object({
            adapter: z.literal("pg"),
            host: z.string(),
            port: z.number(),
            database: z.string(),
            user: z.string(),
            password: z.string(),
            schema: z.string(),
            table: z.string(),
          }),
          z.object({
            adapter: z.literal("sqlite"),
            file: z.string().min(1),
            table: z.string().default("events"),
          }),
        ]),
        target: z.union([
          z.object({ adapter: z.literal("current") }),
          z.object({ adapter: z.literal("download") }),
          z.object({
            adapter: z.literal("csv"),
            file: z.string().min(1),
          }),
          z.object({
            adapter: z.literal("pg"),
            host: z.string(),
            port: z.number(),
            database: z.string(),
            user: z.string(),
            password: z.string(),
            schema: z.string(),
            table: z.string(),
          }),
          z.object({
            adapter: z.literal("sqlite"),
            file: z.string().min(1),
            table: z.string().default("events"),
          }),
        ]),
        filter: z
          .object({
            stream: z.string().optional(),
            stream_exact: z.boolean().optional(),
            names: z.array(z.string()).optional(),
            created_before: z.string().optional(),
            created_after: z.string().optional(),
            correlation: z.string().optional(),
          })
          .optional(),
        dry_run: z.boolean().optional(),
        drop_snapshots: z.boolean().optional(),
        // Compaction. Pre-pass collects tombstoned streams
        // and the main scan drops every event from those streams,
        // including the tombstones themselves and any pre-close
        // events. Useful when an operator wants the new (migrated)
        // store to contain only currently-live streams.
        drop_closed_streams: z.boolean().optional(),
        // Per-batch row count for the scan pagination loop.
        // Lower trades round trips for memory; higher approaches the
        // cost of an unbounded query. Bounded to a sensible operator
        // range — too small thrashes round trips; too large defeats
        // the bounded-memory point.
        batch_size: z.number().int().min(50).max(10_000).optional(),
        // Stream rename. An ordered list of regex pairs —
        // server compiles them into a per-event renaming function that
        // runs `acc.replace(pattern_i, replacement_i)` in sequence, so
        // each rule sees the previous rule's output. Covers two
        // common shapes in one mechanism:
        //   - **Independent renames** — multiple unrelated patterns
        //     in one restore (`^tenant-A-` → `^new-A-`, `^legacy-` → `^staging-`).
        //   - **Chained refinement** — a complicated rewrite split
        //     across rules, each one cleaning up what the previous
        //     left.
        // Empty array = no renames. Each pattern is anchored only as
        // the operator writes it.
        stream_rename: z
          .array(
            z.object({
              pattern: z.string().min(1),
              replacement: z.string(),
            })
          )
          .optional(),
        // Path (relative to the inspector server's cwd) to an
        // operator-authored migrations module. The module's
        // default export is `Record<string, EventMigration>`. Zod
        // schemas + transform functions can't be JSON-encoded for a
        // tRPC input, so the file-on-disk indirection is the honest
        // shape. Server resolves the path under cwd and dynamic-
        // imports; absolute paths and `..` traversal are rejected.
        event_migrations_path: z.string().optional(),
      })
    )
    .mutation(async ({ input }) => {
      // Write-mode gate. A transfer that materially writes to a
      // persistent target — the connected store, a server-side CSV /
      // SQLite / PG destination — is destructive and refuses to run in
      // read-only mode, exactly like `prioritize`. Dry-runs (in-memory
      // preview, nothing touches disk) and `download` targets (read the
      // source, hand bytes back to the browser, never mutate operator
      // state) stay allowed so a read-only inspector can still inspect
      // and export.
      const writesToPersistentTarget =
        !input.dry_run && input.target.adapter !== "download";
      if (writesToPersistentTarget && !writeEnabled)
        throw new Error(
          "Inspector is in read-only mode. Set ACT_INSPECTOR_WRITE=1 on the server."
        );

      if (sameEndpoint(input.source, input.target))
        throw new Error(
          "Transfer source and target refer to the same store — refusing to self-overwrite"
        );

      // Build source. Three special cases:
      //   - `current` — use the connected store; no per-call
      //     construction or disposal.
      //   - `upload` — wrap the uploaded blob in a `CsvFile`.
      //   - everything else — per-call adapter via `buildPersistentAdapter`.
      let source: Store;
      let disposeSource: () => Promise<void> = async () => {};
      if (input.source.adapter === "current") {
        if (!currentStore)
          throw new Error("Not connected — `current` source unavailable");
        source = currentStore;
      } else if (input.source.adapter === "upload") {
        source = new CsvFile({ blob: input.source.csv }) as unknown as Store;
      } else {
        source = await buildPersistentAdapter(input.source);
        disposeSource = () => source.dispose();
      }

      // Build target. Dry-run swaps the configured target for an
      // in-memory `PreviewSink` that collects up to 50 post-transform
      // events; the live target (current store / download tempfile /
      // PG / SQLite) is never opened — nothing gets written anywhere,
      // not even to disk. Operators get the *shape* of the result
      // (kept/dropped counts plus the first N events with migrations
      // applied) before committing to a destructive run.
      const previewSample: Committed<Schemas, keyof Schemas>[] = [];
      const PREVIEW_LIMIT = 50;
      // `any`: target gets cast through to app.restore
      let target: any;
      let disposeTarget: () => Promise<void> = async () => {};
      let downloadPath: string | null = null;
      if (input.dry_run) {
        target = {
          async restore(driver) {
            await driver(async (event) => {
              if (previewSample.length < PREVIEW_LIMIT)
                previewSample.push(event);
              // Return the source id — no real id space, no causation
              // remap needed for a discarded preview.
              return event.id;
            });
          },
          async dispose() {},
        } satisfies EventSink;
      } else if (input.target.adapter === "current") {
        if (!currentStore)
          throw new Error("Not connected — `current` target unavailable");
        if (!currentStore.restore)
          throw new Error("Connected adapter has no restore capability");
        target = currentStore;
      } else if (input.target.adapter === "download") {
        downloadPath = join(
          tmpdir(),
          `act-inspector-download-${randomUUID()}.csv`
        );
        target = new CsvFile({ path: downloadPath }) as unknown as Store;
        disposeTarget = async () => {
          await target.dispose();
          if (downloadPath) await unlink(downloadPath).catch(() => {});
        };
      } else {
        target = await buildPersistentAdapter(input.target);
        if (!target.restore)
          throw new Error(
            `Target adapter '${input.target.adapter}' has no restore capability`
          );
        disposeTarget = () => target.dispose();
      }

      // Filter only applies when source is a real Store (current /
      // pg / sqlite). For upload / csv sources we ignore it —
      // they're already files. Wrap the underlying source so that
      // when scan calls `source.query(cb)` we pass the filter
      // through; the rest of the pipeline doesn't need to know.
      const filter: Query | undefined =
        (input.source.adapter === "current" ||
          input.source.adapter === "pg" ||
          input.source.adapter === "sqlite") &&
        input.filter
          ? {
              ...input.filter,
              created_before: toDate(input.filter.created_before),
              created_after: toDate(input.filter.created_after),
              with_snaps: true,
            }
          : undefined;
      const filteredSource: Store = filter
        ? ({
            ...source,
            // Delegate to the underlying store with the user's
            // content filter merged with whatever filter `scan`
            // passes per batch (the upfront max-id probe with
            // `{backward, limit:1}`, then `{after, limit:500}` per
            // forward batch). Scan's pagination knobs win on overlap
            // — the user's filter narrows by content; pagination
            // walks the narrowed result set.
            query: <E extends Schemas>(
              cb: (event: Committed<E, keyof E>) => void,
              scan_filter?: Query
            ): Promise<number> =>
              source.query<E>(cb, { ...filter, ...scan_filter }),
            dispose: () => source.dispose(),
          } as Store)
        : source;

      // Transfer-only Act with no scoped store — source and sink
      // are passed explicitly so `Act.restore` never falls back to
      // the singleton store.
      const app = act().build();
      // Migration overlay — compile the regex pair into a
      // function, dynamic-import the operator-authored migrations
      // module. Both optional; both rejected if invalid before any
      // restore call so the operator gets a clear error instead of a
      // mid-restore failure.
      // Compile each rule's pattern up front so a syntactically broken
      // regex fails fast, before any IO. Each event's stream then
      // passes through `reduce` against the compiled rules — every
      // rule fires in order on the running output, so independent
      // patterns (rule A doesn't match, rule B does) and chained ones
      // (rule B refines rule A's output) work identically.
      const compiledRenames = input.stream_rename?.length
        ? input.stream_rename.map((r) => ({
            re: new RegExp(r.pattern),
            replacement: r.replacement,
          }))
        : undefined;
      const stream_rename = compiledRenames
        ? (s: string) =>
            compiledRenames.reduce(
              (acc, { re, replacement }) => acc.replace(re, replacement),
              s
            )
        : undefined;
      // `any`: caller-defined per-key generics
      let event_migrations:
        | Record<string, EventMigration<any, any>>
        | undefined;
      if (input.event_migrations_path) {
        // Resolve under cwd; reject absolute paths and `..` traversal
        // so an operator can't import arbitrary modules off the
        // filesystem. The inspector is intentionally a thin tool; if
        // the migrations live elsewhere the operator can stage them
        // under cwd first. Shares the guard with the csv/sqlite file
        // paths.
        const abs = resolveUnderCwd(
          input.event_migrations_path,
          "event_migrations_path"
        );
        const mod = (await import(abs)) as {
          // `any`: caller-defined per-key generics
          default?: Record<string, EventMigration<any, any>>;
        };
        if (!mod.default || typeof mod.default !== "object")
          throw new Error(
            `event_migrations module ${input.event_migrations_path} must default-export Record<string, EventMigration>`
          );
        event_migrations = mod.default;
      }
      try {
        const result = await app.restore(
          filteredSource,
          {
            // Dry-run is driven by the in-memory PreviewSink above, not
            // by the framework's `dry_run` flag — we want scan's sink
            // callback to fire so the migration overlay is applied to
            // the captured sample events.
            drop_snapshots: input.drop_snapshots,
            drop_closed_streams: input.drop_closed_streams,
            batch_size: input.batch_size,
            event_migrations,
            stream_rename,
            on_progress: (p) => {
              restoreProgressEmitter.emit("progress", p);
            },
          },
          target as Parameters<typeof app.restore>[2]
        );
        // Read the download tempfile back into the response. The
        // file gets cleaned up in the `finally` below.
        let csv: string | null = null;
        if (downloadPath && !input.dry_run)
          csv = await readFile(downloadPath, "utf8");
        // Audit only the destructive paths that materially mutate
        // operator-managed state. Dry-runs and download-only
        // transfers don't change anything on a connected store.
        const writesToConnectedStore =
          input.target.adapter === "current" && !input.dry_run;
        if (writesToConnectedStore)
          recordAudit({
            timestamp: new Date().toISOString(),
            action: "restore",
            adapter: currentConfig?.adapter ?? "inmemory",
            result,
          });
        return {
          ok: true as const,
          count: result.kept,
          result,
          csv,
          // Only populated on dry-run; the live path leaves it empty so
          // the response shape stays stable across modes.
          sample: input.dry_run ? previewSample : [],
        };
      } catch (error) {
        throw new Error(
          `Transfer failed: ${error instanceof Error ? error.message : String(error)}`,
          { cause: error }
        );
      } finally {
        await disposeSource();
        await disposeTarget();
      }
    }),
});

export type InspectorRouter = typeof inspectorRouter;
