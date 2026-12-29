# Debug Wave — bug log (live)

The history behind [invariants.md](invariants.md), cut to what the next wave needs. **Only the main agent reads this file.** Hunters get excerpts in their brief and never open it.

- **Find a lens's entries with one grep.** Every anchor and false-positive line starts with subsystem tags: `[drain]` `[correlate]` `[close]` `[store]` `[inmemory]` `[act-pg]` `[sqlite]` `[restore]` `[cache]` `[pii]` `[builder]` `[config]` `[http]` `[ops]` `[sse]` `[notify]` `[otel]` `[crypto]` `[docs]` `[toolchain]`. For example: `grep -E '^- (\[[a-z-]+\])*\[(drain|correlate)\]' bug-log.md`.
- **The archive isn't read by default.** [archive/waves-05-40.md](archive/waves-05-40.md) holds the full logs of waves 5 to 40 and the 2.0 audits. [archive/anchors-full.md](archive/anchors-full.md) holds the long form of every entry below. Open them only when a brief names a past ticket or wave.
- **Size limit: 40 KB.** Check it with `wc -c bug-log.md`. A wave that would go over the limit folds its oldest full wave into the archive, leaving one line in the index.

## Lens yield

Confirmed = filed and fixed; rejected = the maintainer declined it; withdrawn = filed, then closed as not a bug. A lens with nothing confirmed in its last three waves is set aside until it has a new angle. Started at wave 33; earlier waves are in the wave index and the archive.

| lens | waves | confirmed | rejected | withdrawn | last |
|---|---|---|---|---|---|
| recent-fix siblings | 2 | 2 (#2643, #2644) | 2 (#2684, #2685) | 0 | 34 |
| generated APIs over real HTTP | 1 | 2 (#2645, #2647) | 0 | 0 | 33 |
| unswept areas (close over loads, stream_rename, inspector, pino) | 1 | 1 (#2648) | 0 | 0 | 33 |
| store divergence | 3 | 3 (#2646, #2686 doc, #2731 doc) | 0 | 0 | 38 |
| contract rows whose test can't fail | 1 | 0 | 1 (#2687) | 0 | 34 |
| real setup at scale (N workers, real Postgres) | 1 | 1 (#2683, a dropped default) | 0 | 0 | 34 |
| dropped defaults (siblings of #2683) | 1 | 0 | 0 | 0 | 35 |
| published test kit from outside (act-tck, act-crypto) | 1 | 1 (#2693 doc, low) | 0 | 0 | 35 |
| SQLite on a file, as its docs run it | 1 | 1 (#2692 doc) | 0 | 0 | 35 |
| docs vs code (concept pages, checklist) | 3 | 4 (#2691, #2693, #2698, #2719) | 0 | 0 | 37 |
| PII and encryption in a running app | 1 | 0 | 0 | 0 | 36 |
| satellite option bags, scoped Act | 1 | 0 | 0 | 0 | 36 |
| operator pages and recipes vs code | 1 | 2 (#2696, #2697) | 0 | 0 | 36 |
| new act-tck kits from outside (#2706) | 1 | 2 (race cases never raced, README idempotency wiring; fixed in the wave PR) | 0 | 0 | 37 |
| external drive on Postgres (#2707) | 1 | 1 (a warm instance goes deaf; docs fixed in the wave PR) | 0 | 0 | 37 |
| dependency bumps and published metadata | 1 | 2 (#2718 peer floors, #2720 scaffold pins) | 0 | 0 | 37 |
| option-bag siblings of #2722/#2726 | 1 | 1 (#2732 doc) | 0 | 0 | 38 |
| close, autoclose and lanes on Postgres, external drive | 1 | 1 (#2730 doc) | 0 | 0 | 38 |
| settle/drain/correlate options vs docs | 1 | 1 (#2729) | 0 | 0 | 38 |
| long streams at scale (real Postgres, 2M rows) | 1 | 1 (#2764) | 0 | 0 | 39 |
| paging seams (#2737) | 1 | 2 (#2762, #2763) | 0 | 0 | 39 |
| siblings of wave-38 fixes (breaker, `__autoclose__:` rows, docs) | 1 | 2 (#2742, #2743 doc) | 0 | 0 | 39 |
| wave 38's unreached ground | 1 | 2 (#2740 doc, #2741) | 0 | 0 | 39 |
| fresh fixes since the last wave | 1 | 2 (#2760, #2761) | 0 | 0 | 40 |
| projections at scale on Postgres | 1 | 1 (#2755 doc) | 0 | 0 | 40 |
| examples and the scaffold template, run as documented | 1 | 2 (#2757, #2758) | 0 | 0 | 40 |
| inspector on real Postgres with an app's data | 1 | 1 (#2753) | 0 | 0 | 40 |
| per-lane settle loops (#2771) | 1 | 1 (#2772) | 0 | 0 | 41 |
| pg-cursor reads on real Postgres (#2751) | 1 | 0 | 0 | 0 | 41 |
| onlyLanes workers sharing one Postgres store | 1 | 1 (#2774) | 0 | 0 | 41 |
| docs vs code since wave 39 | 1 | 1 (#2773 doc) | 0 | 0 | 41 |
| fixes since wave 41 (#2775, #2776, #2780) | 1 | 1 (#2796, a regression of my #2776) | 0 | 0 | 42 |
| act-http after the hono v5 bump, real HTTP | 1 | 1 (#2797) | 0 | 0 | 42 |
| close policies end to end on three adapters | 1 | 1 (#2798) | 0 | 0 | 42 |
| notify waking onlyLanes workers on Postgres | 1 | 1 (#2796, same bug; its sidecar case was an unsupported topology) | 0 | 0 | 42 |
| fixes since wave 42 (#2800, #2801, #2802) | 1 | 2 (#2812, #2813, a regression of my #2802) | 0 | 0 | 43 |
| worker crashes, restarts and deploys on real Postgres processes | 1 | 1 (#2814 doc) | 2 (#2815, #2816) | 0 | 43 |
| live pages over real sockets (act-http SSE) | 1 | 3 (#2808, #2810, #2811 doc) | 1 (#2809) | 0 | 43 |
| checks the docs promise | 1 | 2 (#2806, #2807 doc) | 0 | 0 | 43 |
| shutdown and DDL on live cells (a CI deadlock) | 1 | 0 (stopped before it reported) | 0 | 0 | 44 |
| tenant gates under concurrency on Postgres | 1 | 1 (#2915) | 0 | 0 | 44 |
| tenant isolation (RLS, shared pools) | 1 | 0 | 0 | 0 | 44 |
| siblings of fixes since wave 43 | 1 | 0 (read only, no probes) | 0 | 0 | 44 |
| cells docs and recipes vs code | 1 | 1 (#2916 doc) | 0 | 0 | 44 |
| SQLite after its refactor, #2869 on every adapter | 1 | 0 | 0 | 0 | 45 |
| act-http SSE caches with tenants | 1 | 0 (read only, no probes) | 0 | 0 | 45 |
| a tenant's background work after a move, act-crypto after a key is deleted | 1 | 0 | 0 | 0 | 45 |
| the CI deadlock in cells.spec.ts | 1 | 0 (not reproduced) | 0 | 0 | 45 |
| ad-hoc audits outside a wave (2026-11-26) | 1 | 0 | 15 | 1 (#2652) | — |


## Confirmed bugs (regression anchors)

Found red-first and filed. Check that they stay fixed and hunt their siblings. From wave 28 on, a wave's confirmed bugs live in its own entry (below, or in the archive).

- [correlate] **#2683** a dynamic resolver that returned `{ target }` with no `source` dropped the `_this_` default, so the first reaction to each new stream walked the whole log. *Sibling:* a resolver result that replaces a default instead of falling back to it.
- [inmemory][pii][restore] **#1257** InMemory `restore` kept `pii` inline, so `forget_pii` did nothing on restored events. *Sibling:* any write path that skips commit's pii split.
- [inmemory][store] **#1258** InMemory `query` stopped early on `created_*` bounds, but `created` isn't in id order. *Sibling:* a loop that assumes `created` follows `id`.
- [store][cache] **#1261** time-travel `load` ignored the time bound on the `with_snaps` floor when a snapshot came after the cutoff (all adapters). Siblings swept clean.
- [drain] **#1262** backoff "phantom retry" raised `retry` without running the handler; fixed by persisting the window in `deferred_at`. *Sibling:* any path where `retry` moves without a real attempt.
- [inmemory][store] **#1263** InMemory `block()` on a blocked stream returned the lease again. *Sibling:* an InMemory mutator missing a guard the SQL `WHERE` has.
- [correlate] **#1255** the reaction that won the priority merge didn't carry its lane. *Sibling:* other per-entry fields that should follow the winner.
- [pii] **#1277** `app.query`/`query_array` skipped `pii_gate`; fixed by denying by default. *Sibling:* any read that returns events outside `pii_gate`.
- [drain] **#1278** partial progress plus backoff lost the `deferred_at` window: the ack's `at` and `due` branches excluded each other. *Sibling:* a finalize that needs two effects that exclude each other.
- [notify] **#1279** the `RedisBroker` disposer's `unsubscribe(channel)` removed every listener; a test fake hid it.
- [http] **#1280 #1286 #1295** tRPC disagreed with Hono on status codes (#1280), on an actor that throws (500 vs 401, #1286) and on a malformed body (400 raw ZodError vs 422, #1295). *Sibling:* other per-transport seams.
- [http] **#1287** OpenAPI marked `Idempotency-Key` optional while the route required it. *Sibling:* `If-Match` optionality.
- [drain] **#1288** `DeferTimer` caps a wait at about 24.8 days and lost the re-arm for longer defers.
- [http][ops] **#1293** `receiver()` finalized every delivery twice, around the `settled` guard. *Sibling:* any finalizer reaching the store outside `make_finalizers`.
- [sqlite][pii] **#1294** SQLite `query_stats` head and tail carried decrypted PII. *Sibling:* any Store read that carries the pii sidecar on one adapter only.
- [drain] **#1296** `ack` released the lease before the lease-gated `block`, so a partial success followed by `NonRetryableError` lost the block for a cycle. *Sibling:* an ack that releases before another lease-gated write.
- [builder] **#1310** `audit(["deprecated-load"])` classified `_v<n>` over every state's events at once, not per state. *Sibling:* an audit that recomputes a per-state property globally.
- [notify] **#1311** `withBroker.commit` awaited the publish, so a hung broker stalled commits. *Sibling:* awaiting a best-effort hint on a durable path.
- [sse] **#1312** clients already at a version dropped same-version `overlay()` frames (fix deferred to an RFC).
- [otel] **#1313** the `streams_blocked` gauge read only the first app on a shared registry. *Sibling:* a gauge whose `collect()` closes over one app.
- [builder] **#1645** `merge_into_existing` lists fields by hand, so later partials lost `options`, `disclose`, `autoclose`, `archive` and the day fields. *Sibling:* a new `State` field missing from that literal.
- [sse] **#1646** `publish` cached raw state while `overlay` normalized it (see the `wire_safe` invariant).
- [config] **#1647** `?? DEFAULT` over `leaseMillis: 0`.
- [sse] **#1648** `publish` dropped the overlay carry when the baseline had been evicted. Don't propose a parallel overlay-key structure; it was rejected.
- [sse] **#1649** drop-oldest threw away `_overlay` and `_resync` frames, which leave no version gap to notice.
- [docs] **#1650** the act-diagram README documented eight functions it doesn't export; nothing checked README export names.
- [docs] **#1651** stale pnpm and Node floors in `CLAUDE.md` and `intro.md`.
- [toolchain] **#1652** vitest 5 run from a package folder lost the root config: no globals, or tests against stale `dist/`.
- [close] **#1738** two overlapping full closes both truncated; `resumed_guard` couldn't tell a slow closer from a crashed one.
- [http] **#1739** generated routes parsed the input and `app.do` parsed it again, so a transform ran twice.
- [drain] **#1740** a defer wake was lost when the drain it started claimed nothing.
- [ops] **#1741 #1742** tentative vs committed confusion in `withIdempotency`; in-flight marked only after the claim's reply.
- [notify] **#1743** `shutdown()` waited on the notify disposer with no bound.
- [restore][correlate] **#1772** `restore` renumbered ids and left the correlate checkpoint behind. *Sibling:* every stored value that is an event id.
- [builder] **#1773** the target-ownership guard let every projection share any target. *Sibling:* an exemption keyed by kind, not by owner.
- [drain] **#1774** the fetch-error branch never spent the retry budget.
- [close] **#1776** a failed or skipped autoclose terminal close was acked and never retried.
- [otel][docs] **Rejected, don't re-file:** #2684 (two metric prefixes on one registry), #2685 (odd `ConsoleLogger` calls), #2687 (mutation-style "this test can't fail" gaps on paths no app takes).

## False positives and swept ground (don't re-file)

- [drain] **#1254** "the watermark fallback skips events": impossible with monotonic ids, and the fix hung notify. A red test isn't a bug until its fix survives the suite and the domain model.
- [cache][drain] **Corrected by #1466:** `app.reset()` does need fold-cache care when a stale-but-forward entry exists (two fold caches over one watermark). The older "reset needs no invalidation" note was tested inside one Act only.
- [correlate][builder] **Dynamic resolvers (#1563 #1564 #1567):** a build-time guard can't see a `.to(fn)` result; fix it where the answer first exists (correlate or drain). Log and continue there, never throw (#1420). A lane disagreement between two dynamic resolutions is reported, not corrected: re-laning takes a restart. A repro that needs a cast must say so.
- [ops] **act-ops idempotency (waves 2, 8):** eviction drops only tentative entries; racing claims are safe single-threaded; ABA and TTL expiry are by design (`minSafeTtl`); no retry/poison classifier and no input validation, by design (zero deps). Don't re-mine without a new store implementation.
- [http][ops] **Receiver finalization:** #1293's fix holds; the middleware owns finalization and a 4xx releases.
- [builder][cache] **Versioned events and the fold engine (wave 8):** deprecation is per state; cold and warm PII paths agree (#1320).
- [store] **`query_streams` and lease finalize (wave 6):** a 10-scenario differential (defer, due-ack, block, unblock, stale ack, claim exclusion, reset) is identical on all three adapters.
- [store] **Store methods (wave 2):** `prioritize`, array-form `defer`/`reset`/`unblock`, `query` backward with bounds and limit, and the `source_matches` superset agree. InMemory numbers restored events from 0, SQL from 1: documented.
- [pii] **forget:** counts, the `forgotten` event, the idempotent second call and `[SHREDDED]` agree everywhere. A `cache().invalidate` throw during forget wipes PII but skips `forgotten`: intended (#861). `.archives`, webhook, SSE and audit are pii-safe; `committed` carrying raw `pii` is write-side.
- [crypto] **act-crypto envelope (wave 3):** swept clean. No AAD and one cached key, both by design.
- [config] **Option validation:** Zod rejects NaN and Infinity; `exponential` without `maxMs` overflows only past ~1024 retries; huge autoclose `days` never fire (safe); `.emits` takes several keys; `cycleMs`/`leaseMillis`/`streamLimit` of 0 are legal.
- [cache] **Time travel:** every `asOf` bound drops the snapshot floor (#1261 siblings closed); a cold time-travel read never fills the live cache; `reset` doesn't invalidate aggregate keys, `forget` does.
- [close] **Close and fairness (2026-07):** the prune boundary, the fairness split and the #1222 double-archive guard agree on all three adapters. PG µs vs JS ms on a snapshot-derived `before` is outside the contract.
- [act-pg] **`DISTINCT ON (stream)` tie-break** for streams on both frontiers: cosmetic, its only reader self-corrects. File only on an observable divergence.
- [http] **Transport parity (wave 2):** resolver throws are 500 on tRPC and Hono; `If-Match` is rightly optional; errors thrown inside `app.do` map alike. `minSafeTtl`, the `verifyWebhook` window and the timing-safe compare are correct.
- [drain] **Orchestrator (wave 2):** `unblock` keeps `_at`, `reset` sets -1, partial progress resets `retry` by design, and retry exhaustion with partial progress is unreachable.
- From wave 29 on, each wave's own entry lists what it ruled out and what the maintainer rejected.

## Wave index (full logs in the archive)

- **Wave 5** (2026-07-22) — act-patch, act-pino, scoped ports, projection fold — #1254, #1309, #1317, #1318, #1319, #1320
- **Wave 6** (2026-07-23) — query_streams+lease, priority lanes, act-ops retry/poison, forget/PII-shred — #1255, #1325, #1327
- **Wave 7** (2026-07-24) — circuit breaker, defer/temporal, act-http OpenAPI gen, seed/restore — #1288, #1309, #1328, #1329, #1330
- **Wave 8** (2026-07-25) — receiver finalization, versioned events, fold engine, act-ops idempotency — #1293, #1320, #1335, #1336, #1364
- **Wave 9** (2026-08-02) — store adapter divergence, cache/snapshot+behavior-contracts, orchestrator finalize-ordering, act-http transport+sse — #1254, #1278, #1280, #1286, #1287, #1288, #1295, #1296, #1309, #1312, #1329, #1345, #1346, #1347
- **Wave 10** (2026-08-03) — projection fold+rebuild, close-cycle/autoclose/temporal, act-notify+act-otel, store divergence commit/restore/query_stats — #1222, #1288, #1330, #1356, #1357
- **Wave 11** (2026-08-03) — projection fold+rebuild, act-notify+act-otel, drain/backoff/blocked-recovery, store divergence truncate/reset/error-paths — #1262, #1278, #1279, #1296, #1311, #1313, #1345, #1360
- **Wave 12** (2026-08-04) — webhook/receiver/idempotency, restore/scan/seed, correlate/subscribe/priority-lane, snapshot lifecycle — #1198, #1255, #1363, #1364, #1365
- **Wave 13** (2026-08-04) — scoped ports, PII/crypto parity, audit/introspection, lifecycle events — #1221, #1320, #1347, #1356, #1357, #1365, #1369, #1370, #1371, #1372, #1373, #1374, #1375, #1376, #1377, #1378, #1379, #1380, #1382, #1383
- **Wave 14** (2026-08-06) — vacuous assertions, act-diagram CLI, close/archive/restart, store fault injection — #1191, #1296, #1310, #1329, #1363, #1365, #1370, #1373, #1376, #1387, #1388, #1389, #1390, #1391, #1392, #1393, #1394, #1395, #1396, #1397, #1398, #1399
- **Wave 15** (2026-08-07) — competing consumers, Zod/validation surface, act-pg internals, SSE broadcast — #1190, #1277, #1310, #1312, #1346, #1373, #1374, #1397, #1405, #1417, #1418, #1419, #1420, #1421, #1422, #1423, #1424, #1443, #1445, #1446, #1471, #1472, #1473, #1474
- **Wave 16** (2026-08-08) — act-sqlite internals, builder/registry merge, error containment, shutdown/resource lifecycle — #1231, #1327, #1373, #1387, #1388, #1418, #1436, #1437, #1438, #1439, #1440, #1441, #1442, #1443, #1445, #1446
- **Wave 17** (2026-08-13) — correlate cold-start, wave-16 fix siblings, projection fold, act-http SSE — #1372, #1439, #1440, #1442, #1465, #1466, #1467, #1468, #1469, #1471, #1472, #1473, #1474
- **Wave 18** (2026-08-23) — #1541 ambient reaction context, folds x lanes, act-inspector, serialization boundaries — #1467, #1541, #1542, #1543, #1544, #1545, #1546
- **Wave 19** (2026-08-24) — serialization boundaries, dynamic-resolver guards, inspector truth, five-same-day-merge blast radius — #1254, #1370, #1380, #1398, #1399, #1420, #1467, #1543, #1549, #1552, #1553, #1554, #1555, #1556, #1562, #1563, #1564, #1565, #1566, #1567, #1568
- **Wave 20** (2026-08-27) — folds×lanes, dynamic-guard siblings, teardown escapes, TCK blind spots, per-Act state — #1363, #1487, #1563, #1564, #1567, #1575, #1581, #1582, #1583, #1584
- **Wave 21** (2026-08-30) — teardown escapes, TCK blind spots, multi-Act isolation, bounded-collection eviction, fresh code — #1199, #1312, #1423, #1441, #1468, #1472, #1473, #1567, #1570, #1582, #1583, #1584, #1592, #1594, #1595, #1596, #1597, #1598, #1599, #1600
- **Wave 22** (2026-09-05/06) — teardown escapes, scoped-ports/#1609 siblings, date round-trip, act-http/act-ops seams, close-cycle/archival — #1189, #1280, #1286, #1532, #1615, #1616, #1617, #1618, #1619, #1620, #1621
- **Wave 23** (2026-09-08) — act-http/sse overlay+eviction, post-wave-22 fix siblings, pnpm12/vitest5 blast radius, option plumbing drift — #1442, #1596, #1599, #1615, #1616, #1618, #1619, #1645, #1647, #1649, #1650, #1651, #1652
- **Wave 24** (2026-09-27) — post-wave-23 fix siblings, unguarded behavior-contract claims, store divergence, PII/disclosure surfaces, drain/correlate accounting — #1277, #1294, #1423, #1517, #1570, #1645, #1647, #1648, #1652, #1669, #1670, #1671, #1672, #1673, #1674, #1675, #1676, #1677, #1678
- **Wave 25** (2026-09-29) — post-wave-24 fix siblings, close-cycle/archival, leaf packages, act-http↔act-ops seams, builder/config — #1222, #1319, #1330, #1380, #1389, #1418, #1469, #1570, #1583, #1645, #1669, #1670, #1671, #1672, #1673, #1700, #1701, #1702, #1703, #1704, #1705, #1706, #1707, #1708, #1709, #1710, #1711
- **Wave 26** (2026-10-04) — post-wave-25 fix siblings, full-close concurrency, auto-generated API, act-notify broker, defer/temporal — #1179, #1280, #1286, #1295, #1720, #1722, #1723, #1726, #1738, #1739, #1740, #1741, #1742, #1743, #1744, #1745, #1746, #1750, #1752, #1753, #1760, #1769
- **Wave 27** (2026-10-06) — post-wave-26 fix siblings, store divergence, projections, toolchain blast radius (Node 26 / PG 18), audit & lifecycle events — #1320, #1752, #1754, #1756, #1764, #1769, #1770, #1772, #1773, #1774, #1775, #1776, #1777, #1778, #1779, #1780, #1781, #1783, #1787
- **Wave 28** (2026-10-20) — auto-settle loop, shutdown/teardown, failure accounting, lanes + act-pg seed, store divergence — #1442, #1669, #1670, #2001, #2002, #2005, #2007, #2014, #2015, #2016, #2017, #2018, #2019, #2020, #2021, #2022, #2023, #2024, #2025, #2026, #2027, #2028, #2029, #2030, #2031
- **2.0 release audit** (2026-11-05) — #2318, #2319, #2320, #2321, #2322, #2323, #2324, #2325, #2326, #2327, #2328, #2329, #2330, #2331, #2332
- **Wave 29** (2026-11-05) — #2318, #2320, #2338, #2339, #2340, #2341, #2342, #2343, #2344, #2345, #2346, #2347, #2348, #2349, #2350, #2351, #2352, #2353, #2354, #2355, #2356
- **2.0 pre-release audit** (2026-11-07) — #2360, #2361, #2362, #2363, #2364, #2365, #2366, #2367, #2368, #2369, #2370, #2371, #2372, #2373, #2374, #2375, #2376, #2377
- **Wave 30** (2026-11-12) — recent refactor siblings, published packages, wave 29's unswept areas, store divergence — #2406, #2408, #2409, #2450, #2451, #2452, #2453, #2454, #2455, #2456
- **Wave 31** (2026-11-12) — today's fix siblings, backup and transfer, satellite options, close with lanes/defer/priority — #1776, #1801, #2459, #2469, #2472, #2473, #2474, #2475, #2476, #2477, #2478, #2479, #2480
- **Wave 32** (2026-11-18) — recent fix siblings, the option-validation refactor, act-patch #2544 through the framework, store divergence — #2514, #2531, #2540, #2541, #2544, #2568, #2570, #2571, #2572, #2573
- **Wave 33** (2026-11-26) — recent fix siblings, generated APIs over real HTTP, wave 29's unswept areas, store divergence — #2641, #2643, #2644, #2645, #2646, #2647, #2648
- **Wave 34** (2026-12-03) — recent fix siblings, contract rows whose test can't fail, store divergence, real setup at scale — #2641, #2643, #2644, #2645, #2647, #2660, #2683, #2684, #2685, #2686, #2687, #2689
- **Wave 35** (2026-12-03) — dropped defaults, published test kit from outside, SQLite on a file, docs vs code — #1678, #2678, #2691, #2692, #2693
- **Wave 36** (2026-12-05) — PII and encryption in a running app, satellite option bags and scoped Act, operator pages and recipes, concept and architecture pages — #2696, #2697, #2698
- **Wave 37** (2026-12-07) — the new act-tck kits from outside, the external drive on Postgres, dependency bumps and published metadata, the concept pages wave 36 didn't reach — #1517, #2706, #2707, #2718, #2719, #2720
- **Wave 38** (2026-12-08) — option-bag siblings of #2722/#2726, close/autoclose/lanes on Postgres with an external drive, store divergence on parameter combinations and restore, settle/drain/correlate options vs docs — #1262, #2474, #2729, #2730, #2731, #2732
- **Wave 39** (2026-12-10) — long streams at scale, #2737's paging seams, siblings of the wave-38 fixes, wave 38's unreached ground — #2728, #2734, #2735, #2737, #2739, #2740, #2741, #2742, #2743, #2749, #2762, #2763, #2764
- **Wave 40** (2026-12-10) — fixes since wave 39, projections at scale on Postgres, examples and the scaffold template, the inspector on real Postgres — #2737, #2739, #2746, #2747, #2751, #2752, #2753, #2754, #2755, #2756, #2757, #2758, #2760, #2761
- **Wave 41** (2026-12-13) — per-lane settle loops (#2771), pg-cursor reads (#2751), onlyLanes workers sharing one Postgres store, docs vs code since wave 39 — #2772, #2773, #2774, #2775, #2776, #2796 ([archive/waves-41-50.md](archive/waves-41-50.md))
- **Wave 42** (2026-12-14) — fixes since wave 41, act-http after the hono v5 bump, close policies on three adapters, notify waking onlyLanes workers on Postgres — #2774, #2775, #2776, #2780, #2796, #2797, #2798, #2800, #2802 ([archive/waves-41-50.md](archive/waves-41-50.md))

## Wave 43 (2026-12-15, master at 2a190d80a — lenses: fixes since wave 42, worker crashes and deploys on real Postgres processes, live pages over real sockets, checks the docs promise)

**Confirmed:**
- #2812 (HIGH, old) On Postgres, one process with several lanes left reactions unrun until the next commit. Every lane scanned and wrote the same marks; the second write changed nothing but held the row locks while the first lane claimed, so `SKIP LOCKED` returned nothing and the lane read as caught up. Fixed in #2817: marking writes take turns on an advisory lock in `subscribe`, and the lanes share the scan in flight. 0 stranded in every lane, worker and shard setup; master stranded some in each.
- #2813 (LOW, my #2802) `.autocloses({ is })` refused any versioned-out name, so an app naming both versions while its old streams closed didn't start, and naming only the new one left those streams open for good. Fixed in #2822: the old name is accepted beside the current one.
- #2808 (MED) A live page opened on a stream the channel didn't hold (after a restart, or past its 50 cached streams) started blank. Fixed in #2819: the generated subscriptions load the state, only when the stream's last event is that state's own, since a load answers from a cache keyed by stream alone. A restart seed now names the event it was taken at.
- #2811 (MED, docs) The `notified` bridge published a loaded state, an empty frame an open page ignores, and the list recipe missed what settled while its connection was down. Fixed in #2820: `channel.resync(stream)`, and a refetch in `onStarted`.
- #2810 (LOW) An optional field left out of a list item reached open pages as `null`. Fixed in #2823: inside a list nothing is a delete, so `undefined` stays omitted.
- #2814 (docs) In an overlapping deploy an old worker acks events whose reaction only the new version has. The operator owns the deploy order; documented in #2818.
- #2806 (LOW) `InMemoryCache` took a `NaN` `maxSize` and never evicted. Fixed in #2824.
- #2807 (LOW, docs) Seven sentences promised checks the code doesn't make. Corrected in #2825.

**Rejected by the maintainer, don't re-file:**
- #2815 A killed worker's leases hold its pending work until the next commit or `start_correlations` tick. Those are the recovery mechanism, and a short delay after a crash is fine. A ready fix (#2821) was closed with it.
- #2816 `app.reset` on a projection the current version just added replays nothing. The projection fills itself at the next matching event or restart, with or without the reset.
- #2809 A late `publish` can overwrite a newer cached state. Seen in 3 of 500 bursts, only with delays added to the store; the stream's next commit corrects it.

**Ruled out, don't re-sweep:**
- Crashes, with the poll on: kills mid-burst (all lanes and `onlyLanes` shards), in backoff, while parked by a defer, between commit and correlation, with every worker down, a rebuild killed three times, and a close killed between tombstone and truncate (the next daily visit finishes it).
- Live pages: 40 viewers dropping and returning at random over 400 commits all matched `app.load`; a stalled reader at `maxPendingPerConnection: 8` converged through a `_resync`; slots, subscribers and `acked` listeners returned to 0 after 360 connections, some aborted before the response.
- #2801: 48 combinations of Content-Type and body on the Hono route. #2802 on valid policies: string, array, `or`, partials and slices in either order.
- A misspelled field in `withLane`, an invalid `before` date in `app.close` (reported in `skipped`), `PostgresStore({ port: NaN })`: nothing in the docs promises otherwise.

**Not reached:** SQLite under crashes, `.loads` and batch projections under crashes, `$live` with 50 streams and eviction over a socket, presence over real sockets, the client in a real browser, recipe SQL and shell guards, act-tck and act-patch README claims, `writing-a-store.md`.

**Patterns:** three of the eleven tickets were rejected because the work already recovers by itself; the practical bar now asks for that list before filing. The fifth wave in a row with a regression in the previous wave's fix: a new refusal (#2802) must be tried on the migration that passes through the state it refuses. My first two fixes for #2812 added machinery in the loops; the cause was one statement in the Postgres store, and the fix that merged removed code. A failing existing test was a hole in my refactor, not a stale test. A test that waits a fixed time is flaky: send a marker and read until it arrives, or drive a fake clock, and run it 25 times with the CPU overloaded.

## Wave 44 (2026-12-27, master at 1097d6512 — lenses: shutdown and DDL on live cells, tenant gates under concurrency, tenant isolation, siblings of fixes since wave 43, cells docs and recipes; the first wave with Sonnet hunters)

**Confirmed:**
- #2915 (MED) A `forget` that landed during a `relocate` copy stayed in the new cell: the copy read the tenant's events once, at its start, so the erasure wiped rows that were then deleted (or left frozen between databases), and `forget` reported success. Fixed in #2918 with one re-read in `relocate`, right before the old copy is deleted: drop the copy's `pii` where the original no longer has it. My first fix added a lock and a refusal to `forget_pii`, a transaction held across two databases, and a step in the recipe's mover; the maintainer called it over-engineered, and the merged fix is the re-read alone. Not covered, by decision: a `forget` in the move's last moment, or sent to the old database after a move between databases (forget where the tenant lives).
- #2916 (LOW, docs, my #2912) The cells-across-databases README showed a shortened directory DDL with no defaults and no `joined_at`, so a directory made from it refused every sign-up. Fixed in #2917: the page shows what `migrateDirectory` runs, and a test runs the README's own SQL block.

**Not resolved:** the CI lead (Store Conformance Matrix, node 22, 2026-12-27): `cells.spec.ts` deadlocked (40P01) between an AccessExclusive lock (DDL) and an AccessShare read in the suite's own database. The re-run passed. Reading the code, `shutdown` waits for a settle cycle once it is marked in flight, which it is synchronously, so no leak was found; the hunter loaded every core with busy loops and was stopped before it reported. The open question: which reader outlives `close()`, or whether `seed` on a live cell can deadlock with a worker. Lock-wait logging on a CI runner would name both statements.

**Ruled out, don't re-sweep:**
- Isolation: `act.tenant` is set on every checkout, also for `pool.query`, and a failed set destroys the client; worker paths all run in `run_background`, so a request's tenant never reaches drain, correlate, settle, notify or the poll (probe: 4 tenants × 15 concurrent requests on one pool, with a defer and a `settle()` inside `asActor`). `TenantSchema` refuses `:` and the empty name; policies compare by equality.
- Gates: commits racing `freeze`/`relocate` (the log lock orders them), a lease that expired while its handler still writes (refused, ack is a no-op), `admit` racing `relocate` in one database (the tenants row serializes them), shared targets after a move (redelivered in `to`, as `shared_targets` says), a stale cache after a move back (#2869's check).
- Docs: the act-pg README's isolation and admission tables, the cited PERFORMANCE numbers, act-otel labels, act-crypto `keyTtlMs`, the RFC 2895 decisions, and the cells contract rows (breaking `lock_tenants` or `tenant_written` in a copy fails their tests).
- A warm-cache write to the old cell after a completed relocate gives `ConcurrencyError`, not the tenant refusal: needs a request spanning the whole move, and a retry re-locates.

**Not reached:** the SQLite refactor (9ec65fbb0), InMemory and SQLite sides of #2869, act-http SSE caches, killing a relocate's connection mid-transaction, moving one tenant both ways at once, timers and blocked streams after a move, act-crypto cached states after a key is deleted. The inspector's rebuild calls `store.reset`, not `app.reset`; its docs say an idle app resumes at its next event or restart, so it was left as by design.

**Patterns:** the Sonnet trial: 2 confirmed and 0 rejected, against 2 to 8 confirmed in waves 41 to 43, but one hunter (siblings) ran no probes and ruled everything out by reading, and another loaded the CPU for minutes on the user's machine. A brief for a race needs a bound on the load it may create, or the race goes to a CI runner. A fix for a narrow race starts with the smallest read that closes most of the window; locks and refusals come only when the maintainer asks for the rest.

## Wave 45 (2026-12-29, master at 8ba49fdcb — lenses: SQLite after its refactor and #2869 on every adapter, act-http SSE caches with tenants, a tenant's background work after a move and act-crypto after a key is deleted, the CI deadlock in cells.spec.ts; Sonnet hunters)

**Confirmed:** none.

**Not resolved:** the CI deadlock (40P01 in `cells.spec.ts` › "can sign up inside a request that names no tenant yet", node 22, 2026-12-27). 15 runs of clean → migrate → `cells()` → `add` → `close()` gave none. Ruled out: a read outliving `close()` (no active backends after close in 12 runs; `shutdown` awaits the cycle in flight and the lease release), seed DDL against a reader (a re-seed takes no AccessExclusive lock; a cold seed works on tables no one else sees), reverse lock order in `claim`/`subscribe`/`ack` (all lock in the drop's order: a cell's tables, then `act.tenants`), and another client in the database (each matrix leg has its own Postgres container, and only `cells.spec.ts` uses `cells_list`). The one reader in reverse order is `date_tenants` (`act.tenants`, then a cell's events), which runs only inside a seed. The ~1 s is `deadlock_timeout`. Next step if it recurs: start the CI Postgres with `log_lock_waits=on`, set an `application_name` on the test pools, and read the server log, which prints both statements.

**Ruled out, don't re-sweep:**
- SQLite: 9ec65fbb0 moved SQL text and argument order unchanged; `query_stats`' heads-only and tail reads take the same filter and limit as before. #2869's check gives the same result on InMemory, SQLite (file and `:memory:`) and Postgres over 4 sequences (a rewritten stream, with a snapshot and a shorter copy, followed by `app.do`, an equal-length rewrite), asserting the stale path ran. Duplicate streams in one batch, empty batches, stale and over-high `expectedVersion`, and 8 query combinations agree. SQLite refuses a stream filter like `"[a-b]"` that the others match: below the bar.
- SSE (read only): Hono and tRPC check the stream's tenant against `actor.tenant` before reading the channel's state; the `committed`/`acked` listeners only publish; both generators read the same parsed bounds; `$settled` frames carry names only (documented); stale state after restore is the host's `channel.resync` (documented).
- After a move: retries, blocks, timers, priority and lane carry over (`relocate.spec.ts` "keeps blocks, retries and timers"; a timer fires once, in `to`); a live lease makes the move refuse with "try again"; sensitive states are never cached or snapshotted, and a load after the key is deleted and its TTL passes holds no secret (Postgres, `keyTtlMs: 50`).

**Not reached:** SSE on a real socket with several subscribers, and a tenant moving or frozen under open subscribers (needs two databases).

**Patterns:** the Sonnet trial ends: 2 confirmed in wave 44 and 0 in wave 45, against 2 to 8 in waves 41 to 43, and in each wave one hunter ruled everything out by reading (wave 44 siblings, wave 45 SSE). Hunters go back to the main model. The ground may also be thinner: waves 44 and 45 swept the new cells work twice.

