# [@rotorsoft/act-pg-v2.11.1](https://github.com/Rotorsoft/act-root/compare/%40rotorsoft%2Fact-pg-v2.11.0...%40rotorsoft%2Fact-pg-v2.11.1) (2026-12-27)

### Bug Fixes

* **act-pg:** a forget during a relocate copy no longer stays in the new cell ([#2918](https://github.com/Rotorsoft/act-root/issues/2918)) ([1e045ba](https://github.com/Rotorsoft/act-root/commit/1e045ba5dd8f1ca55ad7343a858c38152afe86c1)), closes [#2915](https://github.com/Rotorsoft/act-root/issues/2915)

# [@rotorsoft/act-pg-v2.11.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.10.1...@rotorsoft/act-pg-v2.11.0) (2026-12-20)


### Features

* **act-pg:** open several cells, with the app's own rule for new tenants ([#2897](https://github.com/Rotorsoft/act-root/issues/2897)) ([6a6b7f5](https://github.com/Rotorsoft/act-root/commit/6a6b7f58c678e7049f7feab934ce46eb5c32876a))

# [@rotorsoft/act-pg-v2.10.1](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.10.0...@rotorsoft/act-pg-v2.10.1) (2026-12-19)

# [@rotorsoft/act-pg-v2.10.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.9.1...@rotorsoft/act-pg-v2.10.0) (2026-12-19)


### Features

* **act-pg:** a cell keeps its tenants apart by default ([#2883](https://github.com/Rotorsoft/act-root/issues/2883)) ([edf8a05](https://github.com/Rotorsoft/act-root/commit/edf8a053de11f6d146665ddb254ad00dacb43bab))

# [@rotorsoft/act-pg-v2.9.1](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.9.0...@rotorsoft/act-pg-v2.9.1) (2026-12-19)


### Bug Fixes

* **act-pg:** starting a worker and finishing work no longer block each other ([#2887](https://github.com/Rotorsoft/act-root/issues/2887)) ([997daa3](https://github.com/Rotorsoft/act-root/commit/997daa350b409f4af2f487bd9b0b1d217428e03b))

# [@rotorsoft/act-pg-v2.9.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.8.0...@rotorsoft/act-pg-v2.9.0) (2026-12-19)


### Features

* **act-crypto:** an encryption key per tenant, so deleting it erases ([#2874](https://github.com/Rotorsoft/act-root/issues/2874)) ([b8d1a2d](https://github.com/Rotorsoft/act-root/commit/b8d1a2d35657d48ccf545915bd48385687d1acac)), closes [#2858](https://github.com/Rotorsoft/act-root/issues/2858) [#2859](https://github.com/Rotorsoft/act-root/issues/2859) [#2861](https://github.com/Rotorsoft/act-root/issues/2861) [#2855](https://github.com/Rotorsoft/act-root/issues/2855) [#2862](https://github.com/Rotorsoft/act-root/issues/2862) [#2863](https://github.com/Rotorsoft/act-root/issues/2863)

# [@rotorsoft/act-pg-v2.8.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.7.0...@rotorsoft/act-pg-v2.8.0) (2026-12-19)


### Features

* **act-pg:** relocate a tenant from one cell to another ([#2878](https://github.com/Rotorsoft/act-root/issues/2878)) ([80aba28](https://github.com/Rotorsoft/act-root/commit/80aba28587449f9ada5c6e146ca5f0191ddc1fe4)), closes [#2858](https://github.com/Rotorsoft/act-root/issues/2858) [#2855](https://github.com/Rotorsoft/act-root/issues/2855) [#2862](https://github.com/Rotorsoft/act-root/issues/2862) [#2863](https://github.com/Rotorsoft/act-root/issues/2863)

# [@rotorsoft/act-pg-v2.7.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.6.0...@rotorsoft/act-pg-v2.7.0) (2026-12-19)


### Features

* **act-pg:** purge everything a cell holds of one tenant ([#2877](https://github.com/Rotorsoft/act-root/issues/2877)) ([260c4c4](https://github.com/Rotorsoft/act-root/commit/260c4c409f84616ea3373df3adec6bbed6d47567)), closes [#2858](https://github.com/Rotorsoft/act-root/issues/2858) [#2855](https://github.com/Rotorsoft/act-root/issues/2855) [#2862](https://github.com/Rotorsoft/act-root/issues/2862)

# [@rotorsoft/act-pg-v2.6.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.5.0...@rotorsoft/act-pg-v2.6.0) (2026-12-19)


### Features

* **act-pg:** a cell writes only for the tenants it has admitted ([#2873](https://github.com/Rotorsoft/act-root/issues/2873)) ([2d8beda](https://github.com/Rotorsoft/act-root/commit/2d8bedaefa15d1615d43a4440c27c2d83b28d242)), closes [#2858](https://github.com/Rotorsoft/act-root/issues/2858)
* **act-pg:** read one tenant of a cell through an index ([#2876](https://github.com/Rotorsoft/act-root/issues/2876)) ([0eefe0e](https://github.com/Rotorsoft/act-root/commit/0eefe0ea2d790c760db4ebc04b952821ff54208a)), closes [#2858](https://github.com/Rotorsoft/act-root/issues/2858) [#2855](https://github.com/Rotorsoft/act-root/issues/2855)

# [@rotorsoft/act-pg-v2.5.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.4.3...@rotorsoft/act-pg-v2.5.0) (2026-12-19)


### Features

* **act-pg:** several stores can share one connection pool ([#2871](https://github.com/Rotorsoft/act-root/issues/2871)) ([e6d147c](https://github.com/Rotorsoft/act-root/commit/e6d147c5e1f1ec574a766e54db2900b8d5457c22)), closes [#2856](https://github.com/Rotorsoft/act-root/issues/2856)

# [@rotorsoft/act-pg-v2.4.3](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.4.2...@rotorsoft/act-pg-v2.4.3) (2026-12-17)


### Bug Fixes

* **act-pg:** an idle connection that ends no longer crashes the process ([#2849](https://github.com/Rotorsoft/act-root/issues/2849)) ([#2850](https://github.com/Rotorsoft/act-root/issues/2850)) ([91eb4b9](https://github.com/Rotorsoft/act-root/commit/91eb4b9504fbe74977c323af1e818ea866888736))

# [@rotorsoft/act-pg-v2.4.2](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.4.1...@rotorsoft/act-pg-v2.4.2) (2026-12-17)

# [@rotorsoft/act-pg-v2.4.1](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.4.0...@rotorsoft/act-pg-v2.4.1) (2026-12-17)


### Bug Fixes

* **act-pg:** subscribe writes the lease and checkpoint in one statement ([#2835](https://github.com/Rotorsoft/act-root/issues/2835)) ([7335cfc](https://github.com/Rotorsoft/act-root/commit/7335cfc7a4dc378b4427a88ab2999b032bf59ef6))

# [@rotorsoft/act-pg-v2.4.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.3.7...@rotorsoft/act-pg-v2.4.0) (2026-12-16)


### Features

* **act:** settle the lane rule at the store with a declared subscribe ([dc38cd2](https://github.com/Rotorsoft/act-root/commit/dc38cd28f7736c69d8ced960acb8d1d12c183715))

# [@rotorsoft/act-pg-v2.3.7](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.3.6...@rotorsoft/act-pg-v2.3.7) (2026-12-15)


### Bug Fixes

* **act:** lanes share one scan, and a repeated mark no longer hides work ([#2817](https://github.com/Rotorsoft/act-root/issues/2817)) ([63b41b3](https://github.com/Rotorsoft/act-root/commit/63b41b3ac3492b30fe1737c0a5f5e1c07d3e258b)), closes [#2812](https://github.com/Rotorsoft/act-root/issues/2812)

# [@rotorsoft/act-pg-v2.3.6](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.3.5...@rotorsoft/act-pg-v2.3.6) (2026-12-14)


### Bug Fixes

* **act:** a restarted or late-starting onlyLanes shard runs its reactions ([#2800](https://github.com/Rotorsoft/act-root/issues/2800)) ([eb21153](https://github.com/Rotorsoft/act-root/commit/eb21153a6724bd59163753ca3750535c0db2b72d)), closes [#2776](https://github.com/Rotorsoft/act-root/issues/2776) [#2776](https://github.com/Rotorsoft/act-root/issues/2776) [#2796](https://github.com/Rotorsoft/act-root/issues/2796) [#2774](https://github.com/Rotorsoft/act-root/issues/2774) [#2796](https://github.com/Rotorsoft/act-root/issues/2796)

# [@rotorsoft/act-pg-v2.3.5](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.3.4...@rotorsoft/act-pg-v2.3.5) (2026-12-10)


### Bug Fixes

* **act-pg:** filtered reads stream through pg-cursor instead of LIMIT pages ([#2751](https://github.com/Rotorsoft/act-root/issues/2751)) ([e4a40f4](https://github.com/Rotorsoft/act-root/commit/e4a40f4fd57be97680973b14ab450fd82c2ee348))

# [@rotorsoft/act-pg-v2.3.4](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.3.3...@rotorsoft/act-pg-v2.3.4) (2026-12-10)


### Bug Fixes

* **act-pg:** a race-losing commit reports the head the winner left ([#2746](https://github.com/Rotorsoft/act-root/issues/2746)) ([20b5bf7](https://github.com/Rotorsoft/act-root/commit/20b5bf7549ea1f38cf2af856e0ee45605db773c3))

# [@rotorsoft/act-pg-v2.3.3](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.3.2...@rotorsoft/act-pg-v2.3.3) (2026-12-10)


### Bug Fixes

* **act-pg:** bound paged queries by their starting head and seek the stream index ([#2739](https://github.com/Rotorsoft/act-root/issues/2739)) ([5a58aeb](https://github.com/Rotorsoft/act-root/commit/5a58aebeba47caeb0f20673079b94233f78f1e3d))

# [@rotorsoft/act-pg-v2.3.2](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.3.1...@rotorsoft/act-pg-v2.3.2) (2026-12-08)


### Bug Fixes

* **act-pg:** read query results in pages so a long replay holds one page ([#2737](https://github.com/Rotorsoft/act-root/issues/2737)) ([6ad4dee](https://github.com/Rotorsoft/act-root/commit/6ad4dee8e354238bef07e2f719f0bd587a276886)), closes [#2731](https://github.com/Rotorsoft/act-root/issues/2731)

# [@rotorsoft/act-pg-v2.3.1](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.3.0...@rotorsoft/act-pg-v2.3.1) (2026-12-08)


### Bug Fixes

* **inspector:** count autoclose's subscription as retired with its aggregate ([#2736](https://github.com/Rotorsoft/act-root/issues/2736)) ([594d887](https://github.com/Rotorsoft/act-root/commit/594d887fe88cebd4d6c9a477cec69ca26f2b6999))

# [@rotorsoft/act-pg-v2.3.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.2.0...@rotorsoft/act-pg-v2.3.0) (2026-12-05)


### Features

* **act-tck:** competing-workers suite, plus idempotency and broker kits ([#2706](https://github.com/Rotorsoft/act-root/issues/2706)) ([397d502](https://github.com/Rotorsoft/act-root/commit/397d502186bf60711ebab05916d9536ecdf58357))

# [@rotorsoft/act-pg-v2.2.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.1.5...@rotorsoft/act-pg-v2.2.0) (2026-12-01)


### Features

* **act-tck:** runPiiEncryptionTck, plus envelope doc and workflow fixes ([#2678](https://github.com/Rotorsoft/act-root/issues/2678)) ([41b9c4e](https://github.com/Rotorsoft/act-root/commit/41b9c4e64d267061c947cfe9339e9c33865276bf)), closes [#2664](https://github.com/Rotorsoft/act-root/issues/2664) [#2665](https://github.com/Rotorsoft/act-root/issues/2665) [#2666](https://github.com/Rotorsoft/act-root/issues/2666) [#2668](https://github.com/Rotorsoft/act-root/issues/2668) [#2668](https://github.com/Rotorsoft/act-root/issues/2668) [#2674](https://github.com/Rotorsoft/act-root/issues/2674)

# [@rotorsoft/act-pg-v2.1.5](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.1.4...@rotorsoft/act-pg-v2.1.5) (2026-11-27)


### Bug Fixes

* a cold load seeks to the snapshot, and the 2026-11-27 run's tickets ([#2660](https://github.com/Rotorsoft/act-root/issues/2660)) ([a12bd37](https://github.com/Rotorsoft/act-root/commit/a12bd37091b7269fe5bb423954cd3548a6a28fa1)), closes [#2659](https://github.com/Rotorsoft/act-root/issues/2659) [#2654](https://github.com/Rotorsoft/act-root/issues/2654) [#1935](https://github.com/Rotorsoft/act-root/issues/1935) [#2655](https://github.com/Rotorsoft/act-root/issues/2655) [#2653](https://github.com/Rotorsoft/act-root/issues/2653) [#1513](https://github.com/Rotorsoft/act-root/issues/1513) [#2656](https://github.com/Rotorsoft/act-root/issues/2656) [#2657](https://github.com/Rotorsoft/act-root/issues/2657)

# [@rotorsoft/act-pg-v2.1.4](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.1.3...@rotorsoft/act-pg-v2.1.4) (2026-11-15)


### Bug Fixes

* **act:** a crash caught by act's handlers exits with code 1 ([#2532](https://github.com/Rotorsoft/act-root/issues/2532)) ([024f9c7](https://github.com/Rotorsoft/act-root/commit/024f9c71fb4ae2498cfccf69cdd575083abdc7ad))

# [@rotorsoft/act-pg-v2.1.3](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.1.2...@rotorsoft/act-pg-v2.1.3) (2026-11-15)

# [@rotorsoft/act-pg-v2.1.2](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.1.1...@rotorsoft/act-pg-v2.1.2) (2026-11-13)


### Bug Fixes

* **act-pg:** lowercase the notify channel, and refuse one over 63 bytes ([#2489](https://github.com/Rotorsoft/act-root/issues/2489)) ([e90228f](https://github.com/Rotorsoft/act-root/commit/e90228f4cca890ffc88c3269a1a0c13f37e06978))

# [@rotorsoft/act-pg-v2.1.1](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.1.0...@rotorsoft/act-pg-v2.1.1) (2026-11-13)


### Bug Fixes

* **act-pg:** keep the defaults for config keys set to undefined, and refuse NaN pool numbers ([#2485](https://github.com/Rotorsoft/act-root/issues/2485)) ([6c04997](https://github.com/Rotorsoft/act-root/commit/6c049973bc6eb38f71d801473355d887dbe9cde7))

# [@rotorsoft/act-pg-v2.1.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.0.3...@rotorsoft/act-pg-v2.1.0) (2026-11-12)


### Features

* **act:** /adapter subpath, explicit root exports, camelCase store rules ([#2450](https://github.com/Rotorsoft/act-root/issues/2450)) ([f58b772](https://github.com/Rotorsoft/act-root/commit/f58b772dfc13043d85f00fc0efc8f573dbbb7aee))

# [@rotorsoft/act-pg-v2.0.3](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.0.2...@rotorsoft/act-pg-v2.0.3) (2026-11-11)


### Bug Fixes

* **recipes:** guard the recurring timer with state rules, not a version pin ([c7d95d6](https://github.com/Rotorsoft/act-root/commit/c7d95d63b6db5bcdea511d8a1d9c144e7515d2a6))

# [@rotorsoft/act-pg-v2.0.2](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.0.1...@rotorsoft/act-pg-v2.0.2) (2026-11-10)

# [@rotorsoft/act-pg-v2.0.1](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v2.0.0...@rotorsoft/act-pg-v2.0.1) (2026-11-10)

# [@rotorsoft/act-pg-v2.0.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.22.7...@rotorsoft/act-pg-v2.0.0) (2026-11-07)


* feat(act)!: .loads loads other streams and appends their events in the same commit ([#2306](https://github.com/Rotorsoft/act-root/issues/2306)) ([5f33d11](https://github.com/Rotorsoft/act-root/commit/5f33d119264ccd285002a7d34ed8634c1cc83df5)), closes [#2183](https://github.com/Rotorsoft/act-root/issues/2183)
* feat(act)!: commit(appends, meta) appends to several streams atomically ([#2304](https://github.com/Rotorsoft/act-root/issues/2304)) ([efebf3f](https://github.com/Rotorsoft/act-root/commit/efebf3fe117c3030059689c8786cb8ea4f806cf6)), closes [#2183](https://github.com/Rotorsoft/act-root/issues/2183)


### Bug Fixes

* **act:** fix the practical 2.0 bugs from the pre-release audit ([03b4404](https://github.com/Rotorsoft/act-root/commit/03b4404efc5099ba655797ca8f20af92cec71736)), closes [#2360](https://github.com/Rotorsoft/act-root/issues/2360) [#2371](https://github.com/Rotorsoft/act-root/issues/2371) [#2372](https://github.com/Rotorsoft/act-root/issues/2372) [#2373](https://github.com/Rotorsoft/act-root/issues/2373) [#2374](https://github.com/Rotorsoft/act-root/issues/2374) [#2375](https://github.com/Rotorsoft/act-root/issues/2375) [#2376](https://github.com/Rotorsoft/act-root/issues/2376) [#2377](https://github.com/Rotorsoft/act-root/issues/2377) [#2378](https://github.com/Rotorsoft/act-root/issues/2378) [#2335](https://github.com/Rotorsoft/act-root/issues/2335)
* **act:** fix the real 2.0 bugs from debug wave 29 ([#2359](https://github.com/Rotorsoft/act-root/issues/2359)) ([a71b3f8](https://github.com/Rotorsoft/act-root/commit/a71b3f888e6f1f99504f4c3c9f6ec4a67919cde5))
* **act:** fix what the 2.0 release audit found ([#2336](https://github.com/Rotorsoft/act-root/issues/2336)) ([6f09d48](https://github.com/Rotorsoft/act-root/commit/6f09d48d2632acad48d1e5edda1f22d72c98242f))


### Features

* **act-diagram:** show loaded states and commit boundaries in the CLI, diagram and animations ([#2307](https://github.com/Rotorsoft/act-root/issues/2307)) ([676f10b](https://github.com/Rotorsoft/act-root/commit/676f10b656d65312431d0d344ee0b22d31433f64))


### Tests

* **act-pg,act-sqlite:** bench multi-stream commits and fail a write part-way ([#2305](https://github.com/Rotorsoft/act-root/issues/2305)) ([2f25502](https://github.com/Rotorsoft/act-root/commit/2f25502e9b5fa063f129818a9a716eca1888e844)), closes [#2183](https://github.com/Rotorsoft/act-root/issues/2183)


### BREAKING CHANGES

* `.given(rules)` is gone; write it as `.requires(rules)`
with `valid: (state, actor)` becoming `holds: (_, state, actor)`, and type
a shared rule `Precondition<S, unknown>` instead of `Invariant<S>`. Catch
`PreconditionError` instead of `InvariantError` (`Errors.InvariantError`
and act-http's `INVARIANT` code are gone). Remove `validateFoldedState`
from `act().build(...)`. act-diagram's `ActionNode.invariants` is gone;
read `preconditions`.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* fix(act-sqlite): run the store's statements one at a time, so concurrent calls wait, not fail

One SqliteStore owns one libSQL connection, and a second statement while
a write transaction is open on it failed at once: TRANSACTION_ACTIVE in
memory, SQLITE_BUSY on a file. Two requests committing together, or a
commit beside the drain's claim, refused one of them. Every statement and
transaction now takes its turn in an in-process queue; a query's row
callback runs outside it, so a callback that writes can't wait on itself.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* feat(act)!: commit(writes, meta) commits to several streams atomically

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* test(act-pg,act-sqlite): bench multi-stream commits and fail a write part-way

The perf harnesses gain three scenarios: a two- and a three-stream
commit beside the single-event one, and eight writers racing on a hot
shared stream. New tests fail the second of two writes after the head
probe passed (a rival commit, a NUL byte, a dropped connection, a
failed insert, a unique collision) and check that nothing is stored and
the failing stream is named.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* feat(act): .loads loads other streams and routes their events into one commit

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* refactor(act)!: name each part of a commit an Append, and the argument appends

A commit appends events to streams, so the per-stream item is an
Append and the argument is `appends`: `commit(appends, meta)`. The
store's error messages say "the append to" and "is named twice".
* Store.commit takes `(appends: Append[], meta)`; the
type 1.x callers never saw as StreamWrite is now Append.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* docs(act): .loads in state-management, and the RFC 2251 scenarios as tests

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* feat(act)!: .loads, the stability snapshot, contract rows and the RFC decision

Settles RFC 2251's open question (positional .loads), adds a
behavior-contract row per .loads guarantee and a CLAUDE.md one-liner,
and regenerates the stability snapshot.
* Precondition.holds is typed (payload, state, actor,
loaded); a direct call passes all four. A rule that leaves the last
parameters out still fits every action.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* docs(act-pg,act-sqlite): record the multi-stream commit benches against 1.x

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* fix(act): four .loads defects from the PR audit

- A caller's expectedVersion now refuses an action that appends only to
  loaded streams when its own stream moved, as it does for any action
  that appends to its own stream.
- A load target that names no stream throws, instead of loading the
  whole store as stream "".
- build() resolves loads onto a copy the Act owns, so a second Act that
  registers other partials of the loaded state no longer changes what
  the first one loads.
- The trace log names each committed event with the stream it went to.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* fix(act): fire committed once per stream an action appends to; the diagram learns .loads

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* docs(act): committed fires once per stream; broadcast loaded streams from a committed listener

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* fix(act): a deprecated event listed on a load throws at build

An event listed on a load is emitted as statically as .emit("X"), so
listing a deprecated version now throws the same way at build instead of
writing legacy events into the loaded stream.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* fix(act): an action with loads appends to its own stream too

An action whose events all went to loaded streams left no record of its
decision, and a pinned own version was then checked only at load, so a
write to the own stream between load and commit was missed. The action
now throws unless it appends to its own stream, which also puts the pin
in the store's atomic check. Drops the special cases for a missing own
append.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* fix(act): a static emit of an event a load lists fails to compile and throws at build

A listed event goes to the loaded stream, so a static .emit of one sends
nothing to the action's own stream and always threw at the call. The
passthrough form now accepts only events no load lists, and the build
rejects it for plain JavaScript.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* test(act-pg,act-sqlite): run .loads through whole actions on the real stores

Covers the routing, the guard on each stream, a rival on a loaded stream
and racing actions on real transactions. The core suite only ran these
on the in-memory store.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* fix(act-http): open SSE subscriptions for states reached only through .loads

sse_state_names walked only states with actions, so a loaded state got no
subscription though its router type promised one, and a sensitive loaded
state skipped the check that refuses sse. It now walks each state's loads
too. Also corrects the app.on JSDoc, lists .loads and the per-stream
committed in STABILITY.md, and tells direct callers of holds and handlers
to pass the new argument.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* chore(act): finish the .loads review: contract rows, Load's doc, diagram mock

Cites the two remaining runtime claims in the contract rows, says in the
observability guide that committed can fire more than once per app.do,
drops the misleading @internal tag from the exported Load type, and stops
the diagram mock recording load fields nothing reads.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* **act-pg,act-sqlite:** `.given(rules)` is gone; write it as `.requires(rules)`
with `valid: (state, actor)` becoming `holds: (_, state, actor)`, and type
a shared rule `Precondition<S, unknown>` instead of `Invariant<S>`. Catch
`PreconditionError` instead of `InvariantError` (`Errors.InvariantError`
and act-http's `INVARIANT` code are gone). Remove `validateFoldedState`
from `act().build(...)`. act-diagram's `ActionNode.invariants` is gone;
read `preconditions`.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* fix(act-sqlite): run the store's statements one at a time, so concurrent calls wait, not fail

One SqliteStore owns one libSQL connection, and a second statement while
a write transaction is open on it failed at once: TRANSACTION_ACTIVE in
memory, SQLITE_BUSY on a file. Two requests committing together, or a
commit beside the drain's claim, refused one of them. Every statement and
transaction now takes its turn in an in-process queue; a query's row
callback runs outside it, so a callback that writes can't wait on itself.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* feat(act)!: commit(writes, meta) commits to several streams atomically

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* test(act-pg,act-sqlite): bench multi-stream commits and fail a write part-way

The perf harnesses gain three scenarios: a two- and a three-stream
commit beside the single-event one, and eight writers racing on a hot
shared stream. New tests fail the second of two writes after the head
probe passed (a rival commit, a NUL byte, a dropped connection, a
failed insert, a unique collision) and check that nothing is stored and
the failing stream is named.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* refactor(act)!: name each part of a commit an Append, and the argument appends

A commit appends events to streams, so the per-stream item is an
Append and the argument is `appends`: `commit(appends, meta)`. The
store's error messages say "the append to" and "is named twice".
* **act-pg,act-sqlite:** Store.commit takes `(appends: Append[], meta)`; the
type 1.x callers never saw as StreamWrite is now Append.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* docs(act-pg,act-sqlite): record the multi-stream commit benches against 1.x

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* `.given(rules)` is gone; write it as `.requires(rules)`
with `valid: (state, actor)` becoming `holds: (_, state, actor)`, and type
a shared rule `Precondition<S, unknown>` instead of `Invariant<S>`. Catch
`PreconditionError` instead of `InvariantError` (`Errors.InvariantError`
and act-http's `INVARIANT` code are gone). Remove `validateFoldedState`
from `act().build(...)`. act-diagram's `ActionNode.invariants` is gone;
read `preconditions`.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* fix(act-sqlite): run the store's statements one at a time, so concurrent calls wait, not fail

One SqliteStore owns one libSQL connection, and a second statement while
a write transaction is open on it failed at once: TRANSACTION_ACTIVE in
memory, SQLITE_BUSY on a file. Two requests committing together, or a
commit beside the drain's claim, refused one of them. Every statement and
transaction now takes its turn in an in-process queue; a query's row
callback runs outside it, so a callback that writes can't wait on itself.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* feat(act)!: commit(writes, meta) commits to several streams atomically

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* refactor(act)!: name each part of a commit an Append, and the argument appends

A commit appends events to streams, so the per-stream item is an
Append and the argument is `appends`: `commit(appends, meta)`. The
store's error messages say "the append to" and "is named twice".
* Store.commit takes `(appends: Append[], meta)`; the
type 1.x callers never saw as StreamWrite is now Append.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

# [@rotorsoft/act-pg-v1.22.7](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.22.6...@rotorsoft/act-pg-v1.22.7) (2026-11-07)


### Bug Fixes

* **act:** fix the practical 1.x bugs from the 2.0 pre-release audit ([#2379](https://github.com/Rotorsoft/act-root/issues/2379)) ([32a12b5](https://github.com/Rotorsoft/act-root/commit/32a12b584878057ae79a8c02347fea6f0f7c962a))

# [@rotorsoft/act-pg-v1.22.6](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.22.5...@rotorsoft/act-pg-v1.22.6) (2026-11-06)


### Bug Fixes

* **act:** fix real 1.x bugs and drop an unneeded check ([#2357](https://github.com/Rotorsoft/act-root/issues/2357)) ([706e553](https://github.com/Rotorsoft/act-root/commit/706e553c0db1979a1201fe4547a71de7162b80d2)), closes [#2337](https://github.com/Rotorsoft/act-root/issues/2337) [#2339](https://github.com/Rotorsoft/act-root/issues/2339) [#2342](https://github.com/Rotorsoft/act-root/issues/2342) [#2347](https://github.com/Rotorsoft/act-root/issues/2347) [#2348](https://github.com/Rotorsoft/act-root/issues/2348) [#2349](https://github.com/Rotorsoft/act-root/issues/2349) [#2350](https://github.com/Rotorsoft/act-root/issues/2350) [#2356](https://github.com/Rotorsoft/act-root/issues/2356)

# [@rotorsoft/act-pg-v1.22.5](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.22.4...@rotorsoft/act-pg-v1.22.5) (2026-11-05)


### Bug Fixes

* **act:** fix bugs on 1.x found by the 2.0 release audit ([#2337](https://github.com/Rotorsoft/act-root/issues/2337)) ([87358ab](https://github.com/Rotorsoft/act-root/commit/87358ab04ada03baf2d533d1d9990499806c2561)), closes [#2318](https://github.com/Rotorsoft/act-root/issues/2318) [#2319](https://github.com/Rotorsoft/act-root/issues/2319) [#2320](https://github.com/Rotorsoft/act-root/issues/2320) [#2321](https://github.com/Rotorsoft/act-root/issues/2321) [#2322](https://github.com/Rotorsoft/act-root/issues/2322) [#2323](https://github.com/Rotorsoft/act-root/issues/2323)

# [@rotorsoft/act-pg-v1.22.4](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.22.3...@rotorsoft/act-pg-v1.22.4) (2026-10-31)

# [@rotorsoft/act-pg-v1.22.3](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.22.2...@rotorsoft/act-pg-v1.22.3) (2026-10-30)


### Bug Fixes

* **act-pg,act-sqlite:** wrap recovery-write driver errors in StoreError ([#2202](https://github.com/Rotorsoft/act-root/issues/2202)) ([ddf6c69](https://github.com/Rotorsoft/act-root/commit/ddf6c69e7cc3147daf3717108a9ff875734c939d)), closes [#2194](https://github.com/Rotorsoft/act-root/issues/2194)

# [@rotorsoft/act-pg-v1.22.2](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.22.1...@rotorsoft/act-pg-v1.22.2) (2026-10-26)


### Bug Fixes

* **deps:** update non-major dependencies ([#2148](https://github.com/Rotorsoft/act-root/issues/2148)) ([29b98cf](https://github.com/Rotorsoft/act-root/commit/29b98cfb7b4363073f94d2511100dc8592790006))

# [@rotorsoft/act-pg-v1.22.1](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.22.0...@rotorsoft/act-pg-v1.22.1) (2026-10-25)

# [@rotorsoft/act-pg-v1.22.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.21.4...@rotorsoft/act-pg-v1.22.0) (2026-10-24)


### Features

* **act-tck:** schema-driven dates on read become one TCK case ([#2081](https://github.com/Rotorsoft/act-root/issues/2081)) ([902fac6](https://github.com/Rotorsoft/act-root/commit/902fac696bc353bec74e33fbb7357ebf380644bc)), closes [#2066](https://github.com/Rotorsoft/act-root/issues/2066)

# [@rotorsoft/act-pg-v1.21.4](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.21.3...@rotorsoft/act-pg-v1.21.4) (2026-10-23)


### Bug Fixes

* **act:** a live restore waits for correlate passes in flight ([#2072](https://github.com/Rotorsoft/act-root/issues/2072)) ([2b4e3d8](https://github.com/Rotorsoft/act-root/commit/2b4e3d8970dd781e62bcbbf211b0c30c2fdd2da8)), closes [#2057](https://github.com/Rotorsoft/act-root/issues/2057)

# [@rotorsoft/act-pg-v1.21.3](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.21.2...@rotorsoft/act-pg-v1.21.3) (2026-10-21)


### Bug Fixes

* **act-pg,act-sqlite:** truncate wraps driver errors in storeerror like every other write ([#2031](https://github.com/Rotorsoft/act-root/issues/2031)) ([43e4b8c](https://github.com/Rotorsoft/act-root/commit/43e4b8cc8382e23f170a7b2ff33b87aa8ef3a810)), closes [#2018](https://github.com/Rotorsoft/act-root/issues/2018)
* **act-pg:** bind the query_stats limit as a parameter, and document limit as a non-negative integer ([#2030](https://github.com/Rotorsoft/act-root/issues/2030)) ([84b825c](https://github.com/Rotorsoft/act-root/commit/84b825c28dddf9e97933ee8de1381b4ce003697a)), closes [#2023](https://github.com/Rotorsoft/act-root/issues/2023)
* **act:** query with no query object leaves snapshot rows out on every adapter ([#2027](https://github.com/Rotorsoft/act-root/issues/2027)) ([326ff1c](https://github.com/Rotorsoft/act-root/commit/326ff1c40ad682ddcb78ec413930bff867897c59)), closes [#2021](https://github.com/Rotorsoft/act-root/issues/2021)

# [@rotorsoft/act-pg-v1.21.2](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.21.1...@rotorsoft/act-pg-v1.21.2) (2026-10-20)


### Bug Fixes

* **act-pg:** seed reads the catalog after its locks, so CREATE SCHEMA can't fail with 23505 ([#2002](https://github.com/Rotorsoft/act-root/issues/2002)) ([b71ac72](https://github.com/Rotorsoft/act-root/commit/b71ac72a1f86bf35e86d89447a049cac60e7186a)), closes [#1991](https://github.com/Rotorsoft/act-root/issues/1991)

# [@rotorsoft/act-pg-v1.21.1](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.21.0...@rotorsoft/act-pg-v1.21.1) (2026-10-19)


### Bug Fixes

* **deps:** update dependency zod to ^4.6.7 ([#1983](https://github.com/Rotorsoft/act-root/issues/1983)) ([661670a](https://github.com/Rotorsoft/act-root/commit/661670ab2ff086a632d7118d24294dc26d6c883e))

# [@rotorsoft/act-pg-v1.21.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.20.12...@rotorsoft/act-pg-v1.21.0) (2026-10-18)


### Features

* **act:** reactions settle on their own, and one layering pattern for the package ([#1959](https://github.com/Rotorsoft/act-root/issues/1959)) ([9ed7599](https://github.com/Rotorsoft/act-root/commit/9ed75991ad892d26eae62c802374f296cae186f0)), closes [#1942](https://github.com/Rotorsoft/act-root/issues/1942) [#1949](https://github.com/Rotorsoft/act-root/issues/1949)

# [@rotorsoft/act-pg-v1.20.12](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.20.11...@rotorsoft/act-pg-v1.20.12) (2026-10-15)


### Bug Fixes

* **act:** keep app code errors off the store circuit breaker ([#1913](https://github.com/Rotorsoft/act-root/issues/1913)) ([754be6c](https://github.com/Rotorsoft/act-root/commit/754be6c0c3b1ff817c418a94b385cce4a4d9393c)), closes [#1877](https://github.com/Rotorsoft/act-root/issues/1877) [#1877](https://github.com/Rotorsoft/act-root/issues/1877)

# [@rotorsoft/act-pg-v1.20.11](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.20.10...@rotorsoft/act-pg-v1.20.11) (2026-10-15)

# [@rotorsoft/act-pg-v1.20.10](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.20.9...@rotorsoft/act-pg-v1.20.10) (2026-10-14)

# [@rotorsoft/act-pg-v1.20.9](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.20.8...@rotorsoft/act-pg-v1.20.9) (2026-10-13)

# [@rotorsoft/act-pg-v1.20.8](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.20.7...@rotorsoft/act-pg-v1.20.8) (2026-10-11)


### Bug Fixes

* **act:** run deferred work on time, and let the reaction own retry timing ([#1872](https://github.com/Rotorsoft/act-root/issues/1872)) ([a65be3d](https://github.com/Rotorsoft/act-root/commit/a65be3dde912c269cfde48b052cc52c82851c846)), closes [#1862](https://github.com/Rotorsoft/act-root/issues/1862) [#1874](https://github.com/Rotorsoft/act-root/issues/1874) [#1875](https://github.com/Rotorsoft/act-root/issues/1875)

# [@rotorsoft/act-pg-v1.20.7](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.20.6...@rotorsoft/act-pg-v1.20.7) (2026-10-07)

# [@rotorsoft/act-pg-v1.20.6](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.20.5...@rotorsoft/act-pg-v1.20.6) (2026-10-07)


### Bug Fixes

* **act:** align adapters on empty filters, empty commits and duplicate acks ([#1798](https://github.com/Rotorsoft/act-root/issues/1798)) ([dda5a8d](https://github.com/Rotorsoft/act-root/commit/dda5a8decd00ce2f9cacb7bca3a086fa177645c5)), closes [#1781](https://github.com/Rotorsoft/act-root/issues/1781) [#1784](https://github.com/Rotorsoft/act-root/issues/1784) [#1785](https://github.com/Rotorsoft/act-root/issues/1785) [#1781](https://github.com/Rotorsoft/act-root/issues/1781) [#1784](https://github.com/Rotorsoft/act-root/issues/1784) [#1785](https://github.com/Rotorsoft/act-root/issues/1785)
* **act:** make start_correlations drain what it finds ([#1811](https://github.com/Rotorsoft/act-root/issues/1811)) ([b12519e](https://github.com/Rotorsoft/act-root/commit/b12519e47da96f727a6770e46324027e11e73de6)), closes [#1804](https://github.com/Rotorsoft/act-root/issues/1804)

# [@rotorsoft/act-pg-v1.20.5](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.20.4...@rotorsoft/act-pg-v1.20.5) (2026-10-06)


### Bug Fixes

* **act:** keep reactions working after restore ([#1791](https://github.com/Rotorsoft/act-root/issues/1791)) ([3c8a09b](https://github.com/Rotorsoft/act-root/commit/3c8a09b5209652b978728a7defea6f81eda6ea9c)), closes [#1772](https://github.com/Rotorsoft/act-root/issues/1772)

# [@rotorsoft/act-pg-v1.20.4](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.20.3...@rotorsoft/act-pg-v1.20.4) (2026-10-06)


### Bug Fixes

* **act-pg:** judge deferred_at by the claiming worker's clock ([#1769](https://github.com/Rotorsoft/act-root/issues/1769)) ([6468281](https://github.com/Rotorsoft/act-root/commit/64682813d258b682b3f3c783fd73c158cd077ccd)), closes [#1753](https://github.com/Rotorsoft/act-root/issues/1753)

# [@rotorsoft/act-pg-v1.20.3](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.20.2...@rotorsoft/act-pg-v1.20.3) (2026-10-04)


### Bug Fixes

* **act:** stop overlapping full closes from double-truncating a stream ([#1756](https://github.com/Rotorsoft/act-root/issues/1756)) ([17fc46a](https://github.com/Rotorsoft/act-root/commit/17fc46a02194a3a6e059e0526687e0a6ccc62221)), closes [#1738](https://github.com/Rotorsoft/act-root/issues/1738)

# [@rotorsoft/act-pg-v1.20.2](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.20.1...@rotorsoft/act-pg-v1.20.2) (2026-10-04)


### Bug Fixes

* **deps:** update non-major dependencies ([#1731](https://github.com/Rotorsoft/act-root/issues/1731)) ([8dbfcaf](https://github.com/Rotorsoft/act-root/commit/8dbfcafb09b4c0aa722daac5356e5d4d0384ddfd))

# [@rotorsoft/act-pg-v1.20.1](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.20.0...@rotorsoft/act-pg-v1.20.1) (2026-10-01)


### Bug Fixes

* **act:** make truncate agree across the three adapters ([#1698](https://github.com/Rotorsoft/act-root/issues/1698)) ([3d046fc](https://github.com/Rotorsoft/act-root/commit/3d046fcb63601ba21a0f9374a32fb6f7608eea72)), closes [#1677](https://github.com/Rotorsoft/act-root/issues/1677)

# [@rotorsoft/act-pg-v1.20.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.19.10...@rotorsoft/act-pg-v1.20.0) (2026-10-01)


### Features

* **act:** let a read decline the pii payload, so a corrupt row strands nothing ([#1675](https://github.com/Rotorsoft/act-root/issues/1675)) ([#1715](https://github.com/Rotorsoft/act-root/issues/1715)) ([5c5550f](https://github.com/Rotorsoft/act-root/commit/5c5550f3c351e4f89d04a95e5ea07f1cc07a0cd7)), closes [#1673](https://github.com/Rotorsoft/act-root/issues/1673)

# [@rotorsoft/act-pg-v1.19.10](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.19.9...@rotorsoft/act-pg-v1.19.10) (2026-09-29)


### Bug Fixes

* **ci:** unblock stryker's dry run and pause the weekly mutation schedule ([#1694](https://github.com/Rotorsoft/act-root/issues/1694)) ([0428960](https://github.com/Rotorsoft/act-root/commit/04289609f81bc2046ec4aea68cdbeaacb777d5b7)), closes [#1693](https://github.com/Rotorsoft/act-root/issues/1693)

# [@rotorsoft/act-pg-v1.19.9](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.19.8...@rotorsoft/act-pg-v1.19.9) (2026-09-29)


### Bug Fixes

* **deps:** update zod to ^4.6.5 ([#1692](https://github.com/Rotorsoft/act-root/issues/1692)) ([efb77a5](https://github.com/Rotorsoft/act-root/commit/efb77a50aa819f1e7a8789133bac4ac4f4db8067)), closes [#1688](https://github.com/Rotorsoft/act-root/issues/1688) [#1689](https://github.com/Rotorsoft/act-root/issues/1689) [#1691](https://github.com/Rotorsoft/act-root/issues/1691) [#1689](https://github.com/Rotorsoft/act-root/issues/1689) [#1688](https://github.com/Rotorsoft/act-root/issues/1688)

# [@rotorsoft/act-pg-v1.19.8](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.19.7...@rotorsoft/act-pg-v1.19.8) (2026-09-28)


### Bug Fixes

* **act-pg:** fold a subscribe batch per stream before the merge statement ([31ab28a](https://github.com/Rotorsoft/act-root/commit/31ab28ab24888e86181440dbbc07114835cbb7ce)), closes [#1497](https://github.com/Rotorsoft/act-root/issues/1497) [#1672](https://github.com/Rotorsoft/act-root/issues/1672)
* **act:** key static targets by target so subscribe gets unique streams ([8553eda](https://github.com/Rotorsoft/act-root/commit/8553eda8c43d8ea3693512961ab51253e139e84e)), closes [#1672](https://github.com/Rotorsoft/act-root/issues/1672)

# [@rotorsoft/act-pg-v1.19.7](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.19.6...@rotorsoft/act-pg-v1.19.7) (2026-09-28)


### Bug Fixes

* **deps:** update non-major dependencies ([#1687](https://github.com/Rotorsoft/act-root/issues/1687)) ([98850f6](https://github.com/Rotorsoft/act-root/commit/98850f629d25a2cd91afafb30db8ef7e3bf5ba4c))

# [@rotorsoft/act-pg-v1.19.6](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.19.5...@rotorsoft/act-pg-v1.19.6) (2026-09-07)


### Bug Fixes

* **deps:** update non-major dependencies ([#1634](https://github.com/Rotorsoft/act-root/issues/1634)) ([60c47dd](https://github.com/Rotorsoft/act-root/commit/60c47dd3e269ea000ff66a717703be14ea3eddd6))

# [@rotorsoft/act-pg-v1.19.5](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.19.4...@rotorsoft/act-pg-v1.19.5) (2026-09-06)


### Bug Fixes

* **act-pg:** hand back the client an in-flight re-LISTEN was holding ([#1625](https://github.com/Rotorsoft/act-root/issues/1625)) ([3ccde09](https://github.com/Rotorsoft/act-root/commit/3ccde096206940e4f115f54f22a36040ba1b59b8)), closes [#1189](https://github.com/Rotorsoft/act-root/issues/1189) [#1616](https://github.com/Rotorsoft/act-root/issues/1616)

# [@rotorsoft/act-pg-v1.19.4](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.19.3...@rotorsoft/act-pg-v1.19.4) (2026-09-05)


### Bug Fixes

* **act:** keep a stream's lane when the subscriber has forgotten it ([#1612](https://github.com/Rotorsoft/act-root/issues/1612)) ([2978061](https://github.com/Rotorsoft/act-root/commit/29780612c93d1fce4474baeae3dccfdf5428e386)), closes [#1598](https://github.com/Rotorsoft/act-root/issues/1598) [#1599](https://github.com/Rotorsoft/act-root/issues/1599)

# [@rotorsoft/act-pg-v1.19.3](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.19.2...@rotorsoft/act-pg-v1.19.3) (2026-08-30)


### Bug Fixes

* **act-pg:** exclude the boundary event from created_after ([#1603](https://github.com/Rotorsoft/act-root/issues/1603)) ([e8c6a18](https://github.com/Rotorsoft/act-root/commit/e8c6a182ead2c7631b1512dcd1e726dcc14a0a1a)), closes [#1595](https://github.com/Rotorsoft/act-root/issues/1595)

# [@rotorsoft/act-pg-v1.19.2](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.19.1...@rotorsoft/act-pg-v1.19.2) (2026-08-27)


### Bug Fixes

* **act:** warn instead of error on self-healing failures ([#1580](https://github.com/Rotorsoft/act-root/issues/1580)) ([85c29ea](https://github.com/Rotorsoft/act-root/commit/85c29eaf935be2df4c3ab01d18c4383db81c5a0b)), closes [#1579](https://github.com/Rotorsoft/act-root/issues/1579)

# [@rotorsoft/act-pg-v1.19.1](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.19.0...@rotorsoft/act-pg-v1.19.1) (2026-08-25)


### Bug Fixes

* **act:** let the schema decide which fields are dates ([#1570](https://github.com/Rotorsoft/act-root/issues/1570)) ([dca2166](https://github.com/Rotorsoft/act-root/commit/dca2166ad756b39dbb5b6287057fc67c5222a5e6)), closes [#1556](https://github.com/Rotorsoft/act-root/issues/1556)

# [@rotorsoft/act-pg-v1.19.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.18.0...@rotorsoft/act-pg-v1.19.0) (2026-08-22)


### Features

* **act:** one worker reads the event log for all of them ([#1537](https://github.com/Rotorsoft/act-root/issues/1537)) ([6cb58f3](https://github.com/Rotorsoft/act-root/commit/6cb58f35dcee98ce1c96053bc73fcb54e111d986))

# [@rotorsoft/act-pg-v1.18.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.17.1...@rotorsoft/act-pg-v1.18.0) (2026-08-21)


### Features

* **act:** truncate no longer removes subscriptions ([463cab3](https://github.com/Rotorsoft/act-root/commit/463cab3ed1d60ec932fb5945856121385998cb67))

# [@rotorsoft/act-pg-v1.17.1](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.17.0...@rotorsoft/act-pg-v1.17.1) (2026-08-20)


### Performance Improvements

* **act-pg:** stop materializing the eligible set in claim (91ms → 1.5ms) ([#1518](https://github.com/Rotorsoft/act-root/issues/1518)) ([16735a9](https://github.com/Rotorsoft/act-root/commit/16735a9d3a18b436323368630308b3c2a4e1f02f)), closes [#1485](https://github.com/Rotorsoft/act-root/issues/1485) [#1488](https://github.com/Rotorsoft/act-root/issues/1488) [#1517](https://github.com/Rotorsoft/act-root/issues/1517) [#1329](https://github.com/Rotorsoft/act-root/issues/1329) [#1519](https://github.com/Rotorsoft/act-root/issues/1519)
* **act:** let correlate sit still when nothing has happened ([#1517](https://github.com/Rotorsoft/act-root/issues/1517)) ([5e33afd](https://github.com/Rotorsoft/act-root/commit/5e33afd4096444013c5f58b2d7dfb64f30841861)), closes [#1329](https://github.com/Rotorsoft/act-root/issues/1329)

# [@rotorsoft/act-pg-v1.17.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.16.1...@rotorsoft/act-pg-v1.17.0) (2026-08-18)


### Features

* **act:** claim reads the work mark and nothing else ([#1511](https://github.com/Rotorsoft/act-root/issues/1511)) ([579c775](https://github.com/Rotorsoft/act-root/commit/579c7751f66a51eacb374bb6350d51c869af093c)), closes [#1446](https://github.com/Rotorsoft/act-root/issues/1446) [#1510](https://github.com/Rotorsoft/act-root/issues/1510)

# [@rotorsoft/act-pg-v1.16.1](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.16.0...@rotorsoft/act-pg-v1.16.1) (2026-08-18)


### Bug Fixes

* **act:** match GitHub's owner casing in repository.url ([a719f54](https://github.com/Rotorsoft/act-root/commit/a719f548acb22cd303a229a4c4dafbf8f8e4f5b7))

# [@rotorsoft/act-pg-v1.16.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.15.1...@rotorsoft/act-pg-v1.16.0) (2026-08-18)


### Features

* **act:** correlate becomes the universal producer of the work mark ([#1497](https://github.com/rotorsoft/act-root/issues/1497)) ([0fe7380](https://github.com/rotorsoft/act-root/commit/0fe7380f2d5dc94080b24776f3bd6ca46a55d603)), closes [#1496](https://github.com/rotorsoft/act-root/issues/1496) [#1487](https://github.com/rotorsoft/act-root/issues/1487)

# [@rotorsoft/act-pg-v1.15.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.15.0...@rotorsoft/act-pg-v1.15.1) (2026-08-17)


### Bug Fixes

* **deps:** update non-major dependencies ([#1504](https://github.com/rotorsoft/act-root/issues/1504)) ([fab0eed](https://github.com/rotorsoft/act-root/commit/fab0eedafcee951bf68ed5fef0cfaea3984529fc))

# [@rotorsoft/act-pg-v1.15.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.14.0...@rotorsoft/act-pg-v1.15.0) (2026-08-16)


### Features

* **act:** subscription work set — claim reads eligibility off the subscription row ([#1496](https://github.com/rotorsoft/act-root/issues/1496)) ([d31452c](https://github.com/rotorsoft/act-root/commit/d31452c823cda9ed90d9e50f23cee0443978dead)), closes [#1484](https://github.com/rotorsoft/act-root/issues/1484)

# [@rotorsoft/act-pg-v1.14.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.13.19...@rotorsoft/act-pg-v1.14.0) (2026-08-16)


### Features

* **act:** make the correlate checkpoint durable ([#1493](https://github.com/rotorsoft/act-root/issues/1493)) ([bea07fb](https://github.com/rotorsoft/act-root/commit/bea07fba0822371cd730108bd917c9e289001321)), closes [#1484](https://github.com/rotorsoft/act-root/issues/1484) [#1484](https://github.com/rotorsoft/act-root/issues/1484)

# [@rotorsoft/act-pg-v1.13.19](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.13.18...@rotorsoft/act-pg-v1.13.19) (2026-08-13)


### Bug Fixes

* **act:** claim follows work, not registration, on every adapter ([151646b](https://github.com/rotorsoft/act-root/commit/151646b80fb5029b8e63beb34c6efe24aaee8326)), closes [#1446](https://github.com/rotorsoft/act-root/issues/1446)

# [@rotorsoft/act-pg-v1.13.18](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.13.17...@rotorsoft/act-pg-v1.13.18) (2026-08-09)


### Bug Fixes

* **act-pg:** escape the NUL byte in the NUL-byte comment ([4c593d8](https://github.com/rotorsoft/act-root/commit/4c593d89094bc87b0432c641eebc285cb53041b2))
* **act-pg:** translate Postgres NUL-byte refusals into a ValidationError ([188d71b](https://github.com/rotorsoft/act-root/commit/188d71b14153d69021a97de4cad47df40de1156a)), closes [#1422](https://github.com/rotorsoft/act-root/issues/1422) [#1422](https://github.com/rotorsoft/act-root/issues/1422)
* **act-pg:** widen id to bigserial, and reject NUL bytes in core ([3ec323b](https://github.com/rotorsoft/act-root/commit/3ec323bc581526eb0815a3c9c4b2c614f61c7876)), closes [#1140](https://github.com/rotorsoft/act-root/issues/1140) [#1422](https://github.com/rotorsoft/act-root/issues/1422)


### Performance Improvements

* **act-pg:** make claim's has-work probe sargable and index it ([2276fc1](https://github.com/rotorsoft/act-root/commit/2276fc109246bd51deb56d5825a332ee697b24df))

# [@rotorsoft/act-pg-v1.13.17](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.13.16...@rotorsoft/act-pg-v1.13.17) (2026-08-08)


### Bug Fixes

* **act-pg:** take a schema-scoped advisory lock around CREATE SCHEMA ([79d585d](https://github.com/rotorsoft/act-root/commit/79d585d807ddda13d437036dee214d43dd58af8e)), closes [#1421](https://github.com/rotorsoft/act-root/issues/1421)

# [@rotorsoft/act-pg-v1.13.16](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.13.15...@rotorsoft/act-pg-v1.13.16) (2026-08-08)


### Bug Fixes

* **act-pg:** widen stream/source/name to text so derived identifiers fit ([ef4bd11](https://github.com/rotorsoft/act-root/commit/ef4bd1153a2845eeb9a5158a3a431c526a9e8c9e)), closes [#1190](https://github.com/rotorsoft/act-root/issues/1190) [#1420](https://github.com/rotorsoft/act-root/issues/1420)

# [@rotorsoft/act-pg-v1.13.15](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.13.14...@rotorsoft/act-pg-v1.13.15) (2026-08-08)


### Bug Fixes

* **act:** keep a restarted stream's subscription and forget a retired one ([5b57672](https://github.com/rotorsoft/act-root/commit/5b57672dbe44d78e3deac16be8fcc9fb90118b19)), closes [#1363](https://github.com/rotorsoft/act-root/issues/1363) [#1398](https://github.com/rotorsoft/act-root/issues/1398)

# [@rotorsoft/act-pg-v1.13.14](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.13.13...@rotorsoft/act-pg-v1.13.14) (2026-08-06)


### Bug Fixes

* **act-crypto:** revive dates when decrypting pii payloads ([1a79178](https://github.com/rotorsoft/act-root/commit/1a7917883db522b5fba9935ceef99f15fe8de6ec)), closes [#1365](https://github.com/rotorsoft/act-root/issues/1365) [#1370](https://github.com/rotorsoft/act-root/issues/1370) [#1365](https://github.com/rotorsoft/act-root/issues/1365)

# [@rotorsoft/act-pg-v1.13.13](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.13.12...@rotorsoft/act-pg-v1.13.13) (2026-08-03)


### Bug Fixes

* **deps:** update non-major dependencies ([f3b63d9](https://github.com/rotorsoft/act-root/commit/f3b63d98d9b9e262765700c503d55eec28c290cd))

# [@rotorsoft/act-pg-v1.13.12](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.13.11...@rotorsoft/act-pg-v1.13.12) (2026-07-18)


### Bug Fixes

* **act:** advance the watermark past the succeeded prefix on partial-progress defers ([#1278](https://github.com/rotorsoft/act-root/issues/1278)) ([4bfd833](https://github.com/rotorsoft/act-root/commit/4bfd83313f375403031c6781b0f7eb01169f74d7))

# [@rotorsoft/act-pg-v1.13.11](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.13.10...@rotorsoft/act-pg-v1.13.11) (2026-07-17)


### Bug Fixes

* **act:** move snapshot-floor eligibility to the orchestrator; delete per-adapter guards ([69c3f09](https://github.com/rotorsoft/act-root/commit/69c3f09a384054f03c4dc1e77dd83fe831f46eb7)), closes [#1261](https://github.com/rotorsoft/act-root/issues/1261) [#1267](https://github.com/rotorsoft/act-root/issues/1267) [#1270](https://github.com/rotorsoft/act-root/issues/1270) [#1274](https://github.com/rotorsoft/act-root/issues/1274) [#1267](https://github.com/rotorsoft/act-root/issues/1267) [#1270](https://github.com/rotorsoft/act-root/issues/1270) [#1274](https://github.com/rotorsoft/act-root/issues/1274)

# [@rotorsoft/act-pg-v1.13.10](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.13.9...@rotorsoft/act-pg-v1.13.10) (2026-07-17)


### Bug Fixes

* **act:** persist backoff windows to deferred_at, ending the phantom-retry bug ([ecca43e](https://github.com/rotorsoft/act-root/commit/ecca43e04a77311ab0f81e03e3b9feba1197bced)), closes [#1262](https://github.com/rotorsoft/act-root/issues/1262)

# [@rotorsoft/act-pg-v1.13.9](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.13.8...@rotorsoft/act-pg-v1.13.9) (2026-07-16)


### Bug Fixes

* **act:** suppress snapshot resume-floor under time bounds; guard InMemory re-block ([b0b3ea0](https://github.com/rotorsoft/act-root/commit/b0b3ea0861ac27a28373dff5b545b9b4bbd7b8f9)), closes [#1261](https://github.com/rotorsoft/act-root/issues/1261) [#1263](https://github.com/rotorsoft/act-root/issues/1263) [#1261](https://github.com/rotorsoft/act-root/issues/1261) [#1263](https://github.com/rotorsoft/act-root/issues/1263)

# [@rotorsoft/act-pg-v1.13.8](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.13.7...@rotorsoft/act-pg-v1.13.8) (2026-07-15)


### Bug Fixes

* **act:** reserve a fairness slot in the lagging frontier ([ff4b47a](https://github.com/rotorsoft/act-root/commit/ff4b47ade333215d4758ab6dd588d95229868bf1)), closes [hi#priority](https://github.com/hi/issues/priority) [#1223](https://github.com/rotorsoft/act-root/issues/1223)

# [@rotorsoft/act-pg-v1.13.7](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.13.6...@rotorsoft/act-pg-v1.13.7) (2026-07-12)


### Bug Fixes

* **act-pg:** lock only claimed candidates in claim(), not the whole frontier ([4255ccf](https://github.com/rotorsoft/act-root/commit/4255ccf1f2194f1120beaf2f24c94514867fb5dc))

# [@rotorsoft/act-pg-v1.13.6](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.13.5...@rotorsoft/act-pg-v1.13.6) (2026-07-11)


### Bug Fixes

* **act-pg:** per-pool jsonb parser, names:[]/before guards, TCK + docs (ACT-1198/1199) ([1043227](https://github.com/rotorsoft/act-root/commit/10432274edc0ce583563d0902056fd6d6ed7955c)), closes [#1197](https://github.com/rotorsoft/act-root/issues/1197) [#1199](https://github.com/rotorsoft/act-root/issues/1199)

# [@rotorsoft/act-pg-v1.13.5](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.13.4...@rotorsoft/act-pg-v1.13.5) (2026-07-11)


### Bug Fixes

* **act:** orphaned-lane advisory, defer durability across restart, audit lane universe ([1dee16d](https://github.com/rotorsoft/act-root/commit/1dee16d09f4aab2efaef5447ca6c7d924419dd8c))

# [@rotorsoft/act-pg-v1.13.4](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.13.3...@rotorsoft/act-pg-v1.13.4) (2026-07-11)


### Bug Fixes

* **act-pg:** keep the dead listen client's error handler across reconnect ([71624b8](https://github.com/rotorsoft/act-root/commit/71624b86f674cd871f11ec9e4253aeb81886055c)), closes [#1189](https://github.com/rotorsoft/act-root/issues/1189)

# [@rotorsoft/act-pg-v1.13.3](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.13.2...@rotorsoft/act-pg-v1.13.3) (2026-07-11)


### Bug Fixes

* **act:** restore regex claim sources with a literal fast-path ([3abd00d](https://github.com/rotorsoft/act-root/commit/3abd00d53848948aa0d7a59a4884a47a0e6000eb)), closes [#1215](https://github.com/rotorsoft/act-root/issues/1215) [#1215](https://github.com/rotorsoft/act-root/issues/1215)

# [@rotorsoft/act-pg-v1.13.2](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.13.1...@rotorsoft/act-pg-v1.13.2) (2026-07-10)


### Bug Fixes

* **act-pg:** self-healing LISTEN reconnect and widen streams.retry to int ([eb52460](https://github.com/rotorsoft/act-root/commit/eb524607f454ad40002c83cbdf09660309e4eed5)), closes [hi#severity](https://github.com/hi/issues/severity) [#1189](https://github.com/rotorsoft/act-root/issues/1189) [#1190](https://github.com/rotorsoft/act-root/issues/1190)

# [@rotorsoft/act-pg-v1.13.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.13.0...@rotorsoft/act-pg-v1.13.1) (2026-07-10)


### Bug Fixes

* **act-pg:** serialize commit visibility to close the serial-id gap ([b3feaac](https://github.com/rotorsoft/act-root/commit/b3feaac923f379697986092a2e185dd3746f2c09)), closes [#1178](https://github.com/rotorsoft/act-root/issues/1178)


### Performance Improvements

* **act-pg:** shrink the commit visibility-lock window ([2f300a1](https://github.com/rotorsoft/act-root/commit/2f300a1ebfeb56faa26f8ff86b255668a7afe799)), closes [#1178](https://github.com/rotorsoft/act-root/issues/1178)
* **act-pg:** single-statement commit makes the visibility lock free ([f911e65](https://github.com/rotorsoft/act-root/commit/f911e65ed78cf1c0f4dd3dd4a0c9fb450316dc3a)), closes [#1178](https://github.com/rotorsoft/act-root/issues/1178)

# [@rotorsoft/act-pg-v1.13.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.12.0...@rotorsoft/act-pg-v1.13.0) (2026-07-10)


### Features

* **act-pg:** windowed truncate boundary ([796006e](https://github.com/rotorsoft/act-root/commit/796006e6661cb80e2237a22f012afd6182e51cc0)), closes [#1011](https://github.com/rotorsoft/act-root/issues/1011)

# [@rotorsoft/act-pg-v1.12.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.11.0...@rotorsoft/act-pg-v1.12.0) (2026-07-08)


### Features

* **act:** state projections — projection(name).of(state).flush(handler) ([a5ef582](https://github.com/rotorsoft/act-root/commit/a5ef5827a5e64049f369883e6326790f46d71208)), closes [#1125](https://github.com/rotorsoft/act-root/issues/1125)

# [@rotorsoft/act-pg-v1.11.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.10.2...@rotorsoft/act-pg-v1.11.0) (2026-07-06)


### Features

* **act-pg:** seed-sync is the schema story — pin the contract, harden concurrent boot ([893d620](https://github.com/rotorsoft/act-root/commit/893d620be5ead475f236285a28df17f52e34107c))

# [@rotorsoft/act-pg-v1.10.2](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.10.1...@rotorsoft/act-pg-v1.10.2) (2026-07-05)


### Bug Fixes

* **act:** finalize drain cycles atomically — acks and defer schedules in one store call ([9ab2f26](https://github.com/rotorsoft/act-root/commit/9ab2f26e13999b1f8717984cd5bc088b919969e6))

# [@rotorsoft/act-pg-v1.10.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.10.0...@rotorsoft/act-pg-v1.10.1) (2026-07-04)


### Bug Fixes

* **act-pg:** opinionated pool defaults and clear acquisition errors ([#1119](https://github.com/rotorsoft/act-root/issues/1119)) ([c1acdb5](https://github.com/rotorsoft/act-root/commit/c1acdb5c0d1489dfc1f4faa69bc413a06d06a32f))
* **act-pg:** skip oversize notify payloads so commits never abort ([#1120](https://github.com/rotorsoft/act-root/issues/1120)) ([982a224](https://github.com/rotorsoft/act-root/commit/982a224a3f8ce2811b783570b33f69154087e43a))

# [@rotorsoft/act-pg-v1.10.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.9.3...@rotorsoft/act-pg-v1.10.0) (2026-07-01)


### Features

* **act:** add persisted defer outcome + Store.defer (slice 1a-1c, [#1090](https://github.com/rotorsoft/act-root/issues/1090)) ([c5c46ce](https://github.com/rotorsoft/act-root/commit/c5c46cef7a03c2853434b9e289315d91d2165c59))
* **act:** port autocloses to a synthesized defer/close reaction (slice 1d part 2, [#1090](https://github.com/rotorsoft/act-root/issues/1090)) ([832844a](https://github.com/rotorsoft/act-root/commit/832844a1dffb3ec28fe426de1e1de4c0af8c7267))

# [@rotorsoft/act-pg-v1.9.3](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.9.2...@rotorsoft/act-pg-v1.9.3) (2026-06-29)


### Bug Fixes

* **deps:** update non-major dependencies ([d948723](https://github.com/rotorsoft/act-root/commit/d948723bea8eb6f6454338c300f68a234cf17bf8))

# [@rotorsoft/act-pg-v1.9.2](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.9.1...@rotorsoft/act-pg-v1.9.2) (2026-06-29)


### Bug Fixes

* **deps:** update non-major dependencies ([#1098](https://github.com/rotorsoft/act-root/issues/1098)) ([1d9d491](https://github.com/rotorsoft/act-root/commit/1d9d49111f86d74d79078355bb3f756ccc730e73))

# [@rotorsoft/act-pg-v1.9.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.9.0...@rotorsoft/act-pg-v1.9.1) (2026-06-28)


### Bug Fixes

* **act-pg:** stop the perf-bench notify scenario from hanging ([f3d1e3c](https://github.com/rotorsoft/act-root/commit/f3d1e3c08e1c5bb53312d5481409fa22e2df5941)), closes [#1031](https://github.com/rotorsoft/act-root/issues/1031)

# [@rotorsoft/act-pg-v1.9.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.8.0...@rotorsoft/act-pg-v1.9.0) (2026-06-27)


### Features

* **act:** resume with_snaps reads from the latest snapshot per stream ([959f4a8](https://github.com/rotorsoft/act-root/commit/959f4a89e8213f7e71a408bdb82b2863cbca2cdd))

# [@rotorsoft/act-pg-v1.8.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.7.0...@rotorsoft/act-pg-v1.8.0) (2026-06-24)


### Features

* **act:** bound the autoclose cycle with a paginated rolling sweep ([4261a81](https://github.com/rotorsoft/act-root/commit/4261a81571ea5648486a17383d633df31ff6fed5))

# [@rotorsoft/act-pg-v1.7.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.6.0...@rotorsoft/act-pg-v1.7.0) (2026-06-22)


### Features

* **act:** add StoreError and orchestrator circuit breaker for store failures ([71852c6](https://github.com/rotorsoft/act-root/commit/71852c6be437a64af3df49adcc582e0d7c3d7147)), closes [#984](https://github.com/rotorsoft/act-root/issues/984)

# [@rotorsoft/act-pg-v1.6.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.5.2...@rotorsoft/act-pg-v1.6.0) (2026-06-20)


### Features

* **act-tck:** run store property + concurrency contracts on durable adapters ([f5c9412](https://github.com/rotorsoft/act-root/commit/f5c9412e487a4be6be5fae551b7cdab13b28062d)), closes [#982](https://github.com/rotorsoft/act-root/issues/982)

# [@rotorsoft/act-pg-v1.5.2](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.5.1...@rotorsoft/act-pg-v1.5.2) (2026-06-20)


### Bug Fixes

* **act-tck:** pin claim() lease semantics and align pg/sqlite adapters ([86f940e](https://github.com/rotorsoft/act-root/commit/86f940e14112afa9def0876878cfc3d46562ca7b)), closes [#980](https://github.com/rotorsoft/act-root/issues/980)

# [@rotorsoft/act-pg-v1.5.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.5.0...@rotorsoft/act-pg-v1.5.1) (2026-06-11)


### Bug Fixes

* **act-pg,act-sqlite,calculator:** stackblitz-installable workspace deps ([20e1e2f](https://github.com/rotorsoft/act-root/commit/20e1e2f4fbf6e0b98f44beae250f18a09515d1c8))

# [@rotorsoft/act-pg-v1.5.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.4.3...@rotorsoft/act-pg-v1.5.0) (2026-06-10)


### Features

* **act-pg,act-sqlite:** [#921](https://github.com/rotorsoft/act-root/issues/921) — adapter-layer PII column encryption via @rotorsoft/act-crypto ([e0b1109](https://github.com/rotorsoft/act-root/commit/e0b11099a4fe2f333f3a2b045df1cf6728854e71))

# [@rotorsoft/act-pg-v1.4.3](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.4.2...@rotorsoft/act-pg-v1.4.3) (2026-06-09)

# [@rotorsoft/act-pg-v1.4.2](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.4.1...@rotorsoft/act-pg-v1.4.2) (2026-06-07)

# [@rotorsoft/act-pg-v1.4.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.4.0...@rotorsoft/act-pg-v1.4.1) (2026-06-07)

# [@rotorsoft/act-pg-v1.4.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.3.0...@rotorsoft/act-pg-v1.4.0) (2026-05-30)


### Features

* **act:** batch_size + max_id probe for determinate progress (ACT-1133) ([ab78103](https://github.com/rotorsoft/act-root/commit/ab78103cbc674918413752c531f5ccaee83ebe53))
* **act:** iterate paginates source.query for bounded-memory scan (ACT-1133) ([f97b103](https://github.com/rotorsoft/act-root/commit/f97b10343b7a47b08468ac9169e13db09c5a3f90)), closes [#817](https://github.com/rotorsoft/act-root/issues/817)

# [@rotorsoft/act-pg-v1.3.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.2.0...@rotorsoft/act-pg-v1.3.0) (2026-05-28)


### Features

* **act:** eventsource/eventsink interfaces + csvfile + backpressured iterate util ([738f0eb](https://github.com/rotorsoft/act-root/commit/738f0eb49944b30de0363ecf406da91bbfa069f8)), closes [#788](https://github.com/rotorsoft/act-root/issues/788) [#814](https://github.com/rotorsoft/act-root/issues/814) [#784](https://github.com/rotorsoft/act-root/issues/784) [#814](https://github.com/rotorsoft/act-root/issues/814)

# [@rotorsoft/act-pg-v1.2.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.1.0...@rotorsoft/act-pg-v1.2.0) (2026-05-26)


### Features

* **act:** restoreoptions compaction + dry-run + progress (ACT-1125) ([51164c6](https://github.com/rotorsoft/act-root/commit/51164c6c8c33e8f4dac192d0d5c0a1120340e0b1)), closes [#783](https://github.com/rotorsoft/act-root/issues/783) [#783](https://github.com/rotorsoft/act-root/issues/783) [#783](https://github.com/rotorsoft/act-root/issues/783) [#783](https://github.com/rotorsoft/act-root/issues/783) [#784](https://github.com/rotorsoft/act-root/issues/784)

# [@rotorsoft/act-pg-v1.1.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.0.1...@rotorsoft/act-pg-v1.1.0) (2026-05-25)


### Features

* **act:** store.restore port method + tck + adapter impls (ACT-1124) ([104db4b](https://github.com/rotorsoft/act-root/commit/104db4bd18389f2e14e6be96337ed9aa62b6318a)), closes [#786](https://github.com/rotorsoft/act-root/issues/786) [#784](https://github.com/rotorsoft/act-root/issues/784) [#785](https://github.com/rotorsoft/act-root/issues/785) [#784](https://github.com/rotorsoft/act-root/issues/784) [#784](https://github.com/rotorsoft/act-root/issues/784) [#789](https://github.com/rotorsoft/act-root/issues/789) [#802](https://github.com/rotorsoft/act-root/issues/802) [#783](https://github.com/rotorsoft/act-root/issues/783)

# [@rotorsoft/act-pg-v1.0.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v1.0.0...@rotorsoft/act-pg-v1.0.1) (2026-05-24)


### Bug Fixes

* **deps:** update dependency pg to ^8.21.0 ([35df7b0](https://github.com/rotorsoft/act-root/commit/35df7b094f2c0b758c222afcef54eef642783d1a))

# [@rotorsoft/act-pg-v1.0.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.25.0...@rotorsoft/act-pg-v1.0.0) (2026-05-21)


* chore(act-pg)!: enter 1.0 stability commitment ([cc4388e](https://github.com/rotorsoft/act-root/commit/cc4388e791c0a6c8cb25a2b395729f26695515cc)), closes [#702](https://github.com/rotorsoft/act-root/issues/702)


### BREAKING CHANGES

* This is the 1.0 release of @rotorsoft/act-pg. It
implements the Store contract from @rotorsoft/act 1.0 and is validated
against @rotorsoft/act-tck across PostgreSQL 14/15/16/17 in CI. Per
STABILITY.md, breaking changes to the published surface now require a
major bump.

# [@rotorsoft/act-pg-v0.25.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.24.0...@rotorsoft/act-pg-v0.25.0) (2026-05-19)


### Features

* **act-pg:** wire lanes through PostgresStore ([52ee53f](https://github.com/rotorsoft/act-root/commit/52ee53f805112dd7d5b5d12fd3581cd9bd484604))
* **act-sqlite:** wire lanes through SqliteStore and consolidate the lane contract into the TCK ([70c062b](https://github.com/rotorsoft/act-root/commit/70c062b256b273982ca9e6d155a8606020fd35e4))
* **act:** human-readable drain traces + lane suffix; lane on ack/block ([82fc17a](https://github.com/rotorsoft/act-root/commit/82fc17aea2f7eeef21be3ba1c387aac4591cd603)), closes [#id](https://github.com/rotorsoft/act-root/issues/id) [#id](https://github.com/rotorsoft/act-root/issues/id)
* **act:** parallel lane drain + per-lane workers; PG benchmark headline ([f76bc31](https://github.com/rotorsoft/act-root/commit/f76bc3146b0943c71d57992c8b270c85ed5e4eb1))
* **act:** per-lane DrainController fan-out in the orchestrator ([71612ee](https://github.com/rotorsoft/act-root/commit/71612ee56ab094a57ce05de086c7a13f6be75841))

# [@rotorsoft/act-pg-v0.25.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.24.0...@rotorsoft/act-pg-v0.25.0) (2026-05-19)


### Features

* **act-pg:** wire lanes through PostgresStore ([52ee53f](https://github.com/rotorsoft/act-root/commit/52ee53f805112dd7d5b5d12fd3581cd9bd484604))
* **act-sqlite:** wire lanes through SqliteStore and consolidate the lane contract into the TCK ([70c062b](https://github.com/rotorsoft/act-root/commit/70c062b256b273982ca9e6d155a8606020fd35e4))
* **act:** human-readable drain traces + lane suffix; lane on ack/block ([82fc17a](https://github.com/rotorsoft/act-root/commit/82fc17aea2f7eeef21be3ba1c387aac4591cd603)), closes [#id](https://github.com/rotorsoft/act-root/issues/id) [#id](https://github.com/rotorsoft/act-root/issues/id)
* **act:** parallel lane drain + per-lane workers; PG benchmark headline ([f76bc31](https://github.com/rotorsoft/act-root/commit/f76bc3146b0943c71d57992c8b270c85ed5e4eb1))
* **act:** per-lane DrainController fan-out in the orchestrator ([71612ee](https://github.com/rotorsoft/act-root/commit/71612ee56ab094a57ce05de086c7a13f6be75841))

# [@rotorsoft/act-pg-v0.24.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.23.0...@rotorsoft/act-pg-v0.24.0) (2026-05-17)


### Features

* **act:** add Store.query_stats — batched per-stream aggregates ([#752](https://github.com/rotorsoft/act-root/issues/752)) ([fb1cbbc](https://github.com/rotorsoft/act-root/commit/fb1cbbcb99d02fd20bb3a6fa54ae48822f09c439)), closes [#639](https://github.com/rotorsoft/act-root/issues/639) [#639](https://github.com/rotorsoft/act-root/issues/639) [#708](https://github.com/rotorsoft/act-root/issues/708) [#639](https://github.com/rotorsoft/act-root/issues/639) [#639](https://github.com/rotorsoft/act-root/issues/639) [#639](https://github.com/rotorsoft/act-root/issues/639) [#639](https://github.com/rotorsoft/act-root/issues/639) [#708](https://github.com/rotorsoft/act-root/issues/708) [#639](https://github.com/rotorsoft/act-root/issues/639) [#639](https://github.com/rotorsoft/act-root/issues/639) [#639](https://github.com/rotorsoft/act-root/issues/639) [#639](https://github.com/rotorsoft/act-root/issues/639)

# [@rotorsoft/act-pg-v0.23.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.22.0...@rotorsoft/act-pg-v0.23.0) (2026-05-16)


### Features

* **act:** add app.unblock for poison-message recovery ([0374df8](https://github.com/rotorsoft/act-root/commit/0374df897143ead2d9b0251e973e24249bc29db7))
* **act:** reset and unblock accept string[] or StreamFilter; add app.blocked_streams ([1cd4e98](https://github.com/rotorsoft/act-root/commit/1cd4e9889c0dd934b81fdfb660c5d8cf4cc96803))


### BREAKING CHANGES

* **act:** for adapters that don't implement it yet; capability-
gated in the TCK). Implemented across all three in-tree adapters:

- InMemoryStore: new InMemoryStream.unblock() that flips _blocked and
  returns whether the stream was actually flipped.
- PostgresStore: single UPDATE with WHERE blocked = true so rowCount
  reflects only streams that flipped.
- SqliteStore: transactional UPDATE per stream, mirrors the PG semantics.

All three set retry = -1 (matching the InMemoryStore convention) so the
first post-unblock claim returns retry = 0 ("first attempt"). Storing 0
would make claim's post-bump return 1, mis-reporting the post-recovery
attempt as a continuation of the failed sequence.

Adds Act.unblock(streams) that wraps store().unblock() and arms the
orchestrator's drain flag so a settled app picks up the now-free streams
on the next cycle. Symmetric with the existing Act.reset() wrapper.

TCK: new "unblock" describe block with four cases — happy path
(blocked → unblock → claim resumes at preserved watermark, retry = 0),
no-op on unblocked stream, no-op on unknown/empty, mixed input counts
only the actually-blocked streams.

Integration test in non-retryable.spec.ts exercises the full
NonRetryableError → block → unblock → reprocess flow: handler throws
permanent error, drain blocks immediately, app.unblock(streams) clears
the flag, next drain succeeds at the SAME event (not replayed from
zero).

Docs:
- docs/concepts/error-handling.md gains an "unblock" subsection
  contrasting it with reset.
- docs/architecture/concurrency-model.md's "block" exit description
  updated to mention NonRetryableError and the unblock/reset choice.
- docs/guides/production-checklist.md changes the recovery instruction
  from "Unblock with app.reset" to "recover with app.unblock; reset is
  for rebuilds."
- libs/act-http/README.md adds a "Recovering a blocked stream"
  subsection — important because 4xx blocks are now the common case
  and reset would re-fire all historical webhooks.
- book/act-604-non-retryable.md gains a section on the recovery
  primitive, including the retry = -1 convention rationale.

Tests: 1556 passed (3 new unblock tests in TCK, 2 new in non-retryable
spec). Coverage 99.95% branches globally — drops from 100% are in
defensive error paths (rowCount ?? 0, rollback) that mirror the
existing untested paths in reset.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>

# [@rotorsoft/act-pg-v0.22.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.21.1...@rotorsoft/act-pg-v0.22.0) (2026-05-14)


### Features

* **act-tck:** extract Store/Cache/Logger TCK package (ACT-302) ([ff9bfd4](https://github.com/rotorsoft/act-root/commit/ff9bfd44b3cf36890186c6db7965c531458953a2))

# [@rotorsoft/act-pg-v0.21.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.21.0...@rotorsoft/act-pg-v0.21.1) (2026-05-14)


### Bug Fixes

* **deps:** update dependency @rotorsoft/act to v0.39.0 ([5ca8f1f](https://github.com/rotorsoft/act-root/commit/5ca8f1f2031c72aef4b85efcb3f999285d23b5f7))

# [@rotorsoft/act-pg-v0.21.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.20.2...@rotorsoft/act-pg-v0.21.0) (2026-05-12)


### Features

* **act:** test helpers — sandbox + fixture for parallel-safe per-test isolation (ACT-503) ([ea38cf5](https://github.com/rotorsoft/act-root/commit/ea38cf5136417531f5cc46313e8c4a587221958e))

# [@rotorsoft/act-pg-v0.20.2](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.20.1...@rotorsoft/act-pg-v0.20.2) (2026-05-10)


### Bug Fixes

* **ci:** rebuild dist in CD instead of relying on broken artifact ([992a334](https://github.com/rotorsoft/act-root/commit/992a334fa356b98ec6dbbb34674318f77e067f78))

# [@rotorsoft/act-pg-v0.20.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.20.0...@rotorsoft/act-pg-v0.20.1) (2026-05-10)


### Bug Fixes

* unify workspace bench config + repair CI bench summary + npm keywords ([56b192c](https://github.com/rotorsoft/act-root/commit/56b192c1bd6d217a76099c7d185d0620d908edc0))

# [@rotorsoft/act-pg-v0.20.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.19.0...@rotorsoft/act-pg-v0.20.0) (2026-05-10)


### Features

* **act-pg:** add PG single-process reaction latency bench (ACT-103) ([8554f57](https://github.com/rotorsoft/act-root/commit/8554f5782ef0b8905e39171e3711934a5960e03a))
* **act:** per-stream reaction priority lanes (ACT-102) ([c08f18a](https://github.com/rotorsoft/act-root/commit/c08f18a05bbf478c4e0128dbd175897bb18dd701))
* **act:** reaction latency bench + workspace bench unification (ACT-103) ([79d419d](https://github.com/rotorsoft/act-root/commit/79d419dbee73dc0fbda65599e4f687362471aecd))

# [@rotorsoft/act-pg-v0.19.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.18.6...@rotorsoft/act-pg-v0.19.0) (2026-05-10)


### Features

* **act:** add Store.notify hook for cross-process drain wakeup (ACT-101) ([f1f40cf](https://github.com/rotorsoft/act-root/commit/f1f40cf608ba107c88bd0a0144c49af2ece47fe7))

# [@rotorsoft/act-pg-v0.18.6](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.18.5...@rotorsoft/act-pg-v0.18.6) (2026-05-09)


### Bug Fixes

* **builders:** split .emit() overloads + zod as peer dep ([b766671](https://github.com/rotorsoft/act-root/commit/b76667124752d9dbc5e34e1508d3628f8eb6112d))

# [@rotorsoft/act-pg-v0.18.5](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.18.4...@rotorsoft/act-pg-v0.18.5) (2026-05-06)


### Bug Fixes

* **deps:** update dependency zod to ^4.4.3 ([84c5bc7](https://github.com/rotorsoft/act-root/commit/84c5bc77bd55edb427f202ce43acf38878c23003))

# [@rotorsoft/act-pg-v0.18.4](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.18.3...@rotorsoft/act-pg-v0.18.4) (2026-05-04)


### Bug Fixes

* **deps:** update dependency zod to ^4.4.2 ([abaa2ee](https://github.com/rotorsoft/act-root/commit/abaa2ee59989073b1bdb67fa1f989e2572fddb04))

# [@rotorsoft/act-pg-v0.18.3](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.18.2...@rotorsoft/act-pg-v0.18.3) (2026-05-03)

# [@rotorsoft/act-pg-v0.18.2](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.18.1...@rotorsoft/act-pg-v0.18.2) (2026-05-03)

# [@rotorsoft/act-pg-v0.18.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.18.0...@rotorsoft/act-pg-v0.18.1) (2026-05-02)


### Bug Fixes

* **act-pg:** update test bench import after src/internal move ([935c5b5](https://github.com/rotorsoft/act-root/commit/935c5b5e8e2ef1da391f5f94938c281f0bb63b68))

# [@rotorsoft/act-pg-v0.18.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.17.1...@rotorsoft/act-pg-v0.18.0) (2026-05-02)


* fix(deps)!: declare @rotorsoft/act as peer dep in adapters ([785b7b7](https://github.com/rotorsoft/act-root/commit/785b7b71ad223e0ca10944a0cc514ecd59a714ac)), closes [#632](https://github.com/rotorsoft/act-root/issues/632) [#632](https://github.com/rotorsoft/act-root/issues/632)


### BREAKING CHANGES

* consumers of @rotorsoft/act-pg, @rotorsoft/act-sqlite,
and @rotorsoft/act-pino must explicitly declare @rotorsoft/act as a
direct dependency. In practice every consumer that uses an adapter
already imports from @rotorsoft/act directly, so this formalizes
existing reality. After upgrading to the new adapter versions a single
time, future bumps to @rotorsoft/act alone are sufficient — adapters
follow automatically via the wide peer range.

# [@rotorsoft/act-pg-v0.17.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.17.0...@rotorsoft/act-pg-v0.17.1) (2026-05-01)


### Bug Fixes

* **deps:** update dependency zod to ^4.4.1 ([de538f5](https://github.com/rotorsoft/act-root/commit/de538f5e61a43cbdcb25d07049579d4a0eab0e8a))

# [@rotorsoft/act-pg-v0.17.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.16.0...@rotorsoft/act-pg-v0.17.0) (2026-04-27)


### Features

* **act:** add Store.query_streams for subscription introspection ([508c724](https://github.com/rotorsoft/act-root/commit/508c724a4176750dea5d9356e2e8290496331e61))

# [@rotorsoft/act-pg-v0.16.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.15.0...@rotorsoft/act-pg-v0.16.0) (2026-04-13)


### Bug Fixes

* **act-pg:** per-stream DELETE in loop instead of RETURNING all rows ([1d604bf](https://github.com/rotorsoft/act-root/commit/1d604bfcac5d43b74d91adf06f1836ad68856361))
* **act:** pass proper meta from close() to store.truncate() ([2dbd31a](https://github.com/rotorsoft/act-root/commit/2dbd31a50eac4189f3b011fabf9030db7d704c14))
* **act:** truncate returns committed seeds for correct cache warming ([f42fb94](https://github.com/rotorsoft/act-root/commit/f42fb9421ed9a0808baf14bec797631729477e44))
* **act:** use Schema and EventMeta types in truncate implementations ([6c958a6](https://github.com/rotorsoft/act-root/commit/6c958a66b1dd15aa84750e20df976ff0bdbc8407))


### Features

* **act:** add close-the-books stream archival and truncation ([30d6587](https://github.com/rotorsoft/act-root/commit/30d6587c903022da5d0f10fa3b7b90521c2d60ce)), closes [#562](https://github.com/rotorsoft/act-root/issues/562)
* **act:** atomic guard-first close with truncate+seed transaction ([034e20a](https://github.com/rotorsoft/act-root/commit/034e20a5b2ee037cdd90af3531bf03c7115ebbd5))


### Performance Improvements

* **act-pg:** single DELETE RETURNING instead of SELECT count + DELETE ([fb00704](https://github.com/rotorsoft/act-root/commit/fb007047aa980e4c2d44be0d9cb1adf527b31370))

# [@rotorsoft/act-pg-v0.15.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.14.4...@rotorsoft/act-pg-v0.15.0) (2026-04-11)


### Features

* **act, act-pg:** add Store.reset() for projection rebuild ([66fa95a](https://github.com/rotorsoft/act-root/commit/66fa95ac63e03da4da472f14cc3776c1f09b1826)), closes [#564](https://github.com/rotorsoft/act-root/issues/564)

# [@rotorsoft/act-pg-v0.14.4](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.14.3...@rotorsoft/act-pg-v0.14.4) (2026-04-09)


### Bug Fixes

* **act:** harden framework with correctness and safety fixes ([7b6406a](https://github.com/rotorsoft/act-root/commit/7b6406aa5e7179e4d0a7bf3e91829670dd51226b))

# [@rotorsoft/act-pg-v0.14.3](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.14.2...@rotorsoft/act-pg-v0.14.3) (2026-04-08)


### Performance Improvements

* **act:** add PostgreSQL batch projection benchmark — 20x speedup ([44a4d06](https://github.com/rotorsoft/act-root/commit/44a4d0694a14914b04591002351661c3a2df82d0))
* **act:** pg batch benchmark at 1K/5K/10K — consistent ~19x speedup ([4b25585](https://github.com/rotorsoft/act-root/commit/4b25585b63c472b5fd43882c4cf5d3a63fe16daf))

# [@rotorsoft/act-pg-v0.14.2](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.14.1...@rotorsoft/act-pg-v0.14.2) (2026-03-29)


### Bug Fixes

* **security:** sanitize SQL identifiers, escape RegExp, fix code injection vectors ([afbe25e](https://github.com/rotorsoft/act-root/commit/afbe25e5e61c75d0d245070bb6c9b79affb9fe74))

# [@rotorsoft/act-pg-v0.14.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.14.0...@rotorsoft/act-pg-v0.14.1) (2026-03-27)


### Bug Fixes

* **act, act-pg:** add stream_exact query option for exact stream matching ([1ed4e5b](https://github.com/rotorsoft/act-root/commit/1ed4e5bf98ac454d60ea5aa9563e5338c75e2b2d))

# [@rotorsoft/act-pg-v0.14.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.13.1...@rotorsoft/act-pg-v0.14.0) (2026-03-25)


### Features

* **act:** add Logger interface JSDoc cross-references ([e9772d5](https://github.com/rotorsoft/act-root/commit/e9772d54fc5e70eed9b010d97efdfe96a68d1bfb))

# [@rotorsoft/act-pg-v0.13.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.13.0...@rotorsoft/act-pg-v0.13.1) (2026-03-16)


### Bug Fixes

* clear _needs_drain on empty claim, 100% line/function coverage, realistic PG bench ([08e350a](https://github.com/rotorsoft/act-root/commit/08e350a932d7a7deb7fe5101c346831c0386858a))

# [@rotorsoft/act-pg-v0.13.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.12.0...@rotorsoft/act-pg-v0.13.0) (2026-03-15)


### Features

* **act-pg:** pass through full pg.PoolConfig for connection tuning ([d8c8da9](https://github.com/rotorsoft/act-root/commit/d8c8da9001ce33ec85b4711e9a22c4204d293a56))

# [@rotorsoft/act-pg-v0.12.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.11.0...@rotorsoft/act-pg-v0.12.0) (2026-03-15)


### Features

* **act:** watermark-aware claim filtering ([23fcb78](https://github.com/rotorsoft/act-root/commit/23fcb7838dfd9c115d35faeb59cbf5989200028e))

# [@rotorsoft/act-pg-v0.11.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.10.0...@rotorsoft/act-pg-v0.11.0) (2026-03-15)


### Features

* **act:** correlation checkpoint with static resolver optimization ([2291906](https://github.com/rotorsoft/act-root/commit/2291906202aa5fdc332b7e9c96fc63fea85c8b8e))

# [@rotorsoft/act-pg-v0.10.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.9.0...@rotorsoft/act-pg-v0.10.0) (2026-03-15)


### Features

* **act:** replace poll/lease with claim/subscribe ([18a1444](https://github.com/rotorsoft/act-root/commit/18a1444f287046d1b1612e7f35f02f11e0a4e729))


### Performance Improvements

* **act:** add multi-worker contention benchmark ([9787cb6](https://github.com/rotorsoft/act-root/commit/9787cb6caec65787fd80f8f4aa31674ddd121a1f))

# [@rotorsoft/act-pg-v0.9.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.8.4...@rotorsoft/act-pg-v0.9.0) (2026-03-14)


### Features

* **act:** add PostgresStore cache benchmark and fix coverage ([8f8a901](https://github.com/rotorsoft/act-root/commit/8f8a901f326b637d94de075c129dbb3bc6e0d04d))
* **act:** add snap variants to cache benchmarks ([83ae55b](https://github.com/rotorsoft/act-root/commit/83ae55ba421669453280764729c1fae87372e81b))
* **act:** always-on cache with snap timing fix ([f797233](https://github.com/rotorsoft/act-root/commit/f7972335ee507bffe75b184e599b5b6298aaeee4))

# [@rotorsoft/act-pg-v0.8.4](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.8.3...@rotorsoft/act-pg-v0.8.4) (2026-03-14)


### Bug Fixes

* **act:** use workspace:^ and order CD matrix by dependency chain ([4a5287e](https://github.com/rotorsoft/act-root/commit/4a5287eb53a038cf8e81fcc8493427f7125fd94e))

# [@rotorsoft/act-pg-v0.8.3](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.8.2...@rotorsoft/act-pg-v0.8.3) (2026-03-13)


### Bug Fixes

* **act-pg:** use sequential inserts in commit to avoid pg deprecation warning ([92162a2](https://github.com/rotorsoft/act-root/commit/92162a29c6ea5e01a3484569de0261def8f6d99a))

# [@rotorsoft/act-pg-v0.8.2](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.8.1...@rotorsoft/act-pg-v0.8.2) (2026-03-05)


### Bug Fixes

* **deps:** update dependency pg to ^8.20.0 ([fa3dfd2](https://github.com/rotorsoft/act-root/commit/fa3dfd235ea04a3635b9bbbeeaea0eda291d8213))

# [@rotorsoft/act-pg-v0.8.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.8.0...@rotorsoft/act-pg-v0.8.1) (2026-03-02)


### Bug Fixes

* **deps:** update dependency pg to ^8.19.0 ([1610622](https://github.com/rotorsoft/act-root/commit/16106223189d4612a614455eeec7b3a025fc62b9))

# [@rotorsoft/act-pg-v0.8.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.7.0...@rotorsoft/act-pg-v0.8.0) (2026-02-20)


### Features

* **act:** streamline state builder with passthrough defaults ([fe1362f](https://github.com/rotorsoft/act-root/commit/fe1362fd912c14257fb4cfa1e765d0c85c5eb410))

# [@rotorsoft/act-pg-v0.7.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.6.0...@rotorsoft/act-pg-v0.7.0) (2026-02-18)


### Features

* rename builder methods to improve typings ([a22dd89](https://github.com/rotorsoft/act-root/commit/a22dd8969b52525fa340a9d4d35b4a679fdb2242))

# [@rotorsoft/act-pg-v0.6.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-pg-v0.5.22...@rotorsoft/act-pg-v0.6.0) (2026-02-13)


### Features

* **act:** replace state("Name", schema) with state({ Name: schema }) record shorthand ([db9a3f2](https://github.com/rotorsoft/act-root/commit/db9a3f24b661c784496d8a51c0e5176b453a6423)), closes [#390](https://github.com/rotorsoft/act-root/issues/390)
