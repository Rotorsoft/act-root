import * as adapter from "../src/adapter.js";
import { parseNotification, splitFrontiers } from "../src/adapter.js";

// The other rules run through every store in the TCK; these pin what the
// subpath publishes and the one rule a broker reads on its own.
describe("@rotorsoft/act/adapter", () => {
  it("publishes exactly the eight rules a store calls", () => {
    expect(Object.keys(adapter).sort()).toEqual([
      "checkAppends",
      "checkVersion",
      "concurrencyError",
      "fairSlots",
      "isStreamName",
      "parseNotification",
      "seedEvent",
      "splitFrontiers",
    ]);
  });
});

describe("splitFrontiers", () => {
  const row = (stream: string, at: number, priority = 0) => ({
    stream,
    at,
    priority,
  });
  const picks = (
    rows: ReturnType<typeof row>[],
    lagging: number,
    leading: number
  ) =>
    splitFrontiers(rows, lagging, leading).map(
      (p) => `${p.row.stream}:${p.lagging ? "lagging" : "leading"}`
    );

  it("picks nothing from no rows, or with no budget", () => {
    expect(picks([], 4, 4)).toEqual([]);
    expect(picks([row("a", 1)], 0, 0)).toEqual([]);
  });

  it("orders lagging by priority then watermark, and leading by newest", () => {
    const rows = [
      row("old", 1),
      row("mid", 5),
      row("new", 9),
      row("vip", 7, 5),
    ];
    expect(picks(rows, 1, 1)).toEqual(["vip:lagging", "new:leading"]);
    // Two slots: one by priority, one for the oldest whatever its priority.
    expect(picks(rows, 2, 1)).toEqual([
      "vip:lagging",
      "old:lagging",
      "new:leading",
    ]);
  });

  it("keeps the fair slots for the oldest streams the priority picks left out", () => {
    const vips = Array.from({ length: 8 }, (_, i) => row(`vip${i}`, 10 + i, 5));
    // 8 slots, 2 of them fair: the two low-priority streams get in.
    expect(picks([...vips, row("b", 2), row("a", 1)], 8, 0)).toEqual([
      ...vips.slice(0, 6).map((v) => `${v.stream}:lagging`),
      "a:lagging",
      "b:lagging",
    ]);
  });

  it("returns a stream both sides pick once, as lagging, without replacing it", () => {
    expect(picks([row("a", 1), row("b", 2)], 2, 2)).toEqual([
      "a:lagging",
      "b:lagging",
    ]);
    // Leading picks that were already taken are not made up for.
    expect(picks([row("a", 1), row("b", 2), row("c", 3)], 1, 1)).toEqual([
      "a:lagging",
      "c:leading",
    ]);
    expect(picks([row("a", 3, 1), row("b", 2)], 1, 1)).toEqual(["a:lagging"]);
  });

  it("keeps the order of rows that tie", () => {
    const rows = [row("c", 1), row("a", 1), row("b", 1)];
    expect(picks(rows, 1, 1)).toEqual(["c:lagging"]);
    expect(picks(rows, 3, 0)).toEqual(["c:lagging", "a:lagging", "b:lagging"]);
  });

  it("hands back the caller's own rows and leaves its list alone", () => {
    // InMemoryStore's rows are class instances whose fields are getters: a
    // copy would lose them.
    const rows = [row("b", 2), row("a", 1)];
    const [first] = splitFrontiers(rows, 1, 0);
    expect(first.row).toBe(rows[1]);
    expect(rows.map((r) => r.stream)).toEqual(["b", "a"]);
  });
});

describe("parseNotification", () => {
  it("reads a well-formed notification, keeping only id and name", () => {
    expect(
      parseNotification({
        stream: "s",
        by: "other",
        events: [{ id: 7, name: "Incremented", extra: true }],
      })
    ).toEqual({ stream: "s", events: [{ id: 7, name: "Incremented" }] });
  });

  it("drops malformed events and keeps the rest", () => {
    expect(
      parseNotification({
        stream: "s",
        events: [{ name: "no-id" }, null, { id: 1, name: "A" }],
      })
    ).toEqual({ stream: "s", events: [{ id: 1, name: "A" }] });
  });

  it.each([
    ["nothing", undefined],
    ["null", null],
    ["a string", "s"],
    ["a non-string stream", { stream: 42, events: [{ id: 1, name: "A" }] }],
    ["no events", { stream: "s" }],
    ["events that aren't a list", { stream: "s", events: "nope" }],
    ["an empty list", { stream: "s", events: [] }],
    [
      "only malformed events",
      { stream: "s", events: [{ id: "1", name: "X" }, null] },
    ],
  ])("finds no notification in %s", (_, raw) => {
    expect(parseNotification(raw)).toBeUndefined();
  });
});
