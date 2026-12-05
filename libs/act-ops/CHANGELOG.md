# [@rotorsoft/act-ops-v0.3.0](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-ops-v0.2.14...@rotorsoft/act-ops-v0.3.0) (2026-12-05)


### Features

* **act-tck:** competing-workers suite, plus idempotency and broker kits ([#2706](https://github.com/Rotorsoft/act-root/issues/2706)) ([397d502](https://github.com/Rotorsoft/act-root/commit/397d502186bf60711ebab05916d9536ecdf58357))

# [@rotorsoft/act-ops-v0.2.14](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-ops-v0.2.13...@rotorsoft/act-ops-v0.2.14) (2026-11-15)

# [@rotorsoft/act-ops-v0.2.13](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-ops-v0.2.12...@rotorsoft/act-ops-v0.2.13) (2026-11-13)


### Bug Fixes

* **act-ops:** refuse a ttlMs or maxEntries that would turn dedup off ([#2486](https://github.com/Rotorsoft/act-root/issues/2486)) ([a185d7d](https://github.com/Rotorsoft/act-root/commit/a185d7def14b8a2035f1148089c4117ee7145994))

# [@rotorsoft/act-ops-v0.2.12](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-ops-v0.2.11...@rotorsoft/act-ops-v0.2.12) (2026-11-07)


### Bug Fixes

* **act:** fix what the 2.0 release audit found ([#2336](https://github.com/Rotorsoft/act-root/issues/2336)) ([6f09d48](https://github.com/Rotorsoft/act-root/commit/6f09d48d2632acad48d1e5edda1f22d72c98242f))

# [@rotorsoft/act-ops-v0.2.11](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-ops-v0.2.10...@rotorsoft/act-ops-v0.2.11) (2026-10-26)


### Bug Fixes

* **deps:** update non-major dependencies ([#2148](https://github.com/Rotorsoft/act-root/issues/2148)) ([29b98cf](https://github.com/Rotorsoft/act-root/commit/29b98cfb7b4363073f94d2511100dc8592790006))

# [@rotorsoft/act-ops-v0.2.10](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-ops-v0.2.9...@rotorsoft/act-ops-v0.2.10) (2026-10-04)


### Bug Fixes

* **act-http:** answer an in-flight duplicate with a retryable 503, not 204 ([#1726](https://github.com/Rotorsoft/act-root/issues/1726)) ([3a3526e](https://github.com/Rotorsoft/act-root/commit/3a3526ec2611e5322dba94a67411b42a68535c6f)), closes [#1700](https://github.com/Rotorsoft/act-root/issues/1700)
* **act-ops:** refuse to size a dedup window for a sender that never stops ([#1725](https://github.com/Rotorsoft/act-root/issues/1725)) ([cc2ebe6](https://github.com/Rotorsoft/act-root/commit/cc2ebe685a127e8b2d6ea19ce392c562bc8d697a)), closes [#1708](https://github.com/Rotorsoft/act-root/issues/1708)

# [@rotorsoft/act-ops-v0.2.9](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-ops-v0.2.8...@rotorsoft/act-ops-v0.2.9) (2026-09-29)


### Bug Fixes

* **ci:** unblock stryker's dry run and pause the weekly mutation schedule ([#1694](https://github.com/Rotorsoft/act-root/issues/1694)) ([0428960](https://github.com/Rotorsoft/act-root/commit/04289609f81bc2046ec4aea68cdbeaacb777d5b7)), closes [#1693](https://github.com/Rotorsoft/act-root/issues/1693)

# [@rotorsoft/act-ops-v0.2.8](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-ops-v0.2.7...@rotorsoft/act-ops-v0.2.8) (2026-09-28)


### Bug Fixes

* **deps:** update non-major dependencies ([#1687](https://github.com/Rotorsoft/act-root/issues/1687)) ([98850f6](https://github.com/Rotorsoft/act-root/commit/98850f629d25a2cd91afafb30db8ef7e3bf5ba4c))

# [@rotorsoft/act-ops-v0.2.7](https://github.com/Rotorsoft/act-root/compare/@rotorsoft/act-ops-v0.2.6...@rotorsoft/act-ops-v0.2.7) (2026-08-18)


### Bug Fixes

* **act:** match GitHub's owner casing in repository.url ([a719f54](https://github.com/Rotorsoft/act-root/commit/a719f548acb22cd303a229a4c4dafbf8f8e4f5b7))

# [@rotorsoft/act-ops-v0.2.6](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-ops-v0.2.5...@rotorsoft/act-ops-v0.2.6) (2026-08-03)


### Bug Fixes

* **deps:** update non-major dependencies ([f3b63d9](https://github.com/rotorsoft/act-root/commit/f3b63d98d9b9e262765700c503d55eec28c290cd))

# [@rotorsoft/act-ops-v0.2.5](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-ops-v0.2.4...@rotorsoft/act-ops-v0.2.5) (2026-07-30)


### Bug Fixes

* **act-ops:** protect committed keys and gc on commit/release ([7d9fe58](https://github.com/rotorsoft/act-root/commit/7d9fe58d0700998d756de947a3a6682e7d332882)), closes [#1335](https://github.com/rotorsoft/act-root/issues/1335) [#1336](https://github.com/rotorsoft/act-root/issues/1336) [#1335](https://github.com/rotorsoft/act-root/issues/1335) [#1336](https://github.com/rotorsoft/act-root/issues/1336)

# [@rotorsoft/act-ops-v0.2.4](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-ops-v0.2.3...@rotorsoft/act-ops-v0.2.4) (2026-07-17)


### Bug Fixes

* **act-ops:** move idempotency keys to tail on touch so commit can't corrupt gc/eviction ([#1268](https://github.com/rotorsoft/act-root/issues/1268)) ([5c08f11](https://github.com/rotorsoft/act-root/commit/5c08f11b6583292c70b4239a2d55e2541d3bffa9))

# [@rotorsoft/act-ops-v0.2.3](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-ops-v0.2.2...@rotorsoft/act-ops-v0.2.3) (2026-07-11)


### Bug Fixes

* **act-http:** commit receiver idempotency key on success, not on claim ([9badb1a](https://github.com/rotorsoft/act-root/commit/9badb1afdce72fb4813178fb2ea7e110057a2460)), closes [#1193](https://github.com/rotorsoft/act-root/issues/1193)

# [@rotorsoft/act-ops-v0.2.2](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-ops-v0.2.1...@rotorsoft/act-ops-v0.2.2) (2026-06-29)


### Bug Fixes

* **deps:** update non-major dependencies ([#1098](https://github.com/rotorsoft/act-root/issues/1098)) ([1d9d491](https://github.com/rotorsoft/act-root/commit/1d9d49111f86d74d79078355bb3f756ccc730e73))

# [@rotorsoft/act-ops-v0.2.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-ops-v0.2.0...@rotorsoft/act-ops-v0.2.1) (2026-06-07)

# [@rotorsoft/act-ops-v0.2.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-ops-v0.1.0...@rotorsoft/act-ops-v0.2.0) (2026-05-31)


### Features

* **act-ops, act-http:** high-level WebhookReceiver port + Hono-based adapter ([49d4799](https://github.com/rotorsoft/act-root/commit/49d479990f5f377f8c9a47254746ea356f01bdba)), closes [hi#level](https://github.com/hi/issues/level) [hi#level](https://github.com/hi/issues/level) [Hi#level](https://github.com/Hi/issues/level) [hi#level](https://github.com/hi/issues/level) [hi#level](https://github.com/hi/issues/level) [#742](https://github.com/rotorsoft/act-root/issues/742) [#743](https://github.com/rotorsoft/act-root/issues/743) [#744](https://github.com/rotorsoft/act-root/issues/744) [hi#level](https://github.com/hi/issues/level)

# [@rotorsoft/act-ops-v0.1.0](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-ops-v0.0.1...@rotorsoft/act-ops-v0.1.0) (2026-05-31)


### Features

* **act-ops:** add retryProfile option to InMemoryIdempotencyStore ([324de84](https://github.com/rotorsoft/act-root/commit/324de84dbaa8c8da47de318ac951690ca9069573))

# [@rotorsoft/act-ops-v0.0.1](https://github.com/rotorsoft/act-root/compare/@rotorsoft/act-ops-v0.0.0...@rotorsoft/act-ops-v0.0.1) (2026-05-31)

# Changelog
