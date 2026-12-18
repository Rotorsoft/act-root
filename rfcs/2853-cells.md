# RFC 2853: cells — many owners, bounded stores, isolation in the adapter

- **Issue:** #2853 (the 3.0 cells epic)
- **Author:** vtrtorres
- **Created:** 2026-12-18
- **Target:** 3.0. Additive in `@rotorsoft/act`; breaking in act-crypto,
  act-pg and act-sqlite for one reason only (§ Stability). The work breakdown
  is in § Epic.

## Motivation

A SaaS built on Act hosts many customers whose data never meets. The docs
offer two shapes today, and neither fits past a few hundred customers.

**One store for everyone.** Every commit to an events table takes
`pg_advisory_xact_lock(hashtext(<table>))`. That keeps `id` order equal to
visibility order, which every watermark depends on
(`libs/act-pg/src/postgres-store.ts`, #1178). Inside one bounded context the
price is right. Across customers it becomes a shared ceiling, about 4.7k
commits/s with 10 concurrent writers (`libs/act-pg/PERFORMANCE.md` § #1178),
paid for a total order no reader uses, since no projection or replay ever
compares two customers' events. One correlate cursor and one drain also span
every customer, so a busy customer delays everyone's reactions. `app.reset`,
close cycles and backups all cover the whole population at once.

**One store per customer** (`production-checklist.md` § `schema` and `table`,
`libs/act-pg/README.md`). Each `PostgresStore` seeds three tables, about ten
indexes and a sequence. It opens its own `pg.Pool` (default `max: 20`) and an
optional LISTEN client, and needs its own Act with its own drain in every
process. At 5,000 customers that is about 75k database objects, thousands of
pools, and 5,000 of everything an operator touches.

This RFC proposes the shape between the two: a **cell**, one of a small set
of independent stores, each shared by many owners, named however the operator
likes. It also says where each part belongs.

## Principle: the framework stays generic

Act already supports everything a cell needs from the core:

| A cell needs | Act already has |
|---|---|
| Its own id space, commit lock, correlate cursor, drain | one store per Act: `ActOptions.scoped` |
| The same application in every cell | the shared-builder pattern; `build()` may be called repeatedly |
| Cache isolation | `scoped` requires `store` and `cache` together |
| Projection watermarks per cell | subscription rows live in the cell's store |
| Prefix-scoped operations | `StreamFilter` on `reset`, `unblock`, `prioritize`, `defer`, `query_streams` |
| Subject erasure | `sensitive(...)`, `.discloses`, `app.forget(stream)`; a null `pii` reads as `[SHREDDED]` (`internal/pii.ts`) |
| Per-cell telemetry | `log().child`, `instrument(app)` per Act |

Everything else a cell needs is **storage policy**: who may write which
stream, who may read it, which key encrypts it, how an owner is admitted,
frozen, deleted or moved, and how several stores share connections. That
belongs in the adapter. This RFC proposes **no change to `@rotorsoft/act`**:
no new `ActOptions` field, `IAct` method, port method or lifecycle event. The
new surface is in `@rotorsoft/act-pg` and `@rotorsoft/act-crypto`, with
`@rotorsoft/act-sqlite` following the same shape.

## The stream is the owner identifier

There is no tenant concept in the framework, and the adapter doesn't add one.
The owner is a **segment of the stream name**: the text before a configured
delimiter. For `c7f3:order-1912` with `delimiter: ":"`, the owner is `c7f3`.
A stream without the delimiter belongs to the cell itself (a static
projection target, an ops stream).

The delimiter governs **writes and lifecycle**: admission, the commit guards,
purge, relocation and the key provider. Each of those has to find an owner's rows
in SQL, and `split_part(stream, ':', 1)` works there where a JavaScript
callback doesn't. **Reads** are governed by stream patterns instead (see
§ Grants), so access can be as broad as an owner or as narrow as one stream,
without depending on the delimiter.

The naming rules the app must follow:

- **The owner segment is opaque:** a generated id, never a name, email or
  domain. Stream names can't be forgotten (`sensitive-data.md` §
  boundaries), and they appear in logs.
- **The delimiter never appears inside an owner id**, so `c7f3:` never
  matches `c7f3a:`, and the owner segment is never empty.
- **Every stream an owner has carries the segment**, projection targets
  included.

## Naming cells

A cell's name is the operator's to choose: regions, colours, customer tiers,
anything. The framework never numbers cells or assumes a shape.

```ts no-check
// The recipe's cell catalogue: plain configuration.
const CELLS = [
  { name: "us-east/blue",  schema: "use1_blue",  region: "us-east-1", weight: 2, host: "pg-use1-a" },
  { name: "us-east/green", schema: "use1_green", region: "us-east-1", weight: 1, host: "pg-use1-a" },
  { name: "eu-west/amber", schema: "euw1_amber", region: "eu-west-1", weight: 1, host: "pg-euw1-a" },
  { name: "silo/c9a1",     schema: "silo_c9a1",  region: "eu-west-1", weight: 0, host: "pg-euw1-c9a1" },
];
```

- **The name is the stable identity.** The placement directory stores
  `owner → name`, never a schema or a host. Moving a cell to another schema,
  database or instance changes the catalogue entry, not the directory.
- **The schema is a separate, constrained identifier.** act-pg already
  requires `schema` and `table` to be plain SQL identifiers, and with `notify`
  on, the channel derived from them must fit Postgres's 63-byte limit (the
  constructor refuses otherwise). Names like `us-east/blue` therefore map to
  schemas like `use1_blue`. The read-model schema is configured per cell too
  (by convention `<schema>_rm`).
- **`PostgresStore` takes the name as a label** (`cell.name`, defaulting to
  the schema) for refusals, log bindings and metric labels. It has no other
  meaning to the adapter.
- **Placement uses the catalogue.** A new owner's eligible cells are filtered
  by policy (region for residency, tier for plan), then chosen by weighted
  rendezvous hash over the names. Weight 0 means closed to new owners (a full
  cell, or a silo). Adding or renaming a cell moves nobody.

## The model

```
            ┌──────────── control plane (placement directory) ─────────────┐
request ──► │ owner ─► cell name   (policy filter, weighted rendezvous)    │
            └──────────────────────────────┬───────────────────────────────┘
                                           ▼
   ┌─ us-east/blue ─────────────────────────────────────────────────────────┐
   │ PostgresStore { schema: "use1_blue", pool: host pool, cell: {...} }    │
   │ Act = sharedBuilder.build({ scoped: { store, cache } })                │
   │ owners + grants tables; read models in "use1_blue_rm", RLS             │
   │ PII: one key per owner (regional KMS), looked up from the stream       │
   └────────────────────────────────────────────────────────────────────────┘
   ┌─ us-east/green … ─┐   ┌─ silo/c9a1 (a cell with one owner) ─┐
```

- **Cells are few.** Start with 8–16. Cost grows with the cell count, not the
  owner count.
- **The directory routes; the cell decides.** The directory is a fast cache
  for routing requests. Each cell's own `owners` table (§ Admission) is the
  authority on who may write there, so a stale directory can misroute a
  request but can never create an owner's history in two cells.
- **A silo is a cell with one owner.** Large, regulated or noisy customers
  get their own database and run the same code.
- **Every cell runs the same application.** One builder, N builds. Several
  owners sharing a store stays inside the safe "same registry over one store"
  rule (`extension-points.md` § Scoped ports). It never becomes the
  two-registries hazard (#1581).
- **Cells share nothing at runtime.** Nothing reaches across a cell through
  reactions or `.loads`. Anything that must cross goes through
  `external-integration.md` (receiver or bus).

### Cells are the boundary for projections too

A projection's watermark is a subscription row in the cell's store, so its
read model lives in the cell: same database, the cell's read-model schema.
Projected rows and the watermark that produced them then share one failure
domain. A cell that moves takes its read models with it, and no rebuild
reaches past one cell.

- **Owner-scoped targets are the default for anything a customer reads.** The
  resolver names the target after the owner, for example
  ``.to((e) => ({ target: `${owner(e.stream)}:rm:tickets` }))``. Each owner
  gets a watermark of their own. That buys:
  - **Per-owner rebuild:** `app.reset({ stream: "^c7f3:rm:" })` replays one
    customer, not the cell. The `rm:` segment matters, because `^c7f3:`
    alone would also reset that owner's aggregate reaction targets and re-run
    their side effects.
  - **Fault isolation:** a projection that blocks on one owner's event blocks
    that owner's target only.
  - **Parallelism:** owners project in parallel leases instead of queueing
    behind one target.

  The cost is one subscription row per owner per projection, which the claim
  work set (#1449) keeps O(lease budget).
- **Cell-wide targets** (a static `.to("ops-metrics")`) are for operating the
  cell. They never hold anything a customer reads.
- **No projection reads across cells.** Platform-wide views (billing,
  analytics) come from an export: each cell's `app.query`, which
  default-denies sensitive fields, feeding a warehouse.
- **Read-model rows carry the source `stream`** (the projections guide
  already keys rows by it), so read models are fenced by the same grants as
  the log (§ Grants).

## Writes: admission and guards

### Admission and freeze (`owners` table)

With `cell` set, `seed()` creates
`<schema>.owners (owner text PRIMARY KEY, frozen_at timestamptz)`, the owners
admitted to the cell. `admit(owner)` inserts the row (or clears `frozen_at`),
and `freeze(owner)` sets `frozen_at = now()`.

Every statement that writes events checks it: `commit`, `truncate` (the close
path) and `restore`. The check is a primary-key probe inside the same
statement that takes the commit lock. An owner that is missing or frozen
inserts nothing, so the adapter refuses (§ Decisions, D2). Cell streams (no
delimiter) skip the check.

**Freeze is exact after a bounded settle, without per-commit locks.** A
statement reads the snapshot taken when it started. A commit that started
just before a freeze can still see the owner as admitted and land after it,
and no lock-free read can prevent that. What bounds it is `statement_timeout`.
Waiting on the commit lock counts toward the timeout, so every statement that
started before the freeze has finished or been cancelled within
`statement_timeout` of it, and every later one sees the freeze. So:

- `freeze` returns at once. New commits for the owner are refused from then
  on.
- `purge` and `relocate` refuse until `frozen_at + statement_timeout` has
  passed: the freeze has **settled**. This is offboarding and relocation
  latency (one minute at the 60 s default), never commit latency.
- `cell` requires a finite `statement_timeout`, so `statement_timeout: false`
  is refused. With an external `pool`, `seed()` reads `SHOW statement_timeout`
  from a pool client and refuses a pool without one.
- **Cost:** one primary-key probe per commit, inside the lock window. Ticket
  C1 measures it on the #1178 benchmark. A row lock (`FOR KEY SHARE`) would
  make freeze exact at once, at the price of a lock on a hot row per commit.
  It is the documented alternative if a zero-settle freeze is ever required
  (§ Decisions, D3).

**Reads are not admission-checked.** A misrouted `load` finds an empty stream
and the action's commit is then refused. Checking every read would cost a
round trip for no added safety.

**`forget_pii` is allowed on a frozen owner.** Erasure has to work during
offboarding, which is exactly when the owner is frozen.

### Commit guards

These are pure checks over the appends and their `meta`, run before the
statement, with no round trip:

| Guard | Refuses |
|---|---|
| **One owner per commit** | appends to streams of two different owners in one commit. Cell streams may join a commit with one owner. A `.loads` rule can't straddle owners. |
| **Causation stays home** | a commit whose `meta.causation.event.stream` belongs to a different owner than its appends. One owner's event can't make a reaction write into another owner's stream. |
| **Well-formed owner** | an empty owner segment (`:order-1`). |

**Cell streams are the only path between owners inside a cell.** An owner's
event may cause a write to a cell stream, and a cell stream's event may cause
a write to any owner. That is how fan-in (an ops roll-up) and fan-out (a
scheduler) work. It is also a channel across owners, so cell-stream reactions
deserve the review an integration point gets.

A refusal is the core's `NonRetryableError`, which an adapter can already
import from `types/`. Its message names the cell, the stream and the rule.
Inside a reaction it blocks the stream at once instead of spending retries,
since retrying can't change the outcome. On `app.do` it reaches the caller
(§ Decisions, D2). The pure guards are adapter-agnostic: act-pg
implements them first, and when act-sqlite follows they move to
`@rotorsoft/act/adapter` as `checkOwners(...)`, next to `checkAppends`.
Admission is adapter-specific, because it lives inside each adapter's write
transaction.

## Reads: grants and row-level security

RLS is enforced by Postgres no matter which code path runs the query. It
covers the paths the adapter never sees: support tools, analysts, a
per-customer inspector, a leaked read credential.

### The grants table

Access is data, not schema. With `cell.rls`, `seed()` creates one grants
table and **one** fixed policy per fenced table. Granting or revoking access
is a row, never a `CREATE POLICY`. Thousands of per-stream policies would
bloat the catalogue, and Postgres ORs every policy into every query.

```sql
CREATE TABLE use1_blue.stream_grants (
  grantee  name NOT NULL,                  -- a database role or group
  pattern  text CHECK ('' ~ pattern IS NOT NULL), -- regex, like StreamFilter.stream
  exact    text,                           -- like StreamFilter.stream_exact
  CHECK ((pattern IS NULL) <> (exact IS NULL))
);

-- Readers see only the grants that apply to them.
ALTER TABLE use1_blue.stream_grants ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_grants ON use1_blue.stream_grants
  USING (pg_has_role(current_user, grantee, 'MEMBER'));

-- One policy per fenced table: events, streams, and each read model.
ALTER TABLE use1_blue.events ENABLE ROW LEVEL SECURITY;
CREATE POLICY stream_fence ON use1_blue.events FOR SELECT USING (
  EXISTS (SELECT 1 FROM use1_blue.stream_grants g
          WHERE events.stream = g.exact OR events.stream ~ g.pattern));
```

- **A grant row has the shape of a `StreamFilter`**, so "who can read what" is
  written in Act's own vocabulary, at any granularity:
  - a whole owner: `^c7f3:`
  - one data subject: `^c7f3:cust-42:`
  - one case stream for a support engineer: an exact name
  - one kind of stream across owners, for an auditor role: `:invoice-`
- **Keyed on database roles, never on a session setting.** Anyone with SQL
  access can run `SET` on a session setting, so a setting is no boundary
  for people and tools. `pg_has_role` can't be spoofed: grant rows name roles
  or groups, and people log in as their members.
- **The grants table is fenced by its own policy.** Without it, a reader
  could list every grantee's patterns, and with them the cell's owner ids.
  With it, the subquery in each fence sees only the reader's own grants,
  which is exactly what the fence needs.
- **A bad pattern can't break readers.** The `CHECK` compiles each regex on
  insert, so an invalid pattern is refused instead of failing every reader's
  query. Patterns use Postgres regex (`~`), the dialect act-pg's
  `StreamFilter` already uses.
- **`grant(grantee, filter)` and `revoke(grantee, filter)`** on `PostgresStore`
  write and delete rows. `filter` is `stream` or `stream_exact`.

### Who is fenced

- **The Act's own role owns the tables, so RLS doesn't apply to it** (no
  `FORCE ROW LEVEL SECURITY` on the log). That's structural:
  - Correlate, claim and drain must see the whole cell. Any filtered view of
    the log, whether by owner or by pattern, would let a correlate pass find
    no gap and advance the cell-wide checkpoint past events it couldn't see.
    That is the silent skip #1178 exists to prevent.
  - The Act's writes are already fenced by admission and the guards, at no
    extra cost to the commit.
- **Reader roles** get `SELECT` on `events` and `streams` (fenced) and on
  their own grants. They get nothing on `owners` or the correlate checkpoint
  table, and no write privilege anywhere. `REVOKE ALL ... FROM PUBLIC` on the
  cell schema comes first.
- **Read models get two permissive policies**, OR'd together:
  - *the app backend role*: `owner = current_setting('act.owner', true)`. The
    trusted backend sets it per request transaction from the authenticated
    session, with `set_config(..., true)`. An unset value matches nothing, so
    reads fail closed. A session setting is acceptable here, and only here,
    because the backend is trusted code, not a person with SQL access.
  - *reader roles*: the same `stream_fence` as the log, against the row's
    `stream` column. A support engineer sees the same streams in the log and
    in the read models.

  The projection writer role owns the read-model tables, so projections write
  for any owner.

### What RLS doesn't fence, and what to do about it

- **NOTIFY payloads.** With `notify` on, every commit sends a payload with the
  stream name and its event names, and Postgres lets any connected user LISTEN
  on any channel. A reader on the primary sees the whole cell's traffic. Point
  reader roles at a **read replica**, where LISTEN isn't supported and which
  also takes analytical load off the primary. Or use `@rotorsoft/act-notify`
  (Redis) instead of Postgres NOTIFY.
- **Causation names.** A visible event's `meta.causation.event.stream` can name
  a stream outside the reader's grant. The guards keep causation inside one
  owner (or a cell stream), so this only arises for grants that cut across
  owners. Stream names are opaque by the naming rules, so the exposure is a
  name, not data.
- **Server logs.** `log_min_duration_statement` and similar settings can log
  statement parameters, which include stream names and payloads. Treat
  Postgres logs as cell data.
- **Cost.** A reader's narrow query (`stream = '…'`) uses the stream index,
  and the fence filters the few rows it returns, so it's cheap. A broad scan
  evaluates the regex per row against that reader's grants. That's fine for
  tools. A `text_pattern_ops` index on `stream` makes anchored patterns
  indexable, at a write cost on the hottest table, so measure first.

**One database role per cell** limits a credential's blast radius to one
cell. It also stops sharing one pool across cells on a host, which is a stated
trade-off.

## PII, forgetting and offboarding

Act's PII model carries over unchanged. Projection and reaction handlers
never see sensitive keys (`sensitive-data.md` § read path), so **read models
are PII-free by construction** unless a handler opts in with
`app.load(stream, { actor })`. Cells add three things.

### 1. Keys looked up from the stream (crypto-shredding)

`pii_encryption.keyProvider` returns **one** key per store. In a pooled cell,
that makes it impossible to shred one customer alone. `app.forget` nulls the
live column, but backups and WAL archives keep the encrypted PII, still
readable with the cell key, until they age out.

Proposal (breaking, 3.0): `Encryption.keyProvider` receives the stream and
may return `undefined`. There is one field, not a second `keyring` beside it.
A provider that ignores its argument still type-checks, and a single-key
store is a provider that returns the same key for every stream. The
behavioural break is caching: today `makeKeyResolver` calls the provider once
and caches the key for the store's lifetime. In 3.0 the adapter calls the
provider per row it encrypts or decrypts, so caching becomes explicit through
`cachedKeyring`, which replaces `makeKeyResolver`:

```ts no-check
new PostgresStore({
  schema: "use1_blue",
  cell: { name: "us-east/blue", delimiter: ":" },
  pii_encryption: {
    keyProvider: cachedKeyring(
      (id) => kms.dataKey(id), // Promise<Buffer | undefined>
      { by: (stream) => stream.split(":")[0], ttlMs: 60_000, maxSize: 10_000 }
    ),
  },
});
```

`by` maps a stream to a key id. The cache is keyed by that id, and `fetch`
receives it. Migration for a 2.x single-key store:
`keyProvider: cachedKeyring(() => key, { by: () => "default" })`, which calls
the old provider once per `ttlMs`.

- **The stream is the key identifier.** Every row already holds it, so the
  wire format needs no key id and there's no new column.
- **A missing key means shredded.** On read, the adapter sets `pii` to null
  when `keyProvider` returns `undefined`, and the core already reads a null `pii`
  as `[SHREDDED]`. On write, a missing key refuses the commit.
  **Deleting an owner's key forgets that owner everywhere at once:** live rows,
  replicas, backups, exports.
- **Granularity is the provider's choice.** One key per owner covers
  offboarding. One key per subject (`c7f3:cust-42`) gives subject erasure that
  also covers backups. Cell streams get whatever the provider returns for them.
- **Key storage is operator code** (envelope encryption, KMS-wrapped data
  keys). For residency, keys live in the cell's region, beside its data and
  backups. `cachedKeyring`'s `ttlMs` is the erasure
  horizon across processes: a process can still decrypt with a key for up to
  `ttlMs` after the key is deleted. State it in the erasure policy.

### 2. Erasing a data subject inside an owner

Recommended flow, durable instead of lifecycle-hooked:

1. Commit an erasure fact to the subject's stream (`SubjectErased`, with no
   sensitive fields).
2. Every projection holding anything derived from the subject reacts and
   scrubs its rows. Delivery is at-least-once and survives a crash. The
   in-process `forgotten` lifecycle event does not: it is lost if the process
   dies between the wipe and the cascade.
3. `app.forget(stream)` for each of the subject's streams, found with
   `app.query_streams({ stream: "^c7f3:cust-42:" })`, which already exists.
4. Delete the subject's key if subject keys are in use. Backups are covered.
   Otherwise the backup retention window is the erasure horizon, and has to be
   stated as policy.
5. Revoke any grants that name the subject's streams.

**What `forget` doesn't reach: facts, not prescriptions.**

- **The actor.** The actor an app passes to an action is stored as given in
  every event's `meta.causation.action` (`internal/event-sourcing.ts`), and
  `forget_pii` touches only the `pii` column. What the actor holds is the app
  designer's decision, through `ActorSchema` or a custom actor
  (`withActor`). An opaque id needs nothing more. An actor carrying an email
  puts that value outside `forget`'s reach, and the erasure runbook has to
  account for it. The framework has no opinion here, and this RFC proposes
  none.
- **Blocked-stream errors.** The `streams` table stores the error message of a
  blocked reaction. A message built from a payload can carry personal data,
  and `forget` doesn't clear it. Unblocking or resetting the stream does.

### 3. Offboarding an owner (all their data, not only PII)

Contracts usually require deleting *all* of a departing customer's data.

- **Silo:** `store.drop()` (which also drops the cell's `owners` and grants
  tables), plus dropping the read-model schema.
- **Pooled cell:** proposed `PostgresStore.purge(owner)`, an adapter method.
  In one transaction, it deletes every event, subscription row and grant row
  whose owner segment matches. It leaves no tombstone, and returns the purged
  stream names and counts.

Safety rules:

- **One owner per call.** Purge takes an owner id, never a pattern, and
  refuses an empty id or one containing the delimiter.
- **Frozen and settled first.** Purge refuses unless the owner is frozen and
  the freeze has settled (§ Admission), so no commit can race the delete. It
  deletes the owner's `owners` row last, in the same transaction.
- **No commit lock needed.** Deleting rows creates no visibility gap. A
  consumer past the deleted ids never sees them, and one before them skips
  them, which is the intent.
- **Dangling causation is reported.** Under the guards, only cell streams can
  hold a `meta.causation.event` pointing at the owner's events. Purge returns
  that count and doesn't refuse (§ Decisions, D1).

Outside the store: invalidate the cell cache for the returned streams, and
delete the owner's read-model rows. State-projection fold caches may hold the
purged streams in memory until restart. No new events arrive for them, so
they are never flushed again.

Full offboarding:

1. Mark the owner as leaving in the directory, so the router refuses.
2. `freeze(owner)`. From here the cell refuses every write.
3. `app.defer({ stream: "^c7f3:" }, …)` so in-flight reactions stop retrying.
4. Export, if the contract requires it.
5. `purge(owner)` once the freeze has settled. Its grants go with it.
6. Invalidate the cache; delete read-model rows.
7. Delete the owner's key, which covers backups.
8. Drop the directory entry.

## Relocation: moving an owner between cells

Act-level tools can't move an owner without side effects. The events imported
into the target cell get new ids above its correlate checkpoint, so every
reaction would run again, webhooks included. The adapter can avoid that,
because `subscribe` only inserts rows that don't exist yet (`Store.subscribe`:
"`subscribed` count of newly registered streams").

`relocate(owner, from, to, { replay })` (act-pg, a function over two cell
stores):

1. Requires the owner frozen and settled in `from`, and absent from `to`. No
   application write can land in either cell while it runs.
2. Copies the owner's events in id order into `to`, in one transaction
   holding `to`'s commit lock, like any other write. That keeps the target's
   id order equal to visibility order (#1178) while the target's other owners
   keep committing. It preserves `created` (the windowed close depends on
   it). It rewrites `meta.causation.event.id`
   through an old → new id map, as `restore` already does. Causation pointing
   at a cell stream in `from` has no counterpart in `to`, and is counted.
3. In the same transaction, before the target's correlate can see them,
   copies the owner's subscription rows with their state (priority, lane,
   source, blocked and error):
   - targets matching `replay` (the owner's read-model targets, `^c7f3:rm:`)
     start at -1, so their projections rebuild into the target cell's read
     models;
   - every other target starts at the highest new id, so side-effect reactions
     are treated as already done.
4. Copies the owner's grant rows.
5. `admit` in `to`, verify counts, then `purge` in `from`.
6. Flip the directory.

Then run the target cell's correlate. It resolves targets for the imported
events, and `subscribe` leaves the pre-created rows alone.

This is the most delicate piece in the RFC. It ships last, behind its own test
suite, which runs `relocate` against a live target cell with a concurrent
drain. It also gives single-owner point-in-time recovery: restore the cell
from backup somewhere else, then relocate the owner from there.

## Operations

| Concern | With cells |
|---|---|
| **Connections** | `pool` option: cells on one host share one `pg.Pool`; tables are schema-qualified, so sharing is safe. LISTEN: one listen client per host can multiplex every cell's channel, or use `@rotorsoft/act-notify` (Redis). Total ≈ processes × host pools × `max`. |
| **Database objects** | About 17 per cell (the log's tables and indexes, `owners`, grants) plus read models. At 16 cells this is negligible at any owner count. |
| **Worker topology** | First, every process hosts every cell (a small cell count keeps this cheap). Later, pin cells to deployments and route requests by cell name. |
| **Deploys** | `seed()` per cell at boot; it creates `owners`, grants and policies idempotently. With pinned cells, canary a release on one cell, so a bad release hurts one cell. The same-registry rule holds within a cell, as today. |
| **Onboarding** | Place by catalogue policy, then `admit(owner)` in the chosen cell, then write the directory entry, then `grant` support roles if needed. A crash between steps leaves an admitted owner with no route, which is harmless and retryable. |
| **Noisy neighbours** | Bounded to one cell's share of traffic. Inside a cell, `app.prioritize({ stream: "^c7f3:" }, n)` and `app.defer` already take an owner prefix. Lanes are per reaction, not per owner, so the fix for a persistently heavy owner is placement: a lighter cell or a silo. |
| **Capacity signals** | Per cell: commits/s against the lock ceiling, drain lag, events-table size, admitted owners (`owners` count). A hot cell gets weight 0 first, then relocates its heaviest owners. |
| **Close the books** | `.autocloses` and windowed close run per cell Act, unchanged; the close path is admission-checked. |
| **Observability** | `log().child({ cell: name })`, `instrument(app)` per cell with a `cell` label, one inspector per cell (read-only support runs as a reader role). Dashboards loop over cells, not owners. |
| **Cache** | Per-cell `InMemoryCache`, or a shared cache namespaced by cell name. |
| **Backups / restore** | Per host. `app.restore` on a pooled cell replaces **every** owner's history, so it is for whole-cell disaster recovery only; restore leaves `owners` and grants untouched. Single-owner recovery goes through `relocate` (above). |
| **Data residency** | A cell, its replicas, its backups and its keys live in one region, and placement policy puts EU owners in EU cells. Residency comes from placement, with no feature behind it. |
| **SQLite** | A cell is a file. Same options, guards, admission and key provider, but no RLS (SQLite has no roles), so read fencing is the app's. A file per owner is cheaper than a schema per owner, but still costs one Act per owner. |

## Public surface added

Nothing in `@rotorsoft/act` until ticket C10, which adds one pure function to
the `/adapter` subpath.

**`@rotorsoft/act-pg`** (additive)

1. `PostgresStore` option **`pool?: pg.Pool`**. The store uses the pool and
   doesn't end it on `dispose`. Refused together with connection fields
   (`host`, `max`, …).
2. `PostgresStore` option **`cell?: { name?: string; delimiter: string; rls?: boolean }`**,
   parsed in `PostgresOptionsSchema`. It requires a finite
   `statement_timeout`. It turns on the `owners` table, admission and the
   guards. `rls` adds the grants table, the fence policies and the reader
   privileges at `seed()`.
3. Methods **`admit(owner: string)`**, **`freeze(owner: string)`** and
   **`purge(owner: string): Promise<PurgeResult>`**, with
   `PurgeResult = { streams: string[]; events: number; dangling: number }`.
   Available only with `cell` set.
4. Methods **`grant(grantee: string, filter: Pick<StreamFilter, "stream" | "stream_exact">)`**
   and **`revoke(...)`** (same signature). Available only with `cell.rls`.
5. Function **`relocate(owner: string, from: PostgresStore, to: PostgresStore, options: { replay: StreamFilter }): Promise<RelocateResult>`**,
   with `RelocateResult = { events: number; streams: number; replayed: string[]; dangling: number; shared_targets: string[] }`.
   `shared_targets` lists the cell-wide targets in `to` that will see the
   imported events (D4).

**`@rotorsoft/act-crypto`**

6. **`Encryption.keyProvider`** becomes
   `(stream: string) => Buffer | undefined | Promise<Buffer | undefined>`,
   called per row. **Breaking in behaviour, not in type:** no more implicit
   one-time caching.
7. New export **`cachedKeyring(fetch: (id: string) => Buffer | undefined | Promise<Buffer | undefined>, options: { by: (stream: string) => string; ttlMs: number; maxSize: number })`**.
   `makeKeyResolver` is removed outright, with no deprecation period, in the
   same pull request that moves act-pg and act-sqlite to per-row keys (C6),
   since both import it today.

**`@rotorsoft/act-sqlite`**: `cell` (without `rls`), admission, the guards,
`admit`/`freeze`/`purge`, `relocate` between two `SqliteStore`s, and the
per-stream `keyProvider`. Same names and semantics. Its admission bound is
the writer lock: SQLite serializes writers, so a freeze settles as soon as it
commits.

**`@rotorsoft/act/adapter`** (C10): **`checkOwners(appends, delimiter)`**,
the pure guards (one owner per commit, causation stays home, well-formed
owner), shared by both adapters.

**Not proposed:** a cells orchestration package. The catalogue, router and
build loop are about 60 lines over the shared-builder pattern and belong in
`recipes/scaling/cells/` until two apps have written them the same way.

## Alternatives considered

- **Do nothing; document schema-per-owner.** That's the status quo, and it
  breaks down at thousands of owners. It remains the silo tier.
- **Cells in the core** (`ActOptions.owns`, `IAct.purge`, a `purged` event, a
  `Store.purge` port method, from an earlier draft). Rejected. Every one of
  those is storage policy, which the adapter can enforce with data it already
  has.
- **A first-class tenant concept** (an owner column, a tenant on the actor,
  `ActOptions.tenant`). Rejected. The stream already partitions, a column
  would need indexes and changes in every adapter, and the framework would
  encode one app's idea of "customer".
- **Numbered cells** (`cell_00…cell_15`, owner → `hash % N`). Rejected. A
  formula rehashes owners whenever N changes and can't express region or
  tier. Named cells plus a directory can.
- **An `admits(owner)` callback for admission** (an earlier draft). Rejected.
  It reads a process-local view of the directory, so a freeze takes effect
  only once every process notices, and nothing bounds that.
- **A row lock per commit for an instant freeze** (`FOR KEY SHARE` on the
  owner row). It works, but it puts a lock on a hot row into every commit to
  save a one-minute wait in offboarding and relocation. Kept as the
  documented alternative (D3).
- **A second `keyring` field beside `keyProvider`.** Rejected for 3.0: two
  ways to configure one thing. A provider that ignores the stream already
  covers the single-key case.
- **An arbitrary `owner(stream)` function instead of a delimiter.** More
  flexible, but SQL can't evaluate it, so admission, purge and relocation
  would each need their own encoding.
- **Owner-keyed RLS on the log** (`split_part(stream, …) =
  current_setting('act.owner')`, an earlier draft). Rejected twice over: a
  session setting is spoofable by anyone with SQL access, and owner-only
  granularity can't express a subject, a case or an auditor.
- **One RLS policy per stream or grant.** Rejected for catalogue bloat and
  planner cost. One policy over a grants table scales by rows.
- **RLS on the Act's own connections.** Rejected for the watermark hazard
  (§ Who is fenced).
- **A commit lock per owner inside one table** (`hashtext(owner)`). Rejected:
  correlate and every watermark read across the whole table, so visibility
  per owner brings back the gap problem #1178 closed.
- **A routing `Store`** fanning one Act out to N schemas. Rejected. One
  `Store` promises one id space and one `claim`/`correlate` surface.
- **HASH partitioning on `stream`.** It keeps the lock, the shared drain and
  the total order, and adds MergeAppend. It isolates nothing.
- **A projection cascade on the `forgotten` lifecycle event** (today's guide).
  Kept as a hook. The durable erasure fact is preferred.
- **Distributed Postgres or multi-region writes.** Out of scope (Gate 5,
  `recipes/scaling/README.md`).

## Stability / charter impact

- **Core (`@rotorsoft/act`):** no builder, `IAct`, port, lifecycle or type
  change. `checkOwners` on `/adapter` is additive (C10).
- **Additive:** every act-pg item, `cachedKeyring`, and act-sqlite's `cell`.
  Without `cell`, `pool` or a per-stream provider, a store behaves as in 2.x
  and creates no new tables.
- **Breaking (3.0), one cause:** the per-row `keyProvider` and the removal of
  `makeKeyResolver`, outright and with no deprecation period: Act has few
  users, so a deprecation cycle buys little. That affects act-crypto, act-pg
  and act-sqlite, each with a `BREAKING CHANGE:` footer. Migration is one line:
  `keyProvider: cachedKeyring(() => key, { by: () => "default" })`. It goes
  in `docs/docs/guides/migrating-to-3.x.md` beside the RFC 2411 alias
  removals, which this epic can release with.
- **TCK:** no port changes. The PII-encryption TCK (#2668) gains the
  per-stream cases: a missing key reads as `[SHREDDED]`, and a write with a
  missing key is refused.
- **Snapshot:** `pnpm check:stability` shows the new act-pg and act-crypto
  declarations, and the removal of `makeKeyResolver`.

## Decisions

The open questions of earlier drafts, each resolved with a default. A ticket
can reopen one only with evidence.

| # | Question | Decision |
|---|---|---|
| D1 | Dangling causation after purge or relocate | Report it and don't refuse. Under the guards it can only come from cell streams. C8 adds a test that `restore` and the inspector's transfer tolerate a `meta.causation.event.id` with no source row, and fixes them if they don't. |
| D2 | What a refusal throws | The core's `NonRetryableError` (in `types/`, already importable by adapters). A reaction's stream blocks at once, and `app.do` reaches the caller. No new error class. |
| D3 | How freeze becomes exact | Bounded settle: a primary-key probe per commit, and purge/relocate wait `statement_timeout` after the freeze. A `FOR KEY SHARE` row lock is the alternative only if a zero-settle freeze becomes a requirement. C1 measures the probe and must show ≤ 5% loss on the #1178 concurrent scenario. |
| D4 | Cell-wide targets during relocation | They see the imported events as new. Cell-wide reactions must tolerate a relocation (be idempotent per event id), and `RelocateResult.shared_targets` names them so the operator can check. |
| D5 | Patterns for purge and relocate | No. 3.0 takes exactly one owner. Patterns stay for grants and the existing `StreamFilter` operations. |
| D6 | Rotating one owner's key | A recipe script, not a feature: freeze, settle, re-encrypt the owner's `pii` rows reading with the old key and writing with the new one, swap the key, admit. No key version in the wire format. |
| D7 | Default cell count | Start with 8–16 named cells. C11 publishes a 1 / 4 / 16-cell benchmark to back or change that advice. |

## Epic: 3.0 cells

Each ticket is one PR. It ships with 100% coverage, the
behavior-contract rows it introduces, the docs it changes, and
`/release-check`. Labels follow the repo's `type:`, `area:`, `risk:` and
`complexity:` sets.

| # | Ticket (conventional title) | Depends on | Labels |
|---|---|---|---|
| C0 (#2854) | `docs(recipes): cells recipe and multi-owner doc fixes` | — | type:docs, area:database, risk:low |
| C1 (#2855) | `perf(act-pg): measure the admission probe on the commit path` | — | type:test, area:performance, risk:high |
| C2 (#2856) | `feat(act-pg): share one pool across stores` | — | type:feature, area:database, complexity:low |
| C3 (#2857) | `feat(act-pg): one LISTEN client per pool for every store's channel` | C2 | type:feature, area:workers, complexity:medium |
| C4 (#2858) | `feat(act-pg): cells with admission, freeze and commit guards` | C1 | type:feature, area:database, risk:high, complexity:high |
| C5 (#2859) | `feat(act-crypto): per-stream key provider and cachedKeyring` (additive) | — | type:feature, area:shared, complexity:medium |
| C6 (#2860) | `feat(act-pg)!, feat(act-sqlite)!, feat(act-crypto)!: keys per row, remove makeKeyResolver` | C5 | type:feature, area:database, risk:medium |
| C7 (#2861) | `feat(act-pg): stream grants and row-level security for readers` | C4 | type:feature, area:database, risk:high, complexity:high |
| C8 (#2862) | `feat(act-pg): purge a frozen owner` | C4 (C7 for grant rows) | type:feature, area:database, risk:high |
| C9 (#2863) | `feat(act-pg): relocate an owner between cells` | C4, C8 | type:feature, area:database, risk:high, complexity:high |
| C10 (#2864) | `feat(act-sqlite): cells parity` + `feat(act): checkOwners on the adapter subpath` | C4, C6, C8, C9 | type:feature, area:database, complexity:high |
| C11 (#2865) | `docs: migrating to 3.x, cells benchmark and runbooks` | all | type:docs, area:performance |

```
C0 ─────────────────────────────────────────────────────────────► C11
C1 ─► C4 ─┬─► C7 ─┐
          ├─► C8 ─┴─► C9 ─┐
C2 ─► C3  │               ├─► C10 ─► C11
C5 ─► C6 ─┴───────────────┘
```

**Acceptance criteria per ticket**

- **C0:** `recipes/scaling/cells/` holds:
  - the named catalogue and weighted rendezvous placement;
  - the directory and the shared-builder loop;
  - the read-model RLS SQL (backend and reader policies);
  - onboarding and offboarding runbooks marked by the phase that enables
    each step;
  - a runnable two-cell example (InMemory, plus a Postgres variant).

  It fixes `production-checklist.md` § `schema` and `table`, the act-pg README
  multi-tenant note, `extension-points.md` and the split-stores recipe. In
  `sensitive-data.md` it adds the actor stored as given in `meta`,
  blocked-stream errors and the durable erasure cascade. No package changes.
- **C1:** extends `scripts/commit-lock.ts` with an owner-probe arm (1 hot
  owner; 10 and 100 owners × 10 workers). It records commits/s and p99 in
  `libs/act-pg/PERFORMANCE.md`, and proves D3's ≤ 5% bound or reopens D3
  with numbers.
- **C2:** two stores with different schemas on one pool pass the store TCK,
  `dispose` leaves the pool open, connection fields beside `pool` are
  refused, and the README sizing rule covers shared pools.
- **C3:** one LISTEN client serves N stores on a pool, each store receives
  only its own channel, reconnect backoff is shared, and the existing notify
  tests pass per store.
- **C4:**
  - `seed()` creates `owners` idempotently.
  - Admission refuses on `commit`, `truncate` and `restore`.
  - Each guard refuses with `NonRetryableError`, and a refused reaction blocks
    its stream in a drain test.
  - `forget_pii` works on a frozen owner.
  - A fault-injection test starts a commit, freezes, and asserts the commit
    lands only inside the settle window and every later one is refused.
  - `statement_timeout: false` with `cell` is refused, and so is an external
    pool without a timeout.
  - The behavior-contract rows are added.
- **C5:** `cachedKeyring` with `by`/`ttlMs`/`maxSize`, a provider called per
  stream, `undefined` returned through, and the README and
  `pii-encryption-at-rest.md` updated. No deprecation of `makeKeyResolver`:
  C6 removes it.
- **C6:**
  - act-pg and act-sqlite call the provider per row.
  - A missing key reads as `[SHREDDED]` and refuses writes.
  - The PII-encryption TCK has the new cases.
  - `makeKeyResolver` is removed outright in the same pull request (no
    deprecation period), with `BREAKING CHANGE:` footers and a
    migration-guide entry.
  - A bench shows decryption overhead with `cachedKeyring` against 2.x.
- **C7:**
  - `seed()` with `rls` creates the grants table, the policies and the reader
    privileges idempotently.
  - Integration tests with two reader roles: each sees only its granted
    streams in `events`, `streams` and a sample read model, and only its own
    grant rows.
  - An invalid regex is refused at insert.
  - The Act's role still correlates and drains the whole cell.
  - The docs cover replicas for readers, the NOTIFY caveat and server logs.
- **C8:**
  - Refuses an admitted or unsettled owner.
  - Deletes events, subscription rows, grants and the `owners` row, leaving
    no tombstone.
  - Reports the dangling count.
  - A concurrent drain on the cell never regresses a watermark.
  - D1's restore/transfer test is in place.
- **C9:**
  - A live target cell with a concurrent drain and other owners committing.
  - A webhook-style reaction spy records zero re-runs.
  - `replay` targets rebuild the owner's read model in the target.
  - Causation is remapped, the target's commit lock is held, and counts are
    verified.
  - A failure at any step leaves the target without the owner and the source
    untouched.
  - The single-owner point-in-time recovery runbook is added.
- **C10:** act-sqlite passes the same cell suites (no RLS), and its freeze
  settles when the writer lock is released. `checkOwners` moves to
  `@rotorsoft/act/adapter` and both adapters use it.
- **C11:** `migrating-to-3.x.md` has a cells section and the crypto migration.
  The 1 / 4 / 16-cell benchmark is published in `recipes/PERFORMANCE.md`. The
  runbooks are final. The RFC's tickets are all closed.

## Open questions

1. **Should `InMemoryStore` accept `cell`?** Apps test against InMemory, so
   their tests never exercise the guards they will meet in production. Once
   `checkOwners` is on `/adapter` (C10), InMemory could take an optional
   `cell` and run the same checks. That is an additive core change, and the
   one place the core might reasonably grow from this RFC. Proposed: decide
   during C10.
