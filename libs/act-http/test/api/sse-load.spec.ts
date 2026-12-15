/**
 * A subscription opened on a stream the channel doesn't hold (after a
 * restart, or once its cache evicted the stream) starts with the state the
 * app loads, on every generated transport.
 */
import {
  act,
  InMemoryCache,
  InMemoryStore,
  state,
  TOMBSTONE_EVENT,
} from "@rotorsoft/act";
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

  // Each reader stops at the first `_resync`: the marker `open` sends once
  // every subscription is listening. Patches follow the opening state, so
  // what came before the marker is all a subscription opened with.
  type Frame = { kind: string; data: any };
  const is_marker = ({ data }: Frame) =>
    data?._resync === true || data?.data?._resync === true;

  const over_hono = async (path: string) => {
    const res = await api.request(`/api/sse/${path}`);
    const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
    const frames: Frame[] = [];
    let text = "";
    for (;;) {
      text += (await reader.read()).value;
      const parts = text.split("\n\n");
      text = parts.pop()!;
      for (const part of parts) {
        const frame = {
          kind: /^event: (.*)$/m.exec(part)![1]!,
          data: JSON.parse(/^data: (.*)$/m.exec(part)![1]!),
        };
        if (is_marker(frame)) {
          await reader.cancel();
          return frames;
        }
        frames.push(frame);
      }
    }
  };
  const over_trpc = async (name: string, input: unknown) => {
    const frames: Frame[] = [];
    for await (const frame of await caller.subscribe[name](input)) {
      if (is_marker(frame)) break;
      frames.push(frame);
    }
    return frames;
  };
  const mark = async (stream: string, subscriptions: number) => {
    await vi.waitFor(
      () => expect(channel.subscriberCount(stream)).toBe(subscriptions),
      { timeout: 10_000 }
    );
    channel.resync(stream);
  };
  /** What each transport sends when it opens `stream`. */
  const open = async (stream: string) => {
    const opened = Promise.all([
      over_hono(`Tally?stream=${stream}`),
      over_trpc("Tally", { stream }),
      over_hono(`$live?Tally=${stream}`),
      over_trpc("$live", { streams: { Tally: [stream] } }),
    ]);
    await mark(stream, 4);
    const [hono, trpc, hono_live, trpc_live] = await opened;
    return { hono, trpc, hono_live, trpc_live };
  };
  return { app, channel, open, over_hono, mark };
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
    const { app, over_hono, mark } = server(store);
    const load = app.load.bind(app) as (...args: unknown[]) => Promise<unknown>;
    let landed!: () => void;
    const committed = new Promise<void>((r) => {
      landed = r;
    });
    vi.spyOn(app, "load").mockImplementationOnce((async (
      ...args: unknown[]
    ) => {
      const loaded = await load(...args);
      await app.do("add", { stream: "t-1", actor }, { by: 5 });
      landed();
      return loaded;
    }) as never);
    const opened = over_hono("Tally?stream=t-1");
    await committed;
    await mark("t-1", 1);
    expect(await opened).toEqual([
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
  const restarted = async (
    pay = false,
    seeded_before = false,
    streams?: { Tally: RegExp }
  ) => {
    const store = new InMemoryStore();
    await store.seed();
    const { app } = server(store);
    if (pay) await app.do("pay", { stream: "t-1", actor }, { salary: 99_000 });
    else await app.do("add", { stream: "t-1", actor }, { by: 4 });
    const truncate = store.truncate.bind(store);
    // Seeds written by earlier versions named the close's own tombstone.
    if (seeded_before)
      vi.spyOn(store, "truncate").mockImplementation((targets) =>
        truncate(
          targets.map((t) => ({
            ...t,
            meta: {
              correlation: "c",
              causation: {
                event: { id: 1, name: TOMBSTONE_EVENT, stream: t.stream },
              },
            },
          }))
        )
      );
    const { truncated } = await app.close([{ stream: "t-1", restart: true }]);
    expect(truncated.has("t-1")).toBe(true);
    return server(store, { streams }).open("t-1");
  };

  it("starts with the seed's state", async () => {
    expect(await restarted()).toEqual(state_on("t-1", { n: 4, _v: 0 }));
  });

  it("sends nothing when the seed is another state's", async () => {
    expect(await restarted(true)).toEqual(nothing);
  });

  it("starts with a seed an earlier version wrote when the state has a pattern", async () => {
    expect(await restarted(false, true, { Tally: /^t-/ })).toEqual(
      state_on("t-1", { n: 4, _v: 0 })
    );
  });

  it("sends nothing for that seed without one, since it doesn't say whose it is", async () => {
    expect(await restarted(false, true)).toEqual(nothing);
  });
});
