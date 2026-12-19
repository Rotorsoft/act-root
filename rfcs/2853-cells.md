# RFC 2853: cells, many owners on a few named stores

- **Issue:** #2853
- **Author:** vtrtorres; revised 2026-12-19 with the owner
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
   customers ──► directory: owner → cell
                     │
   app machines      │      any number; each serves the cells in its CELLS
   ┌────────┐ ┌──────┴─┐ ┌────────┐
   │ us1 us2│ │ us1 us2│ │ eu1    │
   └───┬────┘ └───┬────┘ └───┬────┘
       ▼          ▼          ▼
     cell us1   cell us2   cell eu1     each: events, subscriptions,
                                        read models, backups
```

- **Owner.** The text before the first `:` of a stream name. In
  `c7f3:invoice-12` the owner is `c7f3`. A stream without `:` belongs to the
  cell. Act gains no tenant concept: the owner is part of the name.
- **Cell.** One store, one cache and one Act, built from the same builder with
  `ActOptions.scoped`. Cells share nothing.
- **Directory.** The app's own table, `owner → cell`. It is read on each
  request, so it has no stale copies.

### One name everywhere

A cell has one short name: lowercase letters and digits, such as `us1`, `us2`
or `eu1`. The same name is its schema, its `CELLS` entry, its `cell` metric
label, its log field and its backup folder. The pattern is
`^[a-z][a-z0-9]{0,15}$`, so it is valid in all of them without a mapping.

The cell's name never appears in a stream name, so moving an owner renames
nothing. An owner id is opaque (never a name or an email): stream names can't
be forgotten.

## Elastic deployment

Cells hold the data, machines hold none, so each side grows alone.

| You need | You do |
|---|---|
| More request or reaction capacity | Add machines with the same `CELLS`. They share the work through leases, as today |
| To split the app physically | Give groups of machines different `CELLS`, and route each request by the directory |
| Web and background work apart | Web machines build with `drain: false`; workers drain the same cells |
| Room for more customers | Add a cell and place new owners there |
| To relieve a busy cell | Move owners to another cell |
| A careful release | Upgrade the group that serves one cell first |

A machine keeps only caches, which catch up from the log. Adding or stopping
one needs no change in a cell. Two rules apply:

- **Connections.** They add up as machines × cells served × pool size. Cells in
  the same database share one pool (#2856). Cells in different databases can't,
  so groups keep the number down.
- **Wakeups between machines.** With `notify`, each machine holds one LISTEN
  connection per cell. With `@rotorsoft/act-notify`, all of a machine's cells
  share one Redis client, **with a channel per cell**. On one shared channel,
  every cell is told about every other cell's streams.

## Where projections go

- A static target (`.to("list")`, or a projection's own) is one per cell. Its
  handler reads `store()` to know which cell it is in, and writes that cell's
  read models. Rows carry the stream name, so every read filters by owner.
- A target per owner must name its source:
  `{ target: "c7f3:list", source: "^c7f3:" }`. Without one, the target reads
  only the first stream that reached it, and the others are never delivered.

## Writes: which owners a cell accepts

`cell: "us1"` on `PostgresStore` turns on one table, `<table>_owners`, and
these rules for `commit`, `truncate` and `restore`:

1. The stream's owner must be admitted and not frozen.
2. One commit writes to one owner. Streams of the cell may join it.
3. An event of one owner can't cause a write to another owner.

The directory can be wrong. These rules make a routing bug an error instead of
one customer's history in two cells.

**The check is exact.** It runs after the commit lock is held and takes a new
snapshot: a small `VOLATILE` function inside the commit's one statement, or a
statement of its own inside `truncate` and `restore`. `freeze` takes the same
lock. So when `freeze` returns, every earlier commit has landed and every later
one is refused. There is no settle time and no rule about `statement_timeout`.

Measured on Postgres (:5431), a commit waiting while the owner is frozen:

| Check | Result | Commits/s, 10 workers (median of 3) |
|---|---|---|
| None | | 6,212 |
| In the commit's snapshot | **lands after the freeze** | 6,221 |
| `FOR KEY SHARE` | **lands after the freeze** | not measured |
| `FOR SHARE` | refused | 6,002 |
| Function under the lock (chosen) | refused | 6,090 |

**What a refusal throws.** Rule 1 for an unknown owner, rule 2 and rule 3 can't
succeed later, so they throw `NonRetryableError` and a reaction blocks at once.
A frozen owner is temporary, so it throws a plain `StoreError`, and a reaction
retries with its backoff.

**A freeze pauses the owner's reactions.** `claim` skips the targets of a frozen
owner, so no retry is spent. Holding their leases, as first planned, would miss
a lease given back later, a new target, and an `unblock`. `admit` announces the
events that waited through `notify`, which wakes every machine. `relocate` and
`purge` refuse while a worker still holds one of the owner's leases, and the
caller tries again. `forget` works on a frozen owner.

**Reads.** An index on `(split_part(stream, ':', 1), id)` serves queries for
one owner, when the pattern starts with `^<owner>:` and has no `|`. On 600,000
events, one owner's 200 events took 87 ms before and 7 to 10 ms after. Commits
were 1 to 2% slower.

## Moving an owner

Every step can be repeated, and nothing is deleted until the end.

1. Mark the owner as moving in the directory. Requests for it are refused.
2. `await relocate(owner, from, to)`. It freezes the owner in `from` and copies
   it to `to` in one transaction, where it arrives frozen. A repeated call
   replaces a frozen copy. An owner already active in `to` is refused.
3. `await to.admit(owner)`, and point the directory at `to`.
4. `await from.purge(owner)` once you are satisfied.

To undo before step 3: `to.purge(owner)`, then `from.admit(owner)`.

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

**Coming back to a cell.** A machine may still cache the owner's old state, and
today it folds the returned stream on top of it. #2867 fixes that in the core's
load, with no new surface.

**Recovering one owner.** Restore the cell's backup as a separate store, then
relocate the owner from it. Purge the damaged copy first.

## Erasing an owner

`freeze(owner)`, export if required, then `purge(owner)`. Purge deletes the
owner's events, subscriptions and admission row in one transaction. It doesn't
take the commit lock, since the freeze already keeps the owner's writes out, so
a large purge doesn't hold up the cell. The app deletes its read-model rows and
files afterwards.

Backups keep what they have until they expire. A key per owner closes that gap:

```ts no-check
pii_encryption: {
  algorithm: "aes-256-gcm",
  keyId: (stream) => stream.split(":")[0],
  keyProvider: (id) => kms.dataKey(id), // undefined once deleted
  keyTtlMs: 60_000,
}
```

Deleting the key makes the owner's PII unreadable everywhere, backups included,
within `keyTtlMs`. It then reads as `[SHREDDED]`, and a write that needs the key
is refused. Without `keyId`, encryption works as in 2.x today: one key, asked
for once.

**Exporting one owner needs nothing new.** Pass `app.restore` a source that adds
`stream: "^c7f3:"` to each query, and `stream_rename` to drop the prefix. It
renames causes too. Tested.

## Operating cells

| Question | Answer |
|---|---|
| Is a cell healthy? | `instrument(app, { labels: { cell } })` (#2868): blocked streams, errors and commits per cell |
| Who lives in it? | `store.owners()`, checked against the directory |
| What is it doing? | The inspector, opened on the cell's schema; logs through `log().child({ cell })` |
| Is an owner too busy? | `prioritize` or `defer` with `stream: "^c7f3:"`; then move it |
| Can support read one customer? | A read-only Postgres role with row-level security, as SQL in the recipe |

## Public surface added

**`@rotorsoft/act-pg`**
- `PostgresStore` option `cell?: string`. `schema` defaults to it.
- `PostgresStore` option `pool?: pg.Pool`. Refused beside connection fields;
  `dispose` leaves it open.
- `PostgresStore` methods, refused without `cell`:
  - `admit(owner: string): Promise<void>`
  - `freeze(owner: string): Promise<void>`
  - `purge(owner: string): Promise<PurgeResult>`, with
    `PurgeResult = { events: number; streams: string[] }`
  - `owners(): Promise<CellOwner[]>`, with
    `CellOwner = { owner: string; frozen_at?: Date }`
- `relocate(owner: string, from: PostgresStore, to: PostgresStore): Promise<RelocateResult>`,
  with `RelocateResult = { events: number; subscriptions: number; shared_targets: string[] }`

**`@rotorsoft/act-crypto`** (used by act-pg and act-sqlite)
- `Encryption` also accepts `{ algorithm, keyId, keyProvider, keyTtlMs? }`. The
  current shape and `makeKeyResolver` stay as they are.
- `makeKeyring(encryption): (stream: string) => Promise<Buffer | undefined>`

**`@rotorsoft/act-otel`**
- `InstrumentOptions.labels?: Record<string, string>`

**`@rotorsoft/act`**: none. One internal fix (#2867).

## Alternatives considered

- **Do nothing.** A store per customer stays right for a few large ones: it is a
  cell with one owner.
- **Trust the directory, with no check in the store.** Less code, but a routing
  bug would split a customer's history without an error.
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
- **One LISTEN client shared by many stores** (first draft). `act-notify`
  already gives one connection per machine.
- **Cells in act-sqlite** (first draft). Many machines can't share a SQLite
  file, so it has no elastic deployment. A file per owner already works.
- **A tenant column, or a tenant in the core.** The stream name already says it,
  and every adapter would need the change.
- **A cells package** with the directory and routing. It is about 60 lines and
  depends on the app's framework and database. The recipe has it until two apps
  have written the same code.

## Stability / charter impact

All additive, released as minors. No port method changes, so the Store TCK
doesn't change. The PII-encryption TCK gains the cases for `keyId`, for both
adapters. A store without `cell` creates no new table, function or index.

**Postgres first, the port later.** The owner methods are implemented in act-pg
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
| 2 | #2858 `cell`: admit, freeze, owners and the commit rules | |
| 2 | #2859 a PII key per owner | |
| 3 | #2855 index events by owner | #2858 |
| 3 | #2862 purge an owner | #2858 |
| 3 | #2861 read-only access to some owners (SQL in the recipe) | #2854 |
| 4 | #2863 relocate an owner | #2858, #2862, #2867 |
| 5 | #2865 prove it: machines added and removed under load | all |

## Open questions

None block the first tickets. #2865 measures how many owners fit in a cell;
until then the recipe gives no number.
