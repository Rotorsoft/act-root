/**
 * Debounced correlate→drain loop. Sits one level above both correlation
 * and drain: schedule() coalesces rapid callers into a single cycle, then
 * runs correlate+drain in a loop until a pass produces no progress.
 *
 * Each lane's pass is tracked on its own. The loop goes round again as soon
 * as one lane finishes a pass that leased work, or a wake-up arrives, so a
 * lane whose handler is slow never holds up correlation or the other lanes
 * (its controller answers an empty drain while its own pass runs). The
 * cycle ends, and `settled` fires, only once every lane's pass is done.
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
  /**
   * Starts one pass per lane and hands back each lane's pass. A lane whose
   * previous pass is still running answers with an empty drain.
   */
  readonly drain: (options: DrainOptions) => readonly Promise<Drain<TEvents>>[];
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
  // A wake-up for the cycle in flight, debounced like a scheduled pass.
  private _wake_timer: ReturnType<typeof setTimeout> | undefined = undefined;
  private _wake_due = 0;
  // The wake-up fired: the running cycle goes round again.
  private _woken = false;
  // Resolves the running cycle's wait when a lane finishes or a wake-up fires.
  private _notify: (() => void) | undefined = undefined;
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
    const delay = options?.debounceMs ?? this._default_debounce_ms;
    if (this._inflight) {
      // The running cycle picks it up, so new work never waits for a slow
      // lane; `_pending` still runs one more cycle if the cycle has ended.
      this._pending = true;
      this._wake(delay);
      return;
    }
    const due = Date.now() + delay;
    if (this._timer) {
      if (due >= this._due) return;
      clearTimeout(this._timer);
    }
    this._due = due;
    this._timer = setTimeout(() => {
      this._timer = undefined;
      let { correlate_query, maxPasses, drain_options } = split(this._next);
      this._next = undefined;

      this._inflight = (async () => {
        // Every pass, so `settled` reports what the whole settle did; its
        // last pass made no progress and is always empty.
        const passes: Drain<TEvents>[] = [];
        // Lane passes still running, possibly from an earlier round.
        const running = new Set<Promise<void>>();
        // Loop until a pass produces no work, so one settle catches up a
        // paginated backlog. Shutdown waits for the pass in flight, not the
        // loop.
        try {
          for (let i = 0; i < maxPasses && !this._stopped; i++) {
            // A wake-up this round answers: no extra cycle for it, and a
            // caller's options apply from here on.
            if (this._woken) {
              this._woken = false;
              this._pending = false;
              if (this._next) {
                ({ correlate_query, drain_options } = split(this._next));
                this._next = undefined;
              }
            }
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
            // Only a pass that read no events and leased nothing is idle: a
            // leased stream that deferred or failed may leave work behind. It
            // ends because ids are finite and a leased stream advances or
            // leaves the claimable set (acked, blocked, scheduled); a zero
            // backoff keeps it claimable until it blocks or succeeds.
            let worked = false;
            for (const lane of this._deps.drain(drain_options)) {
              const tracked: Promise<void> = lane
                .then((drain) => {
                  passes.push(drain);
                  if (drain.leased.length > 0) worked = true;
                })
                .finally(() => {
                  running.delete(tracked);
                  this._notify?.();
                });
              running.add(tracked);
            }
            // Wait for every lane, a lane that did work, or a wake-up.
            while (running.size > 0 && !worked && !this._woken)
              await new Promise<void>((resolve) => {
                this._notify = resolve;
              });
            this._notify = undefined;
            const made_progress =
              worked || this._woken || (scanned && pass.read);
            if (!made_progress) break;
          }
        } finally {
          // A lane still running when the loop stops (maxPasses, shutdown, a
          // failed correlate) still reports into this settle.
          await Promise.all(running);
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
          this._clear_wake();
          // A wake-up arrived mid-cycle: run one more pass so it isn't lost.
          if (this._pending) {
            this._pending = false;
            this.schedule(this._next);
          }
        });
    }, delay);
  }

  // Debounced like `schedule`: an earlier wake-up is never put off.
  private _wake(delay: number): void {
    const due = Date.now() + delay;
    if (this._wake_timer) {
      if (due >= this._wake_due) return;
      clearTimeout(this._wake_timer);
    }
    this._wake_due = due;
    this._wake_timer = setTimeout(() => {
      this._wake_timer = undefined;
      this._woken = true;
      this._notify?.();
    }, delay);
  }

  private _clear_wake(): void {
    this._woken = false;
    if (this._wake_timer) {
      clearTimeout(this._wake_timer);
      this._wake_timer = undefined;
    }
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
   * Cancel any pending settle pass. Idempotent. `final` (shutdown) also
   * stops all later scheduling.
   */
  stop(final = false): void {
    if (final) this._stopped = true;
    // Drop a mid-cycle wake-up too — a stopped loop must not re-arm from
    // the running cycle's `finally`.
    this._pending = false;
    this._next = undefined;
    this._clear_wake();
    if (this._timer) {
      clearTimeout(this._timer);
      this._timer = undefined;
    }
  }
}

// A caller's options, split into what each part of a pass takes.
function split(options: SettleOptions | undefined) {
  const {
    debounceMs: _,
    correlate: correlate_query = {},
    maxPasses = Number.POSITIVE_INFINITY,
    ...drain_options
  } = options ?? {};
  return { correlate_query, maxPasses, drain_options };
}
