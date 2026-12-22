# [@rotorsoft/act-v2.6.1](https://github.com/Rotorsoft/act-root/compare/%40rotorsoft%2Fact-v2.6.0...%40rotorsoft%2Fact-v2.6.1) (2026-12-22)

### Bug Fixes

* **act:** say when Snapshot.event is set, since a cached load has none ([#2910](https://github.com/Rotorsoft/act-root/issues/2910)) ([eb4e98e](https://github.com/Rotorsoft/act-root/commit/eb4e98e6972c536de531a618d6474fd4b3f1009e)), closes [#2909](https://github.com/Rotorsoft/act-root/issues/2909)

# [@rotorsoft/act-v2.6.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.5.3...@rotorsoft/act-v2.6.0) (2026-12-19)


### Features

* **act-pg:** a cell keeps its tenants apart by default ([#2883](https://github.com/Rotorsoft/act-root/issues/2883)) ([edf8a05](https://github.com/Rotorsoft/act-root/commit/edf8a053de11f6d146665ddb254ad00dacb43bab))

# [@rotorsoft/act-v2.5.3](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.5.2...@rotorsoft/act-v2.5.3) (2026-12-19)


### Bug Fixes

* **act-pg:** starting a worker and finishing work no longer block each other ([#2887](https://github.com/Rotorsoft/act-root/issues/2887)) ([997daa3](https://github.com/Rotorsoft/act-root/commit/997daa350b409f4af2f487bd9b0b1d217428e03b))

# [@rotorsoft/act-v2.5.2](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.5.1...@rotorsoft/act-v2.5.2) (2026-12-19)


### Bug Fixes

* **act:** a load notices a cached state from an earlier copy of the stream ([#2869](https://github.com/Rotorsoft/act-root/issues/2869)) ([b1a66e7](https://github.com/Rotorsoft/act-root/commit/b1a66e7a7aa8c1cdac896b320e953ff16c920ecd)), closes [#2867](https://github.com/Rotorsoft/act-root/issues/2867)

# [@rotorsoft/act-v2.5.1](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.5.0...@rotorsoft/act-v2.5.1) (2026-12-17)


### Bug Fixes

* **act:** lanes share the process's first scan too ([#2848](https://github.com/Rotorsoft/act-root/issues/2848)) ([bd38524](https://github.com/Rotorsoft/act-root/commit/bd3852495806eebd06828dc7ed97091874984355))

# [@rotorsoft/act-v2.5.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.4.0...@rotorsoft/act-v2.5.0) (2026-12-17)


### Features

* **act:** one splitFrontiers for the stores that pick claims in memory ([#2836](https://github.com/Rotorsoft/act-root/issues/2836)) ([598331a](https://github.com/Rotorsoft/act-root/commit/598331af5dbe0a6da9a570c12fb25bb09e0fe45e))

# [@rotorsoft/act-v2.4.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.3.12...@rotorsoft/act-v2.4.0) (2026-12-16)


### Features

* **act:** settle the lane rule at the store with a declared subscribe ([dc38cd2](https://github.com/Rotorsoft/act-root/commit/dc38cd28f7736c69d8ced960acb8d1d12c183715))

# [@rotorsoft/act-v2.3.12](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.3.11...@rotorsoft/act-v2.3.12) (2026-12-15)


### Bug Fixes

* **act:** refuse a NaN maxSize on InMemoryCache ([#2824](https://github.com/Rotorsoft/act-root/issues/2824)) ([23e7ab0](https://github.com/Rotorsoft/act-root/commit/23e7ab074c76ff466724e6eda34336dc3ee0791f))

# [@rotorsoft/act-v2.3.11](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.3.10...@rotorsoft/act-v2.3.11) (2026-12-15)


### Bug Fixes

* **act:** .autocloses accepts an old event version beside the new one ([#2822](https://github.com/Rotorsoft/act-root/issues/2822)) ([0b7d58f](https://github.com/Rotorsoft/act-root/commit/0b7d58f989edc081f34876ef6a274579ea3545af))

# [@rotorsoft/act-v2.3.10](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.3.9...@rotorsoft/act-v2.3.10) (2026-12-15)


### Bug Fixes

* **act-http:** a live page opens on the current state after a restart ([#2819](https://github.com/Rotorsoft/act-root/issues/2819)) ([ae7f278](https://github.com/Rotorsoft/act-root/commit/ae7f278190666847debf0c2ebdc87a8415ceda85))

# [@rotorsoft/act-v2.3.9](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.3.8...@rotorsoft/act-v2.3.9) (2026-12-15)


### Bug Fixes

* **act:** lanes share one scan, and a repeated mark no longer hides work ([#2817](https://github.com/Rotorsoft/act-root/issues/2817)) ([63b41b3](https://github.com/Rotorsoft/act-root/commit/63b41b3ac3492b30fe1737c0a5f5e1c07d3e258b)), closes [#2812](https://github.com/Rotorsoft/act-root/issues/2812)

# [@rotorsoft/act-v2.3.8](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.3.7...@rotorsoft/act-v2.3.8) (2026-12-14)


### Bug Fixes

* **act:** act().build() refuses an .autocloses is event the state can't close on ([#2802](https://github.com/Rotorsoft/act-root/issues/2802)) ([ac6a8a6](https://github.com/Rotorsoft/act-root/commit/ac6a8a6c88fdf1398d6c4eb74be8ef86784e79f2)), closes [#2798](https://github.com/Rotorsoft/act-root/issues/2798)

# [@rotorsoft/act-v2.3.7](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.3.6...@rotorsoft/act-v2.3.7) (2026-12-14)


### Bug Fixes

* **act:** a restarted or late-starting onlyLanes shard runs its reactions ([#2800](https://github.com/Rotorsoft/act-root/issues/2800)) ([eb21153](https://github.com/Rotorsoft/act-root/commit/eb21153a6724bd59163753ca3750535c0db2b72d)), closes [#2776](https://github.com/Rotorsoft/act-root/issues/2776) [#2776](https://github.com/Rotorsoft/act-root/issues/2776) [#2796](https://github.com/Rotorsoft/act-root/issues/2796) [#2774](https://github.com/Rotorsoft/act-root/issues/2774) [#2796](https://github.com/Rotorsoft/act-root/issues/2796)
* **act:** an is-only close policy runs only on its is events ([#2780](https://github.com/Rotorsoft/act-root/issues/2780)) ([ae41635](https://github.com/Rotorsoft/act-root/commit/ae41635ebc6f9e19458df34d6d2160e577702375)), closes [#2779](https://github.com/Rotorsoft/act-root/issues/2779)

# [@rotorsoft/act-v2.3.6](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.3.5...@rotorsoft/act-v2.3.6) (2026-12-13)


### Bug Fixes

* **act:** an onlyLanes shard marks only targets on its own lanes ([#2776](https://github.com/Rotorsoft/act-root/issues/2776)) ([04c2119](https://github.com/Rotorsoft/act-root/commit/04c21190abe797a662553b54215732b3b80216d6)), closes [#2774](https://github.com/Rotorsoft/act-root/issues/2774)
* **act:** settled waits for a lane whose pass is scheduled, not only running ([#2775](https://github.com/Rotorsoft/act-root/issues/2775)) ([a7c703f](https://github.com/Rotorsoft/act-root/commit/a7c703f5d35ba42558f424aabc0303ba88659afc)), closes [#2772](https://github.com/Rotorsoft/act-root/issues/2772)

# [@rotorsoft/act-v2.3.5](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.3.4...@rotorsoft/act-v2.3.5) (2026-12-13)


### Bug Fixes

* **act:** settle drains free lanes while a slow lane's pass runs ([#2771](https://github.com/Rotorsoft/act-root/issues/2771)) ([b237447](https://github.com/Rotorsoft/act-root/commit/b237447d3f9ade3acb9a77b40ade0eb82da9330e)), closes [#2770](https://github.com/Rotorsoft/act-root/issues/2770) [#2770](https://github.com/Rotorsoft/act-root/issues/2770)

# [@rotorsoft/act-v2.3.4](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.3.3...@rotorsoft/act-v2.3.4) (2026-12-08)


### Bug Fixes

* **inspector:** count autoclose's subscription as retired with its aggregate ([#2736](https://github.com/Rotorsoft/act-root/issues/2736)) ([594d887](https://github.com/Rotorsoft/act-root/commit/594d887fe88cebd4d6c9a477cec69ca26f2b6999))

# [@rotorsoft/act-v2.3.3](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.3.2...@rotorsoft/act-v2.3.3) (2026-12-08)


### Bug Fixes

* **act:** settle's scan skips the store while the circuit breaker is open ([#2734](https://github.com/Rotorsoft/act-root/issues/2734)) ([4f6d7e8](https://github.com/Rotorsoft/act-root/commit/4f6d7e8d31a815ec8aa54bfe41223f7b92a4f98b))

# [@rotorsoft/act-v2.3.2](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.3.1...@rotorsoft/act-v2.3.2) (2026-12-07)


### Bug Fixes

* **act:** build() refuses option keys it doesn't have ([#2722](https://github.com/Rotorsoft/act-root/issues/2722)) ([9e2efd0](https://github.com/Rotorsoft/act-root/commit/9e2efd0d8a4cad32f9df90a94afbd98da2274171))

# [@rotorsoft/act-v2.3.1](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.3.0...@rotorsoft/act-v2.3.1) (2026-12-03)


### Bug Fixes

* **act:** a dynamic target with no source reads its event's stream ([#2689](https://github.com/Rotorsoft/act-root/issues/2689)) ([c594dec](https://github.com/Rotorsoft/act-root/commit/c594dec5ccfad0bb15e2d6fc48c83e139ea69d86)), closes [#2683](https://github.com/Rotorsoft/act-root/issues/2683) [#2686](https://github.com/Rotorsoft/act-root/issues/2686)

# [@rotorsoft/act-v2.3.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.2.6...@rotorsoft/act-v2.3.0) (2026-12-01)


### Features

* **act-tck:** runPiiEncryptionTck, plus envelope doc and workflow fixes ([#2678](https://github.com/Rotorsoft/act-root/issues/2678)) ([41b9c4e](https://github.com/Rotorsoft/act-root/commit/41b9c4e64d267061c947cfe9339e9c33865276bf)), closes [#2664](https://github.com/Rotorsoft/act-root/issues/2664) [#2665](https://github.com/Rotorsoft/act-root/issues/2665) [#2666](https://github.com/Rotorsoft/act-root/issues/2666) [#2668](https://github.com/Rotorsoft/act-root/issues/2668) [#2668](https://github.com/Rotorsoft/act-root/issues/2668) [#2674](https://github.com/Rotorsoft/act-root/issues/2674)

# [@rotorsoft/act-v2.2.6](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.2.5...@rotorsoft/act-v2.2.6) (2026-12-01)


### Bug Fixes

* **deps:** update non-major dependencies ([#2672](https://github.com/Rotorsoft/act-root/issues/2672)) ([53049f5](https://github.com/Rotorsoft/act-root/commit/53049f5904341077a0df04977b6c20f391fd3703))

# [@rotorsoft/act-v2.2.5](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.2.4...@rotorsoft/act-v2.2.5) (2026-11-26)


### Bug Fixes

* the six debug wave 33 bugs ([#2650](https://github.com/Rotorsoft/act-root/issues/2650)) ([27072e0](https://github.com/Rotorsoft/act-root/commit/27072e0d45c4ef203b06702d5166b038b2c946f7)), closes [#2643](https://github.com/Rotorsoft/act-root/issues/2643) [#2647](https://github.com/Rotorsoft/act-root/issues/2647) [#2648](https://github.com/Rotorsoft/act-root/issues/2648) [#2646](https://github.com/Rotorsoft/act-root/issues/2646) [#2645](https://github.com/Rotorsoft/act-root/issues/2645) [#2644](https://github.com/Rotorsoft/act-root/issues/2644)

# [@rotorsoft/act-v2.2.4](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.2.3...@rotorsoft/act-v2.2.4) (2026-11-26)


### Bug Fixes

* **act:** restoring into the app's own store clears the state cache ([#2641](https://github.com/Rotorsoft/act-root/issues/2641)) ([966db88](https://github.com/Rotorsoft/act-root/commit/966db88e4218d8612f7df2b3ef12386e66657570)), closes [#2640](https://github.com/Rotorsoft/act-root/issues/2640)

# [@rotorsoft/act-v2.2.3](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.2.2...@rotorsoft/act-v2.2.3) (2026-11-26)


### Bug Fixes

* stall on streamLimit 0, SSE checks and types, scaffold auth twins ([#2637](https://github.com/Rotorsoft/act-root/issues/2637)) ([6050c28](https://github.com/Rotorsoft/act-root/commit/6050c28e1fbfc17ba2a9387ccfe88a1acbe5c708)), closes [#2624](https://github.com/Rotorsoft/act-root/issues/2624) [#2627](https://github.com/Rotorsoft/act-root/issues/2627) [#2626](https://github.com/Rotorsoft/act-root/issues/2626) [#2625](https://github.com/Rotorsoft/act-root/issues/2625) [#2623](https://github.com/Rotorsoft/act-root/issues/2623) [#2628](https://github.com/Rotorsoft/act-root/issues/2628)

# [@rotorsoft/act-v2.2.2](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.2.1...@rotorsoft/act-v2.2.2) (2026-11-24)


### Bug Fixes

* **deps:** update non-major dependencies ([#2616](https://github.com/Rotorsoft/act-root/issues/2616)) ([f56e6aa](https://github.com/Rotorsoft/act-root/commit/f56e6aa0e7a4c54bea3a51fb1c7bda2929b6b900))

# [@rotorsoft/act-v2.2.1](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.2.0...@rotorsoft/act-v2.2.1) (2026-11-20)


### Bug Fixes

* sandbox frees its ports on a failed build, timers capped, act-http/api exports its types ([#2612](https://github.com/Rotorsoft/act-root/issues/2612)) ([e8ffc60](https://github.com/Rotorsoft/act-root/commit/e8ffc601b949702f3e454db8b06078e859afaa64)), closes [#2607](https://github.com/Rotorsoft/act-root/issues/2607) [#2608](https://github.com/Rotorsoft/act-root/issues/2608) [#2609](https://github.com/Rotorsoft/act-root/issues/2609) [#2610](https://github.com/Rotorsoft/act-root/issues/2610)

# [@rotorsoft/act-v2.2.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.1.16...@rotorsoft/act-v2.2.0) (2026-11-18)


### Features

* **act-http:** let callers address an entity's stream, typed per state ([#2583](https://github.com/Rotorsoft/act-root/issues/2583)) ([1c831ed](https://github.com/Rotorsoft/act-root/commit/1c831ed30904e259d18efdf4a422bcb02d2e1edc)), closes [#2578](https://github.com/Rotorsoft/act-root/issues/2578)

# [@rotorsoft/act-v2.1.16](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.1.15...@rotorsoft/act-v2.1.16) (2026-11-18)


### Bug Fixes

* **act:** check a load's asOf and every query bound, and finish shutdown when a disposer fails ([#2577](https://github.com/Rotorsoft/act-root/issues/2577)) ([ebaa25c](https://github.com/Rotorsoft/act-root/commit/ebaa25c0e8626470b8385d15fa553aba9aeb32d0)), closes [#2572](https://github.com/Rotorsoft/act-root/issues/2572) [#2573](https://github.com/Rotorsoft/act-root/issues/2573)
* **act:** find sensitive fields in an event declared as an intersection, z.lazy or pipe ([#2575](https://github.com/Rotorsoft/act-root/issues/2575)) ([c9117c3](https://github.com/Rotorsoft/act-root/commit/c9117c3b97daaf50c99ceba4651616ff84e44c15)), closes [#2570](https://github.com/Rotorsoft/act-root/issues/2570)

# [@rotorsoft/act-v2.1.15](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.1.14...@rotorsoft/act-v2.1.15) (2026-11-18)


### Bug Fixes

* **act:** check app.query's limit, the one [#2541](https://github.com/Rotorsoft/act-root/issues/2541) missed ([#2568](https://github.com/Rotorsoft/act-root/issues/2568)) ([a48f65b](https://github.com/Rotorsoft/act-root/commit/a48f65bfa8f3034d0ff01255caec45c7a9116bd0)), closes [#2556](https://github.com/Rotorsoft/act-root/issues/2556)

# [@rotorsoft/act-v2.1.14](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.1.13...@rotorsoft/act-v2.1.14) (2026-11-15)


### Bug Fixes

* **act:** sensitive fields from the registry, no accidental exports ([#2537](https://github.com/Rotorsoft/act-root/issues/2537)) ([2996eba](https://github.com/Rotorsoft/act-root/commit/2996eba34eb16d581abe830a0ed8e19766325679))

# [@rotorsoft/act-v2.1.13](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.1.12...@rotorsoft/act-v2.1.13) (2026-11-15)


### Bug Fixes

* **act:** check the poll frequency and every query limit where they enter ([#2541](https://github.com/Rotorsoft/act-root/issues/2541)) ([7837a18](https://github.com/Rotorsoft/act-root/commit/7837a181503a85242895e998670ceaf191901b0c))

# [@rotorsoft/act-v2.1.12](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.1.11...@rotorsoft/act-v2.1.12) (2026-11-15)


### Bug Fixes

* **act:** a crash caught by act's handlers exits with code 1 ([#2532](https://github.com/Rotorsoft/act-root/issues/2532)) ([024f9c7](https://github.com/Rotorsoft/act-root/commit/024f9c71fb4ae2498cfccf69cdd575083abdc7ad))
* **act:** drop the state projections' fold caches when a restore replaces the app's log ([#2531](https://github.com/Rotorsoft/act-root/issues/2531)) ([af93db0](https://github.com/Rotorsoft/act-root/commit/af93db0fe1d69418597bb542ba5b4ba1f0df869b))
* **act:** keep function and class names in the bundle, so ports log their real names ([#2533](https://github.com/Rotorsoft/act-root/issues/2533)) ([b9aee81](https://github.com/Rotorsoft/act-root/commit/b9aee8148f39a545b9491952075de33e3e1d1ac7))

# [@rotorsoft/act-v2.1.11](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.1.10...@rotorsoft/act-v2.1.11) (2026-11-15)

# [@rotorsoft/act-v2.1.10](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.1.9...@rotorsoft/act-v2.1.10) (2026-11-15)

# [@rotorsoft/act-v2.1.9](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.1.8...@rotorsoft/act-v2.1.9) (2026-11-15)


### Bug Fixes

* **act:** refuse a NaN or negative audit threshold, and mark page_size as having no effect ([#2504](https://github.com/Rotorsoft/act-root/issues/2504)) ([bd6469e](https://github.com/Rotorsoft/act-root/commit/bd6469e76c093a77310f676023ffa2bf636ee508))

# [@rotorsoft/act-v2.1.8](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.1.7...@rotorsoft/act-v2.1.8) (2026-11-14)

# [@rotorsoft/act-v2.1.7](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.1.6...@rotorsoft/act-v2.1.7) (2026-11-14)


### Bug Fixes

* **act:** refuse a restore batch_size that isn't a positive integer ([#2503](https://github.com/Rotorsoft/act-root/issues/2503)) ([d2ba7df](https://github.com/Rotorsoft/act-root/commit/d2ba7df2778658831c8032d0d2cd3b0a2ef66c81))

# [@rotorsoft/act-v2.1.6](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.1.5...@rotorsoft/act-v2.1.6) (2026-11-14)


### Bug Fixes

* **act:** finish [#2483](https://github.com/Rotorsoft/act-root/issues/2483)'s docs, and make the autoclose retry tests depend on the retry's own wake ([#2501](https://github.com/Rotorsoft/act-root/issues/2501)) ([bd0dc2a](https://github.com/Rotorsoft/act-root/commit/bd0dc2a6ed609c4eb7b3599459328193781d395a)), closes [#2482](https://github.com/Rotorsoft/act-root/issues/2482)

# [@rotorsoft/act-v2.1.5](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.1.4...@rotorsoft/act-v2.1.5) (2026-11-13)


### Bug Fixes

* **act:** revive a migration's dates before from_schema, and rename a migrated cause ([#2487](https://github.com/Rotorsoft/act-root/issues/2487)) ([428631e](https://github.com/Rotorsoft/act-root/commit/428631ef2a7e6f00c0f78589feec2d49112240a6))

# [@rotorsoft/act-v2.1.4](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.1.3...@rotorsoft/act-v2.1.4) (2026-11-13)


### Bug Fixes

* **act:** read a restore source that ignores the page filter only once ([#2484](https://github.com/Rotorsoft/act-root/issues/2484)) ([9894d78](https://github.com/Rotorsoft/act-root/commit/9894d78fe4e388349e2e420168a600631ceb0277))

# [@rotorsoft/act-v2.1.3](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.1.2...@rotorsoft/act-v2.1.3) (2026-11-13)


### Bug Fixes

* **act:** keep a stream's first snapshot when a restore drops snapshots ([#2482](https://github.com/Rotorsoft/act-root/issues/2482)) ([73b82fd](https://github.com/Rotorsoft/act-root/commit/73b82fd63636ce02aad85941671935dcaf002b13))
* **act:** retry an autoclose that was skipped or whose archive threw, the next day ([#2483](https://github.com/Rotorsoft/act-root/issues/2483)) ([d33576c](https://github.com/Rotorsoft/act-root/commit/d33576c4768a9b931162da3e69f8ed4d66d83ccb))

# [@rotorsoft/act-v2.1.2](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.1.1...@rotorsoft/act-v2.1.2) (2026-11-12)


### Bug Fixes

* **act:** run a bad dynamic priority at 0, plus three core cleanups ([#2469](https://github.com/Rotorsoft/act-root/issues/2469)) ([6e7deca](https://github.com/Rotorsoft/act-root/commit/6e7deca7c0bd7553ce88b8292a38843932401970)), closes [#2462](https://github.com/Rotorsoft/act-root/issues/2462) [#2464](https://github.com/Rotorsoft/act-root/issues/2464)

# [@rotorsoft/act-v2.1.1](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.1.0...@rotorsoft/act-v2.1.1) (2026-11-12)


### Bug Fixes

* wave 30 bugs (restore causation, TCK globals, pino single line, priority and CJS docs) ([#2459](https://github.com/Rotorsoft/act-root/issues/2459)) ([3c095ef](https://github.com/Rotorsoft/act-root/commit/3c095ef0f3824b36316f822c2a2dac2290ab56cf)), closes [#2451](https://github.com/Rotorsoft/act-root/issues/2451) [#2452](https://github.com/Rotorsoft/act-root/issues/2452)

# [@rotorsoft/act-v2.1.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.0.5...@rotorsoft/act-v2.1.0) (2026-11-12)


### Features

* **act:** /adapter subpath, explicit root exports, camelCase store rules ([#2450](https://github.com/Rotorsoft/act-root/issues/2450)) ([f58b772](https://github.com/Rotorsoft/act-root/commit/f58b772dfc13043d85f00fc0efc8f573dbbb7aee))

# [@rotorsoft/act-v2.0.5](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.0.4...@rotorsoft/act-v2.0.5) (2026-11-12)


### Bug Fixes

* **act-http:** validate webhook options, plus the 2026-11-12 run's doc fixes ([#2449](https://github.com/Rotorsoft/act-root/issues/2449)) ([51b05ba](https://github.com/Rotorsoft/act-root/commit/51b05babb66e0625431de78bc14da8d8c2c3f721))

# [@rotorsoft/act-v2.0.4](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.0.3...@rotorsoft/act-v2.0.4) (2026-11-11)


### Bug Fixes

* **recipes:** guard the recurring timer with state rules, not a version pin ([c7d95d6](https://github.com/Rotorsoft/act-root/commit/c7d95d63b6db5bcdea511d8a1d9c144e7515d2a6))

# [@rotorsoft/act-v2.0.3](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.0.2...@rotorsoft/act-v2.0.3) (2026-11-10)

# [@rotorsoft/act-v2.0.2](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.0.1...@rotorsoft/act-v2.0.2) (2026-11-10)

# [@rotorsoft/act-v2.0.1](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v2.0.0...@rotorsoft/act-v2.0.1) (2026-11-10)


### Bug Fixes

* **act:** refuse a merge where one partial declares a value and another a list ([#2407](https://github.com/Rotorsoft/act-root/issues/2407)) ([f85b33c](https://github.com/Rotorsoft/act-root/commit/f85b33c33d5c0d6a98b8d962a0be40deae23ffe3)), closes [#2385](https://github.com/Rotorsoft/act-root/issues/2385)

# [@rotorsoft/act-v2.0.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.37.8...@rotorsoft/act-v2.0.0) (2026-11-07)


* feat(act)!: .loads loads other streams and appends their events in the same commit ([#2306](https://github.com/Rotorsoft/act-root/issues/2306)) ([5f33d11](https://github.com/Rotorsoft/act-root/commit/5f33d119264ccd285002a7d34ed8634c1cc83df5)), closes [#2183](https://github.com/Rotorsoft/act-root/issues/2183)
* feat(act)!: commit(appends, meta) appends to several streams atomically ([#2304](https://github.com/Rotorsoft/act-root/issues/2304)) ([efebf3f](https://github.com/Rotorsoft/act-root/commit/efebf3fe117c3030059689c8786cb8ea4f806cf6)), closes [#2183](https://github.com/Rotorsoft/act-root/issues/2183)
* feat(act)!: mark mistakes in .emit and .loads on the mistake, and catch extra fields ([#2312](https://github.com/Rotorsoft/act-root/issues/2312)) ([164c3f9](https://github.com/Rotorsoft/act-root/commit/164c3f97e972958f357e9080347465b4059ee511))
* refactor(act)!: remove the deprecated invariant surface ([#2302](https://github.com/Rotorsoft/act-root/issues/2302)) ([64a1af0](https://github.com/Rotorsoft/act-root/commit/64a1af02b92248152ce1471c267e2034f9adc753)), closes [#2183](https://github.com/Rotorsoft/act-root/issues/2183)


### Bug Fixes

* **act:** fix the practical 2.0 bugs from the pre-release audit ([03b4404](https://github.com/Rotorsoft/act-root/commit/03b4404efc5099ba655797ca8f20af92cec71736)), closes [#2360](https://github.com/Rotorsoft/act-root/issues/2360) [#2371](https://github.com/Rotorsoft/act-root/issues/2371) [#2372](https://github.com/Rotorsoft/act-root/issues/2372) [#2373](https://github.com/Rotorsoft/act-root/issues/2373) [#2374](https://github.com/Rotorsoft/act-root/issues/2374) [#2375](https://github.com/Rotorsoft/act-root/issues/2375) [#2376](https://github.com/Rotorsoft/act-root/issues/2376) [#2377](https://github.com/Rotorsoft/act-root/issues/2377) [#2378](https://github.com/Rotorsoft/act-root/issues/2378) [#2335](https://github.com/Rotorsoft/act-root/issues/2335)
* **act:** fix the real 2.0 bugs from debug wave 29 ([#2359](https://github.com/Rotorsoft/act-root/issues/2359)) ([a71b3f8](https://github.com/Rotorsoft/act-root/commit/a71b3f888e6f1f99504f4c3c9f6ec4a67919cde5))
* **act:** fix what the 2.0 release audit found ([#2336](https://github.com/Rotorsoft/act-root/issues/2336)) ([6f09d48](https://github.com/Rotorsoft/act-root/commit/6f09d48d2632acad48d1e5edda1f22d72c98242f))


### Features

* **act-diagram:** show loaded states and commit boundaries in the CLI, diagram and animations ([#2307](https://github.com/Rotorsoft/act-root/issues/2307)) ([676f10b](https://github.com/Rotorsoft/act-root/commit/676f10b656d65312431d0d344ee0b22d31433f64))
* **act-http:** cover .loads in the generated APIs and the scaffold skill ([#2308](https://github.com/Rotorsoft/act-root/issues/2308)) ([170984a](https://github.com/Rotorsoft/act-root/commit/170984a2733418e80385e965188a95386b66ad07))
* **act:** skip a load when its target returns undefined ([#2315](https://github.com/Rotorsoft/act-root/issues/2315)) ([36f92a7](https://github.com/Rotorsoft/act-root/commit/36f92a7e367e29aea01e0980135f89b01282cef2))
* **wolfdesk:** limit an agent to 5 open tickets with a loaded AgentLoad state ([#2310](https://github.com/Rotorsoft/act-root/issues/2310)) ([5c95e59](https://github.com/Rotorsoft/act-root/commit/5c95e59dca563a0c0a404d89737620669b15c306))


### BREAKING CHANGES

* a field an event's schema doesn't declare, which Zod used to
drop silently, now fails to compile, as does an action that appends only to
loaded streams. An .emit inside a generic helper may need the name form.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* refactor(act): shorten the checks behind .emit

Same mistakes caught at the same places, in 29 fewer lines: aliases for the
repeated handler and result types, and fewer branches in the checks.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* refactor(act): move .emit's checks out of builders.ts into types/emit.ts

The builder keeps only the .emit declaration. The checks aren't re-exported,
so they add no public names.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* fix(act): keep .emit's checks fast, and accept open fields and dynamic names

From the audit. Returning the check alone, not intersected with the inferred
type, brings a 120-event state back to v2's compile time. A z.unknown() field
takes any object, an event name only known at runtime is left to the runtime,
and a wrong type inside a z.tuple is caught.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* refactor(act): move the .emit declaration into types/emit.ts

builders.ts now only points at it, so this PR adds almost nothing there.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* refactor(act): move ActionEmit out of builders.ts into types/emit.ts

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

* fix(act): an event a load lists doesn't count as the action's own

A state loading its own type could emit only the listed event: it compiled,
and threw at the call because the event went to the loaded stream. Tests also
pin what a handler may return, including one that never returns.
* a handler that never returns anything now fails to compile.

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
* `.given(rules)` is gone; write it as `.requires(rules)`
with `valid: (state, actor)` becoming `holds: (_, state, actor)`, and type
a shared rule `Precondition<S, unknown>` instead of `Invariant<S>`. Catch
`PreconditionError` instead of `InvariantError` (`Errors.InvariantError`
and act-http's `INVARIANT` code are gone). Remove `validateFoldedState`
from `act().build(...)`. act-diagram's `ActionNode.invariants` is gone;
read `preconditions`.

Co-authored-by: rotorsoft <rotorsoft@outlook.com>
Co-authored-by: Claude Opus 5.5 <noreply@anthropic.com>

# [@rotorsoft/act-v1.37.8](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.37.7...@rotorsoft/act-v1.37.8) (2026-11-07)


### Bug Fixes

* **act:** fix the practical 1.x bugs from the 2.0 pre-release audit ([#2379](https://github.com/Rotorsoft/act-root/issues/2379)) ([32a12b5](https://github.com/Rotorsoft/act-root/commit/32a12b584878057ae79a8c02347fea6f0f7c962a))

# [@rotorsoft/act-v1.37.7](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.37.6...@rotorsoft/act-v1.37.7) (2026-11-06)


### Bug Fixes

* **act:** fix real 1.x bugs and drop an unneeded check ([#2357](https://github.com/Rotorsoft/act-root/issues/2357)) ([706e553](https://github.com/Rotorsoft/act-root/commit/706e553c0db1979a1201fe4547a71de7162b80d2)), closes [#2337](https://github.com/Rotorsoft/act-root/issues/2337) [#2339](https://github.com/Rotorsoft/act-root/issues/2339) [#2342](https://github.com/Rotorsoft/act-root/issues/2342) [#2347](https://github.com/Rotorsoft/act-root/issues/2347) [#2348](https://github.com/Rotorsoft/act-root/issues/2348) [#2349](https://github.com/Rotorsoft/act-root/issues/2349) [#2350](https://github.com/Rotorsoft/act-root/issues/2350) [#2356](https://github.com/Rotorsoft/act-root/issues/2356)

# [@rotorsoft/act-v1.37.6](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.37.5...@rotorsoft/act-v1.37.6) (2026-11-05)


### Bug Fixes

* **act:** fix bugs on 1.x found by the 2.0 release audit ([#2337](https://github.com/Rotorsoft/act-root/issues/2337)) ([87358ab](https://github.com/Rotorsoft/act-root/commit/87358ab04ada03baf2d533d1d9990499806c2561)), closes [#2318](https://github.com/Rotorsoft/act-root/issues/2318) [#2319](https://github.com/Rotorsoft/act-root/issues/2319) [#2320](https://github.com/Rotorsoft/act-root/issues/2320) [#2321](https://github.com/Rotorsoft/act-root/issues/2321) [#2322](https://github.com/Rotorsoft/act-root/issues/2322) [#2323](https://github.com/Rotorsoft/act-root/issues/2323)

# [@rotorsoft/act-v1.37.5](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.37.4...@rotorsoft/act-v1.37.5) (2026-11-03)

# [@rotorsoft/act-v1.37.4](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.37.3...@rotorsoft/act-v1.37.4) (2026-11-01)


### Bug Fixes

* **act:** read Zod's internals in one module, so sensitive() is found behind every wrapper ([#2263](https://github.com/Rotorsoft/act-root/issues/2263)) ([620aad2](https://github.com/Rotorsoft/act-root/commit/620aad262dd2e529161b463cc2992c28968e485d))

# [@rotorsoft/act-v1.37.3](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.37.2...@rotorsoft/act-v1.37.3) (2026-11-01)

# [@rotorsoft/act-v1.37.2](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.37.1...@rotorsoft/act-v1.37.2) (2026-10-31)


### Bug Fixes

* **act-http:** let every field of a sensitive state read as a marker in OpenAPI ([#2246](https://github.com/Rotorsoft/act-root/issues/2246)) ([eeafae1](https://github.com/Rotorsoft/act-root/commit/eeafae1e3e7457ccb630d5f741d539e2740a2894)), closes [#2233](https://github.com/Rotorsoft/act-root/issues/2233)

# [@rotorsoft/act-v1.37.1](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.37.0...@rotorsoft/act-v1.37.1) (2026-10-31)


### Bug Fixes

* **act:** keep the sensitive marker behind .transform() and .pipe() ([#2244](https://github.com/Rotorsoft/act-root/issues/2244)) ([9304135](https://github.com/Rotorsoft/act-root/commit/930413567debb88b7e958860eefbea0384b4d132)), closes [#2231](https://github.com/Rotorsoft/act-root/issues/2231)

# [@rotorsoft/act-v1.37.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.36.0...@rotorsoft/act-v1.37.0) (2026-10-31)


### Features

* **act:** warn at build about sensitive fields whose type isn't a string ([#2230](https://github.com/Rotorsoft/act-root/issues/2230)) ([d5e1e06](https://github.com/Rotorsoft/act-root/commit/d5e1e06f1bdf2d7be0a5540f1d6a9ea8a7d0a4e4)), closes [#2227](https://github.com/Rotorsoft/act-root/issues/2227) [#2227](https://github.com/Rotorsoft/act-root/issues/2227)

# [@rotorsoft/act-v1.36.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.35.3...@rotorsoft/act-v1.36.0) (2026-10-31)


### Features

* **act:** a committed listener scoped to one state, with typed snapshots ([#2228](https://github.com/Rotorsoft/act-root/issues/2228)) ([5f94e78](https://github.com/Rotorsoft/act-root/commit/5f94e78de78d563d77f3dba0d7c6c24b20eb20d2)), closes [#2226](https://github.com/Rotorsoft/act-root/issues/2226)

# [@rotorsoft/act-v1.35.3](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.35.2...@rotorsoft/act-v1.35.3) (2026-10-31)


### Bug Fixes

* **act:** an action that emits nothing commits nothing, and an undefined correlator keeps the app's ([#2213](https://github.com/Rotorsoft/act-root/issues/2213)) ([94f7b58](https://github.com/Rotorsoft/act-root/commit/94f7b586f956d9675bc249841c891c0e3f9f4cb3)), closes [#2210](https://github.com/Rotorsoft/act-root/issues/2210) [#2211](https://github.com/Rotorsoft/act-root/issues/2211)

# [@rotorsoft/act-v1.35.2](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.35.1...@rotorsoft/act-v1.35.2) (2026-10-30)


### Bug Fixes

* **act,act-http:** reattach detached docs, a test that can't fail, and the patch_fn leftover ([#2203](https://github.com/Rotorsoft/act-root/issues/2203)) ([01f9b0f](https://github.com/Rotorsoft/act-root/commit/01f9b0f421ac99a9e1f123def7c0b5bc237c7722)), closes [#2195](https://github.com/Rotorsoft/act-root/issues/2195) [#2196](https://github.com/Rotorsoft/act-root/issues/2196)
* **act:** guard every commit with the version it loaded, reactions and new streams included ([#2201](https://github.com/Rotorsoft/act-root/issues/2201)) ([781a4bf](https://github.com/Rotorsoft/act-root/commit/781a4bf3bba3680c9a3bbeb8098bce545746e387)), closes [#2191](https://github.com/Rotorsoft/act-root/issues/2191) [#2192](https://github.com/Rotorsoft/act-root/issues/2192)

# [@rotorsoft/act-v1.35.1](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.35.0...@rotorsoft/act-v1.35.1) (2026-10-29)


### Bug Fixes

* **act:** the state check ignores redacted values and wraps a throwing refinement ([#2200](https://github.com/Rotorsoft/act-root/issues/2200)) ([67006d0](https://github.com/Rotorsoft/act-root/commit/67006d07359cfefae15a74fb48e40098ade4ec36)), closes [#2190](https://github.com/Rotorsoft/act-root/issues/2190) [#2193](https://github.com/Rotorsoft/act-root/issues/2193)

# [@rotorsoft/act-v1.35.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.34.4...@rotorsoft/act-v1.35.0) (2026-10-29)


### Features

* **act:** preconditions replace .given; the state schema is checked before every commit ([#2180](https://github.com/Rotorsoft/act-root/issues/2180)) ([8a28d5f](https://github.com/Rotorsoft/act-root/commit/8a28d5f6e58c89df05ad6de0ea5d0d3749f9ce78)), closes [#2179](https://github.com/Rotorsoft/act-root/issues/2179) [#2183](https://github.com/Rotorsoft/act-root/issues/2183) [#2182](https://github.com/Rotorsoft/act-root/issues/2182)

# [@rotorsoft/act-v1.34.4](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.34.3...@rotorsoft/act-v1.34.4) (2026-10-27)

# [@rotorsoft/act-v1.34.3](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.34.2...@rotorsoft/act-v1.34.3) (2026-10-26)


### Bug Fixes

* **deps:** update non-major dependencies ([#2148](https://github.com/Rotorsoft/act-root/issues/2148)) ([29b98cf](https://github.com/Rotorsoft/act-root/commit/29b98cfb7b4363073f94d2511100dc8592790006))

# [@rotorsoft/act-v1.34.2](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.34.1...@rotorsoft/act-v1.34.2) (2026-10-25)

# [@rotorsoft/act-v1.34.1](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.34.0...@rotorsoft/act-v1.34.1) (2026-10-25)


### Bug Fixes

* **act:** app.correlate reads 10 events whenever its query sets no limit ([#2136](https://github.com/Rotorsoft/act-root/issues/2136)) ([61cf98d](https://github.com/Rotorsoft/act-root/commit/61cf98de66eeb000cde901eff64498de467c2184))
* **act:** two partials declaring one action throw at build, even with a shared schema ([#2135](https://github.com/Rotorsoft/act-root/issues/2135)) ([db20267](https://github.com/Rotorsoft/act-root/commit/db202675ecae219a2f0bba049f48fe6b91add7f4))

# [@rotorsoft/act-v1.34.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.33.20...@rotorsoft/act-v1.34.0) (2026-10-24)


### Features

* **act:** name the rules an action requires with .requires(...) ([#2115](https://github.com/Rotorsoft/act-root/issues/2115)) ([dc49211](https://github.com/Rotorsoft/act-root/commit/dc4921175dd5bd65c47d9a7c82c9dd4cd29b0ab8)), closes [#2086](https://github.com/Rotorsoft/act-root/issues/2086)

# [@rotorsoft/act-v1.33.20](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.33.19...@rotorsoft/act-v1.33.20) (2026-10-24)


### Bug Fixes

* **act:** a drain pass skips empty block and ack calls; benches run without synchronous commit ([#2117](https://github.com/Rotorsoft/act-root/issues/2117)) ([8d487a3](https://github.com/Rotorsoft/act-root/commit/8d487a30f0008c9dd457a3e7e10d02c30c182ead))

# [@rotorsoft/act-v1.33.19](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.33.18...@rotorsoft/act-v1.33.19) (2026-10-24)

# [@rotorsoft/act-v1.33.18](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.33.17...@rotorsoft/act-v1.33.18) (2026-10-24)


### Bug Fixes

* **act:** a correlate scan reads only limit, so a filter loses no reaction ([#2106](https://github.com/Rotorsoft/act-root/issues/2106)) ([b367bd5](https://github.com/Rotorsoft/act-root/commit/b367bd5d31a5a951e9edac3c705f6d3be63192c0))

# [@rotorsoft/act-v1.33.17](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.33.16...@rotorsoft/act-v1.33.17) (2026-10-24)

# [@rotorsoft/act-v1.33.16](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.33.15...@rotorsoft/act-v1.33.16) (2026-10-23)


### Bug Fixes

* **act:** a live restore waits for correlate passes in flight ([#2072](https://github.com/Rotorsoft/act-root/issues/2072)) ([2b4e3d8](https://github.com/Rotorsoft/act-root/commit/2b4e3d8970dd781e62bcbbf211b0c30c2fdd2da8)), closes [#2057](https://github.com/Rotorsoft/act-root/issues/2057)

# [@rotorsoft/act-v1.33.15](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.33.14...@rotorsoft/act-v1.33.15) (2026-10-23)

# [@rotorsoft/act-v1.33.14](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.33.13...@rotorsoft/act-v1.33.14) (2026-10-22)

# [@rotorsoft/act-v1.33.13](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.33.12...@rotorsoft/act-v1.33.13) (2026-10-22)

# [@rotorsoft/act-v1.33.12](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.33.11...@rotorsoft/act-v1.33.12) (2026-10-22)

# [@rotorsoft/act-v1.33.11](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.33.10...@rotorsoft/act-v1.33.11) (2026-10-22)


### Bug Fixes

* **act:** a restore during an in-flight correlate scan no longer loses the restored events ([#2043](https://github.com/Rotorsoft/act-root/issues/2043)) ([4a3e18a](https://github.com/Rotorsoft/act-root/commit/4a3e18ab49b97b1aa3e1a7f445dc7e440a9042a8)), closes [#2033](https://github.com/Rotorsoft/act-root/issues/2033)

# [@rotorsoft/act-v1.33.10](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.33.9...@rotorsoft/act-v1.33.10) (2026-10-21)


### Bug Fixes

* **act-pg:** bind the query_stats limit as a parameter, and document limit as a non-negative integer ([#2030](https://github.com/Rotorsoft/act-root/issues/2030)) ([84b825c](https://github.com/Rotorsoft/act-root/commit/84b825c28dddf9e97933ee8de1381b4ce003697a)), closes [#2023](https://github.com/Rotorsoft/act-root/issues/2023)
* **act:** in-memory store prunes windowed truncate targets one at a time, like the sql adapters ([#2028](https://github.com/Rotorsoft/act-root/issues/2028)) ([e6f6f40](https://github.com/Rotorsoft/act-root/commit/e6f6f40070f4300b22ea377bcb63bf7633726299)), closes [#2022](https://github.com/Rotorsoft/act-root/issues/2022)
* **act:** query with no query object leaves snapshot rows out on every adapter ([#2027](https://github.com/Rotorsoft/act-root/issues/2027)) ([326ff1c](https://github.com/Rotorsoft/act-root/commit/326ff1c40ad682ddcb78ec413930bff867897c59)), closes [#2021](https://github.com/Rotorsoft/act-root/issues/2021)

# [@rotorsoft/act-v1.33.9](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.33.8...@rotorsoft/act-v1.33.9) (2026-10-20)


### Bug Fixes

* **act:** a reply that lands late never overwrites a wake or a lease handback ([#2025](https://github.com/Rotorsoft/act-root/issues/2025)) ([8d22a46](https://github.com/Rotorsoft/act-root/commit/8d22a46cf5e1ce0630e8d654368cc099244afadc)), closes [#2016](https://github.com/Rotorsoft/act-root/issues/2016) [#2017](https://github.com/Rotorsoft/act-root/issues/2017)

# [@rotorsoft/act-v1.33.8](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.33.7...@rotorsoft/act-v1.33.8) (2026-10-20)


### Bug Fixes

* **act:** a static empty lane is rejected at build like any undeclared lane ([#2026](https://github.com/Rotorsoft/act-root/issues/2026)) ([e044b45](https://github.com/Rotorsoft/act-root/commit/e044b4580cba117b85cd28edde68ab30a9546058)), closes [#2019](https://github.com/Rotorsoft/act-root/issues/2019)

# [@rotorsoft/act-v1.33.7](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.33.6...@rotorsoft/act-v1.33.7) (2026-10-20)


### Bug Fixes

* **act:** a deferral with an invalid schedule fails its own reaction, not the drain pass ([#2024](https://github.com/Rotorsoft/act-root/issues/2024)) ([78b0aee](https://github.com/Rotorsoft/act-root/commit/78b0aee7aac960d835a99ba178974eb81c171e31)), closes [#2015](https://github.com/Rotorsoft/act-root/issues/2015)

# [@rotorsoft/act-v1.33.6](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.33.5...@rotorsoft/act-v1.33.6) (2026-10-20)

# [@rotorsoft/act-v1.33.5](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.33.4...@rotorsoft/act-v1.33.5) (2026-10-20)


### Bug Fixes

* **act:** one lane-registration rule, whatever the order ([#2004](https://github.com/Rotorsoft/act-root/issues/2004)) ([44f9819](https://github.com/Rotorsoft/act-root/commit/44f98195ace0c46859c2bd7c8b58fd528d638d3b)), closes [#1993](https://github.com/Rotorsoft/act-root/issues/1993)

# [@rotorsoft/act-v1.33.4](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.33.3...@rotorsoft/act-v1.33.4) (2026-10-20)


### Bug Fixes

* **act:** shutdown stops the work already in flight ([#2001](https://github.com/Rotorsoft/act-root/issues/2001)) ([d9df52b](https://github.com/Rotorsoft/act-root/commit/d9df52b86c28c75d8400b352b0384ffb531254ba)), closes [#1973](https://github.com/Rotorsoft/act-root/issues/1973) [#1990](https://github.com/Rotorsoft/act-root/issues/1990)

# [@rotorsoft/act-v1.33.3](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.33.2...@rotorsoft/act-v1.33.3) (2026-10-20)

# [@rotorsoft/act-v1.33.2](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.33.1...@rotorsoft/act-v1.33.2) (2026-10-20)


### Bug Fixes

* **act:** stop the settle loop at shutdown, and wake every lane on a poll tick ([#1973](https://github.com/Rotorsoft/act-root/issues/1973)) ([86df088](https://github.com/Rotorsoft/act-root/commit/86df088e1bc36be82df09e0ac5a16032e561f96e)), closes [#1963](https://github.com/Rotorsoft/act-root/issues/1963) [#1964](https://github.com/Rotorsoft/act-root/issues/1964)

# [@rotorsoft/act-v1.33.1](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.33.0...@rotorsoft/act-v1.33.1) (2026-10-19)


### Bug Fixes

* **deps:** update dependency zod to ^4.6.7 ([#1983](https://github.com/Rotorsoft/act-root/issues/1983)) ([661670a](https://github.com/Rotorsoft/act-root/commit/661670ab2ff086a632d7118d24294dc26d6c883e))

# [@rotorsoft/act-v1.33.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.30...@rotorsoft/act-v1.33.0) (2026-10-18)


### Features

* **act:** reactions settle on their own, and one layering pattern for the package ([#1959](https://github.com/Rotorsoft/act-root/issues/1959)) ([9ed7599](https://github.com/Rotorsoft/act-root/commit/9ed75991ad892d26eae62c802374f296cae186f0)), closes [#1942](https://github.com/Rotorsoft/act-root/issues/1942) [#1949](https://github.com/Rotorsoft/act-root/issues/1949)

# [@rotorsoft/act-v1.32.30](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.29...@rotorsoft/act-v1.32.30) (2026-10-17)

# [@rotorsoft/act-v1.32.29](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.28...@rotorsoft/act-v1.32.29) (2026-10-17)


### Bug Fixes

* **act:** a package.json without name or version must not crash the first log ([#1951](https://github.com/Rotorsoft/act-root/issues/1951)) ([50e1fbe](https://github.com/Rotorsoft/act-root/commit/50e1fbebd022deffb0d1a1d1cf40fee81d88ed16)), closes [#1940](https://github.com/Rotorsoft/act-root/issues/1940)
* **act:** retry a failed settle pass and stop the defer wake loop at shutdown ([#1950](https://github.com/Rotorsoft/act-root/issues/1950)) ([0e4a843](https://github.com/Rotorsoft/act-root/commit/0e4a843baf025ac396e572ac0a4f5f658aa1203d)), closes [#1939](https://github.com/Rotorsoft/act-root/issues/1939)

# [@rotorsoft/act-v1.32.28](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.27...@rotorsoft/act-v1.32.28) (2026-10-17)


### Bug Fixes

* **act:** keep draining while work is pending, and retry a failed pass on the breaker's cooldown ([#1928](https://github.com/Rotorsoft/act-root/issues/1928)) ([d04aeeb](https://github.com/Rotorsoft/act-root/commit/d04aeeb738c7fe6d753ff666c4bd8477cf794ee1)), closes [#1915](https://github.com/Rotorsoft/act-root/issues/1915)

# [@rotorsoft/act-v1.32.27](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.26...@rotorsoft/act-v1.32.27) (2026-10-16)

# [@rotorsoft/act-v1.32.26](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.25...@rotorsoft/act-v1.32.26) (2026-10-15)


### Bug Fixes

* **act:** keep app code errors off the store circuit breaker ([#1913](https://github.com/Rotorsoft/act-root/issues/1913)) ([754be6c](https://github.com/Rotorsoft/act-root/commit/754be6c0c3b1ff817c418a94b385cce4a4d9393c)), closes [#1877](https://github.com/Rotorsoft/act-root/issues/1877) [#1877](https://github.com/Rotorsoft/act-root/issues/1877)

# [@rotorsoft/act-v1.32.25](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.24...@rotorsoft/act-v1.32.25) (2026-10-15)

# [@rotorsoft/act-v1.32.24](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.23...@rotorsoft/act-v1.32.24) (2026-10-15)

# [@rotorsoft/act-v1.32.23](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.22...@rotorsoft/act-v1.32.23) (2026-10-14)

# [@rotorsoft/act-v1.32.22](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.21...@rotorsoft/act-v1.32.22) (2026-10-13)

# [@rotorsoft/act-v1.32.21](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.20...@rotorsoft/act-v1.32.21) (2026-10-13)


### Bug Fixes

* **act:** keep a dynamic target's lane when correlate forgets it ([#1878](https://github.com/Rotorsoft/act-root/issues/1878)) ([5f28644](https://github.com/Rotorsoft/act-root/commit/5f28644c74f5a90254b8155ace2f98fdf05a936c)), closes [#1876](https://github.com/Rotorsoft/act-root/issues/1876)

# [@rotorsoft/act-v1.32.20](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.19...@rotorsoft/act-v1.32.20) (2026-10-11)


### Bug Fixes

* **act:** keep a due stream's wake until a drain reaches it ([#1892](https://github.com/Rotorsoft/act-root/issues/1892)) ([20d90a7](https://github.com/Rotorsoft/act-root/commit/20d90a7920a4b930f975ab341652489ea64e6e71)), closes [#1890](https://github.com/Rotorsoft/act-root/issues/1890)

# [@rotorsoft/act-v1.32.19](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.18...@rotorsoft/act-v1.32.19) (2026-10-11)


### Bug Fixes

* **act:** give each onlyLanes shard its own correlation lease ([#1871](https://github.com/Rotorsoft/act-root/issues/1871)) ([8bd44b2](https://github.com/Rotorsoft/act-root/commit/8bd44b20cb61ce4028e592488403c3dd55229a0b)), closes [#1860](https://github.com/Rotorsoft/act-root/issues/1860)
* **act:** run deferred work on time, and let the reaction own retry timing ([#1872](https://github.com/Rotorsoft/act-root/issues/1872)) ([a65be3d](https://github.com/Rotorsoft/act-root/commit/a65be3dde912c269cfde48b052cc52c82851c846)), closes [#1862](https://github.com/Rotorsoft/act-root/issues/1862) [#1874](https://github.com/Rotorsoft/act-root/issues/1874) [#1875](https://github.com/Rotorsoft/act-root/issues/1875)

# [@rotorsoft/act-v1.32.18](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.17...@rotorsoft/act-v1.32.18) (2026-10-10)

# [@rotorsoft/act-v1.32.17](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.16...@rotorsoft/act-v1.32.17) (2026-10-08)

# [@rotorsoft/act-v1.32.16](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.15...@rotorsoft/act-v1.32.16) (2026-10-08)

# [@rotorsoft/act-v1.32.15](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.14...@rotorsoft/act-v1.32.15) (2026-10-07)

# [@rotorsoft/act-v1.32.14](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.13...@rotorsoft/act-v1.32.14) (2026-10-07)

# [@rotorsoft/act-v1.32.13](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.12...@rotorsoft/act-v1.32.13) (2026-10-07)

# [@rotorsoft/act-v1.32.12](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.11...@rotorsoft/act-v1.32.12) (2026-10-07)


### Bug Fixes

* **act:** make start_correlations drain what it finds ([#1811](https://github.com/Rotorsoft/act-root/issues/1811)) ([b12519e](https://github.com/Rotorsoft/act-root/commit/b12519e47da96f727a6770e46324027e11e73de6)), closes [#1804](https://github.com/Rotorsoft/act-root/issues/1804)

# [@rotorsoft/act-v1.32.11](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.10...@rotorsoft/act-v1.32.11) (2026-10-07)


### Bug Fixes

* **act:** align adapters on empty filters, empty commits and duplicate acks ([#1798](https://github.com/Rotorsoft/act-root/issues/1798)) ([dda5a8d](https://github.com/Rotorsoft/act-root/commit/dda5a8decd00ce2f9cacb7bca3a086fa177645c5)), closes [#1781](https://github.com/Rotorsoft/act-root/issues/1781) [#1784](https://github.com/Rotorsoft/act-root/issues/1784) [#1785](https://github.com/Rotorsoft/act-root/issues/1785) [#1781](https://github.com/Rotorsoft/act-root/issues/1781) [#1784](https://github.com/Rotorsoft/act-root/issues/1784) [#1785](https://github.com/Rotorsoft/act-root/issues/1785)

# [@rotorsoft/act-v1.32.10](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.9...@rotorsoft/act-v1.32.10) (2026-10-07)


### Bug Fixes

* **act:** hand a batch projection each event once ([#1796](https://github.com/Rotorsoft/act-root/issues/1796)) ([72c304a](https://github.com/Rotorsoft/act-root/commit/72c304aa946ff1a36985db16785c211253f13f71)), closes [#1780](https://github.com/Rotorsoft/act-root/issues/1780)

# [@rotorsoft/act-v1.32.9](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.8...@rotorsoft/act-v1.32.9) (2026-10-06)


### Bug Fixes

* **act:** refuse a per-event projection on a target another projection serves ([#1793](https://github.com/Rotorsoft/act-root/issues/1793)) ([893c784](https://github.com/Rotorsoft/act-root/commit/893c78422d414e12a0417521e7daf227a6e82242)), closes [#1467](https://github.com/Rotorsoft/act-root/issues/1467) [#1773](https://github.com/Rotorsoft/act-root/issues/1773)

# [@rotorsoft/act-v1.32.8](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.7...@rotorsoft/act-v1.32.8) (2026-10-06)


### Bug Fixes

* **act:** block a stream whose fetch keeps failing once its budget is spent ([#1792](https://github.com/Rotorsoft/act-root/issues/1792)) ([9cfa187](https://github.com/Rotorsoft/act-root/commit/9cfa1875ed8cfcb82a01a929705c6f6b02f9007e)), closes [#1675](https://github.com/Rotorsoft/act-root/issues/1675) [#1774](https://github.com/Rotorsoft/act-root/issues/1774)
* **act:** keep reactions working after restore ([#1791](https://github.com/Rotorsoft/act-root/issues/1791)) ([3c8a09b](https://github.com/Rotorsoft/act-root/commit/3c8a09b5209652b978728a7defea6f81eda6ea9c)), closes [#1772](https://github.com/Rotorsoft/act-root/issues/1772)

# [@rotorsoft/act-v1.32.7](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.6...@rotorsoft/act-v1.32.7) (2026-10-06)


### Bug Fixes

* **act-pg:** judge deferred_at by the claiming worker's clock ([#1769](https://github.com/Rotorsoft/act-root/issues/1769)) ([6468281](https://github.com/Rotorsoft/act-root/commit/64682813d258b682b3f3c783fd73c158cd077ccd)), closes [#1753](https://github.com/Rotorsoft/act-root/issues/1753)

# [@rotorsoft/act-v1.32.6](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.5...@rotorsoft/act-v1.32.6) (2026-10-04)


### Bug Fixes

* **act:** stop overlapping full closes from double-truncating a stream ([#1756](https://github.com/Rotorsoft/act-root/issues/1756)) ([17fc46a](https://github.com/Rotorsoft/act-root/commit/17fc46a02194a3a6e059e0526687e0a6ccc62221)), closes [#1738](https://github.com/Rotorsoft/act-root/issues/1738)

# [@rotorsoft/act-v1.32.5](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.4...@rotorsoft/act-v1.32.5) (2026-10-04)


### Bug Fixes

* **act:** keep the defer wake for parked streams when a drain claims nothing ([#1754](https://github.com/Rotorsoft/act-root/issues/1754)) ([d1c7c5a](https://github.com/Rotorsoft/act-root/commit/d1c7c5aa65b430b154ae29662220fef7720c37aa)), closes [#1740](https://github.com/Rotorsoft/act-root/issues/1740)

# [@rotorsoft/act-v1.32.4](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.3...@rotorsoft/act-v1.32.4) (2026-10-04)


### Bug Fixes

* **act:** never defer an autoclose window to an instant behind now ([#1722](https://github.com/Rotorsoft/act-root/issues/1722)) ([b3d22a8](https://github.com/Rotorsoft/act-root/commit/b3d22a8e5af8bfb1c3d49fe1d153169f2d68a99b)), closes [#1709](https://github.com/Rotorsoft/act-root/issues/1709)
* **act:** throw when partial state schemas cannot be merged ([#1723](https://github.com/Rotorsoft/act-root/issues/1723)) ([8c4e764](https://github.com/Rotorsoft/act-root/commit/8c4e76407f8b153a8460fa867a97b9604481f114)), closes [#1706](https://github.com/Rotorsoft/act-root/issues/1706)

# [@rotorsoft/act-v1.32.3](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.2...@rotorsoft/act-v1.32.3) (2026-10-02)


### Bug Fixes

* **act:** accept maxPasses: Infinity, the value the docs call its default ([44b2a99](https://github.com/Rotorsoft/act-root/commit/44b2a993fa4191c287e336cfd2da2f61bdfd0a8b)), closes [#1711](https://github.com/Rotorsoft/act-root/issues/1711)
* **act:** close registration once build() has classified the registry ([e1ef22d](https://github.com/Rotorsoft/act-root/commit/e1ef22dada8604568a1cceed40d81d652fd886a4)), closes [#1710](https://github.com/Rotorsoft/act-root/issues/1710)

# [@rotorsoft/act-v1.32.2](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.1...@rotorsoft/act-v1.32.2) (2026-10-01)


### Bug Fixes

* **act:** make truncate agree across the three adapters ([#1698](https://github.com/Rotorsoft/act-root/issues/1698)) ([3d046fc](https://github.com/Rotorsoft/act-root/commit/3d046fcb63601ba21a0f9374a32fb6f7608eea72)), closes [#1677](https://github.com/Rotorsoft/act-root/issues/1677)

# [@rotorsoft/act-v1.32.1](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.32.0...@rotorsoft/act-v1.32.1) (2026-10-01)


### Bug Fixes

* **act:** validate a lane declared on a slice, as the act() path already does ([#1713](https://github.com/Rotorsoft/act-root/issues/1713)) ([df801d2](https://github.com/Rotorsoft/act-root/commit/df801d220fde33f89656170a99972fcd1bd4f82a)), closes [#1703](https://github.com/Rotorsoft/act-root/issues/1703)

# [@rotorsoft/act-v1.32.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.31.29...@rotorsoft/act-v1.32.0) (2026-10-01)


### Features

* **act:** let a read decline the pii payload, so a corrupt row strands nothing ([#1675](https://github.com/Rotorsoft/act-root/issues/1675)) ([#1715](https://github.com/Rotorsoft/act-root/issues/1715)) ([5c5550f](https://github.com/Rotorsoft/act-root/commit/5c5550f3c351e4f89d04a95e5ea07f1cc07a0cd7)), closes [#1673](https://github.com/Rotorsoft/act-root/issues/1673)

# [@rotorsoft/act-v1.31.29](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.31.28...@rotorsoft/act-v1.31.29) (2026-09-29)


### Bug Fixes

* **ci:** unblock stryker's dry run and pause the weekly mutation schedule ([#1694](https://github.com/Rotorsoft/act-root/issues/1694)) ([0428960](https://github.com/Rotorsoft/act-root/commit/04289609f81bc2046ec4aea68cdbeaacb777d5b7)), closes [#1693](https://github.com/Rotorsoft/act-root/issues/1693)

# [@rotorsoft/act-v1.31.28](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.31.27...@rotorsoft/act-v1.31.28) (2026-09-29)


### Bug Fixes

* **deps:** update zod to ^4.6.5 ([#1692](https://github.com/Rotorsoft/act-root/issues/1692)) ([efb77a5](https://github.com/Rotorsoft/act-root/commit/efb77a50aa819f1e7a8789133bac4ac4f4db8067)), closes [#1688](https://github.com/Rotorsoft/act-root/issues/1688) [#1689](https://github.com/Rotorsoft/act-root/issues/1689) [#1691](https://github.com/Rotorsoft/act-root/issues/1691) [#1689](https://github.com/Rotorsoft/act-root/issues/1689) [#1688](https://github.com/Rotorsoft/act-root/issues/1688)

# [@rotorsoft/act-v1.31.27](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.31.26...@rotorsoft/act-v1.31.27) (2026-09-29)


### Bug Fixes

* **act:** carry __snapshot__ events through a store-sourced restore ([#1682](https://github.com/Rotorsoft/act-root/issues/1682)) ([a86718a](https://github.com/Rotorsoft/act-root/commit/a86718a0884a3b4a05ac21987713cdb65da2c2e6)), closes [#1671](https://github.com/Rotorsoft/act-root/issues/1671)
* **act:** gate the events drain returns to the caller ([#1683](https://github.com/Rotorsoft/act-root/issues/1683)) ([72fcc74](https://github.com/Rotorsoft/act-root/commit/72fcc7444a719e51d6349c0ccc11dbfb70aa35c2)), closes [#1673](https://github.com/Rotorsoft/act-root/issues/1673)

# [@rotorsoft/act-v1.31.26](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.31.25...@rotorsoft/act-v1.31.26) (2026-09-28)


### Bug Fixes

* **act:** key static targets by target so subscribe gets unique streams ([8553eda](https://github.com/Rotorsoft/act-root/commit/8553eda8c43d8ea3693512961ab51253e139e84e)), closes [#1672](https://github.com/Rotorsoft/act-root/issues/1672)

# [@rotorsoft/act-v1.31.25](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.31.24...@rotorsoft/act-v1.31.25) (2026-09-28)


### Bug Fixes

* **deps:** update non-major dependencies ([#1687](https://github.com/Rotorsoft/act-root/issues/1687)) ([98850f6](https://github.com/Rotorsoft/act-root/commit/98850f629d25a2cd91afafb30db8ef7e3bf5ba4c))

# [@rotorsoft/act-v1.31.24](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.31.23...@rotorsoft/act-v1.31.24) (2026-09-27)


### Bug Fixes

* **act:** park a no-backoff retry until its own lease lapses ([#1681](https://github.com/Rotorsoft/act-root/issues/1681)) ([e5ca037](https://github.com/Rotorsoft/act-root/commit/e5ca037d3e58dbfa11253b25661c7f2522545b51)), closes [#1670](https://github.com/Rotorsoft/act-root/issues/1670)
* **act:** park the correlate scan only on a short page ([#1680](https://github.com/Rotorsoft/act-root/issues/1680)) ([de4938b](https://github.com/Rotorsoft/act-root/commit/de4938beed3cf8ec11acc56a1b0d55ccb5ff25a3)), closes [#1669](https://github.com/Rotorsoft/act-root/issues/1669)

# [@rotorsoft/act-v1.31.23](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.31.22...@rotorsoft/act-v1.31.23) (2026-09-21)


### Bug Fixes

* **deps:** update non-major dependencies ([#1668](https://github.com/Rotorsoft/act-root/issues/1668)) ([7132fb2](https://github.com/Rotorsoft/act-root/commit/7132fb2a063b9a7a6fa0685dd350827c742b5117))

# [@rotorsoft/act-v1.31.22](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.31.21...@rotorsoft/act-v1.31.22) (2026-09-09)


### Bug Fixes

* **act:** treat a zero-length lane lease as no pinned lease on shutdown ([#1657](https://github.com/Rotorsoft/act-root/issues/1657)) ([0f67a3f](https://github.com/Rotorsoft/act-root/commit/0f67a3f43df6848f90bb2d70e05f2023def807f6)), closes [#1617](https://github.com/Rotorsoft/act-root/issues/1617) [#1613](https://github.com/Rotorsoft/act-root/issues/1613) [#1647](https://github.com/Rotorsoft/act-root/issues/1647)

# [@rotorsoft/act-v1.31.21](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.31.20...@rotorsoft/act-v1.31.21) (2026-09-08)


### Bug Fixes

* **act:** keep a later partial's policies through the state merge ([#1654](https://github.com/Rotorsoft/act-root/issues/1654)) ([ce273c4](https://github.com/Rotorsoft/act-root/commit/ce273c46b819c98decdf143f38b0aa2eade4209c)), closes [#1645](https://github.com/Rotorsoft/act-root/issues/1645)

# [@rotorsoft/act-v1.31.20](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.31.19...@rotorsoft/act-v1.31.20) (2026-09-07)


### Bug Fixes

* **deps:** update non-major dependencies ([#1634](https://github.com/Rotorsoft/act-root/issues/1634)) ([60c47dd](https://github.com/Rotorsoft/act-root/commit/60c47dd3e269ea000ff66a717703be14ea3eddd6))

# [@rotorsoft/act-v1.31.19](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.31.18...@rotorsoft/act-v1.31.19) (2026-09-06)


### Bug Fixes

* **act:** count the settle in the grace budget, release the lease last ([#1627](https://github.com/Rotorsoft/act-root/issues/1627)) ([9660859](https://github.com/Rotorsoft/act-root/commit/9660859fc708afe0963f80ec784f8ab13572b4e9)), closes [#1468](https://github.com/Rotorsoft/act-root/issues/1468) [#1617](https://github.com/Rotorsoft/act-root/issues/1617) [#1618](https://github.com/Rotorsoft/act-root/issues/1618)

# [@rotorsoft/act-v1.31.18](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.31.17...@rotorsoft/act-v1.31.18) (2026-09-06)


### Bug Fixes

* **act:** read the off-hours autoclose window per Act, not per builder ([#1626](https://github.com/Rotorsoft/act-root/issues/1626)) ([31e5bb1](https://github.com/Rotorsoft/act-root/commit/31e5bb144de0593cc7976ab17af688ca8e47c015)), closes [#1609](https://github.com/Rotorsoft/act-root/issues/1609) [#1615](https://github.com/Rotorsoft/act-root/issues/1615)

# [@rotorsoft/act-v1.31.17](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.31.16...@rotorsoft/act-v1.31.17) (2026-09-05)


### Bug Fixes

* **act:** grant a zero-length lease a holder, bound reads before emitting ([#1613](https://github.com/Rotorsoft/act-root/issues/1613)) ([4c076f9](https://github.com/Rotorsoft/act-root/commit/4c076f9dddafdbf46fbfc4b627657573706c0b20)), closes [#1600](https://github.com/Rotorsoft/act-root/issues/1600)
* **act:** keep a stream's lane when the subscriber has forgotten it ([#1612](https://github.com/Rotorsoft/act-root/issues/1612)) ([2978061](https://github.com/Rotorsoft/act-root/commit/29780612c93d1fce4474baeae3dccfdf5428e386)), closes [#1598](https://github.com/Rotorsoft/act-root/issues/1598) [#1599](https://github.com/Rotorsoft/act-root/issues/1599)

# [@rotorsoft/act-v1.31.16](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.31.15...@rotorsoft/act-v1.31.16) (2026-09-05)


### Bug Fixes

* **act:** normalize omitted lanes in the dynamic lane-conflict report ([#1611](https://github.com/Rotorsoft/act-root/issues/1611)) ([826036e](https://github.com/Rotorsoft/act-root/commit/826036eab2d1697754df4ac0eeabbdc3e47311e1)), closes [#1598](https://github.com/Rotorsoft/act-root/issues/1598)

# [@rotorsoft/act-v1.31.15](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.31.14...@rotorsoft/act-v1.31.15) (2026-09-04)


### Bug Fixes

* **act:** give every Act its own ports frame ([#1609](https://github.com/Rotorsoft/act-root/issues/1609)) ([32b415a](https://github.com/Rotorsoft/act-root/commit/32b415a0177e48799844531037a3045777bb0c2d)), closes [#1597](https://github.com/Rotorsoft/act-root/issues/1597)
* **act:** revive dates on read instead of re-validating the payload ([#1601](https://github.com/Rotorsoft/act-root/issues/1601)) ([97ed5b9](https://github.com/Rotorsoft/act-root/commit/97ed5b9190601127e48d0b102c998eec95c38c78)), closes [#1594](https://github.com/Rotorsoft/act-root/issues/1594)
* **act:** unsubscribe from notify before stopping the settle loop ([#1602](https://github.com/Rotorsoft/act-root/issues/1602)) ([2e07111](https://github.com/Rotorsoft/act-root/commit/2e07111755a666dfd2ff47a629a5257ac5935b20)), closes [#1468](https://github.com/Rotorsoft/act-root/issues/1468) [#1468](https://github.com/Rotorsoft/act-root/issues/1468) [#1596](https://github.com/Rotorsoft/act-root/issues/1596)

# [@rotorsoft/act-v1.31.14](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.31.13...@rotorsoft/act-v1.31.14) (2026-08-29)


### Bug Fixes

* **act:** don't quarantine a stream while the database is failing (ACT-1592) ([#1593](https://github.com/Rotorsoft/act-root/issues/1593)) ([25f308b](https://github.com/Rotorsoft/act-root/commit/25f308b669a4cf7a7fed0b9a394b4aaddc0c8cee)), closes [#1592](https://github.com/Rotorsoft/act-root/issues/1592)

# [@rotorsoft/act-v1.31.13](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.31.12...@rotorsoft/act-v1.31.13) (2026-08-29)


### Bug Fixes

* **act:** keep static reaction targets out of the subscribed LRU (ACT-1582) ([#1588](https://github.com/Rotorsoft/act-root/issues/1588)) ([03e132e](https://github.com/Rotorsoft/act-root/commit/03e132e4a2c557a7799684267e8a5379fa7a071c)), closes [#1582](https://github.com/Rotorsoft/act-root/issues/1582)

# [@rotorsoft/act-v1.31.12](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.31.11...@rotorsoft/act-v1.31.12) (2026-08-29)


### Bug Fixes

* **act:** key the dynamic-lane reports on the declaration, not the target ([#1587](https://github.com/Rotorsoft/act-root/issues/1587)) ([c2a3b6f](https://github.com/Rotorsoft/act-root/commit/c2a3b6f3f2a8ba39a24659e72db9bbfa67ed4e52)), closes [#1584](https://github.com/Rotorsoft/act-root/issues/1584)

# [@rotorsoft/act-v1.31.11](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.31.10...@rotorsoft/act-v1.31.11) (2026-08-27)


### Bug Fixes

* **act:** normalize the lane name on both sides of the agreement guard ([#1586](https://github.com/Rotorsoft/act-root/issues/1586)) ([088b508](https://github.com/Rotorsoft/act-root/commit/088b508d1b56bb3fdaba5253fb78bf3c678bf9a8)), closes [#1583](https://github.com/Rotorsoft/act-root/issues/1583)

# [@rotorsoft/act-v1.31.10](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.31.9...@rotorsoft/act-v1.31.10) (2026-08-27)


### Bug Fixes

* **act:** warn instead of error on self-healing failures ([#1580](https://github.com/Rotorsoft/act-root/issues/1580)) ([85c29ea](https://github.com/Rotorsoft/act-root/commit/85c29eaf935be2df4c3ab01d18c4383db81c5a0b)), closes [#1579](https://github.com/Rotorsoft/act-root/issues/1579)

# [@rotorsoft/act-v1.31.9](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.31.8...@rotorsoft/act-v1.31.9) (2026-08-27)


### Bug Fixes

* **act:** explain a failed correlation-lease handback instead of logging it raw ([#1578](https://github.com/Rotorsoft/act-root/issues/1578)) ([7a64bd9](https://github.com/Rotorsoft/act-root/commit/7a64bd987a7161e02caac4e5842435b0290fd9bb)), closes [#1577](https://github.com/Rotorsoft/act-root/issues/1577) [#1577](https://github.com/Rotorsoft/act-root/issues/1577)

# [@rotorsoft/act-v1.31.8](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.31.7...@rotorsoft/act-v1.31.8) (2026-08-25)


### Bug Fixes

* **act:** apply the lane guards to dynamic resolutions ([#1575](https://github.com/Rotorsoft/act-root/issues/1575)) ([f3d5781](https://github.com/Rotorsoft/act-root/commit/f3d578139993cbe92b39dc11c4d4142d03bef6de)), closes [#1420](https://github.com/Rotorsoft/act-root/issues/1420) [#1564](https://github.com/Rotorsoft/act-root/issues/1564) [#1567](https://github.com/Rotorsoft/act-root/issues/1567)

# [@rotorsoft/act-v1.31.7](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.31.6...@rotorsoft/act-v1.31.7) (2026-08-25)


### Bug Fixes

* **act:** stop a dynamic resolution from hijacking a projection's target ([#1571](https://github.com/Rotorsoft/act-root/issues/1571)) ([0f53541](https://github.com/Rotorsoft/act-root/commit/0f53541db8988c389c415c930cdee006937250ca)), closes [#1563](https://github.com/Rotorsoft/act-root/issues/1563) [#1563](https://github.com/Rotorsoft/act-root/issues/1563)

# [@rotorsoft/act-v1.31.6](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.31.5...@rotorsoft/act-v1.31.6) (2026-08-25)


### Bug Fixes

* **act:** let the schema decide which fields are dates ([#1570](https://github.com/Rotorsoft/act-root/issues/1570)) ([dca2166](https://github.com/Rotorsoft/act-root/commit/dca2166ad756b39dbb5b6287057fc67c5222a5e6)), closes [#1556](https://github.com/Rotorsoft/act-root/issues/1556)

# [@rotorsoft/act-v1.31.5](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.31.4...@rotorsoft/act-v1.31.5) (2026-08-25)


### Bug Fixes

* **act:** stop treating work that outlived a handler as a reaction ([#1568](https://github.com/Rotorsoft/act-root/issues/1568)) ([bff17a2](https://github.com/Rotorsoft/act-root/commit/bff17a230371a4a181f42c077a31ae5c6e8b3bc3)), closes [#1541](https://github.com/Rotorsoft/act-root/issues/1541) [#1543](https://github.com/Rotorsoft/act-root/issues/1543) [#1543](https://github.com/Rotorsoft/act-root/issues/1543) [#1562](https://github.com/Rotorsoft/act-root/issues/1562) [#1562](https://github.com/Rotorsoft/act-root/issues/1562)

# [@rotorsoft/act-v1.31.4](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.31.3...@rotorsoft/act-v1.31.4) (2026-08-24)


### Bug Fixes

* **deps:** update non-major dependencies ([#1558](https://github.com/Rotorsoft/act-root/issues/1558)) ([5f5b2a6](https://github.com/Rotorsoft/act-root/commit/5f5b2a6b965dcc4298fb7d12c7af5b622a9674de))

# [@rotorsoft/act-v1.31.3](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.31.2...@rotorsoft/act-v1.31.3) (2026-08-23)

# [@rotorsoft/act-v1.31.2](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.31.1...@rotorsoft/act-v1.31.2) (2026-08-23)


### Bug Fixes

* **act:** keep the claim lane filter when onlyLanes narrows to default ([#1548](https://github.com/Rotorsoft/act-root/issues/1548)) ([2e7b07b](https://github.com/Rotorsoft/act-root/commit/2e7b07b454875ff08e3fd2ffa2b43f070859e1ef)), closes [#1545](https://github.com/Rotorsoft/act-root/issues/1545)

# [@rotorsoft/act-v1.31.1](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.31.0...@rotorsoft/act-v1.31.1) (2026-08-23)


### Bug Fixes

* **act:** honor an explicit expectedVersion inside a reaction ([#1544](https://github.com/Rotorsoft/act-root/issues/1544)) ([ad8ec6e](https://github.com/Rotorsoft/act-root/commit/ad8ec6e9fe3b860c801cd22131cf4897ad83832c)), closes [#1541](https://github.com/Rotorsoft/act-root/issues/1541) [#1543](https://github.com/Rotorsoft/act-root/issues/1543)

# [@rotorsoft/act-v1.31.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.30.0...@rotorsoft/act-v1.31.0) (2026-08-22)


### Features

* **act:** one worker reads the event log for all of them ([#1537](https://github.com/Rotorsoft/act-root/issues/1537)) ([6cb58f3](https://github.com/Rotorsoft/act-root/commit/6cb58f35dcee98ce1c96053bc73fcb54e111d986))

# [@rotorsoft/act-v1.30.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.29.2...@rotorsoft/act-v1.30.0) (2026-08-21)


### Features

* **act:** truncate no longer removes subscriptions ([463cab3](https://github.com/Rotorsoft/act-root/commit/463cab3ed1d60ec932fb5945856121385998cb67))

# [@rotorsoft/act-v1.29.2](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.29.1...@rotorsoft/act-v1.29.2) (2026-08-20)


### Bug Fixes

* **inspector:** report pending work, not distance to the head ([#1528](https://github.com/Rotorsoft/act-root/issues/1528)) ([7d9e830](https://github.com/Rotorsoft/act-root/commit/7d9e830650e56f8666c403854b93a0178a5c62d9)), closes [#1521](https://github.com/Rotorsoft/act-root/issues/1521)

# [@rotorsoft/act-v1.29.1](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.29.0...@rotorsoft/act-v1.29.1) (2026-08-20)


### Bug Fixes

* **act:** cap a windowed prune at pending work, not watermark lag ([#1525](https://github.com/Rotorsoft/act-root/issues/1525)) ([365d185](https://github.com/Rotorsoft/act-root/commit/365d1855a96e5543341c637f9ba572e76087cced)), closes [#1520](https://github.com/Rotorsoft/act-root/issues/1520)


### Performance Improvements

* **act:** let correlate sit still when nothing has happened ([#1517](https://github.com/Rotorsoft/act-root/issues/1517)) ([5e33afd](https://github.com/Rotorsoft/act-root/commit/5e33afd4096444013c5f58b2d7dfb64f30841861)), closes [#1329](https://github.com/Rotorsoft/act-root/issues/1329)

# [@rotorsoft/act-v1.29.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.28.1...@rotorsoft/act-v1.29.0) (2026-08-18)


### Features

* **act:** claim reads the work mark and nothing else ([#1511](https://github.com/Rotorsoft/act-root/issues/1511)) ([579c775](https://github.com/Rotorsoft/act-root/commit/579c7751f66a51eacb374bb6350d51c869af093c)), closes [#1446](https://github.com/Rotorsoft/act-root/issues/1446) [#1510](https://github.com/Rotorsoft/act-root/issues/1510)

# [@rotorsoft/act-v1.28.1](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-v1.28.0...@rotorsoft/act-v1.28.1) (2026-08-18)


### Bug Fixes

* **act:** match GitHub's owner casing in repository.url ([a719f54](https://github.com/Rotorsoft/act-root/commit/a719f548acb22cd303a229a4c4dafbf8f8e4f5b7))

# [@rotorsoft/act-v1.28.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.27.0...@rotorsoft/act-v1.28.0) (2026-08-18)


### Features

* **act:** correlate becomes the universal producer of the work mark ([#1497](https://github.com/rotorsoft/act-root/issues/1497)) ([0fe7380](https://github.com/rotorsoft/act-root/commit/0fe7380f2d5dc94080b24776f3bd6ca46a55d603)), closes [#1496](https://github.com/rotorsoft/act-root/issues/1496) [#1487](https://github.com/rotorsoft/act-root/issues/1487)

# [@rotorsoft/act-v1.27.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.26.0...@rotorsoft/act-v1.27.0) (2026-08-16)


### Features

* **act:** subscription work set — claim reads eligibility off the subscription row ([#1496](https://github.com/rotorsoft/act-root/issues/1496)) ([d31452c](https://github.com/rotorsoft/act-root/commit/d31452c823cda9ed90d9e50f23cee0443978dead)), closes [#1484](https://github.com/rotorsoft/act-root/issues/1484)

# [@rotorsoft/act-v1.26.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.25.3...@rotorsoft/act-v1.26.0) (2026-08-16)


### Features

* **act:** make the correlate checkpoint durable ([#1493](https://github.com/rotorsoft/act-root/issues/1493)) ([bea07fb](https://github.com/rotorsoft/act-root/commit/bea07fba0822371cd730108bd917c9e289001321)), closes [#1484](https://github.com/rotorsoft/act-root/issues/1484) [#1484](https://github.com/rotorsoft/act-root/issues/1484)

# [@rotorsoft/act-v1.25.3](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.25.2...@rotorsoft/act-v1.25.3) (2026-08-15)


### Bug Fixes

* **act:** complete the target-ownership guard and make it identity-aware ([0b11c0f](https://github.com/rotorsoft/act-root/commit/0b11c0f3478bc7ea31e124564640139a99c78461)), closes [#1467](https://github.com/rotorsoft/act-root/issues/1467) [#1469](https://github.com/rotorsoft/act-root/issues/1469) [#1467](https://github.com/rotorsoft/act-root/issues/1467) [#1469](https://github.com/rotorsoft/act-root/issues/1469)
* **act:** shutdown awaits the in-flight settle cycle ([53746a4](https://github.com/rotorsoft/act-root/commit/53746a4e98a915507a2bfaefa5c0958f397ffaeb)), closes [#1468](https://github.com/rotorsoft/act-root/issues/1468)

# [@rotorsoft/act-v1.25.2](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.25.1...@rotorsoft/act-v1.25.2) (2026-08-14)


### Bug Fixes

* **act:** fold forward only across a contiguous version step ([0dfc0e1](https://github.com/rotorsoft/act-root/commit/0dfc0e1a8d2e2ef2890b055e4f22817ce71a5f32)), closes [#1372](https://github.com/rotorsoft/act-root/issues/1372) [#1465](https://github.com/rotorsoft/act-root/issues/1465) [#1466](https://github.com/rotorsoft/act-root/issues/1466)

# [@rotorsoft/act-v1.25.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.25.0...@rotorsoft/act-v1.25.1) (2026-08-13)


### Bug Fixes

* **act:** claim follows work, not registration, on every adapter ([151646b](https://github.com/rotorsoft/act-root/commit/151646b80fb5029b8e63beb34c6efe24aaee8326)), closes [#1446](https://github.com/rotorsoft/act-root/issues/1446)

# [@rotorsoft/act-v1.25.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.24.1...@rotorsoft/act-v1.25.0) (2026-08-13)


### Features

* **act:** give shutdown a bounded wait for in-flight drain cycles ([c806471](https://github.com/rotorsoft/act-root/commit/c8064712c7fae5b3493fae284116cc4b0bd609ba)), closes [#1418](https://github.com/rotorsoft/act-root/issues/1418) [#1442](https://github.com/rotorsoft/act-root/issues/1442)

# [@rotorsoft/act-v1.24.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.24.0...@rotorsoft/act-v1.24.1) (2026-08-12)


### Bug Fixes

* **act:** stop pinning every Act in the dispose registry ([955ed6b](https://github.com/rotorsoft/act-root/commit/955ed6bb9f66eeb506cd8acf6d490f80596ca0fa)), closes [#1441](https://github.com/rotorsoft/act-root/issues/1441)

# [@rotorsoft/act-v1.24.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.41...@rotorsoft/act-v1.24.0) (2026-08-11)


### Features

* **act-tck:** cover an adapter's own default config ([b622a96](https://github.com/rotorsoft/act-root/commit/b622a960a354b7b4618452b828cbb12a67f8a8a9)), closes [#1443](https://github.com/rotorsoft/act-root/issues/1443)

# [@rotorsoft/act-v1.23.41](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.40...@rotorsoft/act-v1.23.41) (2026-08-11)


### Bug Fixes

* **act:** reject a projection target claimed twice, in all four pairings ([e632ab7](https://github.com/rotorsoft/act-root/commit/e632ab70baf7f92273674adf5c2e67077ed477ae))
* **act:** skip a repeat registration of the same projection reaction ([f78a3e2](https://github.com/rotorsoft/act-root/commit/f78a3e2f858ed9d4e738ee7098955090d72291e4))

# [@rotorsoft/act-v1.23.40](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.39...@rotorsoft/act-v1.23.40) (2026-08-11)


### Bug Fixes

* **act:** contain the cache invalidate on the ConcurrencyError path ([fe9b529](https://github.com/rotorsoft/act-root/commit/fe9b5299b5d6996043e7c014755e5d34be0961cc))

# [@rotorsoft/act-v1.23.39](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.38...@rotorsoft/act-v1.23.39) (2026-08-09)


### Bug Fixes

* **act:** contain lifecycle listeners in Act.emit, per listener ([8ab9bed](https://github.com/rotorsoft/act-root/commit/8ab9bedca3181a4c7300f476aa57540624aae043)), closes [#1423](https://github.com/rotorsoft/act-root/issues/1423)

# [@rotorsoft/act-v1.23.38](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.37...@rotorsoft/act-v1.23.38) (2026-08-09)


### Bug Fixes

* **act-pg:** translate Postgres NUL-byte refusals into a ValidationError ([188d71b](https://github.com/rotorsoft/act-root/commit/188d71b14153d69021a97de4cad47df40de1156a)), closes [#1422](https://github.com/rotorsoft/act-root/issues/1422) [#1422](https://github.com/rotorsoft/act-root/issues/1422)
* **act-pg:** widen id to bigserial, and reject NUL bytes in core ([3ec323b](https://github.com/rotorsoft/act-root/commit/3ec323bc581526eb0815a3c9c4b2c614f61c7876)), closes [#1140](https://github.com/rotorsoft/act-root/issues/1140) [#1422](https://github.com/rotorsoft/act-root/issues/1422)
* **act:** contain a throwing settled listener so it cannot open the breaker ([496c9ad](https://github.com/rotorsoft/act-root/commit/496c9adc6bc9c3f0d340dcd52256883cc3702f6a))

# [@rotorsoft/act-v1.23.37](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.36...@rotorsoft/act-v1.23.37) (2026-08-08)


### Bug Fixes

* **act:** block a stream whose lease is lost every round ([340e24f](https://github.com/rotorsoft/act-root/commit/340e24f698b09b015a9ca48e7c09e80d249d7692)), closes [#1418](https://github.com/rotorsoft/act-root/issues/1418)
* **act:** report acks dropped by a stolen lease ([b648b23](https://github.com/rotorsoft/act-root/commit/b648b23c06d10ff546e97e6aa5104b469cb37569)), closes [#1418](https://github.com/rotorsoft/act-root/issues/1418)

# [@rotorsoft/act-v1.23.36](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.35...@rotorsoft/act-v1.23.36) (2026-08-08)


### Bug Fixes

* **act:** mask sensitive keys before the audit schema parse ([b2c5b76](https://github.com/rotorsoft/act-root/commit/b2c5b76558d988b67404a983a68b7061c12d9ffd)), closes [#1417](https://github.com/rotorsoft/act-root/issues/1417) [#1310](https://github.com/rotorsoft/act-root/issues/1310) [#1424](https://github.com/rotorsoft/act-root/issues/1424)

# [@rotorsoft/act-v1.23.35](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.34...@rotorsoft/act-v1.23.35) (2026-08-08)


### Bug Fixes

* **act:** keep the sensitive() marker through refinements and unions ([4d3696d](https://github.com/rotorsoft/act-root/commit/4d3696d21ef2007cb734209a75e0c224a57b97bf)), closes [#1277](https://github.com/rotorsoft/act-root/issues/1277) [1397/#1405](https://github.com/rotorsoft/act-root/issues/1405) [#1417](https://github.com/rotorsoft/act-root/issues/1417)

# [@rotorsoft/act-v1.23.34](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.33...@rotorsoft/act-v1.23.34) (2026-08-08)


### Bug Fixes

* **act:** keep a restarted stream's subscription and forget a retired one ([5b57672](https://github.com/rotorsoft/act-root/commit/5b57672dbe44d78e3deac16be8fcc9fb90118b19)), closes [#1363](https://github.com/rotorsoft/act-root/issues/1363) [#1398](https://github.com/rotorsoft/act-root/issues/1398)

# [@rotorsoft/act-v1.23.33](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.32...@rotorsoft/act-v1.23.33) (2026-08-07)


### Bug Fixes

* **act:** make correlate init retryable after a transient store failure ([9d53ee6](https://github.com/rotorsoft/act-root/commit/9d53ee64cd5eefebee08dae059c0253050c981d8)), closes [#1387](https://github.com/rotorsoft/act-root/issues/1387)
* **act:** resume an interrupted close instead of dropping it from the scan ([fca684c](https://github.com/rotorsoft/act-root/commit/fca684cac08de3def90a1bbaab3ebafbdd41722e)), closes [#1389](https://github.com/rotorsoft/act-root/issues/1389)

# [@rotorsoft/act-v1.23.32](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.31...@rotorsoft/act-v1.23.32) (2026-08-07)


### Bug Fixes

* **act:** refuse a restart close on a sensitive-bearing state before any write ([e436005](https://github.com/rotorsoft/act-root/commit/e436005cdf9bd86585e9e52f0d429a2b3fef72d8)), closes [#1397](https://github.com/rotorsoft/act-root/issues/1397)
* **act:** refuse restart seeding for a sensitive-bearing state ([881b3f8](https://github.com/rotorsoft/act-root/commit/881b3f8a646912c633c7a0cd174789da7c7f8b34)), closes [#1397](https://github.com/rotorsoft/act-root/issues/1397)

# [@rotorsoft/act-v1.23.31](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.30...@rotorsoft/act-v1.23.31) (2026-08-07)


### Bug Fixes

* **act:** emit blocked when block confirms, not at the end of the cycle ([0cbc80d](https://github.com/rotorsoft/act-root/commit/0cbc80d31152eb6a6671c230f0751f82a0665369)), closes [#1373](https://github.com/rotorsoft/act-root/issues/1373) [#1296](https://github.com/rotorsoft/act-root/issues/1296) [#1373](https://github.com/rotorsoft/act-root/issues/1373) [#1390](https://github.com/rotorsoft/act-root/issues/1390)
* **act:** let store failures inside on_close reach the circuit breaker ([46a912f](https://github.com/rotorsoft/act-root/commit/46a912f51ec48c9278cd3c3db51a7bc5631b6fdd)), closes [#1376](https://github.com/rotorsoft/act-root/issues/1376) [pre-#1376](https://github.com/pre-/issues/1376) [#1376](https://github.com/rotorsoft/act-root/issues/1376) [#1388](https://github.com/rotorsoft/act-root/issues/1388)

# [@rotorsoft/act-v1.23.30](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.29...@rotorsoft/act-v1.23.30) (2026-08-07)


### Bug Fixes

* **act:** revive dates when reading data and meta from a CSV ([b2a8122](https://github.com/rotorsoft/act-root/commit/b2a81220e50210b5b91ca5f7c39bc64fcf73c101)), closes [#1380](https://github.com/rotorsoft/act-root/issues/1380) [#1399](https://github.com/rotorsoft/act-root/issues/1399)

# [@rotorsoft/act-v1.23.29](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.28...@rotorsoft/act-v1.23.29) (2026-08-06)


### Bug Fixes

* **act:** accumulate the settle's passes into the settled payload ([fc67a85](https://github.com/rotorsoft/act-root/commit/fc67a85324b513ac21515927e40c124478334c84)), closes [#1383](https://github.com/rotorsoft/act-root/issues/1383)

# [@rotorsoft/act-v1.23.28](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.27...@rotorsoft/act-v1.23.28) (2026-08-06)

# [@rotorsoft/act-v1.23.27](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.26...@rotorsoft/act-v1.23.27) (2026-08-06)


### Bug Fixes

* **act:** resolve domain stream heads in audit by excluding __snapshot__ ([f2f096b](https://github.com/rotorsoft/act-root/commit/f2f096ba5c0b1f5032a4893fdb148c15afc340ab)), closes [#1374](https://github.com/rotorsoft/act-root/issues/1374)

# [@rotorsoft/act-v1.23.26](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.25...@rotorsoft/act-v1.23.26) (2026-08-06)


### Bug Fixes

* **act:** build state-projection fold handlers per Act, not per builder ([fb27b00](https://github.com/rotorsoft/act-root/commit/fb27b004d61a167ca8937c8be2ea0b4c2cc2b226)), closes [#1369](https://github.com/rotorsoft/act-root/issues/1369)
* **act:** match InMemory query_streams sort comparator to its cursor ([c3cb14d](https://github.com/rotorsoft/act-root/commit/c3cb14dd0f6d53f01df2966467ff8425a9a91524)), closes [#1357](https://github.com/rotorsoft/act-root/issues/1357) [#1375](https://github.com/rotorsoft/act-root/issues/1375)

# [@rotorsoft/act-v1.23.25](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.24...@rotorsoft/act-v1.23.25) (2026-08-06)


### Bug Fixes

* **act:** contain throwing lifecycle listeners in the drain finalize path ([c39d2e8](https://github.com/rotorsoft/act-root/commit/c39d2e8ed8f01ab5ec46b4e4427fffc7e640b492)), closes [#1373](https://github.com/rotorsoft/act-root/issues/1373)
* **act:** page the audit and defer-reseed stream walks ([7393a24](https://github.com/rotorsoft/act-root/commit/7393a24552e64e58f718111b294c778df9768a7b)), closes [#1371](https://github.com/rotorsoft/act-root/issues/1371)

# [@rotorsoft/act-v1.23.24](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.23...@rotorsoft/act-v1.23.24) (2026-08-05)


### Bug Fixes

* **act:** dynamic-resolver target priority upgrades across correlate scans ([695ce15](https://github.com/rotorsoft/act-root/commit/695ce159a72e8f6e0fcad814827d10757ab0cfa8)), closes [should-be-hi#priority](https://github.com/should-be-hi/issues/priority) [#1363](https://github.com/rotorsoft/act-root/issues/1363)

# [@rotorsoft/act-v1.23.23](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.22...@rotorsoft/act-v1.23.23) (2026-08-04)


### Bug Fixes

* **act:** reset/defer array form counts distinct streams, matching PG ([bcb911a](https://github.com/rotorsoft/act-root/commit/bcb911a3132777b16e0ec06c75b009baf1db9f47)), closes [#1360](https://github.com/rotorsoft/act-root/issues/1360)

# [@rotorsoft/act-v1.23.22](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.21...@rotorsoft/act-v1.23.22) (2026-08-04)


### Bug Fixes

* **act:** autoclose fires when a snapshot trails the terminal event ([4e9419c](https://github.com/rotorsoft/act-root/commit/4e9419c3ac83f586d938786c8896102269b503ad)), closes [#1356](https://github.com/rotorsoft/act-root/issues/1356)
* **act:** query_stats pagination uses code-unit sort matching its cursor ([bbac425](https://github.com/rotorsoft/act-root/commit/bbac4255e2bc23a7e3f010955fff869b5fd1f44d)), closes [#1357](https://github.com/rotorsoft/act-root/issues/1357)

# [@rotorsoft/act-v1.23.21](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.20...@rotorsoft/act-v1.23.21) (2026-08-03)


### Bug Fixes

* **deps:** update non-major dependencies ([f3b63d9](https://github.com/rotorsoft/act-root/commit/f3b63d98d9b9e262765700c503d55eec28c290cd))

# [@rotorsoft/act-v1.23.20](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.19...@rotorsoft/act-v1.23.20) (2026-08-02)


### Bug Fixes

* **act:** warm cache load resumes with with_snaps to survive windowed prune ([55af63c](https://github.com/rotorsoft/act-root/commit/55af63c27dd9613d271fba3b0f33e640307593f1)), closes [#1345](https://github.com/rotorsoft/act-root/issues/1345)

# [@rotorsoft/act-v1.23.19](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.18...@rotorsoft/act-v1.23.19) (2026-07-25)


### Bug Fixes

* **act:** record a settle circuit-breaker success only on a real store probe ([d528966](https://github.com/rotorsoft/act-root/commit/d52896621dcb03b22f564bf718c286441a8787fc)), closes [#1309](https://github.com/rotorsoft/act-root/issues/1309) [#1329](https://github.com/rotorsoft/act-root/issues/1329)

# [@rotorsoft/act-v1.23.18](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.17...@rotorsoft/act-v1.23.18) (2026-07-25)


### Bug Fixes

* **act:** autoclose defers only to a future due-time, never a past one ([1d26d7e](https://github.com/rotorsoft/act-root/commit/1d26d7e213d112b5f43a4207f94142e1a35c4280)), closes [#1330](https://github.com/rotorsoft/act-root/issues/1330)

# [@rotorsoft/act-v1.23.17](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.16...@rotorsoft/act-v1.23.17) (2026-07-23)


### Bug Fixes

* **act:** enforce lane agreement per-target, not per (target, source) ([76c9839](https://github.com/rotorsoft/act-root/commit/76c9839a8605c7a2d864e31927b9953245562524)), closes [#1325](https://github.com/rotorsoft/act-root/issues/1325)

# [@rotorsoft/act-v1.23.16](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.15...@rotorsoft/act-v1.23.16) (2026-07-23)


### Bug Fixes

* **act:** strip PII on the fold engine's cold path like the warm path ([97583f9](https://github.com/rotorsoft/act-root/commit/97583f9cd6d162d979065a6c1bdbb22754523e5d)), closes [#1320](https://github.com/rotorsoft/act-root/issues/1320)

# [@rotorsoft/act-v1.23.15](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.14...@rotorsoft/act-v1.23.15) (2026-07-22)


### Bug Fixes

* **act:** run app.audit() inside the scoped-ports frame ([2cfa720](https://github.com/rotorsoft/act-root/commit/2cfa720bf3e8e7d17656a0935e1ba7922ce9be7d)), closes [#1317](https://github.com/rotorsoft/act-root/issues/1317)

# [@rotorsoft/act-v1.23.14](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.13...@rotorsoft/act-v1.23.14) (2026-07-21)


### Bug Fixes

* **act:** classify audit deprecation per-state, not over the global event set ([ca7acce](https://github.com/rotorsoft/act-root/commit/ca7acce23e944b4688fdf0f13e582b6628bb83a4)), closes [#1310](https://github.com/rotorsoft/act-root/issues/1310)
* **act:** count correlate watermark advancement as settle progress ([ecf21a3](https://github.com/rotorsoft/act-root/commit/ecf21a31c2d1eefbf4e181263e164f08d2476e84)), closes [#1309](https://github.com/rotorsoft/act-root/issues/1309)

# [@rotorsoft/act-v1.23.13](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.12...@rotorsoft/act-v1.23.13) (2026-07-21)


### Bug Fixes

* **act:** block before ack so partial-progress-then-block lands the block ([7d59322](https://github.com/rotorsoft/act-root/commit/7d593229ca3cee55b6d10ed99a4098b79fcedbc9)), closes [#1296](https://github.com/rotorsoft/act-root/issues/1296)

# [@rotorsoft/act-v1.23.12](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.11...@rotorsoft/act-v1.23.12) (2026-07-21)


### Bug Fixes

* **act-sqlite:** omit pii from query_stats head/tail ([7a78379](https://github.com/rotorsoft/act-root/commit/7a78379df438cc2da19e11d20183f62e84fe52f1)), closes [#1294](https://github.com/rotorsoft/act-root/issues/1294)

# [@rotorsoft/act-v1.23.11](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.10...@rotorsoft/act-v1.23.11) (2026-07-20)


### Bug Fixes

* **deps:** update non-major dependencies ([#1299](https://github.com/rotorsoft/act-root/issues/1299)) ([c96d8a0](https://github.com/rotorsoft/act-root/commit/c96d8a0745614da530ed4d7d2c1299e1e4120660))

# [@rotorsoft/act-v1.23.10](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.9...@rotorsoft/act-v1.23.10) (2026-07-19)


### Bug Fixes

* **act:** self-re-arm DeferTimer on a premature ceiling clamp ([#1288](https://github.com/rotorsoft/act-root/issues/1288)) ([76cdb0a](https://github.com/rotorsoft/act-root/commit/76cdb0a54a0cba152006d966add715be6179017a))

# [@rotorsoft/act-v1.23.9](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.8...@rotorsoft/act-v1.23.9) (2026-07-18)


### Bug Fixes

* **act:** advance the watermark past the succeeded prefix on partial-progress defers ([#1278](https://github.com/rotorsoft/act-root/issues/1278)) ([4bfd833](https://github.com/rotorsoft/act-root/commit/4bfd83313f375403031c6781b0f7eb01169f74d7))

# [@rotorsoft/act-v1.23.8](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.7...@rotorsoft/act-v1.23.8) (2026-07-18)


### Bug Fixes

* **act:** drop the pii sidecar inside pii_gate, fixing load's leak and de-duplicating the query gate ([29073b6](https://github.com/rotorsoft/act-root/commit/29073b6bf4766c4b746bdb3adf486c8f52ac1f2e))
* **act:** gate query/query_array with default-deny PII redaction ([#1277](https://github.com/rotorsoft/act-root/issues/1277)) ([a26c5b9](https://github.com/rotorsoft/act-root/commit/a26c5b9661d9f254ce3efac7599a3af33ff6cfa2))

# [@rotorsoft/act-v1.23.7](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.6...@rotorsoft/act-v1.23.7) (2026-07-18)


### Bug Fixes

* **act:** validate BackoffOptions at declaration so a bad config throws at build ([#1269](https://github.com/rotorsoft/act-root/issues/1269)) ([e181e78](https://github.com/rotorsoft/act-root/commit/e181e78d4bab10f14b335510da3f56cb656a7cdb))

# [@rotorsoft/act-v1.23.6](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.5...@rotorsoft/act-v1.23.6) (2026-07-17)


### Bug Fixes

* **act:** move snapshot-floor eligibility to the orchestrator; delete per-adapter guards ([69c3f09](https://github.com/rotorsoft/act-root/commit/69c3f09a384054f03c4dc1e77dd83fe831f46eb7)), closes [#1261](https://github.com/rotorsoft/act-root/issues/1261) [#1267](https://github.com/rotorsoft/act-root/issues/1267) [#1270](https://github.com/rotorsoft/act-root/issues/1270) [#1274](https://github.com/rotorsoft/act-root/issues/1274) [#1267](https://github.com/rotorsoft/act-root/issues/1267) [#1270](https://github.com/rotorsoft/act-root/issues/1270) [#1274](https://github.com/rotorsoft/act-root/issues/1274)

# [@rotorsoft/act-v1.23.5](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.4...@rotorsoft/act-v1.23.5) (2026-07-17)


### Bug Fixes

* **act:** persist backoff windows to deferred_at, ending the phantom-retry bug ([ecca43e](https://github.com/rotorsoft/act-root/commit/ecca43e04a77311ab0f81e03e3b9feba1197bced)), closes [#1262](https://github.com/rotorsoft/act-root/issues/1262)

# [@rotorsoft/act-v1.23.4](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.3...@rotorsoft/act-v1.23.4) (2026-07-16)


### Bug Fixes

* **act:** suppress snapshot resume-floor under time bounds; guard InMemory re-block ([b0b3ea0](https://github.com/rotorsoft/act-root/commit/b0b3ea0861ac27a28373dff5b545b9b4bbd7b8f9)), closes [#1261](https://github.com/rotorsoft/act-root/issues/1261) [#1263](https://github.com/rotorsoft/act-root/issues/1263) [#1261](https://github.com/rotorsoft/act-root/issues/1261) [#1263](https://github.com/rotorsoft/act-root/issues/1263)

# [@rotorsoft/act-v1.23.3](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.2...@rotorsoft/act-v1.23.3) (2026-07-16)


### Bug Fixes

* **act:** align InMemoryStore restore + created filters with durable adapters ([acd797e](https://github.com/rotorsoft/act-root/commit/acd797e6efa3acaf2990da5281c228c6792e7a89)), closes [#1257](https://github.com/rotorsoft/act-root/issues/1257) [#1258](https://github.com/rotorsoft/act-root/issues/1258) [#1257](https://github.com/rotorsoft/act-root/issues/1257) [#1258](https://github.com/rotorsoft/act-root/issues/1258)

# [@rotorsoft/act-v1.23.2](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.1...@rotorsoft/act-v1.23.2) (2026-07-15)


### Bug Fixes

* **act:** carry the winning reaction's lane in dynamic-resolver correlation ([86ff024](https://github.com/rotorsoft/act-root/commit/86ff024e0a34d3a9fbb5c7ea2ae63bf9ba9605c3)), closes [#1255](https://github.com/rotorsoft/act-root/issues/1255)
* **act:** serialize windowed closes so the archive fires at most once per pruned range ([15edb86](https://github.com/rotorsoft/act-root/commit/15edb86893b32b3c0db8913d2df6d9cd2755a748)), closes [#1222](https://github.com/rotorsoft/act-root/issues/1222)

# [@rotorsoft/act-v1.23.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.23.0...@rotorsoft/act-v1.23.1) (2026-07-15)


### Bug Fixes

* **act:** reserve a fairness slot in the lagging frontier ([ff4b47a](https://github.com/rotorsoft/act-root/commit/ff4b47ade333215d4758ab6dd588d95229868bf1)), closes [hi#priority](https://github.com/hi/issues/priority) [#1223](https://github.com/rotorsoft/act-root/issues/1223)

# [@rotorsoft/act-v1.23.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.22.9...@rotorsoft/act-v1.23.0) (2026-07-11)


### Features

* **act:** validateFoldedState — opt-in state-schema validation after each reduction ([4b176d6](https://github.com/rotorsoft/act-root/commit/4b176d6fdbbe71dbd64b84fa81dbf360bba504c2)), closes [#1230](https://github.com/rotorsoft/act-root/issues/1230) [#1238](https://github.com/rotorsoft/act-root/issues/1238)

# [@rotorsoft/act-v1.22.9](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.22.8...@rotorsoft/act-v1.22.9) (2026-07-11)


### Bug Fixes

* **act:** floor correlate cold-start checkpoint below the watermark ([4d3eb30](https://github.com/rotorsoft/act-root/commit/4d3eb30456a09f208cf752308997276d7aa8b1bc)), closes [#1207](https://github.com/rotorsoft/act-root/issues/1207)
* **act:** fold TOCTOU frontier, load cache-error, expectedVersion retry ([611c425](https://github.com/rotorsoft/act-root/commit/611c425c1c20de62adc4b761b7026498835a4c16)), closes [#1204](https://github.com/rotorsoft/act-root/issues/1204) [#1206](https://github.com/rotorsoft/act-root/issues/1206) [#1208](https://github.com/rotorsoft/act-root/issues/1208)
* **act:** re-arm settle wake-ups requested during a running cycle ([8876082](https://github.com/rotorsoft/act-root/commit/887608240d5be14616e6c7e067b6065103eff1ef)), closes [#1205](https://github.com/rotorsoft/act-root/issues/1205)

# [@rotorsoft/act-v1.22.8](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.22.7...@rotorsoft/act-v1.22.8) (2026-07-11)


### Bug Fixes

* **act-pg:** per-pool jsonb parser, names:[]/before guards, TCK + docs (ACT-1198/1199) ([1043227](https://github.com/rotorsoft/act-root/commit/10432274edc0ce583563d0902056fd6d6ed7955c)), closes [#1197](https://github.com/rotorsoft/act-root/issues/1197) [#1199](https://github.com/rotorsoft/act-root/issues/1199)
* **act:** honor names:[] and falsy-zero before/after in query (ACT-1199) ([c78e57b](https://github.com/rotorsoft/act-root/commit/c78e57b04a71326d47c39a77263aecfa2fbdf27a))

# [@rotorsoft/act-v1.22.7](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.22.6...@rotorsoft/act-v1.22.7) (2026-07-11)


### Bug Fixes

* **act-http:** mark sensitive() action-input fields in the openapi request schema ([#1228](https://github.com/rotorsoft/act-root/issues/1228)) ([003eea2](https://github.com/rotorsoft/act-root/commit/003eea2bfd97c35641ee585a0a26cab40fa1c564))
* **act:** orphaned-lane advisory, defer durability across restart, audit lane universe ([1dee16d](https://github.com/rotorsoft/act-root/commit/1dee16d09f4aab2efaef5447ca6c7d924419dd8c))

# [@rotorsoft/act-v1.22.6](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.22.5...@rotorsoft/act-v1.22.6) (2026-07-11)


### Bug Fixes

* **act:** open autoclose window at the DST spring-forward gap instant ([acf00f3](https://github.com/rotorsoft/act-root/commit/acf00f3308a75cca6f742530a6a95eb373ecf599))
* **act:** reject leading-zero event versions that collide with the canonical form ([4089364](https://github.com/rotorsoft/act-root/commit/4089364d710c12689f486a0cb511272b680d6434))

# [@rotorsoft/act-v1.22.5](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.22.4...@rotorsoft/act-v1.22.5) (2026-07-11)


### Bug Fixes

* **act:** restore regex claim sources with a literal fast-path ([3abd00d](https://github.com/rotorsoft/act-root/commit/3abd00d53848948aa0d7a59a4884a47a0e6000eb)), closes [#1215](https://github.com/rotorsoft/act-root/issues/1215) [#1215](https://github.com/rotorsoft/act-root/issues/1215)

# [@rotorsoft/act-v1.22.4](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.22.3...@rotorsoft/act-v1.22.4) (2026-07-10)


### Bug Fixes

* **act:** close-guard cache poisoning, scoped-port leaks, restore migration remap ([8883b50](https://github.com/rotorsoft/act-root/commit/8883b50758e004ef86086f56dfb3db71e2185702)), closes [#1188](https://github.com/rotorsoft/act-root/issues/1188) [#1191](https://github.com/rotorsoft/act-root/issues/1191) [#1188](https://github.com/rotorsoft/act-root/issues/1188) [#1191](https://github.com/rotorsoft/act-root/issues/1191) [#1192](https://github.com/rotorsoft/act-root/issues/1192)

# [@rotorsoft/act-v1.22.3](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.22.2...@rotorsoft/act-v1.22.3) (2026-07-10)


### Bug Fixes

* **act:** treat claim sources as exact stream names in the in-memory store ([bd0c980](https://github.com/rotorsoft/act-root/commit/bd0c980cb69e3befad0fa2afd34674f4a6d9d168))

# [@rotorsoft/act-v1.22.2](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.22.1...@rotorsoft/act-v1.22.2) (2026-07-10)


### Bug Fixes

* **act:** type the reaction-scoped iact and repair invariant doc examples ([239137b](https://github.com/rotorsoft/act-root/commit/239137b4668c887a3724d97cc1ea40e1bafe22d1)), closes [#1185](https://github.com/rotorsoft/act-root/issues/1185)

# [@rotorsoft/act-v1.22.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.22.0...@rotorsoft/act-v1.22.1) (2026-07-10)


### Bug Fixes

* **act:** never ack past an event with an unhandled reaction ([853071e](https://github.com/rotorsoft/act-root/commit/853071ed5afc6b64bb16bf54aa65b8d986be9195)), closes [#1179](https://github.com/rotorsoft/act-root/issues/1179)

# [@rotorsoft/act-v1.22.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.21.0...@rotorsoft/act-v1.22.0) (2026-07-10)


### Features

* **act:** derive the off-window autoclose re-check from the window itself ([4fc9adc](https://github.com/rotorsoft/act-root/commit/4fc9adc7defe9fa1ad868c9e37e8f9677aa80642)), closes [#1090](https://github.com/rotorsoft/act-root/issues/1090) [#1175](https://github.com/rotorsoft/act-root/issues/1175)

# [@rotorsoft/act-v1.21.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.20.0...@rotorsoft/act-v1.21.0) (2026-07-10)


### Features

* **act:** close the books on a rolling window ([b20c2fd](https://github.com/rotorsoft/act-root/commit/b20c2fdec9fb37f8f64514c7b7412bd368d26358)), closes [#1011](https://github.com/rotorsoft/act-root/issues/1011)
* **act:** windowed truncate boundary on the store port ([4bf94bf](https://github.com/rotorsoft/act-root/commit/4bf94bf42bac0b40306f1ab379dea66ebb6404ca)), closes [#1011](https://github.com/rotorsoft/act-root/issues/1011)

# [@rotorsoft/act-v1.20.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.19.0...@rotorsoft/act-v1.20.0) (2026-07-08)


### Bug Fixes

* **act:** cache and snapshot writes never lie about their frontier ([ef73607](https://github.com/rotorsoft/act-root/commit/ef736076b473716a6cafbebd45c73cdbdffe1cb3)), closes [#1169](https://github.com/rotorsoft/act-root/issues/1169)


### Features

* **act:** .of() resolves the registry-merged full state at build ([d9dfa3d](https://github.com/rotorsoft/act-root/commit/d9dfa3d8793c83c25aabeef4a923600ea4589b43))

# [@rotorsoft/act-v1.19.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.18.8...@rotorsoft/act-v1.19.0) (2026-07-08)


### Features

* **act:** state projections — projection(name).of(state).flush(handler) ([a5ef582](https://github.com/rotorsoft/act-root/commit/a5ef5827a5e64049f369883e6326790f46d71208)), closes [#1125](https://github.com/rotorsoft/act-root/issues/1125)

# [@rotorsoft/act-v1.18.8](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.18.7...@rotorsoft/act-v1.18.8) (2026-07-06)


### Bug Fixes

* **deps:** update non-major dependencies ([8df28a7](https://github.com/rotorsoft/act-root/commit/8df28a79caea4df01850dc1a5e9d14e806e5cdeb))

# [@rotorsoft/act-v1.18.7](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.18.6...@rotorsoft/act-v1.18.7) (2026-07-06)


### Bug Fixes

* **deps:** update non-major dependencies ([#1156](https://github.com/rotorsoft/act-root/issues/1156)) ([b460cdc](https://github.com/rotorsoft/act-root/commit/b460cdcdb64dc6c5c1f538a0fe955a19aabce145))

# [@rotorsoft/act-v1.18.6](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.18.5...@rotorsoft/act-v1.18.6) (2026-07-06)

# [@rotorsoft/act-v1.18.5](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.18.4...@rotorsoft/act-v1.18.5) (2026-07-05)


### Bug Fixes

* **act:** correlate arms lane controllers for newly-subscribed streams ([9a23d4c](https://github.com/rotorsoft/act-root/commit/9a23d4c2968623a9581c6efe8facb7571167ced6))

# [@rotorsoft/act-v1.18.4](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.18.3...@rotorsoft/act-v1.18.4) (2026-07-05)


### Bug Fixes

* **act:** externalize vitest from the test subpath bundle ([120f50a](https://github.com/rotorsoft/act-root/commit/120f50ab2526798325bfcab8e7ea3a9fe664a9a0))

# [@rotorsoft/act-v1.18.3](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.18.2...@rotorsoft/act-v1.18.3) (2026-07-05)


### Bug Fixes

* **act:** failed defer persist never stalls recurrence or drops cycle outcomes ([42a4473](https://github.com/rotorsoft/act-root/commit/42a4473d2049a3fbf3fe8bb9ff6f9125b087f258)), closes [#1124](https://github.com/rotorsoft/act-root/issues/1124)
* **act:** finalize drain cycles atomically — acks and defer schedules in one store call ([9ab2f26](https://github.com/rotorsoft/act-root/commit/9ab2f26e13999b1f8717984cd5bc088b919969e6))

# [@rotorsoft/act-v1.18.2](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.18.1...@rotorsoft/act-v1.18.2) (2026-07-04)


### Bug Fixes

* **act-sqlite:** throw on non-portable stream filter patterns ([#1114](https://github.com/rotorsoft/act-root/issues/1114)) ([14dad8b](https://github.com/rotorsoft/act-root/commit/14dad8be006d25badef426246a6ea1a2126fb5e4))
* **act:** surface warn-level signal when snapshot write fails ([#1115](https://github.com/rotorsoft/act-root/issues/1115)) ([b221ab1](https://github.com/rotorsoft/act-root/commit/b221ab1290ffdc2d1ddd1c5ddae3684f90982da2))

# [@rotorsoft/act-v1.18.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.18.0...@rotorsoft/act-v1.18.1) (2026-07-04)

# [@rotorsoft/act-v1.18.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.17.0...@rotorsoft/act-v1.18.0) (2026-07-03)


### Features

* **act:** declarative .defer(when) builder step (slice 2, [#1091](https://github.com/rotorsoft/act-root/issues/1091)) ([50e59c3](https://github.com/rotorsoft/act-root/commit/50e59c390fc5fae42d3ebc52b81f5eee29348bdf))
* **act:** public DeferSignal throw for imperative defer (slice 2, [#1091](https://github.com/rotorsoft/act-root/issues/1091)) ([7280560](https://github.com/rotorsoft/act-root/commit/7280560b8c212478bd02f6ab6c2696478fad012d))

# [@rotorsoft/act-v1.17.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.16.1...@rotorsoft/act-v1.17.0) (2026-07-01)


### Bug Fixes

* **act:** run autoclose on a synthetic stream; clamp long defer timers ([#1090](https://github.com/rotorsoft/act-root/issues/1090)) ([d93bfbb](https://github.com/rotorsoft/act-root/commit/d93bfbb67d1ec4ef4245bbc642fdce22c6d0c07e))


### Features

* **act:** add persisted defer outcome + Store.defer (slice 1a-1c, [#1090](https://github.com/rotorsoft/act-root/issues/1090)) ([c5c46ce](https://github.com/rotorsoft/act-root/commit/c5c46cef7a03c2853434b9e289315d91d2165c59))
* **act:** close-from-reaction mechanic via CloseSignal (slice 1d part 1, [#1090](https://github.com/rotorsoft/act-root/issues/1090)) ([eb68839](https://github.com/rotorsoft/act-root/commit/eb68839e267966fe211b90a8fd7b850273544873))
* **act:** port autocloses to a synthesized defer/close reaction (slice 1d part 2, [#1090](https://github.com/rotorsoft/act-root/issues/1090)) ([832844a](https://github.com/rotorsoft/act-root/commit/832844a1dffb3ec28fe426de1e1de4c0af8c7267))

# [@rotorsoft/act-v1.16.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.16.0...@rotorsoft/act-v1.16.1) (2026-06-29)


### Bug Fixes

* **deps:** update non-major dependencies ([#1098](https://github.com/rotorsoft/act-root/issues/1098)) ([1d9d491](https://github.com/rotorsoft/act-root/commit/1d9d49111f86d74d79078355bb3f756ccc730e73))

# [@rotorsoft/act-v1.16.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.15.0...@rotorsoft/act-v1.16.0) (2026-06-27)


### Features

* **act:** resume with_snaps reads from the latest snapshot per stream ([959f4a8](https://github.com/rotorsoft/act-root/commit/959f4a89e8213f7e71a408bdb82b2863cbca2cdd))

# [@rotorsoft/act-v1.15.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.14.1...@rotorsoft/act-v1.15.0) (2026-06-24)


### Bug Fixes

* **act:** paginate close-cycle safety probe across all subscriptions ([719c41b](https://github.com/rotorsoft/act-root/commit/719c41b8e2815db800a1320c4d5e7acbef4e079f))


### Features

* **act:** bound the autoclose cycle with a paginated rolling sweep ([4261a81](https://github.com/rotorsoft/act-root/commit/4261a81571ea5648486a17383d633df31ff6fed5))
* **act:** run autoclose as a low-frequency whole-store sweep with an off-hours window ([2df9755](https://github.com/rotorsoft/act-root/commit/2df9755abb28486d3f0187826e8bad1ee37bf5ad))

# [@rotorsoft/act-v1.14.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.14.0...@rotorsoft/act-v1.14.1) (2026-06-23)

# [@rotorsoft/act-v1.14.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.13.0...@rotorsoft/act-v1.14.0) (2026-06-22)


### Features

* **act:** add StoreError and orchestrator circuit breaker for store failures ([71852c6](https://github.com/rotorsoft/act-root/commit/71852c6be437a64af3df49adcc582e0d7c3d7147)), closes [#984](https://github.com/rotorsoft/act-root/issues/984)

# [@rotorsoft/act-v1.13.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.12.1...@rotorsoft/act-v1.13.0) (2026-06-20)


### Features

* **act-tck:** run store property + concurrency contracts on durable adapters ([f5c9412](https://github.com/rotorsoft/act-root/commit/f5c9412e487a4be6be5fae551b7cdab13b28062d)), closes [#982](https://github.com/rotorsoft/act-root/issues/982)

# [@rotorsoft/act-v1.12.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.12.0...@rotorsoft/act-v1.12.1) (2026-06-20)


### Bug Fixes

* **act:** throw on duplicate reaction/projection handler names ([974b6fd](https://github.com/rotorsoft/act-root/commit/974b6fda59f1f97374d4493cea87aa93e0c3a28e)), closes [#979](https://github.com/rotorsoft/act-root/issues/979)

# [@rotorsoft/act-v1.12.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.11.0...@rotorsoft/act-v1.12.0) (2026-06-13)


### Features

* **act:** [#838](https://github.com/rotorsoft/act-root/issues/838) — \`when({...})\` close-policy factory ([1404912](https://github.com/rotorsoft/act-root/commit/14049128a45291a337496135191e2251114d2b77)), closes [#839](https://github.com/rotorsoft/act-root/issues/839) [#840](https://github.com/rotorsoft/act-root/issues/840)

# [@rotorsoft/act-v1.11.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.10.2...@rotorsoft/act-v1.11.0) (2026-06-11)


### Features

* **act:** [#837](https://github.com/rotorsoft/act-root/issues/837) — .autocloses + .archives state-builder declarators (slice 1 / 4) ([b4c7bab](https://github.com/rotorsoft/act-root/commit/b4c7bab57f1d257c16117311554850b473dac7b3)), closes [#802](https://github.com/rotorsoft/act-root/issues/802) [#838](https://github.com/rotorsoft/act-root/issues/838) [#839](https://github.com/rotorsoft/act-root/issues/839) [#840](https://github.com/rotorsoft/act-root/issues/840)
* **act:** [#837](https://github.com/rotorsoft/act-root/issues/837) — AutocloseController wired into the orchestrator (slice 3 / 4) ([bebc2b9](https://github.com/rotorsoft/act-root/commit/bebc2b9a3bddf389e487d00d3140bec3039745a6)), closes [#802](https://github.com/rotorsoft/act-root/issues/802)
* **act:** [#837](https://github.com/rotorsoft/act-root/issues/837) — run_autoclose_cycle pure function (slice 2 / 4) ([3498c47](https://github.com/rotorsoft/act-root/commit/3498c47e83bbc4329ca2916e5a6fd11232a54583)), closes [#802](https://github.com/rotorsoft/act-root/issues/802)

# [@rotorsoft/act-v1.10.2](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.10.1...@rotorsoft/act-v1.10.2) (2026-06-09)

# [@rotorsoft/act-v1.10.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.10.0...@rotorsoft/act-v1.10.1) (2026-06-07)

# [@rotorsoft/act-v1.10.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.9.0...@rotorsoft/act-v1.10.0) (2026-06-06)


### Features

* **act:** .discloses() + registry sensitive_fields/disclosure_predicate ([#855](https://github.com/rotorsoft/act-root/issues/855) slice 2) ([90bc8eb](https://github.com/rotorsoft/act-root/commit/90bc8ebdca22e7d2c02fe8b965afac853a912648))
* **act:** app.forget(stream) + forgotten lifecycle event ([#855](https://github.com/rotorsoft/act-root/issues/855) slice 7) ([ba3ba5a](https://github.com/rotorsoft/act-root/commit/ba3ba5ac2bdc6291f3f69836ddc8d1563ac448c2)), closes [#868](https://github.com/rotorsoft/act-root/issues/868) [#869](https://github.com/rotorsoft/act-root/issues/869) [#882](https://github.com/rotorsoft/act-root/issues/882)
* **act:** build-time guard against sensitive states with snapshots ([#855](https://github.com/rotorsoft/act-root/issues/855) slice 6) ([67ee1fa](https://github.com/rotorsoft/act-root/commit/67ee1fa3c7d49c5a1adc9f0d1e61e1b5e43ef216))
* **act:** commit-path pii split using sensitive_fields ([#855](https://github.com/rotorsoft/act-root/issues/855) slice 3) ([0020ccc](https://github.com/rotorsoft/act-root/commit/0020ccc700410e967d52ef391392f2692de838a4)), closes [#868](https://github.com/rotorsoft/act-root/issues/868)
* **act:** read-path pii gate + REDACTED/SHREDDED sentinels ([#855](https://github.com/rotorsoft/act-root/issues/855) slice 4) ([b2d9eec](https://github.com/rotorsoft/act-root/commit/b2d9eecbc0399da2070599fa337b885c60e2efee))
* **act:** sensitive() helper + field walker ([#855](https://github.com/rotorsoft/act-root/issues/855) slice 1) ([1fe56fb](https://github.com/rotorsoft/act-root/commit/1fe56fb808b6df74a342d0cae4632a3c8e9c3d38)), closes [#566](https://github.com/rotorsoft/act-root/issues/566)
* **act:** strip pii from projection + reaction handlers ([#855](https://github.com/rotorsoft/act-root/issues/855) slice 5) ([b8ea48f](https://github.com/rotorsoft/act-root/commit/b8ea48f650518908431a6d3f886e9c217f1995c7))


### Performance Improvements

* **act:** measure [#855](https://github.com/rotorsoft/act-root/issues/855) orchestrator overhead — within noise on non-sensitive workloads ([b7bb39b](https://github.com/rotorsoft/act-root/commit/b7bb39bfc5b2c792d2ecfe8d08b470207dba319b))
* **act:** single-pass pii split — avoid spread + delete ([36a39ce](https://github.com/rotorsoft/act-root/commit/36a39ce8ed8e1e012deaa3c51bff1c5a92d15605))

# [@rotorsoft/act-v1.9.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.8.0...@rotorsoft/act-v1.9.0) (2026-06-06)


### Features

* **act:** in-memory pii_isolation impl ([5400c61](https://github.com/rotorsoft/act-root/commit/5400c61779d131d3caa8bda7de0fe3d1fedbd2e0)), closes [#868](https://github.com/rotorsoft/act-root/issues/868) [#868](https://github.com/rotorsoft/act-root/issues/868) [#566](https://github.com/rotorsoft/act-root/issues/566) [#855](https://github.com/rotorsoft/act-root/issues/855) [#864](https://github.com/rotorsoft/act-root/issues/864) [#869](https://github.com/rotorsoft/act-root/issues/869)

# [@rotorsoft/act-v1.8.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.7.0...@rotorsoft/act-v1.8.0) (2026-06-04)


### Features

* **act:** pii_isolation Store contract — capability + forget_pii + TCK ([#868](https://github.com/rotorsoft/act-root/issues/868)) ([eced65c](https://github.com/rotorsoft/act-root/commit/eced65c4777547edd9876253fca1e8f92c75a950)), closes [#566](https://github.com/rotorsoft/act-root/issues/566) [#855](https://github.com/rotorsoft/act-root/issues/855) [870/#871](https://github.com/rotorsoft/act-root/issues/871)

# [@rotorsoft/act-v1.7.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.6.0...@rotorsoft/act-v1.7.0) (2026-06-02)


### Features

* **act:** per-action retry policy for ConcurrencyError ([5e45422](https://github.com/rotorsoft/act-root/commit/5e45422c77c7ca48c2c6baebe7dff4ca25cf6fca)), closes [#739](https://github.com/rotorsoft/act-root/issues/739)

# [@rotorsoft/act-v1.6.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.5.2...@rotorsoft/act-v1.6.0) (2026-05-30)


### Features

* **act:** drop_closed_streams in scan (ACT-1126) ([7fbad5f](https://github.com/rotorsoft/act-root/commit/7fbad5f7f9b1db372b475e2374595af1dc160880))
* **act:** restore migration overlay — event_migrations + stream_rename ([816f2bc](https://github.com/rotorsoft/act-root/commit/816f2bc88873e9bde5ef61ff1dd216244b72a3d4)), closes [#785](https://github.com/rotorsoft/act-root/issues/785) [#790](https://github.com/rotorsoft/act-root/issues/790)
* **inspector:** restore wizard, csv viewer, dry-run preview modal ([3809025](https://github.com/rotorsoft/act-root/commit/3809025f75e79846c23e2f8da49a1a68afdeb8d1)), closes [#785](https://github.com/rotorsoft/act-root/issues/785)

# [@rotorsoft/act-v1.5.2](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.5.1...@rotorsoft/act-v1.5.2) (2026-05-30)


### Bug Fixes

* **docs:** silence remaining typedoc + docusaurus warnings ([2c3bf2f](https://github.com/rotorsoft/act-root/commit/2c3bf2f7e98b34ab94ad143fb4a7f900cefe38ee))

# [@rotorsoft/act-v1.5.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.5.0...@rotorsoft/act-v1.5.1) (2026-05-30)


### Bug Fixes

* **docs:** docusaurus deploy — jsx flag + drop dead act-sse references ([ae68f30](https://github.com/rotorsoft/act-root/commit/ae68f30cea334cbe1514100bda3a8cfde6ea45ba)), closes [#823](https://github.com/rotorsoft/act-root/issues/823)

# [@rotorsoft/act-v1.5.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.4.0...@rotorsoft/act-v1.5.0) (2026-05-30)


### Features

* **act:** listen and drain build options for non-reactive instances ([4d04225](https://github.com/rotorsoft/act-root/commit/4d042250bc794456e87323f5852a6d5f8d2c9cab))

# [@rotorsoft/act-v1.4.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.3.0...@rotorsoft/act-v1.4.0) (2026-05-30)


### Features

* **act:** batch_size + max_id probe for determinate progress (ACT-1133) ([ab78103](https://github.com/rotorsoft/act-root/commit/ab78103cbc674918413752c531f5ccaee83ebe53))
* **act:** iterate paginates source.query for bounded-memory scan (ACT-1133) ([f97b103](https://github.com/rotorsoft/act-root/commit/f97b10343b7a47b08468ac9169e13db09c5a3f90)), closes [#817](https://github.com/rotorsoft/act-root/issues/817)

# [@rotorsoft/act-v1.3.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.2.0...@rotorsoft/act-v1.3.0) (2026-05-28)


### Features

* **act:** eventsource/eventsink interfaces + csvfile + backpressured iterate util ([738f0eb](https://github.com/rotorsoft/act-root/commit/738f0eb49944b30de0363ecf406da91bbfa069f8)), closes [#788](https://github.com/rotorsoft/act-root/issues/788) [#814](https://github.com/rotorsoft/act-root/issues/814) [#784](https://github.com/rotorsoft/act-root/issues/784) [#814](https://github.com/rotorsoft/act-root/issues/814)
* **inspector:** restore ui with dry-run preview, toggles, reactive progress ([67f9815](https://github.com/rotorsoft/act-root/commit/67f98153566626c04029f57a3efe3a579b480643)), closes [#785](https://github.com/rotorsoft/act-root/issues/785)
* **inspector:** unify backup/restore/transfer into a single endpoint and dialog ([e00960c](https://github.com/rotorsoft/act-root/commit/e00960cf5f90220e8d8fce42c07c888ba2b3aefb))

# [@rotorsoft/act-v1.2.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.1.0...@rotorsoft/act-v1.2.0) (2026-05-26)


### Features

* **act:** add dry_run flag to scanoptions for pre-flight restore validation ([60926a2](https://github.com/rotorsoft/act-root/commit/60926a29df5635750d2c057d60d56ccca95dac05))
* **act:** restoreoptions compaction + dry-run + progress (ACT-1125) ([51164c6](https://github.com/rotorsoft/act-root/commit/51164c6c8c33e8f4dac192d0d5c0a1120340e0b1)), closes [#783](https://github.com/rotorsoft/act-root/issues/783) [#783](https://github.com/rotorsoft/act-root/issues/783) [#783](https://github.com/rotorsoft/act-root/issues/783) [#783](https://github.com/rotorsoft/act-root/issues/783) [#784](https://github.com/rotorsoft/act-root/issues/784)

# [@rotorsoft/act-v1.1.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v1.0.0...@rotorsoft/act-v1.1.0) (2026-05-25)


### Features

* **act:** store.restore port method + tck + adapter impls (ACT-1124) ([104db4b](https://github.com/rotorsoft/act-root/commit/104db4bd18389f2e14e6be96337ed9aa62b6318a)), closes [#786](https://github.com/rotorsoft/act-root/issues/786) [#784](https://github.com/rotorsoft/act-root/issues/784) [#785](https://github.com/rotorsoft/act-root/issues/785) [#784](https://github.com/rotorsoft/act-root/issues/784) [#784](https://github.com/rotorsoft/act-root/issues/784) [#789](https://github.com/rotorsoft/act-root/issues/789) [#802](https://github.com/rotorsoft/act-root/issues/802) [#783](https://github.com/rotorsoft/act-root/issues/783)

# [@rotorsoft/act-v1.0.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.46.0...@rotorsoft/act-v1.0.0) (2026-05-21)


* chore(act)!: enter 1.0 stability commitment ([4d4e1de](https://github.com/rotorsoft/act-root/commit/4d4e1dec2ad8249f9e21b2be71e4124f6adda25f)), closes [#702](https://github.com/rotorsoft/act-root/issues/702)


### BREAKING CHANGES

* This is the 1.0 release of @rotorsoft/act. Per
STABILITY.md, the public API surfaces — the builder DSL (state, slice,
projection, act), the IAct runtime interface, the Store/Cache/Logger
adapter contracts, the lifecycle event names and payload shapes, and
the public type exports — are now covered by SemVer. Breaking changes
require a major bump and a written migration note.

# [@rotorsoft/act-v0.46.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.45.0...@rotorsoft/act-v0.46.0) (2026-05-21)


### Features

* **act:** app.audit() — schema + deprecated-load categories (slice 1) ([82803cb](https://github.com/rotorsoft/act-root/commit/82803cb68f92a18ae6367dda01a8eb82daabbc68)), closes [#723](https://github.com/rotorsoft/act-root/issues/723) [#723](https://github.com/rotorsoft/act-root/issues/723)
* **act:** audit close-candidate + restart-candidate (slice 2) ([6e9d710](https://github.com/rotorsoft/act-root/commit/6e9d710077060b3d78523f82f8e38e3d0b9ccf9c)), closes [#723](https://github.com/rotorsoft/act-root/issues/723)
* **act:** audit reaction-health + snapshot-drift (slice 3) ([604f149](https://github.com/rotorsoft/act-root/commit/604f149cd081e0d4c2d8a547cec364f7635cbe6f)), closes [#723](https://github.com/rotorsoft/act-root/issues/723)
* **act:** audit slice 4 — routing-health, correlation-gaps, ([d69ea3b](https://github.com/rotorsoft/act-root/commit/d69ea3bbe576e7e83f4c241709a08ce3aabe1701)), closes [#723](https://github.com/rotorsoft/act-root/issues/723)

# [@rotorsoft/act-v0.45.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.44.0...@rotorsoft/act-v0.45.0) (2026-05-19)


### Bug Fixes

* **act:** surface partial-success failures in drain trace + block records ([b4994d4](https://github.com/rotorsoft/act-root/commit/b4994d459ef6dc1221d23e9ca459f9434da644dc)), closes [#16](https://github.com/rotorsoft/act-root/issues/16)


### Features

* **act-sqlite:** wire lanes through SqliteStore and consolidate the lane contract into the TCK ([70c062b](https://github.com/rotorsoft/act-root/commit/70c062b256b273982ca9e6d155a8606020fd35e4))
* **act:** add lane-aware type surface for drain controllers ([7914eca](https://github.com/rotorsoft/act-root/commit/7914eca874baa71997fca1da0e0fdbbf4f5b613a))
* **act:** human-readable drain traces + lane suffix; lane on ack/block ([82fc17a](https://github.com/rotorsoft/act-root/commit/82fc17aea2f7eeef21be3ba1c387aac4591cd603)), closes [#id](https://github.com/rotorsoft/act-root/issues/id) [#id](https://github.com/rotorsoft/act-root/issues/id)
* **act:** narrow slice lane declarations at compile time ([2ab2246](https://github.com/rotorsoft/act-root/commit/2ab2246e38a44e9a567b1e967b94fe6837741b70))
* **act:** parallel lane drain + per-lane workers; PG benchmark headline ([f76bc31](https://github.com/rotorsoft/act-root/commit/f76bc3146b0943c71d57992c8b270c85ed5e4eb1))
* **act:** per-lane DrainController fan-out in the orchestrator ([71612ee](https://github.com/rotorsoft/act-root/commit/71612ee56ab094a57ce05de086c7a13f6be75841))
* **act:** selective lane arming by event-name → lane map ([53943bd](https://github.com/rotorsoft/act-root/commit/53943bde0273c18c3e37005a05576297001133d1))
* **act:** wire lanes through InMemoryStore ([4c81d02](https://github.com/rotorsoft/act-root/commit/4c81d02afd09c99915a72147fabe180f64463c00)), closes [#733](https://github.com/rotorsoft/act-root/issues/733)


### Performance Improvements

* **act:** lane fan-out overhead bench + PERFORMANCE.md numbers ([11fb121](https://github.com/rotorsoft/act-root/commit/11fb121cfffd0da55973a4fa944899d3e31de203))

# [@rotorsoft/act-v0.45.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.44.0...@rotorsoft/act-v0.45.0) (2026-05-19)


### Bug Fixes

* **act:** surface partial-success failures in drain trace + block records ([b4994d4](https://github.com/rotorsoft/act-root/commit/b4994d459ef6dc1221d23e9ca459f9434da644dc)), closes [#16](https://github.com/rotorsoft/act-root/issues/16)


### Features

* **act-sqlite:** wire lanes through SqliteStore and consolidate the lane contract into the TCK ([70c062b](https://github.com/rotorsoft/act-root/commit/70c062b256b273982ca9e6d155a8606020fd35e4))
* **act:** add lane-aware type surface for drain controllers ([7914eca](https://github.com/rotorsoft/act-root/commit/7914eca874baa71997fca1da0e0fdbbf4f5b613a))
* **act:** human-readable drain traces + lane suffix; lane on ack/block ([82fc17a](https://github.com/rotorsoft/act-root/commit/82fc17aea2f7eeef21be3ba1c387aac4591cd603)), closes [#id](https://github.com/rotorsoft/act-root/issues/id) [#id](https://github.com/rotorsoft/act-root/issues/id)
* **act:** narrow slice lane declarations at compile time ([2ab2246](https://github.com/rotorsoft/act-root/commit/2ab2246e38a44e9a567b1e967b94fe6837741b70))
* **act:** parallel lane drain + per-lane workers; PG benchmark headline ([f76bc31](https://github.com/rotorsoft/act-root/commit/f76bc3146b0943c71d57992c8b270c85ed5e4eb1))
* **act:** per-lane DrainController fan-out in the orchestrator ([71612ee](https://github.com/rotorsoft/act-root/commit/71612ee56ab094a57ce05de086c7a13f6be75841))
* **act:** selective lane arming by event-name → lane map ([53943bd](https://github.com/rotorsoft/act-root/commit/53943bde0273c18c3e37005a05576297001133d1))
* **act:** wire lanes through InMemoryStore ([4c81d02](https://github.com/rotorsoft/act-root/commit/4c81d02afd09c99915a72147fabe180f64463c00)), closes [#733](https://github.com/rotorsoft/act-root/issues/733)


### Performance Improvements

* **act:** lane fan-out overhead bench + PERFORMANCE.md numbers ([11fb121](https://github.com/rotorsoft/act-root/commit/11fb121cfffd0da55973a4fa944899d3e31de203))

# [@rotorsoft/act-v0.44.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.43.0...@rotorsoft/act-v0.44.0) (2026-05-17)


### Features

* **act:** add Store.query_stats — batched per-stream aggregates ([#752](https://github.com/rotorsoft/act-root/issues/752)) ([fb1cbbc](https://github.com/rotorsoft/act-root/commit/fb1cbbcb99d02fd20bb3a6fa54ae48822f09c439)), closes [#639](https://github.com/rotorsoft/act-root/issues/639) [#639](https://github.com/rotorsoft/act-root/issues/639) [#708](https://github.com/rotorsoft/act-root/issues/708) [#639](https://github.com/rotorsoft/act-root/issues/639) [#639](https://github.com/rotorsoft/act-root/issues/639) [#639](https://github.com/rotorsoft/act-root/issues/639) [#639](https://github.com/rotorsoft/act-root/issues/639) [#708](https://github.com/rotorsoft/act-root/issues/708) [#639](https://github.com/rotorsoft/act-root/issues/639) [#639](https://github.com/rotorsoft/act-root/issues/639) [#639](https://github.com/rotorsoft/act-root/issues/639) [#639](https://github.com/rotorsoft/act-root/issues/639)

# [@rotorsoft/act-v0.43.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.42.0...@rotorsoft/act-v0.43.0) (2026-05-16)


* feat(act)!: add non-retryable error class for handler-signaled block (ACT-604) ([09cdfe0](https://github.com/rotorsoft/act-root/commit/09cdfe0ca753690bea348993b043fa4f84b293a7))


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
* @rotorsoft/act-http WebhookError no longer carries a
'retryable' field. Callers checking err.retryable should switch to
'err instanceof NonRetryableWebhookError' (or 'instanceof
NonRetryableError' for the framework-general check). The package is at
0.1.0 with no external consumers.

Closes ACT-604.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>

# [@rotorsoft/act-v0.42.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.41.0...@rotorsoft/act-v0.42.0) (2026-05-15)


### Features

* **act:** configurable correlation id generator (ACT-404) ([ad250c7](https://github.com/rotorsoft/act-root/commit/ad250c77105e7ffd61375b36d43fc03c3b577acb))

# [@rotorsoft/act-v0.41.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.40.0...@rotorsoft/act-v0.41.0) (2026-05-14)


### Features

* **act:** per-reaction retry backoff (ACT-601) ([49f18ba](https://github.com/rotorsoft/act-root/commit/49f18ba2bed9685b45a5dbd2c40caeeb0075ca2a))

# [@rotorsoft/act-v0.40.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.39.0...@rotorsoft/act-v0.40.0) (2026-05-14)


### Features

* **act-tck:** extract Store/Cache/Logger TCK package (ACT-302) ([ff9bfd4](https://github.com/rotorsoft/act-root/commit/ff9bfd44b3cf36890186c6db7965c531458953a2))

# [@rotorsoft/act-v0.39.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.38.0...@rotorsoft/act-v0.39.0) (2026-05-12)


### Features

* **act:** test helpers — sandbox + fixture for parallel-safe per-test isolation (ACT-503) ([ea38cf5](https://github.com/rotorsoft/act-root/commit/ea38cf5136417531f5cc46313e8c4a587221958e))

# [@rotorsoft/act-v0.38.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.37.0...@rotorsoft/act-v0.38.0) (2026-05-12)


### Features

* **act:** per-Act scoped ports via ActOptions.scoped (ACT-501) ([2042ad8](https://github.com/rotorsoft/act-root/commit/2042ad8414a6a2351d7f96fc99082c04c6fc2064))

# [@rotorsoft/act-v0.37.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.36.0...@rotorsoft/act-v0.37.0) (2026-05-12)


### Features

* **act:** auto-deprecate legacy event versions via _v<n> convention (ACT-403) ([7f6fca6](https://github.com/rotorsoft/act-root/commit/7f6fca6b4dbb9ab11b408ae8fc590b7a2dd09e36))

# [@rotorsoft/act-v0.36.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.35.2...@rotorsoft/act-v0.36.0) (2026-05-12)


### Features

* **act:** enforce reference identity for cross-slice event schemas (ACT-401) ([ae135db](https://github.com/rotorsoft/act-root/commit/ae135db52b9b82943791e8b5e7f3858af223bb42))

# [@rotorsoft/act-v0.35.2](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.35.1...@rotorsoft/act-v0.35.2) (2026-05-10)


### Bug Fixes

* **ci:** rebuild dist in CD instead of relying on broken artifact ([992a334](https://github.com/rotorsoft/act-root/commit/992a334fa356b98ec6dbbb34674318f77e067f78))

# [@rotorsoft/act-v0.35.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.35.0...@rotorsoft/act-v0.35.1) (2026-05-10)


### Bug Fixes

* unify workspace bench config + repair CI bench summary + npm keywords ([56b192c](https://github.com/rotorsoft/act-root/commit/56b192c1bd6d217a76099c7d185d0620d908edc0))

# [@rotorsoft/act-v0.35.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.34.0...@rotorsoft/act-v0.35.0) (2026-05-10)


### Features

* **act-pg:** add PG single-process reaction latency bench (ACT-103) ([8554f57](https://github.com/rotorsoft/act-root/commit/8554f5782ef0b8905e39171e3711934a5960e03a))
* **act:** per-stream reaction priority lanes (ACT-102) ([c08f18a](https://github.com/rotorsoft/act-root/commit/c08f18a05bbf478c4e0128dbd175897bb18dd701))
* **act:** reaction latency bench + workspace bench unification (ACT-103) ([79d419d](https://github.com/rotorsoft/act-root/commit/79d419dbee73dc0fbda65599e4f687362471aecd))

# [@rotorsoft/act-v0.34.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.33.3...@rotorsoft/act-v0.34.0) (2026-05-10)


### Features

* **act:** add Store.notify hook for cross-process drain wakeup (ACT-101) ([f1f40cf](https://github.com/rotorsoft/act-root/commit/f1f40cf608ba107c88bd0a0144c49af2ece47fe7))

# [@rotorsoft/act-v0.33.3](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.33.2...@rotorsoft/act-v0.33.3) (2026-05-09)


### Bug Fixes

* **builders:** split .emit() overloads + zod as peer dep ([b766671](https://github.com/rotorsoft/act-root/commit/b76667124752d9dbc5e34e1508d3628f8eb6112d))

# [@rotorsoft/act-v0.33.2](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.33.1...@rotorsoft/act-v0.33.2) (2026-05-06)


### Bug Fixes

* **deps:** update dependency zod to ^4.4.3 ([84c5bc7](https://github.com/rotorsoft/act-root/commit/84c5bc77bd55edb427f202ce43acf38878c23003))

# [@rotorsoft/act-v0.33.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.33.0...@rotorsoft/act-v0.33.1) (2026-05-04)


### Bug Fixes

* **act:** populate cache on load() so read-heavy paths are warm ([da8bb33](https://github.com/rotorsoft/act-root/commit/da8bb33afddc0de1a904f6564b390de38ecce964))

# [@rotorsoft/act-v0.33.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.32.7...@rotorsoft/act-v0.33.0) (2026-05-04)


### Features

* **act:** expose cache_hit + replayed + version on Snapshot, surface in load trace ([bbf5ff2](https://github.com/rotorsoft/act-root/commit/bbf5ff2580a895baec542ebc975120319997b72d))
* **act:** expose settle debounce default via ActOptions.settleDebounceMs ([f58bd03](https://github.com/rotorsoft/act-root/commit/f58bd03de998dc5b94c002745d90c2e6bab80113))

# [@rotorsoft/act-v0.32.7](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.32.6...@rotorsoft/act-v0.32.7) (2026-05-04)


### Bug Fixes

* **deps:** update dependency zod to ^4.4.2 ([abaa2ee](https://github.com/rotorsoft/act-root/commit/abaa2ee59989073b1bdb67fa1f989e2572fddb04))

# [@rotorsoft/act-v0.32.6](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.32.5...@rotorsoft/act-v0.32.6) (2026-05-04)


### Bug Fixes

* **act:** drop payloads from ConcurrencyError message ([4dfabd8](https://github.com/rotorsoft/act-root/commit/4dfabd8d845ffa283e51f1bcd231be58cec53aee))
* **act:** guard ConsoleLogger json mode against cyclic payloads ([034d61f](https://github.com/rotorsoft/act-root/commit/034d61fd67376f44b75f3ec109127b7b4750b3a4))


### Performance Improvements

* **act:** index streams for O(1) commit and O(streams) claim in InMemoryStore ([aedae51](https://github.com/rotorsoft/act-root/commit/aedae51aa98c3d87992ef10a633cd01d70fb9968))

# [@rotorsoft/act-v0.32.5](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.32.4...@rotorsoft/act-v0.32.5) (2026-05-03)

# [@rotorsoft/act-v0.32.4](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.32.3...@rotorsoft/act-v0.32.4) (2026-05-03)


### Performance Improvements

* **act:** dedupe static reaction targets at build time ([3e15798](https://github.com/rotorsoft/act-root/commit/3e157981fb79c873b41af50167283e02526f3608))
* **act:** index drain fetched results by stream once instead of O(L*F) ([b8b842a](https://github.com/rotorsoft/act-root/commit/b8b842a9edc25fd4c38bb6b44b02d81266b33bad))
* **act:** memoize config() result on first call ([3b894f7](https://github.com/rotorsoft/act-root/commit/3b894f7801b08ff30f059b06caa97ab47e9a83ca))
* **act:** pre-bind scoped IAct methods once on the Act instance ([9812816](https://github.com/rotorsoft/act-root/commit/9812816e4efd9edc402edb722fed6c11d7a717a2))

# [@rotorsoft/act-v0.32.3](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.32.2...@rotorsoft/act-v0.32.3) (2026-05-03)


### Bug Fixes

* **act:** detect ZodError by instanceof instead of name string ([22c155f](https://github.com/rotorsoft/act-root/commit/22c155f6216151292b8a04e721537ab204e65d0c))
* **act:** pass radix 10 to parseInt for SLEEP_MS ([e1973ff](https://github.com/rotorsoft/act-root/commit/e1973ff26a0aa93db700ba7f9a45b40c3f7247e0))
* **act:** pick the right owning state per stream when seeding close() restart ([b7771cb](https://github.com/rotorsoft/act-root/commit/b7771cbe80c42ac6032eec98f5a5019013cbd2b5))
* **act:** resolve logger lazily in signals to allow user injection ([9237ee6](https://github.com/rotorsoft/act-root/commit/9237ee645974cf5461c22c8bb432fcc31d5d4329))
* **act:** run disposers and adapters serially in reverse order ([4e191bb](https://github.com/rotorsoft/act-root/commit/4e191bb8f0843811e77c36b702512745be04acee))
* **act:** stop mutating target object in extend() ([9beb2c5](https://github.com/rotorsoft/act-root/commit/9beb2c55a680ae994d7e58bd894a3cdd12baaf34))
* **act:** throw on duplicate batch handlers for the same projection target ([b25fd4e](https://github.com/rotorsoft/act-root/commit/b25fd4e2d3b605063902de80352dd8bb2d14ab1a))
* **act:** use query_streams for close() pending probe instead of claim+ack ([ee250b1](https://github.com/rotorsoft/act-root/commit/ee250b1057dbce790b6448b5babce36072db65bc))

# [@rotorsoft/act-v0.32.2](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.32.1...@rotorsoft/act-v0.32.2) (2026-05-03)

# [@rotorsoft/act-v0.32.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.32.0...@rotorsoft/act-v0.32.1) (2026-05-02)

# [@rotorsoft/act-v0.32.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.31.1...@rotorsoft/act-v0.32.0) (2026-05-02)


### Features

* **act:** add browser-safe ./types subpath export ([1a0d621](https://github.com/rotorsoft/act-root/commit/1a0d62151a22d717e68da003da453558afc9e187)), closes [#628](https://github.com/rotorsoft/act-root/issues/628)

# [@rotorsoft/act-v0.31.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.31.0...@rotorsoft/act-v0.31.1) (2026-05-01)


### Bug Fixes

* **deps:** update dependency zod to ^4.4.1 ([de538f5](https://github.com/rotorsoft/act-root/commit/de538f5e61a43cbdcb25d07049579d4a0eab0e8a))

# [@rotorsoft/act-v0.31.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.30.1...@rotorsoft/act-v0.31.0) (2026-04-27)


### Features

* **act:** add Store.query_streams for subscription introspection ([508c724](https://github.com/rotorsoft/act-root/commit/508c724a4176750dea5d9356e2e8290496331e61))

# [@rotorsoft/act-v0.30.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.30.0...@rotorsoft/act-v0.30.1) (2026-04-26)


### Bug Fixes

* **act:** arm drain flag on reset so settled apps replay ([290fdbc](https://github.com/rotorsoft/act-root/commit/290fdbc4bfbbbda0e4fda9114496bd3e42c771d7))
* **act:** settle drains to completion by default ([6aa4659](https://github.com/rotorsoft/act-root/commit/6aa46599b8c2fcfa880a599e9605ea3e961c30b5))

# [@rotorsoft/act-v0.30.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.29.1...@rotorsoft/act-v0.30.0) (2026-04-16)


### Features

* **act:** auto-inject reactingTo in reaction handlers ([0caa4f9](https://github.com/rotorsoft/act-root/commit/0caa4f9cebbb5d287bf59f43f4e3d5002dfb9ad6)), closes [#587](https://github.com/rotorsoft/act-root/issues/587)

# [@rotorsoft/act-v0.29.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.29.0...@rotorsoft/act-v0.29.1) (2026-04-15)

# [@rotorsoft/act-v0.29.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.28.0...@rotorsoft/act-v0.29.0) (2026-04-13)


### Bug Fixes

* **act:** pass proper meta from close() to store.truncate() ([2dbd31a](https://github.com/rotorsoft/act-root/commit/2dbd31a50eac4189f3b011fabf9030db7d704c14))
* **act:** proper meta traceability for close() events ([a9511f7](https://github.com/rotorsoft/act-root/commit/a9511f75c01a88df519323ab49737a56b0a28862))
* **act:** truncate returns committed seeds for correct cache warming ([f42fb94](https://github.com/rotorsoft/act-root/commit/f42fb9421ed9a0808baf14bec797631729477e44))
* **act:** use Schema and EventMeta types in truncate implementations ([6c958a6](https://github.com/rotorsoft/act-root/commit/6c958a66b1dd15aa84750e20df976ff0bdbc8407))


### Features

* **act:** add close-the-books stream archival and truncation ([30d6587](https://github.com/rotorsoft/act-root/commit/30d6587c903022da5d0f10fa3b7b90521c2d60ce)), closes [#562](https://github.com/rotorsoft/act-root/issues/562)
* **act:** atomic guard-first close with truncate+seed transaction ([034e20a](https://github.com/rotorsoft/act-root/commit/034e20a5b2ee037cdd90af3531bf03c7115ebbd5))


### Performance Improvements

* **act:** eliminate redundant store operations in close() ([1f900c6](https://github.com/rotorsoft/act-root/commit/1f900c692593311bdb3b699db5c373020c9766d0))
* **act:** optimize close() to minimize store round-trips ([d89b7f5](https://github.com/rotorsoft/act-root/commit/d89b7f5ad30256152d98824c94c42cfdf3bc1307))
* **act:** parallelize close() operations ([8af1437](https://github.com/rotorsoft/act-root/commit/8af1437fbe503b7a3673381e352d0e8b3c4811dd))


### Reverts

* remove truncate(before) parameter — not needed ([24d297b](https://github.com/rotorsoft/act-root/commit/24d297b26cf364ccbd541bc911ee8a7227fb4e15))

# [@rotorsoft/act-v0.28.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.27.0...@rotorsoft/act-v0.28.0) (2026-04-12)


### Features

* **act:** add query options to load() for time-travel ([ce487b4](https://github.com/rotorsoft/act-root/commit/ce487b40be0a18ca4996a48a2ca14ade86993c0a)), closes [#565](https://github.com/rotorsoft/act-root/issues/565)

# [@rotorsoft/act-v0.27.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.26.1...@rotorsoft/act-v0.27.0) (2026-04-11)


### Features

* **act, act-pg:** add Store.reset() for projection rebuild ([66fa95a](https://github.com/rotorsoft/act-root/commit/66fa95ac63e03da4da472f14cc3776c1f09b1826)), closes [#564](https://github.com/rotorsoft/act-root/issues/564)

# [@rotorsoft/act-v0.26.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.26.0...@rotorsoft/act-v0.26.1) (2026-04-09)


### Bug Fixes

* **act:** harden framework with correctness and safety fixes ([7b6406a](https://github.com/rotorsoft/act-root/commit/7b6406aa5e7179e4d0a7bf3e91829670dd51226b))

# [@rotorsoft/act-v0.26.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.25.2...@rotorsoft/act-v0.26.0) (2026-04-08)


### Bug Fixes

* **act:** fix causation type in bench file ([dae55a8](https://github.com/rotorsoft/act-root/commit/dae55a8ab7d3f138af876dadbb011e6109dc2cf0))
* **act:** revert version bump — managed by semantic-release ([04c8bb5](https://github.com/rotorsoft/act-root/commit/04c8bb5f6d8bdfb80d29bf5b8c815c579c6442e0))


### Features

* **act:** batched projection replay for high-throughput event processing ([4157c7d](https://github.com/rotorsoft/act-root/commit/4157c7dfc49461604e2ea51e03189caf99238edc)), closes [hi#throughput](https://github.com/hi/issues/throughput) [#556](https://github.com/rotorsoft/act-root/issues/556)


### Performance Improvements

* **act:** add PostgreSQL batch projection benchmark — 20x speedup ([44a4d06](https://github.com/rotorsoft/act-root/commit/44a4d0694a14914b04591002351661c3a2df82d0))
* **act:** improve batch projection benchmark — drain-phase only measurement ([cb1fa2b](https://github.com/rotorsoft/act-root/commit/cb1fa2bffcce96c83bc926327f03157666e13c69))
* **act:** pg batch benchmark at 1K/5K/10K — consistent ~19x speedup ([4b25585](https://github.com/rotorsoft/act-root/commit/4b25585b63c472b5fd43882c4cf5d3a63fe16daf))

# [@rotorsoft/act-v0.25.2](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.25.1...@rotorsoft/act-v0.25.2) (2026-03-29)


### Bug Fixes

* **security:** sanitize SQL identifiers, escape RegExp, fix code injection vectors ([afbe25e](https://github.com/rotorsoft/act-root/commit/afbe25e5e61c75d0d245070bb6c9b79affb9fe74))

# [@rotorsoft/act-v0.25.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.25.0...@rotorsoft/act-v0.25.1) (2026-03-27)


### Bug Fixes

* **act, act-pg:** add stream_exact query option for exact stream matching ([1ed4e5b](https://github.com/rotorsoft/act-root/commit/1ed4e5bf98ac454d60ea5aa9563e5338c75e2b2d))

# [@rotorsoft/act-v0.25.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.24.1...@rotorsoft/act-v0.25.0) (2026-03-25)


### Features

* **act:** add Logger interface JSDoc cross-references ([e9772d5](https://github.com/rotorsoft/act-root/commit/e9772d54fc5e70eed9b010d97efdfe96a68d1bfb))

# [@rotorsoft/act-v0.24.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.24.0...@rotorsoft/act-v0.24.1) (2026-03-24)


### Bug Fixes

* **act:** patch merge priority for partial states and diagram projection layout ([36bb9a2](https://github.com/rotorsoft/act-root/commit/36bb9a2614d7786164b034db60d73109d98de287))

# [@rotorsoft/act-v0.24.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.23.2...@rotorsoft/act-v0.24.0) (2026-03-24)


### Features

* **act, act-diagram:** replace Dispatcher with IAct interface and fix multi-reaction layout ([806e886](https://github.com/rotorsoft/act-root/commit/806e886868c16dabf2b71662479b68ecb0ebfe11))

# [@rotorsoft/act-v0.23.2](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.23.1...@rotorsoft/act-v0.23.2) (2026-03-16)


### Bug Fixes

* clear _needs_drain on empty claim, 100% line/function coverage, realistic PG bench ([08e350a](https://github.com/rotorsoft/act-root/commit/08e350a932d7a7deb7fe5101c346831c0386858a))
* import Patch directly from act-patch instead of re-exporting ([8d2f6a5](https://github.com/rotorsoft/act-root/commit/8d2f6a5df5a040ce682635521b932a1af7ea86c1))
* remove v8 ignore comments, clean up tests for act.ts 100% line/function coverage ([54a7ba9](https://github.com/rotorsoft/act-root/commit/54a7ba98f4d8fde040e49587d096556787e83f72))
* resolve pre-existing type errors caught by CI typecheck ([5222bdd](https://github.com/rotorsoft/act-root/commit/5222bdd9a3f67712345caad6fa35bef424e03728))
* restore millis guard in lease() as input validation, add test ([7c1831e](https://github.com/rotorsoft/act-root/commit/7c1831e4418035fdd904a5b37ff79b8a8129c7b8))


### Performance Improvements

* add drain-skip benchmark (2.58x faster for non-reactive events) ([c22cb68](https://github.com/rotorsoft/act-root/commit/c22cb689a0dffcd7d6d1cd8f948c2eb0f53b838a))
* skip drain when no committed events have reactions ([765e4ea](https://github.com/rotorsoft/act-root/commit/765e4ea89226545c3c40354c4d09d98a9fdbddfa)), closes [#482](https://github.com/rotorsoft/act-root/issues/482)

# [@rotorsoft/act-v0.23.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.23.0...@rotorsoft/act-v0.23.1) (2026-03-15)


### Bug Fixes

* **act:** advance correlation checkpoint after subscribe succeeds ([ea55030](https://github.com/rotorsoft/act-root/commit/ea55030cbf4ae14da10783c26bf8aebd6e7f6908))

# [@rotorsoft/act-v0.23.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.22.0...@rotorsoft/act-v0.23.0) (2026-03-15)


### Features

* **act:** watermark-aware claim filtering ([23fcb78](https://github.com/rotorsoft/act-root/commit/23fcb7838dfd9c115d35faeb59cbf5989200028e))

# [@rotorsoft/act-v0.22.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.21.0...@rotorsoft/act-v0.22.0) (2026-03-15)


### Features

* **act:** correlation checkpoint with static resolver optimization ([2291906](https://github.com/rotorsoft/act-root/commit/2291906202aa5fdc332b7e9c96fc63fea85c8b8e))

# [@rotorsoft/act-v0.21.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.20.0...@rotorsoft/act-v0.21.0) (2026-03-15)


### Features

* **act:** replace poll/lease with claim/subscribe ([18a1444](https://github.com/rotorsoft/act-root/commit/18a1444f287046d1b1612e7f35f02f11e0a4e729))


### Performance Improvements

* **act:** add multi-worker contention benchmark ([9787cb6](https://github.com/rotorsoft/act-root/commit/9787cb6caec65787fd80f8f4aa31674ddd121a1f))

# [@rotorsoft/act-v0.20.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.19.1...@rotorsoft/act-v0.20.0) (2026-03-14)


### Features

* **act:** add Cache port with InMemoryCache LRU adapter ([561f183](https://github.com/rotorsoft/act-root/commit/561f183345c9fa36daafea98ff0601759515d67d)), closes [#453](https://github.com/rotorsoft/act-root/issues/453)
* **act:** add PostgresStore cache benchmark and fix coverage ([8f8a901](https://github.com/rotorsoft/act-root/commit/8f8a901f326b637d94de075c129dbb3bc6e0d04d))
* **act:** add snap variants to cache benchmarks ([83ae55b](https://github.com/rotorsoft/act-root/commit/83ae55ba421669453280764729c1fae87372e81b))
* **act:** always-on cache with snap timing fix ([f797233](https://github.com/rotorsoft/act-root/commit/f7972335ee507bffe75b184e599b5b6298aaeee4))

# [@rotorsoft/act-v0.19.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.19.0...@rotorsoft/act-v0.19.1) (2026-03-14)


### Bug Fixes

* **act:** use workspace:^ and order CD matrix by dependency chain ([4a5287e](https://github.com/rotorsoft/act-root/commit/4a5287eb53a038cf8e81fcc8493427f7125fd94e))

# [@rotorsoft/act-v0.19.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.18.0...@rotorsoft/act-v0.19.0) (2026-03-14)


### Features

* **act-patch:** extract shared patch utility into @rotorsoft/act-patch ([7831b4c](https://github.com/rotorsoft/act-root/commit/7831b4cc87b6fcdca4f7ac36529784e01e3fa506)), closes [#452](https://github.com/rotorsoft/act-root/issues/452)

# [@rotorsoft/act-v0.18.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.17.1...@rotorsoft/act-v0.18.0) (2026-03-13)


### Features

* replace RFC 6902 JSON Patch with domain patches ([e6b96bd](https://github.com/rotorsoft/act-root/commit/e6b96bd3d624f064d956779760f64fdd0fc3e362))

# [@rotorsoft/act-v0.17.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.17.0...@rotorsoft/act-v0.17.1) (2026-03-12)


### Bug Fixes

* **act-sse:** inline fast-json-patch to avoid CJS/ESM interop issues ([85fec69](https://github.com/rotorsoft/act-root/commit/85fec694a0d73b7bc757bb73a0737f4c440ed712))

# [@rotorsoft/act-v0.17.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.16.0...@rotorsoft/act-v0.17.0) (2026-03-02)


### Features

* **act:** add InferEvents utility type ([6d740ae](https://github.com/rotorsoft/act-root/commit/6d740ae8cea53f92ea1b4123dd0b83581ea92740))

# [@rotorsoft/act-v0.16.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.15.0...@rotorsoft/act-v0.16.0) (2026-02-22)


### Features

* **act:** add settle() for debounced correlate→drain with "settled" lifecycle event ([303cc4b](https://github.com/rotorsoft/act-root/commit/303cc4b4dc4ac7d65cf8b05077e780fac393404f))

# [@rotorsoft/act-v0.15.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.14.0...@rotorsoft/act-v0.15.0) (2026-02-21)


### Features

* **act:** add generic actor type and rename generics to TPrefix convention ([79a8ca7](https://github.com/rotorsoft/act-root/commit/79a8ca7682eec69ca33591ddecfd2a1b49fd124e))

# [@rotorsoft/act-v0.14.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.13.0...@rotorsoft/act-v0.14.0) (2026-02-20)


### Features

* **act:** streamline state builder with passthrough defaults ([fe1362f](https://github.com/rotorsoft/act-root/commit/fe1362fd912c14257fb4cfa1e765d0c85c5eb410))

# [@rotorsoft/act-v0.13.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.12.2...@rotorsoft/act-v0.13.0) (2026-02-18)


### Features

* rename builder methods to improve typings ([a22dd89](https://github.com/rotorsoft/act-root/commit/a22dd8969b52525fa340a9d4d35b4a679fdb2242))

# [@rotorsoft/act-v0.12.2](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.12.1...@rotorsoft/act-v0.12.2) (2026-02-18)


### Bug Fixes

* **act:** fix strict type accumulation in all builders ([a2f2bed](https://github.com/rotorsoft/act-root/commit/a2f2bed9cc2770db8905214b32edd6e5ac112c8e)), closes [#413](https://github.com/rotorsoft/act-root/issues/413)

# [@rotorsoft/act-v0.12.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.12.0...@rotorsoft/act-v0.12.1) (2026-02-18)


### Bug Fixes

* **act:** fix strict typings in builders — slice with projections type constraints ([06ee460](https://github.com/rotorsoft/act-root/commit/06ee460be8d508d3875ac4951a5277771cee1a40)), closes [#411](https://github.com/rotorsoft/act-root/issues/411)

# [@rotorsoft/act-v0.12.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.11.1...@rotorsoft/act-v0.12.0) (2026-02-18)


### Features

* **act:** support adding projections to slices for encapsulated feature composition ([5ed605f](https://github.com/rotorsoft/act-root/commit/5ed605f8a085f7374a0b47e6c3b69ba9956bb0e8)), closes [#409](https://github.com/rotorsoft/act-root/issues/409)

# [@rotorsoft/act-v0.11.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.11.0...@rotorsoft/act-v0.11.1) (2026-02-14)


### Bug Fixes

* **deps:** update dependency pino to ^10.3.1 ([dd58715](https://github.com/rotorsoft/act-root/commit/dd58715487e1b59ac27edcb515d60c418d338469))

# [@rotorsoft/act-v0.11.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.10.0...@rotorsoft/act-v0.11.0) (2026-02-13)


### Features

* **act:** replace state("Name", schema) with state({ Name: schema }) record shorthand ([db9a3f2](https://github.com/rotorsoft/act-root/commit/db9a3f24b661c784496d8a51c0e5176b453a6423)), closes [#390](https://github.com/rotorsoft/act-root/issues/390)

# [@rotorsoft/act-v0.10.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.9.0...@rotorsoft/act-v0.10.0) (2026-02-13)


### Features

* **act:** add projection builder and extract shared wolfdesk schemas ([a0a2712](https://github.com/rotorsoft/act-root/commit/a0a2712293e76a23641b1c688662d98762bbf9cb)), closes [#386](https://github.com/rotorsoft/act-root/issues/386)

# [@rotorsoft/act-v0.9.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.8.0...@rotorsoft/act-v0.9.0) (2026-02-13)


### Bug Fixes

* **act:** remove any casts that break type safety in builders ([6ececee](https://github.com/rotorsoft/act-root/commit/6ececeeb479b595bd1f66d2bf99f40254e0aa187))


### Features

* **act:** add slice builder to compose partial states with reactions ([f99d8ab](https://github.com/rotorsoft/act-root/commit/f99d8abc2d6b6b4b567c694d1549782bf782f43d)), closes [#382](https://github.com/rotorsoft/act-root/issues/382)
* **act:** self-contained slices with end-to-end typed dispatch ([8f399a2](https://github.com/rotorsoft/act-root/commit/8f399a2378d10328b26444251ea0b8e4b33ac137))

# [@rotorsoft/act-v0.8.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.7.0...@rotorsoft/act-v0.8.0) (2026-02-11)


### Bug Fixes

* partial state schemas ([f13cb53](https://github.com/rotorsoft/act-root/commit/f13cb53db258de6a92c3c891901f58bef76df483))
* test coverage and autocompletion issues ([c3cceee](https://github.com/rotorsoft/act-root/commit/c3cceee18fd18d841c256d878a87788945867fe0))


### Features

* **act:** support loading merged state by name ([ec29a46](https://github.com/rotorsoft/act-root/commit/ec29a460b6ca6adb355b51efa94a89ade5595876)), closes [#378](https://github.com/rotorsoft/act-root/issues/378)

# [@rotorsoft/act-v0.7.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-v0.6.33...@rotorsoft/act-v0.7.0) (2026-02-11)


### Features

* support vertical slices by allowing partial states and builders ([458107a](https://github.com/rotorsoft/act-root/commit/458107aceb0e8a942c8ffb62d157a198507b2b6e))
