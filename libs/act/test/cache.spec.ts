import { z } from "zod";
import type { InMemoryCache } from "../src/adapters/in-memory-cache.js";
import { InMemoryStore } from "../src/adapters/in-memory-store.js";
import { state } from "../src/builders/state-builder.js";
import { action, load } from "../src/internal/event-sourcing.js";
import { cache, dispose, log, store } from "../src/ports.js";
import type { Cache } from "../src/types/index.js";

const Counter = state({ Counter: z.object({ count: z.number() }) })
  .init(() => ({ count: 0 }))
  .emits({ Incremented: z.object({ by: z.number() }) })
  .patch({
    Incremented: (event, s) => ({ count: s.count + event.data.by }),
  })
  .on({ increment: z.object({ count: z.number() }) })
  .emit((a) => ["Incremented", { by: a.count }])
  .build();

// A guarded counter whose action fails a precondition once count reaches 5.
// Used to exercise the post-load / pre-commit failure path that must NOT
// invalidate the warm cache.
const Guarded = state({ Guarded: z.object({ count: z.number() }) })
  .init(() => ({ count: 0 }))
  .emits({ Bumped: z.object({ by: z.number() }) })
  .patch({
    Bumped: (event, s) => ({ count: s.count + event.data.by }),
  })
  .on({ bump: z.object({ by: z.number() }) })
  .requires([
    { description: "count must stay below 5", holds: (_, s) => s.count < 5 },
  ])
  .emit((a) => ["Bumped", { by: a.by }])
  .build();

const target = { stream: "c1", actor: { id: "a", name: "a" } };

describe("cache integration", () => {
  beforeEach(async () => {
    store(new InMemoryStore());
    // cache is always-on (InMemoryCache default)
    await store().seed();
  });

  afterEach(async () => {
    await dispose()();
  });

  it("cache miss populates cache on load", async () => {
    // Commit an event directly
    await action(Counter, "increment", target, { count: 5 });

    // Load should populate cache
    const snap = await load(Counter, { stream: "c1" });
    expect(snap.state.count).toBe(5);

    // Second load should use cache (partial replay with 0 new events)
    const snap2 = await load(Counter, { stream: "c1" });
    expect(snap2.state.count).toBe(5);
    expect(snap2.patches).toBe(1);
  });

  it("a load the cache answers with nothing new has no event, and its version and id name the head", async () => {
    const [done] = await action(Counter, "increment", target, { count: 5 });
    expect(done.event?.name).toBe("Incremented");

    const snap = await load(Counter, { stream: "c1" });
    expect(snap.cache_hit).toBe(true);
    expect(snap.replayed).toBe(0);
    expect(snap.event).toBeUndefined();
    expect(snap.version).toBe(done.event?.version);
    expect(snap.id).toBe(done.event?.id);

    // A load that reads a new event carries it.
    await store().commit(
      [{ stream: "c1", msgs: [{ name: "Incremented", data: { by: 1 } }] }],
      { correlation: "x", causation: {} }
    );
    const next = await load(Counter, { stream: "c1" });
    expect(next.event?.name).toBe("Incremented");
    expect(next.event?.version).toBe(1);
  });

  it("action updates cache", async () => {
    await action(Counter, "increment", target, { count: 3 });
    await action(Counter, "increment", target, { count: 7 });

    // Cache should have latest state from the action
    const c = cache() as InMemoryCache;
    const entry = await c.get("c1");
    expect(entry?.state).toEqual({ count: 10 });
    expect(entry?.patches).toBe(2);
  });

  it("cached load returns correct state after multiple actions", async () => {
    for (let i = 1; i <= 10; i++) {
      await action(Counter, "increment", target, { count: 1 });
    }
    const snap = await load(Counter, { stream: "c1" });
    expect(snap.state.count).toBe(10);
    expect(snap.patches).toBe(10);
  });

  it("cache invalidated on ConcurrencyError", async () => {
    await action(Counter, "increment", target, { count: 1 });

    // Force a concurrency error by using wrong expectedVersion
    try {
      await action(
        Counter,
        "increment",
        { ...target, expectedVersion: 999 },
        { count: 1 }
      );
    } catch {
      // expected
    }

    // Cache should be invalidated
    const c = cache() as InMemoryCache;
    const entry = await c.get("c1");
    expect(entry).toBeUndefined();
  });

  // Narrow-invalidation contract (cache-and-snapshots.md):
  // "Anything else — handler errors, validation errors, schema failures —
  // leaves the cache untouched. The cache reflects committed state; if no
  // commit happened, no invalidation needed." Only ConcurrencyError (above)
  // invalidates. These two cases pin the negative half of the contract.
  it("precondition failure leaves the warm cache untouched (no commit)", async () => {
    await action(Guarded, "bump", target, { by: 4 });
    await action(Guarded, "bump", target, { by: 1 }); // count = 5, cache warm

    const c = cache() as InMemoryCache;
    expect((await c.get("c1"))?.state).toEqual({ count: 5 });

    // count is now 5 → precondition "count must stay below 5" fails on load,
    // before any commit. The cache must survive unchanged.
    await expect(action(Guarded, "bump", target, { by: 1 })).rejects.toThrow();

    expect((await c.get("c1"))?.state).toEqual({ count: 5 });
  });

  it("validation failure leaves the warm cache untouched (no commit)", async () => {
    await action(Counter, "increment", target, { count: 5 }); // cache warm

    const c = cache() as InMemoryCache;
    expect((await c.get("c1"))?.state).toEqual({ count: 5 });

    // Invalid payload — schema validation throws before any commit.
    await expect(
      action(Counter, "increment", target, { count: "nope" } as never)
    ).rejects.toThrow();

    expect((await c.get("c1"))?.state).toEqual({ count: 5 });
  });

  it("cache.set rejection warns but fails neither the action nor a load", async () => {
    // Reset singletons so we can inject a failing cache for this test only
    await dispose()();
    store(new InMemoryStore());
    await store().seed();

    const setError = new Error("simulated cache write failure");
    const failingCache: Cache = {
      get: () => Promise.resolve(undefined),
      set: () => Promise.reject(setError),
      invalidate: () => Promise.resolve(),
      clear: () => Promise.resolve(),
      dispose: () => Promise.resolve(),
    };
    cache(failingCache);

    const warnSpy = vi.spyOn(log(), "warn").mockImplementation(() => {});
    const errorSpy = vi.spyOn(log(), "error").mockImplementation(() => {});

    // Action and load both succeed despite cache.set rejecting
    const snaps = await action(Counter, "increment", target, { count: 5 });
    expect(snaps[0].state.count).toBe(5);
    expect((await load(Counter, { stream: target.stream })).state.count).toBe(
      5
    );

    // Flush the fire-and-forget .catch microtask
    await new Promise((r) => setImmediate(r));

    // `warn`, not `error`: a cache miss costs a re-fold, nothing
    // more, so it must not reach the level operators page on.
    expect(warnSpy).toHaveBeenCalledWith(setError, expect.any(String));
    expect(errorSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
    errorSpy.mockRestore();
  });
});

/**
 * `snapshot.snaps` counts what THIS load's window carried, not the stream's
 * lifetime total.
 *
 * `cache-and-snapshots.md` described it as "cumulative across all loads",
 * which only holds warm: `load()` seeds the counter from the cached
 * checkpoint and increments per `__snapshot__` it folds. A cold load has
 * nothing to seed from, and the `with_snaps` resume floor hands it only the
 * window from the latest snapshot onward — so it reports that window's count
 * whatever the stream's history.
 */
describe("snaps is window-relative, not cumulative", () => {
  const Snapping = state({ Snapping: z.object({ count: z.number() }) })
    .init(() => ({ count: 0 }))
    .emits({ Ticked: z.object({ by: z.number() }) })
    .patch({ Ticked: (event, s) => ({ count: s.count + event.data.by }) })
    .on({ tick: z.object({ by: z.number() }) })
    .emit((a) => ["Ticked", { by: a.by }])
    .snap((s) => s.patches >= 2)
    .build();

  beforeEach(async () => {
    store(new InMemoryStore());
    await store().seed();
  });

  afterAll(async () => {
    await dispose()();
  });

  it("has the snapshot in the log by the time the action returns", async () => {
    // The write is awaited, not fire-and-forget: the snapshot event takes the
    // next version slot, so a follow-up action loading a pre-snap checkpoint
    // would collide with the framework's own bookkeeping.
    const t = { stream: "s2", actor: { id: "a", name: "a" } };
    await action(Snapping, "tick", t, { by: 1 });
    await action(Snapping, "tick", t, { by: 1 });

    const names: string[] = [];
    await store().query(
      (e) => {
        names.push(String(e.name));
      },
      { stream: "s2", stream_exact: true, with_snaps: true }
    );
    expect(names).toContain("__snapshot__");
  });

  it("reports the window cold and the carried total warm", async () => {
    const t = { stream: "s1", actor: { id: "a", name: "a" } };
    for (let i = 0; i < 5; i++) await action(Snapping, "tick", t, { by: 1 });

    // Warm: the count carried on the cache checkpoint, accumulated by the
    // action path across every snap this process took.
    const warm = await load(Snapping, { stream: "s1" });
    expect(warm.snaps).toBe(2);

    // Cold: nothing to carry, and the resume floor hands back only the
    // window from the latest snapshot — one snapshot in it, not two.
    await cache().invalidate("s1");
    const folded: string[] = [];
    const cold = await load(Snapping, { stream: "s1" }, (s) =>
      folded.push(String(s.event?.name))
    );
    expect(folded).toEqual(["__snapshot__", "Ticked"]);
    expect(cold.snaps).toBe(1);

    // The two disagree on `snaps` and agree on the thing that matters.
    expect(cold.state).toEqual(warm.state);
  });
});
