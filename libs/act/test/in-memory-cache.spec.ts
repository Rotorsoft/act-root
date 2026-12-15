import { ZodError } from "zod";
import { InMemoryCache } from "../src/adapters/in-memory-cache.js";

// Contract-level cases live in `in-memory-cache-tck.spec.ts` (via the
// shared Cache TCK in `@rotorsoft/act-tck`). This file only covers
// InMemory-specific implementation details: LRU ordering and size
// bounding, both of which are adapter-specific (the Cache contract
// has no notion of eviction policy or max size).

describe("InMemoryCache (adapter-specific)", () => {
  it("refuses a NaN maxSize, as an unset env var gives, which would never evict", () => {
    expect(
      () => new InMemoryCache({ maxSize: Number(process.env.NO_SUCH_SIZE) })
    ).toThrow(ZodError);
  });

  it.each([
    [undefined, 1000],
    [10, 10],
    [0, 1],
    [Number.POSITIVE_INFINITY, 1500],
  ])("still takes a maxSize of %s", async (maxSize, kept) => {
    const cache = new InMemoryCache({ maxSize });
    for (let i = 0; i < 1500; i++)
      await cache.set(`s${i}`, {
        stream: `s${i}`,
        state: {},
        version: 0,
        event_id: i,
        patches: 0,
        snaps: 0,
      });
    let held = 0;
    for (let i = 0; i < 1500; i++) if (await cache.get(`s${i}`)) held++;
    expect(held).toBe(kept);
  });

  it("evicts the least-recently-used entry when full", async () => {
    const cache = new InMemoryCache({ maxSize: 3 });
    await cache.set("a", {
      stream: "a",
      state: {},
      version: 0,
      event_id: 0,
      patches: 0,
      snaps: 0,
    });
    await cache.set("b", {
      stream: "b",
      state: {},
      version: 0,
      event_id: 1,
      patches: 0,
      snaps: 0,
    });
    await cache.set("c", {
      stream: "c",
      state: {},
      version: 0,
      event_id: 2,
      patches: 0,
      snaps: 0,
    });

    // Touch "a" so it becomes most-recently-used.
    await cache.get("a");

    // Adding "d" should evict "b" (least recently used).
    await cache.set("d", {
      stream: "d",
      state: {},
      version: 0,
      event_id: 3,
      patches: 0,
      snaps: 0,
    });

    expect(await cache.get("a")).toBeDefined();
    expect(await cache.get("b")).toBeUndefined();
    expect(await cache.get("c")).toBeDefined();
    expect(await cache.get("d")).toBeDefined();
  });

  it("set overwrites a prior entry on the same stream without growing", async () => {
    const cache = new InMemoryCache({ maxSize: 3 });
    await cache.set("a", {
      stream: "a",
      state: { v: 1 },
      version: 0,
      event_id: 0,
      patches: 0,
      snaps: 0,
    });
    await cache.set("a", {
      stream: "a",
      state: { v: 2 },
      version: 1,
      event_id: 1,
      patches: 1,
      snaps: 0,
    });
    expect(cache.size).toBe(1);
  });

  it("dispose clears all entries (observable via `size`)", async () => {
    const cache = new InMemoryCache({ maxSize: 3 });
    await cache.set("a", {
      stream: "a",
      state: {},
      version: 0,
      event_id: 0,
      patches: 0,
      snaps: 0,
    });
    await cache.dispose();
    expect(cache.size).toBe(0);
  });

  it("defaults maxSize to 1000", async () => {
    const big = new InMemoryCache();
    for (let i = 0; i < 1001; i++) {
      await big.set(`k${i}`, {
        stream: `k${i}`,
        state: {},
        version: 0,
        event_id: i,
        patches: 0,
        snaps: 0,
      });
    }
    expect(await big.get("k0")).toBeUndefined(); // evicted
    expect(await big.get("k1")).toBeDefined();
    expect(big.size).toBe(1000);
  });
});
