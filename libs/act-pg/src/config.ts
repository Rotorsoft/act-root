import type pg from "pg";
import { z } from "zod";
import type { Config } from "./types.js";

const SAFE_IDENTIFIER = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

// Schema and table names go into SQL unquoted. The pool numbers are
// defaulted: an env var parsed with `Number()` gives NaN, which pg reads as
// "no limit", so a typo would silently turn a timeout off.
const identifier = (label: string) =>
  z.string().regex(SAFE_IDENTIFIER, {
    error: (issue) => `Unsafe SQL identifier for ${label}: "${issue.input}"`,
  });

const CellSchema = z.string().regex(/^[a-z][a-z0-9]{0,15}$/, {
  message:
    "cell must be 1 to 16 lowercase letters and digits, starting with a letter",
});

export const TenantSchema = z.string().regex(/^[^:]+$/, {
  message: 'tenant must be a name without ":"',
});

// Not `instanceof`: the caller's pg may be another copy. A `pg.Client` also has
// `connect` and `query`, but no `totalCount`.
const PoolSchema = z.custom<pg.Pool>(
  (value) =>
    typeof (value as pg.Pool | null)?.connect === "function" &&
    typeof (value as pg.Pool).totalCount === "number",
  { error: "pool must be a pg.Pool" }
);

export const PostgresOptionsSchema = z.object({
  cell: CellSchema.optional(),
  schema: identifier("schema"),
  table: identifier("table"),
  max: z.number().min(0),
  connectionTimeoutMillis: z.number().min(0),
  idleTimeoutMillis: z.number().min(0).nullable(),
  statement_timeout: z.union([z.number().min(0), z.literal(false)]),
});

export const SharedPoolOptionsSchema = z.strictObject(
  {
    cell: CellSchema.optional(),
    schema: identifier("schema"),
    table: identifier("table"),
    notify: z.unknown().optional(),
    pii_encryption: z.unknown().optional(),
    pool: PoolSchema,
  },
  {
    // The bag is always an object, so an unknown key is its only own issue.
    error: (issue) =>
      `Set ${(issue.keys as string[]).join(", ")} on the pool, not beside it`,
  }
);

export const CellsOptionsSchema = z.strictObject({
  pool: PoolSchema,
  names: z
    .array(CellSchema)
    .min(1, "name at least one cell")
    .refine((names) => new Set(names).size === names.length, {
      message: "a cell is named twice",
    }),
  build: z.instanceof(Function),
  place: z.instanceof(Function).optional(),
  // The stores check the values.
  store: z
    .strictObject({
      table: z.unknown(),
      notify: z.unknown(),
      pii_encryption: z.unknown(),
    })
    .partial()
    .optional(),
});

export const DetailsSchema = z.record(z.string(), z.unknown()).optional();

export const DEFAULT_CONFIG: Config = {
  host: "localhost",
  port: 5432,
  database: "postgres",
  user: "postgres",
  password: "postgres",
  schema: "public",
  table: "events",
  notify: false,
  // Opinionated pool defaults. node-postgres ships `max: 10`
  // with no acquisition timeout and no statement timeout — a saturated
  // pool makes every caller hang indefinitely instead of failing with
  // a diagnosable error. Nearly every store method holds a client for
  // a multi-statement transaction, so multi-lane drains plus API
  // traffic can exhaust a 10-client pool quickly. All four values are
  // plain `pg.PoolConfig` fields — caller config overrides any of them
  // via the constructor spread.
  //
  // - `max: 20` — floor for the default lane's parallel handler budget
  //   (streamLimit 10, each commit holds a client) plus API commits,
  //   the optional LISTEN client, and headroom. Sizing rule in the
  //   README: Σ per-lane streamLimit + API concurrency + notify + 2–4.
  // - `connectionTimeoutMillis: 10_000` — fail acquisition fast (the
  //   pg default of 0 waits forever); surfaces as StoreError via
  //   `_client()` so operators see *which* operation starved.
  // - `idleTimeoutMillis: 30_000` — keep idle clients warm across
  //   drain cycles (cycleMs can exceed the pg default of 10s in
  //   low-traffic deployments) without pinning connections for long.
  // - `statement_timeout: 60_000` — per-statement (not per-transaction)
  //   ceiling; every statement the store issues (claim CTE, seed DDL,
  //   truncate, restore's per-event inserts) legitimately completes
  //   orders of magnitude faster, so 60s only fires on a wedged server
  //   or a lost lock instead of holding the client hostage. A `query`
  //   that isn't one exact stream is one cursor statement, so the time
  //   its callbacks take counts too.
  max: 20,
  connectionTimeoutMillis: 10_000,
  idleTimeoutMillis: 30_000,
  statement_timeout: 60_000,
};
