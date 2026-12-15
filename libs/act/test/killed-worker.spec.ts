/**
 * A killed worker can't hand back what it leased: the scan for new work
 * (5 seconds), or the stream of the reaction it was running. Each next
 * worker looks again once that lease has run out, with no commit, poll or
 * notification to tell it.
 */
import {
  act,
  InMemoryCache,
  InMemoryStore,
  type Store,
  state,
  ZodEmpty,
} from "../src/index.js";

const Tick = state({ Tick: ZodEmpty })
  .init(() => ({}))
  .emits({ Ticked: ZodEmpty })
  .on({ tick: ZodEmpty })
  .emit(() => ["Ticked", {}])
  .build();
const target = { stream: "t", actor: { id: "a", name: "a" } };

/** Awaits `work` on the fake clock, which the in-memory store waits on too. */
const clocked = async <T>(work: Promise<T>): Promise<T> => {
  let done = false;
  const settled = () => {
    done = true;
  };
  work.then(settled, settled);
  while (!done) await vi.advanceTimersByTimeAsync(1);
  return work;
};

const setup = async () => {
  const store = new InMemoryStore();
  await clocked(store.seed());
  const ran: number[] = [];
  const worker = (options: { drain?: boolean; autoSettle?: boolean } = {}) =>
    act()
      .withState(Tick)
      .on("Ticked")
      .do(async function ticked(event) {
        ran.push(event.id);
      })
      .to("ticks")
      .build({ ...options, scoped: { store, cache: new InMemoryCache() } });
  // Asks for the scan lease; a hand-back asks for zero milliseconds.
  const asked = vi.fn();
  const subscribe = store.subscribe.bind(store);
  vi.spyOn(store, "subscribe").mockImplementation(
    (...args: Parameters<Store["subscribe"]>) => {
      if (args[0].length === 0 && args[2]?.millis) asked();
      return subscribe(...args);
    }
  );
  return { store, ran, worker, asked };
};

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("a worker that died holding the scan lease", () => {
  // Nothing tells the first worker about later commits, so it stays as idle
  // as a dead one, and its lease is never handed back.
  const dies = async () => {
    const all = await setup();
    const first = all.worker();
    await clocked(first.do("tick", target, {}));
    await vi.advanceTimersByTimeAsync(100);
    expect(all.ran).toEqual([0]);
    const pending = await clocked(
      all.worker({ drain: false }).do("tick", target, {})
    );
    all.asked.mockClear();
    return { ...all, first, id: pending[0]!.event!.id };
  };

  it("leaves its work to the next worker's startup settle, once the lease runs out", async () => {
    const { ran, worker, first, id } = await dies();
    const next = worker();
    next.settle();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(ran).toEqual([0]); // refused: the lease still stands
    await vi.advanceTimersByTimeAsync(5_000);
    expect(ran).toEqual([0, id]);
    await clocked(Promise.all([first.shutdown(), next.shutdown()]));
  });

  it("control: a clean shutdown hands the lease back, so the work runs at once", async () => {
    const { ran, worker, first, id } = await dies();
    await clocked(first.shutdown());
    const next = worker();
    next.settle();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(ran).toEqual([0, id]);
    await clocked(next.shutdown());
  });

  it("is asked after once per lease while it stands, and not again after a scan", async () => {
    const { store, worker, first, asked } = await dies();
    const granted = vi.mocked(store.subscribe).getMockImplementation()!;
    let alive = true;
    // A live peer renews for as long as it has work.
    vi.mocked(store.subscribe).mockImplementation(async (...args) => {
      const result = await granted(...args);
      return alive && args[2] ? { ...result, correlating: false } : result;
    });
    const next = worker();
    next.settle();
    await vi.advanceTimersByTimeAsync(100);
    expect(asked).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(asked.mock.calls.length).toBeGreaterThanOrEqual(4);
    expect(asked.mock.calls.length).toBeLessThanOrEqual(5);

    alive = false;
    await vi.advanceTimersByTimeAsync(5_100);
    asked.mockClear();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked).not.toHaveBeenCalled();
    await clocked(Promise.all([first.shutdown(), next.shutdown()]));
  });
});

describe("a worker that died inside a reaction", () => {
  const dies = async (millis: number) => {
    const all = await setup();
    const first = all.worker({ autoSettle: false });
    await clocked(first.do("tick", target, {}));
    await clocked(first.correlate());
    const leased = await clocked(all.store.claim(1, 1, "dead", millis));
    expect(leased.map((l) => l.stream)).toEqual(["ticks"]);
    await clocked(first.shutdown());
    return all;
  };

  it("leaves its stream to the next worker, once the stream's lease runs out", async () => {
    const { ran, worker } = await dies(10_000);
    const next = worker();
    next.settle();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(ran).toEqual([]); // still leased
    await vi.advanceTimersByTimeAsync(5_100);
    expect(ran).toEqual([0]);
    await clocked(next.shutdown());
  });

  it("control: a lease that already ran out is taken at once", async () => {
    const { ran, worker } = await dies(0);
    const next = worker();
    next.settle();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(ran).toEqual([0]);
    await clocked(next.shutdown());
  });
});
