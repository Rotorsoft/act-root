/**
 * @module scoped
 * @category Internal
 *
 * Ambient execution context — every `AsyncLocalStorage` the framework owns
 * lives here, and so does every operation on one. No other module calls
 * `.run()` or `.getStore()`; they ask for a runner or a reader instead, so
 * this file is the single place to look at the abstraction.
 *
 * Three contexts:
 *
 * - **ports** — the active Act's store/cache bag, so `store()` / `cache()`
 *   resolve per-Act rather than per-process. Installed by the
 *   orchestrator via {@link make_run_scoped}, read by the port singletons
 *   via {@link current_ports}.
 * - **reaction** — the event a handler is processing, so a dispatch made
 *   anywhere inside that handler can thread `reactingTo` whichever `IAct`
 *   reference made the call. Installed via {@link run_reacting},
 *   read at the orchestrator boundary via {@link current_reacting}.
 * - **acting** — the tenant a request works for, named by its actor. Entered
 *   via {@link run_acting}, left by background work via
 *   {@link run_background}, and read via {@link current_tenant}.
 *
 * Keeping the mechanics here keeps ambient state out of `internal/`, whose
 * modules are stateless implementations that receive what they need.
 *
 * @internal
 */

import { AsyncLocalStorage } from "node:async_hooks";
import type { Actor, Committed, IAct, Schemas, Scoped } from "./types/index.js";

/**
 * What an Act actually installs in its frame: the ports a caller passed,
 * plus per-Act settings that runtime code has to read from the *running*
 * Act rather than from whatever closure it was built in.
 *
 * `autoclose_window` is here because the autoclose reactions are
 * synthesized once into the shared registry and handed by reference to
 * every Act built from that builder, so a window captured at synthesis is
 * the first tenant's window for everyone. The frame is per-Act, so
 * reading it here is what makes the setting per-Act too.
 *
 * Wider than {@link Scoped} on purpose: `Scoped` types what a caller
 * *passes* through `ActOptions.scoped` and is public; this is what the
 * orchestrator *installs* and is not.
 *
 * @internal
 */
export type ActFrame = Scoped & {
  readonly autoclose_window?: {
    readonly start: number;
    readonly end: number;
    readonly timeZone: string;
  };
};

/**
 * AsyncLocalStorage carrying the active Act's ports.
 *
 * Exported only for the scope-overhead bench; no entry point re-exports it.
 * Everything else uses the helpers below.
 */
export const scoped = new AsyncLocalStorage<ActFrame>();

/**
 * The reaction currently running, as a box the handler can empty.
 *
 * A frame captured by work the handler started and did not await outlives the
 * handler and can never be unbound. The *frame* is unreclaimable, but the
 * *box inside it* is not: clearing `event` as the handler settles turns every
 * later read through that frame into "no reaction", without anyone having to
 * ask a second question.
 *
 * Not reachable from `index.ts`.
 */
type Reacting = { event: Committed<Schemas, string> | undefined };

const reacting = new AsyncLocalStorage<Reacting>();

/**
 * Builds the runner an Act uses to enter its own port scope.
 *
 * Every Act gets a frame, including one built without `ActOptions.scoped` —
 * that one carries the singleton adapters (see `unscoped_ports` in `ports.ts`).
 * Entering unconditionally is what makes an Act's ports its own: a runner that
 * collapsed to `fn()` for a singleton Act did not leave whatever frame it was
 * called from, so dispatching into a shared Act from inside a tenant's handler
 * resolved `store()` to that tenant and wrote the shared Act's events into the
 * tenant's log.
 *
 * @internal
 */
export function make_run_scoped(
  bag: ActFrame
): <T>(fn: () => Promise<T>) => Promise<T> {
  return (fn) => scoped.run(bag, fn);
}

/**
 * The running Act's off-hours autoclose window, or `undefined` when it
 * declared none (or when read outside any Act).
 *
 * Read at resolution time rather than captured at synthesis: the autoclose
 * reactions belong to the shared registry, and only the frame knows which
 * Act is running them.
 *
 * @internal
 */
export function current_autoclose_window(): ActFrame["autoclose_window"] {
  return scoped.getStore()?.autoclose_window;
}

/**
 * The active Act's ports, or `undefined` outside any Act.
 *
 * Every Act runs in a frame, so this is `undefined` only for a call made
 * outside one — `store()` and `cache()` fall back to the singleton adapters
 * there, which is what a bare `store()` in application setup expects.
 *
 * @internal
 */
export function current_ports(): Scoped | undefined {
  return scoped.getStore();
}

/**
 * Runs `fn` with `event` installed as the triggering-event context.
 *
 * Entered per payload rather than per lease: the context has to unwind with
 * the handler so it never reaches the drain cycle, and work a handler started
 * without awaiting has to resume into its own event's frame.
 *
 * @internal
 */
function run_reacting<T>(
  event: Committed<Schemas, string>,
  fn: () => Promise<T>
): Promise<T> {
  const box: Reacting = { event };
  return reacting.run(box, async () => {
    try {
      return await fn();
    } finally {
      // Anything still running keeps this frame; from here it reads empty.
      box.event = undefined;
    }
  });
}

/**
 * The event being reacted to, or `undefined` outside a running handler —
 * including inside work that outlived one.
 *
 * @internal
 */
export function current_reacting(): Committed<Schemas, string> | undefined {
  return reacting.getStore()?.event;
}

// `null` is background work, which serves every tenant.
const acting = new AsyncLocalStorage<string | null>();

/** Runs `fn` for one tenant. @internal */
export function run_acting<T>(tenant: string, fn: () => T): T {
  return acting.run(tenant, fn);
}

/** See `tenant` in `ports.ts`. @internal */
export function current_tenant(): string | null | undefined {
  return acting.getStore();
}

/**
 * Runs background work. A commit starts it inside the request that made it, so
 * without this a drain would serve only that request's tenant.
 *
 * @internal
 */
export function run_background<T>(fn: () => T): T {
  return acting.run(null, fn);
}

/**
 * Everything a reaction handler runs inside: the `IAct` facade it is handed
 * as its third argument, and the triggering-event context that every dispatch
 * made within it resolves — including one through a captured `app`.
 *
 * Built here rather than in the dispatcher so the dispatcher never has to
 * know how either half works; it receives this whole and calls it.
 *
 * @internal
 */
export type ReactionScope<
  TEvents extends Schemas,
  TActions extends Schemas,
  TActor extends Actor = Actor,
> = {
  readonly app: IAct<TEvents, TActions, TActor>;
  readonly run: <T>(
    event: Committed<Schemas, string>,
    fn: () => Promise<T>
  ) => Promise<T>;
};

/**
 * Assembles the reaction scope from the orchestrator's bound `IAct` methods.
 *
 * @internal
 */
export function make_reaction_scope<
  TEvents extends Schemas,
  TActions extends Schemas,
  TActor extends Actor = Actor,
>(
  app: IAct<TEvents, TActions, TActor>
): ReactionScope<TEvents, TActions, TActor> {
  return { app, run: run_reacting };
}
