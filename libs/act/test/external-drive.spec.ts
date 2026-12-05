import { z } from "zod";
import { InMemoryCache } from "../src/adapters/in-memory-cache.js";
import { InMemoryStore } from "../src/adapters/in-memory-store.js";
import { act, dispose, state } from "../src/index.js";

/**
 * The reaction pipeline driven only from outside: no settle on commit, no
 * listener, no poll, and a new Act per invocation over one store, the way a
 * cron job, a queue trigger or a serverless function runs it. Everything the
 * pipeline needs between invocations lives in the store.
 */

const Counter = state({ Counter: z.object({ n: z.number() }) })
  .init(() => ({ n: 0 }))
  .emits({ Bumped: z.object({}) })
  .patch({ Bumped: (_e, s) => ({ n: s.n + 1 }) })
  .on({ bump: z.object({}) })
  .emit("Bumped")
  .build();

const actor = { id: "a", name: "a" };
const BACKOFF_MS = 60_000;

// One invocation's work: read every new event, then drain until a pass
// leases nothing.
const drive = async (app: {
  correlate: (query: { limit: number }) => Promise<unknown>;
  drain: () => Promise<{ leased: unknown[] }>;
}) => {
  await app.correlate({ limit: 0 });
  while ((await app.drain()).leased.length > 0);
};

afterEach(async () => {
  vi.useRealTimers();
  await dispose()();
});

describe("a pipeline driven only by external calls", () => {
  it("resumes from the store on every invocation: deliveries, backoff, retry budget and blocks", async () => {
    // Only `Date` is faked; the backoff is longer than the test, so no
    // in-process wake can fire between invocations, as in a frozen process.
    vi.useFakeTimers({ toFake: ["Date"] });
    const store = new InMemoryStore();
    const attempts: Record<string, number> = {};
    const invocation = () =>
      act()
        .withState(Counter)
        .on("Bumped")
        .do(
          async function react(_e, stream) {
            attempts[stream] = (attempts[stream] ?? 0) + 1;
            if (stream === "t-poison") throw new Error("always fails");
            if (stream === "t-flaky" && attempts[stream] === 1)
              throw new Error("fails once");
          },
          {
            maxRetries: 2,
            blockOnError: true,
            backoff: { strategy: "fixed", baseMs: BACKOFF_MS },
          }
        )
        .to((event) => ({ target: `t-${event.stream}`, source: event.stream }))
        .build({
          autoSettle: false,
          listen: false,
          // A cold start: a new cache each time, the store shared.
          scoped: { store, cache: new InMemoryCache() },
        });

    // 1. Commits run nothing by themselves; the drive delivers each once.
    let app = invocation();
    for (const stream of ["ok", "flaky", "poison"])
      await app.do("bump", { stream, actor }, {});
    expect(attempts).toEqual({});
    await drive(app);
    expect(attempts).toEqual({ "t-ok": 1, "t-flaky": 1, "t-poison": 1 });

    // 2. A new instance inside the backoff window claims nothing.
    app = invocation();
    await drive(app);
    expect(attempts).toEqual({ "t-ok": 1, "t-flaky": 1, "t-poison": 1 });

    // 3. Past the window, the next instance retries both, and nothing else.
    vi.setSystemTime(Date.now() + BACKOFF_MS + 1);
    app = invocation();
    await drive(app);
    expect(attempts).toEqual({ "t-ok": 1, "t-flaky": 2, "t-poison": 2 });

    // 4. The budget carried over: the third attempt blocks the stream.
    vi.setSystemTime(Date.now() + BACKOFF_MS + 1);
    app = invocation();
    await drive(app);
    expect(attempts["t-poison"]).toBe(3);
    expect((await app.blocked_streams()).map((b) => b.stream)).toEqual([
      "t-poison",
    ]);

    // 5. Later invocations deliver only new events, and leave the block.
    vi.setSystemTime(Date.now() + BACKOFF_MS + 1);
    app = invocation();
    await app.do("bump", { stream: "ok", actor }, {});
    await drive(app);
    expect(attempts).toEqual({ "t-ok": 2, "t-flaky": 2, "t-poison": 3 });
  });
});
