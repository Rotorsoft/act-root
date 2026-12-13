/**
 * Synthesis of the online close-the-books reaction. `.autocloses(policy)`
 * is not a sweep: it is a reaction on the declaring state's events (only the
 * `is` events when every path of the policy needs one)
 * that evaluates the policy against the LIVE head (so a reopened stream
 * re-evaluates correctly), defers to the cooldown's earliest opening
 * (`head.created + the policy's min after`), and closes via `CloseSignal`
 * once the policy holds.
 *
 * Runs at build time — after the registry is fully merged and before the
 * orchestrator classifies it — so the synthesized dynamic resolver is
 * discovered by `classify_registry` and its target stream subscribed. The
 * registry is complete once the builder finishes; the orchestrator never
 * mutates it.
 */

import { isStreamName } from "../adapter.js";
import { store } from "../ports.js";
import { DeferSignal } from "../types/errors.js";
import type {
  AutocloseConfig,
  Reaction,
  Registry,
  SchemaRegister,
  Schemas,
  State,
} from "../types/index.js";
import { SNAP_EVENT, TOMBSTONE_EVENT } from "../types/index.js";
import { days_after, days_before_now } from "./autoclose-policy.js";
import { in_autoclose_window, next_window_open } from "./autoclose-window.js";
import { DEFAULT_MAX_RETRIES } from "./config.js";
import { CloseSignal } from "./reaction-dispatch.js";

/**
 * Prefix for the synthetic per-aggregate stream the autoclose reaction
 * runs on. `target = \`${AUTOCLOSE_TARGET_PREFIX}${aggregate}\``, `source =
 * aggregate` — a watermark distinct from the aggregate's own reactions, so
 * an autoclose defer never short-circuits them. Internal; not a public
 * surface.
 */
export const AUTOCLOSE_TARGET_PREFIX = "__autoclose__:";

/**
 * Inject one synthesized autoclose reaction per `.autocloses(...)` state
 * into the registry's event registers. The handler resolves ports at call
 * time (`store()`), so the reaction is orchestrator-agnostic. The reactions
 * are synthesized once into the shared registry, so nothing
 * per-Act is captured here — the off-hours window is read from the running
 * Act at resolution time via the injected `read_window`.
 */
export function synthesize_autoclose_reactions<
  TSchemaReg extends SchemaRegister<TActions>,
  TEvents extends Schemas,
  TActions extends Schemas,
>(
  registry: Registry<TSchemaReg, TEvents, TActions>,
  states: ReadonlyMap<string, State<any, any, any>>,
  /**
   * Reads the *running* Act's off-hours window. Injected rather than
   * imported: these reactions are synthesized once into the shared
   * registry and run by every Act built from that builder, so the window
   * has to be resolved per call, and `internal/` never reaches for
   * ambient state itself.
   */
  read_window: () => AutocloseConfig["autocloseWindow"]
): void {
  for (const st of states.values()) {
    const predicate = st.autoclose;
    if (!predicate) continue;
    const after_windows = st.autoclose_after_windows!;
    const keep_days = st.autoclose_keep_days;
    const archiver = st.archive;
    const reaction: Reaction<TEvents> = {
      // Run on a SYNTHETIC stream — `source` is the aggregate, `target` is a
      // per-aggregate `__autoclose__` key — so the autoclose reaction never
      // shares a watermark with the aggregate's own reactions. A shared
      // watermark would let autoclose's defer short-circuit the aggregate's
      // other reactions (the "a defer affects all reactions on a stream"
      // hazard). The close still targets the aggregate (`source`).
      // An anchored stream name would read as a pattern, and a store may refuse
      // it at subscribe, stopping every reaction. Such a stream has no
      // autoclose: `app.close` still closes it.
      resolver: (e) =>
        isStreamName(e.stream)
          ? {
              target: `${AUTOCLOSE_TARGET_PREFIX}${e.stream}`,
              source: e.stream,
            }
          : undefined,
      // Never block on autoclose: a transient query/store error should retry,
      // not quarantine the synthetic stream.
      options: { blockOnError: false, maxRetries: DEFAULT_MAX_RETRIES },
      handler: async (event) => {
        const aggregate = event.stream;
        // Off-hours gating: outside the window, park until the window
        // opens. Derived from the window itself — no polling cadence.
        //
        // Read from the running Act's frame, not from a closure. These
        // reactions are synthesized once into the shared registry and
        // handed by reference to every Act built from the same builder, so
        // a captured window would be the first-built Act's for all of them
        // — and the documented multi-tenant shape is one builder built per
        // tenant.
        const window = read_window();
        if (!in_autoclose_window(window, new Date()))
          throw new DeferSignal({ at: next_window_open(window!, new Date()) });
        // Every policy keys on the *domain* head/count, so snapshots are
        // excluded unconditionally — matching `scan_stream_heads` in
        // close-cycle.ts. `snap()` commits a `__snapshot__` at a higher id
        // right after the triggering domain event, so a terminal commit that
        // crosses a `.snap()` boundary would otherwise make the snapshot the
        // head: `is` never matches (`head.name === "__snapshot__"`) and never
        // recovers, `after` measures the cooldown from the snapshot's
        // timestamp, and `reaches:N` counts snapshot events toward N. Only
        // rolling-window (`keep`) policies additionally fetch the tail: the
        // prune decision keys on the oldest *domain* event — after a prune the
        // oldest surviving event is the boundary snapshot, whose age says
        // nothing about whether another prune would be productive.
        const stats = await store().query_stats([aggregate], {
          count: true,
          tail: keep_days !== undefined ? true : undefined,
          exclude: [TOMBSTONE_EVENT, SNAP_EVENT],
        });
        const entry = stats.get(aggregate);
        // No live (non-tombstone) head → already closed, nothing to do.
        if (!entry) return;
        const head = entry.head;
        // `count` is always present — query_stats is called with
        // `count: true` above, so the option contract guarantees it.
        if (predicate(aggregate, head, entry.count!))
          throw new CloseSignal({
            stream: aggregate,
            archive: archiver ? () => archiver(aggregate, head) : undefined,
            // Hold the head and look again tomorrow: a close skipped for a
            // lagging reaction, or a failed archive, retries then, and a
            // closed stream has no head left to act on. The close guard
            // ignores this parked row, so it doesn't block its own close.
            at: head.id - 1,
            defer: days_after(new Date(), 1),
          });
        // Rolling window: when the oldest domain event has aged out of the
        // window, stage a windowed close — prune the prefix older than the
        // cutoff behind the closest safe snapshot. `tail` is present
        // whenever the stats entry is (same non-excluded event set).
        if (keep_days !== undefined) {
          const cutoff = days_before_now(keep_days);
          if (entry.tail!.created < cutoff) {
            // A terminate window still ahead needs a wake, and only a pending
            // event can give one: hold the head unconsumed and revisit. The
            // hold also caps the prune below the head, which a later `is` or
            // `after` has to read. The first visit parks on the real tail.
            const waiting = after_windows.some(
              (days) => days_after(head.created, days).getTime() > Date.now()
            );
            throw new CloseSignal({
              stream: aggregate,
              before: cutoff,
              archive: archiver
                ? () => archiver(aggregate, head, cutoff)
                : undefined,
              at: waiting ? head.id - 1 : head.id,
              defer: waiting ? days_after(new Date(), 1) : undefined,
            });
          }
        }
        // Not eligible yet: park on the earliest derivable due-time — the
        // day a terminate cooldown opens and/or the day the oldest
        // domain event ages out of the rolling window. Neither → wait for
        // the next event to re-trigger (e.g. a `reaches` threshold).
        const dues: Date[] = [];
        for (const days of after_windows)
          dues.push(days_after(head.created, days));
        if (keep_days !== undefined)
          dues.push(days_after(entry.tail!.created, keep_days));
        // Only defer to a FUTURE due-time. A due already in the past (the
        // stream idled longer than the cooldown while the AND-combined
        // predicate stayed unmet) can never be excluded by `claim`, which
        // skips only future `deferred_at` — so a past defer would be
        // re-claimed every cycle (perpetual query_stats burn). When
        // nothing is future, fall through and return: advance the watermark
        // and wait for the next event to re-trigger.
        const future = dues
          .map((d) => d.getTime())
          .filter((t) => t > Date.now());
        if (future.length)
          throw new DeferSignal({ at: new Date(Math.min(...future)) });
      },
    };
    const key = `__autoclose_${st.name}`;
    // Every event the state owns, or, for an `is`-only policy, only those of
    // its own events that can close the stream. An `is` naming another
    // state's event never registers there: its streams aren't this state's.
    const triggers = st.autoclose_events && new Set(st.autoclose_events);
    for (const event_name of Object.keys(st.events)) {
      if (triggers && !triggers.has(event_name)) continue;
      registry.events[event_name as keyof TEvents]?.reactions.set(
        key,
        reaction as Reaction<TEvents, keyof TEvents>
      );
    }
  }
}
