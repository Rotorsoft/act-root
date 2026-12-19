/**
 * A channel serves everybody, so a subscription shows a stream only when the
 * store shows it to the subscriber's tenant, on every generated transport.
 */
import {
  act,
  InMemoryCache,
  InMemoryStore,
  type Store,
  state,
  tenant,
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

/** Keeps tenants apart as a cell does; `apart: false` is any other store. */
const open_store = (apart: boolean) => {
  const inner = new InMemoryStore();
  let reads = 0;
  const query: Store["query"] = async (callback, filter) => {
    reads++;
    const mine = tenant();
    if (apart && mine === "") throw new Error("no tenant named");
    const [owner, rest] = filter!.stream!.split(":");
    return apart && typeof mine === "string" && rest && owner !== mine
      ? 0
      : inner.query(callback, filter);
  };
  const store = new Proxy(inner, {
    get: (target, key) => {
      if (key === "query") return query;
      const value = Reflect.get(target, key);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return { store, reads: () => reads };
};

const serve = (apart = true) => {
  const { store, reads } = open_store(apart);
  const app = act()
    .withState(Tally)
    .build({ scoped: { store, cache: new InMemoryCache() } });
  const channel = new BroadcastChannel<any>();
  const who = (name: string | null | undefined) => ({
    id: "u",
    name: "u",
    ...(name && { tenant: name }),
  });
  const shared = {
    stream: () => "x",
    sse: { channel, publish: true, live: true },
  };
  const api = hono(app, {
    ...shared,
    actor: (c) => who(c.req.header("x-tenant")),
  });
  const router = trpc<{ tenant?: string }, typeof app>(app, {
    ...shared,
    actor: (ctx: { tenant?: string }) => who(ctx.tenant),
  } as never);
  const caller = initTRPC
    .context<object>()
    .create()
    .createCallerFactory(router as never);
  const add = (stream: string, by = 1) =>
    app.do(
      "add",
      { stream, actor: { ...who(null), tenant: stream.split(":")[0] } },
      { by }
    );
  type Seen = { frames: string[]; stop: () => Promise<unknown> };
  const over_hono = async (path: string, name?: string): Promise<Seen> => {
    const res = await api.request(`/api/sse/${path}`, {
      headers: name ? { "x-tenant": name } : {},
    });
    const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
    const frames: string[] = [];
    void (async () => {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        frames.push(value);
      }
    })();
    return { frames, stop: () => reader.cancel() };
  };
  const over_trpc = async (
    route: string,
    input: unknown,
    name?: string
  ): Promise<Seen> => {
    const abort = new AbortController();
    const frames: string[] = [];
    const feed = await (
      caller({ tenant: name } as never, { signal: abort.signal }) as any
    ).subscribe[route](input);
    const reading = (async () => {
      for await (const frame of feed) frames.push(JSON.stringify(frame));
    })();
    return {
      frames,
      stop: () => {
        abort.abort();
        return reading;
      },
    };
  };
  const follow = (stream: string, name?: string) =>
    Promise.all([
      over_hono(`Tally?stream=${stream}`, name),
      over_hono(`$live?Tally=${stream}`, name),
      over_trpc("Tally", { stream }, name),
      over_trpc("$live", { streams: { Tally: [stream] } }, name),
    ]);
  return { app, channel, add, reads, follow, over_trpc };
};

describe("a subscription and its tenant", () => {
  it.each(["cached", "not cached"])(
    "never shows another tenant's stream, %s, nor what changes in it",
    async (held) => {
      const { channel, add, follow } = serve();
      await add("zeta:1", 41);
      if (held === "not cached")
        vi.spyOn(channel, "state").mockReturnValue(undefined);
      const others = await follow("zeta:1", "acme");
      const own = await follow("zeta:1", "zeta");
      await vi.waitFor(() => expect(channel.subscriberCount("zeta:1")).toBe(8));
      await vi.waitFor(() => {
        for (const { frames } of own) expect(frames.join()).toContain("41");
      });
      await add("zeta:1", 1);
      await vi.waitFor(() => {
        for (const { frames } of own) expect(frames.join()).toContain("42");
      });
      for (const { frames } of others) expect(frames).toEqual([]);
      for (const { stop } of [...others, ...own]) await stop();
    }
  );

  it("shows a shared stream, also one that starts later", async () => {
    const { channel, add, follow } = serve();
    const seen = await follow("shared", "acme");
    await vi.waitFor(() => expect(channel.subscriberCount("shared")).toBe(4));
    await add("shared", 7);
    await add("shared", 8);
    await vi.waitFor(() => {
      for (const { frames } of seen) expect(frames.join()).toContain("15");
    });
    for (const { frames } of seen) expect(frames.join()).toContain("7");
    for (const { stop } of seen) await stop();
  });

  it("refuses a subscriber without a tenant, even for a cached state", async () => {
    const { add, over_trpc } = serve();
    await add("zeta:1");
    const { frames, stop } = await over_trpc("Tally", { stream: "zeta:1" });
    await expect(stop()).rejects.toThrow("no tenant named");
    expect(frames).toEqual([]);
  });

  it("asks a store that keeps no tenants apart only once", async () => {
    const { add, reads, over_trpc } = serve(false);
    await add("order:1", 3);
    const open = async () => {
      const { frames, stop } = await over_trpc("Tally", { stream: "order:1" });
      await vi.waitFor(() => expect(frames).toHaveLength(1));
      await stop();
    };
    await open();
    const before = reads();
    await open();
    await open();
    expect(reads()).toBe(before);
  });
});
