import { randomBytes } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll } from "vitest";
import { run_pii_encryption_suite } from "../../../test/pii-encryption-tck.js";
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

function build_store(key?: Buffer) {
  return new PostgresStore({
    port: PORT,
    schema: SCHEMA,
    table: TABLE,
    pii_encryption: key
      ? { keyProvider: () => key, algorithm: "aes-256-gcm" }
      : undefined,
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
run_pii_encryption_suite("PostgresStore pii_encryption", async () => ({
  store: async (key) => build_store(key),
  read_pii: async (stream) => {
    const { rows } = await raw.query<{ pii: unknown }>(
      `SELECT pii FROM "${SCHEMA}"."${TABLE}" WHERE stream = $1 ORDER BY version`,
      [stream]
    );
    return rows.map((r) => r.pii);
  },
  corrupt_pii: async (stream) => {
    await raw.query(
      `UPDATE "${SCHEMA}"."${TABLE}" SET pii = $1::jsonb WHERE stream = $2`,
      [JSON.stringify(randomBytes(64).toString("base64")), stream]
    );
  },
  close: async () => {},
}));
