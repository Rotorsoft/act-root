/**
 * Debounced correlate→drain loop. Sits one level above both correlation
 * and drain: schedule() coalesces rapid callers into a single cycle, then
 * runs correlate+drain in a loop until a pass produces no progress.
 *
 * Owns the debounce timer and the cycle in flight. Everything else is
 * supplied via the `SettleDeps` callbacks so this module stays free of
 * orchestrator state.
 */

import type {
  Drain,
  DrainOptions,
  Query,
  Schemas,
  SettleOptions,
} from "../types/index.js";
import type { CircuitBreaker } from "./circuit-breaker.js";
import type { CorrelatePass } from "./correlate-cycle.js";
import { merge_drains } from "./drain-cycle.js";

/**
 * Callbacks the settle loop needs from the orchestrator. Modeled as an
 * input bag so this file doesn't import `Act` (avoids a cycle) and stays
 * independently testable.
 */
export type SettleDeps<TEvents extends Schemas> = {
  /** Scans from correlation's own checkpoint. */
  readonly correlate: (query: Query) => Promise<CorrelatePass>;
  readonly drain: (options: DrainOptions) => Promise<Drain<TEvents>>;
  /**
   * Arms the drain again, so the next pass claims once more. Set on an
   * `onlyLanes` shard, whose rows other workers also mark.
   */
  readonly arm?: () => void;
  readonly on_settled: (drain: Drain<TEvents>) => void;
  /** The shared breaker: settle records correlate's store outcome on it. */
  readonly breaker: CircuitBreaker;
};

/**
 * Drives the debounced correlate→drain catch-up cycle. One instance per
 * Act orchestrator.
 */
export class SettleLoop<TEvents extends Schemas> {
  private _timer: ReturnType<typeof setTimeout> | undefined = undefined;
  // The cycle in flight, set while one runs. Shutdown waits for it
  // (`stop()` cancels scheduling only). Never rejects.
  private _inflight: Promise<void> | undefined;
  // A wake-up arrived while a cycle ran: run one more pass after it.
  private _pending = false;
  // The last caller's options, used by the next pass.
  private _next: SettleOptions | undefined = undefined;
  // When the scheduled pass fires (epoch ms).
  private _due = 0;
  // Set at shutdown: nothing schedules again.
  private _stopped = false;
  private readonly _deps: SettleDeps<TEvents>;
  // Debounce window applied when the caller doesn't override via `SettleOptions.debounceMs`.
  private readonly _default_debounce_ms: number;

  constructor(deps: SettleDeps<TEvents>, default_debounce_ms: number) {
    this._deps = deps;
    this._default_debounce_ms = default_debounce_ms;
  }

  /**
   * Schedule a settle pass. A pass already scheduled is never put off or
   * replaced: calls that arrive before it runs join it (a shorter
   * `debounceMs` brings it forward), and a call during a running cycle
   * queues one more pass after it. Callers pass options, which the next
   * pass uses; internal wake-ups pass none, so they never discard a
   * caller's. The cycle runs correlate→drain passes until one makes no
   * progress (see {@link SettleOptions.maxPasses}), then emits the
   * `"settled"` lifecycle event via {@link SettleDeps.on_settled}.
   */
  schedule(options?: SettleOptions): void {
    if (this._stopped) return;
    if (options) this._next = options;
    if (this._inflight) {
      this._pending = true;
      return;
    }
    const delay = options?.debounceMs ?? this._default_debounce_ms;
    const due = Date.now() + delay;
    if (this._timer) {
      if (due >= this._due) return;
      clearTimeout(this._timer);
    }
    this._due = due;
    this._timer = setTimeout(() => {
      this._timer = undefined;
      const {
        debounceMs: _,
        correlate: correlate_query = {},
        maxPasses = Infinity,
        ...drain_options
      } = this._next ?? {};
      this._next = undefined;

      this._inflight = (async () => {
        // Every pass, so `settled` reports what the whole settle did; its
        // last pass made no progress and is always empty.
        const passes: Drain<TEvents>[] = [];
        // Loop until a pass produces no work, so one settle catches up a
        // paginated backlog. Shutdown waits for the pass in flight, not the
        // loop.
        for (let i = 0; i < maxPasses && !this._stopped; i++) {
          // An open breaker skips the store, as the drain does: the scan
          // reads as idle and its own retry re-trials it after the cooldown.
          const pass: CorrelatePass =
            this._deps.breaker.state(Date.now()) === "open"
              ? { kind: "idle", last_id: -1 }
              : await this._deps.correlate(correlate_query);
          // Only a pass that read the log is evidence the store is up.
          // Recording an idle one would re-close an OPEN breaker mid-outage
          // and let the drain below hammer a store nobody has heard from.
          const scanned = pass.kind === "scanned";
          if (scanned) this._deps.breaker.passed();
          const drain = await this._deps.drain(drain_options);
          passes.push(drain);
          // This pass marked work and the claim found none: another worker
          // can hold a just-marked row's lock while writing the same mark, and
          // a claim that skips locked rows reads that as caught up. Claim once
          // more on the next pass; a pass that marks nothing never re-arms.
          if (scanned && pass.marked > 0 && drain.leased.length === 0)
            this._deps.arm?.();
          // Only a pass that read no events and leased nothing is idle: a
          // leased stream that deferred or failed may leave work behind. It
          // ends because ids are finite and a leased stream advances or
          // leaves the claimable set (acked, blocked, scheduled); a zero
          // backoff keeps it claimable until it blocks or succeeds.
          const made_progress =
            drain.leased.length > 0 || (scanned && pass.read);
          if (!made_progress) break;
        }
        // `Act.emit` contains listener throws, so the store-failure catch
        // below never sees one.
        if (passes.length) this._deps.on_settled(merge_drains(passes));
      })()
        .catch((err) => {
          // Correlate failed (a store op, its startup included). Record on
          // the shared breaker, which logs it and surfaces the `error` event;
          // the drain loop reads the same breaker to pace itself.
          this._deps.breaker.failed(Date.now(), err);
        })
        .finally(() => {
          this._inflight = undefined;
          // A wake-up arrived mid-cycle: run one more pass so it isn't lost.
          if (this._pending) {
            this._pending = false;
            this.schedule(this._next);
          }
        });
    }, delay);
  }

  /**
   * The cycle currently in flight, or `undefined` when idle. A
   * graceful shutdown awaits this alongside the drain controllers so a
   * settle parked in `correlate` does not resume after teardown.
   */
  get inflight(): Promise<void> | undefined {
    return this._inflight;
  }

  /**
   * Whether a cycle is running or a pass is scheduled to run (its debounce
   * timer is set, or a wake-up queued one after the running cycle).
   */
  get busy(): boolean {
    return !!(this._inflight || this._timer || this._pending);
  }

  /**
   * Cancel any pending settle pass. Idempotent. `final` (shutdown) also
   * stops all later scheduling.
   */
  stop(final = false): void {
    if (final) this._stopped = true;
    // Drop a mid-cycle wake-up too — a stopped loop must not re-arm from
    // the running cycle's `finally`.
    this._pending = false;
    this._next = undefined;
    if (this._timer) {
      clearTimeout(this._timer);
      this._timer = undefined;
    }
  }
}
