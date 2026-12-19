import { randomBytes } from "node:crypto";
import type { Store } from "@rotorsoft/act/types";
import { afterEach, describe, expect, it } from "vitest";
import { uid } from "./fixtures/helpers.js";

/**
 * A store that offers `pii_encryption` also implements the optional
 * {@link Store.forget_pii} and {@link Store.restore}; the kit exercises both.
 */
export type PiiEncryptionStore = Store &
  Required<Pick<Store, "forget_pii" | "restore">>;

/** The options of a store with a key per group of streams. */
export type PiiKeyring = {
  readonly algorithm: "aes-256-gcm";
  readonly keyId: (stream: string) => string;
  readonly keyProvider: (
    id: string
  ) => Buffer | undefined | Promise<Buffer | undefined>;
  readonly keyTtlMs: number;
};

/**
 * One database under test, returned by {@link PiiEncryptionTckOptions.open}.
 * Every store it opens must see the same rows.
 */
export type PiiEncryptionTckDb = {
  /**
   * Opens a store on this database, encrypting the pii column with `key`
   * (32 bytes, AES-256-GCM) when one is given, and in the clear when not.
   * The kit disposes every store it opens after each test.
   */
  readonly store: (key?: Buffer) => Promise<PiiEncryptionStore>;
  /**
   * Opens a store on this database with these options as its
   * `pii_encryption`. Needed when {@link PiiEncryptionTckOptions.keyed} is
   * set.
   */
  readonly keyed?: (encryption: PiiKeyring) => Promise<PiiEncryptionStore>;
  /**
   * Reads the stream's pii column as stored, bypassing the store: one value
   * per event in version order, JSON-decoded (a ciphertext is a string, a
   * plaintext payload an object, a missing payload `null`).
   */
  readonly readPii: (stream: string) => Promise<unknown[]>;
  /**
   * Overwrites every pii value in the stream with a base64-shaped string
   * that is not a valid ciphertext, bypassing the store.
   */
  readonly corruptPii: (stream: string) => Promise<void>;
  /** Releases what `open` acquired, after the kit disposes the stores. */
  readonly close: () => Promise<void>;
};

/**
 * Options for {@link runPiiEncryptionTck}.
 */
export type PiiEncryptionTckOptions = {
  /**
   * Display name for the implementation under test. Becomes the
   * top-level `describe` block in the vitest run.
   */
  readonly name: string;
  /**
   * Invoked once per test. Returns a database that may be fresh or shared
   * across tests: every test writes to streams of its own.
   */
  readonly open: () => Promise<PiiEncryptionTckDb>;
  /**
   * Also run the cases for a key per group of streams, on stores opened with
   * {@link PiiEncryptionTckDb.keyed}. Default false.
   */
  readonly keyed?: boolean;
};

// Adapters throw act-crypto's DecryptionError; matched by name so the kit
// needs no dependency on act-crypto.
const DECRYPTION_ERROR = { name: "DecryptionError" };

// A query callback for reads that only check whether the read succeeds.
const ignore = (): void => {};

/**
 * Runs the pii-encryption test compatibility kit: the adapter-layer
 * encryption of the `events.pii` column that a store offers through
 * a `pii_encryption` option. `runStoreTck`'s `pii_isolation` capability covers
 * pii in the clear; this kit covers the encryption around it:
 * - round-trip through commit and query, with only ciphertext at rest
 * - `forget_pii` nulls encrypted values
 * - events without pii stay `null`
 * - a wrong key or a tampered value fails the read with `DecryptionError`
 * - a read with `with_pii: false` survives rows it cannot decrypt
 * - rows written before encryption was enabled stay readable
 * - the restore driver encrypts like commit does
 * - with `keyed`: each group of streams has its own key; a deleted key reads
 *   as `null` and refuses writes, once its time is up; a provider that fails
 *   is an error
 * - a `Date` in pii comes back as the same ISO string as one in `data`
 *
 * @example
 * ```ts
 * import { runPiiEncryptionTck } from "@rotorsoft/act-tck";
 *
 * runPiiEncryptionTck({
 *   name: "MyStore pii_encryption",
 *   open: async () => ({
 *     store: async (key) => new MyStore({ url, pii_encryption: key
 *       ? { keyProvider: () => key, algorithm: "aes-256-gcm" }
 *       : undefined }),
 *     readPii: (stream) => readRawPii(stream),
 *     corruptPii: (stream) => overwriteRawPii(stream),
 *     close: async () => {},
 *   }),
 * });
 * ```
 */
export function runPiiEncryptionTck(options: PiiEncryptionTckOptions): void {
  const { name, open } = options;
  describe(name, () => {
    const opened: Array<{
      db: PiiEncryptionTckDb;
      stores: PiiEncryptionStore[];
    }> = [];

    // Opens a database whose stores are disposed after each test.
    async function db() {
      const raw = await open();
      const entry = { db: raw, stores: [] as PiiEncryptionStore[] };
      opened.push(entry);
      return {
        ...raw,
        store: async (key?: Buffer) => {
          const s = await raw.store(key);
          entry.stores.push(s);
          return s;
        },
        keyed: async (encryption: PiiKeyring) => {
          const s = await raw.keyed!(encryption);
          entry.stores.push(s);
          return s;
        },
      };
    }

    afterEach(async () => {
      for (const { db, stores } of opened.splice(0)) {
        for (const s of stores) await s.dispose();
        await db.close();
      }
    });

    it("round-trips an event's pii through commit and query (encrypted at rest)", async () => {
      const d = await db();
      const store = await d.store(randomBytes(32));
      const stream = `roundtrip-${uid()}`;

      const committed = await store.commit(
        [
          {
            stream,
            msgs: [
              {
                name: "UserRegistered",
                data: { plan: "gold" },
                pii: { email: "alice@example.com", name: "Alice" },
              },
            ],
          },
        ],
        { correlation: "c1", causation: {} }
      );
      expect(committed[0]?.pii).toEqual({
        email: "alice@example.com",
        name: "Alice",
      });

      const seen: unknown[] = [];
      await store.query((e) => void seen.push(e.pii), {
        stream,
        stream_exact: true,
      });
      expect(seen[0]).toEqual({ email: "alice@example.com", name: "Alice" });

      // At rest the column holds a ciphertext string, never the cleartext.
      const [at_rest] = await d.readPii(stream);
      expect(typeof at_rest).toBe("string");
      expect((at_rest as string).length).toBeGreaterThan(0);
      expect(at_rest as string).not.toContain("alice@example.com");
    });

    it("forget_pii nulls the column regardless of ciphertext", async () => {
      const d = await db();
      const store = await d.store(randomBytes(32));
      const stream = `forget-${uid()}`;

      await store.commit(
        [
          {
            stream,
            msgs: [
              {
                name: "UserRegistered",
                data: {},
                pii: { email: "bob@example.com" },
              },
              {
                name: "UserUpdated",
                data: {},
                pii: { email: "bob+new@example.com" },
              },
            ],
          },
        ],
        { correlation: "c2", causation: {} }
      );

      expect(await store.forget_pii(stream)).toBe(2);

      const seen: unknown[] = [];
      await store.query((e) => void seen.push(e.pii), {
        stream,
        stream_exact: true,
      });
      expect(seen).toHaveLength(2);
      expect(seen.every((pii) => pii == null)).toBe(true);

      // A second call returns 0: idempotent.
      expect(await store.forget_pii(stream)).toBe(0);
    });

    it("passes through events with no pii (encryption only wraps non-null payloads)", async () => {
      const d = await db();
      const store = await d.store(randomBytes(32));
      const stream = `none-${uid()}`;

      await store.commit(
        [{ stream, msgs: [{ name: "Ping", data: { n: 1 } }] }],
        { correlation: "c3", causation: {} }
      );

      expect(await d.readPii(stream)).toEqual([null]);

      const seen: unknown[] = [];
      await store.query((e) => void seen.push(e.pii), {
        stream,
        stream_exact: true,
      });
      expect(seen[0]).toBeNull();
    });

    it("throws DecryptionError when the read key disagrees with the write key", async () => {
      const d = await db();
      const writer = await d.store(randomBytes(32));
      const reader = await d.store(randomBytes(32));
      const stream = `wrongkey-${uid()}`;

      await writer.commit(
        [
          {
            stream,
            msgs: [
              {
                name: "UserRegistered",
                data: {},
                pii: { email: "x@example.com" },
              },
            ],
          },
        ],
        { correlation: "c4", causation: {} }
      );

      // Control: the writer's own key reads the row.
      await expect(
        writer.query(ignore, { stream, stream_exact: true })
      ).resolves.toBe(1);
      await expect(
        reader.query(ignore, { stream, stream_exact: true })
      ).rejects.toMatchObject(DECRYPTION_ERROR);
    });

    it("throws DecryptionError on tampered ciphertext", async () => {
      const d = await db();
      const store = await d.store(randomBytes(32));
      const stream = `tamper-${uid()}`;

      await store.commit(
        [
          {
            stream,
            msgs: [
              {
                name: "UserRegistered",
                data: {},
                pii: { email: "y@example.com" },
              },
            ],
          },
        ],
        { correlation: "c5", causation: {} }
      );
      await d.corruptPii(stream);

      await expect(
        store.query(ignore, { stream, stream_exact: true })
      ).rejects.toMatchObject(DECRYPTION_ERROR);
    });

    it("a declined payload survives a row the default read cannot decrypt", async () => {
      // A corrupt row fails any read that asks for the payload, and used to
      // take the correlate scan (and so every stream's reactions) down with
      // it. A read that declines the payload never decrypts, so it cannot
      // trip.
      const d = await db();
      const store = await d.store(randomBytes(32));
      const stream = `declined-${uid()}`;

      await store.commit(
        [
          {
            stream,
            msgs: [
              {
                name: "UserRegistered",
                data: { a: 1 },
                pii: { email: "x@y.com" },
              },
              {
                name: "UserRegistered",
                data: { a: 2 },
                pii: { email: "p@q.com" },
              },
            ],
          },
        ],
        { correlation: "c-declined", causation: {} }
      );
      await d.corruptPii(stream);

      // Control: the default read still fails loudly.
      await expect(
        store.query(ignore, { stream, stream_exact: true })
      ).rejects.toMatchObject(DECRYPTION_ERROR);

      // The declining read gets every row, with the payload omitted.
      const seen: { name: string; pii: unknown; data: unknown }[] = [];
      await store.query(
        (e) =>
          void seen.push({ name: e.name as string, pii: e.pii, data: e.data }),
        { stream, stream_exact: true, with_pii: false }
      );
      expect(seen).toHaveLength(2);
      for (const e of seen) {
        expect(e.pii == null).toBe(true);
        expect(e.name).toBe("UserRegistered");
      }
      expect(seen.map((e) => e.data)).toEqual([{ a: 1 }, { a: 2 }]);
    });

    it("reads pre-encryption (plaintext object) rows transparently", async () => {
      // An operator wrote events before enabling encryption, then restarted
      // with pii_encryption configured. New writes are encrypted; old rows
      // stay readable because a ciphertext is a string and a plaintext
      // payload is an object.
      const d = await db();
      const plain = await d.store();
      const stream = `mixed-${uid()}`;
      await plain.commit(
        [
          {
            stream,
            msgs: [
              {
                name: "UserRegistered",
                data: {},
                pii: { email: "legacy@example.com" },
              },
            ],
          },
        ],
        { correlation: "c6a", causation: {} }
      );

      const enc = await d.store(randomBytes(32));
      await enc.commit(
        [
          {
            stream,
            msgs: [
              {
                name: "UserUpdated",
                data: {},
                pii: { email: "current@example.com" },
              },
            ],
          },
        ],
        { correlation: "c6b", causation: {} }
      );

      const seen: unknown[] = [];
      await enc.query((e) => void seen.push(e.pii), {
        stream,
        stream_exact: true,
      });
      expect(seen).toEqual([
        { email: "legacy@example.com" },
        { email: "current@example.com" },
      ]);
    });

    it("encrypts via the restore driver (rebuild path is symmetric)", async () => {
      const d = await db();
      const store = await d.store(randomBytes(32));
      const stream = `restore-${uid()}`;

      await store.restore(async (insert) => {
        await insert({
          id: 0,
          stream,
          version: 0,
          name: "UserRegistered",
          data: {},
          pii: { email: "restored@example.com" },
          created: new Date("2025-01-01T00:00:00Z"),
          meta: { correlation: "c7", causation: {} },
        });
        // A second event with no pii: the null branch on the restore path.
        await insert({
          id: 1,
          stream,
          version: 1,
          name: "Ping",
          data: { n: 1 },
          created: new Date("2025-01-01T00:01:00Z"),
          meta: { correlation: "c7", causation: {} },
        });
      });

      const at_rest = await d.readPii(stream);
      expect(typeof at_rest[0]).toBe("string");
      expect(at_rest[1]).toBeNull();

      const seen: unknown[] = [];
      await store.query((e) => void seen.push(e.pii), {
        stream,
        stream_exact: true,
      });
      expect(seen[0]).toEqual({ email: "restored@example.com" });
      expect(seen[1]).toBeNull();
    });

    it("round-trips a Date in pii losslessly under encryption", async () => {
      // `data.at` is the in-row control: it never travels through the
      // envelope.
      const d = await db();
      const store = await d.store(randomBytes(32));
      const stream = `date-enc-${uid()}`;
      const when = new Date("2024-03-01T10:20:30.000Z");

      await store.commit(
        [
          {
            stream,
            msgs: [
              { name: "Probed", data: { at: when }, pii: { born: when } },
            ] as never,
          },
        ],
        { correlation: uid(), causation: {} }
      );

      const rows: Array<{ data: unknown; pii: unknown }> = [];
      await store.query((e) => void rows.push(e as never), { stream });

      expect(rows).toHaveLength(1);
      // The store returns what it stored, identically in both columns:
      // encryption is an at-rest concern, not a payload-type change. Typing
      // these back to `Date` is the framework's job, from the declared
      // `z.date()`.
      expect(typeof (rows[0].data as { at: unknown }).at).toBe("string");
      expect((rows[0].pii as { born: unknown }).born).toBe(when.toISOString());
    });

    describe.skipIf(!options.keyed)("with a key per group of streams", () => {
      // Two tenants, each with a key the test can delete.
      async function tenants(keyTtlMs = 0) {
        const d = await db();
        const [a, b] = [`a-${uid()}`, `b-${uid()}`];
        const keys = new Map([
          [a, randomBytes(32)],
          [b, randomBytes(32)],
        ]);
        let failing = false;
        const encryption: PiiKeyring = {
          algorithm: "aes-256-gcm",
          keyId: (stream) => stream.split(":")[0],
          keyProvider: async (id) => {
            if (failing) throw new Error("key service down");
            return keys.get(id);
          },
          keyTtlMs,
        };
        const store = await d.keyed(encryption);
        const add = (tenant: string, email: string) =>
          store.commit(
            [
              {
                stream: `${tenant}:1`,
                msgs: [{ name: "UserRegistered", data: {}, pii: { email } }],
              },
            ],
            { correlation: "keyed", causation: {} }
          );
        const read = async (tenant: string, from = store) => {
          const seen: unknown[] = [];
          await from.query((e) => void seen.push(e.pii), {
            stream: `${tenant}:1`,
            stream_exact: true,
          });
          return seen;
        };
        await add(a, "ann@x.io");
        await add(b, "bob@x.io");
        return {
          ...{ d, a, b, keys, encryption, store, add, read },
          fail: (on: boolean) => {
            failing = on;
          },
        };
      }

      it("reads each stream with its own key", async () => {
        const { d, a, b, keys, encryption, read } = await tenants();
        expect(await read(a)).toEqual([{ email: "ann@x.io" }]);
        expect(await read(b)).toEqual([{ email: "bob@x.io" }]);
        for (const tenant of [a, b]) {
          const [at_rest] = await d.readPii(`${tenant}:1`);
          expect(typeof at_rest).toBe("string");
        }
        // Control: the other tenant's key doesn't open it.
        const swapped = await d.keyed({
          ...encryption,
          keyProvider: () => keys.get(b),
        });
        expect(await read(b, swapped)).toEqual([{ email: "bob@x.io" }]);
        await expect(read(a, swapped)).rejects.toMatchObject(DECRYPTION_ERROR);
      });

      it("a deleted key reads as null, refuses writes, and leaves the others", async () => {
        const { d, a, b, keys, read, add } = await tenants();
        keys.delete(a);
        expect(await read(a)).toEqual([null]);
        await expect(add(a, "new@x.io")).rejects.toThrow();
        expect(await d.readPii(`${a}:1`)).toHaveLength(1);
        await add(b, "bob2@x.io");
        expect(await read(b)).toEqual([
          { email: "bob@x.io" },
          { email: "bob2@x.io" },
        ]);
      });

      it("a deleted key is used until its time is up, and not after", async () => {
        const ttl = 300;
        const { a, keys, read } = await tenants(ttl);
        // Starts its time anew at a known moment.
        await new Promise((r) => setTimeout(r, ttl));
        expect(await read(a)).toEqual([{ email: "ann@x.io" }]);
        keys.delete(a);
        expect(await read(a)).toEqual([{ email: "ann@x.io" }]);
        await new Promise((r) => setTimeout(r, ttl));
        expect(await read(a)).toEqual([null]);
      });

      it("a provider that fails is an error, not an erased value", async () => {
        const { a, read, add, fail } = await tenants();
        fail(true);
        await expect(read(a)).rejects.toThrow();
        await expect(add(a, "new@x.io")).rejects.toThrow();
        fail(false);
        expect(await read(a)).toEqual([{ email: "ann@x.io" }]);
      });

      it("the restore driver encrypts with the key of the stream it writes", async () => {
        const { a, b, keys, store, read } = await tenants();
        const events: Parameters<
          Parameters<Parameters<PiiEncryptionStore["restore"]>[0]>[0]
        >[0][] = [];
        await store.query((e) => void events.push(e as never), {
          stream: `^${a}:`,
        });
        // As a rename does: the same event, on another tenant's stream.
        await store.restore(async (callback) => {
          for (const e of events)
            await callback({ ...e, stream: `${b}:1` } as never);
        });
        expect(await read(b)).toEqual([{ email: "ann@x.io" }]);
        keys.delete(a);
        expect(await read(b)).toEqual([{ email: "ann@x.io" }]);
      });
    });
  });
}
