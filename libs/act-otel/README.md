# @rotorsoft/act-otel

_Prometheus metrics for Act apps — one call, the canonical metric set, zero changes to your domain code._

## Why this package

Act deliberately ships no metrics in core: the lifecycle events plus the Logger port are the observability seam, and specialized tooling plugs in. This package wires those events to prom-client: `instrument(app)` subscribes to the lifecycle events and maintains the metric set below on a registry you own. The [observability guide](https://rotorsoft.github.io/act-root/docs/guides/observability) covers the two signals it doesn't (settle latency, concurrency errors) and what to page on.

What it is not, on purpose: there are no spans and no trace propagation — this is metrics only. Log shipping to OpenTelemetry stays the pino adapter's job (`@rotorsoft/act-pino` with an OTel transport). If you prefer to wire metrics by hand, the guide remains the reference; this package saves you the sixty lines and keeps the names consistent.

## Installation

Takes `@rotorsoft/act` as a peer, of the major this version of the package was released for. Version 0.3 needs `@rotorsoft/act` 2; stay on 0.2 for `@rotorsoft/act` 1.

```bash
pnpm add @rotorsoft/act-otel prom-client
```

`prom-client` is a peer dependency by design — metrics land on **your** registry instance, so a bundled copy could never split `register.metrics()` output.

## Quick start

```typescript
import { act, dispose } from "@rotorsoft/act";
import { instrument } from "@rotorsoft/act-otel";
import { register } from "prom-client";

const app = act().withState(Task).build();

// Subscribe the bridge; register its disposer with Act's registry so
// Ctrl-C tears it down with everything else.
dispose(instrument(app));

// Serve the scrape endpoint on whatever HTTP surface you already have:
root.get("/metrics", async (c) => c.text(await register.metrics()));
```

The metric set, all prefixed `act_` (configurable via `prefix`):

| Metric | Type | Labels | Watch it because |
|---|---|---|---|
| `act_streams_blocked` | gauge | — | **Page on > 0** — poison messages are parked |
| `act_errors_total` | counter | `circuit` | **Page on `circuit="open"` growth**, and on sustained growth in any state — the store is failing |
| `act_events_committed_total` | counter | `name` | Throughput per event type |
| `act_reactions_acked_total` | counter | `lane` | Reaction progress per lane |
| `act_reactions_blocked_total` | counter | `lane` | Quarantine rate per lane |
| `act_settled_total` | counter | — | Settle cadence |
| `act_streams_closed_total` | counter | — | Close-the-books activity |
| `act_events_forgotten_total` | counter | — | GDPR erasure audit trail |
| `act_notifications_total` | counter | — | Cross-process wakeups |

Label cardinality is bounded by design (event names come from the registry, lanes are declared at build). There is deliberately no per-stream label — stream ids are unbounded and would blow up a Prometheus instance. The blocked-streams gauge evaluates on each scrape via `app.blocked_streams()`, capped by `blockedStreamsLimit` (default 1000).

### Several apps on one registry

Give each app its own labels, for example one app per cell:

```typescript
for (const [cell, app] of apps)
  dispose(instrument(app, { labels: { cell } }));
```

Every metric then carries `cell="us1"`, so an alert names the cell that is failing. Shutting one app down removes its series and leaves the others. Every app on a registry takes the same label names. Label by cell, region or role, never by customer: each value is another set of time series.

Options: `registry` (defaults to prom-client's global registry), `prefix` (default `act_`, validated Prometheus-legal at startup), `blockedStreamsLimit`, `labels`. Out-of-range options throw a `ZodError` at `instrument(...)`, not on the first scrape.

## Related packages

- [`@rotorsoft/act`](https://www.npmjs.com/package/@rotorsoft/act) — the core framework whose lifecycle events this bridges
- [`@rotorsoft/act-pino`](https://www.npmjs.com/package/@rotorsoft/act-pino) — structured logs, including the OpenTelemetry transport path
- [`prom-client`](https://www.npmjs.com/package/prom-client) — the Prometheus client this registers on (peer)

## Documentation

- [Observability guide](https://rotorsoft.github.io/act-root/docs/guides/observability) — the seam, the two hand-wired signals, and the page-vs-dashboard alerting split
- [Production checklist](https://rotorsoft.github.io/act-root/docs/guides/production-checklist)
- [API reference](https://rotorsoft.github.io/act-root/docs/api/act-otel)

## License

MIT
