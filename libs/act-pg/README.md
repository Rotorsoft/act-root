# @rotorsoft/act-pg

[![NPM Version](https://img.shields.io/npm/v/@rotorsoft/act-pg.svg)](https://www.npmjs.com/package/@rotorsoft/act-pg)
[![NPM Downloads](https://img.shields.io/npm/dm/@rotorsoft/act-pg.svg)](https://www.npmjs.com/package/@rotorsoft/act-pg)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

_PostgreSQL event store for [@rotorsoft/act](https://www.npmjs.com/package/@rotorsoft/act). ACID, connection-pooled, multi-process — production default for Act deployments. Lane-aware claim/ack via `streams.lane` + `streams_lane_ix` since v0.25.0 ([ACT-1103](https://github.com/Rotorsoft/act-root/issues/733))._

## Why this package

Act's in-memory store is fine for development and tests, but production needs durable events, cross-process coordination, and a query path that scales past a single Node process. `PostgresStore` is the canonical production implementation of Act's `Store` port: full ACID guarantees from PG, atomic stream claiming via `FOR UPDATE SKIP LOCKED` (no application-layer locking required), optional `LISTEN`/`NOTIFY` for sub-poll cross-process wakeup, and auto-managed schema via `seed()`.

The adapter passes the same conformance suite (`@rotorsoft/act-tck`) as InMemoryStore and SqliteStore, so swapping it in is a one-line bootstrap change.

## Installation

```bash
pnpm add @rotorsoft/act @rotorsoft/act-pg
```

## Quick start

```ts
import { act, state, store } from "@rotorsoft/act";
import { PostgresStore } from "@rotorsoft/act-pg";
import { z } from "zod";

store(new PostgresStore({
  host: "localhost",
  port: 5432,
  database: "myapp",
  user: "postgres",
  password: "secret",
}));

// One-time schema setup (idempotent — safe to leave in your bootstrap).
await store().seed();

// From here, the framework is identical to the InMemory version.
const Counter = state({ Counter: z.object({ count: z.number() }) })
  .init(() => ({ count: 0 }))
  .emits({ Incremented: z.object({ amount: z.number() }) })
  .patch({ Incremented: ({ data }, s) => ({ count: s.count + data.amount }) })
  .on({ increment: z.object({ by: z.number() }) })
  .emit((a) => ["Incremented", { amount: a.by }])
  .build();

const app = act().withState(Counter).build();
await app.do("increment", { stream: "c1", actor: { id: "1", name: "u" } }, { by: 1 });
```

## API

- **`PostgresStore`** — class implementing Act's `Store` port. Construct once, pass to `store()`.
- **`PostgresConfig`** — constructor options (host/port/db/user/password/schema/table/notify).

Full type reference: [typedoc](https://github.com/Rotorsoft/act-root/blob/master/docs/docs/api/act-pg/src/README.md).

## Configuration

All fields are optional and have sensible defaults. A field set to `undefined` (an unset env var) keeps its default, and the four pool numbers below must be numbers ≥ 0 (`statement_timeout` may also be `false`), so a `NaN` from `Number(process.env.X)` throws at construction instead of turning a timeout off:

| Option | Default | Description |
|---|---|---|
| `host` | `localhost` | PostgreSQL host |
| `port` | `5432` | PostgreSQL port |
| `database` | `postgres` | Database name |
| `user` | `postgres` | Database user |
| `password` | `postgres` | Database password |
| `schema` | `public` | Schema for event + streams tables |
| `table` | `events` | Base name (`<table>` for events, `<table>_streams` for subscriptions) |
| `notify` | `false` | Opt-in `LISTEN`/`NOTIFY` for cross-process commit wakeup (see below) |
| `max` | `20` | Pool size ceiling (see [Pool tuning](#pool-tuning)) |
| `connectionTimeoutMillis` | `10000` | Client-acquisition timeout — a saturated pool fails fast as `StoreError` instead of hanging |
| `idleTimeoutMillis` | `30000` | Idle clients stay warm across drain cycles before being closed |
| `statement_timeout` | `60000` | Per-statement server-side ceiling — a wedged statement releases its client instead of holding it hostage. A `query` across streams is one statement, so its callbacks' time counts (see [Long reads](#long-reads)) |
| `cell` | (none) | This store's name as a cell that holds many tenants. `schema` defaults to it (see [Cells](#cells-which-tenants-a-store-writes-for)) |
| `pool` | (its own) | An open `pg.Pool` to share with other stores, instead of every connection field in this table (see [Sharing a pool](#sharing-a-pool)) |
| …rest of `pg.PoolConfig` | (pg defaults) | Pass-through to node-postgres pool config |

```ts
// Production deployment via env vars
store(new PostgresStore({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT ?? 5432),
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  schema: process.env.DB_SCHEMA ?? "public",
  max: 40,  // pool size — raise for drain-heavy workloads
}));
```

A schema per customer suits a few large ones: each adds about 15 database objects, a pool and an Act to run. For hundreds or thousands, keep many customers in each of a few schemas, as in the [cells recipe](https://github.com/Rotorsoft/act-root/blob/master/recipes/scaling/cells/README.md).

### Pool tuning

Nearly every store method checks out a client for a multi-statement transaction — `commit`, `claim`, `ack`, `block`, `subscribe`, `truncate`, `restore` all hold one from `BEGIN` to `COMMIT`. Concurrency stacks up from three directions:

- **Drain lanes.** Every declared lane (plus the implicit `"default"`) runs its own `DrainController`, and all controllers drain in parallel. Within a lane, up to `streamLimit` (default 10) reaction handlers run concurrently — each handler that commits (`app.do` inside a slice) holds a client for the duration of its commit transaction.
- **API traffic.** Every in-flight action handled by your HTTP/tRPC layer holds a client during its commit.
- **`notify: true`.** One extra dedicated long-lived LISTEN client per process.

Sizing rule per process:

```
max ≥ Σ(streamLimit per lane) + peak concurrent API commits + (notify ? 1 : 0) + headroom (2–4)
```

The default `max: 20` covers the single-default-lane case (10) plus modest API concurrency and the LISTEN client. Raise it when you add lanes or expect bursty API traffic; keep the sum across all worker processes under your Postgres `max_connections` budget (minus superuser/maintenance reservations).

When the pool does saturate, acquisition fails after `connectionTimeoutMillis` as a `StoreError` whose `operation` names the starved method (`"commit"`, `"claim"`, …) and whose `cause` carries the driver error — a clear signal to resize, instead of an indefinite hang.

### Sharing a pool

A process with several stores in one database, such as one schema per [cell](https://github.com/Rotorsoft/act-root/blob/master/rfcs/2853-cells.md), can give them all one pool. Otherwise connections add up as processes × stores × `max`:

```ts
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 40,
  connectionTimeoutMillis: 10_000,
  idleTimeoutMillis: 30_000,
  statement_timeout: 60_000,
});
const us1 = new PostgresStore({ pool, schema: "us1" });
const us2 = new PostgresStore({ pool, schema: "us2" });
```

- **The pool is yours.** The store's pool defaults don't apply to it, so set the timeouts as above: without `connectionTimeoutMillis`, a saturated pool hangs. A connection field beside `pool` is refused.
- **End it yourself.** `dispose()` closes the store's LISTEN client and leaves the pool open. Dispose every store, then call `pool.end()`.
- **Size it for all of them.** Add up the rule above over the stores that are busy at the same time. Each store with `notify: true` keeps one connection for good, so `max` must exceed the number of those stores, or nothing is left to commit with.

### Cells: which tenants a store writes for

A [cell](https://github.com/Rotorsoft/act-root/blob/master/recipes/scaling/cells/README.md) is a store that holds many customers (tenants), in streams named `<tenant>:<rest>`. With `cell`, the store writes only for tenants that live in it, so a routing bug is an error instead of one customer's history in two cells:

```ts
const us1 = new PostgresStore({ pool, cell: "us1", notify: true });
await us1.seed();
await us1.admit("acme"); // before its first write: acme lives in us1 now
await us1.locate("acme"); // { tenant: "acme", cell: "us1" }, from any cell
await us1.freeze("acme"); // refuse writes, for a move or an export
await us1.tenants(); // us1's tenants: [{ tenant: "acme", frozen_at: … }]
await us1.purge("acme"); // delete a frozen tenant: { events, streams }
```

Act keeps one row per tenant in the table `act.tenants`, which all the cells of the database share. So a tenant lives in one cell at a time, and `admit` in a second one is refused. One database is one deployment: databases know nothing of each other.

These methods are on `PostgresStore`, not on the `Store` port. Other shared databases could offer them later, as [an optional capability of the port](https://github.com/Rotorsoft/act-root/blob/master/docs/docs/architecture/extension-points.md#tenants-of-a-cell-postgres-today-a-capability-later).

| A write | Refused with |
|---|---|
| For a tenant that isn't admitted, or lives in another cell | `NonRetryableError`: a reaction blocks at once |
| To two tenants in one commit, or caused by another tenant's event | `NonRetryableError` |
| For a frozen tenant | `StoreError`: a reaction retries with its backoff |

- **Streams without a `:`** belong to the cell. They are always accepted, and may join any tenant's commit.
- **A freeze is exact.** Once it resolves, every earlier commit of the tenant has landed and no later one can. `truncate` (and so closing a stream) and `restore` follow it too: a restore replaces the whole log, so it is refused while any tenant is frozen, and every tenant in it must be admitted. `forget` still works, also while the tenant moves: one that lands during a `relocate` is carried to `to`, and one that comes as it finishes waits for it, then is refused with the cell the tenant moved to. Between two databases, `from` keeps a frozen copy, and a `forget` sent there after the move stays there: forget where the tenant lives.
- **A frozen tenant's reactions wait**: the targets named `<tenant>:<rest>`, and the ones that close its streams. Their retries, timers and blocks stay as they are. One that is already running may fail once.
- **`admit` starts them again.** With `notify: true` every machine is told at once. Otherwise, and behind `act-notify`, they resume with the next event their lane reacts to.
- **`relocate(tenant, from, to)` moves a tenant to another cell**, also one with another encryption key. Its events, its subscriptions and its row in `act.tenants` move in one transaction. It arrives frozen: `admit` it in `to` ([all the steps](https://github.com/Rotorsoft/act-root/blob/master/recipes/scaling/cells/README.md#moving-a-customer)).
  - Between two databases it copies: `from` keeps the tenant, frozen. That recovers one tenant from a backup, or takes it to another deployment. There, `purge` it from `from` when you are satisfied.
  - Nothing is lost or repeated: each of the tenant's reactions continues where it was, with its retries, timers and blocks.
  - If it fails, `from` has everything. Call it again, or `admit` the tenant in `from` to call it off.
  - `shared_targets` in its result names the targets that serve the whole cell `to`. They see the copied events as new. That fills a projection, but a reaction with an outside effect must tolerate it.
  - A timer that was waiting fires with the next work of its lane once it is due. In a quiet cell, restart a worker after the move and it fires by itself.
  - It needs a connection to each store at once, and the right to create temporary tables in the database of `to`.
- **A purge is final.** It deletes the tenant's events, its subscriptions and its row in `act.tenants` in one transaction, and its pending reactions never run. It is refused unless the tenant is frozen, and while one of its reactions is running: try again. Other tenants carry on meanwhile. A worker that was reading the tenant's events at that moment can write back an empty reaction row: it holds the target's name and runs nothing, and `relocate` clears it if the tenant returns. Read models, files and backups are yours to clear ([all the steps](https://github.com/Rotorsoft/act-root/blob/master/recipes/scaling/cells/README.md#erasing-a-customer)).
- **Reading one tenant is fast** when the pattern starts with `^<tenant>:`, as in `query(callback, { stream: "^acme:" })`. An index then finds that tenant's events. A pattern with a `|`, or with special characters in the tenant, returns the same events by testing every one.
- **Back up the whole database.** A backup of one cell's schema leaves out `act.tenants`. After restoring only that schema into a new database, admit its tenants again.
- **Connect every cell with the same database user**, who then owns `act.tenants`.
- **On a store that already has tenants**, admit each of them before its next write, or the write is refused.
- **On a large table**, the first `seed()` with `cell` adds a `tenant` column, which rewrites the table and holds up every commit meanwhile. Pick a quiet hour, or prepare it yourself. Only the first statement holds up commits:

  ```sql
  ALTER TABLE "us1"."events" ADD COLUMN tenant text GENERATED ALWAYS AS
    (CASE WHEN strpos(stream, ':') > 0 THEN split_part(stream, ':', 1) END) STORED;
  CREATE INDEX CONCURRENTLY "events_tenant_id_ix" ON "us1"."events" (tenant, id);
  ```

### Cells: opening several, and placing new tenants

`cells` opens a list of cells, each with a full app of its own, and gives every new tenant one of them:

```ts
import { cells } from "@rotorsoft/act-pg";

const saas = await cells({
  pool,
  names: ["us1", "us2", "us3"],
  build: (options) => builder.build(options), // one app per cell
  store: { notify: true }, // options for every store
});

await saas.add("acme", { terms: "2026-12" }); // at sign-up: gives acme a cell
const home = await saas.locate("acme"); // on every request: { tenant, cell, created_at, … }
const up = home && saas.open.get(home.cell); // { app, store }, or undefined
await saas.list(); // every cell: { cell, tenants, frozen, up }
await saas.close(); // before pool.end()
```

- **`place` is your rule for new tenants.** It gets the cells that are up, each with its number of `tenants` and how many of those are `frozen`, and returns a name. By default it's the cell with the fewest. Sign-ups take turns over the whole database, so a limit holds with any number of servers:

  ```ts
  place: (cells) => {
    const free = cells.find(({ tenants }) => tenants < 100);
    if (!free) throw new Error("Every cell is full"); // reaches the caller of add
    return free.cell;
  },
  ```

- **`add` can be repeated.** A tenant that has a cell keeps it, with its details, and stays frozen if it was. When `place` throws, or names a cell that isn't up, nothing is saved.
- **Tenant names are yours.** Make sure that no two customers get the same one, with a unique column beside your users for example: the second would get the first one's home.
- **`details`** is any JSON object, written once. act stores it and never reads it, and `purge` deletes it. Keep in it only facts known at sign-up: what changes later belongs in the tenant's events. `act.tenants` has no row-level security and isn't encrypted, so it is no place for secrets or personal data.
- **`created_at`** is when the tenant got its first cell. A move keeps it. Tenants from before act kept it get the date of their first event, at the next `seed()`.
- **Opening is all or nothing.** When one cell can't open, the ones that did are closed, and `cells` throws.
- **With `notify`, give the pool more connections than cells.** Each cell that listens keeps one for good. A smaller pool gets a warning, and then waits forever.
- **`cell()`** returns the name of the cell whose app is running, for a projection that writes to its tables: `` `INSERT INTO "${cell()}".invoices …` ``.

**The list is the only switch.** Change it and restart:

| You | What happens |
|---|---|
| Add a cell | It is created, and new tenants may go there. Nobody moves |
| Take one out | It is down. Its tenants and data stay, its reactions wait, and the start logs a warning with its number of tenants. Answer their requests with a 503 |
| Put it back | It goes on where it stopped, and runs what waited |
| Change the order, or the rule | Only new tenants notice |
| Rename a cell | That is a new, empty cell, and the old one is down. Put the old name back |
| Want no more sign-ups in a cell | Keep it in the list, and have `place` skip it |
| Give groups of servers different lists | Each serves its own. The numbers `place` gets cover the whole database |
| Run different apps in one database | Each lists its own cells, and places its tenants only there |
| Retire a cell | `relocate` its tenants, check that `list()` shows 0, take it out, and drop its schema |

So a tenant whose cell isn't in `open` is not a new one: it is new only when `locate` finds nothing.

**Different apps can share a database,** such as `billing1` and `billing2` for one and `crm1` for another:

- **A tenant belongs to one app.** The apps share `act.tenants`, so a tenant name is taken for all of them: `add` returns the home it has, in a cell the second app doesn't open.
- **Each cell belongs to one app.** Give the apps different cell names, and `relocate` a tenant only between cells of the same app.
- **`list()` and the warning at the start include the other apps' cells,** as not `up`.
- **Connect them all with the same database user,** as with any cells.

**Your own tables are yours to migrate,** with any tool, in every cell: **edit the list, migrate, restart.** Make it a step of the deploy, before any server starts, so that a migration that fails leaves the old servers running. Pass `cells` only the names that are ready: one that missed a migration is then down, and the others work. An empty list is refused.

### Cells: each tenant sees only its own rows

With `cell`, Postgres keeps the tenants apart with row-level security. `seed()` sets it up, and there is nothing to switch on. Put the tenant in your actor:

```ts
const actor = { id: "u1", name: "Ann", tenant: "acme" };
await app.do("sendInvoice", { stream: "acme:inv-1", actor }, { amount: 10 });
await asActor(actor, () => pool.query("SELECT * FROM us1.invoices")); // acme's
```

| Running code | Sees and changes |
|---|---|
| A request: `app.do` and `app.load` with that actor, anything inside `asActor`, and the routes behind act-http's `actor` or `authenticated` | Its tenant's rows, and events of the cell itself (streams without a `:`) |
| Reactions, projections, timers and the app's `notified`, `settled`, `acked` and `blocked` listeners | Every tenant |
| `app.do`, `app.load` and `app.query` outside a request, with an actor that has no `tenant` or with no actor | Nothing: they fail with `no tenant named for cell "us1"` |
| Your own query through `pool` that names no tenant | Nothing: the same error, when it touches the cell's tables |
| The store's own methods outside a request, such as `store.query` and `store.tenants`, and maintenance (`app.close`, `app.forget`, `app.reset`, `app.restore`) | Every tenant, for operators |

It covers the events and **every table in the cell's schema with a `tenant` column**, so give your read models one. A table without it is shared by the whole cell, as a price list would be. A job that works for one customer names it, as a user would: `{ id: "billing", name: "Billing", tenant: "acme" }`.

- **Connect as an ordinary user that owns the tables.** Postgres skips the policies for a superuser, such as the default `postgres`, and for a user with `BYPASSRLS`. `seed()` then logs a warning, and only your code keeps tenants apart.
- **Create the read models before `seed()`.** One added later is covered from the next boot.
- **Give the store your `pool`.** The store names the tenant on the pool it is given. Queries through another pool of yours fail.
- **Turning `cell` on for a running app:** stop the old machines before the first new one starts. They don't name a tenant, so their reads fail from then on. First put the tenant in your actors, and wrap your own queries in `asActor`.
- **In `psql`, or any other tool,** say whose rows you want first: `SET act.tenant = 'acme'`, or `':'` for every tenant. The [inspector](https://github.com/Rotorsoft/act-root/blob/master/packages/inspector/README.md) does it with `PGOPTIONS='-c act.tenant=:'`. Run `pg_dump` as a superuser.
- **A pooler such as PgBouncer must be in session mode.** In transaction mode, requests share a connection and would mix up their tenants.
- **It catches mistakes, not attackers.** Whoever can run their own SQL can name another tenant, so keep using parameters.
- **Name every stream of a tenant `<tenant>:<rest>`**, its settings included: `acme:settings`. A stream named just `acme` belongs to the cell, and every tenant can read it.
- **The subscriptions table and `act.tenants` aren't covered.** Only the store reads them. They hold stream names, the errors of failed reactions and the names of your customers, so don't show them to customers.

A request pays one short round trip each time its connection last worked for another tenant ([numbers](PERFORMANCE.md#2879--what-keeping-tenants-apart-costs)).

### Long reads

A `query` that reads one exact stream runs in pages of 1000 events, each its own statement. Any other `query` (a pattern, a name or correlation filter, the whole log) streams through one server-side cursor: one statement, one snapshot, and one pool client, held until the last row is handed over. The time your callback spends between rows counts toward `statement_timeout`, so a read whose callback awaits slow work (writing an export to a file or another database) fails with `canceling statement due to statement timeout` once the whole read passes 60 s. The framework's own reads aren't affected: the restore scan reads in 500-event batches, and close and the audit read one stream at a time. For a long export, pass a larger `statement_timeout` (or `false`) to the `PostgresStore` that runs it, or read in batches with `after` and `limit`, and count each read's client in your pool size.

## Common patterns

### Cross-process `LISTEN`/`NOTIFY` (opt-in)

For multi-instance deployments, `PostgresStore` implements the optional `Store.notify` hook via `LISTEN`/`NOTIFY` so the orchestrator wakes `settle()` immediately on commits from other processes — no polling delay. Off by default to keep single-instance deployments allocation-free; enable on every store instance in a multi-process app. The channel is `act_commit_<schema>_<table>`, lowercased; with `notify: true` the constructor refuses a schema and table whose channel would pass Postgres's 63-byte name limit:

```ts
const config = { schema: "myapp", table: "events", notify: true };

// Worker A (writer)
store(new PostgresStore(config));
const app = act().withState(Order).build();
await app.do("placeOrder", { stream: "order-1", actor }, payload);

// Worker B (reactions, separate process)
store(new PostgresStore(config));
const app = act()
  .withState(Order)
  .on("OrderPlaced").do(reduceInventory).to("inventory-1")
  .build();
// Worker B wakes within ~10ms of Worker A's commit (vs. ≥ poll interval).
app.on("notified", ({ stream }) => channel.resync(stream)); // optional: live pages reopen
```

When `notify: true`: `commit()` issues one `NOTIFY act_commit_<schema>_<table>` per stream it appends to, with that stream's events as JSON. The store self-filters its own commits (per-instance UUID), so the `"notified"` lifecycle event surfaces only cross-process activity. Size your pool to account for one extra dedicated LISTEN client per process.

`notify` is a hint, not a contract — lost notifications fall back to the existing debounce/poll path. Correctness is preserved.

**Build-time contract:** call `store(adapter)` *before* `act()…build()`. The orchestrator binds notify to whichever store is current at construction time.

### Competing consumer (free horizontal scaling)

`claim()` uses `FOR UPDATE SKIP LOCKED` — the idiomatic Postgres competing-consumer pattern. Workers never block each other; locked rows are silently skipped. Same approach as pgBoss and Graphile Worker.

Add a second pod, run the same Act app — drain workload splits with zero application-layer coordination. No external job queue, no Redis lock.

### Schema setup

```ts
await store().seed();
```

Idempotent. Creates the events table, the streams (subscription) table, and the indexes that support the claim and notify paths. Safe to leave in your bootstrap. The store transparently runs `ADD COLUMN IF NOT EXISTS` migrations for new optional columns (e.g. `priority` for [priority lanes](https://rotorsoft.github.io/act-root/docs/architecture/priority-lanes)), so existing deployments upgrade in place.

### Database schema reference

Created by `seed()`:

- **Events** (`{schema}.{table}`): `id` (serial PK), `name` (text), `data` (jsonb), `stream` (text), `version`, `created` (timestamptz), `meta` (jsonb). Unique index on `(stream, version)`.
- **Streams** (`{schema}.{table}_streams`): `stream` (text, PK), `source` (text), `at`, `retry`, `blocked`, `error`, `leased_by`, `leased_until`, `priority`. Composite index on `(blocked, priority DESC, at)` for the saturated-claim ordering.

Identifier columns are `text`, not a bounded `varchar`. They were `varchar(100)` before [#1420](https://github.com/Rotorsoft/act-root/issues/1420); the seed ladder widens existing tables in place. The cap mattered because the framework *derives* identifiers from stream names — an `.autocloses` target is `"__autoclose__:" + stream` — so an 87-character stream committed fine and then failed to subscribe, which pinned the correlate checkpoint and stalled every dynamic reaction in the app. `text` and `varchar` are byte-identical in PG storage and indexing, so there is no cost to the wider type.

## Operational concerns

The unpartitioned default schema is the right shape for almost every Act application. If you find yourself wondering whether your `events` table needs partitioning, the first answer is almost always `Act.close()` — see the [Production checklist](https://rotorsoft.github.io/act-root/docs/guides/production-checklist) and the [auto-close epic (#802)](https://github.com/Rotorsoft/act-root/issues/802) for the policies that keep a steady-state events table without partitioning.

For the narrow set of workloads where `close()` genuinely can't help (regulated append-only audit logs, single-aggregate giants, retention-window bulk archival, parallel-rebuild bottlenecks), the operator playbook lives at [`recipes/scaling/`](../../recipes/scaling/README.md) — the page leads with "don't" and walks through the gates before reaching any SQL.

## When to use this vs `act-sqlite`

| You want… | Use |
|---|---|
| Multi-server deployment, distributed processing | `act-pg` |
| Sub-poll cross-process reaction latency | `act-pg` (with `notify: true`) |
| Embedded / single-server / edge | `act-sqlite` |
| Zero-config local dev / tests | The default `InMemoryStore` |

Both adapters pass the same conformance suite — your application code doesn't change.

## Compatibility

- **Node**: >=22.23.4
- **PostgreSQL**: >=14 (uses `FOR UPDATE SKIP LOCKED`, `LISTEN`/`NOTIFY`, JSONB)
- **Peer**: `@rotorsoft/act` of the same major, and `zod`
- **Bundled deps**: `pg`; the ranges are in [`package.json`](./package.json)
- **Module formats**: ESM + CJS

## Stability

Public API governed by the [Act Stability Charter](../../STABILITY.md). `PostgresStore` implements the `Store` contract from `@rotorsoft/act` and is validated against `@rotorsoft/act-tck` across PostgreSQL 14/15/16/17 in CI. Charter is **in effect as of 1.0.0**; the milestone tracker is [milestone 1.0](https://github.com/Rotorsoft/act-root/milestone/1).

## Related packages

- **[@rotorsoft/act](https://www.npmjs.com/package/@rotorsoft/act)** — the framework whose `Store` port this implements.
- **[@rotorsoft/act-sqlite](https://www.npmjs.com/package/@rotorsoft/act-sqlite)** — sibling store adapter for single-node / edge deployments.
- **[@rotorsoft/act-tck](https://www.npmjs.com/package/@rotorsoft/act-tck)** — conformance suite. `PostgresStore` passes `runStoreTck` with `capabilities: { notify: true }`.
- **[@rotorsoft/act-pino](https://www.npmjs.com/package/@rotorsoft/act-pino)** — pino logger adapter, common pairing for production deployments.

## Documentation

- **[Production checklist](https://rotorsoft.github.io/act-root/docs/guides/production-checklist)** — operator-facing guide for taking an Act app to production with this store.
- **[Cross-process reactions](https://rotorsoft.github.io/act-root/docs/architecture/cross-process-reactions)** — when to enable `notify`, what the latency looks like.
- **[Concurrency model](https://rotorsoft.github.io/act-root/docs/architecture/concurrency-model)** — lease lifecycle, `claim`/`ack`/`block`/timeout, optimistic concurrency.
- **[Writing a custom Store adapter](https://rotorsoft.github.io/act-root/docs/guides/writing-a-store)** — the recipe `PostgresStore` itself follows, for authors building against other databases.
- **[PERFORMANCE.md](./PERFORMANCE.md)** — measured throughput numbers, including the `notify` latency benchmark.
- **[Scaling recipes](../../recipes/scaling/README.md)** — operator playbook for the symptoms `act-pg` apps hit at the edges (close-the-books, archival, partitioning). Read this before reaching for any DDL.

## License

MIT
