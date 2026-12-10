vi.mock("pg", () => {
  const Pool = vi.fn().mockImplementation(function (this: any) {
    return this;
  });
  Pool.prototype.query = () => {};
  Pool.prototype.end = () => {};
  Pool.prototype.connect = () => {};
  return {
    Pool,
    types: { setTypeParser: vi.fn(), builtins: { JSONB: 0 } },
    default: {
      Pool,
      types: { setTypeParser: vi.fn(), builtins: { JSONB: 0 } },
    },
  };
});

import { ConcurrencyError, StoreError } from "@rotorsoft/act";
import * as pg from "pg";
import { PostgresStore } from "../src/postgres-store.js";

const makeClient = (queryMock: any) => ({
  query: queryMock,
  release: vi.fn(),
});

describe("PostgresStore", () => {
  let store: PostgresStore;

  beforeEach(() => {
    store = new PostgresStore({ port: 5431, table: "store_error_test" });
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("seed", () => {
    it("logs and throws on error", async () => {
      // Simulate a client whose query throws after BEGIN
      const query = vi
        .fn()
        .mockResolvedValueOnce(undefined) // BEGIN
        .mockRejectedValueOnce(new Error("seed fail")); // CREATE SCHEMA fails

      // @ts-expect-error mock
      vi.spyOn(pg.Pool.prototype, "connect").mockResolvedValue({
        query,
        release: vi.fn(),
      });
      await expect(store.seed()).rejects.toThrow("seed fail");
    });
  });

  describe("commit", () => {
    it("returns [] for no appends, without touching the database", async () => {
      const connect = vi.spyOn(pg.Pool.prototype, "connect");
      await expect(
        store.commit([], { correlation: "c", causation: {} })
      ).resolves.toEqual([]);
      expect(connect).not.toHaveBeenCalled();
    });

    it("wraps a driver error from the head probe in StoreError('commit')", async () => {
      const cause = new Error("db error");
      vi.spyOn(pg.Pool.prototype, "connect").mockResolvedValue(
        // @ts-expect-error mock
        makeClient(vi.fn().mockRejectedValue(cause))
      );
      const error = await store
        .commit([{ stream: "stream", msgs: [{ name: "E", data: {} }] }], {
          correlation: "c",
          causation: {},
        })
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(StoreError);
      expect((error as StoreError).operation).toBe("commit");
      expect((error as StoreError).cause).toBe(cause);
    });

    it("a notify-side failure aborts the commit statement", async () => {
      // The NOTIFY rides the commit's single autocommit statement as a
      // CTE — a pg_notify failure aborts the whole statement, so
      // the insert never becomes visible without its notification.
      const queryMock = vi
        .fn()
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ version: 0 }] }) // head probe
        .mockImplementationOnce(() => Promise.reject(new Error("notify fail"))) // lock+INSERT+NOTIFY statement
        .mockResolvedValue(Promise.resolve());

      vi.spyOn(pg.Pool.prototype, "connect").mockResolvedValue(
        // @ts-expect-error mock
        makeClient(queryMock)
      );
      const notifying = new PostgresStore({
        port: 5431,
        table: "store_error_test",
        notify: true,
      });
      const error = await notifying
        .commit([{ stream: "stream", msgs: [{ name: "E", data: {} }] }], {
          correlation: "c",
          causation: {},
        })
        .catch((e: unknown) => e);
      // Wrapped like any other driver error from the insert statement.
      expect(error).toBeInstanceOf(StoreError);
      expect(((error as StoreError).cause as Error).message).toBe(
        "notify fail"
      );
    });

    it("converts a unique violation on INSERT into ConcurrencyError", async () => {
      // Without the conversion callers would see a raw pg error and not
      // know to retry; with it the standard retry path applies.
      const unique = Object.assign(new Error("duplicate key"), {
        code: "23505",
      });
      const queryMock = vi.fn((sql: string) =>
        sql.includes("INSERT")
          ? Promise.reject(unique)
          : Promise.resolve({ rowCount: 1, rows: [{ version: 4 }] })
      );
      vi.spyOn(pg.Pool.prototype, "connect").mockResolvedValue(
        // @ts-expect-error mock
        makeClient(queryMock)
      );
      await expect(
        store.commit([{ stream: "stream", msgs: [{ name: "E", data: {} }] }], {
          correlation: "c",
          causation: {},
        })
      ).rejects.toBeInstanceOf(ConcurrencyError);
    });
  });

  describe("query", () => {
    it("reads one stream a page at a time, under the head", async () => {
      let id = 0;
      const page = (n: number) => ({
        rows: Array.from({ length: n }, () => ({ id: id++, pii: null })),
      });
      const spy = vi
        .spyOn(pg.Pool.prototype, "query")
        // @ts-expect-error mock
        .mockResolvedValueOnce(page(1000))
        // @ts-expect-error mock
        .mockResolvedValueOnce({ rows: [{ head: 2499 }] })
        // @ts-expect-error mock
        .mockResolvedValueOnce(page(1000))
        // @ts-expect-error mock
        .mockResolvedValueOnce(page(500));
      let reads_at_first = -1;
      const count = await store.query(
        () => {
          if (reads_at_first < 0) reads_at_first = spy.mock.calls.length;
        },
        { stream: "s", stream_exact: true, with_pii: false }
      );
      expect(count).toBe(2500);
      expect(reads_at_first).toBe(2);
      expect(spy).toHaveBeenCalledTimes(4);
      // Each page resumes past the last id of the one before, under the head.
      expect(spy.mock.calls[2][1]).toEqual([2499, 999, "s", 1000]);
      expect(spy.mock.calls[3][1]).toEqual([2499, 1999, "s", 1000]);
    });

    it("streams any other read through a cursor, one fetch per batch", async () => {
      let id = 0;
      const batches = [1000, 1000, 500];
      const sent: string[] = [];
      const queryMock = vi.fn((sql: string) => {
        sent.push(sql.split(" ")[0]);
        return Promise.resolve(
          sql.startsWith("FETCH")
            ? {
                rows: Array.from({ length: batches.shift()! }, () => ({
                  id: id++,
                  pii: null,
                })),
              }
            : { rows: [] }
        );
      });
      const client = makeClient(queryMock);
      vi.spyOn(pg.Pool.prototype, "connect").mockResolvedValue(
        // @ts-expect-error mock
        client
      );
      let fetches_at_first = -1;
      const count = await store.query(
        () => {
          if (fetches_at_first < 0)
            fetches_at_first = sent.filter((s) => s === "FETCH").length;
        },
        { names: ["E"], with_pii: false }
      );
      expect(count).toBe(2500);
      expect(fetches_at_first).toBe(1);
      expect(sent).toEqual([
        "BEGIN",
        "SET",
        "DECLARE",
        "FETCH",
        "FETCH",
        "FETCH",
        "COMMIT",
      ]);
      expect(client.release).toHaveBeenCalledWith();
    });

    it("drops the cursor's connection when the read fails", async () => {
      const queryMock = vi.fn((sql: string) =>
        Promise.resolve(
          sql.startsWith("FETCH")
            ? { rows: [{ id: 1, pii: null }] }
            : { rows: [] }
        )
      );
      const client = makeClient(queryMock);
      vi.spyOn(pg.Pool.prototype, "connect").mockResolvedValue(
        // @ts-expect-error mock
        client
      );
      await expect(
        store.query(
          () => {
            throw new Error("callback failed");
          },
          { with_pii: false }
        )
      ).rejects.toThrow("callback failed");
      expect(client.release).toHaveBeenCalledWith(true);
      expect(queryMock).not.toHaveBeenCalledWith("COMMIT");
    });
  });

  describe("query_stats", () => {
    it("binds the limit as a parameter on both the heads and full-scan paths", async () => {
      const querySpy = vi
        .spyOn(pg.Pool.prototype, "query")
        // @ts-expect-error mock
        .mockResolvedValue({ rows: [], rowCount: 0 });
      await store.query_stats(["s"], { limit: 7, tail: true });
      await store.query_stats(["s"], { limit: 7, count: true });
      expect(querySpy).toHaveBeenCalledTimes(3);
      for (const [sql, params] of querySpy.mock.calls as unknown as [
        string,
        unknown[],
      ][]) {
        expect(sql).not.toMatch(/LIMIT 7/);
        expect(sql).toMatch(/LIMIT \$\d+/);
        expect(params.at(-1)).toBe(7);
      }
    });
  });

  describe("claim", () => {
    it("wraps a DB error in StoreError (preserving the cause)", async () => {
      vi.spyOn(pg.Pool.prototype, "connect").mockResolvedValue(
        // @ts-expect-error mock
        makeClient(vi.fn().mockRejectedValue(new Error("claim error")))
      );
      const err = await store.claim(5, 5, "w", 10000).catch((e) => e);
      expect(err).toBeInstanceOf(StoreError);
      expect(err.operation).toBe("claim");
      expect((err.cause as Error).message).toBe("claim error");
    });
  });

  describe("subscribe", () => {
    it("returns defaults on empty input", async () => {
      // Empty input still queries max_at via client
      vi.spyOn(pg.Pool.prototype, "connect").mockResolvedValue(
        // @ts-expect-error mock
        makeClient(
          vi
            .fn()
            .mockResolvedValueOnce({}) // BEGIN
            .mockResolvedValueOnce({ rows: [{ max: null }] }) // SELECT MAX(at)
            .mockResolvedValueOnce({}) // COMMIT
        )
      );
      const result = await store.subscribe([]);
      expect(result).toEqual({
        subscribed: 0,
        watermark: -1,
        correlated_at: -1,
      });
    });

    it("handles undefined rowCount in INSERT", async () => {
      vi.spyOn(pg.Pool.prototype, "connect").mockResolvedValue(
        // @ts-expect-error mock
        makeClient(
          vi
            .fn()
            .mockResolvedValueOnce({}) // BEGIN
            .mockResolvedValueOnce({ rowCount: undefined }) // INSERT
            .mockResolvedValueOnce({ rowCount: 0 }) // priority/lane/mark UPDATE
            .mockResolvedValueOnce({ rows: [{ max: 42 }] }) // SELECT MAX(at)
            .mockResolvedValueOnce({}) // COMMIT
        )
      );
      const result = await store.subscribe([{ stream: "s" }]);
      expect(result).toEqual({
        subscribed: 0,
        watermark: 42,
        correlated_at: -1,
      });
    });

    it("wraps a DB error in StoreError", async () => {
      vi.spyOn(pg.Pool.prototype, "connect").mockResolvedValue(
        // @ts-expect-error mock
        makeClient(vi.fn().mockRejectedValue(new Error("subscribe error")))
      );
      await expect(store.subscribe([{ stream: "s" }])).rejects.toThrow(
        StoreError
      );
    });
  });

  describe("ack", () => {
    it("wraps a DB error in StoreError", async () => {
      vi.spyOn(pg.Pool.prototype, "connect").mockResolvedValue(
        // @ts-expect-error mock
        makeClient(vi.fn().mockRejectedValue(new Error("ack error")))
      );
      await expect(
        store.ack([{ stream: "s", lagging: false, by: "a", at: 1, retry: 0 }])
      ).rejects.toThrow(StoreError);
    });
  });

  describe("block", () => {
    it("wraps a DB error in StoreError", async () => {
      vi.spyOn(pg.Pool.prototype, "connect").mockResolvedValue(
        // @ts-expect-error mock
        makeClient(vi.fn().mockRejectedValue(new Error("block error")))
      );
      await expect(
        store.block([
          { stream: "s", lagging: false, by: "a", at: 1, retry: 0, error: "" },
        ])
      ).rejects.toThrow(StoreError);
    });
  });

  describe("recovery writes", () => {
    it.each([
      ["defer", (s: PostgresStore) => s.defer(["s"], Date.now())],
      ["reset", (s: PostgresStore) => s.reset(["s"])],
      ["unblock", (s: PostgresStore) => s.unblock({ stream: "^s" })],
      ["prioritize", (s: PostgresStore) => s.prioritize({ stream: "^s" }, 1)],
    ])("%s wraps a DB error in StoreError", async (operation, call) => {
      const cause = new Error(`${operation} error`);
      vi.spyOn(pg.Pool.prototype, "query").mockRejectedValue(cause);
      const error = await call(store).catch((e) => e);
      expect(error).toBeInstanceOf(StoreError);
      expect(error.operation).toBe(operation);
      expect(error.cause).toBe(cause);
    });
  });

  describe("notify", () => {
    // The notify subscription is opt-in via `notify: true` in the
    // store config — without it, `store.notify` is undefined and the
    // orchestrator never wires LISTEN/NOTIFY.
    let notifyStore: PostgresStore;
    beforeEach(() => {
      notifyStore = new PostgresStore({
        port: 5431,
        table: "store_error_test",
        notify: true,
      });
    });

    it("is undefined when config.notify is false", () => {
      expect(store.notify).toBeUndefined();
      expect(notifyStore.notify).toBeTypeOf("function");
    });

    it("ignores notifications on a different channel", async () => {
      // Hold the registered `notification` listener so we can call it
      // directly with a synthetic message — pg-pool can in theory
      // deliver buffered notifications from a reused client even after
      // we've LISTEN'd a fresh channel.
      let captured: ((msg: any) => void) | undefined;
      const client = {
        query: vi.fn().mockResolvedValue({}),
        on: vi.fn((event: string, fn: any) => {
          if (event === "notification") captured = fn;
        }),
        removeListener: vi.fn(),
        release: vi.fn(),
      };
      vi.spyOn(pg.Pool.prototype, "connect").mockResolvedValue(
        // @ts-expect-error mock
        client
      );
      const handler = vi.fn();
      await notifyStore.notify!(handler);
      expect(captured).toBeTypeOf("function");
      // Synthetic message on a foreign channel — must be ignored.
      captured!({ channel: "some_other_channel", payload: "{}" });
      expect(handler).not.toHaveBeenCalled();
    });

    it("releases the listen client when LISTEN throws", async () => {
      // Successful connect, but LISTEN fails — exercises the clean-up
      // branch in `notify()` that detaches the listener and destroys
      // the client before rethrowing. Without this branch, a bad LISTEN
      // would leak a connection from the pool.
      const release = vi.fn();
      const on = vi.fn();
      const removeListener = vi.fn();
      const client = {
        query: vi
          .fn()
          .mockImplementationOnce(() =>
            Promise.reject(new Error("listen fail"))
          ),
        on,
        removeListener,
        release,
      };
      vi.spyOn(pg.Pool.prototype, "connect").mockResolvedValue(
        // @ts-expect-error mock
        client
      );
      await expect(notifyStore.notify!(() => {})).rejects.toThrow(
        "listen fail"
      );
      // Listener attached then detached; client released with destroy=true.
      expect(on).toHaveBeenCalledWith("notification", expect.any(Function));
      expect(removeListener).toHaveBeenCalledWith(
        "notification",
        expect.any(Function)
      );
      expect(release).toHaveBeenCalledWith(true);
    });
  });

  describe("correlation lease", () => {
    it("reports the lease as not held when rowCount is null (defensive)", async () => {
      vi.spyOn(pg.Pool.prototype, "connect").mockResolvedValue(
        // @ts-expect-error mock — pg types rowCount as number | null
        makeClient(vi.fn().mockResolvedValue({ rowCount: null, rows: [{}] }))
      );
      // Failing closed matters more here than elsewhere: believing we hold a
      // lease we do not would put two workers on the same scan, which is the
      // duplication the lease exists to remove.
      const result = await store.subscribe([], undefined, {
        key: "k",
        by: "w",
        millis: 1000,
      });
      expect(result.correlating).toBe(false);
    });
  });

  describe("prioritize", () => {
    it("returns 0 when rowCount is undefined (defensive)", async () => {
      vi.spyOn(pg.Pool.prototype, "query").mockResolvedValue(
        // @ts-expect-error mock — pg type says rowCount: number | null
        { rowCount: null }
      );
      const result = await store.prioritize({}, 5);
      expect(result).toBe(0);
    });
  });

  describe("reset", () => {
    it("returns 0 when rowCount is undefined for filter form (defensive)", async () => {
      vi.spyOn(pg.Pool.prototype, "query").mockResolvedValue(
        // @ts-expect-error mock — pg type says rowCount: number | null
        { rowCount: null }
      );
      const result = await store.reset({ stream: "^never-matches-" });
      expect(result).toBe(0);
    });
  });

  describe("unblock", () => {
    it("returns 0 when rowCount is undefined for array form (defensive)", async () => {
      vi.spyOn(pg.Pool.prototype, "query").mockResolvedValue(
        // @ts-expect-error mock — pg type says rowCount: number | null
        { rowCount: null }
      );
      const result = await store.unblock(["never-blocked"]);
      expect(result).toBe(0);
    });

    it("returns 0 when rowCount is undefined for filter form (defensive)", async () => {
      vi.spyOn(pg.Pool.prototype, "query").mockResolvedValue(
        // @ts-expect-error mock — pg type says rowCount: number | null
        { rowCount: null }
      );
      const result = await store.unblock({ stream: "^never-blocked-" });
      expect(result).toBe(0);
    });
  });

  describe("defer", () => {
    it("returns 0 when rowCount is undefined for array form (defensive)", async () => {
      vi.spyOn(pg.Pool.prototype, "query").mockResolvedValue(
        // @ts-expect-error mock — pg type says rowCount: number | null
        { rowCount: null }
      );
      const result = await store.defer(["never-deferred"], Date.now());
      expect(result).toBe(0);
    });

    it("returns 0 when rowCount is undefined for filter form (defensive)", async () => {
      vi.spyOn(pg.Pool.prototype, "query").mockResolvedValue(
        // @ts-expect-error mock — pg type says rowCount: number | null
        { rowCount: null }
      );
      const result = await store.defer(
        { stream: "^never-deferred-" },
        Date.now()
      );
      expect(result).toBe(0);
    });
  });

  describe("forget_pii", () => {
    it("returns 0 when rowCount is undefined (defensive)", async () => {
      vi.spyOn(pg.Pool.prototype, "query").mockResolvedValue(
        // @ts-expect-error mock — pg type says rowCount: number | null
        { rowCount: null }
      );
      const result = await store.forget_pii("never-existed");
      expect(result).toBe(0);
    });
  });

  describe("truncate (windowed)", () => {
    it("reports 0 deleted when rowCount is null (defensive)", async () => {
      const boundary = {
        id: 5,
        stream: "w",
        version: 2,
        name: "__snapshot__",
        data: {},
        created: new Date(),
        meta: { correlation: "", causation: {} },
      };
      const queryMock = vi
        .fn()
        .mockResolvedValueOnce(undefined) // BEGIN
        .mockResolvedValueOnce(undefined) // visibility lock
        .mockResolvedValueOnce({ rows: [boundary] }) // boundary SELECT
        .mockResolvedValueOnce({ rowCount: null }) // prefix DELETE
        .mockResolvedValueOnce(undefined); // COMMIT
      vi.spyOn(pg.Pool.prototype, "connect").mockResolvedValue(
        // @ts-expect-error mock
        makeClient(queryMock)
      );
      const result = await store.truncate([
        { stream: "w", before: new Date() },
      ]);
      expect(result.get("w")?.deleted).toBe(0);
      expect(result.get("w")?.committed.id).toBe(5);
    });
  });

  describe("restore", () => {
    it("swallows ROLLBACK error after a failed restore", async () => {
      // BEGIN succeeds, first TRUNCATE throws, then ROLLBACK ITSELF
      // throws — the catch in `restore` wraps ROLLBACK in
      // `.catch(() => {})` so the original error propagates rather
      // than the rollback's. Without this swallow path being
      // exercised, the function would never be called and coverage
      // would dip below 100% on PostgresStore.
      const queryMock = vi
        .fn()
        .mockResolvedValueOnce(undefined) // BEGIN
        .mockRejectedValueOnce(new Error("truncate fail")) // TRUNCATE events
        .mockRejectedValueOnce(new Error("rollback fail")); // ROLLBACK
      vi.spyOn(pg.Pool.prototype, "connect").mockResolvedValue(
        // @ts-expect-error mock
        makeClient(queryMock)
      );
      // Driver that would write one event, but TRUNCATE fails first
      // so the driver body never runs. The rollback then itself fails,
      // which the `.catch(() => {})` in the adapter swallows.
      await expect(
        store.restore(async () => {
          throw new Error("driver should not be reached");
        })
      ).rejects.toThrow("truncate fail");
    });
  });

  describe("reset (array form)", () => {
    it("returns 0 when rowCount is null (defensive)", async () => {
      // @ts-expect-error mock
      vi.spyOn(pg.Pool.prototype, "query").mockResolvedValueOnce({
        rows: [],
        rowCount: null,
      });
      expect(await store.reset(["x"])).toBe(0);
    });
  });

  describe("truncate (full)", () => {
    it("surfaces a DELETE error as a StoreError that keeps the cause", async () => {
      const queryMock = vi.fn((sql: string) =>
        sql.includes("DELETE")
          ? Promise.reject(new Error("mocked DELETE error"))
          : Promise.resolve({ rows: [], rowCount: 0 })
      );
      vi.spyOn(pg.Pool.prototype, "connect").mockResolvedValue(
        // @ts-expect-error mock
        makeClient(queryMock)
      );
      const error = await store.truncate([{ stream: "x" }]).catch((e) => e);
      expect(error).toBeInstanceOf(StoreError);
      expect(error.operation).toBe("truncate");
      expect(String(error.cause)).toMatch(/mocked DELETE error/);
    });

    it("reports 0 deleted when the DELETE rowCount is null (defensive)", async () => {
      const queryMock = vi.fn((sql: string) =>
        sql.includes("INSERT")
          ? Promise.resolve({
              rows: [
                {
                  id: 1,
                  stream: "x",
                  version: 0,
                  name: "__tombstone__",
                  data: {},
                  meta: {},
                  created: new Date(),
                },
              ],
              rowCount: 1,
            })
          : Promise.resolve({ rows: [], rowCount: null })
      );
      vi.spyOn(pg.Pool.prototype, "connect").mockResolvedValue(
        // @ts-expect-error mock
        makeClient(queryMock)
      );
      const result = await store.truncate([{ stream: "x" }]);
      expect(result.get("x")?.deleted).toBe(0);
    });
  });

  describe("ROLLBACK failure", () => {
    it("still surfaces the original error from every transactional op", async () => {
      // Every query fails, the ROLLBACK included.
      vi.spyOn(pg.Pool.prototype, "connect").mockResolvedValue(
        // @ts-expect-error mock
        makeClient(vi.fn().mockRejectedValue(new Error("connection dead")))
      );
      const lease = { stream: "x", at: 0, by: "w", retry: 0, lagging: false };
      await expect(store.ack([lease])).rejects.toThrow(StoreError);
      await expect(store.claim(1, 0, "w", 1000)).rejects.toThrow(StoreError);
      await expect(store.subscribe([{ stream: "x" }])).rejects.toThrow(
        StoreError
      );
      await expect(store.block([{ ...lease, error: "e" }])).rejects.toThrow(
        StoreError
      );
      await expect(
        store.commit([{ stream: "s", msgs: [{ name: "A", data: {} }] }], {
          correlation: "",
          causation: {},
        })
      ).rejects.toThrow();
      await expect(store.truncate([{ stream: "x" }])).rejects.toThrow();
    });
  });
});
