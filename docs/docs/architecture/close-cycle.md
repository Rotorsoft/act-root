---
id: close-cycle
title: Close cycle
---

# Close cycle

`app.close(targets)` archives, tombstones, and truncates streams from the operational store. The event-sourcing equivalent of "closing the books" in accounting: summarize the period, archive the detail, optionally restart with a fresh opening balance.

`Act.close()` hands off to `run_close_cycle`, which executes six gating phases (1 through 6 below). The safety probe in Phase 2 correlates the tail it needs before judging, so dynamic reaction targets are discovered there; `close()` runs no separate correlate first. Failures at each phase have well-defined recovery characteristics — the goal is that any partial-failure state is *safe* (no data loss, no inconsistent state, retryable).

Targets carrying a `before` cutoff never enter this pipeline. `run_close_cycle` splits the target list up front: `before` and `restart` are mutually exclusive (the call throws before touching the store), windowed targets take a dedicated branch (see [Windowed close](#windowed-close--prune-behind-a-snapshot) below), and the remaining full targets run the phases unchanged.

## Phase diagram

```mermaid
flowchart TD
  start(["close(targets)"]):::action --> P1["<b>1. Scan stream heads</b><br/>query_stats: the latest event per stream, tombstones and snapshots left out"]:::store
  P1 --> P2{"<b>2. Safety partition</b><br/>reactions caught up?"}
  P2 -- "behind (query_streams)" --> SK["skipped"]:::bad
  P2 -- "caught up" --> P3{"<b>3. Guard</b><br/>commit a tombstone"}
  P3 -- "ConcurrencyError:<br/>a writer got in" --> SK
  P3 -- "guarded at expectedVersion" --> P4["<b>4. Load restart seeds</b><br/>restart targets only, in parallel, while guarded"]:::state
  P4 --> P5["<b>5. Archive callbacks</b><br/>one at a time; a throw reaches the caller and the streams stay guarded"]:::external
  P5 --> P5b{"<b>5b. Re-check</b><br/>head still our guard?"}
  P5b -- no --> SK
  P5b -- yes --> P6["<b>6. Truncate and seed</b><br/>one transaction per stream: __snapshot__ to restart, __tombstone__ to retire"]:::store
  P6 --> CU["update the cache"]:::state --> EM(["emit closed"]):::good
```

## Phase-by-phase failure semantics

The framework's invariant: **at every stable state during close, the stream is in a coherent, retryable shape.** No matter where you crash, re-running close on the same target produces the same final result (idempotent) or skips it cleanly (already done).

### Phase 1 — Scan stream heads

Call `Store.query_stats(streams, { exclude: [SNAP_EVENT] })` for the whole target set, plus a second pass excluding `TOMBSTONE_EVENT` as well. The store returns the latest non-snapshot event per stream in a single round trip — on Postgres and SQLite this uses the existing `(stream, version)` index for an index-only path (see [ACT-639](https://github.com/Rotorsoft/act-root/issues/639)). A stream absent from the markers-excluded pass has no domain events left, so a previous close ran to completion and it is skipped (the call doesn't re-tombstone an already-closed stream). A stream that is *present* there but whose non-snap head is a tombstone was guarded and then interrupted — an archive callback threw, or the truncate failed — and is **resumed**: the existing guard's event id is reused, Phase 3 skips re-tombstoning, and Phases 4-6 run normally ([#1389](https://github.com/Rotorsoft/act-root/issues/1389)). That is what makes the retry documented in Phase 5 actually work. This **domain** head drives `max_id` (the safety probe — a subscription advances its watermark on domain events, never snapshots) and `last_event_name` (the restart-seed owner lookup).

A second heads-only pass — `query_stats(streams, {})`, snapshots included — supplies the guard `version`. The tombstone's optimistic lock must expect the stream's *actual* current version, which is one higher when a `__snapshot__` trails the domain head (`snap()` commits it into the next version slot). Sourcing the guard version from the domain head would make Phase 3 expect a stale version and skip the close whenever a terminal commit crossed a `.snap()` boundary ([#1356](https://github.com/Rotorsoft/act-root/issues/1356)). The kept entries become a `Map<stream, { max_id, version, last_event_name }>` consumed by the subsequent phases.

- **Stream has no domain events**: absent from the result map (no qualifying event). Phase 2's `safe` list excludes it. Result: stream untouched.
- **Stream has only a tombstone**: included in the result map (the head is the tombstone), then dropped by the explicit `head.name === TOMBSTONE_EVENT` filter in the consumer. Same outcome — skipped.
- **`query_stats` call fails**: close() throws to caller. Streams are untouched.

Before #639 this phase ran `N` parallel `query(backward: true, limit: 1)` calls — one round trip per stream. The new shape collapses to one call regardless of `N`, which matters most for bulk close jobs (hundreds of streams).

### Phase 2 — Partition by safety

For apps with reactions, we can't tombstone a stream that still has pending reactions in flight — those reactions would never run after the truncate.

Optimization: when the app has no reactions (no event maps to a lane), skip the safety probe entirely (every stream is safe). Most close operations on apps without reactions take this path.

Otherwise, walk `query_streams` (read-only — no leasing, no state mutation), keyset-paginating on the `after` cursor through every matching position so coverage doesn't depend on subscription count. The probe decides in core whether each subscription's `source` could match a target, using one rule for every adapter, and re-checks source and target in process for each row. For each subscribed reader's position, it marks any target that still has **pending work** behind that reader.

Pending work, not watermark lag — the two stopped being the same thing when correlate became the producer of the work mark ([#1487](https://github.com/Rotorsoft/act-root/issues/1487)). A subscription's watermark advances only over events that resolve to it, so a reader of two of a state's ten event types sits permanently below a head it has no reaction for, and reading that as "in flight" would skip every such stream forever. The probe therefore asks the row the same question `claim` asks: `at < correlated_at`. A row with no mark answers *unknown* and is read conservatively as pending, matching the legacy claim arm it shares a rollout with.

That question is only fair about events correlate has already resolved, so **the probe advances the read cursor to the head of the streams being closed before asking**. An uncorrelated tail raises no marks, so every reader would answer "caught up" about it — including the reader that does not exist yet, since the subscription a dynamic resolver would create is itself a product of correlating those events. Refusing to close instead would be worse than useless: the autoclose path fires *from* the event that reaches the terminal state, so its own trigger is routinely uncorrelated, and a retired stream gets no further commits to retry with. The catch-up is bounded (a fixed window, a capped number of passes), and whatever still sits above the cursor afterwards lands in `skipped` — the documented retryable outcome.

- **Reader has unconsumed work below the head**: target goes to `skipped`. Callable code can retry close after the reader catches up (e.g., on the next `"settled"` event); an `.autocloses` policy retries on its own the next day. A parked `.autocloses` reaction doesn't count: it reads the live head and consumes nothing, so `app.close` closes a stream it is waiting on.
- **Reader has consumed everything marked for it**: target is `safe`.
- **Probe fails**: close() throws. Nothing committed.

### Phase 3 — Guard with tombstones

For each safe stream, commit a `__tombstone__` event with `expectedVersion = lastVersion` from Phase 1. The tombstone serves two purposes:

1. **Concurrency check**: if another writer committed between Phase 1's scan and now, our `expectedVersion` won't match and we get `ConcurrencyError`. That stream moves to `skipped`.
2. **Block subsequent commits**: `action()` checks the head event before committing. If the head is `__tombstone__`, `action()` throws `StreamClosedError`. No new events can land on this stream from this point forward.

All guards run in parallel (`Promise.all`). Each result is independently bucketed: `guarded` (tombstone landed) or `skipped` (concurrency error).

- **Guard fails for some streams**: those go to `skipped`. The remaining guards continue.
- **No streams guarded**: close returns early with `{ truncated: empty, skipped }`. Other phases don't run.

After this phase, the framework's invariant is: **every stream in `guarded` has a tombstone at head and no concurrent writer can land an event on it.**

### Phase 4 — Load restart seeds

For each guarded stream where `target.restart === true`, load the final state. The seed's `meta.causation.event` names the last event it folds, so the snapshot still says which state the stream belongs to once its events are gone.

This phase runs *after* the guard, not before, by design. Loading state requires reading events. If we loaded before the guard, a concurrent commit could change the stream while we're reading; the seeded snapshot would be stale.

After the guard, no concurrent writer can interfere. The load reflects the exact state at the moment the stream was guarded.

The "owning state" for each stream is found via `event_to_state.get(last_event_name)`. The registry classification (`internal/classify.ts`) at Act construction builds this map: event-name → state-definition that emits it. The duplicate-event guard in `merge.ts` ensures one event maps to at most one state.

- **No state owns the last event** (deleted state, schema versioning gone wrong): we can't seed. The stream still gets tombstoned (no `restart: true` semantics), but a warning is logged. This is a degraded state — cold path.
- **The owning state carries `sensitive()` fields**: `restart: true` is refused for that stream *before* Phase 3, so nothing is written. The seed load is actorless, so every sensitive field would fold to the redaction sentinel and the truncate would then delete the real events and their `pii` sidecars — irreversible. Loading the seed *privileged* is not an alternative: that persists plaintext into `__snapshot__.data`, which `forget_pii` cannot reach (the reason `.snap()` is rejected at build time on such a state). Since the stream cannot be restarted, it is not closed either — the caller asked to keep the aggregate alive, and tombstoning it instead would be strictly more destructive than what was requested. The stream lands in `skipped` and an error is logged. Closing the same stream **without** `restart` works normally.
- **Load fails**: propagates to caller. Streams remain guarded but not truncated. Retryable.

### Phase 5 — Run archive callbacks

Sequential. Each `target.archive?` callback is awaited in turn.

```ts no-check
for (const stream of guarded) {
  const archiveFn = targetMap.get(stream)?.archive;
  if (archiveFn) await archiveFn();
}
```

Why sequential: archive callbacks frequently share connections (S3 client, etc). Parallel parallel writes can exhaust connection pools and produce nondeterministic failure modes. A user who *wants* parallelism can fan out in their own callback.

- **Callback throws**: propagates. Subsequent callbacks don't run. Streams remain *guarded but not truncated*. The caller can retry close — Phase 1's scan will find the existing tombstone, Phase 3 will detect the stream is already at the tombstone version (no-op guard), Phase 4 will reload (idempotent), Phase 5 will run archive *again*. Archive callbacks must be idempotent, or the user must tolerate retries.
- **Callback succeeds for some, fails for one**: same — subsequent streams don't truncate. Retryable.

After this phase: archive completed (or partially completed); streams still tombstoned but not truncated. Safe state.

### Phase 5b — Re-check the head

Before truncating, one `query_stats(guarded, {})` reads each stream's true head (markers included). A stream whose head is no longer this close's guard tombstone is dropped from the truncate and reported in `skipped`. See [Overlapping full closes](#overlapping-full-closes) for when that happens.

### Phase 6 — Truncate + seed

Atomic per-stream transaction. For each guarded stream:

```sql
BEGIN
  DELETE FROM events WHERE stream = ?
  INSERT INTO events (...)  -- the seed: __snapshot__ if restart, __tombstone__ otherwise
COMMIT
```

Truncate is event-log work only: it never touches the subscriptions table, for a retire or a restart ([extension points](./extension-points.md)). A restart needs its row, because the per-aggregate shape `.to(event => ({ target: event.stream }))` makes target names and stream names collide, and dropping the row would stop that aggregate's reactions on the stream the restart keeps alive ([#1398](https://github.com/Rotorsoft/act-root/issues/1398)). A retired stream's row stays too, inert: the tombstone refuses commits, so nothing raises its work mark and `claim` never returns it. It keeps each reaction's final watermark; reclaiming those rows is an operator's choice ([production checklist § 14](../guides/production-checklist.md#14-retired-streams-leave-their-subscriptions-behind)).

For a retire, the orchestrator also forgets the target in its in-process dedup, so a later re-opened stream of the same name is re-subscribed. Static targets are exempt: they are subscribed once at init and never re-opened through the dynamic path, so a full close retires them until the next process start.

The seed is not optional. After truncate, the events table for this stream has exactly one row — either a snapshot (allowing future actions to start fresh from it) or a tombstone (closing the stream permanently).

The result map contains `{ deleted: count, committed: <the seed event> }` per stream. The cache is then updated:

- **Restart**: `cache.set(stream, { state: seed, version: 0, event_id: seed.id, patches: 0, snaps: 1 })`. Future loads serve the seed state from cache.
- **Tombstone**: `cache.invalidate(stream)`. The cache is cleared; future loads will see only the tombstone and `action()` will throw `StreamClosedError`.

- **Truncate fails for one stream**: that stream's pre-truncate state is preserved (transaction rolled back). Other streams continue. The failed stream is still safely guarded — retryable.

## Overlapping full closes

Phase 1's resume rule (#1389) reads "a tombstone at head with domain events below" as an interrupted close. A close that is merely *still running* (parked in its archive callback, say) leaves the stream in exactly that state. So a second full closer arriving in that window used to resume the first one's guard, archive, and truncate, and the first closer then truncated again. With `restart: true` that late truncate deleted any commit accepted on the stream the second closer had reseeded ([#1738](https://github.com/Rotorsoft/act-root/issues/1738)).

Two things now prevent that:

- **The per-stream close lock covers the full path too.** The same process-local lock the windowed branch uses (see [below](#why-there-is-no-head-guard-but-there-is-a-per-stream-lock)) is taken for every stream a full close targets, for the whole of Phases 1-6, in sorted order so two batches can't deadlock. A second closer in the same process, including a manual `app.close` racing an autoclose terminate close on one Act instance, waits, then finds the stream already closed and does nothing.
- **Phase 5b re-checks the head before truncating.** The lock is process-local, so a closer in another process can still resume the guard, finish first, and reseed. The original closer then sees a head that is no longer its guard and skips the truncate, so it never deletes what the other closer left or a commit accepted after it.

What remains across processes: both closers can run their archive callback, since archiving happens before the re-check. Archive callbacks must already be idempotent for the retry case (Phase 5), and that requirement covers this one too. A store-level exclusive close would remove it, at the cost of new `Store` surface.

## Idempotency

Calling `close()` on an already-closed stream is a no-op:

1. Phase 1's `query_stats` returns the head — which is `__tombstone__` — but the consumer loop drops any entry whose `head.name === TOMBSTONE_EVENT` so we don't re-tombstone an already-closed stream
2. Phase 1's result map doesn't include this stream
3. Phase 2's `safe` list doesn't include this stream
4. Result: stream isn't in `truncated`, isn't in `skipped` from a concurrency error — it's just absent

For a stream that's been *restarted* but not tombstoned (one `__snapshot__` event at v=0), Phase 1 calls `query_stats` with `exclude: [SNAP_EVENT]` so the snapshot is filtered out server-side — leaving the stream absent from the result map. Without a head, Phase 2 doesn't include the stream in `safe`, so the restarted-but-empty stream stays untouched. To force-tombstone a restarted stream, commit at least one domain event first.

## Windowed close — prune behind a snapshot

A full close is a lifecycle ending: the stream is done, freeze it, archive it, tombstone it. `app.close([{ stream, before: cutoff }])` closes the books on a **rolling window** instead: the stream stays live and keeps accepting actions, but the prefix of events older than the cutoff is deleted from the operational store. Nothing is seeded, nothing is tombstoned, and the subscriptions table is untouched.

What makes this safe at all is that loads are snapshot-anchored. On a cache miss `load()` replays with `with_snaps: true` and resets state at each `__snapshot__`, so events before the latest snapshot contribute nothing to any load result. Deleting a prefix behind a real, app-written snapshot cannot change what `load()` returns — there is no history rewrite and no synthesized boundary. This is the same anchoring that distinguishes the primitive from Marten's `CompactStreamAsync`, which synthesizes a snapshot inside the store call; the closest relative is EventStoreDB's `$tb` (truncate-before), the same prefix-delete idea. The precondition follows directly: the state must snapshot (`.snap(...)`), because without snapshots there is no boundary to anchor on.

`run_windowed_closes` (in `libs/act/src/internal/close-cycle.ts`) runs the min-watermark probe once, then processes each target under a **per-stream lock** (see below):

1. **Min-watermark probe.** A read-only `query_streams` walk — same pagination and conservative in-process source matching as the full path's Phase 2 — folds the minimum subscription watermark per target stream. This becomes the `max_id` cap handed to the store: the boundary snapshot may never sit above what the laggiest consumer has read. When the app has no reactions at all, the probe is skipped entirely; nothing can lag.
2. **Prune-pending probe.** Inside each stream's critical section, a read-only query resolves the boundary the truncate *would* pick — the latest `__snapshot__` with `created < before` (and, when capped, `id <= max_id`) — and asks whether any event sorts below it. No qualifying snapshot, or a boundary that is already the earliest event, means there is nothing to prune: the stream is reported in `skipped` and the archive is not run.
3. **Archive.** The per-target `archive` callback runs against the cutoff, only for streams the prune-pending probe accepted. The prefix being archived is immutable (see below), so the callback reads stable history even while the stream keeps committing at the head.
4. **Boundary truncate.** A `Store.truncate` call with `{ stream, before, max_id }`. The store finds the closest safe boundary — the latest `__snapshot__` with `created < before` and, when `max_id` is given, `id <= max_id` — and deletes events below it, keeping the snapshot and everything after it.

### Why there is no head guard, but there is a per-stream lock

The full path tombstone-guards each stream so the archive callback runs against a frozen stream — necessary when the *whole* stream is about to vanish. The windowed branch needs no guard against **appends**, because the cutoff is always in the past. A concurrently-written snapshot carries `created = now`, so it can never qualify as the boundary; once the cutoff is fixed, the boundary snapshot is fixed, and the prefix below it is immutable. Concurrent appends land at the head, above the boundary, where the prune never reaches. Consumer safety doesn't need the guard either — it comes from the `max_id` cap: a lagging reaction degrades the prune to a smaller prune (or a no-op), never to data loss.

**What the cap reads** ([#1520](https://github.com/Rotorsoft/act-root/issues/1520)). A watermark alone stopped answering "how far is it safe to prune?" when correlate became the producer of the work mark: a subscription advances only over events that resolve to it, so a reaction covering a subset of a state's events sits permanently below the head with nothing pending. Capping at that frozen watermark meant a retention window pruned almost nothing, every time, with no error and no `skipped` entry. A consumer with unconsumed work (`at < correlated_at`) still caps at its watermark, exactly as before — the fail-safe property is unchanged. A consumer that has consumed everything marked for it caps at the **correlate checkpoint** instead: not at infinity, because events above the checkpoint have not been resolved yet and a mark for them may still be coming, so pruning past it could delete work a consumer is about to be told about. The cycle catches correlation up first so that bound is as generous as it can honestly be. An unmarked row keeps the conservative watermark cap. The cache also stays warm: current state is unchanged by construction, so there is nothing to invalidate.

The guard-free design assumes a **single closer per stream**, and that assumption doesn't hold on its own ([#1222](https://github.com/Rotorsoft/act-root/issues/1222)). An autoclose windowed close runs under the `__autoclose__:X` drain lease, but a manual `app.close([{ stream: X, before }])` calls `run_close_cycle` directly and never takes that lease — so both can enter the windowed branch for the same stream at once, and each would fire the user's `archive` callback against the same prefix (a double S3 upload / double JSONL append). The orchestrator threads a **process-local per-stream lock** into the cycle (shared across `app.close` and the drain's `on_close`, since both run on the same Act instance). The full path takes the same lock (see [Overlapping full closes](#overlapping-full-closes)). Windowed work for a given stream serializes behind it; the second closer through runs the prune-pending probe, sees the prefix has already been pruned (the boundary is now the earliest event), skips its archive, and lands in `skipped`. Different streams still proceed in parallel. This coordinates archive at-most-once per pruned range without reintroducing a store-level guard or changing the days-only, prune-not-retire semantics.

### Skipped semantics and result shape

A stream with no qualifying snapshot (never snapshotted, or every snapshot is younger than the cutoff or above the `max_id` cap) is a no-op: the store leaves its events untouched and omits it from the truncate result, and `run_windowed_closes` reports it in `CloseResult.skipped` — the same bucket the full path uses for pending-reaction and concurrent-writer skips. Retry after the next snapshot lands.

Streams that did prune appear in `CloseResult.truncated` with two windowed markers: the entry echoes `before`, and `committed` is the **surviving boundary snapshot** — an event the app wrote earlier, not a new seed. Consumers of the `closed` lifecycle event use the `before` field to distinguish prunes from full closes. Mixed target lists work in one call: windowed entries and full entries land in the same `truncated` map, skips from both branches in the same `skipped` array.

## Online close-the-books

`Act.close(targets)` is the **explicit** close path — the operator hands the framework a list of stream names, the cycle runs once, the streams get truncated. Online close is the **declarative** version of the same primitive: a state declares a close policy, and the framework retires eligible streams without anyone calling `close`. As of [#1090](https://github.com/Rotorsoft/act-root/issues/1090) it is no longer a background sweep. `.autocloses(policy)` compiles to an internal **reaction** that rides the same drain the rest of the app already runs, and that reaction reuses `run_close_cycle` (phases 0–6 above) when a stream finally qualifies.

### Surface

Two state-builder declarators:

- `.autocloses(policy)` — a declarative `AutoclosePolicy` object (`{ is, after, reaches, or, keep }`). The terminate fields (`is` / `after` / `reaches` / `or`) decide when a stream's lifecycle ends; `keep: { days }` is the independent rolling-window variant that stages [windowed closes](#windowed-close--prune-behind-a-snapshot) while the stream stays open (see [the close-policies guide](../guides/close-policies.md#keep--days---the-rolling-window)). The opaque function-predicate form is gone; see [the migration note in the close-policies guide](../guides/close-policies.md#migrating-from-the-function-predicate-form).
- `.archives(fn)` — `(stream, head, before?) => Promise<void>`. Optional companion. On a full close it runs while the stream is guarded but **before** truncate so the host can persist events to durable storage (S3, cold tier) before the tombstone lands. On a windowed close the third argument carries the cutoff (absent on full closes): archive the events older than `before` — the prune deletes a subset of them (the prefix below the boundary snapshot), so archive plus live stream always equals full history.

Both are state-level (one per state, last-write-wins, mirror of `.snap` / `.discloses`). Absent → the state opts out of online close entirely; the orchestrator synthesizes no reaction for it and pays nothing.

### Autoclose as a synthesized reaction

At build time (`act().build()` synthesizes the reaction once the registry is fully merged — before the orchestrator classifies it, so its dynamic resolver is discovered and its target subscribed), the builder walks every state that declared `.autocloses(policy)` and injects one reaction registered against every event that state owns, or, when every path of the policy needs the head to be an `is` event (the top-level group has an `is`, possibly with `after` or `reaches`; the `or` block, if any, has only `is`; and there is no `keep`), only against those `is` events: no other event can close the stream, so the rest never mark work for it. The registry is then frozen; the orchestrator never mutates it. The handler doesn't sweep anything — it fires when the aggregate commits, evaluates the policy against the aggregate's **live head**, and either closes, defers, or does nothing.

The subtle part is *where* the reaction runs. It runs on a **synthetic per-aggregate stream**: `target = __autoclose__:<stream>`, `source = <stream>`. Keeping the autoclose lease off the aggregate's own watermark is load-bearing — if it shared a watermark with the aggregate's other reactions, an autoclose deferral would hold all of them back too (a deferral parks the whole stream). The synthetic target isolates the autoclose lease so it can defer freely; the close still *targets* the aggregate.

```mermaid
flowchart TD
  E["the aggregate commits an event"]:::event -- "reaction on<br/>__autoclose__:‹stream›" --> W{"in the off-hours<br/>window?"}
  W -- no --> D1["defer until the window opens"]:::reaction
  W -- yes --> Q{"a live domain head?"}
  Q -- "no: already closed" --> R1["return"]
  Q -- "head and count (query_stats,<br/>tombstones and snapshots left out)" --> P{"policy holds?"}
  P -- "policy(aggregate, head, count)" --> C1["CloseSignal: close the stream,<br/>and look again in a day"]:::good
  P -- false --> K{"keep: oldest event<br/>past the cutoff?"}
  K -- yes --> C2["CloseSignal with before:<br/>prune behind a snapshot"]:::good
  K -- "no, or no keep" --> F{"a future<br/>due time?"}
  F -- yes --> D2["defer until the earliest: the after cooldown or the keep age-out"]:::reaction
  F -- no --> A["ack: the next event re-triggers"]
  C1 --> RC["the drain runs the close cycle"]:::store
  C2 --> RC
  RC --> EM(["emit closed"]):::good
```

Because the policy is re-evaluated against the live head on every visit, a **reopened** stream re-evaluates correctly: a ticket resolved and then reopened has `Opened` at head, so an `is: "Resolved"` policy no longer holds and the stream is not closed. The handler runs with `blockOnError: false` and `maxRetries: 3` — a transient `query_stats`/store error retries rather than quarantining the synthetic stream, and a stream that vanishes mid-cycle (a competing worker truncated it) yields an empty `query_stats` result and the handler simply returns.

A `keep` policy rides the same reaction with two additions. Its `query_stats` call also fetches the **tail** and excludes snapshots along with tombstones — the prune decision keys on the oldest *domain* event, because after a prune the oldest surviving row is the boundary snapshot, whose age says nothing about whether another prune would be productive. When the terminate predicate matches, the full close wins (precedence unchanged). Otherwise, if the tail has aged out of the window (`tail.created < now − keep`), the handler stages a `CloseSignal` with `before = now − keep` — a windowed close through the same `on_close` path. And when neither fires, the defer due-time is the earliest of the two derivable instants: `head.created + after` (the terminate cooldown opening) and `tail.created + keep` (the moment the oldest surviving domain event ages out). The off-hours `autocloseWindow` gate applies before any of this, unchanged.

### Defer, not poll

When the policy hasn't matched yet but has a time component (`after`), the handler throws `DeferSignal(head.created + the minimum `after` window in days)` — the earliest instant the time gate could open. That becomes a `HandleResult.defer`: the drain does **not** advance the watermark and does **not** bump `retry`, persists the due-time with the cycle's `Store.ack` (a `due` entry), and `claim` skips the synthetic stream until the due-time passes. The persisted `deferred_at` is the correctness mechanism — it holds across every competing worker. A per-worker `DeferTimer` runs the local drain at the due-time, so a deferred stream on an idle app fires with no further calls. It clamps long horizons to `setTimeout`'s ~24.8-day ceiling; a drain woken early claims nothing and re-schedules the timer for the remaining span, since the persisted column is what actually gates the re-claim. Policies with no time gate (`is` / `reaches` only) don't park on a due-time at all — they ack and wait for the next event on the aggregate to re-trigger.

**The schedule is persisted atomically with the cycle's acks.** Drain finalization is a single `Store.ack` call: leases that processed successfully ack (watermark advances), and leases that deferred ride the same batch marked with `due` — the adapter applies both in one transaction. A cycle's outcomes therefore can never land partially: if the finalize fails, *nothing* landed — close requests were not acked (so they redeliver), no watermark moved, no schedule was written — and the ordinary failure path takes over: the error feeds the circuit breaker (surfacing on the `error` lifecycle event), the controller stays armed, and the drain retries on its own after the breaker's `cooldownMs` (never before the cycle's leases expire), even on the default lane and before the breaker opens. On the retried cycle everything redelivers: the close lands, the handler re-throws its `DeferSignal` (the due-time is derivable from the triggering event, so it resolves to the same instant), and the schedule persists. The failure mode is one early redelivery, never a stalled recurrence or a lost close. The same reasoning covers a worker that crashes mid-finalize: nothing landed, so the first drain after restart (controllers arm at construction) redelivers and finalizes again.

When the policy *does* match, the handler throws `CloseSignal({ stream, archive, at: head.id - 1, defer: one day })`. `build_handle` turns it into a `HandleResult.close`: the drain holds the terminal event pending and parks the synthetic reaction for a day, and `DrainController.on_close` hands the target to the orchestrator's `run_close_cycle`. The safety probe skips `__autoclose__:` rows, so the parked reaction doesn't block its own close. A day later it looks again: a closed stream has no live head left, while a close that was skipped (another reaction still behind) or whose archive threw runs again. From there the explicit-close phases run unchanged: safety partition, tombstone guard, archive-while-guarded, atomic truncate, then `emit("closed", result)`.

The crucial composition is the same as before: **online close doesn't reinvent any phase.** It reaches the candidate a different way (a reaction firing on commit, deferring across the cooldown) but closes through the identical `run_close_cycle` machinery `app.close` uses.

### Config knobs

`.autocloses` still reads a handful of `ActOptions`, validated at `act().build()` (a `ZodError` at build, never on the first cycle):

- `autocloseWindow` — optional off-hours gate, `{ start, end, timeZone? }`. When the current hour is outside `[start, end)` the handler defers to the exact instant the window next opens (`next_window_open`, DST-correct via `Intl`) — derived from the window itself, no polling cadence. A fixed polling cadence could keep missing a short window; deriving the instant from the window can't. Hours are `[0, 23]` integers in `timeZone` (IANA, default UTC); `start > end` is an overnight window. Omit to evaluate on every commit. On a DST spring-forward day whose `start` hour is skipped (e.g. `start: 2` in `America/New_York` on the March transition, where 02:00 local never occurs), the window still opens at the gap's replacement instant — both `in_autoclose_window` and `next_window_open` admit it, so autoclose defers ~1 h to that instant rather than being disabled for the whole ~24 h day.

### Latency

A stream closes shortly after it qualifies, not on a fixed sweep boundary: the reaction fires on the aggregate's own commits, and for `after`-style cooldowns the persisted defer wakes the worker at the exact cooldown instant (modulo the off-hours window, which parks the re-check until the window opens). Eligibility still means "old" — terminal-plus-grace or past a retention age — so the close lands when the cooldown elapses rather than "right this second."

### What's NOT online-close

- **Restarting** streams. An online terminate always tombstones — `restart: true` is an explicit-close-only feature. Hosts that want "rotate this stream every 24h" run an explicit `app.close({ stream, restart: true })` from their own scheduler. (A `keep` prune is not a rotation either: it deletes a prefix behind an existing snapshot, never seeds anything.)
- **Cross-state coordination**. Each state's policy sees only its own aggregate's head. There's no "close stream A only if stream B is closed" primitive — the host runs that policy explicitly if they need it.
- **Arbitrary conditions**. The declarative policy derives a due-time and a terminal set; conditions it can't express (per-stream metadata, a saga waiting on the *absence* of an event) belong in your own logic or scheduler calling `app.close`.

### Pointers

- `libs/act/src/internal/autoclose-reaction.ts` — autoclose-reaction synthesis (`__autoclose__:` synthetic stream, off-hours gate, defer-to-cooldown, `CloseSignal`); `libs/act/src/act.ts` — the `DrainController.on_close` → `run_close_cycle` wiring
- `libs/act/src/types/errors.ts` (`DeferSignal`) / `internal/reaction-dispatch.ts` (`CloseSignal`) — the control-flow signals a reaction throws to defer or close
- `libs/act/src/internal/defer-timer.ts` — the per-worker wake optimization over `stream → due-time` (clamped to `setTimeout`'s ceiling)
- `libs/act/src/internal/autoclose-policy.ts` — `AutoclosePolicy` schema, `compile_autoclose_policy`, `policy_after_windows`, `policy_keep_days`
- `libs/act/src/internal/config.ts` — the `autocloseWindow` schema, checked with `check("autoclose", options)` (the single home for every option bag); `libs/act/src/internal/autoclose-window.ts` — `in_autoclose_window` / `next_window_open`
- `libs/act/src/builders/state-builder.ts` — `.autocloses` / `.archives` declarators
- `libs/act/test/autoclose-reaction.spec.ts` — synthesized-reaction behavior (immediate close, live-head reopen, cooldown park, threshold, off-hours defer, rolling-window prune/defer)
- `libs/act/test/autoclose-policy.spec.ts` / `autoclose-builder.spec.ts` — policy compilation + declarator validation
- `libs/act/test/defer.spec.ts` / `defer-timer.spec.ts` — the `defer` outcome and the wake timer
- `libs/act-tck/src/store-tck.ts` → "autoclose end-to-end" — adapter integration, run against every store
- [Online close-the-books policies](../guides/close-policies.md) — operator-facing guide for writing policies

## Pointers

- `libs/act/src/internal/close-cycle.ts` — phase-by-phase orchestration, `run_close_cycle`, and the windowed branch `run_windowed_closes`
- `libs/act/src/act.ts` — `Act.close()` — wires correlate + cycle + emit
- `libs/act/src/types/errors.ts` — `StreamClosedError` thrown by `action()` on tombstoned streams
- `libs/act/test/close.spec.ts` — happy-path and failure-mode coverage
- `libs/act/test/close-windowed.spec.ts` — windowed-branch coverage (prune + live stream, lagging-consumer cap, no-snapshot skip, cache untouched, mixed targets)
- `libs/act/test/property/close.property.spec.ts` — close idempotency under random workloads
