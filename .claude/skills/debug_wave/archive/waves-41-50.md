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

