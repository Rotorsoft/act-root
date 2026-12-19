import {
  type Actor,
  asActor,
  type EventMeta,
  SNAP_EVENT,
} from "@rotorsoft/act";
import type { ZodType } from "zod";
import {
  type ActionSelection,
  type ActSurface,
  selected_actions,
} from "./dispatch.js";
import { SseConnectionCounter } from "./sse-counter.js";
import type { SourceReader } from "./sse-live.js";
import { SseOptionsSchema } from "./sse-options.js";
import { sse_sources } from "./sse-settled.js";
import type { SseOptions } from "./sse-wiring.js";

type ServedState = {
  readonly name: string;
  readonly events?: Readonly<Record<string, ZodType>>;
};
type ServedStates = ReadonlyMap<string, ServedState>;

/** What loading a state needs from an app; a built Act has both. */
type StateReader = {
  query_array(query: {
    readonly stream: string;
    readonly stream_exact: boolean;
    readonly after: number;
    readonly backward: boolean;
    readonly limit: number;
    readonly with_snaps: boolean;
  }): Promise<readonly { readonly name: string; readonly meta: EventMeta }[]>;
  load(
    state: ServedState,
    stream: string
  ): Promise<{ readonly state: object; readonly version: number }>;
};

/**
 * What a transport serves over SSE: one subscription per state a generated
 * action reaches (its own state, and every state it loads, since their
 * streams change too), and those states' event names, which are the commits
 * `publish` sends. An action left out by `selection` reaches nothing, so a
 * state only it reaches is neither served nor published.
 *
 * Throws for a served state whose events declare `sensitive(...)` fields: the
 * channel caches one state per stream, folded over whichever actor committed
 * last, and serves it to every subscriber, so it would hand one actor's
 * plaintext to everyone and overwrite the owner's view with redaction
 * markers.
 */
export function sse_states(
  app: ActSurface,
  selection: ActionSelection<unknown> | undefined,
  transport: string
): { names: string[]; states: ServedStates; events: ReadonlySet<string> } {
  const states = new Map<string, ServedState>();
  for (const [, s] of selected_actions(app, selection, transport)) {
    states.set(s.name, s);
    for (const loads of Object.values(s.loads ?? {}))
      for (const { state } of loads ?? []) states.set(state.name, state);
  }
  const events = new Set<string>();
  for (const [name, { events: of_state = {} }] of states) {
    const sensitive = Object.keys(of_state).filter(
      (event) => app.registry.sensitive_fields(event).length > 0
    );
    if (sensitive.length)
      throw new Error(
        `${transport}: state "${name}" can't be served over SSE: its events ${sensitive.map((e) => `"${e}"`).join(", ")} declare sensitive fields, and the broadcast would send one actor's view of them to every subscriber. Leave its actions out with \`actions\`, generate the API without \`sse\`, or move the sensitive fields to a state that isn't broadcast.`
      );
    for (const event of Object.keys(of_state)) events.add(event);
  }
  return { names: [...states.keys()], states, events };
}

/**
 * Reads a source for one subscriber. The channel serves everybody, and the store
 * decides what each tenant may see, so the stream's last event is read as the
 * subscriber before any of its state is sent.
 *
 * A stream named for the subscriber's tenant (`<tenant>:<rest>`) is theirs.
 * Another one that shows no event is hidden, until a commit shows there is one.
 * A subscriber without a tenant is refused by a store that keeps tenants apart.
 *
 * With `load`, also the state to open with when the channel holds none: after a
 * restart, or once the channel's cache evicted it.
 *
 * Only a stream whose last event is the state's own is read. A load folds any
 * stream it is given, and answers from a cache keyed by stream alone, so
 * without this a caller could name another state's stream and read it, even
 * one this API doesn't serve. A snapshot names the event it was taken at. A
 * restart seed written before it did names none of the state's, so it takes a
 * `streams` pattern to tell whose it is.
 */
const source_reader = (
  app: StateReader,
  states: ServedStates,
  patterns: Readonly<Record<string, unknown>> | undefined,
  load: boolean
) => {
  // Until a store answers a subscriber without a tenant: then it keeps none
  // apart, and what the channel holds is sent without asking it.
  let ask = true;
  return (actor: Actor): SourceReader =>
    ({ state: name, stream }, cached) =>
      asActor(actor, async () => {
        const mine = !actor.tenant || stream.startsWith(`${actor.tenant}:`);
        if (cached !== undefined && mine && (actor.tenant || !ask))
          return { visible: true, state: cached };
        const state = states.get(name)!;
        const [last] = await app.query_array({
          stream,
          stream_exact: true,
          after: -1,
          backward: true,
          limit: 1,
          with_snaps: true,
        });
        if (!actor.tenant) ask = false;
        const visible = mine || !!last;
        if (!visible) return { visible };
        if (cached !== undefined || !load || !last)
          return { visible, state: cached };
        const is_snapshot = last.name === SNAP_EVENT;
        const name_of_last = is_snapshot
          ? last.meta.causation.event?.name
          : last.name;
        const owned =
          (name_of_last !== undefined && name_of_last in state.events!) ||
          (is_snapshot && !!patterns?.[name]);
        if (!owned) return { visible };
        const snapshot = await app.load(state, stream);
        return { visible, state: { ...snapshot.state, _v: snapshot.version } };
      });
};

// A generator's SSE wiring, built once: the parsed knobs, the counter, the
// served states, and the settled source (which also publishes, with `publish`).
export function sse_setup(
  app: ActSurface,
  sse: SseOptions,
  selection: ActionSelection<unknown> | undefined,
  patterns: Readonly<Record<string, unknown>> | undefined,
  transport: string
) {
  const config = { channel: sse.channel, ...SseOptionsSchema.parse(sse) };
  const { names, states, events } = sse_states(app, selection, transport);
  return {
    config,
    counter: new SseConnectionCounter(config.maxConnections, sse.onConnections),
    names,
    // Loads only with `publish`, where the channel carries what a load returns:
    // a host that publishes its own view may add computed fields.
    read_as: source_reader(
      app as unknown as StateReader,
      states,
      patterns,
      config.publish
    ),
    settled: sse_sources(app, config, events, transport),
  };
}
