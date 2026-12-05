import { runBrokerTck } from "@rotorsoft/act-tck";
import { LoopbackBroker, RedisBroker } from "../src/index.js";

// One in-process bus, shared by every worker of the process.
const loopback = new LoopbackBroker();
runBrokerTck({ name: "LoopbackBroker", factory: () => loopback });

// A node-redis-shaped server: every RedisBroker the factory makes is a
// worker with its own client on one channel. Listeners are per connection,
// and `unsubscribe(channel)` without a listener drops every one of them, as
// node-redis does.
const channels = new Map<string, Set<(raw: string) => void>>();
const connect = () => ({
  publisher: {
    publish: async (channel: string, raw: string) => {
      for (const l of channels.get(channel) ?? []) l(raw);
      return 1;
    },
  },
  subscriber: {
    subscribe: async (channel: string, listener: (raw: string) => void) => {
      const set = channels.get(channel) ?? new Set();
      set.add(listener);
      channels.set(channel, set);
    },
    unsubscribe: async (channel: string, listener?: (raw: string) => void) => {
      if (listener) channels.get(channel)?.delete(listener);
      else channels.delete(channel);
    },
  },
});
runBrokerTck({
  name: "RedisBroker (node-redis shape)",
  factory: () => new RedisBroker(connect()),
});
