import { randomBytes } from "node:crypto";
import { createClient } from "@libsql/client";
import { afterAll } from "vitest";
import { run_pii_encryption_suite } from "../../../test/pii-encryption-tck.js";
import { SqliteStore } from "../src/index.js";
import { rm_tmp_dbs, tmp_db_url } from "./tmp-db.js";

afterAll(rm_tmp_dbs);

// libSQL's `file::memory:` doesn't share state across clients, so each test
// gets a scratch file that its stores and the raw client all open.
run_pii_encryption_suite("SqliteStore pii_encryption", async () => {
  const url = tmp_db_url();
  const raw = createClient({ url });
  return {
    store: async (key) => {
      const store = new SqliteStore({
        url,
        pii_encryption: key
          ? { keyProvider: () => key, algorithm: "aes-256-gcm" }
          : undefined,
      });
      await store.seed();
      return store;
    },
    read_pii: async (stream) => {
      const { rows } = await raw.execute({
        sql: "SELECT pii FROM events WHERE stream = ? ORDER BY version",
        args: [stream],
      });
      return rows.map((r) =>
        r.pii == null ? null : (JSON.parse(r.pii as string) as unknown)
      );
    },
    corrupt_pii: async (stream) => {
      await raw.execute({
        sql: "UPDATE events SET pii = ? WHERE stream = ?",
        args: [JSON.stringify(randomBytes(64).toString("base64")), stream],
      });
    },
    close: async () => raw.close(),
  };
});
