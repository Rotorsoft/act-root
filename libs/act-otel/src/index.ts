/**
 * @module act-otel
 * @category Adapters
 *
 * Prometheus bridge for Act's observability seam. The framework's stance
 * is that observability is not a core feature: lifecycle events plus the
 * Logger port are the seam, and specialized tooling plugs in. This
 * package is that plug — `instrument(app)` subscribes to the lifecycle
 * events and maintains the metric set listed below on a prom-client
 * registry you own.
 *
 * Metrics only, deliberately: log shipping is the pino adapter's job
 * (`@rotorsoft/act-pino` + an OpenTelemetry transport), and spans/trace
 * propagation are out of scope.
 */
import type {
  BlockedLease,
  CloseResult,
  Disposer,
  Lease,
  Schemas,
  Snapshot,
} from "@rotorsoft/act";
import { log } from "@rotorsoft/act";
import {
  Counter,
  type CounterConfiguration,
  Gauge,
  type GaugeConfiguration,
  type Registry,
  register,
} from "prom-client";
import { z } from "zod";

/**
 * Register a metric idempotently. A second {@link instrument} call on the
 * same registry reuses the already-registered metric of that name rather
 * than throwing prom-client's "already been registered" — which would
 * leave the registration half-done. See {@link instrument} for why one
 * registry can carry more than one bridge.
 */
function counter_on(
  registry: Registry,
  config: CounterConfiguration<string>
): Counter {
  return (
    (registry.getSingleMetric(config.name) as Counter | undefined) ??
    new Counter(config)
  );
}

function gauge_on(
  registry: Registry,
  config: GaugeConfiguration<string>
): Gauge {
  return (
    (registry.getSingleMetric(config.name) as Gauge | undefined) ??
    new Gauge(config)
  );
}

/** One {@link instrument} call: its labels and its blocked-streams read. */
type Bridge = {
  readonly labels: Readonly<Record<string, string>>;
  readonly key: string;
  readonly blocked: () => Promise<number>;
};

/**
 * The live bridges of each registry, by metric prefix. Bridges with one
 * prefix share their metrics, so the gauge's single `collect()` has to read
 * every one of them, and only the last to go may remove the metrics. Keyed
 * weakly, so a discarded registry drops its bridges with it.
 */
const bridges_of = new WeakMap<Registry, Map<string, Set<Bridge>>>();

/**
 * The slice of a built Act the bridge needs — kept structural (same
 * pattern as the `@rotorsoft/act-http` transports) so the package does
 * not couple to the orchestrator's generics.
 */
type ActSurface = {
  on(event: never, listener: never): unknown;
  off(event: never, listener: never): unknown;
  blocked_streams(options?: {
    limit?: number;
  }): Promise<ReadonlyArray<unknown>>;
};

/**
 * Options for {@link instrument}.
 *
 * @property registry - prom-client registry to register on. Defaults to
 * prom-client's global registry, so `register.metrics()` serves the
 * bridge's metrics with everything else you export.
 * @property prefix - Metric name prefix. Default `act_`.
 * @property blockedStreamsLimit - Cap on the `blocked_streams()` read
 * behind the blocked-streams gauge (evaluated per scrape). Default 1000;
 * a fleet with more than 1000 blocked streams has bigger problems than
 * an exact gauge.
 * @property labels - Fixed labels on every metric of this bridge, such as
 * `{ cell: "us1" }`, so several apps on one registry report separately.
 * Every bridge on a registry and prefix takes the same label names. Keep
 * the values few: each one is a set of time series.
 */
export type InstrumentOptions = {
  readonly registry?: Registry;
  readonly prefix?: string;
  readonly blockedStreamsLimit?: number;
  readonly labels?: Readonly<Record<string, string>>;
};

export const DEFAULT_METRIC_PREFIX = "act_";
export const DEFAULT_BLOCKED_STREAMS_LIMIT = 1000;

/** Labels the bridge sets itself. */
const OWN_LABELS = ["name", "lane", "circuit"];

const InstrumentOptionsSchema = z.object({
  registry: z
    .custom<Registry>(
      (v) =>
        !!v &&
        typeof (v as { registerMetric?: unknown }).registerMetric ===
          "function",
      { message: "registry must be a prom-client Registry" }
    )
    .optional(),
  prefix: z
    .string()
    .regex(/^[a-zA-Z_:][a-zA-Z0-9_:]*$/, {
      message:
        "prefix must be Prometheus-legal: [a-zA-Z_:][a-zA-Z0-9_:]* (dots are not — use underscores)",
    })
    .default(DEFAULT_METRIC_PREFIX),
  blockedStreamsLimit: z
    .number()
    .int()
    .min(1)
    .default(DEFAULT_BLOCKED_STREAMS_LIMIT),
  labels: z
    .record(
      z
        .string()
        .regex(/^(?!__)[a-zA-Z_][a-zA-Z0-9_]*$/, {
          message:
            "label names must be Prometheus-legal: [a-zA-Z_][a-zA-Z0-9_]*, not starting with __",
        })
        .refine((name) => !OWN_LABELS.includes(name), {
          message: `the bridge already uses the labels ${OWN_LABELS.join(", ")}`,
        }),
      z.string().min(1)
    )
    .default({}),
});

/**
 * Subscribe to a built Act's lifecycle events and maintain this Prometheus
 * metric set:
 *
 * | Metric | Type | Labels | Source event |
 * |---|---|---|---|
 * | `act_events_committed_total` | counter | `name` | `committed` |
 * | `act_reactions_acked_total` | counter | `lane` | `acked` |
 * | `act_reactions_blocked_total` | counter | `lane` | `blocked` |
 * | `act_settled_total` | counter | — | `settled` |
 * | `act_streams_closed_total` | counter | — | `closed` |
 * | `act_events_forgotten_total` | counter | — | `forgotten` |
 * | `act_notifications_total` | counter | — | `notified` |
 * | `act_errors_total` | counter | `circuit` | `error` |
 * | `act_streams_blocked` | gauge | — | `blocked_streams()` per scrape |
 *
 * Label cardinality is bounded by design: event names come from the
 * registry, lanes are declared at build, circuit states are three. There
 * is deliberately no per-stream label — stream ids are unbounded and
 * would blow up a Prometheus instance.
 *
 * The alerting split from the observability guide applies: a non-zero
 * `act_streams_blocked`, `act_errors_total{circuit="open"}` growth, and
 * sustained `act_errors_total` growth in any state are page-worthy; the
 * rest are dashboard material.
 *
 * **Scrape resilience.** The `act_streams_blocked` gauge reads
 * `blocked_streams()` inside its per-scrape `collect()`. A rejection there
 * (a degraded store) is swallowed and logged via the {@link Logger} port —
 * every other metric still scrapes, and when *no* provider answered the gauge
 * is left alone, so prom-client keeps serving its last good sample. That
 * matters because `max(act_streams_blocked) > 0` is a documented page:
 * publishing `0` would resolve it during the very store incident that broke
 * the read. A *partial* failure still publishes the reduced sum — a
 * failing app contributes nothing this scrape.
 * prom-client would otherwise reject the whole `registry.metrics()` if any
 * `collect()` rejected, blinding the dashboard exactly when the store is in
 * trouble.
 *
 * **Several apps on one registry.** Calling `instrument` again on the same
 * registry is safe: the bridges share the metrics. Give each app its own
 * `labels` to tell them apart, as with one app per cell. Without labels, or
 * with the same ones, their counts add up. The gauge reads every app on each
 * scrape, and one whose store is failing keeps its last value while the
 * others stay current.
 *
 * Returns a {@link Disposer} that unsubscribes the listeners and removes
 * this bridge's series, and the metrics themselves with the registry's last
 * bridge — hand it to Act's `dispose(...)` registry
 * so Ctrl-C tears the bridge down with everything else:
 *
 * @example
 * ```typescript
 * import { act, dispose } from "@rotorsoft/act";
 * import { instrument } from "@rotorsoft/act-otel";
 * import { register } from "prom-client";
 *
 * const app = act().withState(Task).build();
 * dispose(instrument(app));
 *
 * // serve the scrape endpoint on your HTTP surface
 * root.get("/metrics", async (c) => c.text(await register.metrics()));
 * ```
 *
 * @param app - A built Act orchestrator
 * @param options - See {@link InstrumentOptions}
 * @returns Disposer that detaches listeners and unregisters the metrics
 * @throws ZodError when options are out of range (misconfiguration
 * surfaces at startup, not on the first scrape)
 * @throws Error when the label names differ from those of a bridge already
 * on the registry with the same prefix
 */
export function instrument(
  app: ActSurface,
  options: InstrumentOptions = {}
): Disposer {
  const config = InstrumentOptionsSchema.parse(options);
  const registry = config.registry ?? register;
  const p = config.prefix;
  const registers = [registry];
  const { labels } = config;
  const label_names = Object.keys(labels).sort();

  let prefixes = bridges_of.get(registry);
  if (!prefixes) {
    prefixes = new Map();
    bridges_of.set(registry, prefixes);
  }
  const bridges = prefixes.get(p) ?? new Set<Bridge>();
  // A metric's label names are fixed when it is registered.
  for (const { labels: theirs } of bridges) {
    const names = Object.keys(theirs).sort();
    if (names.join() !== label_names.join())
      throw new Error(
        `instrument: this registry's "${p}" metrics have the labels [${names.join(", ")}], not [${label_names.join(", ")}]. Give every app on it the same label names.`
      );
  }
  const bridge: Bridge = {
    labels,
    key: JSON.stringify(label_names.map((name) => labels[name])),
    blocked: async () =>
      (await app.blocked_streams({ limit: config.blockedStreamsLimit })).length,
  };
  const shares_series = () => [...bridges].some((b) => b.key === bridge.key);

  const committed = counter_on(registry, {
    name: `${p}events_committed_total`,
    help: "Events committed, by event name",
    labelNames: ["name", ...label_names],
    registers,
  });
  const acked = counter_on(registry, {
    name: `${p}reactions_acked_total`,
    help: "Reaction stream acks, by lane",
    labelNames: ["lane", ...label_names],
    registers,
  });
  const blocked = counter_on(registry, {
    name: `${p}reactions_blocked_total`,
    help: "Reaction streams blocked by poison messages, by lane",
    labelNames: ["lane", ...label_names],
    registers,
  });
  const settled = counter_on(registry, {
    name: `${p}settled_total`,
    help: "Settle cycles reaching quiescence",
    labelNames: label_names,
    registers,
  });
  const closed = counter_on(registry, {
    name: `${p}streams_closed_total`,
    help: "Streams closed (tombstoned/truncated)",
    labelNames: label_names,
    registers,
  });
  const forgotten = counter_on(registry, {
    name: `${p}events_forgotten_total`,
    help: "Events whose PII was erased via forget",
    labelNames: label_names,
    registers,
  });
  const notified = counter_on(registry, {
    name: `${p}notifications_total`,
    help: "Cross-process commit notifications received",
    labelNames: label_names,
    registers,
  });
  const errors = counter_on(registry, {
    name: `${p}errors_total`,
    help: "Store/drain errors surfaced to the circuit breaker, by circuit state",
    labelNames: ["circuit", ...label_names],
    registers,
  });
  const blocked_gauge = gauge_on(registry, {
    name: `${p}streams_blocked`,
    help: "Streams currently blocked (evaluated per scrape; page on > 0)",
    labelNames: label_names,
    registers,
    // Only the first bridge's collect() survives `gauge_on`. `bridges` is the
    // shared set every later bridge joins, so it still reads them all, and
    // side by side: one slow store doesn't add to the others' time.
    async collect() {
      const series = new Map<string, { of: Bridge[]; total: number }>();
      await Promise.all(
        [...bridges].map(async (b) => {
          try {
            const count = await b.blocked();
            const entry = series.get(b.key) ?? { of: [], total: 0 };
            entry.of.push(b);
            entry.total += count;
            series.set(b.key, entry);
          } catch (error) {
            // Swallowed, or prom-client would reject the whole scrape.
            // `warn`, not `error`: a dropped sample costs one collection
            // interval, so a failure here must not itself page anyone.
            log().warn(error as Error, "metrics provider threw during collect");
          }
        })
      );
      // Only what was measured. Publishing 0 for a failed read would resolve
      // `max(act_streams_blocked) > 0`, a documented page, during the very
      // incident that broke the read; left alone, the last value stays.
      // A bridge disposed during the read must not bring its series back.
      for (const { of, total } of series.values())
        if (of.some((b) => bridges.has(b))) this.set(of[0].labels, total);
    },
  });

  // Every series without a label of its own starts at 0, so it is there
  // before anything happens. Not when another bridge already feeds it.
  if (!shares_series()) {
    for (const c of [settled, closed, forgotten, notified]) c.inc(labels, 0);
    blocked_gauge.set(labels, 0);
  }
  bridges.add(bridge);
  prefixes.set(p, bridges);

  // One named handler per lifecycle event so off() detaches exactly what
  // on() attached. Payload types come from the peer's public surface.
  const on_committed = (snapshots: Snapshot<Schemas, Schemas>[]) => {
    for (const s of snapshots)
      committed.inc({ ...labels, name: (s.event as { name: string }).name });
  };
  const on_acked = (leases: Lease[]) => {
    for (const l of leases) acked.inc({ ...labels, lane: l.lane ?? "default" });
  };
  const on_blocked = (leases: BlockedLease[]) => {
    for (const l of leases)
      blocked.inc({ ...labels, lane: l.lane ?? "default" });
  };
  const on_settled = () => settled.inc(labels);
  const on_closed = (result: CloseResult) =>
    closed.inc(labels, result.truncated.size);
  const on_forgotten = (result: { eventCount: number }) =>
    forgotten.inc(labels, result.eventCount);
  const on_notified = () => notified.inc(labels);
  const on_error = (payload: { circuit: string }) =>
    errors.inc({ ...labels, circuit: payload.circuit });

  const listeners = [
    ["committed", on_committed],
    ["acked", on_acked],
    ["blocked", on_blocked],
    ["settled", on_settled],
    ["closed", on_closed],
    ["forgotten", on_forgotten],
    ["notified", on_notified],
    ["error", on_error],
  ] as const;
  for (const [event, listener] of listeners)
    app.on(event as never, listener as never);

  const counters = [
    committed,
    acked,
    blocked,
    settled,
    closed,
    forgotten,
    notified,
    errors,
  ];
  return async () => {
    if (!bridges.delete(bridge)) return;
    for (const [event, listener] of listeners)
      app.off(event as never, listener as never);
    if (bridges.size === 0) {
      prefixes.delete(p);
      for (const m of [...counters, blocked_gauge])
        registry.removeSingleMetric((m as { name?: string }).name as string);
      return;
    }
    // Another bridge with the same labels still feeds these series.
    if (shares_series()) return;
    blocked_gauge.remove(labels);
    for (const c of counters)
      for (const { labels: of } of (await c.get()).values)
        if (label_names.every((name) => of[name] === labels[name]))
          c.remove(of as Record<string, string>);
  };
}
