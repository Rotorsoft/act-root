/**
 * Write-gated procedures: `prioritize`, `unblock`, `reset` + the `writeMode`
 * enabled branch + the `audit` capture path.
 *
 * `writeEnabled` is a module-level constant in `router.ts` captured
 * from `process.env.ACT_INSPECTOR_WRITE` at first import. `vi.hoisted`
 * sets the env var before the import is evaluated so the router sees
 * `writeEnabled === true` for this file.
 */
import type { InMemoryStore } from "@rotorsoft/act";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.ACT_INSPECTOR_WRITE = "1";
});

const { getActiveStore, inspectorRouter } = await import(
  "../src/server/router.js"
);

const caller = inspectorRouter.createCaller({});
let store: InMemoryStore;

beforeEach(async () => {
  await caller.disconnect();
  await caller.connect({ adapter: "inmemory" });
  store = getActiveStore() as InMemoryStore;
  await store.subscribe([
    { stream: "stream-a", source: "src-a" },
    { stream: "stream-b", source: "src-b" },
  ]);
});

describe("writeMode (enabled)", () => {
  it("reports enabled when ACT_INSPECTOR_WRITE=1", async () => {
    expect(await caller.writeMode()).toEqual({ enabled: true, reason: null });
  });
});

describe("prioritize", () => {
  it("applies the requested priority and reports the count", async () => {
    const result = await caller.prioritize({ priority: 7, filter: {} });
    expect(result).toEqual({ ok: true, affected: 2 });
  });

  it("narrows by filter — single-stream exact match", async () => {
    const result = await caller.prioritize({
      priority: 3,
      filter: { stream: "stream-a", stream_exact: true },
    });
    expect(result.affected).toBe(1);
  });

  it("records each successful mutation in the audit log", async () => {
    // The audit log is module-level and persists across tests within
    // this file (it survives `disconnect`/`connect` by design — the
    // operator should see mutation history regardless of session). So
    // capture the baseline length first and assert on the delta.
    const before = (await caller.audit()).entries.length;
    await caller.prioritize({ priority: 5, filter: {} });
    await caller.prioritize({
      priority: 1,
      filter: { stream: "^stream-" },
    });
    const audit = await caller.audit();
    expect(audit.entries.length - before).toBe(2);
    // Newest first — our two newly-added entries lead the list.
    expect(audit.entries[0]).toMatchObject({
      action: "prioritize",
      priority: 1,
      affected: 2,
    });
    expect(audit.entries[1]).toMatchObject({
      action: "prioritize",
      priority: 5,
      affected: 2,
    });
    expect(audit.entries[0]!.timestamp).toMatch(/^\d{4}-/);
  });
});

describe("unblock and reset", () => {
  const position = async (stream: string) => {
    let found: { at: number; blocked: boolean } | undefined;
    await store.query_streams(
      ({ at, blocked }) => {
        found = { at, blocked };
      },
      { stream, stream_exact: true }
    );
    return found;
  };

  // Both subscriptions handle the first event, then fail for good on the next.
  beforeEach(async () => {
    const msgs = [0, 1].map((i) => ({ name: "Tick", data: { i } }));
    for (const stream of ["src-a", "src-b"])
      await store.commit([{ stream, msgs }], {
        correlation: "test",
        causation: {},
      });
    await store.subscribe([
      { stream: "stream-a", source: "src-a", correlated_at: 3 },
      { stream: "stream-b", source: "src-b", correlated_at: 3 },
    ]);
    const leases = await store.claim(2, 0, "worker", 60_000);
    expect(leases).toHaveLength(2);
    await store.block(
      leases.map((lease) => ({ ...lease, at: 0, error: "boom" }))
    );
    expect((await position("stream-a"))?.blocked).toBe(true);
  });

  it("unblocks only the named subscription, where it stopped", async () => {
    const before = await position("stream-a");
    expect(await caller.unblock({ streams: ["stream-a"] })).toEqual({
      ok: true,
      affected: 1,
    });
    expect(await position("stream-a")).toEqual({ ...before, blocked: false });
    expect((await position("stream-b"))?.blocked).toBe(true);
    expect((await caller.audit()).entries[0]).toMatchObject({
      action: "unblock",
      streams: ["stream-a"],
      affected: 1,
    });
  });

  it("resets only the named subscription, to the first event", async () => {
    expect((await caller.reset({ streams: ["stream-a"] })).affected).toBe(1);
    expect(await position("stream-a")).toEqual({ at: -1, blocked: false });
    expect((await position("stream-b"))?.blocked).toBe(true);
    expect((await caller.audit()).entries[0]).toMatchObject({
      action: "reset",
      streams: ["stream-a"],
    });
  });

  it("refuses to run for no subscription in particular", async () => {
    await expect(caller.unblock({ streams: [] })).rejects.toThrow();
    await expect(caller.reset({ streams: [] })).rejects.toThrow();
  });
});
