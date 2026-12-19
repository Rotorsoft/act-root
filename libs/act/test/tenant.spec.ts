/**
 * An actor's tenant travels with its request, and background work leaves it.
 * What a tenant may see is the store's decision, also for a cached state.
 */
import {
  act,
  asActor,
  InMemoryCache,
  InMemoryStore,
  type Store,
  state,
  store,
  tenant,
  ZodEmpty,
} from "@rotorsoft/act";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

const acme = { id: "a", name: "a", tenant: "acme" };
const system = { id: "s", name: "s" };

const Counter = state({ Counter: z.object({ n: z.number() }) })
  .init(() => ({ n: 0 }))
  .emits({ Added: ZodEmpty })
  .patch({ Added: (_, s) => ({ n: s.n + 1 }) })
  .on({ add: ZodEmpty })
  .emit(() => ["Added", {}])
  .build();

// Shows a tenant only its own streams and those of nobody, as a cell does.
const keeping_apart = (): Store => {
  const inner = new InMemoryStore();
  const query: Store["query"] = (callback, filter) => {
    const mine = tenant();
    const owner = filter?.stream?.includes(":")
      ? filter.stream.split(":")[0]
      : undefined;
    return typeof mine === "string" && owner && owner !== mine
      ? Promise.resolve(0)
      : inner.query(callback, filter);
  };
  return new Proxy(inner, {
    get: (target, key) => {
      if (key === "query") return query;
      const value = Reflect.get(target, key);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
};

describe("the tenant of the running actor", () => {
  it("is the actor's inside its work, and nobody's outside", async () => {
    expect(tenant()).toBeUndefined();
    await asActor(acme, async () => {
      await Promise.resolve();
      expect(tenant()).toBe("acme");
      // An actor that names none changes nothing.
      expect(asActor(system, tenant)).toBe("acme");
      expect(asActor({ ...acme, tenant: "zeta" }, tenant)).toBe("zeta");
    });
    // Nobody said: the default, which a store that keeps tenants apart refuses.
    expect(asActor(system, tenant)).toBe("");
    expect(asActor(undefined, tenant)).toBe("");
  });

  it("reaches the store from do and load, and never a reaction", async () => {
    const seen: Record<string, unknown> = {};
    const scoped = { store: keeping_apart(), cache: new InMemoryCache() };
    const app = act()
      .withState(Counter)
      .on("Added")
      .do(async function react() {
        seen.reaction = tenant();
        seen.store = store() === scoped.store;
      })
      .build({ scoped, settleDebounceMs: 0 });
    const query = vi.spyOn(InMemoryStore.prototype, "query");
    query.mockImplementationOnce(async () => {
      seen.do = tenant();
      return 0;
    });
    await app.do("add", { stream: "acme:1", actor: acme }, {});
    await vi.waitFor(() => expect(seen).toHaveProperty("reaction"));
    expect(seen).toEqual({ do: "acme", reaction: null, store: true });

    query.mockImplementationOnce(async () => {
      seen.load = tenant();
      return 0;
    });
    await app.load("Counter", { stream: "acme:2", actor: acme });
    expect(seen.load).toBe("acme");
    query.mockRestore();
    await app.shutdown();
  });

  it("gets a cached state only when the store shows its event", async () => {
    const scoped = { store: keeping_apart(), cache: new InMemoryCache() };
    const app = act().withState(Counter).build({ scoped });
    for (const stream of ["zeta:1", "shared", "acme:1"])
      await app.do("add", { stream, actor: system }, {});
    const load = (stream: string) =>
      app.load("Counter", { stream, actor: acme });
    expect((await load("zeta:1")).state.n).toBe(0);
    for (const stream of ["shared", "acme:1"]) {
      const snapshot = await load(stream);
      expect(snapshot.state.n).toBe(1);
      expect(snapshot.cache_hit).toBe(true);
    }
    expect((await app.load("Counter", "zeta:1")).cache_hit).toBe(true);
    // Restarted by another process, so the cached event is gone.
    await scoped.store.truncate([{ stream: "shared", snapshot: { n: 5 } }]);
    expect((await load("shared")).state.n).toBe(5);
    await app.shutdown();
  });
});
