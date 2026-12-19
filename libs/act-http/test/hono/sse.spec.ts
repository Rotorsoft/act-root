/**
 * SSE wiring on the auto-generated Hono surface. Covers the
 * subscription-open / cached-state / patch / disconnect lifecycle
 * plus the error paths the cap counter and missing-stream guard
 * produce. Run end-to-end through `app.request()` so no live server
 * is needed.
 */
import { act, projection, sensitive, state, ZodEmpty } from "@rotorsoft/act";
import { fixture } from "@rotorsoft/act/test";
import { testClient } from "hono/testing";
import { assert, describe, expect, vi } from "vitest";
import { z } from "zod";
import { hono } from "../../src/hono/index.js";
import { BroadcastChannel } from "../../src/sse/index.js";

const Calculator = state({
  Calculator: z.object({ display: z.string() }),
})
  .init(() => ({ display: "" }))
  .emits({
    KeyPressed: z.object({ key: z.string() }),
    Cleared: ZodEmpty,
  })
  .patch({
    KeyPressed: ({ data }, s) => ({ display: s.display + data.key }),
    Cleared: () => ({ display: "" }),
  })
  .on({ PressKey: z.object({ key: z.string().min(1) }) })
  .emit((a) => ["KeyPressed", { key: a.key }])
  .on({ Clear: ZodEmpty })
  .emit(() => ["Cleared", {}])
  .build();

const Ticket = state({
  Ticket: z.object({ title: z.string() }),
})
  .init(() => ({ title: "" }))
  .emits({ TicketOpened: z.object({ title: z.string() }) })
  .patch({ TicketOpened: ({ data }) => ({ title: data.title }) })
  .on({ OpenTicket: z.object({ title: z.string() }) })
  .emit((a) => ["TicketOpened", { title: a.title }])
  .build();

const builder = act().withState(Calculator).withState(Ticket);
const test = fixture(builder);

// `any`: tests intentionally use a wide channel shape so the helper composes with empty and typed states alike
const default_options = (channel: BroadcastChannel<any>) => ({
  actor: () => ({ id: "u-1", name: "alice" }),
  stream: () => "calc-1",
  sse: { channel },
});

/**
 * Drain SSE frames from a streamed `Response`. Resolves on the first
 * `expected` event names that arrive, or rejects after `timeoutMs`
 * if the stream is too slow / blocked. Closes the underlying reader
 * before returning so the server-side stream sees a disconnect.
 */
async function read_sse_frames(
  res: Response,
  expected: ReadonlyArray<string>,
  timeoutMs = 10_000
): Promise<{ event: string; data: string }[]> {
  const reader = res.body?.getReader();
  if (!reader) throw new Error("response has no body");
  const decoder = new TextDecoder();
  const frames: { event: string; data: string }[] = [];
  let buffer = "";
  const deadline = Date.now() + timeoutMs;
  // Kept across waits: a read left behind would take the next chunk with it.
  let reading = reader.read();

  try {
    while (frames.length < expected.length) {
      if (Date.now() > deadline) {
        throw new Error(
          `timed out waiting for SSE frames; got ${frames
            .map((f) => f.event)
            .join(",")}, expected ${expected.join(",")}`
        );
      }
      const read_result = await Promise.race([
        reading,
        new Promise<{ done: true; value: undefined }>((resolve) =>
          setTimeout(() => resolve({ done: true, value: undefined }), 50)
        ),
      ]);
      if (read_result.done) continue;
      reading = reader.read();
      buffer += decoder.decode(read_result.value, { stream: true });
      const parts = buffer.split("\n\n");
      buffer = parts.pop() ?? "";
      for (const part of parts) {
        const lines = part.split("\n");
        let event = "message";
        let data = "";
        for (const line of lines) {
          if (line.startsWith("event:")) event = line.slice(6).trim();
          else if (line.startsWith("data:")) data = line.slice(5).trim();
        }
        frames.push({ event, data });
        if (frames.length >= expected.length) break;
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return frames;
}

describe("hono(app, { sse }) — generated SSE endpoints", () => {
  test("emits one GET /sse/<stateName> per unique state name", ({ app }) => {
    const channel = new BroadcastChannel();
    const api = hono(app, default_options(channel));
    const sse_paths = Array.from(
      new Set(
        api.routes
          .filter((r) => r.method === "GET" && r.path.startsWith("/api/sse/"))
          .map((r) => r.path)
      )
    ).sort();
    expect(sse_paths).toEqual(["/api/sse/Calculator", "/api/sse/Ticket"]);
  });

  test("no /sse/* routes when sse option is absent", ({ app }) => {
    const api = hono(app, {
      actor: () => ({ id: "u-1", name: "alice" }),
      stream: () => "calc-1",
    });
    const sse_paths = api.routes.filter(
      (r) => r.method === "GET" && r.path.startsWith("/api/sse/")
    );
    expect(sse_paths).toEqual([]);
  });

  test("missing ?stream query returns 400 / BAD_REQUEST", async ({ app }) => {
    const channel = new BroadcastChannel();
    const api = hono(app, default_options(channel));
    const res = await testClient(api).api.sse.Calculator.$get({
      query: { stream: "" },
    });
    assert(res.status === 400);
    const body = await res.json();
    expect(body.code).toBe("BAD_REQUEST");
  });

  test("yields cached state on open, then patches as they publish", async ({
    app: _app,
  }) => {
    const channel = new BroadcastChannel<{ _v: number; display: string }>();
    channel.publish("calc-1", { _v: 1, display: "1" }, [{ display: "1" }]);

    const api = hono(_app, default_options(channel));
    const res = await api.request("/api/sse/Calculator?stream=calc-1");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");

    // Publish a follow-up patch so the subscriber has something to drain.
    setTimeout(() => {
      channel.publish("calc-1", { _v: 2, display: "12" }, [{ display: "12" }]);
    }, 10);

    const frames = await read_sse_frames(res, ["state", "patch"]);
    expect(frames[0].event).toBe("state");
    expect(JSON.parse(frames[0].data)).toMatchObject({
      _v: 1,
      display: "1",
    });
    expect(frames[1].event).toBe("patch");
  });

  test("connection cap returns 503 with Retry-After when full", async ({
    app: _app,
  }) => {
    const channel = new BroadcastChannel<{ _v: number; display: string }>();
    const api = hono(_app, {
      actor: () => ({ id: "u-1", name: "alice" }),
      stream: () => "calc-1",
      sse: { channel, maxConnections: 1 },
    });

    const first = await api.request("/api/sse/Calculator?stream=calc-1");
    expect(first.status).toBe(200);

    const blocked = await testClient(api).api.sse.Calculator.$get({
      query: { stream: "calc-1" },
    });
    assert(blocked.status === 503);
    expect(blocked.headers.get("Retry-After")).toBe("1");
    const body = await blocked.json();
    expect(body.code).toBe("SSE_BUSY");

    await first.body?.cancel();
  });

  test("releasing a connection allows a new one through", async ({
    app: _app,
  }) => {
    const counts: number[] = [];
    const channel = new BroadcastChannel<{ _v: number; display: string }>();
    const api = hono(_app, {
      actor: () => ({ id: "u-1", name: "alice" }),
      stream: () => "calc-1",
      sse: { channel, maxConnections: 1, onConnections: (n) => counts.push(n) },
    });

    const first = await api.request("/api/sse/Calculator?stream=calc-1");
    expect(first.status).toBe(200);

    // Cancel the first reader → server sees abort → counter releases.
    await first.body?.cancel();
    // The release follows the body's cancel through Hono's abort, which a
    // loaded runner can take past waitFor's one-second default.
    await vi.waitFor(() => expect(counts).toEqual([1, 0]), { timeout: 5_000 });

    const next = await api.request("/api/sse/Calculator?stream=calc-1");
    expect(next.status).toBe(200);
    await next.body?.cancel();
  });

  test("401 when the actor extractor throws", async ({ app: _app }) => {
    const channel = new BroadcastChannel();
    const api = hono(_app, {
      actor: () => {
        throw new Error("nope");
      },
      stream: () => "calc-1",
      sse: { channel },
    });
    const res = await api.request("/api/sse/Calculator?stream=calc-1");
    expect(res.status).toBe(401);
  });

  test("heartbeat ping fires once heartbeatMs elapses", async ({
    app: _app,
  }) => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const channel = new BroadcastChannel<{ _v: number; display: string }>();
    channel.publish("calc-1", { _v: 1, display: "1" }, [{ display: "1" }]);
    const api = hono(_app, {
      actor: () => ({ id: "u-1", name: "alice" }),
      stream: () => "calc-1",
      sse: { channel, heartbeatMs: 15_000 },
    });
    const res = await api.request("/api/sse/Calculator?stream=calc-1");
    expect(res.status).toBe(200);
    const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
    let text = "";
    const pump = (async () => {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        text += value;
      }
    })();
    const pings = () => text.split("event: ping").length - 1;
    try {
      // The cached state arrives first; nothing is published after it.
      await vi.waitFor(() => expect(text).toContain("event: state"));
      await vi.advanceTimersByTimeAsync(14_000);
      expect(text).toContain("event: state");
      expect(pings()).toBe(0);
      await vi.advanceTimersByTimeAsync(1_500);
      expect(pings()).toBe(1);
      await vi.advanceTimersByTimeAsync(15_000);
      expect(pings()).toBe(2);
    } finally {
      vi.useRealTimers();
      await reader.cancel();
      await pump;
    }
  });

  test("heartbeat-write rejection is swallowed (catch path)", async ({
    app: _app,
  }) => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const channel = new BroadcastChannel<{ _v: number; display: string }>();
    const api = hono(_app, {
      actor: () => ({ id: "u-1", name: "alice" }),
      stream: () => "calc-1",
      sse: { channel, heartbeatMs: 15_000 },
    });
    const res = await api.request("/api/sse/Calculator?stream=calc-1");
    expect(res.status).toBe(200);
    // Cancel the consumer-side body so the underlying writable
    // closes; subsequent `writeSSE` calls reject. Then advance the
    // fake interval to fire the heartbeat — its write rejects and
    // the production handler's `.catch(() => undefined)` guard
    // swallows the rejection.
    await res.body?.cancel();
    await vi.advanceTimersByTimeAsync(16_000);
    vi.useRealTimers();
  });
});

describe("hono sse — a state with sensitive events", () => {
  const Registered = z.object({ email: sensitive(z.string()) });
  const User = state({ User: z.object({ email: z.string().optional() }) })
    .init(() => ({}))
    .emits({ Registered })
    .patch({ Registered: ({ data }) => ({ email: data.email }) })
    .on({ register: Registered })
    .emit((p) => ["Registered", p])
    .build();
  const user_test = fixture(act().withState(User));

  user_test(
    "is refused, since the broadcast would send one actor's view to everyone",
    ({ app }) => {
      expect(() => hono(app, default_options(new BroadcastChannel()))).toThrow(
        /state "User" can't be served over SSE: its events "Registered"/
      );
    }
  );

  user_test("is generated normally when sse is off", async ({ app }) => {
    const { sse: _, ...no_sse } = default_options(new BroadcastChannel());
    const res = await hono(app, no_sse).request("/sse/User?stream=u1");
    expect(res.status).toBe(404);
  });
});

describe("hono sse — a caller-addressed state's subscription", () => {
  test("opens only a stream that matches the state's pattern", async ({
    app,
  }) => {
    const api = hono(app, {
      actor: () => ({ id: "u-1", name: "alice" }),
      stream: () => "calc-1",
      streams: { Calculator: /^calc-\d+$/ },
      sse: { channel: new BroadcastChannel() },
    });
    const refused = await api.request("/api/sse/Calculator?stream=ticket-1");
    expect(refused.status).toBe(422);
    expect(await refused.json()).toEqual({
      error: "InvalidStream",
      detail: '"ticket-1" is not a stream of Calculator',
      code: "INVALID_STREAM",
    });
    const opened = await api.request("/api/sse/Calculator?stream=calc-1");
    expect(opened.status).toBe(200);
    await opened.body?.cancel();
  });
});

describe("hono sse — publish, $settled and onConnections", () => {
  const Added = z.object({ by: z.number() });
  const Tally = state({ Tally: z.object({ n: z.number() }) })
    .init(() => ({ n: 0 }))
    .emits({ Added })
    .patch({ Added: ({ data }, s) => ({ n: s.n + data.by }) })
    .on({ add: Added })
    .emit((a) => ["Added", a])
    .build();
  const View = projection("tally-view")
    .on({ Added })
    .do(async function view() {})
    .build();
  const test = fixture(act().withState(Tally).withProjection(View));

  test("streams the targets each settle advanced at /sse/$settled", async ({
    app,
  }) => {
    const channel = new BroadcastChannel<{ _v: number; n: number }>();
    const counts: number[] = [];
    const api = hono(app, {
      actor: () => ({ id: "u-1", name: "alice" }),
      stream: () => "t-1",
      sse: {
        channel,
        publish: true,
        settled: true,
        onConnections: (n) => counts.push(n),
      },
    });
    const res = await api.request("/api/sse/$settled");
    expect(res.status).toBe(200);
    const frames = read_sse_frames(res, ["settled"]);
    await app.do(
      "add",
      { stream: "t-1", actor: { id: "u-1", name: "alice" } },
      { by: 2 }
    );
    expect(await frames).toEqual([
      { event: "settled", data: JSON.stringify({ targets: ["tally-view"] }) },
    ]);
    expect(channel.state("t-1")).toEqual({ n: 2, _v: 0 });
    // The release follows the body's cancel through Hono's abort, which a
    // loaded runner can take past waitFor's one-second default.
    await vi.waitFor(() => expect(counts).toEqual([1, 0]), { timeout: 5_000 });
  });

  test("follows many streams and the settled targets at /sse/$live", async ({
    app,
  }) => {
    const channel = new BroadcastChannel<{ _v: number; n: number }>();
    const api = hono(app, {
      actor: () => ({ id: "u-1", name: "alice" }),
      stream: () => "t-1",
      sse: { channel, publish: true, live: true },
    });
    // A key that names no served state is ignored; naming nothing is refused.
    const refused = await api.request("/api/sse/$live?Nope=t-1");
    expect(refused.status).toBe(422);
    expect(await refused.json()).toEqual({
      error: "InvalidStream",
      detail: "name at least one stream, or settled",
      code: "INVALID_STREAM",
    });
    const streams_only = await api.request("/api/sse/$live?Tally=t-1&_=123");
    const first = read_sse_frames(streams_only, ["state"]);
    await app.do(
      "add",
      { stream: "t-1", actor: { id: "u-1", name: "alice" } },
      { by: 1 }
    );
    // The stream starts when its body is read: after the commit, so it opens
    // on the cached state.
    expect(JSON.parse((await first)[0]!.data)).toMatchObject({
      state: "Tally",
      stream: "t-1",
    });
    const res = await api.request(
      "/api/sse/$live?Tally=t-2&Tally=t-3&settled=1"
    );
    expect(res.status).toBe(200);
    const frames = read_sse_frames(res, ["patch", "settled"]);
    await app.do(
      "add",
      { stream: "t-2", actor: { id: "u-1", name: "alice" } },
      { by: 2 }
    );
    const [patch, settled] = await frames;
    expect(patch!.event).toBe("patch");
    expect(JSON.parse(patch!.data)).toMatchObject({
      state: "Tally",
      stream: "t-2",
    });
    expect(settled).toEqual({
      event: "settled",
      data: JSON.stringify({ targets: ["tally-view"] }),
    });
  });
});

describe("hono sse — a resolver state's subscription", () => {
  const Settings = state({ Settings: z.object({ theme: z.string() }) })
    .init(() => ({ theme: "" }))
    .emits({ Themed: z.object({ theme: z.string() }) })
    .patch({ Themed: ({ data }) => ({ theme: data.theme }) })
    .on({ SetTheme: z.object({ theme: z.string() }) })
    .emit((data) => ["Themed", data])
    .build();
  const two_test = fixture(act().withState(Calculator).withState(Settings));

  two_test(
    "refuses a stream another state's pattern claims",
    async ({ app }) => {
      const api = hono(app, {
        actor: () => ({ id: "u-1", name: "alice" }),
        stream: () => "settings",
        streams: { Calculator: /^calc-\d+$/ },
        sse: { channel: new BroadcastChannel(), live: true },
      });
      for (const path of [
        "/api/sse/Settings?stream=calc-1",
        "/api/sse/$live?Settings=calc-1",
      ]) {
        const refused = await api.request(path);
        expect(refused.status).toBe(422);
        expect((await refused.json()).detail).toBe(
          '"calc-1" is not a stream of Settings'
        );
      }
      // Control: its own stream opens.
      const opened = await api.request("/api/sse/Settings?stream=settings");
      expect(opened.status).toBe(200);
      await opened.body?.cancel();
    }
  );
});
