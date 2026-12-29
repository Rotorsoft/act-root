# Debug waves 41 to 50 (archive)

Folded out of bug-log.md as newer waves arrived. Each wave keeps its one line in the live wave index.

## Wave 41 (2026-12-13, master at 84c6c00e7 — lenses: per-lane settle loops (#2771), pg-cursor reads (#2751), onlyLanes workers sharing one Postgres store, docs vs code since wave 39)

**Confirmed:**
- #2772 (MED, my #2771) With several lanes, `settled` fired before a reaction chained onto another lane had run, then again after: a resting lane held its drain only while another loop was in flight, and a loop whose pass sat in its debounce window counted as resting. The #2771 tests used `settleDebounceMs: 0`, where the timers line up. Fixed in #2775: hold while any other loop is running or has a pass scheduled.
- #2774 (MED) Process-per-lane workers on Postgres left the tail of a burst unrun (8 of 12 rounds; 0 with one worker): every shard marked every lane's targets, a peer's marking update held the row lock while the owner claimed, `SKIP LOCKED` returned nothing, and the drain lowered the lane as caught up. Fixed in #2776 by having a shard write marks only for its own lanes, which caused #2796 (a restarted or late shard skipped what its peers read); #2796 restored marking every lane and fixed the race where it bites: a settle pass that marked work and claimed nothing claims once more.
- #2773 (LOW, docs, my #2751) A cross-stream `query` is one cursor statement, so callback time counts toward `statement_timeout` (60 s) and the read holds a pool client throughout; the README, the config comment and the checklist said the timeout fires only on a wedged statement. Fixed in #2777 with docs (the per-batch `DECLARE`/`FETCH` alternative costs ~0.7 ms on every correlate scan).

**Ruled out, don't re-sweep:**
- pg-cursor: a throwing callback and `dispose()` mid-read leave the pool empty; one snapshot per read (a callback committing to the stream it reads still ends); the cursor adds 0.1–0.6 ms per read on 1M rows over 10k streams, every common plan seeks an index. Pool exhaustion needs ≥ `max` concurrent direct `store().query` calls whose async callbacks call the store again: below the bar (`app.query` doesn't await its callback). Raw pg errors from a saturated pool on the paged path predate #2737 and no effect was shown.
- The rebuild flow (#2755), restore pii docs (#2740), #2743's claims, and the `lastVersion` contract row (it holds in the full TCK run; alone with `-t` the cold pool never races) stayed fixed.

**Patterns:** a test of debounced, per-lane timing must run at the default debounce as well as 0; at 0 the timers line up and hide ordering bugs. On Postgres, any write a worker makes to a row it can't drain can make the owner's `SKIP LOCKED` claim come back empty, and an empty claim reads as caught up (the #1669/#1670 family, across processes). The fourth wave in a row with a regression in the previous fix; this time the fresh-fix lens found it first.

## Wave 42 (2026-12-14, master at 9a6bbb6bf — lenses: fixes since wave 41, act-http after the hono v5 bump, close policies on three adapters, notify waking onlyLanes workers on Postgres)

**Confirmed:**
- #2796 (HIGH, my #2776) An `onlyLanes` process that restarted, or started after the others, ran none of its reactions to events they read while it was down (Postgres 0 of 20, InMemory 0 of 3; one process on every lane 20 of 20). #2776 made each process mark only its own lanes, and a starting process begins at the furthest position any process has read, so nobody marked its work. Fixed in #2800 by reverting #2776 and handling #2774's lock race where it bites: on a shard, a settle pass that marked work and claimed nothing claims once more (pinned by a real `FOR UPDATE` lock in act-pg). The hunters also flagged two different apps sharing one store; the docs already say one store belongs to one application, so that was a stale doc line ("specialized sidecars"), removed, not a bug. I first designed a checkpoint change and a Store contract change around it; the user called both out as inventing scenarios.
- #2797 (MED) The Hono route copies an old Hono JSON Content-Type regex; Hono 4.13+ cuts at `;` and allows digits in the vendor part. For `application/vnd.acme.v2+json`, `application/json ; charset=utf-8` and `application/json;`, the validator reads the body and the route runs `app.do` with `{}` (200, event without the data). Predates the hono v5 bump.
- #2798 (MED, docs promise) `.autocloses({ is })` with a typo or a versioned-out name built and never closed; close-policies.md:108 promised a build-time registry check that never existed. Fixed in #2802: `act().build()` refuses both after partials merge (a bad configuration gets an error).

**Ruled out, don't re-sweep:**
- #2780: partial merges, `is` on another partial, `is` groups with `after`/`reaches`, `keep`, `or` blocks (code reading). Eight close scenarios agreed on InMemory, SQLite on a file and Postgres: `is`+`after`, restart, parked row then restart, `is`+`keep` with `.snap`, a close skipped for a lagging reaction and retried next day, `app.close` while parked, `or.is`, a policy split across partials. Two states can't share an event (merge throws).
- #2775: converging lanes emit one `settled`; `maxPasses: 0` applies to every loop. Below the bar: `stop_settling()` or a correlate throw on another lane can drop one `settled` that merges into the next.
- Notify with `onlyLanes` on Postgres: bursts of 3×60 and 5×150 handled once with 0 duplicates; cross-lane chains; wakes mid-pass; one shard's shutdown leaves the others at 100%; static re-subscribe at startup takes no row lock.
- hono v5: `streamSSE`, the validator rule, the body cache, `compose` sending non-Error throws to `onError` (every action route catches its own), `app.route` mounting. act-http's hono peer `^4.13.23 || ^5.0.0` is consistent.

**Below the bar, not filed:** `libs/act-http/test/hono/sse.spec.ts:359` failed once in three full runs (likely an action committed before the SSE subscription registers).

**Patterns:** a fix that narrows what each worker writes (#2776) must check what its peers relied on it writing. Before designing a fix, check which topologies the docs support and whether recipes, examples or essays use them; an unsupported one gets its doc line fixed, a bad configuration gets an error or warning, never new machinery. A hand-copied rule from a dependency (a regex, a parse) drifts when the dependency changes it; derive it from what the dependency does. A docs sentence that names a check ("the builder catches X at build time") is a claim to prove with a red build.
