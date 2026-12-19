import { type ZodObject, type ZodRawShape, z } from "zod";

/**
 * @packageDocumentation
 * @module act/types
 * @category Types
 * Zod schemas and helpers for the Act Framework.
 */

/**
 * An empty Zod schema (no properties).
 */
export const ZodEmpty = z.record(z.string(), z.never());

/**
 * Sentinel placed in `event.data[field]` when the caller isn't authorized to
 * see the sensitive field — either `.discloses(predicate)` returned `false`,
 * or no predicate was declared (framework default-deny). Recoverable: a
 * properly-authorized read returns the plaintext.
 */
export const REDACTED = "[REDACTED]" as const;

/**
 * Sentinel placed in `event.data[field]` when the underlying PII payload has
 * been wiped via `Store.forget_pii(stream)` — the row's pii column is `NULL`
 * and the original plaintext is gone forever. Irrecoverable.
 */
export const SHREDDED = "[SHREDDED]" as const;

// The marker key on a schema's def. A registered symbol, so
// `internal/sensitive.ts` reads the same key without importing this module.
const SENSITIVE = Symbol.for("act.sensitive");

/**
 * Mark a Zod schema as sensitive. Returns the same schema instance — the
 * marker is stamped on the schema's definition, so the static type is
 * preserved, the call site reads as a pure annotation, and the marker
 * survives any refinement chained after the call.
 *
 * Idempotent: re-wrapping an already-sensitive schema is a no-op.
 *
 * The marker is what the orchestrator inspects to split event payloads into
 * `data` + `pii` on commit, gate reads via `.discloses`, and strip handler
 * payloads. Part of the sensitive-data foundation.
 *
 * @example
 * ```ts
 * import { z } from "zod";
 * import { state, sensitive } from "@rotorsoft/act";
 *
 * const UserRegistered = z.object({
 *   email: sensitive(z.string()),
 *   name: sensitive(z.string()),
 *   plan: z.enum(["free", "pro"]),  // not sensitive — stays in events.data
 * });
 * ```
 *
 * @param schema - The Zod schema to mark sensitive.
 * @returns The same schema instance, unmodified at the type level.
 */
export function sensitive<T extends z.ZodType>(schema: T): T {
  // The marker lives on the def, so it survives the clone Zod produces for
  // any refinement chained after this call (`sensitive(z.string()).min(1)`);
  // without it the field would be written as plaintext into `events.data`.
  // A schema with no Zod 4 definition throws: marking nothing would store
  // the field in plain text.
  const def = (schema as { def?: object }).def as
    | Record<symbol, unknown>
    | undefined;
  if (!def) throw new Error("sensitive() takes a Zod 4 schema");
  def[SENSITIVE] = true;
  return schema;
}

/**
 * Zod schema for an actor (user, system, etc.). `tenant` is the customer the
 * actor works for, when one deployment serves many. A store that keeps tenants
 * apart refuses an actor without one, and any other ignores it.
 */
export const ActorSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    tenant: z.string().optional(),
  })
  .loose()
  .readonly();

/**
 * Zod schema for a target (stream and actor info).
 */
export const TargetSchema = z
  .object({
    stream: z.string(),
    actor: ActorSchema,
    expectedVersion: z.number().optional(),
  })
  .loose()
  .readonly();

/**
 * Zod schema for causation event metadata.
 */
export const CausationEventSchema = z.object({
  id: z.number(),
  name: z.string(),
  stream: z.string(),
});

/**
 * Zod schema for event metadata (correlation and causation).
 */
export const EventMetaSchema = z
  .object({
    correlation: z.string(),
    causation: z.object({
      action: TargetSchema.and(z.object({ name: z.string() })).optional(),
      event: CausationEventSchema.optional(),
    }),
  })
  .readonly();

/**
 * Zod schema for committed event metadata (id, stream, version, created, meta).
 */
export const CommittedMetaSchema = z
  .object({
    id: z.number(),
    stream: z.string(),
    version: z.number(),
    created: z.date(),
    meta: EventMetaSchema,
  })
  .readonly();

/**
 * Type representing the full state schema for a domain.
 * @property events - Map of event names to Zod schemas.
 * @property actions - Map of action names to Zod schemas.
 * @property state - Zod schema for the state object.
 */
export type StateSchema = Readonly<{
  events: Record<string, ZodObject<ZodRawShape> | typeof ZodEmpty>;
  actions: Record<string, ZodObject<ZodRawShape> | typeof ZodEmpty>;
  state: ZodObject<ZodRawShape>;
}>;

/**
 * Query options for event store queries.
 */
export const QuerySchema = z
  .object({
    stream: z.string().optional(),
    names: z.string().array().optional(),
    before: z.number().optional(),
    after: z.number().optional(),
    limit: z.number().optional(),
    created_before: z.date().optional(),
    created_after: z.date().optional(),
    backward: z.boolean().optional(),
    correlation: z.string().optional(),
    with_snaps: z.boolean().optional(),
    with_pii: z.boolean().optional(),
    stream_exact: z.boolean().optional(),
  })
  .readonly();
