/**
 * @module merge
 * @category Internal
 *
 * Shared utilities for merging partial states and projections across builders.
 * Lives in `internal/` because the symbols are consumed by the builder layer
 * (`act-builder`, `slice-builder`, `projection-builder`) but aren't part of
 * the public package surface.
 *
 * @internal
 */
import { ZodObject, type ZodType } from "zod";
import { def_of, inner_of } from "../internal/zod.js";
import type { Projection } from "../types/builders.js";
import type { Schema, State } from "../types/index.js";

/**
 * The kind of value a field holds under its wrappers (optional, nullable,
 * default, ...), e.g. `z.string().optional()` -> `"string"`. A list names its
 * element, `"array of string"`, so it differs from a value and from a list of
 * something else. Zod's `.unwrap()` returns the element and loses the list.
 */
function base_type_name(schema: ZodType): string {
  let def = def_of(schema)!;
  for (let inner = inner_of(def); inner; inner = inner_of(def))
    def = def_of(inner)!;
  return def.type === "array"
    ? `array of ${base_type_name(def.element)}`
    : def.type;
}

/**
 * Merges two Zod schemas. If both are ZodObject instances, checks for
 * overlapping shape keys with incompatible base types (throws descriptive
 * error), then merges via `.extend()`. The same schema instance (one partial
 * re-registered through another slice) is kept as-is. Any other pair where
 * either side is not a ZodObject throws — there is no shape to extend, and
 * keeping one side would silently drop the other partial's fields.
 */
function merge_schemas(
  existing: ZodType,
  incoming: ZodType,
  state_name: string
): ZodType {
  if (existing === incoming) return existing;
  const existing_object = as_object(existing, "existing", state_name);
  const incoming_object = as_object(incoming, "incoming", state_name);
  const existing_shape = existing_object.shape as Record<string, ZodType>;
  const incoming_shape = incoming_object.shape as Record<string, ZodType>;
  for (const key of Object.keys(incoming_shape)) {
    if (key in existing_shape) {
      const existing_base = base_type_name(existing_shape[key]);
      const incoming_base = base_type_name(incoming_shape[key]);
      if (existing_base !== incoming_base) {
        throw new Error(
          `Schema conflict in "${state_name}": key "${key}" has type "${existing_base}" but incoming partial declares "${incoming_base}"`
        );
      }
    }
  }
  return existing_object.extend(incoming_shape);
}

/**
 * Narrows a partial's state schema to the ZodObject that merging needs, or
 * throws naming the state, which side failed, and what it is instead.
 */
function as_object(
  schema: ZodType,
  side: "existing" | "incoming",
  state_name: string
): ZodObject {
  if (schema instanceof ZodObject) return schema;
  throw new Error(
    `Cannot merge state schemas for "${state_name}": the ${side} partial's schema is a ${schema.constructor.name}, not a z.object. ` +
      `Partials of the same state are merged by extending their shapes, ` +
      `so declare every partial's state as a plain z.object({ ... }).`
  );
}

/**
 * Merges two init functions by spreading both results together.
 * Each partial only provides its own defaults.
 */
function merge_inits<TState extends Schema>(
  existing: () => Readonly<TState>,
  incoming: () => Readonly<TState>
): () => Readonly<TState> {
  return () => ({ ...existing(), ...incoming() });
}

/**
 * Registers a state into a states map and action/event registries,
 * merging with existing same-name states (partial state support).
 */
export function register_state(
  state: State<any, any, any>,
  states: Map<string, State<any, any, any>>,
  actions: Record<string, any>,
  events: Record<string, any>
): void {
  const existing = states.get(state.name);
  if (existing) {
    merge_into_existing(state, existing, states, actions, events);
  } else {
    register_new_state(state, states, actions, events);
  }
}

/**
 * An action and an event may not share a name: the registry answers
 * name-keyed questions, like which fields are sensitive, for both.
 */
const shared_name = (name: string) =>
  new Error(
    `Action and event share the name "${name}" — action and event names must be unique across the application. Rename one of them.`
  );

/**
 * Registers a state for the first time. All action/event names must be unique
 * across the registry; collisions throw.
 */
function register_new_state(
  state: State<any, any, any>,
  states: Map<string, State<any, any, any>>,
  actions: Record<string, any>,
  events: Record<string, any>
): void {
  states.set(state.name, state);
  for (const name of Object.keys(state.actions)) {
    if (actions[name]) throw new Error(`Duplicate action "${name}"`);
    if (events[name]) throw shared_name(name);
    actions[name] = state;
  }
  for (const name of Object.keys(state.events)) {
    if (events[name]) throw new Error(`Duplicate event "${name}"`);
    if (actions[name]) throw shared_name(name);
    events[name] = { schema: state.events[name], reactions: new Map() };
  }
}

/**
 * Picks the value of a field only one partial may declare. Mirrors the
 * `snap` rule: whichever partial declared it wins, and two different
 * declarations are a conflict rather than a silent first-wins.
 *
 * Without this, a spread of `existing` keeps the FIRST partial's value and
 * silently discards the incoming one, so a policy declared on a later slice
 * never runs.
 */
function pick_declared<T>(
  existing: T | undefined,
  incoming: T | undefined,
  what: string,
  state_name: string
): T | undefined {
  if (existing && incoming && existing !== incoming)
    throw new Error(`Duplicate ${what} for state "${state_name}"`);
  return incoming ?? existing;
}

/**
 * Resolves the `.autocloses(...)` triple. The predicate and its two day
 * fields are set together by the builder, so they move together — taking the
 * predicate from one partial and a day field from another would produce a
 * window the caller never declared.
 */
function autoclose_of(
  existing: State<any, any, any>,
  state: State<any, any, any>
): Pick<
  State<any, any, any>,
  | "autoclose"
  | "autoclose_after_days"
  | "autoclose_after_windows"
  | "autoclose_events"
  | "autoclose_is"
  | "autoclose_keep_days"
> {
  pick_declared(
    existing.autoclose,
    state.autoclose,
    "autoclose policy",
    state.name
  );
  const owner = state.autoclose ? state : existing;
  return {
    autoclose: owner.autoclose,
    autoclose_after_days: owner.autoclose_after_days,
    autoclose_after_windows: owner.autoclose_after_windows,
    autoclose_events: owner.autoclose_events,
    autoclose_is: owner.autoclose_is,
    autoclose_keep_days: owner.autoclose_keep_days,
  };
}

/**
 * Merges an incoming partial state into an existing same-name state and
 * updates the action/event registries. Splits into four phases:
 *   1. validate no cross-state action/event collisions
 *   2. merge per-event patches (one custom patch per event)
 *   3. build the merged state and replace it in the states map
 *      (including the single-declaration policies, which a bare spread
 *       would silently take from the first partial only)
 *   4. update action→state pointers and register new events
 */
function merge_into_existing(
  state: State<any, any, any>,
  existing: State<any, any, any>,
  states: Map<string, State<any, any, any>>,
  actions: Record<string, any>,
  events: Record<string, any>
): void {
  // 1. Validate no cross-state collisions for actions/events
  for (const name of Object.keys(state.actions)) {
    // The same handler means the same partial re-registered via another
    // slice. A shared schema doesn't: two partials can declare one action
    // with one exported schema, and merging them would pair one partial's
    // rules with the other's handler.
    if (existing.on[name] === state.on[name]) continue;
    if (actions[name]) throw new Error(`Duplicate action "${name}"`);
    if (events[name] || state.events[name]) throw shared_name(name);
  }
  for (const name of Object.keys(state.events)) {
    // Same schema reference means the same partial re-registered via another slice
    if (existing.events[name] === state.events[name]) continue;
    // Same event name registered in a same-name state partial with a
    // different Zod schema reference — silent contract drift that the
    // type system can't catch (structurally compatible shapes flow
    // through TS even when refinements/enums/literals disagree).
    // Reference identity is the rule: cross-slice event schemas must
    // come from a single shared instance.
    if (existing.events[name]) {
      throw new Error(
        `Event "${name}" in state "${state.name}" is declared with different Zod schemas across slices. ` +
          `Cross-slice event schemas must reference the same instance — ` +
          `extract a shared schema (e.g. \`export const ${name} = z.object({ ... })\` in a shared module) ` +
          `and import it in every slice that declares it.`
      );
    }
    if (events[name]) throw new Error(`Duplicate event "${name}"`);
    if (actions[name]) throw shared_name(name);
  }

  // 2. Merge patches with custom-vs-passthrough resolution
  const merged_patch = merge_patches(existing.patch, state.patch, state.name);

  // 3. Build merged state
  const merged = {
    ...existing,
    state: merge_schemas(existing.state, state.state, state.name),
    init: merge_inits(existing.init, state.init),
    events: { ...existing.events, ...state.events },
    actions: { ...existing.actions, ...state.actions },
    patch: merged_patch,
    on: { ...existing.on, ...state.on },
    requires: { ...existing.requires, ...state.requires },
    loads:
      existing.loads || state.loads
        ? { ...existing.loads, ...state.loads }
        : undefined,
    snap: pick_declared(existing.snap, state.snap, "snap strategy", state.name),
    // Per-action retry policy is keyed by action name, so the two partials'
    // maps combine. Left `undefined` when neither declared one, so the
    // orchestrator's `me.options?.[action]` lookup is unchanged.
    options:
      existing.options || state.options
        ? { ...existing.options, ...state.options }
        : undefined,
    disclose: pick_declared(
      existing.disclose,
      state.disclose,
      "disclosure predicate",
      state.name
    ),
    archive: pick_declared(
      existing.archive,
      state.archive,
      "archiver",
      state.name
    ),
    // `.autocloses(...)` sets its two day fields alongside the predicate, so
    // the whole triple travels together from whichever partial declared it.
    ...autoclose_of(existing, state),
  };
  states.set(state.name, merged);

  // 4. Update action→state pointers; register events not yet seen
  for (const name of Object.keys(merged.actions)) {
    actions[name] = merged;
  }
  for (const name of Object.keys(state.events)) {
    if (events[name]) continue; // already registered, preserve reactions
    events[name] = { schema: state.events[name], reactions: new Map() };
  }
}

/**
 * Merges two patch maps. Only one custom (non-passthrough) patch per event is
 * allowed; passthroughs always yield to custom reducers, and re-registering
 * the same custom patch (same reference, e.g. across slices) is a no-op.
 */
function merge_patches(
  existing: Record<string, any>,
  incoming: Record<string, any>,
  state_name: string
): Record<string, any> {
  const merged = { ...existing };
  for (const name of Object.keys(incoming)) {
    const existing_p = existing[name];
    const incoming_p = incoming[name];
    if (!existing_p) {
      merged[name] = incoming_p;
      continue;
    }
    const existing_is_default = existing_p._passthrough;
    const incoming_is_default = incoming_p._passthrough;
    if (
      !existing_is_default &&
      !incoming_is_default &&
      existing_p !== incoming_p
    ) {
      throw new Error(
        `Duplicate custom patch for event "${name}" in state "${state_name}"`
      );
    }
    // Keep whichever is custom; if both passthrough or existing custom, keep existing
    if (existing_is_default && !incoming_is_default) {
      merged[name] = incoming_p;
    }
  }
  return merged;
}

/**
 * Merges reactions from one event register into another. The target is
 * assumed to already contain entries for every event name in the source
 * (e.g., act-builder's `.withSlice()` registers the slice's states first,
 * which seeds the target events). Reactions are keyed by `handler.name`;
 * two distinct handlers sharing a name on the same event throw rather than
 * silently overwriting. Re-merging the identical reaction object
 * is idempotent — mirrors {@link register_batch_handler}.
 */
export function merge_event_register(
  target: Record<string, { reactions: Map<string, unknown> }>,
  source: Record<string, { reactions: Map<string, unknown> }>
): void {
  for (const [event_name, source_reg] of Object.entries(source)) {
    const target_reg = target[event_name];
    if (!target_reg) continue;
    for (const [name, reaction] of source_reg.reactions) {
      const existing = target_reg.reactions.get(name);
      if (existing !== undefined && existing !== reaction)
        throw new Error(
          `Duplicate reaction "${name}" for event "${event_name}". ` +
            `Reaction handlers are keyed by function name; rename one of them.`
        );
      target_reg.reactions.set(name, reaction);
    }
  }
}

/**
 * Merges a projection's event schemas and reactions into an event registry,
 * deduplicating reaction names by appending "_p" on collision.
 */
export function merge_projection(
  proj: Projection<any>,
  events: Record<string, any>
): void {
  for (const event_name of Object.keys(proj.events)) {
    const proj_register = proj.events[event_name];
    const existing = events[event_name];
    if (!existing) {
      events[event_name] = {
        schema: proj_register.schema,
        reactions: new Map(proj_register.reactions),
      };
    } else {
      for (const [name, reaction] of proj_register.reactions) {
        // The `_p` rename resolves a NAME collision between two genuinely
        // different handlers. Registering the SAME reaction object again is
        // not a collision — it is the same projection reached along two
        // paths (exported from a module and embedded by two slices, or a
        // `.withProjection(p)` written twice) — and renaming it registered a
        // second copy under `name_p`, so the handler ran twice per event,
        // forever, frozen into the registry at build.
        //
        // Not the at-least-once redelivery contract: a structural duplicate,
        // deterministic on every event, with no signal anywhere. Both
        // siblings already guard on identity — `merge_event_register` throws
        // on a different handler under the same name, `register_batch_handler`
        // likewise — this one only lacked the check.
        if ([...existing.reactions.values()].includes(reaction)) continue;
        let key = name;
        while (existing.reactions.has(key)) key = `${key}_p`;
        existing.reactions.set(key, reaction);
      }
    }
  }
}

// Resolves the event stream as source and target (default)
export const _this_ = ({ stream }: { stream: string }) => ({
  source: stream,
  target: stream,
});
