import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { uid } from "./fixtures/helpers.js";

/**
 * The receiver-side idempotency port of `@rotorsoft/act-ops`, typed here by
 * shape so this kit doesn't depend on that package. An `IdempotencyStore`
 * is assignable to it, and an adapter's own spec type-checks the two
 * against each other when it passes its store to {@link runIdempotencyStoreTck}.
 */
export type IdempotencyStoreUnderTest = {
  claim(key: string, now?: number): boolean | Promise<boolean>;
  commit(key: string, now?: number): void | Promise<void>;
  release(key: string): void | Promise<void>;
};

/**
 * Options for {@link runIdempotencyStoreTck}.
 */
export type IdempotencyStoreTckOptions = {
  /** Display name for the implementation under test. */
  readonly name: string;
  /**
   * Returns the store under test. Called once for the suite and once more
   * for the cross-instance case. Every call must reach the same records, the
   * way two receivers behind a load balancer share one Redis or one table;
   * an in-process store returns one shared instance. Each case uses keys of
   * its own, so records left by earlier cases don't matter.
   */
  readonly factory: () =>
    | IdempotencyStoreUnderTest
    | Promise<IdempotencyStoreUnderTest>;
  /**
   * Releases one handle the factory returned (a connection, a client),
   * called once for each. Leave it out when the factory hands out one
   * shared instance.
   */
  readonly dispose?: (store: IdempotencyStoreUnderTest) => void | Promise<void>;
  /**
   * The store's window, when it honors the optional `now` argument. Supply
   * it to run the expiry cases: a committed key dedups until `now` passes
   * its window, and is free after. A store that keeps time on its server
   * (a Redis TTL) leaves it out.
   */
  readonly ttlMs?: number;
  /**
   * The store's bound on records, when it has one. Supply it to run the
   * capacity case: filling the bound with tentative claims never evicts a
   * committed key, since losing one lets a retry run its side effect again.
   */
  readonly maxEntries?: number;
};

/**
 * Runs the receiver-side idempotency contract against a store: one winner
 * per key, a release that lets a retry through, a commit that makes every
 * later delivery a duplicate, and keys that never touch each other. Use it
 * for any `IdempotencyStore` an app plugs into `withIdempotency` or a
 * `receiver` (Redis, Postgres, DynamoDB, Workers KV).
 *
 * @example
 * ```ts
 * import { runIdempotencyStoreTck } from "@rotorsoft/act-tck";
 * import { RedisIdempotencyStore } from "../src/index.js";
 *
 * runIdempotencyStoreTck({
 *   name: "RedisIdempotencyStore",
 *   factory: () => new RedisIdempotencyStore({ url: process.env.REDIS_URL }),
 *   dispose: (store) => (store as RedisIdempotencyStore).close(),
 * });
 * ```
 */
export function runIdempotencyStoreTck(
  options: IdempotencyStoreTckOptions
): void {
  describe(`TCK / IdempotencyStore / ${options.name}`, () => {
    let store: IdempotencyStoreUnderTest;
    const key = () => `idem-${uid()}`;

    beforeAll(async () => {
      store = await options.factory();
    });
    afterAll(async () => {
      await options.dispose?.(store);
    });

    it("lets the first claim of a key win and refuses the next", async () => {
      const k = key();
      expect(await store.claim(k)).toBe(true);
      expect(await store.claim(k)).toBe(false);
    });

    it("gives one winner to concurrent claims of one key", async () => {
      // Duplicates of one delivery, arriving together.
      const k = key();
      const won = await Promise.all(
        Array.from({ length: 10 }, () => store.claim(k))
      );
      expect(won.filter(Boolean)).toHaveLength(1);
    });

    it("gives one winner to claims from two instances", async () => {
      const other = await options.factory();
      try {
        const k = key();
        const won = await Promise.all([store.claim(k), other.claim(k)]);
        expect(won.filter(Boolean)).toHaveLength(1);
      } finally {
        await options.dispose?.(other);
      }
    });

    it("lets a retry through after a release", async () => {
      // The handler failed: the sender retries with the same key.
      const k = key();
      expect(await store.claim(k)).toBe(true);
      await store.release(k);
      expect(await store.claim(k)).toBe(true);
    });

    it("dedups every later delivery once committed", async () => {
      const k = key();
      expect(await store.claim(k)).toBe(true);
      await store.commit(k);
      expect(await store.claim(k)).toBe(false);
      expect(await store.claim(k)).toBe(false);
    });

    it("keeps a committed key when a late release arrives", async () => {
      const k = key();
      expect(await store.claim(k)).toBe(true);
      await store.commit(k);
      await store.release(k);
      expect(await store.claim(k)).toBe(false);
    });

    it("records a key committed without a claim", async () => {
      // A durable store that lost the tentative claim still lands "seen".
      const k = key();
      await store.commit(k);
      expect(await store.claim(k)).toBe(false);
    });

    it("ignores a release of a key never claimed", async () => {
      const k = key();
      await store.release(k);
      expect(await store.claim(k)).toBe(true);
    });

    it("keeps keys apart", async () => {
      const [a, b] = [key(), key()];
      expect(await store.claim(a)).toBe(true);
      await store.commit(a);
      expect(await store.claim(b)).toBe(true);
      await store.release(b);
      expect(await store.claim(a)).toBe(false);
      expect(await store.claim(b)).toBe(true);
    });

    const ttl = options.ttlMs;
    it.skipIf(ttl === undefined)(
      "dedups a committed key for its whole window, then frees it",
      async () => {
        const window = ttl as number;
        const t0 = Date.now();
        const k = key();
        expect(await store.claim(k, t0)).toBe(true);
        await store.commit(k, t0);
        expect(await store.claim(k, t0 + window - 1)).toBe(false);
        expect(await store.claim(k, t0 + window + 1)).toBe(true);
      }
    );

    const max = options.maxEntries;
    it.skipIf(max === undefined)(
      "never evicts a committed key to make room",
      async () => {
        const committed = [key(), key()];
        for (const k of committed) {
          expect(await store.claim(k)).toBe(true);
          await store.commit(k);
        }
        for (let i = 0; i < (max as number) + 2; i++) await store.claim(key());
        for (const k of committed) expect(await store.claim(k)).toBe(false);
      }
    );
  });
}
