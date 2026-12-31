# Act Inspector

Event sourcing observatory for the Act framework. Connect to any Act PostgreSQL store and inspect, query, and visualize events in real time.

> Workspace package, not a published library. Run via `pnpm dev:inspector` from the monorepo root. PostgreSQL only — `SqliteStore` is not supported by the inspector.

## Quickstart

```bash
# From the monorepo root
pnpm install
pnpm dev:inspector
```

This starts both the tRPC server (port 4001) and the Vite client (port 3001).

Open [http://localhost:3001](http://localhost:3001) — the connection dialog appears on launch.

### Auto-discover

Click **Scan...** to automatically find Act stores on your host:

1. Scans ports 5430–5480 (configurable) for PostgreSQL servers
2. Tries common credentials (`postgres/postgres`, etc.)
3. Detects Act event tables by schema shape (`stream`, `meta`, `version` columns)
4. Picks the best table per schema — prefers `public.events`, then largest by row count
5. Click a result to fill the connection form, then **Connect**

Connection names are derived from the discovered `schema.table` (e.g., `act.wolfdesk`).

### Manual connection

| Field    | Default     |
|----------|-------------|
| Host     | `localhost` |
| Port     | `5432`      |
| Database | `postgres`  |
| User     | `postgres`  |
| Password | `postgres`  |
| Schema   | `public`    |
| Table    | `events`    |
| SSL      | `false`     |

When **SSL** is enabled (`ssl: true`), the connection verifies the server's TLS certificate (`rejectUnauthorized: true`) — `ssl: true` means *actually-verified* TLS. To connect to a server with a self-signed or mismatched certificate, set `sslInsecure: true` as a separate, explicit opt-out; the server disables certificate verification for that connection and logs a warning. Never use `sslInsecure` against production.

A cell's schema opens with the app's own login. A cell shows its rows only to a store that names it, so the inspector names it, and sees every tenant. The same goes for a Postgres source or target of a transfer.

## Features

### Views

- **Event Log** — reverse-chronological event list with filters (stream regex, event name pills, time range presets, correlation ID), infinite scroll pagination, expandable JSON detail panels
- **Timeline** — SVG time-axis visualization with stream swimlanes, colored event dots, hover tooltips, zoom/pan, and density heatmap for large datasets
- **Stream Inspector** — sortable/filterable stream list with event counts, versions, scheduling priority (inline-editable when write mode is on), drain lane, age (relative-time on first commit), and last activity. Stale-stream filter (≥7/14/30/90 days) hides anything that's committed recently — the "which long-lived streams have gone quiet?" query reduces to one click. Lifecycle badges (#1174) mark streams the close machinery has touched: `closed` (tombstone head), `restarted` (reseeded by a full close — version-0 snapshot tail), `pruned` (windowed close truncated history behind a boundary snapshot), and `close scheduled` (an `.autocloses(...)` reaction is parked on the stream). The detail panel spells out the pruned/restarted boundary with its snapshot version and date, so a short-looking log reads as intentionally windowed rather than young.
- **Correlation Explorer** — trace a correlation ID across its full event chain:
  - Waterfall view with causation indentation, color-coded by stream, gap detection for reaction latency
  - DAG graph with directed arrows showing event causation
  - Metadata sidebar with actor, duration, streams touched, and event type breakdown
- **Processing Monitor** — real-time drain pipeline health:
  - Overview cards (total streams, healthy, blocked, leased, lagging)
  - Blocked streams with expandable error details and retry counts
  - Active leases with countdown timers
  - Watermark histogram showing gap distribution across streams
  - Priority + lane chip filters — click a chip to drill blocked/lease lists to that priority value or drain lane (ACT-102 + ACT-1103). Default priority `p=0` and `default` lane dim; non-default values pop in amber (priority) and violet (lane). Same hue convention as the drain trace and the Streams view, so "this lane" reads the same everywhere.
  - Recent-mutations panel — last 10 inspector-driven mutations with timestamp, target priority, affected count, and the raw filter. Pill at the panel header shows whether the server is running in `write` or `read-only` mode.
- **Schema Evolution** — answer the post-migration question "how big is the legacy event backlog on disk?":
  - Four headline cards (total events, deprecated events, distinct names, deprecated names).
  - Table of every event name on disk with status — `deprecated`, `current`, or `active`. Status derived from the `_v<digits>` convention (ACT-403): within a base group (`Foo`, `Foo_v2`, `Foo_v3`), the highest version is current, lower versions are deprecated, standalone groups are active. Deprecated rows pop with an amber-tinted background and point at their current-version sibling.
  - Sortable name/status/count columns; filter by free-text name or status; manual refresh button (the workspace aggregation is lazy-loaded, never silently polled).
  - Click any row → drill-through modal listing every stream that holds that event, with lane chip + priority chip + per-event count (sorted desc) + total events. Multi-select + two copy actions:
    - "Copy names" — newline-separated stream names.
    - "Copy app.close()" — ready-to-paste snippet you run from your own application code.
  - The modal **does not** close streams directly; the inspector has no Act orchestrator (it's a standalone tool pointed at a Postgres store) and can't safely run `app.close()`. The copy affordance is the honest middle ground — inspector surfaces the data, your app runs the close.
- **Cells** — shown when the database runs [cells](../../recipes/scaling/cells/README.md). One card per cell with its tenants and how many are frozen, the one this connection is on marked `here`. Below, the tenants of the selected cell, or of every cell, with when each got its cell and when it was frozen; the search box finds a tenant by any part of its name, which answers "where does this tenant live?". Read from `act.tenants`, and read only: freezing, moving and purging a tenant stay in the app's code.
- **CSV** — browse a local `.csv` event dump without landing it in a store first. Browser file picker; bytes never leave the client, the parser is identical to `CsvFile`'s blob mode so any framework-emitted backup is readable. Same `EventRow` chrome as the Event Log, so rows from disk read identically to live events.
- **Restore** — toolbar wizard for moving events between any source and any target (the connected store, an uploaded CSV blob, a server-side CSV file, or per-call PG / SQLite credentials). Four steps — Source → Target → Options → Summary — with a dry-run preview that captures the first 50 post-transform events into an in-memory sink and opens a full-screen modal showing both counts and the sample event table. The configured target is never touched on a dry-run: no file written, no transaction opened. Migration overlay (transfer-time only): an ordered list of `{ pattern, replacement }` stream-rename rules plus a server-side file path to an `event_migrations` module for schema-guarded payload rewrites.

  **Stream rename rules** run in order via chained `String.prototype.replace` — each rule sees the previous rule's output, so a single list can mix independent renames and chained refinement:

  ```jsonc
  [
    // 1. Independent: rewrite one tenant's prefix
    { "pattern": "^tenant-acme-",   "replacement": "tenant-acme-prod-" },
    // 2. Independent: a different prefix; the rewrites in (1) don't
    //    match here, so this fires on the original stream name
    { "pattern": "^legacy-orders-", "replacement": "orders-" },
    // 3. Chained refinement: applies to *whatever the previous rules
    //    produced* — e.g. "orders-foo-v1" → "orders-foo-v2" right
    //    after rule (2) renamed it from "legacy-orders-foo-v1"
    { "pattern": "-v1$",            "replacement": "-v2" }
  ]
  ```

  A rule whose pattern doesn't match the current name is a no-op (the replace returns the input unchanged), so independent rules trivially compose. Patterns are anchored only as written — no implicit `^…$` — so `^` / `$` is required when the operator wants prefix/suffix-only matching. A broken regex fails fast at the top of the mutation, before any IO.

### Mutations (write mode)

The inspector is **read-only by default**. The inline priority editor on the Streams view renders as a display-only span and surfaces the reason in its tooltip, and the **Unblock** and **Rebuild** buttons of a blocked subscription on the Monitor view don't show. To enable mutations, set:

```bash
ACT_INSPECTOR_WRITE=1 pnpm -F @rotorsoft/act-inspector dev:server
```

The flag is server-static — refreshing a tab doesn't reacquire write access, so a misclick in the dashboard can't reorder live priorities unless an operator has consciously enabled writes on the process. `prioritize`, `unblock`, `reset` and any **destructive `transfer`** (one that writes to a persistent target — the connected store, or a server-side CSV / SQLite / PG destination) are gated behind write mode. Read-only transfer paths — dry-runs and `download` exports — stay available so a read-only inspector can still inspect and export. Every successful mutation lands an entry in the in-memory audit log on the Monitor view's right column (capacity 100, cleared on restart).

**Unblock** lets a blocked subscription try again from the event that failed, so fix the cause first. **Rebuild** sends it back to the first event: right for a projection, and wrong for a reaction that sends mail or calls a service, which would do it all again. A rebuild replays events over the rows that are there and deletes none. Both change the store and not the running app, so an idle app resumes at its next event or restart.

### Inspecting a cell

A store opened with [`cell`](../../libs/act-pg/README.md#cells-each-tenant-sees-only-its-own-rows) refuses a connection that doesn't say whose rows it wants. Start the inspector for every tenant, and connect with the cell's name as the schema:

```bash
PGOPTIONS='-c act.tenant=:' pnpm dev:inspector
```

An **Unblock** or **Rebuild** of a projection there is for every tenant of the cell. Never restore into a live cell: it replaces the log of all of them.

### Server-side file paths

Every client-supplied file path a `transfer` uses — the `csv` and `sqlite` source and target slots, plus the `event_migrations_path` module — is resolved **relative to the inspector server's working directory**. Absolute paths and `..` traversal are rejected. This is the guard against a client coercing the server into reading (`/etc/passwd`, `~/.ssh/id_rsa`) or clobbering (`~/.bashrc`) files outside the inspector's cwd. Stage any file a transfer needs under the server's working directory first.

### Network exposure

The server binds **loopback (`127.0.0.1`) by default** — the unauthenticated tRPC surface (file transfer, `prioritize`) is reachable only from the operator's own machine. To expose it on the network, set `ACT_INSPECTOR_HOST` (e.g. `0.0.0.0`) explicitly; the server logs a warning when it binds to anything other than loopback. Behind that, put the inspector on a firewalled host or behind auth — nothing in the inspector authenticates callers.

CORS allows any `http(s)://localhost` origin in local dev (or the exact `CORS_ORIGIN` when set). Every request must name the inspector in its `Host` header: a loopback name, the `ACT_INSPECTOR_HOST` it is bound to, or a host listed in `ACT_INSPECTOR_ALLOWED_HOSTS` (comma-separated); anything else gets 403. That stops a DNS-rebinding page, which points its own domain at `127.0.0.1`, from reading the inspector through your browser. Origin-less requests can still *read*, but **mutations from an origin-less or cross-site request are refused** unless an explicit `CORS_ORIGIN` allowlist pins the caller — a small CSRF hardening for the mutating procedures.

### Navigation

- Cross-view linking: click any stream name or correlation ID to navigate to its tab
- Back/forward history with dropdown showing meaningful captions
- URL-synced filters for shareable views

### Live Mode

- Global polling: Off / 5s / 10s / 30s with pulsing indicator
- All views update in real time
- Automatic data reset on DB changes (handles `store().seed()` gracefully)

### Core

- Auto-discovery of PostgreSQL servers and Act event stores across ports and schemas
- Connection manager with save/switch between multiple named connections
- Stats bar with total events, unique streams, event types, and time span
- Dark theme with JetBrains Mono font

## Architecture

```
packages/inspector/
├── src/
│   ├── server/
│   │   ├── server.ts    # tRPC standalone server (port 4001)
│   │   └── router.ts    # tRPC procedures
│   └── client/
│       ├── App.tsx      # Root with navigation history
│       ├── trpc.ts      # tRPC client
│       ├── stores/      # URL-synced filter state
│       ├── components/  # Header, TabNav, ConnectDialog, ScanDialog, BackupRestore (restore wizard launcher), FilterBar, StatsBar, EventRow, EventTable, JsonViewer, Logo
│       └── views/       # EventLog, Timeline, Streams, Correlation, Monitor, SchemaEvolution, CsvViewer
├── public/              # favicon.svg
├── index.html
├── vite.config.ts
└── tsconfig.json
```

### Server procedures

| Procedure | Type | Description |
|-----------|------|-------------|
| `discover` | mutation | Scan host ports for PG servers, find Act event tables |
| `connect` | mutation | Initialize PostgresStore connection |
| `disconnect` | mutation | Close current connection |
| `status` | query | Connection health check |
| `query` | query | Event queries with full filter support |
| `stats` | query | Aggregate counts for current filters |
| `eventNames` | query | Distinct event names for filter dropdown |
| `streams` | query | Stream list with event counts, head + tail timestamps, version, and lifecycle flags (`isClosed` / `isRestarted` / `isPruned` / `closeScheduled`) derived from head + tail + the subscriptions table |
| `streamStats` | query | Per-stream head + tail + count + name counts. Procedure also accepts an optional `before: <id>` for prefix-slice aggregation; the UI doesn't currently surface it |
| `streamMeta` | query | Subscription positions from the streams table — priority, lane, retry, lease holder |
| `drainStatus` | query | Drain pipeline health: aggregates, blocked streams, leases, watermark histogram, priority + lane counts. A subscription counts as *retired* only when its target names a retired event stream **and** it has nothing pending (`at >= correlated_at`) — the two names live in different namespaces, so a live blocked subscription is never filed away behind an unrelated retired stream (#1553) |
| `browse_correlators` | query | Who is looking for new work and how far each has read, from the store's own `*_correlated` table. Empty for an in-memory store and for stores predating #1532; a read that *fails* raises instead (#1554) |
| `schemaEvolution` | query | Workspace event-name rollup with deprecation status derived from the `_v<digits>` convention (ACT-403). Returns events + headline summary |
| `streamsForEvent` | query | Streams that hold at least one event of the given name — feeds the Schema Evolution drill-through modal |
| `writeMode` | query | `{ enabled, reason }` — reflects the `ACT_INSPECTOR_WRITE` env var |
| `prioritize` | mutation | Bulk-update stream priority via `Store.prioritize(filter, n)`. Filter shape mirrors `query_streams` (stream/source/lane/blocked). Refuses when read-only. |
| `unblock` | mutation | Let the named blocked subscriptions try again from the event that failed, via `Store.unblock`. Refuses when read-only. |
| `reset` | mutation | Send the named subscriptions back to the first event, via `Store.reset`. Refuses when read-only. |
| `audit` | query | Last 100 mutations performed via the inspector — in-memory ring buffer |
| `transfer` | mutation | Move events between any source and any target (ACT-1128 / #788). Source/target slots accept `current` (connected store), `upload`/`download` (browser CSV), `csv` (server-side file), and per-call `pg`/`sqlite` credentials. Subsumes the prior `backup` and `restore` mutations. `dry_run: true` swaps the configured target for an in-memory `PreviewSink` that collects the first 50 post-transform events — the response includes both the full `ScanResult` (counts) and `sample` (events). Migration overlay (ACT-1126): `stream_rename` accepts an ordered list of `{ pattern, replacement }` rules, applied via chained `String.prototype.replace` so independent and chained renames both work; `event_migrations_path` resolves a cwd-relative module path for schema-guarded payload rewrites. Every `csv` / `sqlite` file slot and the migrations path are guarded to the server's cwd (absolute / `..`-traversal paths rejected), and a destructive transfer refuses when the server is read-only |
| `restoreProgress` | subscription | SSE stream of `{ processed }` ticks fired by `scan`'s `on_progress` during an in-flight transfer — drives the reactive progress bar |

- **A failed read is never data**: every read procedure raises on failure and the views render "couldn't read" — no zeroed dashboard, no empty list, no default lane or priority standing in for a value nobody read (#1552 / #1554 / #1566). The one deliberate exception is a *missing* correlators table, which is a real answer ("this store has nothing to record"), not a failure. Discovery probes are the other exception by design: a candidate that fails a probe is not a store, which is what the scan was asking.
- **Event data**: flows through Act's `Store.query()` interface
- **Processing metadata**: flows through Act's `Store.query_streams()` interface — adapter-agnostic, no second connection
- **Transfer**: routes through `Act.restore(source, opts, sink?)` with the connected store wrapped in an empty Act via scoped ports — every transfer kind reuses the same `scan` validator and atomic sink driver, so PG ↔ SQLite ↔ CSV behave identically
- **Store management**: own `PostgresStore` / `SqliteStore` instance (not the Act singleton) — enables reconnecting
- **Mostly read-only**: every view above is non-destructive. Outside write mode nothing changes. The mutation that can replace data is `transfer` — when the target is `current`, the connected store is wiped and rewritten from the source. Other targets (`download`, `csv`, per-call `pg`/`sqlite`) leave the connected store untouched. The UI surfaces a dry-run preview before any destructive run.
