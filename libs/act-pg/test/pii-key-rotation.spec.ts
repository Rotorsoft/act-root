/** The steps of docs/guides/pii-encryption-at-rest § Rotating the key. */
import { randomBytes } from "node:crypto";
import { act, sensitive, state } from "@rotorsoft/act";
import { sandbox } from "@rotorsoft/act/test";
import {
  DecryptionError,
  decrypt,
  encrypt,
  makeKeyResolver,
} from "@rotorsoft/act-crypto";
import { Pool } from "pg";
import { z } from "zod";
import { PostgresStore } from "../src/index.js";
import { schema } from "./schema.js";

const SCHEMA = schema("pii_key_rotation");
const EVENTS = `"${SCHEMA}"."events"`;
const actor = { id: "a", name: "A" };

const User = state({ User: z.object({ email: z.string() }) })
  .init(() => ({ email: "" }))
  .emits({ Registered: z.object({ email: sensitive(z.string()) }) })
  .patch({ Registered: ({ data }) => ({ email: data.email }) })
  .on({ register: z.object({ email: z.string() }) })
  .emit("Registered")
  .discloses(() => true)
  .build();

describe("changing the pii_encryption key", () => {
  const raw = new Pool({
    port: 5431,
    user: "postgres",
    password: "postgres",
    database: "postgres",
  });

  afterAll(async () => {
    await raw.query(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
    await raw.end();
  });

  /** A fresh process on the same database, with this key or none. */
  const start = (key?: Buffer) =>
    sandbox(act().withState(User), {
      store: () =>
        new PostgresStore({
          port: 5431,
          schema: SCHEMA,
          table: "events",
          pii_encryption: key && {
            keyProvider: () => key,
            algorithm: "aes-256-gcm",
          },
        }),
    });
  const resolver = (key: Buffer) =>
    makeKeyResolver({ keyProvider: () => key, algorithm: "aes-256-gcm" });

  it("makes old rows unreadable until they are re-encrypted", async () => {
    const [old_key, new_key] = [randomBytes(32), randomBytes(32)];
    const register = (
      { app }: Awaited<ReturnType<typeof start>>,
      stream: string
    ) =>
      app.do("register", { stream, actor }, { email: `${stream}@example.com` });
    const email = async (
      { app }: Awaited<ReturnType<typeof start>>,
      stream: string
    ) => (await app.load(User, { stream, actor })).state.email;

    const before = await start();
    await register(before, "plain");
    await before.dispose();
    const first = await start(old_key);
    await register(first, "ann");
    await first.dispose();

    // The new key alone: the old rows can't be read or acted on.
    const broken = await start(new_key);
    await expect(email(broken, "ann")).rejects.toThrow(DecryptionError);
    await expect(register(broken, "ann")).rejects.toThrow(DecryptionError);
    expect(await email(broken, "plain")).toBe("plain@example.com");
    await broken.dispose();

    const { rows } = await raw.query<{ id: number; pii: string }>(
      `SELECT id, pii FROM ${EVENTS} WHERE jsonb_typeof(pii) = 'string'`
    );
    expect(rows).toHaveLength(1);
    const [from, to] = [resolver(old_key), resolver(new_key)];
    for (const { id, pii } of rows)
      await raw.query(`UPDATE ${EVENTS} SET pii = $1::jsonb WHERE id = $2`, [
        JSON.stringify(await encrypt(await decrypt(pii, from), to)),
        id,
      ]);

    const rotated = await start(new_key);
    expect(await email(rotated, "ann")).toBe("ann@example.com");
    expect(await email(rotated, "plain")).toBe("plain@example.com");
    await register(rotated, "ann");
    await rotated.dispose();
  });
});
