/**
 * A subscription opened on a stream the channel doesn't hold (after a
 * restart, or once its cache evicted the stream) starts with the state the
 * app loads, on every generated transport.
 */
import { act, InMemoryCache, InMemoryStore, state } from "@rotorsoft/act";
import { initTRPC } from "@trpc/server";
import { z } from "zod";
import { hono } from "../../src/hono/index.js";
import { BroadcastChannel } from "../../src/sse/index.js";
import { trpc } from "../../src/trpc/index.js";

const Added = z.object({ by: z.number() });
const Tally = state({ Tally: z.object({ n: z.number() }) })
  .init(() => ({ n: 0 }))
  .emits({ Added })
  .patch({ Added: ({ data }, s) => ({ n: s.n + data.by }) })
  .on({ add: Added })
  .emit((a) => ["Added", a])
  .build();
const Paid = z.object({ salary: z.number() });
const Staff = state({ Staff: z.object({ salary: z.number() }) })
  .init(() => ({ salary: 0 }))
  .emits({ Paid })
  .patch({ Paid: ({ data }) => data })
  .on({ pay: Paid })
  .emit((a) => ["Paid", a])
  .build();

const actor = { id: "u-1", name: "alice" };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A server process on `store`: its own app, cache, channel and APIs. */
const server = (
  store: InMemoryStore,
  options: { publish?: boolean; streams?: { Tally: RegExp } } = {}
) => {
  const { publish = true, streams } = options;
  const app = act()
    .withState(Tally)
    .withState(Staff)
    .build({ scoped: { store, cache: new InMemoryCache() } });
  const channel = new BroadcastChannel<any>();
  const shared = {
    actor: () => actor,
    stream: () => "t-1",
    actions: { include: ["add"] },
    ...(streams && { streams }),
    sse: { channel, publish, live: true },
  } as const;
  const api = hono(app, shared);
  const router = trpc<object, typeof app>(app, shared as never);
  const caller = initTRPC
    .context<object>()
    .create()
    .createCallerFactory(router as never)({}) as any;

  /** The frames each transport sends within a moment of opening `stream`. */
  const over_hono = async (path: string) => {
    const res = await api.request(`/api/sse/${path}`);
    const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
    let text = "";
    const pump = (async () => {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        text += value;
      }
    })();
    await sleep(60);
    await reader.cancel();
    await pump;
    return text
      .split("\n\n")
      .filter(Boolean)
      .map((frame) => ({
        kind: /^event: (.*)$/m.exec(frame)![1],
        data: JSON.parse(/^data: (.*)$/m.exec(frame)![1]!),
      }));
  };
  const over_trpc = async (name: string, input: unknown) => {
    const frames: unknown[] = [];
    const iter = (await caller.subscribe[name](input)) as AsyncGenerator;
    void (async () => {
      for await (const frame of iter) frames.push(frame);
    })();
    await sleep(60);
    return frames;
  };
  const open = async (stream: string) => ({
    hono: await over_hono(`Tally?stream=${stream}`),
    trpc: await over_trpc("Tally", { stream }),
    hono_live: await over_hono(`$live?Tally=${stream}`),
    trpc_live: await over_trpc("$live", { streams: { Tally: [stream] } }),
  });
  return { app, channel, open };
};

/** What every transport sends for one state frame. */
const state_on = (stream: string, data: object) => ({
  hono: [{ kind: "state", data }],
  trpc: [{ kind: "state", data }],
  hono_live: [{ kind: "state", data: { state: "Tally", stream, data } }],
  trpc_live: [{ kind: "state", state: "Tally", stream, data }],
});
const nothing = { hono: [], trpc: [], hono_live: [], trpc_live: [] };

describe("a subscription to a stream the channel doesn't hold", () => {
  const seeded = async () => {
    const store = new InMemoryStore();
    await store.seed();
    const before = server(store);
    await before.app.do("add", { stream: "t-1", actor }, { by: 1 });
    await before.app.do("add", { stream: "t-1", actor }, { by: 1 });
    return { store, before };
  };

  it("starts with the loaded state after a restart", async () => {
    const { store } = await seeded();
    expect(await server(store).open("t-1")).toEqual(
      state_on("t-1", { n: 2, _v: 1 })
    );
  });

  it("starts with the loaded state once the channel evicted the stream", async () => {
    const { before } = await seeded();
    for (let i = 0; i < 50; i++)
      await before.app.do("add", { stream: `other-${i}`, actor }, { by: 1 });
    expect(before.channel.state("t-1")).toBeUndefined();
    expect(await before.open("t-1")).toEqual(state_on("t-1", { n: 2, _v: 1 }));
  });

  it("control — the same process sends the cached state, without a load", async () => {
    const { before } = await seeded();
    const load = vi.spyOn(before.app, "load");
    expect(await before.open("t-1")).toEqual(state_on("t-1", { n: 2, _v: 1 }));
    expect(load).not.toHaveBeenCalled();
  });

  it("queues a commit that lands during the load behind the state", async () => {
    const { store } = await seeded();
    const { app, open } = server(store);
    const load = app.load.bind(app) as (...args: unknown[]) => Promise<unknown>;
    vi.spyOn(app, "load").mockImplementationOnce((async (
      ...args: unknown[]
    ) => {
      const loaded = await load(...args);
      await app.do("add", { stream: "t-1", actor }, { by: 5 });
      return loaded;
    }) as never);
    expect((await open("t-1")).hono).toEqual([
      { kind: "state", data: { n: 2, _v: 1 } },
      { kind: "patch", data: { "2": { n: 7 } } },
    ]);
  });

  it("sends nothing when the host publishes its own view", async () => {
    const { store } = await seeded();
    expect(await server(store, { publish: false }).open("t-1")).toEqual(
      nothing
    );
  });

  it("sends nothing for a stream with no events", async () => {
    const { store } = await seeded();
    expect(await server(store).open("t-new")).toEqual(nothing);
  });
});

describe("a subscription that names another state's stream", () => {
  it("sends nothing, though the app holds that stream's state", async () => {
    const store = new InMemoryStore();
    await store.seed();
    const { app, open } = server(store);
    await app.do("pay", { stream: "staff-1", actor }, { salary: 99_000 });
    // The leak this prevents: a load answers from a cache keyed by stream.
    expect((await app.load(Tally, "staff-1")).state).toEqual({
      salary: 99_000,
    });
    expect(await open("staff-1")).toEqual(nothing);
  });
});

describe("a subscription to a stream closed with restart", () => {
  const restarted = async (streams?: { Tally: RegExp }) => {
    const store = new InMemoryStore();
    await store.seed();
    const { app } = server(store);
    await app.do("add", { stream: "t-1", actor }, { by: 4 });
    const { truncated } = await app.close([{ stream: "t-1", restart: true }]);
    expect(truncated.has("t-1")).toBe(true);
    return server(store, { streams }).open("t-1");
  };

  it("starts with the snapshot's state when the state has a pattern", async () => {
    expect(await restarted({ Tally: /^t-/ })).toEqual(
      state_on("t-1", { n: 4, _v: 0 })
    );
  });

  it("sends nothing without one, since a snapshot doesn't say whose it is", async () => {
    expect(await restarted()).toEqual(nothing);
  });
});
