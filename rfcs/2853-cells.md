# RFC 2853: cells, many tenants on a few named stores

- **Issue:** #2853
- **Author:** vtrtorres; revised 2026-12-19 with the tenant
- **Created:** 2026-12-18
- **Target:** 2.x. Everything here is additive.

## Motivation

A SaaS on Act hosts many customers whose data never meets. The docs offer two
shapes, and neither fits thousands of customers.

- **One store for everyone.** One commit lock, one correlate cursor and one
  drain cover every customer. A bad event, a rebuild or a restore reaches all
  of them, and one customer can't be moved, recovered or erased alone.
- **One store per customer.** About 15 database objects, a pool, an Act and a
  drain each. At 5,000 customers that is 75,000 objects and 5,000 of
  everything an operator touches.

A **cell** sits between them: one of a few independent stores, each shared by
many customers. The app runs on any number of machines, and that number
changes without touching the cells.

## The model

```
   customers ──► act.tenants: tenant → cell
                     │
   app machines      │      any number; each serves the cells in its CELLS
   ┌────────┐ ┌──────┴─┐ ┌────────┐
   │ us1 us2│ │ us1 us2│ │ eu1    │
   └───┬────┘ └───┬────┘ └───┬────┘
       ▼          ▼          ▼
     cell us1   cell us2   cell eu1     each: events, subscriptions,
                                        read models, backups
```

- **Tenant.** The text before the first `:` of a stream name. In
  `c7f3:invoice-12` the tenant is `c7f3`. A stream without `:` belongs to the
  cell. The store reads the tenant from the name. The core knows one thing more:
  an actor may name its `tenant`, the customer it works for.
- **Cell.** One store, one cache and one Act, built from the same builder with
  `ActOptions.scoped`. Cells share nothing.
- **Where a tenant lives.** One table per database, `act.tenants`, owned by Act:
  `tenant` (the key), `cell` and `frozen_at`. Requests read it to find the cell,
  and each commit checks it.
- **Database.** One complete deployment, with its own machines, cells and
  customers. Databases know nothing of each other.

### One name everywhere

A cell has one short name: lowercase letters and digits, such as `us1`, `us2`
or `eu1`. The same name is its schema, its `CELLS` entry, its `cell` metric
label, its log field and its backup folder. The pattern is
`^[a-z][a-z0-9]{0,15}$`, so it is valid in all of them without a mapping.

The cell's name never appears in a stream name, so moving a tenant renames
nothing. A tenant id is opaque (never a name or an email): stream names can't
be forgotten.

## Elastic deployment

Cells hold the data, machines hold none, so each side grows alone.

| You need | You do |
|---|---|
| More request or reaction capacity | Add machines with the same `CELLS`. They share the work through leases, as today |
| To split the app physically | Give groups of machines different `CELLS`, and route each request by `locate` |
| Web and background work apart | Web machines build with `drain: false`; workers drain the same cells |
| Room for more customers | Add a cell and place new tenants there |
| To relieve a busy cell | Move tenants to another cell |
| A careful release | Upgrade the group that serves one cell first |

A machine keeps only caches, which catch up from the log. Adding or stopping
one needs no change in a cell. Two rules apply:

- **Connections.** They add up as machines × pool size, since the cells share one
  pool (#2856).
- **Wakeups between machines.** With `notify`, each machine holds one LISTEN
  connection per cell. With `@rotorsoft/act-notify`, all of a machine's cells
  share one Redis client, **with a channel per cell**. On one shared channel,
  every cell is told about every other cell's streams.

## Where projections go

- A static target (`.to("list")`, or a projection's own) is one per cell. Its
  handler reads `store()` to know which cell it is in, and writes that cell's
  read models. Rows carry the stream name, so every read filters by tenant.
- A target per tenant must name its source:
  `{ target: "c7f3:list", source: "^c7f3:" }`. Without one, the target reads
  only the first stream that reached it, and the others are never delivered.

## Writes: which tenants a cell accepts

`cell: "us1"` on `PostgresStore` turns on these rules for `commit`, `truncate` and
`restore`:

1. The stream's tenant must live in this cell, and not be frozen.
2. One commit writes to one tenant. Streams of the cell may join it.
3. An event of one tenant can't cause a write to another tenant.

They make a routing bug, or a request routed just before a move, an error
instead of one customer's history in two cells.

**The check is exact.** It runs after the commit lock is held and takes a new
snapshot: a small `VOLATILE` function inside the commit's one statement, or a
statement of its own inside `truncate` and `restore`. `freeze` takes the same
lock. So when `freeze` returns, every earlier commit has landed and every later
one is refused. There is no settle time and no rule about `statement_timeout`.

Measured on Postgres (:5431), a commit waiting while the tenant is frozen:

| Check | Result | Commits/s, 10 workers (median of 3) |
|---|---|---|
| None | | 6,212 |
| In the commit's snapshot | **lands after the freeze** | 6,221 |
| `FOR KEY SHARE` | **lands after the freeze** | not measured |
| `FOR SHARE` | refused | 6,002 |
| Function under the lock (chosen) | refused | 6,090 |

**What a refusal throws.** Rule 1 for an unknown tenant, rule 2 and rule 3 can't
succeed later, so they throw `NonRetryableError` and a reaction blocks at once.
A frozen tenant is temporary, so it throws a plain `StoreError`, and a reaction
retries with its backoff.

**A freeze pauses the tenant's reactions.** `claim` skips the targets of a frozen
tenant, so no retry is spent. Holding their leases, as first planned, would miss
a lease given back later, a new target, and an `unblock`. `admit` announces the
events that waited through `notify`, which wakes every machine. `relocate` and
`purge` refuse while a worker still holds one of the tenant's leases, and the
caller tries again. `forget` works on a frozen tenant.

**Reads of one tenant.** A generated `tenant` column and an index on
`(tenant, id)` serve queries for one tenant, when the pattern starts with `^<tenant>:` and has no `|`. On 600,000
events, one tenant's 200 events took 87 ms before and 7 to 10 ms after. Commits
were 1 to 2% slower.

## Reads: a request sees one tenant

`cell` also keeps the tenants apart, with Postgres row-level security. It is on
by default, because a guard that each app must remember to add will be missing
where it matters.

- **The actor says who is acting.** `Actor.tenant` is optional. `app.do`,
  `app.load` and the act-http APIs run inside it, and `asActor(actor, work)` does
  the same for an app's own queries. Reactions, projections and timers leave it,
  whoever's request woke them, and serve every tenant.
- **The store tells Postgres.** It names `tenant()` on each connection it takes
  from the pool, and on the app's own queries through that pool.
- **`seed()` makes the policies**, on the events and on every table in the cell's
  schema with a `tenant` column. They bind the tables' owner too
  (`FORCE ROW LEVEL SECURITY`), so one database user and one pool are enough.
- **The tenant has a default**, `""`, so `Actor.tenant` stays optional and apps
  without cells change nothing. A cell refuses the default, in `app.do`,
  `app.load`, `app.query` and the app's own SQL. Operators read every tenant
  through the store itself.
- **Live updates check the name.** One channel holds the state of every stream, so
  a subscription to another tenant's stream is refused before it opens.
- **A query that names no tenant fails** instead of returning nothing. An empty
  answer looks like "no data", and an older machine would move its reactions past
  events it never saw.
- **The cache serves a tenant its own streams and the shared ones.** A request for
  another tenant's stream goes to the store, which shows nothing.

Measured on Postgres (:5431): a request pays 0.2 to 0.5 ms, mostly the round trip
that names its tenant, and a reaction up to 0.2 ms.

It guards against mistakes, not against someone who can run their own SQL. A
superuser skips the policies, and `seed()` warns about it.

## Moving a tenant

1. `await relocate(tenant, from, to)`. It freezes the tenant, then moves its events,
   its subscriptions and its row in `act.tenants` in one transaction. Requests for
   it are refused meanwhile.
2. `await to.admit(tenant)`.

Both can be repeated. If step 1 fails, nothing has moved: `from.admit(tenant)` calls
the move off. A tenant already active in `to` is refused.

Between two databases it copies instead, because no transaction spans both. The
tenant arrives frozen in `to` and stays frozen in `from`, until you `purge` it there.
A repeated call replaces a frozen copy.

**The copy:**
- Events are first copied to a temporary table in `to`, while the cell works on.
  Only inserting them takes `to`'s commit lock. They go in id order and keep `version` and
  `created`, and get new ids. Causes point at the new ids.
- **Each subscription keeps its place.** `at` and `correlated_at` become the new
  id of the last copied event at or below the old value. Finished work doesn't
  run again and pending work still runs, with its retries, timers and blocks.
  Setting every position to the newest event, as the first draft did, lost 2
  of 5 deliveries in a test against a live cell. This rule lost none and
  repeated none.
- A machine learns of a timer when it starts or when it sets one. A moved timer
  therefore fires with the next work of its lane after it is due, or by itself
  on a machine started after the move.
- PII is read with `from`'s key and written with `to`'s.
- The two stores can be in different databases.
- Static targets in `to` see the copied events as new. That fills the target's
  read models. A static reaction with an outside effect must tolerate it, so
  `relocate` returns their names.

**Coming back to a cell.** A machine may still cache the tenant's old state, and
today it folds the returned stream on top of it. #2867 fixes that in the core's
load, with no new surface.

**Recovering one tenant.** Restore the cell's backup as a separate store, then
relocate the tenant from it. Purge the damaged copy first.

## Erasing a tenant

`freeze(tenant)`, export if required, then `purge(tenant)`. Purge deletes the
tenant's events, subscriptions and row in `act.tenants` in one transaction. It doesn't
take the commit lock, since the freeze already keeps the tenant's writes out, so
a large purge doesn't hold up the cell. The app deletes its read-model rows and
files afterwards.

Backups keep what they have until they expire. A key per tenant closes that gap:

```ts no-check
pii_encryption: {
  algorithm: "aes-256-gcm",
  keyId: (stream) => stream.split(":")[0],
  keyProvider: (id) => kms.dataKey(id), // undefined once deleted
  keyTtlMs: 60_000,
}
```

Deleting the key makes the tenant's PII unreadable everywhere, backups included,
within `keyTtlMs`. It then reads as `[SHREDDED]`, and a write that needs the key
is refused. Without `keyId`, encryption works as in 2.x today: one key, asked
for once.

**Exporting one tenant needs nothing new.** Pass `app.restore` a source that adds
`stream: "^c7f3:"` to each query, and `stream_rename` to drop the prefix. It
renames causes too. Tested.

## Operating cells

| Question | Answer |
|---|---|
| Is a cell healthy? | `instrument(app, { labels: { cell } })` (#2868): blocked streams, errors and commits per cell |
| Who lives in it? | `store.tenants()`, or `act.tenants` for all cells |
| What is it doing? | The inspector, opened on the cell's schema; logs through `log().child({ cell })` |
| Is a tenant too busy? | `prioritize` or `defer` with `stream: "^c7f3:"`; then move it |
| Can support read one customer? | A read-only Postgres role with row-level security, as SQL in the recipe |
| Can one tenant read another's data? | No: `cell` turns row-level security on, and each request sees its actor's tenant (#2879) |

## Public surface added

**`@rotorsoft/act-pg`**
- `PostgresStore` option `cell?: string`. `schema` defaults to it.
- `PostgresStore` option `pool?: pg.Pool`. Refused beside connection fields;
  `dispose` leaves it open.
- `PostgresStore` methods, refused without `cell`:
  - `admit(tenant: string): Promise<void>`
  - `freeze(tenant: string): Promise<void>`
  - `purge(tenant: string): Promise<PurgeResult>`, with
    `PurgeResult = { events: number; streams: string[] }`
  - `tenants(): Promise<CellTenant[]>`, with
    `CellTenant = { tenant: string; frozen_at?: Date }`
  - `locate(tenant: string): Promise<TenantHome | undefined>`, with
    `TenantHome = CellTenant & { cell: string }`
- `relocate(tenant: string, from: PostgresStore, to: PostgresStore): Promise<RelocateResult>`,
  with `RelocateResult = { events: number; subscriptions: number; shared_targets: string[] }`

**`@rotorsoft/act-crypto`** (used by act-pg and act-sqlite)
- `Encryption` also accepts `{ algorithm, keyId, keyProvider, keyTtlMs? }`. The
  current shape and `makeKeyResolver` stay as they are.
- `makeKeyring(encryption): (stream: string) => Promise<Buffer | undefined>`

**`@rotorsoft/act-otel`**
- `InstrumentOptions.labels?: Record<string, string>`

**`@rotorsoft/act`**
- `Actor.tenant?: string`
- `asActor<T>(actor: Actor | undefined, work: () => T): T`
- `tenantOf(stream: string): string | undefined`, the text before the first `:`.
- `tenant(): string | null | undefined`, for adapters: the acting tenant, `""`
  when a request named none, `null` in background work, `undefined` outside both.
- One internal fix (#2867).

**`@rotorsoft/act-http`**: no new names. What runs behind `actor` and
`authenticated` runs for the actor's tenant.

## Alternatives considered

- **Do nothing.** A store per customer stays right for a few large ones: it is a
  cell with one tenant.
- **Trust the routing, with no check in the store.** Less code, but a routing
  bug would split a customer's history without an error.
- **A directory table in the app, and a list of admitted tenants in each cell**
  (the first version). Two tables said the same thing, and every sign-up, move and
  erasure had to keep them in step. It allowed cells of one app in several
  databases, which nobody needs: a database is a whole deployment.
- **Wait `statement_timeout` after a freeze** (first draft). Not exact: the
  timeout is per statement, and `truncate` and `restore` use several. A
  transaction ran 826 ms under a 300 ms limit. It also held each move for a
  minute.
- **A configurable delimiter, and display names such as `us-east/blue`** (first
  draft). Two more things to configure and a second name to map. A stream with
  another separator can be renamed once, with `stream_rename`.
- **One key-provider call per row, removing `makeKeyResolver`** (first draft).
  It was the only breaking change. `keyId` gives the same result without one.
- **A grants table and policies created by `seed()`** (first draft). Row-level
  security is plain SQL over our tables, and who may read is the operator's
  decision. It ships as tested SQL in the recipe.
- **A row-level security policy instead of the check in `commit`.** Tried on
  Postgres (:5431) with the same commit and 10 writers. With one event per commit
  it cost the same. With 20 it cost 13%, against 5 to 8%, because a policy runs
  for every row. It also isn't exact: a policy sees the data as of the start of
  the statement, so a commit that was waiting landed after the freeze. Row-level
  security does separate what tenants may read, so `cell` uses it for that.
- **Row-level security as a recipe, with a second database user for requests**
  (#2879, first version). Every app would copy the same SQL and pool, and the one
  that forgot would have no guard. It also took a second pool, and a second Act
  per cell on each machine.
- **One LISTEN client shared by many stores** (first draft). `act-notify`
  already gives one connection per machine.
- **Cells in act-sqlite** (first draft). Many machines can't share a SQLite
  file, so it has no elastic deployment. A file per tenant already works.
- **A tenant field on events.** The stream name already says it, and every adapter
  would need the change. act-pg has a generated column, for its index only.
- **A cells package** with routing and sign-up. What is left depends on the app's
  web framework and login. The recipe has it until two apps have written the same
  code. Two now have: [RFC 2895](2895-open-cells.md) proposes the part that only
  needs Postgres.

## Stability / charter impact

All additive, released as minors. No port method changes, so the Store TCK
doesn't change. One behavior changes for stores that already use `cell`: the
app's actors and its own queries must name a tenant, and old machines stop before the first new
one starts. The PII-encryption TCK gains the cases for `keyId`, for both
adapters. A store without `cell` creates no new table, function or index.

**Postgres first, the port later.** The tenant methods are implemented in act-pg
only. Their signatures hold nothing specific to Postgres, so they can become an
optional capability of the `Store` port, as `notify` and `restore` are, when a
second shared database needs them. Their tests then move to the TCK. `pool`
stays specific to act-pg. Adding the capability to the port needs its own
design, since it would be new public surface in the core.

## Tickets

| Order | Ticket | Depends on |
|---|---|---|
| 1 | #2854 cells recipe, and correct the multi-tenant docs | |
| 1 | #2867 fix: a stale cached state after a stream returns | |
| 1 | #2868 act-otel labels | |
| 1 | #2856 share one pool | |
| 2 | #2858 `cell`: admit, freeze, tenants and the commit rules | |
| 2 | #2859 a PII key per tenant | |
| 3 | #2855 index events by tenant | #2858 |
| 3 | #2862 purge a tenant | #2858 |
| 3 | #2861 read-only access to some tenants (SQL in the recipe) | #2854 |
| 4 | #2863 relocate a tenant | #2858, #2862, #2867 |
| 5 | #2879 each request sees one tenant | #2858, #2861 |
| 6 | #2865 prove it: machines added and removed under load | all |

## Open questions

None. #2865 measured 5,000 tenants in a cell with no sign of a limit, and the
recipe now says [how big a cell](../recipes/scaling/cells/README.md#how-big-a-cell)
to make.
