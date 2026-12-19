# The envelope, measured

The scaling recipes describe an envelope of safe operation; this page is the envelope with numbers on it. Every figure is from `act-pg` against real Postgres — per the repo's benchmarking rule, InMemory numbers never appear here.

Reproduce on your own hardware:

```bash
docker compose up -d           # repo root — Postgres on :5431 (and :5432 for the split arm)
pnpm build

# Scenarios A and B — commits, cold start, rebuild
bash performance/act-performance/evidence/run.sh           # 1M tier
TIER=10M bash performance/act-performance/evidence/run.sh  # 10M tier

# Scenario C — reactions
LOG_LEVEL=error node libs/act-pg/scripts/correlate-workers.bench.mjs
LOG_LEVEL=error WORKERS=1,4,8,16 node libs/act-pg/scripts/hybrid-split.bench.mjs

# Scenario D — cells
LOG_LEVEL=error npx tsx recipes/scaling/cells/examples/cells-cost.ts
```

On a GitHub runner, run the **Envelope** workflow (`.github/workflows/envelope.yml`) from the Actions tab: the same scripts, 1M tier. Keep logging at `error` (`run.sh` and the workflow do): trace logging writes a line per commit and slowed the commit numbers by 3-10% on the laptop and by half on the runner.

## Reference hardware

| | Laptop, 2026-11 | GitHub runner, 2026-11 | Laptop, 2026-07/08 |
|---|---|---|---|
| Machine | Apple M3 Pro, 12 cores, 36 GB | AMD EPYC 9V74, 4 cores, 15 GB (`ubuntu-latest`) | Apple M3 Pro, 36 GB |
| Postgres | 18.6 (aarch64, dockerized, repo defaults) | 18.7 (x86_64, service container, defaults) | 17.5 (aarch64, dockerized, repo defaults) |
| Store | master at 2026-11-29 (`act-pg` 2.1.5) | the same | `@rotorsoft/act-pg` 1.11 |

The two 2026-11 columns are single runs: read differences under about 10% as noise. The runner has a third of the laptop's cores, so whatever runs many things at once (32 commits in flight, 8+ workers) lands at about 40% of the laptop's rate there; one stream at a time and cold loads stay close.

Scenarios A and B run in a single process. Scenario C runs workers as separate OS processes with cross-process wakeups enabled, because correlation only happens in a worker that has been woken — several Acts inside one process with wakeups off leaves all but one of them idle, which understates the cost of the thing being measured.

Numbers are indicative, not promises: a tuned server-class Postgres with fast NVMe will beat a dockerized laptop database; a busy shared instance will not. That is why `run.sh` exists.

## Scenario A — sustained commit throughput

Through the real path: `app.do` → validate → load → emit → commit with the optimistic-concurrency guard. 20,000 commits each shape.

| Shape | Laptop, 2026-11 | Runner, 2026-11 | Laptop, 2026-07 | Why |
|---|---|---|---|---|
| One hot aggregate, sequential | **755 events/s** | 673 events/s | ~800 events/s | The serialized floor: every commit loads state and extends the same version chain. This is a per-stream ceiling, not a system ceiling. |
| 1,000 streams, 32 in flight | **4,769 events/s** | 1,919 events/s | ~5,200 events/s | The shape horizontal scale takes. One process, one connection pool — more workers add more of this (see [split-stores](scaling/split-stores/README.md) when one store saturates). |

The roughly 6× spread is the concurrency model working as designed: streams are the unit of serialization, so throughput scales with *stream* parallelism, not process parallelism. If your system funnels all writes through one aggregate, that aggregate is your ceiling — restructure the boundaries before reaching for infrastructure ([concurrency model](../docs/docs/architecture/concurrency-model.md)).

## Scenario B — cold start and rebuild

Store seeded to size with one giant aggregate (`hot-1`) plus 5k-event tenant streams.

| Measurement | 1M store, laptop 2026-11 | 1M store, runner 2026-11 | 1M store, laptop 2026-07 | 10M store (1M-event aggregate), laptop 2026-07 |
|---|---|---|---|---|
| Cold-start load, no snapshot | **0.28 s** | 0.35 s | 0.56 s | 7.1 s |
| Cold-start load, with snapshot | **1 ms** (279×) | 1 ms (355×) | 1 ms (557×) | 7 ms (988×) |
| Projection rebuild (batched fold, full store) | **4.1 s** (~245k events/s) | 6.3 s (~159k events/s) | 3.3 s (~300k events/s) | 33.5 s (~300k events/s) |

The 1M store holds a 100k-event aggregate. The 10M tier was not re-measured. Since the work marks, a drain takes only work correlation has marked, so today's rebuild also reads the log once to mark it; the 2026-07 rebuild didn't have that step.

The cliffs, and the recipe for each:

- **Cold start grows linearly with aggregate length.** About 0.3 s per 100k events replayed on today's laptop (0.5 s in 2026-07). The in-process cache hides this after the first load, but every fresh process pays it once per hot stream. At 100k+ events per aggregate, turn on snapshots — the load drops to milliseconds because replay resumes from the latest `__snapshot__` event ([cache-and-snapshots](../docs/docs/architecture/cache-and-snapshots.md)).
- **A stream that grows without bound will eventually not fit the snapshot cadence.** That is the close-the-books signal, not a snapshot-tuning signal ([close-the-books](scaling/close-the-books/README.md)).
- **Projection rebuild is a batched fold, and ~245k events/s means a 10M-event store rebuilds in about 40 seconds** (extrapolated; the 10M tier measured 33.5 s in 2026-07) — rebuild-from-zero is a routine operation at this scale, not an outage. Budget rebuild time when your store approaches 100M+, or archive the cold tier first ([archival](scaling/archival/README.md)).
- **Seeding is not the framework's job.** The fixture seeder writes at Postgres speed (1M rows in ~8 s on today's laptop, 14 s on the runner, 10M in ~70 s in 2026-07, via `generate_series`) precisely because pushing bulk history through `app.do` would take hours — bulk imports belong in SQL, framework commits are for live traffic.

## Scenario C — reactions

The question this page could not answer until now: how much *reaction* traffic does the framework carry, and what happens when you add workers?

Reactions happen in two stages, and they behave differently enough to measure apart.

**Finding the work.** Something has to read new events and note which reactions care about them. **Doing the work.** A worker picks up one of those notes, reads the events, runs your handler, and records that it finished.

Finding is cheap and shared. Doing is the part that scales with workers.

### Reactions keep up with writes

The whole path, through a real app: save an event, notice it, pick it up, run the handler, mark it done. Workers are separate processes, so they behave like a real deployment ([`correlate-workers.bench.mjs`](../libs/act-pg/scripts/correlate-workers.bench.mjs)). Today the bench writes at a steady 20 commits a second to 500 streams for 20 seconds, with cross-process wakeups on; in 2026-08 it wrote flat out to 2,000 streams:

| workers | laptop 2026-11: committed / handled | runner 2026-11: committed / handled | laptop 2026-08: committed / handled |
|---|---|---|---|
| 1 | 395 / **395** | 409 / **409** | 10,634 / **10,634** |
| 2 | 397 / **397** | 409 / **409** | 10,050 / **10,050** |
| 4 | 403 / **403** | 410 / **410** | 8,880 / **8,880** |
| 8 | 404 / **404** | 410 / **410** | — |

**Every event was handled, at every worker count, in every run.** Nothing queued up.

In 2026-08 what ran out first was the writer, one process saving events one after another, about 500 a second, and the reaction side never fell behind it. At today's steady rate the table shows the same thing at lower load; the next table is the capacity number.

**So if you save a few hundred events a second, reactions aren't your limit.** The next table is for when they might be.

### Picking up work scales to about four workers

The doing half on its own, pushed as hard as it will go ([`hybrid-split.bench.mjs`](../libs/act-pg/scripts/hybrid-split.bench.mjs)), with 20,000 reactions registered:

| workers | laptop 2026-11: median pickup / picked up per second | runner 2026-11 | laptop 2026-08 |
|---|---|---|---|
| 1 | 1.90 ms / 3,011 | 4.10 ms / 1,435 | 2.09 ms / 2,577 |
| 4 | 2.31 ms / **5,700** | 5.99 ms / **2,102** | 2.47 ms / **5,107** |
| 8 | 2.88 ms / 5,493 | 9.27 ms / 1,576 | 3.03 ms / 5,091 |
| 16 | 4.63 ms / 3,456 | 15.61 ms / 880 | 4.31 ms / 3,716 |

On the laptop, throughput roughly doubles from one worker to four, then flattens; past eight it gets *worse*: workers spend more time competing with each other than working. On the 4-core runner it peaks at four and drops from eight. **Four to eight workers per database is the useful range** on the laptop; on a 4-core machine, four.

The other half of the picture is that this speed **doesn't change as you add reactions** (measured 2026-08). Picking up work takes about 1.5 ms whether the system has a thousand registered reactions or a hundred thousand, because a worker checks a small table rather than searching the event history ([#1488](https://github.com/Rotorsoft/act-root/issues/1488)). It used to take 180 ms at a hundred thousand.

### Finding work costs the same no matter how many workers you run

Every worker used to read the whole event log for itself. With four workers that meant reading everything four times and writing the same notes four times — the cost of *finding* work grew with the number of workers doing it, which is backwards. Since [#1532](https://github.com/Rotorsoft/act-root/issues/1532), one worker reads on behalf of the rest (the same on today's laptop and runner):

| workers | times each event is read | times each note is written |
|---|---|---|
| 1 | 1.00 | 1.00 |
| 2 | 1.00 (was 2.00) | 1.00 (was 2.00) |
| 4 | 1.00 (was 4.00) | 1.00 (was 4.00) |
| 8 | 1.00 (was 8.00) | 1.00 (was 8.00) |

This buys headroom, not speed. Adding workers no longer quietly costs extra database capacity just to keep looking.

**What you give up:** finding work is no longer something every worker does independently, so it is no longer immune to one worker dying. One worker holds a short claim on the job; if it dies, nobody looks for new work until that claim lapses — a few seconds, after which another worker takes over on its own. Nothing is lost, but reactions pause for that gap.

### What actually limits a reaction-heavy system

- **Reactions aimed at the same stream run one at a time**, exactly as writes to the same stream do. If everything funnels through one target, that target is your ceiling — no number of workers changes it.
- **Marking work done wears an index.** Only about 38% of those updates take the database's cheap path, so heavy reaction traffic makes one index grow. This is housekeeping, not a wall: leftover rows and table size stay flat, and a periodic rebuild reclaims the space ([production checklist](../docs/docs/guides/production-checklist.md)).
- **Permanently closed streams leave a small row behind**, one each. They are never picked up again, and there are about as many as the closing markers that also stay forever.

## Scenario D — cells

Many customers on a few named stores of one database ([the recipe](scaling/cells/README.md)). Each tenant starts with 200 invoices, and every machine is a process that serves all the cells ([`cells-cost.ts`](scaling/cells/examples/cells-cost.ts)). The bench first keeps 32 commits in flight for 10 seconds, over all machines, then commits about 100 a second to measure how long a reaction takes to start.

Measured on a GitHub runner in 2026-12: Intel Xeon 6975P-C, 4 cores, 15 GB, Postgres 19.0 as a service container with its defaults, `act-pg` 2.10. A single run.

| Cells | Machines | Tenants | Commits/s | Reactions caught up in | Reaction delay p50 / p95 | Connections |
|---|---|---|---|---|---|---|
| 1 | 1 | 1,000 | 1,538 | 3.2 s | 12 / 18 ms | 11 |
| 1 | 3 | 1,000 | 988 | 0.1 s | 15 / 19 ms | 33 |
| 4 | 1 | 1,000 | 1,443 | 0.7 s | 15 / 22 ms | 14 |
| 4 | 3 | 1,000 | 823 | 0.1 s | 19 / 25 ms | 42 |
| 16 | 1 | 1,000 | 1,091 | 0.2 s | 15 / 35 ms | 26 |
| 16 | 3 | 1,000 | 491 | 0.2 s | 20 / 24 ms | 78 |
| 1 | 3 | 100 | 1,036 | 0.1 s | 14 / 18 ms | 33 |
| 1 | 3 | 5,000 | 988 | 0.4 s | 18 / 22 ms | 33 |

- **Tenants cost almost nothing.** From 100 to 5,000 in one cell, commits fell by 5%, which one run can't tell from noise.
- **Cells cost something.** On one machine, 4 cells handled 6% fewer commits than one, and 16 cells 29% fewer.
- **Connections are machines × pool size.** The bench gives each machine 10, plus one per cell to listen on.
- **Don't read the machine rows as scaling.** The machines, the load and Postgres share the runner's few cores, so three machines compete where separate servers would not.

## What is deliberately not here

- **Where reactions actually stop keeping up.** Scenario C shows them keeping pace with one writer, not the point where they can't. Finding that needs a writer fast enough to build a queue, which none of these scripts produce. The "picked up per second" column is the closest stand-in.
- **What your handlers cost.** Every handler in these runs does nothing at all. Real ones make HTTP calls and write to databases, and that will dominate everything on this page. Measure your own.
- **The 50M tier** — the audience today is small/medium systems; the linear trends above extrapolate, and `run.sh` accepts your own numbers when you need certainty.
- **Micro-benchmarks** — per-optimization before/after history lives in `libs/act/PERFORMANCE.md` and `libs/act-pg/PERFORMANCE.md`.
