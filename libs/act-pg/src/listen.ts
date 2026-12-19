import {
  log,
  type NotifyDisposer,
  type StoreNotification,
} from "@rotorsoft/act";
import { parseNotification } from "@rotorsoft/act/adapter";
import type pg from "pg";
import {
  NOTIFY_RECONNECT_BASE_MS,
  NOTIFY_RECONNECT_MAX_MS,
  swallow_error,
} from "./utils.js";

const logger = log();

type Handler = (notification: StoreNotification) => void;

type Source = {
  channel: string;
  // Marks this store's own commits, which are skipped.
  by: string;
  connect: () => Promise<pg.PoolClient>;
};

// Hears the commits of other stores on one dedicated LISTEN connection, and
// opens a new one, with capped backoff, when it breaks. Polling covers the gap.
export class Listener {
  // `detach` takes off both event handlers; a reused connection would fire them.
  private _open: { client: pg.PoolClient; detach: () => void } | undefined;
  // Kept for reconnects; clearing it is what cancels a pending one.
  private _handler: Handler | undefined;
  private _timer: ReturnType<typeof setTimeout> | undefined;
  // Consecutive reconnect attempts; grows the backoff.
  private _attempts = 0;

  private readonly _on: Source;

  constructor(on: Source) {
    this._on = on;
  }

  // A new call replaces the subscription before it.
  async listen(handler: Handler): Promise<NotifyDisposer> {
    await this.stop();
    this._handler = handler;
    try {
      await this._connect(handler);
    } catch (err) {
      // Leave no half-set state behind, so the caller sees a clean rejection.
      this._handler = undefined;
      throw err;
    }
    return async () => {
      // No-op when a later call already replaced this subscription.
      if (this._handler === handler) await this.stop();
    };
  }

  // Cancels any reconnect, UNLISTENs and destroys the client (never returned to
  // the pool). An open already in flight is caught at the end of `_connect`.
  async stop(): Promise<void> {
    clearTimeout(this._timer);
    this._timer = undefined;
    this._handler = undefined;
    this._attempts = 0;
    if (!this._open) return;
    const { client, detach } = this._open;
    detach();
    try {
      await client.query(`UNLISTEN ${this._on.channel}`);
    } catch {
      // best-effort — pool end (or destroy) tears the connection down
    }
    client.release(true);
    this._open = undefined;
  }

  // Shared by listen and reconnect; a failure destroys the client so nothing leaks.
  private async _connect(handler: Handler): Promise<void> {
    const client = await this._on.connect();
    const on_notification = (msg: pg.Notification) => {
      // Channel filter: this client only `LISTEN`s on `this._on.channel`,
      // but pg-pool can in theory deliver buffered notifications when a
      // connection is reused — guard rather than trust.
      if (msg.channel !== this._on.channel) return;
      if (!msg.payload) return;
      let parsed: { by?: unknown };
      try {
        parsed = JSON.parse(msg.payload);
      } catch (err) {
        // A malformed payload is a bug somewhere upstream — log and skip
        // instead of tearing down the listener.
        logger.error(
          { err, payload: msg.payload },
          "act_commit: malformed payload, skipping"
        );
        return;
      }
      // Self-filter: skip notifications that originated from this same
      // store instance. This is what gives `notified` its cross-process
      // semantic — local commits already arm the drain via `do()`.
      if (parsed.by === this._on.by) return;
      const notification = parseNotification(parsed);
      if (!notification) {
        logger.error(
          { payload: msg.payload },
          "act_commit: payload holds no notification, skipping"
        );
        return;
      }
      // Adapter-level robustness: a throwing handler must not tear
      // down the dedicated LISTEN client. The orchestrator wraps its
      // own `notified` emit + drain wakeup separately
      // (`Act._wire_notify`) — defense in depth, with each layer
      // protecting its own resources. Direct callers of
      // `store.notify(handler)` (tests, custom integrations) inherit
      // the adapter wrap.
      try {
        handler(notification);
      } catch (err) {
        logger.error(err, "act_commit: handler threw, listener preserved");
      }
    };
    // The dedicated client loses node-postgres's idle-error guard on checkout,
    // so an unhandled `error` (backend restart, failover, network drop) would
    // crash the process.
    const on_error = (err: Error) => {
      logger.error(err, "act_commit: LISTEN client errored, reconnecting");
      this._reconnect();
    };
    const detach = () => {
      client.removeListener("notification", on_notification);
      client.removeListener("error", on_error);
    };
    client.on("notification", on_notification);
    client.on("error", on_error);
    try {
      await client.query(`LISTEN ${this._on.channel}`);
    } catch (err) {
      detach();
      client.release(true);
      throw err;
    }
    // `stop` may have won the race while this open was in flight. It found no
    // client to close, and `pool.end()` now waits on the one held here: handing
    // it back lets `dispose()` finish, and keeps a disposed store from
    // listening. `stop` clears the handler first, so that is the signal.
    if (this._handler === undefined) {
      detach();
      client.release(true);
      return;
    }
    this._open = { client, detach };
    // A healthy LISTEN resets the backoff so the next blip starts fresh.
    this._attempts = 0;
  }

  private _reconnect(): void {
    if (!this._handler) return; // stopped while the error fired
    // Drop the dead client; no UNLISTEN on a broken connection.
    if (this._open) {
      const { client, detach } = this._open;
      detach();
      // A socket routinely emits `error` more than once on teardown, and
      // `release(true)` doesn't silence it at once. Without a listener, the
      // second one is an uncaught exception that ends the process.
      client.on("error", swallow_error);
      this._open = undefined;
      client.release(true);
    }
    const delay = Math.min(
      NOTIFY_RECONNECT_MAX_MS,
      NOTIFY_RECONNECT_BASE_MS * 2 ** this._attempts
    );
    this._attempts++;
    // A second error must not leave two live timers racing to re-LISTEN.
    clearTimeout(this._timer);
    this._timer = setTimeout(() => {
      this._timer = undefined;
      // `stop` may have won the race after the timer fired.
      if (!this._handler) return;
      this._connect(this._handler).catch((err) => {
        logger.error(err, "act_commit: LISTEN reconnect failed, retrying");
        this._reconnect();
      });
    }, delay);
    // A process with nothing else to do should still be able to exit.
    this._timer.unref?.();
  }
}
