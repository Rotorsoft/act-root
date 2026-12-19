import { randomBytes } from "node:crypto";
import { type PiiKeyring, runPiiEncryptionTck } from "@rotorsoft/act-tck";
import { Pool } from "pg";
import { afterAll, beforeAll } from "vitest";
import { PostgresStore } from "../src/index.js";
import { schema } from "./schema.js";

const PORT = 5431;
const SCHEMA = schema("schema_pii_enc");
const TABLE = "pii_enc_events";

const raw = new Pool({
  port: PORT,
  user: "postgres",
  password: "postgres",
  database: "postgres",
});

function build_store(key?: Buffer, keyed?: PiiKeyring) {
  return new PostgresStore({
    port: PORT,
    schema: SCHEMA,
    table: TABLE,
    pii_encryption: key
      ? { keyProvider: () => key, algorithm: "aes-256-gcm" }
      : keyed,
  });
}

beforeAll(async () => {
  const setup = build_store();
  await setup.drop();
  await setup.seed();
  await setup.dispose();
});
afterAll(() => raw.end());

// Every test shares one table; streams are unique per test.
runPiiEncryptionTck({
  keyed: true,
  name: "PostgresStore pii_encryption",
  open: async () => ({
    store: async (key) => build_store(key),
    keyed: async (encryption) => build_store(undefined, encryption),
    readPii: async (stream) => {
      const { rows } = await raw.query<{ pii: unknown }>(
        `SELECT pii FROM "${SCHEMA}"."${TABLE}" WHERE stream = $1 ORDER BY version`,
        [stream]
      );
      return rows.map((r) => r.pii);
    },
    corruptPii: async (stream) => {
      await raw.query(
        `UPDATE "${SCHEMA}"."${TABLE}" SET pii = $1::jsonb WHERE stream = $2`,
        [JSON.stringify(randomBytes(64).toString("base64")), stream]
      );
    },
    close: async () => {},
  }),
});
