# Simplify-core history

The skill's memory, kept small: the rotation, the baselines, the backlog and the last three runs. Step 1 reads the rotation and the backlog; the retrospective (step 7) updates it. Newest run last.

**Size limit: 20 KB** (`wc -c history.md`). The interaction register is in [interactions.md](interactions.md); self-changes and runs before 2026-11-10 are in [archive/](archive/), which no step reads.

## Lens rotation

Least recently run goes next. A lens with no accepted proposal in its last three runs is retired (it can be revived with a reason).

| lens | last run | runs | accepted | status |
|---|---|---|---|---|
| Public surface | 2026-12-15 | 15 | 4 | active (58 root exports, unchanged since 11-27; the snapshot grew only by act-tck's three kits, the builder-derived `autoclose_*` fields and private members; #2706 added two kits with no RFC) |
| Dead code (tool) | 2026-12-17 | 16 | 12 | active (knip 50 files / 19 exports / 27 types, the known false positives; act-diagram's `cyan` and its `dim` alias of `muted` are the only leftovers, in the backlog) |
| Hotspots (tool) | 2026-10-20 | 5 | 1 | retired 2026-10-20: two runs with no proposal; every branch in the hot functions (correlate, action, drain) is a separate rule |
| File budget | 2026-12-17 | 16 | 2 | active (the same 9 over 300 code lines; no new split found) |
| Comment noise | 2026-12-17 | 16 | 12 | active (new source lines since 12-15: no ticket refs, history wording or stacked docs; 5 broken `{@link}`s in the API reference, #2841) |
| Concepts and options | 2026-12-03 | 16 | 5 | active (18 core bags, 7 satellite schemas; 12-03: 5 candidates (timer bound, backoff overflow, lane over per-call, notify channel, act-ops bounds), 0 survived; `Encryption.algorithm` still unread) |
| Core or decorator? | 2026-10-15 | 3 | 0 | closed 2026-11-29 under ground rule 6 (retired 2026-10-15 after three runs of findings only) |
| DRY across adapters and builders | 2026-12-17 | 17 | 20 | active (`subscribe` advances the shared position in both branches in InMemory and SQLite, and correlate keeps two copies of `SubscribeInput`: #2842; `architecture.spec.ts` not re-planted) |
| Reading path | 2026-12-08 | 15 | 3 | active (12-08: do 9 files, settle 13 files, unchanged since 11-26; 1 doc defect, `SettleOptions.debounceMs` names 10 as its default (#2726); no cut) |
| Newcomer test (quarterly) | 2026-11-15 | 3 | 0 | retired 2026-11-15: three runs, no proposal (21 concepts, 3 imports, unchanged; the package.json crash is fixed; `SLEEP_MS` waits 100 ms per call (#2521)) |
| Tests by concept | 2026-12-07 | 15 | 24 | active (1 withdrawn: #2669; 12-07: 10 adapter cases the new act-tck kits repeat on the same classes (act-ops 9, act-notify 1), −112 lines simulated at 100% coverage, P2026-12-07-1; 244 spec files) |
| Mutation evidence (monthly, CI) | never | 0 | 0 | retired: setup removed (#1805), see baselines below |
| Packages earn their place | 2026-10-15 | 4 | 0 | retired 2026-10-15: four runs, no proposal (removal is ruled out; act-tck churn is the snapshot, now P2026-10-15p-1) |
| Infra | 2026-12-17 | 16 | 6 | active (22 bench files and the scripts all run by glob, by a workflow or are cited, except the uncited micro benches, kept; 4 docs deploys lost to a GitHub Pages race, #2840) |
| One source of truth | 2026-12-17 | 17 | 11 | active (the lane rule has one owner, `configuration.md`, and pointers; 4 wrong store-contract statements in `extension-points.md` and `priority-lanes.md`, #2841) |
| Examples | 2026-12-05 | 15 | 6 | active (12 recipe specs, 55 tests, in the root suite; 3 header-run examples print what their READMEs say; 0 no-check snippets call a missing `app` method; the partitioning SQL runs nowhere (waves 35/36 found 4 defects there); P2026-12-05-1 pending) |
| Process | 2026-12-17 | 15 | 10 | active (runs 12-05..12-17: CI-CD 9 red: 7 caught by a gate on a PR (3 stability snapshot, 2 coverage, 1 contracts, 1 typecheck), 2 timeouts in act-pg's `snapshot-index.explain.spec.ts` (its 200k-row tests, fixed by #2783, and its `afterAll` drop past 10 s, once, on 12-10); docs deploy 5 red, 4 of them the Pages race, #2840, and 1 a GitHub 500) |
| Feature interactions | 2026-12-14 | 16 | 20 | active (12-14: 5 pairs from this week's fix chains, 0 accidental; #2800's shard-only extra claim measured as justified: one process with three lanes 0 of 16 rounds stranded on Postgres, a forced lock recovers through another lane's pass) |


## Mutation baselines

The last trusted Stryker scores, recorded when the setup was removed (#1805) because it can't run on vitest 5. A revived setup compares against these.

| package | score | old break floor |
|---|---|---|
| act | 85.7% | 80 |
| act-pg | 94.4% | 88 |
| act-sqlite | 93.0% | 87 |
| act-http | 92.4% | 86 |
| act-crypto | 92.9% | 87 |
| act-ops | 98.4% | 92 |
| act-patch | 79.1% | 73 |
| act-tck | 39.7% | 34 |

## Backlog

Sound proposals that missed a run's cut. The next run ranks these before looking for new ones.

- Move lane wiring out of `act.ts` into `internal/lanes.ts` and restore's `scan` from `internal/event-sourcing.ts` into `internal/restore.ts` (the two entries merged; the scan alone was P2026-11-14d-4 / P2026-11-15b-3). The 2026-10-18/23 simulation is stale: `act.ts` is 879 code lines today (was 811) and `event-sourcing.ts` 652 (was 467), so re-simulate before proposing. It was +2 files / +36 code lines net, still over 300 in both files. Plainer, not smaller. First close the test gap it found: removing the dry-run guard on restore's restart and arm keeps the suite green. The settle-drain half moved into P2026-10-18s-1. (P2026-10-15r-4, P2026-10-18b-2, P2026-11-14d-4, P2026-11-15b-3)
- PostgresStore `commit`'s single-event SQL fork (4 statement variants → 2) if a CI bench shows it doesn't pay; `commit` is the most-changed function in the most-changed adapter. (P2026-10-11a-5)
- PostgresStore.commit returns the caller's pii instead of decrypting what it just wrote (one AES-GCM decrypt per pii event per commit, ~−7 lines). Apps see no change (the framework revives dates); direct `Store` callers would get the input value instead of an ISO string, as sqlite and InMemory already return. The comment at `postgres-store.ts:1076` asks only for cleartext, which the caller's value already is. The user's call. (P2026-10-20b-5)
- Design finding: the defer wake's "drain until a pass leases nothing" loop repeats settle's loop without correlate (the background-copies-foreground smell); routing it through settle adds `settled` events and a correlate per wake, so it doesn't subtract today.
- The next major fixes once on its integration branch and merges into it without squashing: the 2.0 window fixed every audit round twice (#2337/#2336, #2357/#2359, #2379/#2380), merged master into `v2` four times (the duplicated test of #2386), and needed separate version PRs only because a squash flattens footers. Fewer words in CONTRIBUTING; 1.x waits for a backport. (P2026-11-10p-5)
- act-diagram's `colors.ts`: `cyan` is unused, and 46 imports use `dim`, a "compat alias" of a `muted` nobody imports. Keep one name (~−5 lines). Too small for its own release; take it with the next act-diagram change. (2026-12-17)

## Runs

Runs before the last three are one line each (date, lenses, tickets); earlier ones are in [archive/runs.md](archive/runs.md), the full entries in git history and each run's PR.

- 2026-11-10 — full run (four specialists: public surface + file budget + reading path, concepts and options + field, source of truth + examples, process + infra). Tickets: #2412–#2422, and #2411 (3.0) from the conversation.
- 2026-11-11 — full run (four specialists: dead code + comment noise, DRY across adapters and builders, tests by concept, feature interactions + field). Tickets: #2427–#2434.
- 2026-11-12 — full run (four specialists: reading path, one source of truth, examples, concepts and options). Tickets: #2440–#2447, and #2439 (RFC 2411's plan).
- 2026-11-12 (second) — full run (four specialists: public surface + file budget, process + infra, feature interactions + field, DRY + dead code + comment noise). Tickets: #2460–#2467.
- 2026-11-14 — full run (four specialists: tests by concept, concepts and options + field, reading path + one source of truth, examples). Tickets: #2491–#2500, and #2501 (my own fixes).
- 2026-11-15 — full run (four specialists: public surface + dead code + comment noise, file budget + DRY, feature interactions + field, process + infra + newcomer). Tickets: #2517–#2528, and #2529 (my own fixes).
- 2026-11-18 — full run (four specialists: tests by concept, concepts and options + field, reading path + one source of truth, examples). Tickets: #2556–#2563. PRs: #2564–#2566, #2568, #2569.
- 2026-11-19 — full run (four specialists: public surface + dead code + comment noise, file budget + DRY, feature interactions + field, process + infra). Tickets: #2589–#2601. PRs: #2602–#2604.
- 2026-11-26 — full run (four specialists: tests by concept, concepts and options + field, reading path + one source of truth, examples). Tickets: #2623–#2635. PR: #2622.
- 2026-11-27 — full run (public surface + dead code + comment noise, file budget + DRY, feature interactions + field, process + infra). Tickets: #2653–#2657.
- 2026-11-29 — weekly (one lens: One source of truth). Tickets: #2664–#2666, #2668–#2669.
- 2026-12-03 — weekly (one lens: Concepts and options). Tickets: none.
- 2026-12-05 — weekly (one lens: Examples). Tickets: #2702, #2703.
- 2026-12-07 — weekly (one lens: Tests by concept). Tickets: #2717.
- 2026-12-08 — weekly (one lens: Reading path). Tickets: #2726.
- 2026-12-10 — weekly (one lens: DRY across adapters and builders). Tickets: none.

### 2026-12-14 — weekly (one lens: Feature interactions)

| metric | 2026-12-10 | now | why |
|---|---|---|---|
| core lines (libs/act/src) | 18,761 | 18,890 | #2771 per-lane settle loops (+27), #2775 (+9), #2776 (+7), #2780 is-only autoclose (+38), #2800 revert plus the shard's extra claim (+9), #2802 the `is` check and `autoclose_is` (+32): +122 by `git diff`; the metric counts +129 |
| ticket refs in source | 0 | 1 | `act.ts:140`, "(#2770)", added by #2771 |
| spec files | 244 | 246 | act-pg `locked-claim.spec.ts` (#2800), act-http `hono/content-type.spec.ts` (#2801) |
| docs lines | 10,510 | 10,666 | the per-lane settle docs, the `onlyLanes` paragraph, close-policies and versioning, the contract rows of #2771–#2802 |
| everything else | | unchanged | 58 runtime exports, 41% (28% / 14%) comments, 9 files over 300 code lines, 6 workflows / 658 lines, CLAUDE.md 15 KB, 11 core files touching 5+ features |

Audit: six core PRs since 12-10, all mine and all fixes, in three fix-on-fix chains: settle (#2771 → #2775), correlation (#2776 → #2800, which reverted #2776) and autoclose (#2780 → #2802). #2776 was the wrong design: it narrowed what each shard writes without asking what the other shards relied on, and its test helper gave the default lane no reaction, so the test passed through the case it broke. #2800 went back to marking every lane and fixed #2774's lock race where it bites. #2802 adds one optional `State` field (`autoclose_is`, builder-derived like the other `autoclose_*` fields; the user chose it over reshaping `autoclose_events` or dropping cross-partial policies). Every chain's docs were updated in its PR; a grep for single-settle-loop wording found none left.

Decisions on P2026-12-10*: none (that run proposed nothing).

Promises kept: no proposal shipped since 12-10.

Lens (Feature interactions), on this week's pairs: five, all recorded in the register (per-lane loops × `settled`, the shard's extra claim × `onlyLanes`, correlation × `onlyLanes` marks, autoclose `is` × versioning, autoclose policy × reaction registration). The one that looked accidental, settle deciding its extra claim from the lane set, was probed: on Postgres a single process with three lanes stranded no work in 16 rounds, and with the row lock forced another lane's pass re-arms the lane, so the shard check is the measured boundary, not a guess.

Verified defect:
- D1. `act.ts:140` carried a ticket number ("(#2770)"), added by #2771; the bar is 0. → #2803, fixed in this run's PR (ticket refs back to 0).

Proposals: none. Backlog: unchanged, five entries.

Learnings: merged the two probe entries (re-run vs read the setup) into one line, and added one on narrowing fixes and test helpers that leave out a realistic detail (#2776), and one on a rule copied from a dependency (#2801).

Lens metrics: 5 pairs, 0 accidental, 2 probes (single-process burst 0 of 16; forced lock recovers); 1 defect, 0 proposals.

Tickets: #2803.

### 2026-12-15 — weekly (one lens: Public surface)

| metric | 2026-12-14 | now | why |
|---|---|---|---|
| ticket refs in source | 1 | 0 | #2804 (D1 of 12-14) |
| everything else | | unchanged | 18,890 core lines, 58 runtime exports, 41% (28% / 14%) comments, 9 files over 300 code lines, 246 spec files, 6 workflows / 658 lines, 10,666 docs lines, CLAUDE.md 15 KB, 11 core files touching 5+ features |

Audit: #2804 (this skill's last run) is the only change since 12-14.

Decisions on P2026-12-14*: D1 (#2803) shipped in #2804.

Promises kept: no proposal shipped since 12-14.

Lens (Public surface), on the stability snapshot since 11-27 (14 PRs touched it):
- Root runtime exports 58, `IAct` 8, `Act` methods 24, `ActOptions` 10: unchanged.
- New covered surface: act-tck's `runBrokerTck`, `runIdempotencyStoreTck` (#2706) and `runPiiEncryptionTck` (#2678), with their option and shape types; `State.autoclose_events` and `autoclose_is` (#2780, #2802, builder-derived like the other `autoclose_*` fields, no RFC needed); `shared_storage` on `StoreCapabilities` (an optional field). The rest is private members (`Act`'s per-lane settle fields, the SQL adapters' page and cursor helpers).
- Each new kit has one caller per adapter it covers, and the docs describe it once (act-tck README) with pointers from the conformance guide and the adapter READMEs.
- Whole-file re-exports (7 files) carry no sibling-only helper. No `@internal` export is one the docs tell anyone to call (`config()` in act-pino's README is public).
- Process gap, not a defect: `rfcs/README.md` asks an RFC for "a new public export from … any `@rotorsoft/act-*` entry point"; #2706 shipped two act-tck functions and five types without one, while #2668's kit had RFC 2668. Nothing to subtract; recorded as a learning.

Proposals: none. Backlog: unchanged, five entries.

Learnings: extended the gate entry: with no gate, the RFC rule rests on the PR author, and act-tck kits are covered surface.

Lens metrics: 3 new act-tck functions, 0 new root exports; 0 defects, 0 proposals.

Tickets: none.

### 2026-12-17 — seven lenses, inline (Dead code, File budget, Comment noise, DRY, Infra, One source of truth, Process)

| metric | 2026-12-15 | now | why |
|---|---|---|---|
| core lines (libs/act/src) | 18,890 | 18,785 | #2834 removed correlate's record of what it subscribed; #2836 added `splitFrontiers` (+39 in `adapter.ts`, less in the stores) |
| runtime exports | 58 | 57 | #2834 dropped the `maxSubscribedStreams` alias |
| ActOptions | 10 | 9 | `maxSubscribedStreams` |
| spec files | 246 | 253 | #2817 (2), #2819, #2820, #2835 (statement counts), #2837 (key rotation), #2838 (the claim plan) |
| docs lines | 10,666 | 10,758 | the lane rule, `splitFrontiers`, changing the encryption key |
| everything else | | unchanged | 41% (28% / 14%) comments, 0 ticket refs, 9 files over 300 code lines, 6 workflows / 658 lines, CLAUDE.md 15 KB, 11 core files touching 5+ features |

Audit: the 12-15 → 12-17 changes subtract overall. #2834 gave the subscription row one owner (the store) and removed an option; #2836 and #2838 each state a rule once; #2835 folds four statements into one. None is a fix on a recent fix. #2834 left its types behind (P2026-12-17-1).

Decisions on P2026-12-15*: none (that run proposed nothing).

Promises kept: no proposal shipped since 12-15.

Verified defects:
- D1. 4 docs deploys on master since 12-05 failed because the deploy step ran before GitHub listed the upload (actions/deploy-pages#451, open). → #2840
- D2. `extension-points.md` says a store can ignore `lane` and still satisfy the contract; on an InMemory store that ignores it the TCK fails 2 cases (control: all pass). Two pages say SQLite matches with `LIKE` (it is `GLOB`), and five `{@link}`s don't resolve. → #2841

Proposal:
- P2026-12-17-1. Correlate's `StaticTarget` and `Correlated` become `SubscribeInput`, and `subscribe` advances the shared position once in InMemory and SQLite. Simulated: 4 files, −29 lines net, suite and surface snapshot unchanged. → #2842

Dropped: splitting `act.ts` (no new evidence); a wrapper for the two SQL `subscribe`s (different dialects, pinned by the TCK); the uncited micro benches (a bench is evidence kept on purpose).

Dependencies: Dependabot alert 178 (`semver`) fixed in #2839.

Learnings: one line on the types a removed mechanism leaves behind.

Lens metrics: 2 defects, 1 proposal, from seven lenses; File budget, Dead code and Process gave no proposal.

Tickets: #2840, #2841, #2842.
