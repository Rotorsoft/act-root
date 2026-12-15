import {
  act,
  InMemoryCache,
  InMemoryStore,
  state,
  ZodEmpty,
} from "../src/index.js";

/**
 * A commit wakes every lane's settle loop, and each asks correlate to scan.
 * They share the scan in flight unless something was committed since it
 * began: then that scan may have missed it, and another one reads it.
 */

const Tick = state({ Tick: ZodEmpty })
  .init(() => ({}))
  .emits({ Ticked: ZodEmpty })
  .on({ tick: ZodEmpty })
  .emit(() => ["Ticked", {}])
  .build();
const actor = { id: "a", name: "a" };

class CountingMarks extends InMemoryStore {
  marks = 0;
  override async subscribe(...args: Parameters<InMemoryStore["subscribe"]>) {
    if (args[0].some((s) => s.correlated_at !== undefined)) this.marks++;
    return super.subscribe(...args);
  }
}

const start = async () => {
  const s = new CountingMarks();
  await s.seed();
  const ran: string[] = [];
  const app = act()
    .withState(Tick)
    .withLane({ name: "b" })
    .withLane({ name: "c" })
    .on("Ticked")
    .do(async function on_default(event) {
      ran.push(`default:${event.stream}`);
    })
    .to("on-default")
    .on("Ticked")
    .do(async function on_b(event) {
      ran.push(`b:${event.stream}`);
    })
    .to({ target: "on-b", lane: "b" })
    .on("Ticked")
    .do(async function on_c(event) {
      ran.push(`c:${event.stream}`);
    })
    .to({ target: "on-c", lane: "c" })
    .build({ scoped: { store: s, cache: new InMemoryCache() } });
  return { s, app, ran };
};

describe("lanes share the scan in flight", () => {
  it("marks a commit once, and every lane runs its reaction", async () => {
    const { s, app, ran } = await start();
    await app.do("tick", { stream: "one", actor }, {});
    await vi.waitFor(() =>
      expect([...ran].sort()).toEqual(["b:one", "c:one", "default:one"])
    );
    expect(s.marks).toBe(1);
    await app.shutdown();
  });

  it("scans again for a commit the scan in flight had already missed", async () => {
    const { s, app, ran } = await start();
    const query = s.query.bind(s);
    let scanned!: () => void;
    const missed = new Promise<void>((r) => {
      scanned = r;
    });
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    // The first scan has read the log, and its answer is still on the way.
    vi.spyOn(s, "query").mockImplementationOnce(async (...args) => {
      const found = await query(...args);
      scanned();
      await gate;
      return found;
    });
    const first = app.correlate({ limit: 100 });
    await missed;
    await app.do("tick", { stream: "late", actor }, {});
    const second = app.correlate({ limit: 100 });
    await second;
    expect(s.marks).toBe(1);
    release();
    await first;
    await vi.waitFor(() =>
      expect([...ran].sort()).toEqual(["b:late", "c:late", "default:late"])
    );
    await app.shutdown();
  });
});
