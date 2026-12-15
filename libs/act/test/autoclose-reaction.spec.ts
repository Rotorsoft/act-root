import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  act,
  type CloseResult,
  dispose,
  StoreError,
  state,
  store,
  ZodEmpty,
} from "../src/index.js";

/**
 * Slice 1d Part 2: `.autocloses` is a synthesized internal reaction
 * that rides the defer/close mechanic. These exercise the synthesized handler
 * directly against the in-memory store — the off-hours gate, the live-head
 * evaluation (reopen), the immediate-close (`is`), the time-gate park
 * (`after`), and the threshold close (`reaches`).
 */
describe("autoclose as a synthesized reaction", () => {
  const ticket = (
    policy: Parameters<ReturnType<typeof base>["autocloses"]>[0]
  ) => base().autocloses(policy).build();

  function base() {
    return state({ Ticket: z.object({ open: z.boolean() }) })
      .init(() => ({ open: false }))
      .emits({ Opened: ZodEmpty, Resolved: ZodEmpty })
      .patch({
        Opened: () => ({ open: true }),
        Resolved: () => ({ open: false }),
      })
      .on({ open: ZodEmpty })
      .emit(() => ["Opened", {}])
      .on({ resolve: ZodEmpty })
      .emit(() => ["Resolved", {}]);
  }

  const actor = { id: "a", name: "a" };

  afterEach(async () => {
    await dispose()();
  });

  it.each(["room+a", "room.a", "order(1)", "user+tag@example.com"])(
    "closes %s",
    async (stream) => {
      const closed: CloseResult[] = [];
      const app = act()
        .withState(ticket({ is: "Resolved" }))
        .build({ autoSettle: false });
      app.on("closed", (r) => closed.push(r));
      await app.do("open", { stream, actor }, {});
      await app.do("resolve", { stream, actor }, {});
      await app.correlate();
      await app.drain();
      expect(closed.flatMap((r) => [...r.truncated.keys()])).toEqual([stream]);
    }
  );

  it("leaves a stream whose name reads as a pattern to app.close", async () => {
    const closed: CloseResult[] = [];
    const app = act()
      .withState(ticket({ is: "Resolved" }))
      .build({ autoSettle: false });
    app.on("closed", (r) => closed.push(r));
    await app.do("open", { stream: "^room-a", actor }, {});
    await app.do("resolve", { stream: "^room-a", actor }, {});
    await app.do("open", { stream: "room-b", actor }, {});
    await app.do("resolve", { stream: "room-b", actor }, {});
    await app.correlate();
    await app.drain();
    await app.correlate();
    await app.drain();
    expect(closed.flatMap((r) => [...r.truncated.keys()])).toEqual(["room-b"]);
    await app.close([{ stream: "^room-a" }]);
    expect(closed.at(-1)?.truncated.has("^room-a")).toBe(true);
  });

  it("keeps a later `or.after` backstop once the earlier `after` has passed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const closed: CloseResult[] = [];
      const app = act()
        .withState(
          ticket({
            is: "Resolved",
            after: { days: 90 },
            or: { after: { days: 365 } },
          })
        )
        .build({ autoSettle: false });
      app.on("closed", (r) => closed.push(r));
      const pump = async (i: number) => {
        // An unrelated commit arms the drain, as live traffic does.
        await app.do("open", { stream: `noise-${i}`, actor }, {});
        await app.correlate();
        await app.drain({ leaseMillis: 1 });
      };
      const DAY = 86_400_000;
      await app.do("open", { stream: "idle", actor }, {});
      await pump(0);
      vi.setSystemTime(Date.now() + 91 * DAY);
      await pump(1);
      expect(closed.filter((r) => r.truncated.has("idle"))).toEqual([]);
      vi.setSystemTime(Date.now() + 280 * DAY);
      await pump(2);
      await pump(3);
      expect(closed.some((r) => r.truncated.has("idle"))).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("closes immediately on the terminal event for an `is` policy", async () => {
    const closed: CloseResult[] = [];
    const app = act()
      .withState(ticket({ is: "Resolved" }))
      .build({ autoSettle: false });
    app.on("closed", (r) => closed.push(r));

    await app.do("open", { stream: "t1", actor }, {});
    await app.do("resolve", { stream: "t1", actor }, {});
    await app.correlate();
    await app.drain();

    expect(closed).toHaveLength(1);
    expect(closed[0].truncated.has("t1")).toBe(true);
  });

  // The close sink runs after the acks are durable, so a throwing
  // `closed` listener must not unwind into the drain's store-error catch —
  // the close-requesting event is already acked and the reaction never
  // re-fires, so the close would be lost permanently.
  it("contains a throwing closed listener without failing the cycle", async () => {
    const errors: unknown[] = [];
    const app = act()
      .withState(ticket({ is: "Resolved" }))
      .build({ autoSettle: false });
    app.on("error", (e) => errors.push(e));
    app.on("closed", () => {
      throw new Error("listener bug");
    });

    await app.do("open", { stream: "t-throw", actor }, {});
    await app.do("resolve", { stream: "t-throw", actor }, {});
    await app.correlate();
    await app.drain();

    // The cycle completed normally: no fictitious store failure, and the
    // close still happened.
    expect(errors).toHaveLength(0);
    const names = (
      await app.query_array({ stream: "t-throw", stream_exact: true })
    ).map((e) => e.name);
    expect(names).toEqual(["__tombstone__"]);
  });

  it("runs the .archives archiver while guarded, before truncating", async () => {
    const archived: string[] = [];
    const app = act()
      .withState(
        base()
          .autocloses({ is: "Resolved" })
          .archives(async (stream) => {
            archived.push(stream);
          })
          .build()
      )
      .build({ autoSettle: false });

    await app.do("open", { stream: "ta", actor }, {});
    await app.do("resolve", { stream: "ta", actor }, {});
    await app.correlate();
    await app.drain();

    expect(archived).toEqual(["ta"]);
  });

  // `on_close` runs the close machinery, not an emit. A StoreError
  // from inside it must reach the breaker; wrapping the whole call in the
  // listener-containment helper meant a real outage produced no `error`
  // event, no cooldown, and a breaker that recorded a SUCCESS for the
  // failing cycle. Only the `closed` emit is contained (tested above).
  it("surfaces a store failure inside the close as an error event", async () => {
    const errors: unknown[] = [];
    const app = act()
      .withState(ticket({ is: "Resolved" }))
      .build({ autoSettle: false });
    app.on("error", (e) => errors.push(e));

    const real = store().truncate.bind(store());
    const spy = vi
      .spyOn(store(), "truncate")
      .mockRejectedValue(new StoreError("truncate"));

    await app.do("open", { stream: "t-fail", actor }, {});
    await app.do("resolve", { stream: "t-fail", actor }, {});
    await app.correlate();
    await app.drain();

    expect(errors.length).toBeGreaterThan(0);
    spy.mockRestore();
    void real;
  });

  // A close writes its tombstone guard first and truncates last.
  // An archive callback that throws leaves the stream guarded-but-intact,
  // which close-cycle.md documents as a safe state the caller can simply
  // retry. Phase 1 used to drop every tombstone-headed stream, so the
  // retry found nothing: an empty, error-free CloseResult, and a stream
  // that was write-dead, unarchived and untruncated forever.
  // The clock and timers are faked, so moving the clock fires the defer
  // timers the drain schedules, the same wake an idle app gets.
  const fake_clock = () =>
    vi.useFakeTimers({
      toFake: ["Date", "setTimeout", "clearTimeout"],
      shouldAdvanceTime: true,
    });
  const hours = (n: number) => n * 60 * 60_000;
  // Correlate and drain until a pass leases nothing.
  const walk = async (app: {
    correlate: () => Promise<unknown>;
    drain: () => Promise<{ leased: unknown[] }>;
  }) => {
    do await app.correlate();
    while ((await app.drain()).leased.length > 0);
  };
  const names_of = async (
    app: { query_array: (q: any) => Promise<{ name: unknown }[]> },
    stream: string
  ) =>
    (await app.query_array({ stream, stream_exact: true })).map((e) => e.name);

  it("retries a close it skipped for another reaction still behind, the next day", async () => {
    fake_clock();
    try {
      const surveyed: string[] = [];
      const closed: CloseResult[] = [];
      const app = act()
        .withState(ticket({ is: "Resolved" }))
        .on("Resolved")
        .defer({ after: { minutes: 30 } })
        .do(async function survey(e) {
          surveyed.push(e.stream);
        })
        .to("surveys")
        .build({ autoSettle: false });
      app.on("closed", (r) => closed.push(r));

      await app.do("open", { stream: "t-later", actor }, {});
      await app.do("resolve", { stream: "t-later", actor }, {});
      await walk(app);
      // The survey is 30 minutes out, so the close is skipped, not lost.
      expect(closed.flatMap((r) => r.skipped)).toEqual(["t-later"]);
      expect(await names_of(app, "t-later")).toEqual(["Opened", "Resolved"]);

      await vi.advanceTimersByTimeAsync(31 * 60_000);
      await vi.waitFor(() => expect(surveyed).toEqual(["t-later"]));

      await vi.advanceTimersByTimeAsync(hours(24));
      await vi.waitFor(async () =>
        expect(await names_of(app, "t-later")).toEqual(["__tombstone__"])
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("retries a close whose archive callback threw, the next day", async () => {
    fake_clock();
    try {
      const archived: string[] = [];
      let failed = false;
      const app = act()
        .withState(
          base()
            .autocloses({ is: "Resolved" })
            .archives(async (stream) => {
              if (!failed) {
                failed = true;
                throw new Error("s3 down");
              }
              archived.push(stream);
            })
            .build()
        )
        .build({ autoSettle: false });

      await app.do("open", { stream: "t-retry", actor }, {});
      await app.do("resolve", { stream: "t-retry", actor }, {});
      await walk(app);
      expect(archived).toEqual([]);

      // Not before the day is up.
      await vi.advanceTimersByTimeAsync(hours(23));
      expect(archived).toEqual([]);

      await vi.advanceTimersByTimeAsync(hours(2));
      await vi.waitFor(() => expect(archived).toEqual(["t-retry"]));
      expect(await names_of(app, "t-retry")).toEqual(["__tombstone__"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("resumes a close whose archive callback threw", async () => {
    const archived: string[] = [];
    let failed = false;
    const app = act()
      .withState(
        base()
          .autocloses({ is: "Resolved" })
          .archives(async (stream) => {
            if (!failed) {
              failed = true;
              throw new Error("s3 down");
            }
            archived.push(stream);
          })
          .build()
      )
      .build({ autoSettle: false });

    await app.do("open", { stream: "t-resume", actor }, {});
    await app.do("resolve", { stream: "t-resume", actor }, {});
    await app.correlate();
    await app.drain();

    // Interrupted: guarded but not truncated.
    const mid: string[] = [];
    await store().query((e) => mid.push(String(e.name)), {
      stream: "t-resume",
    });
    expect(mid).toContain("__tombstone__");
    expect(mid).toContain("Resolved");
    expect(archived).toEqual([]);

    // The documented recovery: retry the close. close-cycle.md promises
    // Phase 5 runs archive again, so the retry carries its own archiver
    // (`.archives` is autoclose-scoped; an explicit close supplies one via
    // CloseTarget.archive).
    const retry = await app.close([
      {
        stream: "t-resume",
        archive: async () => {
          archived.push("t-resume");
        },
      },
    ]);
    expect([...retry.truncated.keys()]).toContain("t-resume");
    expect(archived).toEqual(["t-resume"]);

    const after: string[] = [];
    await store().query((e) => after.push(String(e.name)), {
      stream: "t-resume",
    });
    expect(after).toEqual(["__tombstone__"]);
  });

  it("evaluates the live head — a reopened stream is not closed", async () => {
    const closed: CloseResult[] = [];
    const app = act()
      .withState(ticket({ is: "Resolved" }))
      .build({ autoSettle: false });
    app.on("closed", (r) => closed.push(r));

    // Resolved then reopened: the live head is `Opened`, so `is: Resolved`
    // no longer holds and the stream must NOT be closed.
    await app.do("open", { stream: "t2", actor }, {});
    await app.do("resolve", { stream: "t2", actor }, {});
    await app.do("open", { stream: "t2", actor }, {});
    await app.correlate();
    await app.drain();

    expect(closed).toHaveLength(0);
  });

  it("parks on the cooldown instead of closing while `after` has not elapsed", async () => {
    const closed: CloseResult[] = [];
    // 1-minute floor window — far from elapsing during the test, so the
    // terminal event defers rather than closes.
    const app = act()
      .withState(ticket({ is: "Resolved", after: { days: 1 } }))
      .build({ autoSettle: false });
    app.on("closed", (r) => closed.push(r));

    await app.do("open", { stream: "t3", actor }, {});
    await app.do("resolve", { stream: "t3", actor }, {});
    await app.correlate();
    await app.drain();

    expect(closed).toHaveLength(0);
    // The stream's events are still present (deferred, not truncated).
    const events = await app.query_array({ stream: "t3", stream_exact: true });
    expect(events.length).toBeGreaterThan(0);
    expect(events.every((e) => (e.name as string) !== "__tombstone__")).toBe(
      true
    );
  });

  it("does not defer to a PAST due-time when `after` has elapsed but the predicate is unmet", async () => {
    const app = act()
      .withState(ticket({ is: "Resolved", after: { days: 1 } }))
      .build({ autoSettle: false });
    // A non-terminal head (Opened) created 2 days ago — a long-lived open
    // ticket idle past the 1-day cooldown, restored with its source timestamp.
    const two_days_ago = new Date(Date.now() - 2 * 86_400_000);
    await store().restore?.(async (commit) => {
      await commit({
        id: 0,
        name: "Opened",
        data: {},
        stream: "t9",
        version: 0,
        created: two_days_ago,
        meta: { correlation: "c", causation: {} },
      } as never);
    });

    await app.correlate();
    await app.drain();

    // No stream may carry a deferred_at in the PAST — claim only excludes
    // future deferred_at, so a past defer would be re-claimed every cycle
    // (busy loop). The reaction returns and waits for the next event instead.
    const now = Date.now();
    let past_defer = false;
    await store().query_streams((p) => {
      if (p.deferred_at != null && p.deferred_at <= now) past_defer = true;
    });
    expect(past_defer).toBe(false);
  });

  it("closes on the threshold event for a `reaches` policy", async () => {
    const closed: CloseResult[] = [];
    const app = act()
      .withState(ticket({ reaches: 3 }))
      .build({ autoSettle: false });
    app.on("closed", (r) => closed.push(r));

    // Two events: below threshold — no close.
    await app.do("open", { stream: "t4", actor }, {});
    await app.do("resolve", { stream: "t4", actor }, {});
    await app.correlate();
    await app.drain();
    expect(closed).toHaveLength(0);

    // Third event hits the threshold — closes.
    await app.do("open", { stream: "t4", actor }, {});
    await app.correlate();
    await app.drain();
    expect(closed).toHaveLength(1);
    expect(closed[0].truncated.has("t4")).toBe(true);
  });

  // A `__snapshot__` commits at a higher id right after the domain
  // event that tripped the snap predicate. The terminate-only path must key
  // on the domain head/count, not the trailing snapshot — otherwise `is`
  // never matches and `reaches` counts snapshot events toward the threshold.
  it("closes on the terminal event even when a snapshot trails it", async () => {
    const closed: CloseResult[] = [];
    const app = act()
      .withState(
        base()
          .snap((s) => s.patches >= 2)
          .autocloses({ is: "Resolved" })
          .build()
      )
      .build({ autoSettle: false });
    app.on("closed", (r) => closed.push(r));

    // Opened (patches=1), Resolved (patches=2 → a __snapshot__ trails Resolved).
    await app.do("open", { stream: "ts1", actor }, {});
    await app.do("resolve", { stream: "ts1", actor }, {});
    await app.correlate();
    await app.drain();

    expect(closed).toHaveLength(1);
    expect(closed[0].truncated.has("ts1")).toBe(true);
  });

  it("counts only domain events toward `reaches` when snapshots trail", async () => {
    const closed: CloseResult[] = [];
    const app = act()
      .withState(
        base()
          .snap((s) => s.patches >= 2)
          .autocloses({ reaches: 3 })
          .build()
      )
      .build({ autoSettle: false });
    app.on("closed", (r) => closed.push(r));

    // Two domain events (a __snapshot__ trails the 2nd) — the domain count is
    // 2, below the threshold of 3, so the snapshot must NOT inflate it.
    await app.do("open", { stream: "ts2", actor }, {});
    await app.do("resolve", { stream: "ts2", actor }, {});
    await app.correlate();
    await app.drain();
    expect(closed).toHaveLength(0);

    // Third domain event reaches the threshold of 3 real events.
    await app.do("open", { stream: "ts2", actor }, {});
    await app.correlate();
    await app.drain();
    expect(closed).toHaveLength(1);
    expect(closed[0].truncated.has("ts2")).toBe(true);
  });

  it("defensively skips closing when the live head has vanished mid-cycle", async () => {
    // Fault injection: simulate a competing worker truncating the stream
    // between the drain's fetch and the handler's query_stats — the handler
    // sees no live entry and must return without closing (the multi-worker
    // race guard), not throw.
    const closed: CloseResult[] = [];
    const app = act()
      .withState(ticket({ is: "Resolved" }))
      .build({ autoSettle: false });
    app.on("closed", (r) => closed.push(r));

    await app.do("open", { stream: "tz", actor }, {});
    await app.do("resolve", { stream: "tz", actor }, {});
    await app.correlate();

    const s = store();
    const original = s.query_stats.bind(s);
    s.query_stats = (async () => new Map()) as typeof s.query_stats;
    try {
      await app.drain();
    } finally {
      s.query_stats = original;
    }

    expect(closed).toHaveLength(0);
  });

  it("respects the off-hours window — outside it, defers instead of closing", async () => {
    const closed: CloseResult[] = [];
    // A one-hour window that excludes the current hour, so the gate defers.
    const now = new Date();
    const h = now.getUTCHours();
    const start = (h + 2) % 24;
    const end = (h + 3) % 24;
    const app = act()
      .withState(ticket({ is: "Resolved" }))
      .build({
        autoSettle: false,
        autocloseWindow: { start, end, timeZone: "UTC" },
      });
    app.on("closed", (r) => closed.push(r));

    await app.do("open", { stream: "t5", actor }, {});
    await app.do("resolve", { stream: "t5", actor }, {});
    await app.correlate();
    await app.drain();

    expect(closed).toHaveLength(0);
    const events = await app.query_array({ stream: "t5", stream_exact: true });
    expect(events.every((e) => (e.name as string) !== "__tombstone__")).toBe(
      true
    );
  });

  /**
   * The autoclose reactions are synthesized once into the shared registry
   * and handed by reference to every Act built from the same builder — and
   * the documented multi-tenant shape (`extension-points.md`) is exactly
   * one builder built once per tenant. A window captured at synthesis is
   * therefore the first-built tenant's window for everyone.
   *
   * The damaging orientation is the second case: a tenant that restricted
   * closing to a maintenance window gets its streams tombstoned and
   * truncated mid-business-day because another tenant built first.
   */
  describe("the off-hours window is per-Act, not per-builder", () => {
    /** A UTC window that cannot contain "now", whatever the wall clock says. */
    const shut = () => {
      const h = new Date().getUTCHours();
      return { start: (h + 2) % 24, end: (h + 3) % 24, timeZone: "UTC" };
    };

    const resolve_on = async (
      app: { do: Function; correlate: Function; drain: Function },
      stream: string
    ) => {
      await app.do("open", { stream, actor }, {});
      await app.do("resolve", { stream, actor }, {});
      await app.correlate();
      await app.drain();
    };

    it("a second Act built with no window closes immediately", async () => {
      const builder = act().withState(ticket({ is: "Resolved" }));
      // First build declares a window that excludes now.
      const closed_a: CloseResult[] = [];
      const a = builder.build({ autoSettle: false, autocloseWindow: shut() });
      a.on("closed", (r) => closed_a.push(r));
      // Second build declares none at all — "always open".
      const closed_b: CloseResult[] = [];
      const b = builder.build({ autoSettle: false });
      b.on("closed", (r) => closed_b.push(r));

      await resolve_on(a, "w-a");
      await resolve_on(b, "w-b");

      expect(closed_a).toHaveLength(0);
      expect(closed_b).toHaveLength(1);
    });

    it("a second Act built WITH a window still defers, whoever built first", async () => {
      const builder = act().withState(ticket({ is: "Resolved" }));
      const closed_b: CloseResult[] = [];
      const b = builder.build({ autoSettle: false });
      b.on("closed", (r) => closed_b.push(r));
      const closed_a: CloseResult[] = [];
      const a = builder.build({ autoSettle: false, autocloseWindow: shut() });
      a.on("closed", (r) => closed_a.push(r));

      await resolve_on(b, "w-b2");
      await resolve_on(a, "w-a2");

      expect(closed_b).toHaveLength(1);
      // The order is reversed from the case above; the outcome must not be.
      expect(closed_a).toHaveLength(0);
    });

    it("validates a window on every build, not only the first", () => {
      const builder = act().withState(ticket({ is: "Resolved" }));
      builder.build();
      // `check("autoclose", …)` is what parses the window, so a build that
      // skipped it would accept nonsense and fail on the first cycle tick
      // instead of at startup.
      expect(() =>
        builder.build({
          autocloseWindow: { start: 99, end: 3 } as never,
        })
      ).toThrow();
    });

    it("CONTROL — the same invalid window throws on a first build too", () => {
      expect(() =>
        act()
          .withState(ticket({ is: "Resolved" }))
          .build({
            autocloseWindow: { start: 99, end: 3 } as never,
          })
      ).toThrow();
    });
  });

  it("parks an off-window tick until the window opens, then closes", async () => {
    // The re-check is derived from the window itself — no polling
    // cadence. At 00:00 the {2, 6} window is closed and the reaction
    // defers to exactly 02:00; once the clock passes it, the next
    // trigger closes.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    try {
      const closed: CloseResult[] = [];
      const app = act()
        .withState(ticket({ reaches: 2 }))
        .build({
          autoSettle: false,
          autocloseWindow: { start: 2, end: 6, timeZone: "UTC" },
        });
      app.on("closed", (r) => closed.push(r));

      await app.do("open", { stream: "t6", actor }, {});
      await app.do("resolve", { stream: "t6", actor }, {});
      await app.correlate();
      await app.drain();
      expect(closed).toHaveLength(0);

      vi.setSystemTime(new Date("2026-01-01T02:30:00Z"));
      await app.do("open", { stream: "t6", actor }, {});
      await app.drain();
      expect(closed).toHaveLength(1);
      expect(closed[0].truncated.has("t6")).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

/**
 * Rolling-window retention: `.autocloses({ keep })` stages
 * *windowed* closes through the same synthesized reaction — prune the
 * prefix older than `now − keep` behind the closest safe snapshot, defer
 * to `tail.created + keep` otherwise. Only Date is faked so the store
 * and drain keep their real timer behavior.
 */
describe("autoclose rolling window (keep)", () => {
  // Snapshot every 2 patches so streams grow real boundaries.
  function windowed_base() {
    return state({ WTicket: z.object({ n: z.number() }) })
      .init(() => ({ n: 0 }))
      .emits({ Bumped: ZodEmpty, Resolved: ZodEmpty })
      .patch({
        Bumped: (_, s) => ({ n: s.n + 1 }),
        Resolved: (_, s) => s,
      })
      .on({ bump: ZodEmpty })
      .emit(() => ["Bumped", {}])
      .on({ resolve: ZodEmpty })
      .emit(() => ["Resolved", {}])
      .snap((s) => s.patches >= 2);
  }

  const actor = { id: "a", name: "a" };
  const T0 = new Date("2026-01-01T00:00:00Z");

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
  });

  afterEach(async () => {
    vi.useRealTimers();
    await dispose()();
  });

  it("defers while the window holds, prunes once the tail ages out", async () => {
    const closed: CloseResult[] = [];
    const app = act()
      .withState(
        windowed_base()
          .autocloses({ keep: { days: 1 } })
          .build()
      )
      .build({ autoSettle: false });
    app.on("closed", (r) => closed.push(r));

    for (let i = 0; i < 4; i++)
      await app.do("bump", { stream: "k1", actor }, {});
    await app.correlate();
    await app.drain();
    // Everything is younger than the window — deferred, nothing closed.
    expect(closed).toHaveLength(0);

    // Two days later the oldest domain event has aged out. A fresh event
    // re-arms the drain (the deferred due-time has passed, so the parked
    // reaction re-evaluates) and the prune is staged.
    vi.setSystemTime(new Date("2026-01-03T00:00:00Z"));
    await app.do("bump", { stream: "k1", actor }, {});
    await app.drain();

    expect(closed).toHaveLength(1);
    const entry = closed[0].truncated.get("k1");
    expect(entry?.before).toBeInstanceOf(Date);
    expect(entry?.committed.name).toBe("__snapshot__");

    // Prefix pruned behind the boundary snapshot; the stream stays live.
    const events = await app.query_array({
      stream: "k1",
      stream_exact: true,
      with_snaps: true,
      after: -1,
    });
    expect(events[0].name).toBe("__snapshot__");
    expect(events.every((e) => (e.name as string) !== "__tombstone__")).toBe(
      true
    );
    await app.do("bump", { stream: "k1", actor }, {});
  });

  /**
   * The window advances on commits. A prune has to mark its
   * triggering event consumed — otherwise the safety probe, which refuses
   * to delete below the laggiest consumer's watermark, sees this very
   * reaction lagging and caps the prune short — and once it is
   * consumed there is nothing left to redeliver, so nothing wakes the
   * policy again on its own.
   *
   * That is a documented limit, not an accident, and `close-policies.md`
   * § "The window advances on commits" says so. Streams that go quiet are
   * pruned on demand instead, via `app.close([{stream, before}])` — the
   * second case here is that path, proving the data really did qualify.
   */
  it("does not prune again while the stream stays idle", async () => {
    const closed: CloseResult[] = [];
    const app = act()
      .withState(
        windowed_base()
          .autocloses({ keep: { days: 1 } })
          .build()
      )
      .build({ autoSettle: false });
    app.on("closed", (r) => closed.push(r));

    for (let i = 0; i < 4; i++)
      await app.do("bump", { stream: "idle-1", actor }, {});
    await app.correlate();
    await app.drain();
    vi.setSystemTime(new Date("2026-01-03T00:00:00Z"));
    await app.do("bump", { stream: "idle-1", actor }, {});
    await app.drain();
    expect(closed).toHaveLength(1);

    // Two more days with no commits. The day-2 survivors have aged out of
    // the one-day window, so a prune WOULD be productive — but nothing
    // triggers the reaction.
    vi.setSystemTime(new Date("2026-01-05T00:00:00Z"));
    await app.correlate();
    await app.drain();
    expect(closed).toHaveLength(1);
  });

  it("an on-demand close prunes the idle stream the reaction left alone", async () => {
    const closed: CloseResult[] = [];
    const app = act()
      .withState(
        windowed_base()
          .autocloses({ keep: { days: 1 } })
          .build()
      )
      .build({ autoSettle: false });
    app.on("closed", (r) => closed.push(r));

    for (let i = 0; i < 4; i++)
      await app.do("bump", { stream: "idle-2", actor }, {});
    await app.correlate();
    await app.drain();
    // Enough day-2 traffic to leave a snapshot below the later cutoff —
    // a windowed prune needs a boundary snapshot to prune behind.
    vi.setSystemTime(new Date("2026-01-03T00:00:00Z"));
    for (let i = 0; i < 4; i++)
      await app.do("bump", { stream: "idle-2", actor }, {});
    await app.correlate();
    await app.drain();
    const after_reaction = closed.length;

    // The operator's path: find the stream by its head age, prune it with
    // the same windowed form the reaction stages.
    vi.setSystemTime(new Date("2026-01-05T00:00:00Z"));
    const cutoff = new Date(Date.now() - 86_400_000);
    const stats = await store().query_stats(["idle-2"], { tail: true });
    expect(stats.get("idle-2")!.head.created < cutoff).toBe(true);
    const result = await app.close([{ stream: "idle-2", before: cutoff }]);

    // It really did qualify — which is what makes the case above a
    // limitation of the trigger, not of the data.
    expect(result.truncated.get("idle-2")?.before).toBeInstanceOf(Date);
    expect(closed).toHaveLength(after_reaction + 1);
  });

  it("an on-demand close archives only through the target's own archive, never the state's .archives", async () => {
    const declared: string[] = [];
    const passed: Array<{ stream: string; before: Date }> = [];
    const app = act()
      .withState(
        windowed_base()
          .autocloses({ keep: { days: 1 } })
          .archives(async (stream) => {
            declared.push(stream);
          })
          .build()
      )
      .build({ autoSettle: false });

    for (const stream of ["idle-3", "idle-4"])
      for (let i = 0; i < 4; i++) await app.do("bump", { stream, actor }, {});
    await app.correlate();
    await app.drain();
    vi.setSystemTime(new Date("2026-01-03T00:00:00Z"));
    for (const stream of ["idle-3", "idle-4"])
      for (let i = 0; i < 4; i++) await app.do("bump", { stream, actor }, {});
    await app.correlate();
    await app.drain();
    const declared_by_reaction = declared.length;

    vi.setSystemTime(new Date("2026-01-05T00:00:00Z"));
    const cutoff = new Date(Date.now() - 86_400_000);
    const result = await app.close([
      // No archive on the target: the prune runs without one.
      { stream: "idle-3", before: cutoff },
      // An explicit archive is the only one the on-demand path calls.
      {
        stream: "idle-4",
        before: cutoff,
        archive: async () => {
          passed.push({ stream: "idle-4", before: cutoff });
        },
      },
    ]);

    expect(result.truncated.get("idle-3")?.before).toBeInstanceOf(Date);
    expect(result.truncated.get("idle-4")?.before).toBeInstanceOf(Date);
    expect(declared).toHaveLength(declared_by_reaction);
    expect(passed).toEqual([{ stream: "idle-4", before: cutoff }]);
  });

  it("passes the cutoff to the archiver on a windowed close", async () => {
    const calls: Array<{ stream: string; before?: Date }> = [];
    const app = act()
      .withState(
        windowed_base()
          .autocloses({ keep: { days: 1 } })
          .archives(async (stream, _head, before) => {
            calls.push({ stream, before });
          })
          .build()
      )
      .build({ autoSettle: false });

    for (let i = 0; i < 4; i++)
      await app.do("bump", { stream: "k2", actor }, {});
    await app.correlate();
    await app.drain();
    expect(calls).toHaveLength(0);

    vi.setSystemTime(new Date("2026-01-03T00:00:00Z"));
    await app.do("bump", { stream: "k2", actor }, {});
    await app.drain();

    expect(calls).toHaveLength(1);
    expect(calls[0].stream).toBe("k2");
    expect(calls[0].before).toBeInstanceOf(Date);
  });

  it("terminate and prune stay independent — `is` full-closes even with keep declared", async () => {
    const closed: CloseResult[] = [];
    const app = act()
      .withState(
        windowed_base()
          .autocloses({ is: "Resolved", keep: { days: 1 } })
          .build()
      )
      .build({ autoSettle: false });
    app.on("closed", (r) => closed.push(r));

    // Two bumps fire the snap predicate; the resolve lands after the
    // snapshot so the stream head is the terminal domain event (a
    // trailing snapshot would defer the guarded full close to the next
    // trigger).
    await app.do("bump", { stream: "k3", actor }, {});
    await app.do("bump", { stream: "k3", actor }, {});
    await app.do("resolve", { stream: "k3", actor }, {});
    await app.correlate();
    await app.drain();

    expect(closed).toHaveLength(1);
    const entry = closed[0].truncated.get("k3");
    expect(entry?.before).toBeUndefined();
    expect(entry?.committed.name).toBe("__tombstone__");
  });

  describe("keep with a time-gated terminate", () => {
    const policy = {
      is: "Resolved",
      after: { days: 90 },
      keep: { days: 30 },
    } as const;
    const day = (n: number) => new Date(T0.getTime() + n * 86_400_000);
    const run = async (app: {
      correlate(): Promise<unknown>;
      drain(): Promise<unknown>;
    }) => {
      await app.correlate();
      await app.drain();
    };

    function resolved_after_prune() {
      const closed: CloseResult[] = [];
      const app = act()
        .withState(windowed_base().autocloses(policy).build())
        .build({ autoSettle: false });
      app.on("closed", (r) => closed.push(r));
      const full = () =>
        closed.some(
          (r) => r.truncated.get("t")?.committed.name === "__tombstone__"
        );
      const pruned = () =>
        closed.filter((r) => r.truncated.get("t")?.before !== undefined).length;
      return { app, closed, full, pruned };
    }

    it("closes a stream that went quiet right after a prune", async () => {
      const { app, full, pruned } = resolved_after_prune();
      await app.do("bump", { stream: "t", actor }, {});
      await app.do("bump", { stream: "t", actor }, {});
      await run(app);

      vi.setSystemTime(day(40));
      await app.do("resolve", { stream: "t", actor }, {});
      await run(app);
      expect(pruned()).toBe(1);
      expect(full()).toBe(false);

      vi.setSystemTime(day(129));
      await run(app);
      expect(full()).toBe(false);

      vi.setSystemTime(day(131));
      await run(app);
      await run(app);
      expect(full()).toBe(true);
    });

    it("keeps the terminal head when the only snapshot is above it", async () => {
      const { app, full } = resolved_after_prune();
      await app.do("bump", { stream: "t", actor }, {});
      await app.do("resolve", { stream: "t", actor }, {});
      await run(app);

      vi.setSystemTime(day(40));
      await run(app);
      vi.setSystemTime(day(41));
      await run(app);
      const [head] = await app.query_array({
        stream: "t",
        names: ["Resolved"],
      });
      expect(head?.name).toBe("Resolved");

      vi.setSystemTime(day(91));
      await run(app);
      await run(app);
      expect(full()).toBe(true);
    });

    it("keeps pruning a busy stream while the terminate waits", async () => {
      const { app, full, pruned } = resolved_after_prune();
      for (const d of [0, 40, 41, 80, 81]) {
        vi.setSystemTime(day(d));
        await app.do("bump", { stream: "t", actor }, {});
        await app.do("bump", { stream: "t", actor }, {});
        await run(app);
      }
      expect(pruned()).toBeGreaterThanOrEqual(2);
      expect(full()).toBe(false);
    });

    it("lets app.close close the stream while the terminate waits", async () => {
      const { app, full, pruned } = resolved_after_prune();
      await app.do("bump", { stream: "t", actor }, {});
      await app.do("bump", { stream: "t", actor }, {});
      await run(app);

      vi.setSystemTime(day(40));
      await app.do("resolve", { stream: "t", actor }, {});
      await run(app);
      expect(pruned()).toBe(1);

      await app.close([{ stream: "t" }]);
      expect(full()).toBe(true);

      // The parked visit still comes due, and finds nothing left to do.
      vi.setSystemTime(day(41));
      await run(app);
      await expect(app.drain()).resolves.toBeDefined();
    });
  });

  it("doesn't let a parked autoclose refuse app.close", async () => {
    const app = act()
      .withState(
        windowed_base()
          .autocloses({ after: { days: 90 } })
          .build()
      )
      .build({ autoSettle: false });
    await app.do("bump", { stream: "p", actor }, {});
    await app.correlate();
    await app.drain();
    const result = await app.close([{ stream: "p" }]);
    expect(result.skipped).toEqual([]);
    expect(result.truncated.has("p")).toBe(true);
  });

  it("skips the prune when no snapshot qualifies, retrying next trigger", async () => {
    const closed: CloseResult[] = [];
    const app = act()
      .withState(
        windowed_base()
          .autocloses({ keep: { days: 1 } })
          .build()
      )
      .build({ autoSettle: false });
    app.on("closed", (r) => closed.push(r));

    // A single event — the snap predicate (patches >= 2) never fired,
    // so there is no boundary to prune behind.
    await app.do("bump", { stream: "k4", actor }, {});
    await app.correlate();
    await app.drain();

    // A fresh event re-arms the drain. It also fires the snap predicate
    // (patches >= 2), but the new snapshot's `created` is *inside* the
    // window, so it never qualifies as a boundary — the prune still
    // no-ops and the stream is reported skipped.
    vi.setSystemTime(new Date("2026-01-03T00:00:00Z"));
    await app.do("bump", { stream: "k4", actor }, {});
    await app.drain();

    expect(closed).toHaveLength(1);
    expect(closed[0].truncated.size).toBe(0);
    expect(closed[0].skipped).toEqual(["k4"]);
    const events = await app.query_array({ stream: "k4", stream_exact: true });
    expect(events).toHaveLength(2);
  });
});

describe("autoclose runs only on the events that can close", () => {
  function base() {
    return state({ Ticket: z.object({ open: z.boolean() }) })
      .init(() => ({ open: false }))
      .emits({ Opened: ZodEmpty, Resolved: ZodEmpty, Closed: ZodEmpty })
      .patch({
        Opened: () => ({ open: true }),
        Resolved: () => ({ open: false }),
        Closed: () => ({ open: false }),
      })
      .on({ open: ZodEmpty })
      .emit(() => ["Opened", {}])
      .on({ resolve: ZodEmpty })
      .emit(() => ["Resolved", {}])
      .on({ shut: ZodEmpty })
      .emit(() => ["Closed", {}])
      .snap(() => false);
  }

  const actor = { id: "a", name: "a" };
  const T0 = new Date("2026-01-01T00:00:00Z");

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
  });

  afterEach(async () => {
    vi.useRealTimers();
    await dispose()();
  });

  async function autoclose_targets() {
    const targets: string[] = [];
    await store().query_streams((p) => {
      if (p.stream.startsWith("__autoclose__:")) targets.push(p.stream);
    });
    return targets;
  }

  it.each([
    { is: "Resolved", after: { days: 1 } },
    { is: ["Resolved", "Closed"] },
    { or: { is: "Resolved" } },
    { is: "Resolved", or: { is: "Closed" } },
    { is: "Resolved", reaches: 5 },
  ] as const)(
    "a non-terminal event subscribes nothing under %j",
    async (policy) => {
      const app = act()
        .withState(base().autocloses(policy).build())
        .build({ autoSettle: false });
      await app.do("open", { stream: "t1", actor }, {});
      await app.correlate();
      await app.drain();
      expect(await autoclose_targets()).toEqual([]);

      await app.do("resolve", { stream: "t1", actor }, {});
      await app.correlate();
      expect(await autoclose_targets()).toEqual(["__autoclose__:t1"]);
    }
  );

  it.each([
    { after: { days: 1 } },
    { reaches: 5 },
    { keep: { days: 1 } },
    { is: "Resolved", or: { after: { days: 1 } } },
    { is: "Resolved", or: { reaches: 5 } },
    { is: "Resolved", keep: { days: 1 } },
  ] as const)("any event subscribes under %j", async (policy) => {
    const app = act()
      .withState(base().autocloses(policy).build())
      .build({ autoSettle: false });
    await app.do("open", { stream: "t1", actor }, {});
    await app.correlate();
    expect(await autoclose_targets()).toEqual(["__autoclose__:t1"]);
  });

  it("refuses an `is` event another state owns", () => {
    const order = state({ Order: z.object({ shipped: z.boolean() }) })
      .init(() => ({ shipped: false }))
      .emits({ Shipped: ZodEmpty })
      .patch({ Shipped: () => ({ shipped: true }) })
      .on({ ship: ZodEmpty })
      .emit(() => ["Shipped", {}])
      .build();
    expect(() =>
      act()
        .withState(base().autocloses({ is: "Shipped" }).build())
        .withState(order)
        .build({ autoSettle: false })
    ).toThrow(/closes on event "Shipped".*doesn't declare that event/);
  });

  it.each([
    [{ is: "Resolvd" }],
    [{ reaches: 10, or: { is: ["Closed", "Resolvd"] } }],
  ])("refuses an `is` event the state doesn't declare, policy %j", (policy) => {
    expect(() =>
      act()
        .withState(base().autocloses(policy).build())
        .build({ autoSettle: false })
    ).toThrow(/closes on event "Resolvd".*doesn't declare that event/);
  });

  it("refuses an `is` event a newer version replaced", () => {
    const versioned = state({ Order: z.object({ done: z.boolean() }) })
      .init(() => ({ done: false }))
      .emits({ Placed: ZodEmpty, Resolved: ZodEmpty, Resolved_v2: ZodEmpty })
      .patch({
        Placed: () => ({ done: false }),
        Resolved: () => ({ done: true }),
        Resolved_v2: () => ({ done: true }),
      })
      .on({ place: ZodEmpty })
      .emit(() => ["Placed", {}])
      .on({ finish: ZodEmpty })
      .emit(() => ["Resolved_v2", {}]);
    expect(() =>
      act()
        .withState(versioned.autocloses({ is: "Resolved" }).build())
        .build({ autoSettle: false })
    ).toThrow(/deprecated event "Resolved".*"Resolved_v2"/);
    expect(() =>
      act()
        .withState(versioned.autocloses({ is: "Resolved_v2" }).build())
        .build({ autoSettle: false })
    ).not.toThrow();
  });

  it("closes streams that ended on either version when `is` names both", async () => {
    const closed: string[] = [];
    const track = (r: CloseResult) => closed.push(...r.truncated.keys());
    const before = act()
      .withState(
        base()
          .autocloses({ is: "Resolved", after: { days: 30 } })
          .build()
      )
      .build({ autoSettle: false });
    before.on("closed", track);
    await before.do("resolve", { stream: "old", actor }, {});
    await before.correlate();
    await before.drain();

    // Ten days in, a deploy adds the new version.
    vi.setSystemTime(new Date(T0.getTime() + 10 * 86_400_000));
    const app = act()
      .withState(
        state({ Ticket: z.object({ open: z.boolean() }) })
          .init(() => ({ open: false }))
          .emits({ Resolved: ZodEmpty, Resolved_v2: ZodEmpty })
          .patch({
            Resolved: () => ({ open: false }),
            Resolved_v2: () => ({ open: false }),
          })
          .on({ resolve: ZodEmpty })
          .emit(() => ["Resolved_v2", {}])
          .autocloses({
            is: ["Resolved", "Resolved_v2"],
            after: { days: 30 },
          })
          .build()
      )
      .build({ autoSettle: false });
    app.on("closed", track);
    await app.do("resolve", { stream: "new", actor }, {});
    await app.correlate();
    await app.drain();
    expect(closed).toEqual([]);

    for (const [day, expected] of [
      [31, ["old"]],
      [41, ["old", "new"]],
    ] as const) {
      vi.setSystemTime(new Date(T0.getTime() + day * 86_400_000));
      await app.correlate();
      await app.drain();
      expect(closed).toEqual(expected);
    }
  });

  it("closes a stream subscribed by a non-terminal event before an upgrade", async () => {
    // A policy that runs on every event subscribes the target on `Opened`,
    // as every policy did before.
    const before = act()
      .withState(
        base()
          .autocloses({ is: "Resolved", or: { reaches: 100 } })
          .build()
      )
      .build({ autoSettle: false });
    await before.do("open", { stream: "t1", actor }, {});
    await before.correlate();
    await before.drain();
    expect(await autoclose_targets()).toEqual(["__autoclose__:t1"]);

    // The same store, now under an `is`-only policy.
    const closed: CloseResult[] = [];
    const app = act()
      .withState(
        base()
          .autocloses({ is: "Resolved", after: { days: 1 } })
          .build()
      )
      .build({ autoSettle: false });
    app.on("closed", (r) => closed.push(r));
    await app.do("open", { stream: "t1", actor }, {});
    await app.do("open", { stream: "t1", actor }, {});
    await app.correlate();
    await app.drain();
    await app.do("resolve", { stream: "t1", actor }, {});
    await app.correlate();
    await app.drain();
    expect(closed).toHaveLength(0);

    vi.setSystemTime(new Date(T0.getTime() + 2 * 86_400_000));
    await app.correlate();
    await app.drain();
    expect(closed.flatMap((r) => [...r.truncated.keys()])).toEqual(["t1"]);
    let blocked = false;
    await store().query_streams((p) => {
      if (p.blocked) blocked = true;
    });
    expect(blocked).toBe(false);
  });

  it.each(["first", "second"])(
    "runs on an `is` event another partial of the state declares, policy %s",
    async (order) => {
      const Ticket = z.object({ open: z.boolean() });
      const opening = state({ Ticket })
        .init(() => ({ open: false }))
        .emits({ Opened: ZodEmpty })
        .patch({ Opened: () => ({ open: true }) })
        .on({ open: ZodEmpty })
        .emit(() => ["Opened", {}])
        .autocloses({ is: "Resolved" })
        .build();
      const resolving = state({ Ticket })
        .init(() => ({ open: false }))
        .emits({ Resolved: ZodEmpty })
        .patch({ Resolved: () => ({ open: false }) })
        .on({ resolve: ZodEmpty })
        .emit(() => ["Resolved", {}])
        .build();
      const closed: CloseResult[] = [];
      const app =
        order === "first"
          ? act()
              .withState(opening)
              .withState(resolving)
              .build({ autoSettle: false })
          : act()
              .withState(resolving)
              .withState(opening)
              .build({ autoSettle: false });
      app.on("closed", (r) => closed.push(r));
      await app.do("open", { stream: "t1", actor }, {});
      await app.correlate();
      await app.drain();
      expect(await autoclose_targets()).toEqual([]);
      await app.do("resolve", { stream: "t1", actor }, {});
      await app.correlate();
      await app.drain();
      expect(closed.flatMap((r) => [...r.truncated.keys()])).toEqual(["t1"]);
    }
  );

  it("closes once the window after the terminal event passes", async () => {
    const closed: CloseResult[] = [];
    const app = act()
      .withState(
        base()
          .autocloses({ is: "Resolved", after: { days: 1 } })
          .build()
      )
      .build({ autoSettle: false });
    app.on("closed", (r) => closed.push(r));
    await app.do("open", { stream: "t1", actor }, {});
    await app.do("resolve", { stream: "t1", actor }, {});
    await app.correlate();
    await app.drain();
    expect(closed).toHaveLength(0);

    vi.setSystemTime(new Date(T0.getTime() + 2 * 86_400_000));
    await app.correlate();
    await app.drain();
    expect(closed.flatMap((r) => [...r.truncated.keys()])).toEqual(["t1"]);
  });

  it("a later non-terminal event still keeps the stream open", async () => {
    const closed: CloseResult[] = [];
    const app = act()
      .withState(
        base()
          .autocloses({ is: "Resolved", after: { days: 1 } })
          .build()
      )
      .build({ autoSettle: false });
    app.on("closed", (r) => closed.push(r));
    await app.do("open", { stream: "t1", actor }, {});
    await app.do("resolve", { stream: "t1", actor }, {});
    await app.correlate();
    await app.drain();
    await app.do("open", { stream: "t1", actor }, {});

    vi.setSystemTime(new Date(T0.getTime() + 2 * 86_400_000));
    await app.correlate();
    await app.drain();
    expect(closed).toHaveLength(0);
  });
});
