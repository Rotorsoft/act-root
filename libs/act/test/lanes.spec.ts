import { vi } from "vitest";
import { z } from "zod";
import {
  act,
  dispose,
  InMemoryCache,
  InMemoryStore,
  log,
  slice,
  state,
  ZodEmpty,
} from "../src/index.js";
import { sandbox } from "../src/test/sandbox.js";

const Counter = state({ Counter: z.object({ count: z.number() }) })
  .init(() => ({ count: 0 }))
  .emits({ Incremented: ZodEmpty })
  .patch({ Incremented: (_, s) => ({ count: s.count + 1 }) })
  .on({ increment: ZodEmpty })
  .emit(() => ["Incremented", {}])
  .build();

describe("lanes", () => {
  afterEach(async () => {
    await dispose()();
  });

  it("records declared lanes on the built Act and excludes the implicit default", () => {
    const app = act()
      .withState(Counter)
      .withLane({ name: "slow", leaseMillis: 30_000, streamLimit: 5 })
      .withLane({ name: "fast", cycleMs: 50 })
      .build();

    expect(app.lanes).toHaveLength(2);
    expect(app.lanes.map((l) => l.name)).toEqual(["slow", "fast"]);
    expect(app.lanes[0]).toMatchObject({
      name: "slow",
      leaseMillis: 30_000,
      streamLimit: 5,
    });
    expect(app.lanes[1]).toMatchObject({ name: "fast", cycleMs: 50 });
  });

  it("preserves today's single-lane behavior when no lane is declared", () => {
    const app = act().withState(Counter).build({ autoSettle: false });
    expect(app.lanes).toEqual([]);
  });

  it("rejects re-declaring the reserved 'default' lane name", () => {
    expect(() =>
      act()
        .withState(Counter)
        .withLane({ name: "default" as never })
    ).toThrow(/reserved/);
  });

  it("rejects a lane declared twice with different configs", () => {
    expect(() =>
      act()
        .withState(Counter)
        .withLane({ name: "slow" })
        .withLane({ name: "slow" as never, leaseMillis: 30_000 })
    ).toThrow(/already declared with a different config/);
  });

  it("accepts a lane declared again with the same config", () => {
    expect(() =>
      act()
        .withState(Counter)
        .withLane({ name: "slow", leaseMillis: 30_000 })
        .withLane({ name: "slow" as never, leaseMillis: 30_000 })
        .build()
    ).not.toThrow();
  });

  it("accepts inline .to({lane}) when the lane was declared", () => {
    const app = act()
      .withState(Counter)
      .withLane({ name: "slow" })
      .on("Incremented")
      .do(function react() {
        return Promise.resolve();
      })
      .to({ target: "slow-target", lane: "slow" })
      .build();

    const reaction = app.registry.events.Incremented.reactions.get("react");
    expect(reaction?.resolver).toEqual({
      target: "slow-target",
      lane: "slow",
    });
  });

  // A stream drains on exactly one lane, so lane must agree across
  // EVERY reaction to a target regardless of source. The guard used to key
  // on (target, source), so two static reactions to one target from
  // different sources with different lanes escaped it and the store silently
  // re-laned the stream (starving an onlyLanes worker of the high-priority
  // reaction).
  it("rejects same-target reactions with different lanes across sources", () => {
    expect(() =>
      act()
        .withState(Counter)
        .withLane({ name: "fast" })
        .withLane({ name: "slow" })
        .on("Incremented")
        .do(function reactFast() {
          return Promise.resolve();
        })
        .to({ target: "shared", source: "sA", priority: 7, lane: "fast" })
        .on("Incremented")
        .do(function reactSlow() {
          return Promise.resolve();
        })
        .to({ target: "shared", source: "sA", priority: 1, lane: "slow" })
        .build()
    ).toThrow(/conflicting lane assignments/);
  });

  it("accepts same-target reactions on the SAME lane", () => {
    const app = act()
      .withState(Counter)
      .withLane({ name: "fast" })
      .on("Incremented")
      .do(function reactA() {
        return Promise.resolve();
      })
      .to({ target: "shared", source: "sA", priority: 1, lane: "fast" })
      .on("Incremented")
      .do(function reactB() {
        return Promise.resolve();
      })
      .to({ target: "shared", source: "sA", priority: 7, lane: "fast" })
      .build();
    // Same lane target-wide is fine; the build succeeds.
    expect(app.lanes.map((l) => l.name)).toContain("fast");
  });

  // An omitted `lane` and an explicit `"default"` denote the SAME
  // lane. The agreement guard used to store and compare the raw value, so
  // `undefined` and `"default"` read as a disagreement and the build threw
  // the self-refuting `("default" vs "default")`. Both sides now normalize
  // through the same `lane ?? "default"` the classifier already computes.
  it("accepts same-target reactions when both omit the lane", () => {
    const app = act()
      .withState(Counter)
      .on("Incremented")
      .do(function reactOmitA() {
        return Promise.resolve();
      })
      .to({ target: "shared", source: "sA" })
      .on("Incremented")
      .do(function reactOmitB() {
        return Promise.resolve();
      })
      .to({ target: "shared", source: "sA" })
      .build();
    expect(app.lanes).toEqual([]);
  });

  it("accepts same-target reactions when both declare 'default'", () => {
    const app = act()
      .withState(Counter)
      .on("Incremented")
      .do(function reactDefaultA() {
        return Promise.resolve();
      })
      .to({ target: "shared", source: "sA", lane: "default" })
      .on("Incremented")
      .do(function reactDefaultB() {
        return Promise.resolve();
      })
      .to({ target: "shared", source: "sA", lane: "default" })
      .build({ autoSettle: false });
    expect(app.lanes).toEqual([]);
  });

  it("accepts an explicit 'default' followed by an omitted lane", () => {
    const app = act()
      .withState(Counter)
      .on("Incremented")
      .do(function reactExplicitFirst() {
        return Promise.resolve();
      })
      .to({ target: "shared", source: "sA", lane: "default" })
      .on("Incremented")
      .do(function reactOmittedSecond() {
        return Promise.resolve();
      })
      .to({ target: "shared", source: "sA" })
      .build({ autoSettle: false });
    expect(app.lanes).toEqual([]);
  });

  it("accepts an omitted lane followed by an explicit 'default'", () => {
    const app = act()
      .withState(Counter)
      .on("Incremented")
      .do(function reactOmittedFirst() {
        return Promise.resolve();
      })
      .to({ target: "shared", source: "sA" })
      .on("Incremented")
      .do(function reactExplicitSecond() {
        return Promise.resolve();
      })
      .to({ target: "shared", source: "sA", lane: "default" })
      .build({ autoSettle: false });
    expect(app.lanes).toEqual([]);
  });

  it("still rejects a declared lane against an omitted one", () => {
    expect(() =>
      act()
        .withState(Counter)
        .withLane({ name: "slow" })
        .on("Incremented")
        .do(function reactSlowLane() {
          return Promise.resolve();
        })
        .to({ target: "shared", source: "sA", lane: "slow" })
        .on("Incremented")
        .do(function reactImplicitDefault() {
          return Promise.resolve();
        })
        .to({ target: "shared", source: "sA" })
        .build()
    ).toThrow(
      'Stream "shared" has conflicting lane assignments ("slow" vs "default")'
    );
  });

  it("builds the lane-conflict failure scenario with no cast anywhere", () => {
    // The reported repro verbatim: a lane declared elsewhere, one call site
    // spelling the default lane out and another omitting it. `"default"` is
    // a legal member of TLanes, so this compiles without a `as never`.
    const app = act()
      .withState(Counter)
      .withLane({ name: "slow" })
      .on("Incremented")
      .do(function reactOne() {
        return Promise.resolve();
      })
      .to({ target: "shared", lane: "default" })
      .on("Incremented")
      .do(function reactTwo() {
        return Promise.resolve();
      })
      .to({ target: "shared" })
      .build();
    expect(app.lanes.map((l) => l.name)).toEqual(["slow"]);
  });

  it("compile-time-rejects slice .to({lane}) referencing an undeclared lane", () => {
    // Slices now carry their own TLanes union via .withLane(...). The
    // builder narrows .to({lane}) against that union, so an undeclared
    // lane name fails compile — runtime never sees it. The @ts-expect-error
    // markers below are the live assertion: they fail to compile if the
    // narrowing breaks.
    () =>
      slice<typeof Counter>()
        .withState(Counter)
        .on("Incremented")
        .do(function staleHandler() {
          return Promise.resolve();
        })
        // @ts-expect-error "ghost" not declared on this slice
        .to({ target: "anywhere", lane: "ghost" })
        .build();
  });

  it("type-checks slice .to({lane}) against the slice's own withLane declarations", () => {
    const WebhookSlice = slice<typeof Counter>()
      .withState(Counter)
      .withLane({ name: "slow", leaseMillis: 30_000 })
      .on("Incremented")
      .do(function ship() {
        return Promise.resolve();
      })
      .to({ target: "outbox", lane: "slow" })
      .build();

    expect(WebhookSlice.lanes).toEqual([{ name: "slow", leaseMillis: 30_000 }]);
    const app = act()
      .withState(Counter)
      .withSlice(WebhookSlice)
      .build({ autoSettle: false });
    expect(app.lanes).toEqual([{ name: "slow", leaseMillis: 30_000 }]);
  });

  it("allows slice-declared 'default' lane references even without withLane", () => {
    const ok = slice<typeof Counter>()
      .withState(Counter)
      .on("Incremented")
      .do(function defaultHandler() {
        return Promise.resolve();
      })
      .to({ target: "default-target", lane: "default" })
      .build();

    expect(() =>
      act().withSlice(ok).build({ autoSettle: false })
    ).not.toThrow();
  });

  it("rejects re-declaring 'default' on a slice", () => {
    expect(() =>
      slice<typeof Counter>()
        .withState(Counter)
        .withLane({ name: "default" as never })
    ).toThrow(/reserved/);
  });

  it("rejects a slice lane declared twice with different configs", () => {
    expect(() =>
      slice<typeof Counter>()
        .withState(Counter)
        .withLane({ name: "slow" })
        .withLane({ name: "slow" as never, streamLimit: 2 })
    ).toThrow(/already declared with a different config/);
  });

  it("merges a lane the slice and the Act both declare, in either order", () => {
    const S = slice<typeof Counter>()
      .withState(Counter)
      .withLane({ name: "slow", leaseMillis: 30_000 })
      .build();
    const lane = { name: "slow", leaseMillis: 30_000 } as const;
    expect(() => act().withLane(lane).withSlice(S).build()).not.toThrow();
    expect(() => act().withSlice(S).withLane(lane).build()).not.toThrow();
  });

  it("rejects slice/Act lane configs that disagree on timing", () => {
    const sliceA = slice<typeof Counter>()
      .withState(Counter)
      .withLane({ name: "slow", leaseMillis: 30_000 })
      .build();

    expect(() =>
      act()
        .withState(Counter)
        .withLane({ name: "slow", leaseMillis: 60_000 })
        .withSlice(sliceA)
        .build()
    ).toThrow(/different config/);
  });

  it("accepts matching slice/Act lane configs (idempotent merge)", () => {
    const sliceA = slice<typeof Counter>()
      .withState(Counter)
      .withLane({ name: "slow", leaseMillis: 30_000 })
      .build();

    const app = act()
      .withState(Counter)
      .withLane({ name: "slow", leaseMillis: 30_000 })
      .withSlice(sliceA)
      .build();

    expect(app.lanes).toHaveLength(1);
    expect(app.lanes[0]).toMatchObject({ name: "slow", leaseMillis: 30_000 });
  });

  it("rejects ActOptions.onlyLanes references to undeclared lanes", () => {
    expect(() =>
      act()
        .withState(Counter)
        .withLane({ name: "slow" })
        .build({ onlyLanes: ["slow", "ghost" as never] })
    ).toThrow(/undeclared lane.*ghost/);
  });

  it("accepts onlyLanes that name only the implicit 'default' lane", () => {
    expect(() =>
      act()
        .withState(Counter)
        .build({ autoSettle: false, onlyLanes: ["default"] })
    ).not.toThrow();
  });

  it("accepts an empty onlyLanes array as a no-op (no validation tripped)", () => {
    expect(() =>
      act().withState(Counter).build({ onlyLanes: [] })
    ).not.toThrow();
  });

  it("runtime gate still rejects an undeclared lane when types are bypassed", () => {
    // Static narrowing makes this branch unreachable for properly-typed
    // slices, but it stays as a backstop for slices compiled against older
    // type definitions (npm-installed older versions, registry manipulation
    // by tooling). Exercising it requires a deliberate `as any` cast.
    const stale = slice<typeof Counter>()
      .withState(Counter)
      .on("Incremented")
      .do(function staleHandler() {
        return Promise.resolve();
      })
      // Bypass the strict typing — simulates a slice built against the
      // pre-1103 SliceBuilder.
      .to({ target: "anywhere", lane: "ghost" as never })
      .build();

    expect(() => act().withSlice(stale).build()).toThrow(
      /undeclared lane "ghost"/
    );
  });

  it("rejects an empty static lane like any undeclared lane", () => {
    // A lane name read from config widens the lane type to string, so
    // `lane: ""` type-checks. No controller claims "", so its reaction
    // would never run.
    const name: string = "slow";
    expect(() =>
      act()
        .withState(Counter)
        .withLane({ name })
        .on("Incremented")
        .do(function never_runs() {
          return Promise.resolve();
        })
        .to({ target: "anywhere", lane: "" })
        .build()
    ).toThrow(/undeclared lane ""/);
  });

  it("type-checks dynamic resolvers' lane return against the slice's TLanes", () => {
    // Dynamic resolvers thread the same TLanes generic — the function's
    // return shape is `Resolved<TLanes> | undefined`, so an undeclared
    // lane fails compile. The @ts-expect-error below is the live assertion.
    () =>
      slice<typeof Counter>()
        .withState(Counter)
        .on("Incremented")
        .do(function dynamicHandler() {
          return Promise.resolve();
        })
        // @ts-expect-error dynamic resolver returns lane "ghost" not in declared set
        .to(() => ({ target: "x", lane: "ghost" }));

    // Positive case: declared lane in dynamic resolver compiles cleanly.
    const ok = slice<typeof Counter>()
      .withState(Counter)
      .withLane({ name: "slow" })
      .on("Incremented")
      .do(function dynamicSlow() {
        return Promise.resolve();
      })
      .to((event) => ({ target: `slow-${event.stream}`, lane: "slow" }))
      .build();

    expect(() =>
      act().withSlice(ok).build({ autoSettle: false })
    ).not.toThrow();
  });

  it("rejects two static reactions targeting the same stream with different lanes", () => {
    function handlerA() {
      return Promise.resolve();
    }
    function handlerB() {
      return Promise.resolve();
    }
    expect(() =>
      act()
        .withState(Counter)
        .withLane({ name: "slow" })
        .withLane({ name: "fast" })
        .on("Incremented")
        .do(handlerA)
        .to({ target: "shared", lane: "slow" })
        .on("Incremented")
        .do(handlerB)
        .to({ target: "shared", lane: "fast" })
        .build()
    ).toThrow(/conflicting lane assignments/);
  });

  it("rejects when one reaction names a lane and another leaves it implicit", () => {
    function handlerA() {
      return Promise.resolve();
    }
    function handlerB() {
      return Promise.resolve();
    }
    // Direction A: lane-first, then no-lane (existing.lane defined, incoming undefined)
    expect(() =>
      act()
        .withState(Counter)
        .withLane({ name: "slow" })
        .on("Incremented")
        .do(handlerA)
        .to({ target: "shared", lane: "slow" })
        .on("Incremented")
        .do(handlerB)
        .to("shared")
        .build()
    ).toThrow(/conflicting lane assignments/);
    // Direction B: no-lane-first, then lane (existing.lane undefined, incoming defined)
    function handlerC() {
      return Promise.resolve();
    }
    function handlerD() {
      return Promise.resolve();
    }
    expect(() =>
      act()
        .withState(Counter)
        .withLane({ name: "slow" })
        .on("Incremented")
        .do(handlerC)
        .to("shared2")
        .on("Incremented")
        .do(handlerD)
        .to({ target: "shared2", lane: "slow" })
        .build()
    ).toThrow(/conflicting lane assignments/);
  });

  it("spawns one DrainController per active lane with the implicit default", () => {
    const app = act()
      .withState(Counter)
      .withLane({ name: "slow", leaseMillis: 30_000, streamLimit: 7 })
      .build();
    const controllers = (
      app as unknown as {
        _drain_controllers: Map<
          string,
          { lane: string | undefined; armed: boolean }
        >;
      }
    )._drain_controllers;
    expect([...controllers.keys()].sort()).toEqual(["default", "slow"]);
    // With multiple lanes active, each controller's lane is set so claim()
    // filters per-lane. The single-default-only case keeps lane=undefined.
    expect(controllers.get("default")?.lane).toBe("default");
    expect(controllers.get("slow")?.lane).toBe("slow");
  });

  it("keeps a single controller with lane=undefined when no lanes are declared", () => {
    const app = act().withState(Counter).build();
    const controllers = (
      app as unknown as {
        _drain_controllers: Map<string, { lane: string | undefined }>;
      }
    )._drain_controllers;
    expect([...controllers.keys()]).toEqual(["default"]);
    expect(controllers.get("default")?.lane).toBeUndefined();
  });

  it("honors ActOptions.onlyLanes — excluded lanes get no controller", () => {
    const app = act()
      .withState(Counter)
      .withLane({ name: "slow" })
      .withLane({ name: "fast" })
      .build({ onlyLanes: ["slow"] });
    const controllers = (
      app as unknown as { _drain_controllers: Map<string, unknown> }
    )._drain_controllers;
    expect([...controllers.keys()]).toEqual(["slow"]);
  });

  it("logs an orphaned-lane advisory when onlyLanes excludes a declared lane", () => {
    const infoSpy = vi.spyOn(log(), "info");
    act()
      .withState(Counter)
      .withLane({ name: "slow" })
      .withLane({ name: "fast" })
      .build({ onlyLanes: ["fast"] });

    const advisory = infoSpy.mock.calls.find((c) =>
      String(c[0] ?? "").includes("orphaned lane")
    );
    expect(advisory).toBeDefined();
    const msg = String(advisory![0]);
    expect(msg).toMatch(/"slow"/);
    expect(msg).not.toMatch(/"fast"/);
    infoSpy.mockRestore();
  });

  it("does not log the orphaned-lane advisory when onlyLanes covers every declared lane", () => {
    const infoSpy = vi.spyOn(log(), "info");
    act()
      .withState(Counter)
      .withLane({ name: "slow" })
      .withLane({ name: "fast" })
      .build({ onlyLanes: ["default", "slow", "fast"] });

    const advisory = infoSpy.mock.calls.find((c) =>
      String(c[0] ?? "").includes("orphaned lane")
    );
    expect(advisory).toBeUndefined();
    infoSpy.mockRestore();
  });

  it("does not log the orphaned-lane advisory when onlyLanes is unset", () => {
    const infoSpy = vi.spyOn(log(), "info");
    act()
      .withState(Counter)
      .withLane({ name: "slow" })
      .withLane({ name: "fast" })
      .build();

    const advisory = infoSpy.mock.calls.find((c) =>
      String(c[0] ?? "").includes("orphaned lane")
    );
    expect(advisory).toBeUndefined();
    infoSpy.mockRestore();
  });

  it("a lane with cycleMs drains on its own timer", async () => {
    let ran = 0;
    const app = act()
      .withState(Counter)
      .withLane({ name: "fast", cycleMs: 5, leaseMillis: 100 })
      .on("Incremented")
      .do(async function count() {
        ran++;
      })
      .to({ target: "out", lane: "fast" })
      .build({ autoSettle: false });
    await app.do(
      "increment",
      { stream: "x", actor: { id: "a", name: "a" } },
      {}
    );
    await app.correlate();
    await vi.waitFor(() => expect(ran).toBe(1));
    await app.shutdown();
  });

  it("do() arms only the lane whose reactions match the committed event", async () => {
    // Two lanes, two reactions, each on a different event. Committing
    // an event reactive to only one lane must not arm the other lane.
    const TwoEvents = state({
      TwoEvents: z.object({ count: z.number() }),
    })
      .init(() => ({ count: 0 }))
      .emits({ FastTick: ZodEmpty, SlowTick: ZodEmpty })
      .patch({
        FastTick: (_, s) => ({ count: s.count + 1 }),
        SlowTick: (_, s) => ({ count: s.count + 1 }),
      })
      .on({ fastTick: ZodEmpty })
      .emit(() => ["FastTick", {}])
      .on({ slowTick: ZodEmpty })
      .emit(() => ["SlowTick", {}])
      .build();

    const app = act()
      .withState(TwoEvents)
      .withLane({ name: "slow" })
      .withLane({ name: "fast" })
      .on("FastTick")
      .do(async function fastHandler() {})
      .to({ target: "fast-out", lane: "fast" })
      .on("SlowTick")
      .do(async function slowHandler() {})
      .to({ target: "slow-out", lane: "slow" })
      .build();
    const controllers = (
      app as unknown as {
        _drain_controllers: Map<string, { armed: boolean }>;
      }
    )._drain_controllers;

    await app.do(
      "fastTick",
      { stream: "x", actor: { id: "a", name: "a" } },
      {}
    );
    expect(controllers.get("fast")?.armed).toBe(true);
    expect(controllers.get("slow")?.armed).toBe(false);
    expect(controllers.get("default")?.armed).toBe(false);
  });

  it("allows declaring a lane named 'all' — sentinel is a Symbol, no collision", async () => {
    // The wildcard sentinel in `_event_to_lanes` is a Symbol, so a
    // user-declared lane named "all" works without ambiguity.
    const app = act()
      .withState(Counter)
      .withLane({ name: "all" })
      .on("Incremented")
      .do(async function noop() {})
      .to({ target: "all-out", lane: "all" })
      .build({ autoSettle: false });
    const controllers = (
      app as unknown as {
        _drain_controllers: Map<string, { armed: boolean }>;
      }
    )._drain_controllers;

    await app.do(
      "increment",
      { stream: "x", actor: { id: "a", name: "a" } },
      {}
    );
    expect(controllers.get("all")?.armed).toBe(true);
    expect(controllers.get("default")?.armed).toBe(false);
  });

  it("do() arms every lane when the event has a dynamic resolver", async () => {
    // A dynamic resolver makes the lane opaque at classify time, so
    // `_event_to_lanes` records "all" — committing the event arms
    // every controller (fallback path).
    const app = act()
      .withState(Counter)
      .withLane({ name: "fast" })
      .withLane({ name: "slow" })
      .on("Incremented")
      .do(async function dyn() {})
      .to((event) => ({ target: `dyn-${event.stream}`, lane: "fast" }))
      .build();
    const controllers = (
      app as unknown as {
        _drain_controllers: Map<string, { armed: boolean }>;
      }
    )._drain_controllers;

    await app.do(
      "increment",
      { stream: "y", actor: { id: "a", name: "a" } },
      {}
    );
    expect(controllers.get("fast")?.armed).toBe(true);
    expect(controllers.get("slow")?.armed).toBe(true);
    expect(controllers.get("default")?.armed).toBe(true);
  });

  it("post-drain stop check — stop() called during a tick prevents re-scheduling", async () => {
    // The acked listener fires inside drain(). Calling shutdown() from
    // there flips `_stopped`; the tick then takes the post-drain
    // early-return branch.
    const app = act()
      .withState(Counter)
      .withLane({ name: "fast", cycleMs: 5, leaseMillis: 100 })
      .on("Incremented")
      .do(async function noop() {})
      .to({ target: "stop-mid-tick", lane: "fast" })
      .build({ autoSettle: false });
    app.on("acked", () => {
      void app.shutdown();
    });
    await app.do(
      "increment",
      { stream: "x", actor: { id: "a", name: "a" } },
      {}
    );
    await app.correlate();
    const ctrl = (
      app as unknown as {
        _drain_controllers: Map<
          string,
          { _worker: unknown; _stopped: boolean }
        >;
      }
    )._drain_controllers.get("fast");
    await vi.waitFor(() => expect(ctrl?._stopped).toBe(true));
    expect(ctrl?._worker).toBeUndefined();
  });

  it("drains lanes in parallel — a stalled slow handler does not block the fast lane", async () => {
    // The load-bearing lane guarantee: `_drain_all` runs every
    // controller's drain() via Promise.all, so a slow handler holding the
    // slow lane's lease does not block the fast lane's claim/dispatch/ack
    // cycle. Here the slow handler hangs on a gate; the fast handler must
    // still complete while the slow one is confirmed in-flight.
    const TwoEvents = state({ TwoEvents: z.object({ count: z.number() }) })
      .init(() => ({ count: 0 }))
      .emits({ FastTick: ZodEmpty, SlowTick: ZodEmpty })
      .patch({
        FastTick: (_, s) => ({ count: s.count + 1 }),
        SlowTick: (_, s) => ({ count: s.count + 1 }),
      })
      .on({ fastTick: ZodEmpty })
      .emit(() => ["FastTick", {}])
      .on({ slowTick: ZodEmpty })
      .emit(() => ["SlowTick", {}])
      .build();

    let slowEntered = false;
    let fastDone = 0;
    let releaseSlow!: () => void;
    const slowGate = new Promise<void>((resolve) => {
      releaseSlow = resolve;
    });

    const app = act()
      .withState(TwoEvents)
      .withLane({ name: "slow" })
      .withLane({ name: "fast" })
      .on("FastTick")
      .do(async function fastHandler() {
        fastDone++;
      })
      .to({ target: "fast-out", lane: "fast" })
      .on("SlowTick")
      .do(async function slowHandler() {
        slowEntered = true;
        await slowGate;
      })
      .to({ target: "slow-out", lane: "slow" })
      .build({ autoSettle: false });

    const actor = { id: "a", name: "a" };
    await app.do("slowTick", { stream: "src", actor }, {});
    await app.do("fastTick", { stream: "src", actor }, {});
    await app.correlate();

    // Fire the aggregate drain but don't await — the slow lane's handler
    // hangs on the gate, so the returned promise won't settle yet.
    const draining = app.drain({ leaseMillis: 5_000 });

    // The fast lane must finish while the slow handler is still blocked.
    const deadline = Date.now() + 2_000;
    while ((fastDone === 0 || !slowEntered) && Date.now() < deadline) {
      await new Promise<void>((r) => setTimeout(r, 5));
    }
    expect(fastDone).toBe(1); // fast lane completed...
    expect(slowEntered).toBe(true); // ...while the slow handler is blocked

    // Release the gate and let the aggregate drain settle cleanly.
    releaseSlow();
    const result = await draining;
    expect(result.acked.length).toBeGreaterThanOrEqual(1);
  });

  // The single-lane collapse (`lane: undefined` on the controller,
  // so `claim` applies NO lane filter) used to key on the ACTIVE lane set.
  // A worker deployed with `onlyLanes: ["default"]` against an app that
  // declares lanes produced active === ["default"], dropped the filter, and
  // claimed every other lane's streams — running their handlers on the
  // wrong (default) lease budget while the worker that owns the lane found
  // nothing to do. The collapse now applies only when no lane was declared.
  describe("onlyLanes keeps the claim lane filter", () => {
    const TwoTicks = state({ TwoTicks: z.object({ count: z.number() }) })
      .init(() => ({ count: 0 }))
      .emits({ SlowTick: ZodEmpty, DefaultTick: ZodEmpty })
      .patch({
        SlowTick: (_, s) => ({ count: s.count + 1 }),
        DefaultTick: (_, s) => ({ count: s.count + 1 }),
      })
      .on({ slowTick: ZodEmpty })
      .emit(() => ["SlowTick", {}])
      .on({ defaultTick: ZodEmpty })
      .emit(() => ["DefaultTick", {}])
      .build();

    const make_worker = () => {
      const ran = { slow: 0, def: 0 };
      const builder = act()
        .withState(TwoTicks)
        .withLane({ name: "slow", leaseMillis: 30_000 })
        .on("SlowTick")
        .do(async function slowHandler() {
          ran.slow++;
        })
        .to({ target: "slow-out", lane: "slow" })
        .on("DefaultTick")
        .do(async function defaultHandler() {
          ran.def++;
        })
        .to("default-out");
      return { builder, ran };
    };

    it("a default-only worker never claims the slow lane's streams", async () => {
      const { builder, ran } = make_worker();
      const { app, dispose } = await sandbox(builder, {
        actOptions: { autoSettle: false, onlyLanes: ["default"] },
      });
      const actor = { id: "a", name: "a" };
      await app.do("slowTick", { stream: "src", actor }, {});
      await app.do("defaultTick", { stream: "src", actor }, {});
      await app.correlate();
      const result = await app.drain();

      expect(ran).toEqual({ slow: 0, def: 1 });
      expect(result.acked.map((l) => l.stream)).toEqual(["default-out"]);
      await dispose();
    });

    it("a slow-only worker never claims the default lane's streams", async () => {
      const { builder, ran } = make_worker();
      const { app, dispose } = await sandbox(builder, {
        actOptions: { autoSettle: false, onlyLanes: ["slow"] },
      });
      const actor = { id: "a", name: "a" };
      await app.do("slowTick", { stream: "src", actor }, {});
      await app.do("defaultTick", { stream: "src", actor }, {});
      await app.correlate();
      const result = await app.drain();

      expect(ran).toEqual({ slow: 1, def: 0 });
      expect(result.acked.map((l) => l.stream)).toEqual(["slow-out"]);
      await dispose();
    });

    it("a lane's streams are only claimed by the controller carrying its lease budget", async () => {
      // `defaults` is looked up by lane
      // name and "default" can never carry a LaneConfig (declaring it is
      // rejected as reserved), so the default-lane controller runs on the
      // fallback budget. When it also claimed the slow lane's streams, a
      // handler sized for the declared 30s budget ran under a 10s lease.
      // The default controller now carries `lane: "default"`, so claim
      // filters and the slow lane's streams reach only the controller that
      // carries their budget.
      type LaneController = {
        lane: string | undefined;
        lease_millis: number | undefined;
      };
      const read_controllers = (app: unknown) =>
        (app as { _drain_controllers: Map<string, LaneController> })
          ._drain_controllers;

      const def_worker = await sandbox(make_worker().builder, {
        actOptions: { onlyLanes: ["default"] },
      });
      const def_ctrls = read_controllers(def_worker.app);
      expect([...def_ctrls.keys()]).toEqual(["default"]);
      expect(def_ctrls.get("default")?.lane).toBe("default");
      expect(def_ctrls.get("default")?.lease_millis).toBeUndefined();
      await def_worker.dispose();

      const slow_worker = await sandbox(make_worker().builder, {
        actOptions: { onlyLanes: ["slow"] },
      });
      const slow_ctrls = read_controllers(slow_worker.app);
      expect([...slow_ctrls.keys()]).toEqual(["slow"]);
      expect(slow_ctrls.get("slow")?.lane).toBe("slow");
      expect(slow_ctrls.get("slow")?.lease_millis).toBe(30_000);
      await slow_worker.dispose();
    });
  });

  // Workers sharded by onlyLanes are not interchangeable, so they must not
  // share one correlation lease. If they did, the holder would mark another
  // shard's targets it has no controller for, and the refused worker would
  // drain before anything was marked and go idle.
  describe("onlyLanes shards the correlation lease", () => {
    const actor = { id: "a", name: "a" };

    const make_worker = (store: InMemoryStore, only_lanes: string[]) => {
      const ran = { b: 0 };
      const app = act()
        .withState(Counter)
        .withLane({ name: "b" })
        .on("Incremented")
        .do(async function onB() {
          ran.b++;
        })
        .to({ target: "t-b", lane: "b" })
        .build({
          autoSettle: false,
          scoped: { store, cache: new InMemoryCache() },
          onlyLanes: only_lanes as ["default"],
        });
      const settled = () =>
        new Promise<void>((resolve) => {
          const done = () => {
            app.off("settled", done);
            resolve();
          };
          app.on("settled", done);
          app.settle({ debounceMs: 0 });
        });
      return { app, ran, settled };
    };

    it("lets a worker on another shard correlate while the first holds its lease", async () => {
      const store = new InMemoryStore();
      await store.seed();
      const a = make_worker(store, ["default"]);
      const b = make_worker(store, ["b"]);

      // `a` takes its lease on an empty log, then an event lands that only
      // `b` can drain, and only `b` is told.
      await a.settled();
      await a.app.do("increment", { stream: "s", actor }, {});
      await b.settled();

      expect(b.ran.b).toBe(1);
      await a.app.shutdown();
      await b.app.shutdown();
    });

    it("keeps one lease for workers on the same shard", async () => {
      const store = new InMemoryStore();
      await store.seed();
      const spy = vi.spyOn(store, "subscribe");
      const one = make_worker(store, ["b"]);
      const two = make_worker(store, ["b"]);
      const unsharded = make_worker(store, ["default", "b"]);
      await one.settled();

      // `two` shares `one`'s lease, so it settles without scanning.
      await one.app.do("increment", { stream: "s", actor }, {});
      const scans = vi.spyOn(store, "query");
      await two.settled();
      expect(scans).not.toHaveBeenCalled();
      scans.mockRestore();

      await unsharded.settled();

      const keys = spy.mock.calls
        .map(([, , correlator]) => correlator?.key)
        .filter((k): k is string => typeof k === "string");
      expect(new Set(keys).size).toBe(2);
      expect(keys.filter((k) => k.endsWith(":b")).length).toBeGreaterThan(0);

      spy.mockRestore();
      await one.app.shutdown();
      await two.app.shutdown();
      await unsharded.app.shutdown();
    });

    // A shard starts from the position its peers reached, so the peers must
    // have marked its targets for what they read before it started. Each
    // lane has a reaction, so every shard writes marks and moves that position.
    const make_laned_worker = (store: InMemoryStore, only_lanes: string[]) => {
      const ran = { a: 0, b: 0 };
      const app = act()
        .withState(Counter)
        .withLane({ name: "b" })
        .on("Incremented")
        .do(async function onA() {
          ran.a++;
        })
        .to("t-a")
        .on("Incremented")
        .do(async function onB() {
          ran.b++;
        })
        .to({ target: "t-b", lane: "b" })
        .build({
          autoSettle: false,
          scoped: { store, cache: new InMemoryCache() },
          onlyLanes: only_lanes as ["default"],
        });
      const settled = () =>
        new Promise<void>((resolve) => {
          const done = () => {
            app.off("settled", done);
            resolve();
          };
          app.on("settled", done);
          app.settle({ debounceMs: 0 });
        });
      return { app, ran, settled };
    };

    it("runs a late-starting shard's reactions to events another shard read first", async () => {
      const store = new InMemoryStore();
      await store.seed();
      const a = make_laned_worker(store, ["default"]);
      for (let i = 0; i < 3; i++)
        await a.app.do("increment", { stream: "s", actor }, {});
      await a.settled();
      expect(a.ran.a).toBe(3);

      const b = make_laned_worker(store, ["b"]);
      await b.settled();
      expect(b.ran.b).toBe(3);
      await a.app.shutdown();
      await b.app.shutdown();
    });

    it("runs a restarted shard's reactions to events another shard read while it was down", async () => {
      const store = new InMemoryStore();
      await store.seed();
      const a = make_laned_worker(store, ["default"]);
      const before = make_laned_worker(store, ["b"]);
      await a.app.do("increment", { stream: "s", actor }, {});
      await before.settled();
      await a.settled();
      expect(before.ran.b).toBe(1);
      await before.app.shutdown();

      for (let i = 0; i < 3; i++)
        await a.app.do("increment", { stream: "s", actor }, {});
      await a.settled();
      expect(a.ran.a).toBe(4);

      const after = make_laned_worker(store, ["b"]);
      await after.settled();
      expect(after.ran.b).toBe(3);
      await a.app.shutdown();
      await after.app.shutdown();
    });
  });

  // #2770: the settle loop used to await every lane's pass before it
  // correlated again, so a commit landing while a slow lane's handler ran
  // waited for that handler, as if there were one lane.
  describe("a slow lane's handler in flight", () => {
    const Two = state({ Two: z.object({ n: z.number() }) })
      .init(() => ({ n: 0 }))
      .emits({ Slow: ZodEmpty, Quick: ZodEmpty })
      .patch({
        Slow: (_, s) => ({ n: s.n + 1 }),
        Quick: (_, s) => ({ n: s.n + 1 }),
      })
      .on({ slow: ZodEmpty })
      .emit(() => ["Slow", {}])
      .on({ quick: ZodEmpty })
      .emit(() => ["Quick", {}])
      .build();
    const actor = { id: "a", name: "a" };

    const build = (laned: boolean) => {
      let release!: () => void;
      const gate = new Promise<void>((r) => {
        release = r;
      });
      let started!: () => void;
      const running = new Promise<void>((r) => {
        started = r;
      });
      const seen: string[] = [];
      const app = act()
        .withState(Two)
        .withLane({ name: "slow", leaseMillis: 30_000 })
        .on("Slow")
        .do(async function slow() {
          started();
          await gate;
          seen.push("slow");
        })
        .to((e) => ({
          target: `slow-${e.stream}`,
          lane: laned ? ("slow" as const) : ("default" as const),
        }))
        .on("Quick")
        .do(async function quick() {
          seen.push("quick");
        })
        .to((e) => ({ target: `quick-${e.stream}` }))
        .build({ settleDebounceMs: 0 });
      return { app, release, running, seen };
    };

    it("doesn't hold up a quick reaction committed on another lane", async () => {
      const { app, release, running, seen } = build(true);
      try {
        await app.do("slow", { stream: "s", actor }, {});
        await running;
        await app.do("quick", { stream: "q", actor }, {});
        await vi.waitFor(() => expect(seen).toEqual(["quick"]));
      } finally {
        release();
      }
      await vi.waitFor(() => expect(seen).toEqual(["quick", "slow"]));
    });

    it("still fires settled once, when every lane has come to rest", async () => {
      const { app, release, running, seen } = build(true);
      const settles: string[][] = [];
      app.on("settled", (drain) =>
        settles.push(drain.acked.map((a) => a.stream).sort())
      );
      try {
        await app.do("slow", { stream: "s", actor }, {});
        await running;
        await app.do("quick", { stream: "q", actor }, {});
        await vi.waitFor(() => expect(seen).toEqual(["quick"]));
        await new Promise((r) => setTimeout(r, 30));
        // The quick lane came to rest, but the slow lane still runs.
        expect(settles).toEqual([]);
      } finally {
        release();
      }
      await vi.waitFor(() => expect(settles.length).toBeGreaterThan(0));
      expect(settles[0]).toEqual(["quick-q", "slow-s"]);
    });

    it("fires settled after a reaction chained onto another lane has run", async () => {
      // Quick (default lane) commits Slow, handled on the slow lane, with the
      // default debounce: the slow lane's pass is scheduled, not running,
      // when the default lane comes to rest.
      const seen: string[] = [];
      const app = act()
        .withState(Two)
        .withLane({ name: "slow" })
        .on("Quick")
        .do(async function quick(_e, _s, app) {
          seen.push("quick");
          await app.do("slow", { stream: "t", actor }, {});
        })
        .to((e) => ({ target: `quick-${e.stream}` }))
        .on("Slow")
        .do(async function slow() {
          seen.push("slow");
        })
        .to((e) => ({ target: `slow-${e.stream}`, lane: "slow" as const }))
        .build();
      const settles: { seen: string[]; acked: string[] }[] = [];
      app.on("settled", (drain) =>
        settles.push({
          seen: [...seen],
          acked: drain.acked.map((a) => a.stream).sort(),
        })
      );
      await app.do("quick", { stream: "q", actor }, {});
      await vi.waitFor(() => expect(seen).toEqual(["quick", "slow"]));
      await vi.waitFor(() => expect(settles.length).toBeGreaterThan(0));
      expect(settles[0]).toEqual({
        seen: ["quick", "slow"],
        acked: ["quick-q", "slow-t"],
      });
    });

    it("control — on one lane, the quick reaction still waits its turn", async () => {
      const { app, release, running, seen } = build(false);
      await app.do("slow", { stream: "s", actor }, {});
      await running;
      try {
        await app.do("quick", { stream: "q", actor }, {});
        await new Promise((r) => setTimeout(r, 50));
        expect(seen).toEqual([]);
      } finally {
        release();
      }
      await vi.waitFor(() => expect(seen).toEqual(["slow", "quick"]));
    });
  });
});
