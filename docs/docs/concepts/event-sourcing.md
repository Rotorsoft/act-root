---
id: event-sourcing
title: Event Sourcing & Processing
---

# Event Sourcing & Processing

Act persists all state changes as immutable events in an append-only log. The event store is the single source of truth — state is reconstructed by replaying events.

## Event Store

### Append-Only, Immutable Log

- All state changes are recorded as new events — past data is never modified
- Events are timestamped and versioned, enabling state reconstruction at any point
- Each entity instance has its own stream with strict ordering

### Optimistic Concurrency

Each stream maintains a version number. When committing events, the system verifies the expected version matches. If another process wrote events in the meantime, a `ConcurrencyError` is thrown. The caller retries with the latest state.

### Storage Backends

The event store uses a port/adapter pattern:

- **InMemoryStore** (default) — fast, ephemeral, for development and testing
- **PostgresStore** (`@rotorsoft/act-pg`) — production-ready with ACID guarantees and connection pooling
- **SqliteStore** (`@rotorsoft/act-sqlite`) — libSQL-backed adapter for embedded or single-node deployments

Inject one with `store(adapter)` before building the app; [Configuration § Store](./configuration.md#store) shows each.

### Cache

Every `load()` starts from a cached checkpoint (`InMemoryCache` by default) and replays only what came after it; [Cache and snapshots](../architecture/cache-and-snapshots.md) explains when it is updated, invalidated and bypassed.

### Time-travel queries

`load()` accepts an optional `asOf` argument for reading historical state. The framework bypasses the cache and replays the stream's real events from the start under the cutoff filters — it does *not* jump to the snapshot resume floor, which could sit outside the requested window (RFC 1274):

```typescript
import { act, state } from "@rotorsoft/act";
import { z } from "zod";

const Counter = state({ Counter: z.object({ count: z.number() }) })
  .init(() => ({ count: 0 }))
  .emits({ Incremented: z.object({ amount: z.number() }) })
  .on({ increment: z.object({ by: z.number() }) })
    .emit((action) => ["Incremented", { amount: action.by }])
  .build();
const app = act().withState(Counter).build();

// Snapshot just before event id 5000
await app.load(Counter, "counter-1", undefined, { before: 5000 });

// Snapshot at a specific timestamp (exclusive)
await app.load(
  Counter,
  "counter-1",
  undefined,
  { created_before: new Date("2026-01-01") },
);

// Replay with a callback to inspect each intermediate state
await app.load(
  Counter,
  "counter-1",
  (snap) => console.log(snap.event?.id, snap.state),
  { before: 5000 },
);
```

`AsOf = Pick<Query, "before" | "created_before" | "created_after" | "limit">`. Time-travel is read-only — `action()` always operates on current state.

### Logger

Logging is a port too: `ConsoleLogger` by default, `PinoLogger` from `@rotorsoft/act-pino` for pino ([Configuration § Logger](./configuration.md#logger)).

### Resource Disposal

All adapters (logger, store, cache, custom disposers) are cleaned up via `dispose()()`. Importing the framework already runs it on SIGINT and SIGTERM, so an app doesn't bind those signals itself ([Production checklist § Graceful shutdown](../guides/production-checklist.md#6-graceful-shutdown)). Tests call it after each file:

```typescript
import { dispose } from "@rotorsoft/act";

afterAll(async () => {
  await dispose()();
});
```

## Event-Driven Processing

Act handles event-driven workflows through atomic stream claiming and correlation. The event store itself acts as the message backbone — no external message queues needed.

### Reactions

Reactions are asynchronous handlers triggered by events. They can update other state streams, trigger external integrations, or drive cross-aggregate workflows:

```typescript
import { act, state } from "@rotorsoft/act";
import { z } from "zod";

const Account = state({ Account: z.object({ balance: z.number() }) })
  .init(() => ({ balance: 0 }))
  .emits({ Deposited: z.object({ amount: z.number() }) })
  .patch({ Deposited: ({ data }, s) => ({ balance: s.balance + data.amount }) })
  .on({ deposit: z.object({ amount: z.number() }) })
    .emit("Deposited")
  .build();

const Audit = state({ Audit: z.object({ entries: z.number() }) })
  .init(() => ({ entries: 0 }))
  .emits({ Logged: z.object({ message: z.string() }) })
  .patch({ Logged: (_e, s) => ({ entries: s.entries + 1 }) })
  .on({ log: z.object({ message: z.string() }) })
    .emit("Logged")
  .build();

const app = act()
  .withState(Account)
  .withState(Audit)
  .on("Deposited")
    .do(async function auditDeposit(event, stream, app) {
      await app.do(
        "log",
        { stream, actor: { id: "system", name: "audit" } },
        { message: `Deposit: ${event.data.amount}` },
        { reactingTo: event }
      );
    })
    .to((event) => ({ target: `audit-${event.stream}` }))
  .build();
```

### Stream Claiming

Act uses an atomic claim mechanism to coordinate distributed consumers. The `claim()` method discovers and locks streams in a single operation using PostgreSQL's `FOR UPDATE SKIP LOCKED` pattern — zero-contention competing consumers where workers never block each other:

- **Per-stream ordering** — events within a stream are processed sequentially
- **Temporary ownership** — claims expire after a configurable duration
- **Zero-contention** — locked rows are silently skipped, no blocking between workers
- **Backpressure** — only a limited number of claims active at a time

### Event Correlation

Correlation enables dynamic stream discovery:

- Each action/event carries `correlation` (request trace) and `causation` (what triggered it) metadata
- `app.correlate()` scans events, discovers new target streams via reaction resolvers, and registers them with `subscribe()`. Returns `{ subscribed, last_id }` where `subscribed` is the count of newly registered streams
- It also raises each target's work mark, which `claim` reads, so call it before every `drain()` (or use `settle()`, which runs both)

**Optimization:** Resolvers are classified at build time as static or dynamic. Static targets (`_this_`, `.to("target")`) are subscribed once at init. An advancing checkpoint ensures correlate only scans new events, and a correlate with nothing new to find returns without reading the store. See [Correlation and drain](../architecture/correlation-and-drain.md).

### Correlation IDs

The `meta.correlation` field on every event is what lets you trace a workflow — every event emitted by an action, plus every event emitted by reactions that fire on those events, shares the same correlation id. Originating actions mint a fresh id; reactions inherit `reactingTo.meta.correlation` so the chain stays intact.

By default Act produces a readable, time-monotonic, lowercase id of the form `{state[:4]}-{action[:4]}-{ts}{rnd}` — for example `coun-incr-lwxk9p3a`. The 4-character timestamp segment wraps every ~28 minutes so adjacent inserts cluster on the same B-tree pages (much better index behavior than a random UUID), and the 4-character random tail keeps competing-consumer workers from colliding (1.68M values per ms).

Apps that need a different scheme plug a delegate in via `ActOptions.correlator`:

```ts
import { act, state, type Correlator } from "@rotorsoft/act";
import { z } from "zod";

type TenantActor = { id: string; name: string; tenantId: string };

const tenantPrefixed: Correlator = ({ state, action, actor }) => {
  const tenant = (actor as TenantActor).tenantId.slice(0, 6);
  return `${tenant}-${state.slice(0, 4)}-${action.slice(0, 4)}-${Date.now().toString(36)}`;
};

const Counter = state({ Counter: z.object({ count: z.number() }) })
  .init(() => ({ count: 0 }))
  .emits({ Incremented: z.object({ amount: z.number() }) })
  .on({ increment: z.object({ by: z.number() }) })
    .emit((action) => ["Incremented", { amount: action.by }])
  .build();

const app = act()
  .withState(Counter)
  .build({ correlator: tenantPrefixed });
```

Common shapes apps plug in:

- **Tenant-prefixed:** embed the actor's tenant id so multi-tenant systems can grep correlations per tenant.
- **Trace-id propagation:** when an HTTP request carries a W3C `traceparent`, pass it through the actor and return it as the correlation — single id from edge to event log.
- **Idempotency-key bridge:** when callers supply an `Idempotency-Key`, surface it via the actor and use it as the correlation so retries collapse onto the same workflow.
- **DB-issued monotonic:** call a Postgres sequence in the delegate for hard cross-worker monotonicity (one extra round-trip per commit).
- **ULID / UUIDv7:** drop in either if you've standardized elsewhere — both are time-ordered and globally unique without coordination.

The delegate is only consulted on **originating actions** and on **close-the-books transactions** (where Act synthesizes `state: "$close"`, `action: "close"`). Reactions never call it — they propagate `reactingTo.meta.correlation`.

### The Drain Cycle

`drain()` processes pending reactions:

1. **Claim** — atomically discover and lock streams with pending events (uses `FOR UPDATE SKIP LOCKED` for zero-contention)
2. **Fetch** — load events for each claimed stream
3. **Match** — find reactions whose resolvers target each stream
4. **Handle** — execute reaction handlers
5. **Ack/Block** — release successful claims or block failed streams

Each commit settles its reactions on its own (see [settle()](#settle)). To walk the pipeline yourself, step by step, build with `autoSettle: false`:

```typescript
import { act } from "@rotorsoft/act";

const app = act().build({ autoSettle: false });
await app.correlate(); // mark the work
await app.drain(); // run one cycle of it
```

### Dual-Frontier Strategy

Each drain cycle divides streams into two sets:

- **Lagging frontier** — streams behind or newly discovered, advanced quickly to catch up
- **Leading frontier** — streams near the latest event, continue processing without waiting

The ratio adapts dynamically based on event pressure (clamped between 20-80%).

### settle()

`settle()` is a debounced wrapper that coalesces bursts of commits into a single `correlate → drain` pass, then loops the pair until the system is consistent and emits the `"settled"` lifecycle event. **The progress rule.** A pass made progress when its scan read events or its drain leased streams (even streams that then deferred or failed, since more marked streams may wait behind the claim's budget). The loop stops at the first pass that did neither, or after `maxPasses`.

**It runs on its own.** A commit whose events have a reaction in this app schedules `settle()`, and so do `app.reset()`, `app.unblock()` and `app.restore()` when they free work with the default debounce (`ActOptions.settleDebounceMs`, 10ms); a commit from another process does the same through `Store.notify`. A writer-only app (`drain: false`) and a commit no reaction handles schedule nothing. **The scheduling rule.** A pass already scheduled is never put off or replaced. Calls that arrive before it runs join it, so steady commits can't put it off; a shorter `debounceMs` brings it forward, so a long one can't hold back the commits behind it. A call that arrives while a cycle runs is answered by that cycle after the same debounce: it correlates again and drains every lane that is free, so new work never waits for a lane whose handler is slow. If the cycle ends before it can answer, one more pass runs after it, so a commit landing during the final no-progress pass is never lost. Only `settle(options)` carries options, and the next pass uses the last caller's; the wake-ups the framework schedules itself (a commit, a reset, an unblock, a restore, a notification, a `start_correlations` tick, the breaker's recovery pass) carry none, so they never discard a caller's `eventLimit` or `maxPasses`.

Set `autoSettle: false` when you walk the pipeline yourself with `correlate()` / `drain()` (tests that check its steps); nothing then settles on its own, though timers still run: lanes with `cycleMs`, `start_correlations()`, the breaker's recovery pass, and each stream's backoff or defer wake-up. Call `settle()` directly at startup, to replay what was pending before a restart, or to force a pass:

```typescript
import { act, state } from "@rotorsoft/act";
import { z } from "zod";

const Item = state({ Item: z.object({ name: z.string() }) })
  .init(() => ({ name: "" }))
  .emits({ ItemCreated: z.object({ name: z.string() }) })
  .on({ CreateItem: z.object({ name: z.string() }) })
    .emit("ItemCreated")
  .build();

const app = act().withState(Item).build();
const target = { stream: "item-1", actor: { id: "1", name: "User" } };
const input = { name: "Test" };

// Optional: react to the completion signal
app.on("settled", (drain) => {
  // notify SSE clients, invalidate caches, etc.
});

// Now actions just commit; settle() handles the rest
await app.do("CreateItem", target, input);
```

`drain()` only processes one level per call. `settle()` is the loop that follows reaction chains to completion. In tests, keep the default and wait for the outcome, or build with `autoSettle: false` to check each step; [Testing](./testing.md) shows both.

### Driving the pipeline from outside

A process that doesn't stay up between requests (a serverless function, a queue consumer, a cron job) can run reactions without settling on its own. Build an instance per invocation with `autoSettle: false` and `listen: false`, declare no lane `cycleMs`, and don't call `start_correlations()`: the instance then starts no reaction work by itself, and each invocation runs what it is given.

Build it inside the handler, not once per module. An instance reads the store for reaction work only after a commit of its own, a notification or a poll has told it there is some, so one kept warm across invocations (a Lambda container that stays up) stops seeing other invocations' commits, retries that come due and expired leases once a pass finds nothing. A new instance starts out reading the store. Reuse the store adapter across invocations, not the `Act`:

```typescript no-check
const builder = act().withState(Order).withProjection(Orders);

export async function handler(request) {
  const app = builder.build({
    autoSettle: false, // a commit runs no reactions by itself
    listen: false,     // no notify connection held open between invocations
  });
  if (request.action) await app.do(request.action, request.target, request.payload);
  // Run what is ready: read new events, then drain until a pass leases
  // nothing, with a cap, as settle() caps its passes.
  await app.correlate({ limit: 0 });
  for (let pass = 0; pass < 10; pass++)
    if ((await app.drain()).leased.length === 0) break;
}
```

Everything the pipeline needs between invocations is in the store, so a cold start resumes exactly where the last invocation stopped: the correlation checkpoint, each target's watermark, its retry count, a backoff or defer schedule, and a block. A new instance delivers only the events no invocation has handled, retries a failing reaction on the schedule its backoff set, and blocks it after `maxRetries + 1` attempts across invocations. A stream waiting out a backoff or a defer, or a lease an invocation died holding (it expires after `leaseMillis`), is picked up by whichever drain runs after it comes due, so schedule an invocation that drives the pipeline (a cron tick) if nothing else will. The loop above correlates once; when reactions commit (a chain), loop on `correlate()` too, until a pass leases nothing. Keep the cap: a failing reaction with `blockOnError: false` and a zero backoff (`baseMs: 0`) is leased again on every pass, and an uncapped loop would spin until the invocation times out. Two invocations driving at once is safe: claims lease each stream to one of them, and `correlate()` marks are idempotent.

### Lifecycle Events

An app emits eight lifecycle events: `committed`, `acked`, `blocked`, `settled`, `closed`, `notified`, `forgotten` and `error`. [Observability § The lifecycle events](../guides/observability.md#the-lifecycle-events) lists each one's payload and what to watch it for. `app.on("committed", Counter, ...)` hears one state's changes, by `State` or name, with its snapshots typed from that state; `app.off` takes the same shape.

## Projection Rebuild

Projections are derived data — disposable by design. To replay a projection from scratch (after a code change, schema fix, or new aggregation):

```typescript
import { act } from "@rotorsoft/act";

const app = act().build();

// Reset the projection's watermarks; the reset settles the replay on its own
await app.reset(["my-projection"]);

// Optional: replay in bigger batches (the scheduled pass uses these)
app.settle({ eventLimit: 1000 });
```

`reset` accepts either an explicit `string[]` of target stream names (above) or a `StreamFilter` for bulk operations — e.g., `app.reset({ stream: "^proj-" })` rebuilds every projection target matching the pattern in a single call, or `app.reset({ blocked: true })` rebuilds everything currently blocked. The filter shape (`stream`, `stream_exact`, `source`, `source_exact`, `blocked`) is shared with `app.unblock` and `app.prioritize`.

Always go through `app.reset(...)` rather than `store().reset(...)` directly: `store().reset(...)` alone neither arms nor settles the drain, so a settled app skips the replay.

Use `app.reset` for **rebuilds** (watermark → -1, every event replayed). Use [`app.unblock`](./error-handling.md#recovering-a-blocked-stream--appunblock) for **recovery** (watermark preserved, stream resumes from where it stopped). Don't conflate them — using `reset` to clear a blocked webhook stream would re-fire every historical webhook.

Rebuild cost depends on the projection's shape. Per-event and `.batch()` handlers pay one write per event replayed. A **state projection** (`projection(name).of(state).flush(handler)` — see [projections to database](../guides/projections-to-database.md)) folds the replay in memory through the state's own reducers and flushes one row per stream per round, so the same rebuild costs O(streams) writes instead of O(events) — measured at 1,000× fewer row-writes on hot-key workloads.

## Closing the Books

`app.close([targets])` is the event-sourcing equivalent of "closing the books" in accounting: archive the detail, then truncate the operational store. Each target chooses between *tombstone* (permanent close) and *restart* (seed a fresh `__snapshot__` and keep accepting actions):

```typescript no-check
const result = await app.close([
  {
    stream: "order-123",
    archive: async () => {
      const events = await app.query_array({ stream: "order-123", stream_exact: true });
      await s3.putObject({ Key: "order-123.json", Body: JSON.stringify(events) });
    },
  },
  {
    stream: "counter-1",
    restart: true, // keep the stream alive with a snapshot of final state
  },
]);

// result.truncated: Map<stream, { deleted, committed }>
// result.skipped:   string[]   — pending reactions, concurrent writers, or
//                                windowed closes with no qualifying snapshot
```

After `close()`, tombstoned streams throw `StreamClosedError` on any subsequent `app.do()`. Restarted streams are reseeded and continue normally. See [Close cycle](../architecture/close-cycle.md) for the full phase-by-phase semantics.

There is a third variant for streams whose lifecycle never ends: a target carrying `before: Date` closes the books on a **rolling window**, pruning the events older than the cutoff behind the stream's closest safe snapshot while the stream stays live and keeps accepting actions — no tombstone, no seed. It requires the state to snapshot via `.snap(...)`, and the declarative form is `.autocloses({ keep: { days: 180 } })`. See [Windowed close](../architecture/close-cycle.md#windowed-close--prune-behind-a-snapshot) and the [close-policies guide](../guides/close-policies.md#keep--days---the-rolling-window).

## Restoring a store

`app.restore(source, opts?, sink?)` is the offline wipe-and-rebuild primitive — atomically replace the contents of a store from an event source. Use it for CSV-driven backups, cross-adapter migrations (PG → SQLite or vice versa), or compaction passes that drop `__snapshot__` events to shrink the log.

```typescript
import { act, CsvFile } from "@rotorsoft/act";

const app = act().build();

// Restore from a CSV file on disk into the connected store
const result = await app.restore(new CsvFile({ path: "./backup.csv" }));
console.log(`Restored ${result.kept} events in ${result.duration_ms}ms`);

// The restore runs every reaction again from the start of the restored
// log, projections included, so there is no reset to call. Restored ids are
// renumbered: empty a table that keeps the highest event id per row (the
// monotonic upsert) before restoring, or it refuses the rebuilt rows as older.
```

### What `restore` is and isn't

- **It is** an atomic wipe-and-rebuild: the connected store's events + streams + subscriptions are replaced byte-for-byte by the source's contents inside a single transaction. On any error mid-iteration, the transaction rolls back and the store reverts to its pre-call state.
- **It preserves `created`** verbatim from the source — distinct from `commit`, which always stamps `now()`. Cross-adapter restores keep the original event timestamps.
- **It renumbers `id`** densely (PG `RESTART IDENTITY`, SQLite `sqlite_sequence` reset, InMemory `0..N-1`). The framework rewrites `meta.causation.event.id` through a per-call `old → new` map so causation chains survive the renumber. A cause that isn't in the source (a close or prune deleted it) gets id `-1`, keeping its name and stream, so it never names another event in the new log. Original ids never persist.
- **It is not** a disaster-recovery primitive. `pg_dump` / `pg_restore` and SQLite's `.backup` or `VACUUM INTO` are still the right tool for backups you'll need to recover from in a hurry — they preserve every byte and run at the storage layer. A plain copy of a running SQLite store's file is not enough: the store runs in WAL mode, and recent commits live in the `-wal` file until SQLite folds them in. `app.restore` is for content-level operations: cross-adapter migration, compaction, validated re-imports.
- **It is** safe in the process that runs it: the restore waits for that app's correlate passes in flight, replaces the log, then restarts correlation from the restored log and settles its reactions. The restored store has no subscriptions, so every reaction runs again from the first restored event, side effects included: a webhook reaction re-sends its whole history. A correlate pass that starts while the restore runs (an explicit `app.correlate()` included) reads nothing and returns `{ subscribed: 0 }`. **Other processes** on the same store keep their correlation state and must be restarted, as the `Store.restore` port contract says.
- **It clears** the cache when it restores into the app's own store, and drops its state projections' in-memory fold caches, as `app.reset` does: both hold states and versions of the log it replaced. A restore into another sink leaves the app's cache alone. Other processes' caches are theirs to clear (a shared cache, such as Redis, is cleared once for all of them), and so is an SSE `BroadcastChannel`, which caches states of its own ([Real-time § A restore into the app's own store](real-time.md#broadcastchannel)).

### Source and sink

The source and sink slots accept anything implementing `EventSource` and `EventSink` respectively. The framework's `Store` adapters implement both (read end is `query`, write end is the optional `restore` capability). `CsvFile` ships in `@rotorsoft/act` and implements both ends so CSV files can sit in either slot:

```typescript
import { act, CsvFile } from "@rotorsoft/act";
import { PostgresStore } from "@rotorsoft/act-pg";
import { SqliteStore } from "@rotorsoft/act-sqlite";

const app = act().build();

// PG → SQLite (cross-adapter): both endpoints constructed inline
const pg = new PostgresStore({ /* … */ });
const sqlite = new SqliteStore({ url: "file:./snapshot.db" });
await app.restore(pg, {}, sqlite);
await pg.dispose();
await sqlite.dispose();

// PG → CSV (backup)
await app.restore(pg, {}, new CsvFile({ path: "./backup.csv" }));

// CSV → connected store (default sink)
await app.restore(new CsvFile({ path: "./backup.csv" }));
```

Omit the third argument to default to the connected store as sink. Pass an explicit sink to route the transfer elsewhere without binding the singleton.

### Options

`ScanOptions` is the second argument:

- **`dry_run: true`** — walk the source, validate every event, count kept and dropped, but never open the sink's transaction. No `Store.restore` capability required. The kept/dropped counts match what a destructive run would land. Used by the inspector's transfer-preview affordance.
- **`drop_snapshots: true`** — skip the `__snapshot__` events in the source that have earlier events of their stream before them; the next snap policy regenerates them with the current state. A stream's first snapshot stays: after a windowed close or a restart, it is the stream's base, and dropping it would lose the state. Useful for compaction.
- **`drop_closed_streams: true`** — compact streams that have a `__tombstone__` event (closed via `app.close()`). Scan walks the source once upfront with a tombstone-name filter to collect the closed-stream set, then the main pass drops every **pre-close event** whose stream is in that set. The tombstone itself is **kept** — it's the gate that makes `app.do()` throw `StreamClosedError` in the rebuilt store, so dropping it would silently reopen the stream. Counted in `ScanResult.dropped.closed_streams`.
- **`on_progress(p)`** — fired once per event with `{ processed, id, max_id }` (`max_id` when the source can say). Callers throttle/debounce as needed. Powers the inspector's reactive progress bar.
- **`event_migrations`** — per-event schema migration applied during the scan ([ACT-1126](https://github.com/Rotorsoft/act-root/issues/785)). Keys are source event names; values describe how to rewrite them. See [Migration overlay](#migration-overlay) below.
- **`stream_rename`** — function that returns a new stream name per event, for tenant relocation and prefix cleanup. It renames the streams named in each event's causation too, and `event_migrations` renames a migrated cause there. See [Migration overlay](#migration-overlay).
- **`batch_size`** — rows per page `scan` asks the source for, default 500, an integer of at least 1. See [paging](../architecture/extension-points.md#backpressure).

### Migration overlay

Transfer-time migrations let you reshape events as part of a `Act.restore(source, opts, sink)` call — typically when moving from an old store to a new (empty) store via the inspector. The connected (live) store is never modified; migrations apply only to the events that flow through `scan` into `sink`.

```typescript
import { z } from "zod";
import { act, CsvFile, type EventMigration } from "@rotorsoft/act";

const app = act().build();
const source = new CsvFile({ path: "./old.csv" });
const sink = new CsvFile({ path: "./new.csv" });

const OrderPaidMigration: EventMigration<
  { amount: number },
  { amount_cents: number }
> = {
  to: "OrderPaid_v2",
  from_schema: z.object({ amount: z.number() }),
  to_schema: z.object({ amount_cents: z.number() }),
  migrate: (old) => ({ amount_cents: old.amount * 100 }),
};

await app.restore(source, {
  event_migrations: { OrderPaid: OrderPaidMigration },
  stream_rename: (s) => s.replace(/^tenant-old-/, "tenant-new-"),
}, sink);
```

Per matched event, `scan`:

1. Parses `event.data` against `from_schema` — fails fast if the stored payload doesn't match what you said you were migrating from. The dates a Zod `from_schema` declares are revived first, as a load does, so the old event's own schema works as `from_schema`: a `z.date()` field reads as a `Date` from every source (Postgres, SQLite and CSV store it as an ISO string). The exception is an event with `sensitive()` fields (below).
2. Runs `migrate(parsed)` to transform the data.
3. Parses the result against `to_schema` — verifies the migration produced a valid new-version payload.
4. Rewrites the event with `name = to` and `data = migrated`, increments `ScanResult.migrated`.

**Events with sensitive fields.** A store keeps an event's `sensitive()` fields in `pii`, never in `data`, and a migration never touches `pii`: it travels with the event unchanged, forgotten (`null`) or not. So for such an event, `from_schema` and `to_schema` describe `data` without the sensitive fields, and `migrate` neither sees nor returns them. The event's own schema doesn't work as `from_schema` here: its sensitive fields are missing from `data`, so the parse fails and the restore rolls back. For `Registered { email: sensitive(z.string()), plan }`:

```typescript
import { z } from "zod";
import type { EventMigration } from "@rotorsoft/act";

// `email` is in `pii`, not in `data`, so neither schema names it.
export const RegisteredMigration: EventMigration<
  { plan: string },
  { plan: string; tier: number }
> = {
  to: "Registered_v2",
  from_schema: z.object({ plan: z.string() }),
  to_schema: z.object({ plan: z.string(), tier: z.number() }),
  migrate: (old) => ({ ...old, tier: old.plan === "pro" ? 2 : 1 }),
};
```

Then `stream_rename` runs (after the event migration, so it sees the migrated event). Any throw aborts the whole scan — atomic transaction rollback in the sink means a failing migration leaves the target byte-for-byte unchanged.

**Why this is restore-only, not a builder option.** Migrations are operator-driven cleanups, not codebase schema declarations. The `_v<n>` event-versioning convention already handles forward compatibility on the live store: old events stay readable through their original reducers. Use the migration overlay only when you want to physically rewrite the stored payload — typically a one-time transfer to a new, migrated store, after which the new store has no deprecated events at all.

### Memory: how restore avoids OOM on large sources

`scan` reads the source a page at a time, so a restore holds at most `batch_size` rows in the producer and one event in flight, whatever the source's size. [Extension points → Backpressure](../architecture/extension-points.md#backpressure) owns the details.

### Restore vs reset vs truncate vs close

| Primitive | What it does | Atomicity |
|---|---|---|
| `app.restore(source, opts?, sink?)` | Wipe the sink (events + streams + subscriptions) and rebuild from the source in a single transaction. `created` preserved, `id` renumbered, causation refs rewritten. | Adapter transaction — all-or-nothing per call |
| `app.reset(input)` | Set reaction watermarks to `-1` for matching streams, and schedule a settle that replays every event through reactions. **Does not delete events.** | Per-stream watermark update |
| `app.unblock(input)` | Lift the `blocked` flag from poison-message streams. Watermark preserved — the stream resumes from where it stopped, no replay. | Per-stream flag update |
| `store().truncate(targets)` | Full targets: delete every event for the stream and insert a single seed event. Windowed targets (`before`): delete only the prefix below the closest safe snapshot, no seed. **Operator-facing, not orchestrator-aware.** Prefer `app.close(...)` for the orchestrator-coordinated variant. | Per-target transaction |
| `app.close(targets)` | Archive + tombstone (or restart) a closed stream — or, with `before`, prune a rolling window while the stream stays live. Quiesces reactions, runs the archive callback, deletes events, commits the tombstone or a fresh `__snapshot__` (windowed targets seed nothing). | Per-target transaction with reaction quiesce |

Common confusions worth naming:

- **`restore` is not `reset`.** Restore replaces events. Reset replays reactions over events that are already there. Using `restore` to "rewind a projection" would wipe and re-import the entire event log; using `reset` does the same job at the watermark level with zero data loss risk.
- **`truncate` is not `close`.** Truncate deletes events for an operator-named target. Close coordinates with the orchestrator, quiesces reactions, runs an archive step, and tombstones the stream atomically with the truncation. Plain `truncate` is for tooling that already knows reactions are idle; `close` is the production path.

## Testing

```typescript
import { act, state, store, dispose } from "@rotorsoft/act";
import { z } from "zod";

const Item = state({ Item: z.object({ name: z.string() }) })
  .init(() => ({ name: "" }))
  .emits({ ItemCreated: z.object({ name: z.string() }) })
  .on({ CreateItem: z.object({ name: z.string() }) })
    .emit("ItemCreated")
  .build();

const app = act().withState(Item).build();
const target = { stream: "item-1", actor: { id: "1", name: "Tester" } };

beforeEach(async () => {
  await store().seed();
});

afterAll(async () => {
  await dispose()();
});

it("should process reactions", async () => {
  await app.do("CreateItem", target, { name: "Test" });
  await app.correlate();
  await app.drain();
  // assert...
});
```
