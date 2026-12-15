/**
 * The real-time recipes whose page must catch up with what it wasn't sent:
 * a commit made by another server process, and what settled while a list's
 * connection was down.
 */
import {
  act,
  InMemoryCache,
  InMemoryStore,
  projection,
  type Store,
  type StoreNotification,
  state,
} from "@rotorsoft/act";
import { initTRPC } from "@trpc/server";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { z } from "zod";
import { hono } from "../../src/hono/index.js";
import { applyPatchMessage, BroadcastChannel } from "../../src/sse/index.js";
import { trpc } from "../../src/trpc/index.js";

const Added = z.object({ by: z.number() });
const Tally = state({ Tally: z.object({ n: z.number() }) })
  .init(() => ({ n: 0 }))
  .emits({ Added })
  .patch({ Added: ({ data }, s) => ({ n: s.n + data.by }) })
  .on({ add: Added })
  .emit((a) => ["Added", a])
  .build();

const actor = { id: "u-1", name: "alice" };
const target = { stream: "t-1", actor };
const patient = { timeout: 10_000 };
vi.setConfig({ testTimeout: 30_000 });

/** A server process: its own app, cache and channel, over the given store. */
const server = (store: Store, with_projection = true) => {
  const rows: number[] = [];
  const Rows = projection("rows")
    .on({ Added })
    .do(async function addRow({ data }) {
      rows.push(data.by);
    })
    .build();
  const ports = { scoped: { store, cache: new InMemoryCache() } };
  const app = with_projection
    ? act().withState(Tally).withProjection(Rows).build(ports)
    : act().withState(Tally).build(ports);
  const channel = new BroadcastChannel<any>();
  const options = {
    actor: () => actor,
    stream: () => "t-1",
    sse: { channel, publish: true, settled: true, live: true },
  } as const;
  const t = initTRPC.context<object>().create();
  const router = trpc<object, typeof app>(app, options as never) as any;
  return {
    app,
    channel,
    rows,
    api: hono(app, options),
    router,
    caller: t.createCallerFactory(router)({}) as any,
  };
};

/** Several processes' stores over one log, each told of the others' commits. */
const shared_log = async () => {
  const log = new InMemoryStore();
  await log.seed();
  const handlers = new Map<Store, (n: StoreNotification) => void>();
  return (): Store => {
    const store: Store = new Proxy(log as Store, {
      get(_, key) {
        if (key === "notify")
          return async (handler: (n: StoreNotification) => void) => {
            handlers.set(store, handler);
            return () => void handlers.delete(store);
          };
        if (key === "commit")
          return async (...args: Parameters<Store["commit"]>) => {
            const committed = await log.commit(...args);
            for (const [other, handler] of handlers)
              if (other !== store)
                for (const { id, name, stream } of committed)
                  handler({ stream, events: [{ id, name: name as string }] });
            return committed;
          };
        const member = (log as any)[key];
        return typeof member === "function" ? member.bind(log) : member;
      },
    });
    return store;
  };
};

/** Recipe 1's page: applies each patch, and reopens when it falls behind. */
const open_page = (subscribe: () => Promise<AsyncIterable<any>>) => {
  const page = { shown: undefined as any, closed: false };
  const follow = async () => {
    while (!page.closed)
      for await (const { kind, data } of await subscribe()) {
        if (page.closed) return;
        if (kind === "state") page.shown = data;
        else {
          const result = applyPatchMessage(data, page.shown);
          if (result.ok) page.shown = result.state;
          else if (result.reason === "behind") break;
        }
      }
  };
  return { page, done: follow() };
};

describe("a page on one server process, a commit on another", () => {
  const follows = async (
    with_projection: boolean,
    bridge: (here: ReturnType<typeof server>, store: Store) => unknown
  ) => {
    const process_store = await shared_log();
    const store = process_store();
    const here = server(store, with_projection);
    const there = server(process_store(), with_projection);
    await bridge(here, store);

    await here.app.do("add", target, { by: 1 });
    const { page, done } = open_page(() =>
      here.caller.subscribe.Tally({ stream: "t-1" })
    );
    const shows = (n: number, _v: number) =>
      vi.waitFor(() => expect(page.shown).toEqual({ n, _v }), patient);
    await shows(1, 0);

    await there.app.do("add", target, { by: 1 });
    await shows(2, 1);
    await there.app.do("add", target, { by: 3 });
    await shows(5, 2);
    await here.app.do("add", target, { by: 4 });
    await shows(9, 3);

    page.closed = true;
    here.channel.resync("t-1");
    await done;
    await Promise.all([here.app.shutdown(), there.app.shutdown()]);
  };

  it("moves when the notified listener resyncs the stream", () =>
    follows(true, ({ app, channel }) =>
      app.on("notified", ({ stream }) => channel.resync(stream))
    ));

  it("moves in an app with no reactions when it listens on the store", () =>
    follows(false, ({ channel }, store) =>
      store.notify?.(({ stream }) => channel.resync(stream))
    ));
});

describe("a list whose connection dropped", () => {
  /** Opens `$settled`; resolves once the client's "opened" signal is in. */
  const transports = {
    // tRPC's client calls `onStarted` on this frame, on every connection.
    trpc: async ({ router }: ReturnType<typeof server>) => {
      const res = await fetchRequestHandler({
        endpoint: "/trpc",
        req: new Request("http://localhost/trpc/subscribe.$settled", {
          headers: { accept: "text/event-stream" },
        }),
        router,
        createContext: () => ({}),
      });
      return { res, opened: "event: connected" };
    },
    // EventSource fires `open` on the response itself.
    hono: async ({ api }: ReturnType<typeof server>) => ({
      res: await api.request("/api/sse/$settled"),
      opened: "",
    }),
  };

  it.each(["trpc", "hono"] as const)(
    "is told its %s connection opened before anything settles, and misses nothing after",
    async (transport) => {
      const store = new InMemoryStore();
      await store.seed();
      const process = server(store);
      const { app, rows } = process;
      const connect = async () => {
        const { res, opened } = await transports[transport](process);
        const reader = res
          .body!.pipeThrough(new TextDecoderStream())
          .getReader();
        let text = "";
        const read_until = async (found: string) => {
          while (!text.includes(found)) text += (await reader.read()).value;
          return text;
        };
        await read_until(opened);
        return { read_until, close: () => reader.cancel() };
      };

      const first = await connect();
      await first.close();
      await app.do("add", target, { by: 1 });
      await vi.waitFor(() => expect(rows).toEqual([1]), patient);

      // Nothing replays what settled meanwhile: opening is the only signal.
      const second = await connect();
      const list = [...rows];
      expect(list).toEqual([1]);

      await app.do("add", target, { by: 2 });
      expect(await second.read_until("rows")).toContain("settled");
      expect(rows).toEqual([1, 2]);
      await second.close();
      await app.shutdown();
    }
  );
});
