import type { StoreNotification } from "@rotorsoft/act/types";
import { afterAll, describe, expect, it } from "vitest";
import { uid } from "./fixtures/helpers.js";

/** The wire shape of `@rotorsoft/act-notify`'s `BrokerMessage`, by shape. */
export type BrokerMessageUnderTest = {
  readonly origin: string;
  readonly notification: StoreNotification;
};

/**
 * The broker port of `@rotorsoft/act-notify`, typed here by shape so this
 * kit doesn't depend on that package. A `Broker` is assignable to it, and an
 * adapter's own spec type-checks the two against each other when it passes
 * its broker to {@link runBrokerTck}.
 */
export type BrokerUnderTest = {
  publish(message: BrokerMessageUnderTest): void | Promise<void>;
  subscribe(
    handler: (message: BrokerMessageUnderTest) => void
  ): (() => void | Promise<void>) | Promise<() => void | Promise<void>>;
};

/**
 * Options for {@link runBrokerTck}.
 */
export type BrokerTckOptions = {
  /** Display name for the implementation under test. */
  readonly name: string;
  /**
   * Returns a broker on the channel under test. Every call must reach the
   * same channel, the way each worker opens its own connection to one Redis
   * channel or topic; an in-process broker returns one shared instance. The
   * channel may carry other traffic: each case filters by streams of its own.
   */
  readonly factory: () => BrokerUnderTest | Promise<BrokerUnderTest>;
  /** Releases a broker the factory returned (its connections). */
  readonly dispose?: (broker: BrokerUnderTest) => void | Promise<void>;
  /**
   * How long a case waits for a message that must not arrive before it
   * calls it absent. Default 100 ms; raise it for a broker whose delivery
   * is slower than that.
   */
  readonly quietMs?: number;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Runs the wakeup-broker contract `withBroker` relies on: a published message
 * reaches every subscriber whole (fan-out, not a queue that hands it to one
 * worker), and disposing one subscription stops only that one. A broker that
 * breaks either leaves some worker waiting for its poll cycle.
 *
 * @example
 * ```ts
 * import { runBrokerTck } from "@rotorsoft/act-tck";
 * import { NatsBroker } from "../src/index.js";
 *
 * runBrokerTck({
 *   name: "NatsBroker",
 *   factory: () => new NatsBroker({ servers: process.env.NATS_URL }),
 *   dispose: (broker) => (broker as NatsBroker).close(),
 * });
 * ```
 */
export function runBrokerTck(options: BrokerTckOptions): void {
  describe(`TCK / Broker / ${options.name}`, () => {
    const quiet = options.quietMs ?? 100;
    const opened: BrokerUnderTest[] = [];
    const open = async () => {
      const broker = await options.factory();
      if (!opened.includes(broker)) opened.push(broker);
      return broker;
    };
    afterAll(async () => {
      for (const broker of opened) await options.dispose?.(broker);
    });

    const message = (stream: string, origin = `o-${uid()}`) => ({
      origin,
      notification: {
        stream,
        events: [
          { id: 1, name: "Incremented" },
          { id: 2, name: "Decremented" },
        ],
      },
    });

    // A subscriber that keeps what arrives for this case's streams, and can
    // wait for one of them.
    const listen = async (broker: BrokerUnderTest, streams: string[]) => {
      const seen: BrokerMessageUnderTest[] = [];
      const waiters = new Map<string, () => void>();
      const dispose = await broker.subscribe((m) => {
        if (!streams.includes(m.notification.stream)) return;
        seen.push(m);
        waiters.get(m.notification.stream)?.();
      });
      const arrival = (stream: string) =>
        seen.some((m) => m.notification.stream === stream)
          ? Promise.resolve()
          : new Promise<void>((r) => waiters.set(stream, r));
      return { seen, dispose, arrival };
    };

    it("delivers a published message whole", async () => {
      // The channel carries other traffic too: a message for another
      // stream arrives first and is ignored.
      const broker = await open();
      const s = `broker-whole-${uid()}`;
      const sub = await listen(broker, [s]);
      const arrived = sub.arrival(s);
      await broker.publish(message(`broker-other-${uid()}`));
      const sent = message(s);
      await broker.publish(sent);
      await arrived;
      expect(sub.seen).toEqual([sent]);
      await sub.dispose();
    });

    it("fans a message out to every subscriber, across brokers", async () => {
      const [a, b] = [await open(), await open()];
      const s = `broker-fanout-${uid()}`;
      const [one, two] = [await listen(a, [s]), await listen(b, [s])];
      await a.publish(message(s));
      await Promise.all([one.arrival(s), two.arrival(s)]);
      expect(one.seen).toHaveLength(1);
      expect(two.seen).toHaveLength(1);
      await one.dispose();
      await two.dispose();
    });

    it("keeps the other subscribers when one disposes", async () => {
      // Two workers on one broker: a worker's graceful shutdown must not
      // silence the one that stays.
      const broker = await open();
      const [first, second] = [`broker-keep-${uid()}`, `broker-keep-${uid()}`];
      const leaving = await listen(broker, [first, second]);
      const staying = await listen(broker, [first, second]);
      await broker.publish(message(first));
      await Promise.all([leaving.arrival(first), staying.arrival(first)]);
      await leaving.dispose();
      await broker.publish(message(second));
      await staying.arrival(second);
      await sleep(quiet);
      expect(staying.seen.map((m) => m.notification.stream)).toEqual([
        first,
        second,
      ]);
      expect(leaving.seen.map((m) => m.notification.stream)).toEqual([first]);
      await staying.dispose();
    });

    it("delivers messages from every origin, its own included", async () => {
      // Self-filtering is withBroker's job, by origin; a broker that drops
      // its own publisher's messages would hide a remote commit sent through
      // a shared connection.
      const [a, b] = [await open(), await open()];
      const [own, remote] = [
        `broker-origin-${uid()}`,
        `broker-origin-${uid()}`,
      ];
      const sub = await listen(a, [own, remote]);
      await a.publish(message(own, "local"));
      await b.publish(message(remote, "remote"));
      await Promise.all([sub.arrival(own), sub.arrival(remote)]);
      expect(sub.seen.map((m) => m.origin).sort()).toEqual(["local", "remote"]);
      await sub.dispose();
    });

    it("publishes with no subscriber attached", async () => {
      const broker = await open();
      const sent = Promise.resolve(
        broker.publish(message(`broker-alone-${uid()}`))
      ).then(() => "sent");
      await expect(sent).resolves.toBe("sent");
    });
  });
}
