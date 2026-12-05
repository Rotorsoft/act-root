import { runStoreTck } from "@rotorsoft/act-tck";
import { PostgresStore } from "../src/index.js";
import { schema } from "./schema.js";

runStoreTck({
  name: "PostgresStore",
  factory: () =>
    new PostgresStore({
      port: 5431,
      schema: schema("tck"),
      table: "tck_store",
      notify: true,
    }),
  capabilities: {
    notify: true,
    restore: true,
    lease_correlation: true,
    pii_isolation: true,
    concurrent_claim: true,
    shared_storage: true,
    source_matches: true,
    work_set: true,
  },
});
