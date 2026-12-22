---
name: debug_wave
description: Runs an adversarial bug-hunting "wave" over the Act framework and its adapters — fans out several parallel hunter agents across distinct lenses, each proving findings red-first with a control, then independently re-verifies survivors and files them as tickets. Use when the user says "run a wave", "run another wave", "resume the hunters", "hunt for bugs", "debug wave", or asks to sweep the codebase for latent defects.
---

# Debug Wave

A wave is a fan-out of independent **hunter** agents, each scanning one *lens* of the codebase for a real, previously-unknown defect, followed by a **main-loop verification-and-triage pass** that reproduces every survivor and files it as a ticket. The whole point is to find bugs the test suite is green over — divergences and contract violations that ship because no test exercises the exact composition that exposes them.

**Reference, read by the main agent only:** [invariants.md](invariants.md) holds the standing domain facts and the mechanics that have cost waves time (≤ 150 lines and 20 KB). [bug-log.md](bug-log.md) is the live record: the yield table, the regression anchors, the false positives, a one-line index of old waves and the last three waves in full (≤ 40 KB). Both tag every line by subsystem so one `grep` pulls out a lens's entries. `archive/` holds the old waves and the long form of each entry; nothing reads it unless a brief names a past ticket.

**The main agent orchestrates.** It reads the record, picks the lenses, writes each hunter's brief, checks what comes back, and is the only one that writes to the record. A hunter never reads `bug-log.md` or `invariants.md`: its brief carries the excerpts it needs.

The wave earns its cost by being adversarial and disciplined, not by being large. A finding is worthless unless it survives two gates: a **red test with a control**, and the **domain model**. Most of this skill is those two gates.

## When to run one

The user drives cadence. They will say "run a wave" or "run another wave" — that is the trigger. A wave is expensive (several agents, each burning real tokens over minutes), so never start one unprompted. Between waves the user reviews findings, merges fixes, and decides when to sweep again.

## The shape of a wave

1. **Sync and scope.** Make sure the working tree is on an up-to-date `master` (or the branch under test) and clean. Read `invariants.md` and `bug-log.md`, then pick the lenses (below): favor dimensions not swept in recent waves, and skip ground the log already ruled out.
2. **Write one brief per hunter.** A brief is self-contained and never says "read X.md". It holds, in order:
   - the hunter contract below, pasted whole;
   - the lens: what to hunt, where, and what earlier waves already covered;
   - the lens's past entries, pulled with a `grep` on its tags (for example `grep -E '^- (\[[a-z-]+\])*\[(drain|correlate)\]' bug-log.md`) plus any matching "Ruled out" lines from the last three waves;
   - every `[all]` line of `invariants.md` and the lines tagged for the lens (`grep -E '^- (\[[a-z-]+\])*\[(all|drain)\]' invariants.md`);
   - its report file, `<scratchpad>/wave-<n>/<lens>.md`, and the summary shape below.
3. **Fan out hunters.** Launch several general-purpose `Agent`s in parallel (one message, multiple tool calls), one per lens, with `model: "sonnet"` (see "Hunter model" below). Three to five is the usual size; scale to what the user asked for ("quick pass" → 2-3, "thorough" / "another wave" → 4-5).
4. **Collect as they finish.** Hunters run in the background and notify on completion. Don't block the user: relay each result as it lands. A summary that comes back cut off is read from the hunter's report file. A hunter stopped by a usage limit is resumed with `SendMessage`, not started again.
5. **Verify survivors yourself.** For every CONFIRMED finding, **independently reproduce it in the main loop** before you believe it. Hunters are fallible and their red claims are not evidence on their own (the #1254 lesson). Reproduce the higher-severity ones at minimum; trust a hunter's low-severity finding only when its control is a clean cross-adapter A/B.
6. **Sweep and triage.** Delete any probe files hunters left behind (they sometimes write into `libs/*/test` against instructions). Confirm the tree is clean. Consolidate into a severity-ranked report.
7. **File, then fix.** File each confirmed bug as a ticket (structure below), then close the hunters. No ticket is left without a fix PR: fix each one (or several related ones) in a PR that proves it red before and green after, for the user to review and merge. Where a ticket holds a design choice, take the recommended option and say so in the PR so the user can redirect it in review.

## Lens catalog

Every lens hunts with the five kinds of evidence that have found real bugs. A candidate that fits none of them rarely survives:

1. **The doc says X, the code does Y**, both lines cited (#2621's heartbeat, #2628's stale SSE docs).
2. **An option accepted but never read on some path, or a value that does nothing** (`heartbeatMs` on tRPC, `streamLimit: 0` #2624, `maxPending` #2627).
3. **The sibling of a recent fix**: one path fixed, its twin not (#2640 after #2531, #2643, #2626).
4. **A contract row whose cited test can't fail**: break the behavior and watch the test pass (#2625).
5. **The real setup at a realistic scale**: a real HTTP client that batches (#2645), many streams sharing one table (#2659). A performance claim is tested on that shape, never on one stream alone in a table.

Each hunter owns one lens so their searches don't overlap. Lenses that have paid off:

- **Store adapter divergence** — where InMemory, PostgresStore, and SqliteStore disagree on a `Store` method the store-TCK doesn't fully exercise. The control is trivial: run the same sequence against two adapters and assert they agree, which makes this the lowest-false-positive lens in the wave. Note what is already covered, so a hunter doesn't re-sweep it: the wave-21 differential TCK closed the mutator-return / `StreamPosition` / `deferred_at` gap, and added a 27-case `query` matrix and a 112-case `query_stats` matrix; wave 24 proved `query` edge inputs and the `maxEventId` anchor clean. The productive ground now is **parameter combinations** (`created_before` + `with_snaps` + `limit` + `backward` + stream filters together), **duplicate/overlapping entries in one batch call** (which is where #1672 came from), and **preconditions a SQL `WHERE` enforces that InMemory forgets** (#1263's shape).
- **Cache / snapshot / `with_snaps` resume + untested behavior-contract claims** — the `with_snaps` resume floor, snapshot boundaries, time-travel (`asOf`). Cross-check `docs/docs/architecture/behavior-contracts.md`: for each documented runtime guarantee, does a test actually fail if it stops holding? A claim with no guard is a prime hunting ground. (This lens found the #1261 time-travel bug.)
- **Orchestrator correctness** — correlate/drain/settle/close-cycle: priority+lane merges, backoff, blocked-stream recovery, retry accounting, watermark math. High-value but the highest false-positive risk — this is where #1254 died and #1255/#1262 were real. Demand extra rigor here.
- **Close-cycle / fairness / concurrency** — windowed-close prune boundaries, the fairness reserve slice math, competing-consumer SKIP LOCKED. Hand-enumerate the math before suspecting the code.

These aren't exhaustive. When the obvious lenses are swept out, invent new ones (error-path fault injection, config-validation edges, versioned-event deprecation, cross-package contract seams like act-ops / act-http receivers). A lens is good when one search angle is blind to what the others would find.

## The hunter contract (put this in every hunter prompt)

Specialize the lens, but every hunter carries the same discipline:

**Proof-first (mandatory).** No finding ships on reasoning alone. Write a throwaway spec that is RED on the suspected bug and GREEN on a control — another adapter, or the documented contract. Run it. A hypothesis you can't turn red is not a finding.

**Survive the domain model (mandatory).** Before declaring a bug, rule out "correct by design." Check it against the invariants and past entries pasted into your brief, then read the relevant `docs/docs/architecture/*.md` and the method's doc-comment to confirm which behavior is the *contract*. Don't open `bug-log.md` or `invariants.md`; open `.claude/skills/debug_wave/archive/` only for a past ticket your brief names. A red test that contradicts a load-bearing invariant is a bug in the test, not the code — that is the #1254 lesson. After writing the red test, **run the existing suite for that subsystem** and confirm the implied fix wouldn't break it. A proven-red behavior is not a bug until the fix survives the full suite and the invariants.

**Quote the contract (mandatory).** A finding quotes the whole doc paragraph and the function's doc comment its expectation rests on. If any sentence there gives the job to another mechanism, it isn't a finding: #2652 expected a lane's `cycleMs` to find another process's writes, which the same paragraph gives to `start_correlations` and notify.

**Prove the premise (mandatory).** The probe asserts that its setup happened (the lease is held, the work is marked, the race window was hit) in the red case and in the control. A control that fails is investigated before anything is concluded: twice in one week a failing control came from the probe, not the code.

**Practical bar first.** Before ranking, say what a normal app does to hit it and what its user sees. A contrived combination is below the bar, whatever the diff.

**Mechanics.**
- Give every test its own store (`sandbox`, or a fresh adapter per test): tests in one file share the default InMemory store, and a control that sees another test's events fails for the wrong reason.
- Run a probe twice before trusting it, and loop over cases one line per case (zsh doesn't split `$var` into words).
- A stall is a proof only on a path that waits on a timer or I/O: a busy loop shifts every timer alike, and in-memory work finishes in microtasks before any fires.
- Postgres runs on port **5431** (`docker ps` → `act-pg`); copy the connection helper from an existing `libs/act-pg/test/*.spec.ts`.
- Vitest only discovers specs **inside the project tree** — a probe under `/tmp` or the scratchpad is silently ignored (`No test files found`). Write probes into the package's `test/` dir with a clearly disposable name (e.g. `_probe_<lens>.spec.ts`), run, then **delete**.
- Use `fixture(builder)` / `sandbox(builder)` from `@rotorsoft/act/test` for orchestrator probes; prefer explicit `await app.correlate(); await app.drain();` over `settle()` for deterministic cycle counts.
- Do **not** edit anything under `libs/*/src` or `libs/*/test` (the real files). Only throwaway probes, which you delete. Leave the tree clean.

**Report format.** Write your working notes and the full report to the report file your brief names, as you go, so nothing is lost if you're stopped. Your final message is a summary of at most about 40 lines in this shape, and the file has the detail:

```
LENS: <lens>
REPORT: <report file>
CONFIRMED: <n>
- <title> | <evidence kind 1-5> | <file:line> | <severity> | red: <which side failed>
REJECTED: <n>
- <candidate> | <why it died, in one line>
```

In the report file, for each CONFIRMED bug: a one-line title, which of the five evidence kinds it is, the quoted contract, `file:line` of the root cause, the failure scenario (inputs → wrong output vs the control's correct output), the red-test verdict (which side failed, the assertion diff), a one-line fix direction, and — for orchestrator findings — an explicit sentence on how it survives the monotonic-id / convergence model. Rank by severity. If nothing survives, say **"NO CONFIRMED BUGS"** and list the candidates ruled out and why. Ruling everything out is a good outcome — never manufacture a bug to have something to report.

## The main-loop verification pass

When a hunter reports a confirmed bug, **do not relay it as fact until you've reproduced it yourself.** Write your own minimal red test in-tree, run it, delete it. Read the trigger path to confirm reachability (e.g. for #1261, that `event-sourcing.ts` actually passes `with_snaps: true` alongside the time bound). Only findings you personally turned red go into tickets as "reproduced."

Then sweep: `git status --short` should be clean; remove any `_probe`/`hunt`-named files or temp dirs the hunters left. Confirm the scratchpad note of stray files matches what you delete.

## Ticket structure (the wave's deliverable)

File each confirmed bug with `gh issue create`, assigned to `rotorsoft`, labeled `bug` + a `priority:*` + an `area:*`, mirroring #1257/#1258/#1261-#1263. Body sections, in order:

- **Defect** — the root cause with `file:line` for every adapter/site affected.
- **Failure scenario** — concrete inputs → wrong output vs. correct output.
- **Proof (red)** — the assertion that fails, and a note that it was reproduced independently.
- **Contract violated** (when applicable) — the doc/behavior-contracts row it breaks.
- **Fix direction** — the minimal fix. When the fix is a genuine design decision (like #1262's persist-vs-surgical-vs-lease options), lay out the alternatives with trade-offs rather than presupposing one — that respects the "propose, don't over-engineer" rule.

Severity grading: silently returns wrong data → **high**; conditional or recoverable degradation → **medium**; dev/test-only or reachable only via unusual direct calls → **low**.

## Closing a wave

After filing, append to [bug-log.md](bug-log.md) (the main agent only; hunters never write to it): the wave's entry, in the shape of the last three, with each new confirmed bug (as a pattern for future waves to check regressions against) and each new "correct by design" fact a hunter should not re-flag. If the wave established something that applies to *every* lens — a domain fact, or a rule about how to hunt — add that line to [invariants.md](invariants.md) instead, tagged, and keep it short. Then keep both files within their limits: fold the oldest full wave into `archive/` (a dated file, or append to the latest one), leaving its one line in the wave index, and when `invariants.md` would pass 150 lines or 20 KB, merge or reword lines to fit. Check with `wc -c`. Every ticket number must still appear in the live files or the archive. This is how the wave compounds — each one makes the next one sharper. Commit that record in its own `chore: record debug wave <n>` PR. Then report the consolidated table to the user and open the fix PRs in the recommended order. Never merge.

Record each lens's yield in the yield table at the top of [bug-log.md](bug-log.md): findings confirmed, rejected by the maintainer, and withdrawn after filing. A finding withdrawn later (like #2652) is entered when it is withdrawn. A lens with nothing confirmed in its last three waves is set aside; it can come back with a new angle.

## Hunter model

Hunters run on Sonnet (`model: "sonnet"` on each `Agent` call); the main agent's verification stays on the main model, since a hunter's claim isn't trusted until the main agent reproduces it. This is on trial from wave 44: compare each wave's confirmed and rejected counts in the yield table with waves 41 to 43. If two waves in a row confirm fewer findings or produce more false claims, go back to the main model and note it here.
