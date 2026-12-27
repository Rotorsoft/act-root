# Debug Wave — standing invariants

The facts a hunter must not violate and the mechanics that have cost waves real time. A red test that works only by contradicting a line here is testing a fantasy, not a bug.

**Only the main agent reads this file.** It pastes the `[all]` lines and the lines tagged for a lens into that hunter's brief. Tags: `[all]` `[drain]` `[correlate]` `[close]` `[store]` `[inmemory]` `[act-pg]` `[sqlite]` `[restore]` `[cache]` `[pii]` `[builder]` `[config]` `[http]` `[ops]` `[sse]` `[notify]` `[tck]` `[toolchain]` `[probe]`. The history is in [bug-log.md](bug-log.md).

**Size limit: 150 lines and 20 KB** (`wc -lc invariants.md`). A new line that would go over replaces or merges an old one.

## How to judge a finding

- [all] **Read what the commit that added the code already tried** before proposing a fix. Re-proposing a rejected design wastes the finding (#1594's first fix re-proposed the walk #1570 had replaced).
- [all] **A finding that needs a type cast or private-state mutation says so plainly.** The types reject many of these at compile time.
- [all] **Misuse is prevented, not tested.** A scenario only a misconfigured app reaches isn't a bug, whatever the red test says. Judge by how the API is meant to be used, not by what the types allow. If the misuse gets through, report the smallest safe default or guard that stops it (#2683), never an optimization or a test of the misused path. Wave 34's three such findings were all rejected.
- [all] **Practical bar first.** Say what a normal app does to hit it and what its user sees. A contrived combination is an edge case, not a release blocker.
- [all] **Work that recovers by itself isn't a bug.** Before filing, list every way the work comes back (the next commit, the `start_correlations` poll, a restart, a lease running out, `app.reset`, `app.unblock`) and say which you ran. If one covers it, don't file: a short delay after a crash is accepted (#2815, #2816). #2813 passed: a resolved stream gets no more commits, and neither poll nor restart closed it.
- [all] **Check the supported topology before calling it a bug or designing a fix.** Two apps on one store contradicts "one store belongs to one application" (#2796's sidecar half): the fix was the stale doc line. A bad configuration gets an error or a warning (#2798), never new machinery.
- [all] **A new refusal at build can stop a working app on a patch release.** #2813: #2802 refused a config that was right mid-migration. Ask which correct app uses the value today, including one halfway through a change.
- [all] **Names are basic ASCII by convention.** A non-ASCII or half-emoji name isn't a finding; `+`, `.` and `(` are in scope. A payload with half a surrogate pair is refused by Postgres, and that's the whole story.
- [all] **Verify the build artifact, not just the source.** CI ran the `act` CLI from `src/`, so a double shebang in `dist/` shipped for four releases (#1775). Check that the CI job you rely on ran: a path filter skipped `ci` and `node-compat` (#1778).

## Domain facts

- [all][drain][correlate] **Global event ids are strictly monotonic.** An argument that needs a future commit at a lower id ("the scan skips it") is invalid. This killed #1254.
- [drain] **The `fetch_window_at` fallback is load-bearing.** In `drain-cycle.ts`, `entry.fetch.events.at(-1)?.id || fetch_window_at` lets an empty-fetch stream advance so settle converges; `?? lease.at` hangs the notify and scope suites.
- [all] **No built-in dedup, by design** (`concurrency-model.md`). "The same event could be delivered twice" isn't a bug: at-least-once with idempotent consumers is the contract.
- [drain] **Backoff is a persisted per-stream schedule** (#1262). A retry persists `deferred_at = now + delay` through a due-marked `ack` and releases the lease; every worker honors it, `retry` moves once per real attempt, and the stream blocks after `maxRetries` attempts whatever the worker count. The due-ack carries the climbing `retry`; an explicit defer passes `retry: -1`. Don't re-report the old per-worker amplification.
- [drain] **The retry budget is spent on the error path, and at claim** (#1418). A handler that overruns its lease never throws: its ack is dropped (`WHERE leased_by = by`) and the next claim raises `retry`. So `retry` climbing while the watermark stays put is the budget accruing, not a store bug. Claim blocks when `blockOnError` and `retry > maxRetries`; don't "fix" it to `>=`, since the last attempt reaches `retry === maxRetries`. An evicted holder can't repair this (its `ack` and `block` are no-ops), which is why the check runs at claim.
- [drain] **Every early return in the drain finalize answers "does this stream block?"** The fetch-error branch skipped `budget_exhausted` (#1774), like #1418's lease-lost path.
- [drain] **Anything that can throw inside a dispatcher's `catch` escapes per-stream accounting.** #2015: parsing a `DeferSignal` there turned a `ZodError` into a store failure. Every branch ends in `finalize`, never a throw.
- [drain][store] **A held lease excludes its own holder from `claim`** (no `leased_by = by` exemption). "The worker picks it up next pass" is wrong while its own lease lives; a `leaseMillis: 1` test can't see this class.
- [drain][correlate] **"Nothing found" isn't "nothing left" when the scan was bounded.** Correlate disarmed on a page with no target (#1669); drain disarmed on an empty claim caused by its own held lease (#1670). #1278/#1296 are the same within one finalize. Before trusting a "caught up" short-circuit, ask what else returns empty: a bounded window, a lease this worker holds.
- [drain][correlate] **A write after an await checks that nothing changed during the await.** A renewal reply overwrote a shutdown's release (#2017); an empty scan lowered the armed flag over a wake that landed mid-call (#2016). Guard with a generation counter, not the result alone.
- [drain][close] **A reaction that consumes its trigger before an action that can be refused loses the trigger** (#2474: autoclose acked, the close was skipped, nothing re-triggered). A refusal or skip must leave something that brings the work back.
- [correlate] **An `Act` reads the store for reaction work only after something says there is some:** its own commits, notify, the poll, close's catch-up. A public `correlate()` or `drain()` doesn't arm it (#1517). With `listen: false` and no poll, an instance is deaf to other processes once a pass finds nothing.
- [correlate][drain] **Every loop that reaches the store reads the breaker,** including ones a newer scheduler drives (#2729: the poll reached the store through settle's correlate).
- [correlate][act-pg] **On Postgres, an empty `SKIP LOCKED` claim doesn't prove there's no work.** A peer's write held the row the owner was claiming (#2774). When a worker writes rows it can't drain, ask whose claim its lock can empty.
- [correlate][restore] **A cursor keyed to event ids must move when the ids do.** `restore` renumbered from 0 and left the correlate checkpoint (#1772). When a path rewrites, renumbers or truncates the log, list every stored event id (watermarks, checkpoint, keyed correlator rows, `max_id` caps, cache `event_id`s). A bug wrong the same way on every adapter needs a contract-level TCK case.
- [restore] **A remap that passes unmapped values through collides once ids restart from 0** (#2451: a causation id whose cause was closed kept an id that now names another event). Put the TCK case's id inside the restored range.
- [restore][store] **A restore, scan or backup walk is a read with its own filter defaults.** #1671's scan omitted `with_snaps`, and the synthetic `EventSource` in every restore test ignored it. Check a walk's query literal against the adapters' defaults; distrust tests that only use a hand-rolled source.
- [store] **`with_snaps` gates `__snapshot__` only, never `__tombstone__`.** A literal that filters `names: [TOMBSTONE_EVENT]` without `with_snaps` (`drop_closed_streams`) is correct.
- [store] **Framework `query_streams` walks are paged** through `walk_streams` (#1371), not the store's default `limit: 100`. The audit stat scan excludes `SNAP_EVENT` but not `TOMBSTONE_EVENT` on purpose (#1374): a tombstoned stream is closed.
- [store] **`limit: 0` means different things on different reads, both documented.** On `Store.query` it means no limit (every adapter guards with a falsy check). On `query_streams` and `query_stats` it returns no rows (TCK-pinned). With `limit: 0` correlate's full-page check behaves; only an empty log stays armed, which is harmless.
- [store] **A read split into pages is no longer one snapshot, and a `LIMIT` can change its plan** (#2737). Bound a multi-statement read by the head at its start, and EXPLAIN a changed read on a table other streams share (#2739).
- [store] **`created` doesn't follow `id`.** Restore keeps source timestamps, so time bounds are filters, never id-ordered early breaks (#1258).
- [store] **Fairness is store-internal.** Each adapter computes `fair = lagging>=2 ? max(1, floor(lagging/4)) : 0` inside `claim`; exposing it on the claim interface was rejected.
- [store][act-pg] **A port field typed `number` can be narrower in SQL** (#2452: `priority` is `int` in Postgres, so `1.5` stopped correlate). Try a fraction and a value past int32.
- [act-pg] **`UPDATE … FROM` with several source rows for one target picks one arbitrarily** (#1672). A batch over `jsonb_array_elements` must aggregate or dedupe. The bug shows only when two or more source rows qualify, so the stored value must sit below at least two incoming ones.
- [store][sqlite] **SQLite's `deferred_at` is a fixed-width ISO-8601 UTC string, not a divergence.** Same format on both sides, so lexical order is time order; `query_streams` reports ms like the others. (Gap, not a bug: the differential TCK row omits `deferred_at` and `leased_until`.)
- [store] **Clock skew bites only when an absolute instant from one clock is judged on another.** A duration (`Date.now() + leaseMillis`, a delay timer) is immune. `deferred_at` is now judged on the claiming worker's clock (#1753, #1769); leases stay on the database clock, where they're set and checked. Ask which clock wrote the value and which reads it.
- [inmemory] **Some InMemory shortcuts are legitimate.** It's single-process and dev/test only; `notify` is unimplemented. Check whether the doc-comment declares a behavior best-effort or capability-gated (`source_matches` may return a superset) before calling it a divergence.
- [inmemory][probe] **An idle worker on InMemory never sees another instance's commits.** A control that commits from a peer reads 0 by design; revert the suspect line instead, or use Postgres with notify.
- [close] **Close surfaces are days-only.** Never ms, seconds or minutes; the one-day floor is deliberate.
- [close] **Windowed close prunes, it doesn't retire.** It deletes only below the closest safe `__snapshot__`; no tombstone, subscriptions and cache untouched. No qualifying snapshot means `skipped`, not an error.
- [close] **After a prune or restart, a stream's first snapshot is its base, not a cache** (#2473). Before dropping a snapshot, ask whether anything of the stream comes before it.
- [close] **A "resume the interrupted X" path must tell a crashed original from a live one** (#1738: a slow concurrent close leaves the same tombstone as a crashed one).
- [pii][close] **A sensitive state can't declare `.snap(...)` (build error), but `close({ restart: true })` still seeds a `__snapshot__`** with a default-denied fold holding `[REDACTED]` (#1397). PII can't resurrect from it, but don't assume a PII state never snapshots.
- [pii][builder] **Date typing is schema-driven; Zod parses** (#1570). Don't propose a hand-rolled walk; it was replaced for punting on arrays, records and unions. `dateReviver` is no longer used by any adapter; the live code is `event_tags`/`pii_date_reviver` in `event-builder.ts`. What holds: a value's runtime type never depends on its column or on `pii_encryption`. The open problem is that the read schema doesn't describe what's stored (sensitive keys live in `pii`).
- [builder] **A merge that spreads then re-lists is an allow-list.** `merge_into_existing` keeps the first partial's value for any `State` field it doesn't name (#1645). When a field lands on `State`, check the literal; `pii_aware`/`message`/`view` escape only because `build_events` re-derives them.
- [builder][http] **Validate once.** A transport that parses and hands the output to `app.do` runs transforms twice (#1739); a transform that counts its calls shows it.
- [config] **`??` over a field whose schema admits `0` is usually wrong at a fallback** (#1647: `leaseMillis: 0`). Ask whether `0` is a value or an absence.
- [config] **A truthy check on an optional string treats `""` as absent** (#2019: `lane: ""` skipped the guard the dynamic path caught). Two paths checking one field use the same test.
- [config] **`{ ...DEFAULTS, ...options }` over a `Partial<>` lets `undefined` replace a default** (#2477: an unset env var made a schema named `"undefined"`). Drop undefined keys and parse.
- [config][sse] **A dedup that keeps the first registration drops what later callers ask for** (#2643). Check that every option of a deduped call is merged.
- [http][ops] **Per-request isn't per-operation** (#2645: one idempotency key shared by every mutation in an `httpBatchLink` request). Ask what batching does to request-scoped values.
- [ops] **When a claim's reply lands isn't when the claim landed.** With an async store the loser's `false` can arrive first; mark before awaiting (#1742).
- [sse] **`wire_safe` is a wire transform, not a state transform.** It turns `undefined` into `null` and drops symbol keys, so applied to cached state it breaks #1471 (cached state untouched) and #1473 (the `OVERLAY_KEYS` carry). Any #1646 fix keeps both.
- [sse][notify] **A host observability callback needs the same containment as a data callback** (#1674: a throwing `onOverlayMiss` took out recovery and another stream's publish). Containment doesn't follow a hook onto a new path.
- [drain] **Lifecycle listeners are contained, not fatal** (#1373). A throwing `acked`/`blocked`/`closed` listener is logged; the cycle finalizes and no breaker `error` fires. `on_close`'s whole close (load, tombstone, archive, truncate) is contained too (#1376, #1388), so a real `StoreError` there is swallowed.
- [all] **Breaker classification depends on adapter wrapping,** so a mock rejecting with `StoreError` proves nothing (#2018: act-pg's `truncate` rethrew raw driver errors). Prove it with a real fault (a lock plus `statement_timeout`).
- [ops] **Operator housekeeping covers the rows the framework makes for itself** (#2730: reclaim missed `__autoclose__:` targets). "Another component does it" is a claim to check.
- [tck] **A published test kit runs without this repo's vitest globals** (#2453). Prove it from a fresh project on vitest's defaults.
- [restore][store] **A pager that stops only on a short page loops on a source that ignores the page filter** (#2472). Stop on no progress, and test sizes at and around the page size.

## Mechanics that bit us

- [probe] Postgres for tests is on **5431**: `postgres://postgres:postgres@localhost:5431`, container `act-pg`.
- [probe] Vitest ignores specs outside the project root. Write probes into the package's `test/` folder as `_probe_<lens>.spec.ts`, run, delete.
- [probe] **`store(adapter)` and `cache(adapter)` are ignored once set.** Without `await dispose()()` between tests a probe runs on the first test's store and a red case reads green (#1743). Use `sandbox`/`fixture`.
- [probe] **`sandbox()` takes `{ actOptions: {...} }`, and its app gets a scoped store.** A bare `{ autoSettle: false }` does nothing, and the singleton `store()` in a sandbox test is a different, empty store: query through `app.query_array`. Both cost wave 25 a false "correct by design" (#1706).
- [probe] **A concurrency test contains the concurrency.** Mocking the losing side's return value restates the hypothesis (#1418's first tests). Lease theft reproduces with two `Act`s on one store, a handler parked on a promise, and a 1 ms lease left to lapse.
- [probe][tck] **A race test opens its connections before the race,** or the race never happens (wave 37). Prove it by breaking what it guards.
- [probe] **Debounced timing is tested at the default debounce, not only at 0** (#2772).
- [probe] A test that waits a fixed time is flaky: wait for a marker or drive a fake clock, and run it 25 times under load.
- [probe] **No CPU-loading loops on the maintainer's machine** (wave 44: 8 busy loops for minutes). Repeat a race a bounded number of times at normal load, and send anything heavier to a CI runner.
- [toolchain] A fix that changes a public declaration or its doc comment shifts the stability snapshot. Order: `npx biome check --write`, `pnpm build`, `pnpm check:stability -u`.
- [probe] **Sweep the whole tree at wave close,** not each lens's package (wave 23 found a probe in `packages/calculator/test/`). Start from a clean `git status`.
- [probe] **Re-read every hunter report file at wave close,** even ones already read: a hunter appended #1652 after its summary had gone out. Compare sizes and mtimes.
