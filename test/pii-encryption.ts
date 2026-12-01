/**
 * Adapter-layer envelope encryption for the `events.pii` column, one suite
 * for every SQL adapter that offers `pii_encryption`. The framework's
 * `pii_isolation` capability is covered by the store TCK in the clear; this
 * suite covers the optional encryption shell around the column: round-trip
 * with ciphertext at rest, forget semantics, wrong-key and tampered-payload
 * faults, a declined payload over corrupt rows, mixed-data rollout from a
 * pre-encryption baseline, and the restore path.
 *
 * Each adapter spec supplies a `PiiDb`: how to open a store on one database,
 * how to read the column as stored, and how to corrupt it.
 */
import { randomBytes } from "node:crypto";
import type { Store } from "@rotorsoft/act";
import { Chance } from "chance";
import { afterEach, describe, expect, it } from "vitest";

const chance = new Chance();

// Both SQL adapters implement the optional pii and restore methods.
type PiiStore = Store & Required<Pick<Store, "forget_pii" | "restore">>;

export type PiiDb = {
  // A store on this database, encrypting with `key` when one is given.
  store: (key?: Buffer) => Promise<PiiStore>;
  // The stream's pii column as stored, JSON-decoded, in version order.
  read_pii: (stream: string) => Promise<unknown[]>;
  // Overwrites every pii value in the stream with base64-shaped junk.
  corrupt_pii: (stream: string) => Promise<void>;
  close: () => Promise<void>;
};

// The adapters throw act-crypto's DecryptionError; matched by name so this
// root-level file needs no dependency on act-crypto.
const DECRYPTION_ERROR = { name: "DecryptionError" };

export function run_pii_encryption_suite(
  name: string,
  open: () => Promise<PiiDb>
) {
  describe(name, () => {
    const opened: Array<{ db: PiiDb; stores: PiiStore[] }> = [];

    // Opens a database whose stores are disposed after each test.
    async function db() {
      const raw = await open();
      const entry = { db: raw, stores: [] as PiiStore[] };
      opened.push(entry);
      return {
        ...raw,
        store: async (key?: Buffer) => {
          const s = await raw.store(key);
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
      const stream = `roundtrip-${chance.guid()}`;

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
      const [at_rest] = await d.read_pii(stream);
      expect(typeof at_rest).toBe("string");
      expect((at_rest as string).length).toBeGreaterThan(0);
      expect(at_rest as string).not.toContain("alice@example.com");
    });

    it("forget_pii nulls the column regardless of ciphertext", async () => {
      const d = await db();
      const store = await d.store(randomBytes(32));
      const stream = `forget-${chance.guid()}`;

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
      const stream = `none-${chance.guid()}`;

      await store.commit(
        [{ stream, msgs: [{ name: "Ping", data: { n: 1 } }] }],
        { correlation: "c3", causation: {} }
      );

      expect(await d.read_pii(stream)).toEqual([null]);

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
      const stream = `wrongkey-${chance.guid()}`;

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

      await expect(
        reader.query(() => {}, { stream, stream_exact: true })
      ).rejects.toMatchObject(DECRYPTION_ERROR);
    });

    it("throws DecryptionError on tampered ciphertext", async () => {
      const d = await db();
      const store = await d.store(randomBytes(32));
      const stream = `tamper-${chance.guid()}`;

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
      await d.corrupt_pii(stream);

      await expect(
        store.query(() => {}, { stream, stream_exact: true })
      ).rejects.toMatchObject(DECRYPTION_ERROR);
    });

    it("a declined payload survives a row the default read cannot decrypt", async () => {
      // A corrupt row fails any read that asks for the payload, and used to
      // take the correlate scan (and so every stream's reactions) down with
      // it. A read that declines the payload never decrypts, so it cannot
      // trip.
      const d = await db();
      const store = await d.store(randomBytes(32));
      const stream = `declined-${chance.guid()}`;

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
      await d.corrupt_pii(stream);

      // Control: the default read still fails loudly.
      await expect(
        store.query(() => {}, { stream, stream_exact: true })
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
        expect(e.pii ?? null).toBeNull();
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
      const stream = `mixed-${chance.guid()}`;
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
      const stream = `restore-${chance.guid()}`;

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

      const at_rest = await d.read_pii(stream);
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
      const stream = `date-enc-${chance.guid()}`;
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
        { correlation: chance.guid(), causation: {} }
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
  });
}
