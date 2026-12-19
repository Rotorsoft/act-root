import { act, state, ZodEmpty } from "@rotorsoft/act";
import { fixture } from "@rotorsoft/act/test";
import { register as global_registry, Registry } from "prom-client";
import { describe, expect } from "vitest";
import { z } from "zod";
import {
  DEFAULT_BLOCKED_STREAMS_LIMIT,
  DEFAULT_METRIC_PREFIX,
  instrument,
} from "../src/index.js";

const counter = state({ Counter: z.object({ count: z.number() }) })
  .init(() => ({ count: 0 }))
  .emits({ ticked: ZodEmpty })
  .patch({ ticked: () => ({}) })
  .on({ tick: ZodEmpty })
  .emit(() => ["ticked", {}])
  .build();

const actor = { id: "a", name: "a" };

const test = fixture(
  act()
    .withState(counter)
    .on("ticked")
    .do(async function noop() {})
    .to("sink"),
  { actOptions: { autoSettle: false } }
);

const value = async (registry: Registry, name: string, labels = {}) => {
  const metric = await registry.getSingleMetric(name)?.get();
  const entry = metric?.values.find(
    (v) => JSON.stringify(v.labels) === JSON.stringify(labels)
  );
  return entry?.value;
};

describe("instrument", () => {
  test("counts commits, acks, and settles from a live app", async ({ app }) => {
    const registry = new Registry();
    const dispose = instrument(app, { registry });

    await app.do("tick", { stream: "s1", actor }, {});
    await app.correlate();
    await app.drain();
    app.emit("settled", { fetched: [], leased: [], acked: [], blocked: [] });

    expect(
      await value(registry, "act_events_committed_total", { name: "ticked" })
    ).toBe(1);
    expect(
      await value(registry, "act_reactions_acked_total", { lane: "default" })
    ).toBe(1);
    expect(await value(registry, "act_settled_total")).toBe(1);
    // The blocked gauge evaluates per scrape — nothing is blocked here.
    await registry.metrics();
    expect(await value(registry, "act_streams_blocked")).toBe(0);

    await dispose();
  });

  test("counts every synthesized lifecycle event", async ({ app }) => {
    const registry = new Registry();
    const dispose = instrument(app, { registry });

    app.emit("blocked", [
      {
        stream: "b1",
        at: 0,
        by: "w",
        retry: 3,
        lagging: true,
        lane: "slow",
        error: "boom",
      },
    ]);
    app.emit("closed", {
      truncated: new Map([["c1", { deleted: 2 }]]) as never,
      skipped: [] as never,
    } as never);
    app.emit("forgotten", { stream: "f1", at: new Date(), eventCount: 3 });
    app.emit("notified", { stream: "n1", events: [{ id: 1, name: "ticked" }] });
    app.emit("error", { error: new Error("x"), circuit: "open" });

    expect(
      await value(registry, "act_reactions_blocked_total", { lane: "slow" })
    ).toBe(1);
    expect(await value(registry, "act_streams_closed_total")).toBe(1);
    expect(await value(registry, "act_events_forgotten_total")).toBe(3);
    expect(await value(registry, "act_notifications_total")).toBe(1);
    expect(await value(registry, "act_errors_total", { circuit: "open" })).toBe(
      1
    );

    await dispose();
  });

  test("falls back to the default lane label", async ({ app }) => {
    const registry = new Registry();
    const dispose = instrument(app, { registry });

    app.emit("acked", [
      { stream: "a1", at: 1, by: "w", retry: -1, lagging: true },
    ]);
    app.emit("blocked", [
      { stream: "b2", at: 0, by: "w", retry: 3, lagging: true, error: "boom" },
    ]);

    expect(
      await value(registry, "act_reactions_acked_total", { lane: "default" })
    ).toBe(1);
    expect(
      await value(registry, "act_reactions_blocked_total", { lane: "default" })
    ).toBe(1);

    await dispose();
  });

  test("dispose detaches listeners and unregisters metrics", async ({
    app,
  }) => {
    const registry = new Registry();
    const dispose = instrument(app, { registry });
    await dispose();

    app.emit("settled", { fetched: [], leased: [], acked: [], blocked: [] });
    expect(registry.getSingleMetric("act_settled_total")).toBeUndefined();
    expect((await registry.metrics()).trim()).toBe("");
  });

  test("gauge reflects blocked streams and honors the limit", async ({
    app,
  }) => {
    const registry = new Registry();
    const seen: number[] = [];
    // A structural surface is enough — same contract the real app meets.
    const surface = {
      on: app.on.bind(app),
      off: app.off.bind(app),
      blocked_streams: async (o?: { limit?: number }) => {
        seen.push(o?.limit as number);
        return [{}, {}, {}];
      },
    };
    const dispose = instrument(surface as never, {
      registry,
      blockedStreamsLimit: 7,
    });
    await registry.metrics();
    expect(await value(registry, "act_streams_blocked")).toBe(3);
    // Reading the gauge value re-runs collect — every call saw the limit.
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((n) => n === 7)).toBe(true);
    await dispose();
  });

  test("registers on the global prom-client registry by default", async ({
    app,
  }) => {
    const dispose = instrument(app);
    expect(
      global_registry.getSingleMetric(`${DEFAULT_METRIC_PREFIX}settled_total`)
    ).toBeDefined();
    await dispose();
    expect(
      global_registry.getSingleMetric(`${DEFAULT_METRIC_PREFIX}settled_total`)
    ).toBeUndefined();
  });

  test("supports a custom prefix and rejects illegal ones", async ({ app }) => {
    const registry = new Registry();
    const dispose = instrument(app, { registry, prefix: "myapp_" });
    expect(registry.getSingleMetric("myapp_settled_total")).toBeDefined();
    await dispose();

    expect(() => instrument(app, { registry, prefix: "act." })).toThrow(
      "Prometheus-legal"
    );
    expect(() => instrument(app, { registry: {} as never })).toThrow(
      "prom-client Registry"
    );
    expect(() =>
      instrument(app, { registry, blockedStreamsLimit: 0 })
    ).toThrow();
  });

  test("default blocked-streams limit reaches the app", async ({ app }) => {
    const registry = new Registry();
    const seen: Array<number | undefined> = [];
    const surface = {
      on: app.on.bind(app),
      off: app.off.bind(app),
      blocked_streams: async (o?: { limit?: number }) => {
        seen.push(o?.limit);
        return [];
      },
    };
    const dispose = instrument(surface as never, { registry });
    await registry.metrics();
    expect(seen).toEqual([DEFAULT_BLOCKED_STREAMS_LIMIT]);
    await dispose();
  });

  test("a blocked_streams rejection does not poison the whole scrape", async ({
    app,
  }) => {
    const registry = new Registry();
    const surface = {
      on: app.on.bind(app),
      off: app.off.bind(app),
      blocked_streams: async () => {
        throw new Error("store degraded");
      },
    };
    const dispose = instrument(surface as never, { registry });

    // Drive a real counter so we can assert the rest of the scrape survives.
    app.emit("settled", { fetched: [], leased: [], acked: [], blocked: [] });

    // The whole registry.metrics() must still RESOLVE despite the gauge's
    // collect() rejecting — otherwise a degraded store blinds every metric.
    const scrape = await registry.metrics();
    expect(scrape).toContain("act_settled_total 1");
    expect(await value(registry, "act_settled_total")).toBe(1);

    await dispose();
  });

  /**
   * `max(act_streams_blocked) > 0` is a documented page. Publishing `0` when
   * the read failed resolved that page during the very store incident that
   * broke the read, telling the operator the poison messages had cleared.
   * The gauge holds its last good sample instead.
   */
  test("a degraded read keeps the gauge's last value instead of publishing 0", async ({
    app,
  }) => {
    const registry = new Registry();
    let healthy = true;
    const surface = {
      on: app.on.bind(app),
      off: app.off.bind(app),
      blocked_streams: async () => {
        if (!healthy) throw new Error("store degraded");
        return [1, 2, 3, 4, 5].map((i) => ({ stream: `s${i}` }));
      },
    };
    const dispose = instrument(surface as never, { registry });

    expect(await value(registry, "act_streams_blocked")).toBe(5);

    healthy = false;
    const scrape = await registry.metrics();
    // Still 5 — the alert stays latched while the store is in trouble.
    expect(scrape).toContain("act_streams_blocked 5");
    expect(await value(registry, "act_streams_blocked")).toBe(5);

    // And it recovers on its own once the read does.
    healthy = true;
    expect(await value(registry, "act_streams_blocked")).toBe(5);

    await dispose();
  });

  test("a registry with no providers still publishes 0", async ({ app }) => {
    // Nothing to measure is not the same as a failed measurement: an empty
    // registry has no last value to preserve, so the gauge must still appear.
    const registry = new Registry();
    const dispose = instrument(
      { on: app.on.bind(app), off: app.off.bind(app) } as never,
      { registry }
    );
    expect(await registry.metrics()).toContain("act_streams_blocked 0");
    await dispose();
  });

  test("a second instrument() on the same registry is idempotent", async ({
    app,
  }) => {
    const registry = new Registry();
    // Two independent app surfaces sharing one registry — e.g. two Acts in
    // one process both exporting to the same /metrics endpoint. Each surface
    // captures its own "settled" listener so we can fire them separately.
    const settled: Array<() => void> = [];
    const makeSurface = () => ({
      on: (event: string, listener: () => void) => {
        if (event === "settled") settled.push(listener);
      },
      off: () => {},
      blocked_streams: async () => [],
    });
    void app;

    const dispose1 = instrument(makeSurface() as never, { registry });
    // Second bridge on the same registry must NOT throw
    // 'already been registered'; it reuses the existing metrics.
    const dispose2 = instrument(makeSurface() as never, { registry });

    // Each bridge attached its own settled listener to its own surface.
    for (const l of settled) l();
    // Both apps' settled events increment the one shared counter.
    expect(await value(registry, "act_settled_total")).toBe(2);

    await dispose1();
    await dispose2();
  });

  // The streams_blocked gauge is shared/idempotent across
  // bridges on one registry, so its single collect() must sum every live
  // app, not just the first one instrumented.
  test("streams_blocked gauge sums blocked streams across every app on a shared registry", async ({
    app,
  }) => {
    void app;
    const registry = new Registry();
    const makeSurface = (blocked: number) => ({
      on: () => {},
      off: () => {},
      blocked_streams: async () =>
        Array.from({ length: blocked }, (_, i) => ({ stream: `s${i}` })),
    });
    // app1 healthy (0), app2 has 5 parked poison streams.
    const dispose1 = instrument(makeSurface(0) as never, { registry });
    const dispose2 = instrument(makeSurface(5) as never, { registry });

    // The gauge's collect() runs on scrape; it must consult BOTH apps.
    // Bound to the first app only, this would read 0.
    expect(await value(registry, "act_streams_blocked")).toBe(5);

    // Disposing both bridges empties the per-registry provider set.
    await dispose2();
    await dispose1();
  });

  test("a provider rejection is swallowed per-scrape and the other apps still report", async ({
    app,
  }) => {
    void app;
    const registry = new Registry();
    const healthy = {
      on: () => {},
      off: () => {},
      blocked_streams: async () => [{ stream: "s0" }, { stream: "s1" }],
    };
    const degraded = {
      on: () => {},
      off: () => {},
      blocked_streams: async () => {
        throw new Error("store unreachable");
      },
    };
    const dispose1 = instrument(healthy as never, { registry });
    const dispose2 = instrument(degraded as never, { registry });

    // The degraded app's rejection must not poison the whole scrape —
    // the healthy app's 2 blocked streams still report.
    expect(await value(registry, "act_streams_blocked")).toBe(2);

    await dispose1();
    await dispose2();
  });

  describe("labels", () => {
    /** An app surface whose events the test fires by hand. */
    const surface = (blocked: () => Promise<unknown[]> = async () => []) => {
      const listeners = new Map<string, (payload?: unknown) => void>();
      return {
        on: (event: string, listener: () => void) => {
          listeners.set(event, listener);
        },
        off: (event: string) => {
          listeners.delete(event);
        },
        blocked_streams: blocked,
        fire: (event: string, payload?: unknown) =>
          listeners.get(event)?.(payload),
      };
    };
    const streams = (n: number) => async () => Array.from({ length: n });
    const lines = async (registry: Registry) =>
      (await registry.metrics())
        .split("\n")
        .filter((line) => line && !line.startsWith("#"));

    test("keeps each app's numbers apart on one registry", async () => {
      const registry = new Registry();
      const [us1, us2] = [surface(streams(0)), surface(streams(4))];
      const stop1 = instrument(us1 as never, {
        registry,
        labels: { cell: "us1" },
      });
      const stop2 = instrument(us2 as never, {
        registry,
        labels: { cell: "us2" },
      });
      us1.fire("committed", [{ event: { name: "ticked" } }]);
      us1.fire("acked", [{ lane: "slow" }]);
      us2.fire("blocked", [{}, {}]);
      us2.fire("settled");
      us2.fire("closed", { truncated: new Map([["a", {}]]) });
      us2.fire("forgotten", { eventCount: 3 });
      us2.fire("notified");
      us2.fire("error", { circuit: "open" });

      expect((await lines(registry)).sort()).toEqual(
        [
          'act_events_committed_total{cell="us1",name="ticked"} 1',
          'act_reactions_acked_total{cell="us1",lane="slow"} 1',
          'act_reactions_blocked_total{cell="us2",lane="default"} 2',
          'act_errors_total{cell="us2",circuit="open"} 1',
          'act_settled_total{cell="us1"} 0',
          'act_settled_total{cell="us2"} 1',
          'act_streams_closed_total{cell="us1"} 0',
          'act_streams_closed_total{cell="us2"} 1',
          'act_events_forgotten_total{cell="us1"} 0',
          'act_events_forgotten_total{cell="us2"} 3',
          'act_notifications_total{cell="us1"} 0',
          'act_notifications_total{cell="us2"} 1',
          'act_streams_blocked{cell="us1"} 0',
          'act_streams_blocked{cell="us2"} 4',
        ].sort()
      );
      await stop1();
      await stop2();
      expect(await lines(registry)).toEqual([]);
    });

    test("disposing one app leaves the others' series", async () => {
      const registry = new Registry();
      const [us1, us2] = [surface(streams(2)), surface(streams(5))];
      const stop1 = instrument(us1 as never, {
        registry,
        labels: { cell: "us1" },
      });
      const stop2 = instrument(us2 as never, {
        registry,
        labels: { cell: "us2" },
      });
      for (const app of [us1, us2])
        app.fire("committed", [{ event: { name: "ticked" } }]);

      await stop1();
      await stop1(); // a second call changes nothing
      us1.fire("settled");
      const left = await lines(registry);
      expect(left.some((line) => line.includes("us1"))).toBe(false);
      expect(left).toContain(
        'act_events_committed_total{cell="us2",name="ticked"} 1'
      );
      expect(left).toContain('act_streams_blocked{cell="us2"} 5');
      await stop2();
    });

    test("apps with the same labels share series until the last one goes", async () => {
      const registry = new Registry();
      const options = { registry, labels: { cell: "us1" } };
      const [a, b] = [surface(streams(1)), surface(streams(2))];
      const stop_a = instrument(a as never, options);
      a.fire("settled");
      const stop_b = instrument(b as never, options);
      b.fire("settled");
      expect(await lines(registry)).toContain(
        'act_streams_blocked{cell="us1"} 3'
      );
      await stop_a();
      const left = await lines(registry);
      expect(left).toContain('act_settled_total{cell="us1"} 2');
      expect(left).toContain('act_streams_blocked{cell="us1"} 2');
      await stop_b();
    });

    test("a failing store keeps its own last value while the others stay current", async () => {
      const registry = new Registry();
      let down = false;
      let healthy = 1;
      const stops = [
        instrument(
          surface(async () => {
            if (down) throw new Error("store unreachable");
            return [{}, {}, {}];
          }) as never,
          { registry, labels: { cell: "us1" } }
        ),
        instrument(
          surface(async () => Array.from({ length: healthy })) as never,
          { registry, labels: { cell: "us2" } }
        ),
      ];
      await registry.metrics();
      down = true;
      healthy = 6;
      const after = await lines(registry);
      expect(after).toContain('act_streams_blocked{cell="us1"} 3');
      expect(after).toContain('act_streams_blocked{cell="us2"} 6');
      for (const stop of stops) await stop();
    });

    test("an app disposed during a scrape doesn't come back", async () => {
      const registry = new Registry();
      let reading!: () => void;
      let release!: () => void;
      const started = new Promise<void>((r) => {
        reading = r;
      });
      const gate = new Promise<void>((r) => {
        release = r;
      });
      const stop1 = instrument(
        surface(async () => {
          reading();
          await gate;
          return [{}];
        }) as never,
        { registry, labels: { cell: "us1" } }
      );
      const stop2 = instrument(surface() as never, {
        registry,
        labels: { cell: "us2" },
      });
      const scrape = lines(registry);
      await started;
      await stop1();
      release();
      const during = await scrape;
      expect(during).toContain('act_streams_blocked{cell="us2"} 0');
      expect(during).not.toContain('act_streams_blocked{cell="us1"} 1');
      expect((await lines(registry)).some((l) => l.includes("us1"))).toBe(
        false
      );
      await stop2();
    });

    test("bridges with different prefixes don't count each other", async () => {
      const registry = new Registry();
      const stop_a = instrument(surface(streams(1)) as never, {
        registry,
        prefix: "a_",
      });
      const stop_b = instrument(surface(streams(2)) as never, {
        registry,
        prefix: "b_",
        labels: { cell: "us1" },
      });
      const all = await lines(registry);
      expect(all).toContain("a_streams_blocked 1");
      expect(all).toContain('b_streams_blocked{cell="us1"} 2');
      await stop_a();
      await stop_b();
    });

    test("refuses labels it can't honor, before registering anything", async () => {
      const registry = new Registry();
      const refuse = (labels: Record<string, string>) =>
        expect(() => instrument(surface() as never, { registry, labels }));
      refuse({ "cell-name": "us1" }).toThrow("Prometheus-legal");
      refuse({ __cell: "us1" }).toThrow("Prometheus-legal");
      refuse({ lane: "us1" }).toThrow("already uses");
      refuse({ cell: "" }).toThrow();
      expect(await lines(registry)).toEqual([]);

      const stop = instrument(surface() as never, {
        registry,
        labels: { cell: "us1" },
      });
      refuse({ region: "us" }).toThrow("the same label names");
      refuse({}).toThrow("the same label names");
      await stop();
    });
  });
});
