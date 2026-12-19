import { randomBytes } from "node:crypto";
import { createClient } from "@libsql/client";
import type { Encryption } from "@rotorsoft/act-crypto";
import { runPiiEncryptionTck } from "@rotorsoft/act-tck";
import { afterAll } from "vitest";
import { SqliteStore } from "../src/index.js";
import { rm_tmp_dbs, tmp_db_url } from "./tmp-db.js";

afterAll(rm_tmp_dbs);

// libSQL's `file::memory:` doesn't share state across clients, so each test
// gets a scratch file that its stores and the raw client all open.
runPiiEncryptionTck({
  keyed: true,
  name: "SqliteStore pii_encryption",
  open: async () => {
    const url = tmp_db_url();
    const raw = createClient({ url });
    const open = async (pii_encryption?: Encryption) => {
      const store = new SqliteStore({ url, pii_encryption });
      await store.seed();
      return store;
    };
    return {
      store: (key) =>
        open(key && { keyProvider: () => key, algorithm: "aes-256-gcm" }),
      keyed: open,
      readPii: async (stream) => {
        const { rows } = await raw.execute({
          sql: "SELECT pii FROM events WHERE stream = ? ORDER BY version",
          args: [stream],
        });
        return rows.map((r) =>
          r.pii == null ? null : (JSON.parse(r.pii as string) as unknown)
        );
      },
      corruptPii: async (stream) => {
        await raw.execute({
          sql: "UPDATE events SET pii = ? WHERE stream = ?",
          args: [JSON.stringify(randomBytes(64).toString("base64")), stream],
        });
      },
      close: async () => raw.close(),
    };
  },
});
