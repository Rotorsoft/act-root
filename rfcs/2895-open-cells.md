# RFC 2895: `cells`, opening several cells with the app's own rule

- **Issue:** #2895
- **Author:** Roger Torres
- **Created:** 2026-12-19, revised 2026-12-20
- **Extends:** [RFC 2853](2853-cells.md)

## Motivation

A cell is one Postgres schema with a full app in it: events, read models and
many customers (tenants). act-pg runs one cell. An app with several writes the
rest by hand, and the cells recipe and Konsult now hold the same code: open a
store and an app per cell, count the tenants, pick a cell, close everything.

Two parts are easy to get wrong. Two sign-ups at once can both take the last
place in a cell. And an operator changes the list of cells over time, so a
restart must never lose or break the ones that were there.

`act.tenants` also says too little to run a service from: an operator can't tell
when a customer came, or who they are.

act-pg should own this. The app keeps the decisions: which cells there are,
where a new tenant goes and what it is called. Its tables are its own too.

## The design

```ts no-check
import { cells } from "@rotorsoft/act-pg";

const saas = await cells({
  pool,
  names: ["cell1", "cell2", "cell3"],
  build: (options) => builder.build(options), // one app per cell
  place: inChunksOf(100), // optional: the app's rule for new tenants
});

await saas.add("acme", { terms: "2026-12" }); // gives a new tenant a cell, and returns its home
await saas.locate("acme"); // { tenant, cell, frozen_at? }
saas.open.get("cell1"); // { app, store }, or undefined: not up on this server
await saas.list(); // every cell: { cell, tenants, frozen, up }
await saas.close();
```

- **`cells`** seeds and opens each name, as an app does by hand today.
- **`add`** takes one lock for the whole database, so servers take turns. In one
  transaction it looks the tenant up, counts, asks `place` and saves. A tenant
  that has a cell keeps it, and stays frozen if it was. When `place` throws, or
  names a cell that isn't up, nothing is saved.
- **Names are the app's.** It decides what a tenant is called and that no two
  customers get the same name, with a unique column beside its users, for example.
  `add` can't tell a repeated sign-up from a second customer with the same name:
  both get the first one's home. `locate` says whether a name is in use. A frozen
  tenant's name still is. A purged one's is free, as its events are gone too.
- **`place`** gets the cells that are up, each with its `tenants` and how many of
  those are `frozen`, in the order of `names`. The default picks the fewest
  tenants. A rule with a limit should count the frozen ones: they may come back.
  It is synchronous, so nothing slow can hold the lock.
- **`cell()`** returns the name of the cell whose app is running, for a projection
  that writes to its tables. Both apps cast `store()` to get it today.

### The list is the only switch

A cell is **up** on a server when its name is in `names`, and **down** when it
isn't. Nothing else is stored, so there is no second place to look. Its tenants
and data stay in Postgres either way: **act-pg never drops a cell or moves a
tenant because the list changed.** A cell that is missing at a restart is one the
operator wants down, so the server starts and only warns.

| The operator | What happens |
|---|---|
| Restarts with the same list | Nothing changes |
| Adds a cell | It is created, and `place` may choose it. Nobody moves |
| Takes a cell out | It is down. Its tenants stay, can't work, and get a 503. Its reactions wait. The start logs a warning with the cell and its number of tenants |
| Puts it back | It goes on where it stopped, and runs the reactions that waited |
| Changes the order, or the rule | Only new tenants notice |
| Renames a cell | act sees a new, empty cell and the old one down, with the warning. Put the old name back |
| Wants no more sign-ups in a cell | Leaves it up, and has `place` skip it |
| Splits the app into groups | Each group has its own list. Counts and the lock cover the database, so limits hold |
| Runs different apps in one database | Each lists its own cells, with names of their own. A tenant belongs to one app, as they share `act.tenants` |
| Retires a cell | Moves its tenants with `relocate`, checks that `list` shows 0, takes it out, and drops its schema |

While servers restart one by one, old and new lists run side by side. A tenant
can be in a cell this server doesn't have. So an app answers **503 when `locate`
finds a home that isn't in `open`**, and treats a tenant as new only when
`locate` finds nothing.

Freezing every tenant is not a way to take a cell down: putting it back would
also thaw those who were frozen for another reason.

## Migrations belong to the app

act-pg creates and updates act's own tables, in `seed`, as today. It knows
nothing about the app's tables or the tool that migrates them. It only protects
what it finds: every table of the cell with a `tenant` column.

The app has one set of migrations and applies it to each cell. This is the hard
part, and one rule covers every change, to the list or to the code:

> **Edit the list, migrate, restart.**

**Migrate is a step of the deploy, before any server starts.** With Drizzle:

```ts no-check
// scripts/migrate.ts
for (const cell of CELLS) await migrateCell(cell);
```

Each cell keeps its own record of what it ran, in its own schema. So a new cell
runs everything, one that was down runs what it missed, and the rest run nothing.

**The server opens only the cells that are ready:**

```ts no-check
const saas = await cells({ pool, names: await ready(CELLS), build, place });
```

`ready` is the app's. It keeps the cells whose newest migration is at least the
newest one in this build. A cell that missed a migration is then simply down: the
others work, and the log says which one waits. No part of this is in act-pg.

| What goes wrong | What happens |
|---|---|
| A migration fails in the second cell | The step stops and no server restarts. The old ones go on serving every cell. Fix it and run it again: the first cell is skipped |
| Someone restarts without migrating | `ready` leaves out the cells that are behind. Migrate and restart |
| No cell is ready | `cells` refuses an empty list, so the server doesn't start |
| The release is rolled back | The tables are newer than the code, which `ready` accepts |
| Two servers start together | Nothing: servers don't migrate |

Two things are the app's to respect, with one database or with many cells:

- **A migration must leave the running version working.** Old servers use the new
  tables until they restart, and after a rollback. Add first, and remove in a
  later release.
- **A read model can be rebuilt instead of converted.** Add the column, deploy, then
  call `app.reset(["clients_view"])` one cell at a time.

### What we tried

A throwaway prototype of this API ran on Postgres with real Drizzle migrations:

- Two servers took 60 sign-ups at once, with a limit of 10 for each of 3 cells.
  Every cell ended with exactly 10.
- A migration failed in the second cell. The old code went on writing to the first
  cell, already migrated, and to the second.
- A cell with waiting reactions went down, missed a migration, was migrated and
  came back. It ran what had waited, with the new column filled in.
- A rule that named an unknown cell was refused, and nothing was saved.
- Two Drizzle runs at once on a new cell: one of them failed in 20 of 20 tries. This
  is why servers shouldn't migrate when they start.

## Public surface added

All in `@rotorsoft/act-pg`:

- **`cells(options): Promise<Cells<A>>`**, with `add`, `locate`, `list`, `open` and
  `close`.
- **`cell(): string`**. Throws outside a cell's app.
- **`CellsOptions<A>`**:
  - `pool`: the caller's, as with `PostgresStore`. `close` leaves it open
  - `names`: at least one
  - `build(options, cell)`: receives the `scoped` store and cache. What it returns
    must have `shutdown()`, and `settle()`, which runs the reactions that waited
  - `place?(cells): string`
  - `store?`: options for every store, such as `notify` or `pii_encryption`
- **`CellStatus`**: `{ cell, tenants, frozen, up }`.
- **`CellTenant`** gains `created_at?` and `details?`, saved by
  `add(tenant, details?)` in two new columns of `act.tenants`. `tenants` and
  `locate` return them.

**`created_at`** is when the tenant first got a cell, and a move keeps it. For the
tenants already there, `seed` takes the date of their first event, if they have one.

**`details`** is any JSON object of the app's: where they signed up, the terms they
accepted. act stores it and never reads it.

- It is for facts known at sign-up. What changes later, such as a plan, belongs in
  the tenant's events, or the two will disagree.
- It is written once. A repeated `add` changes nothing, and no method edits it.
- `purge` deletes it with the tenant. A frozen tenant keeps it, so keep personal data,
  such as names and emails, with the app's users instead. act doesn't check: what
  goes in is the app's decision.
- `act.tenants` has no row-level security, since it is read before a tenant is known,
  and it isn't encrypted. So it is no place for secrets, and a request should never
  return a row as it is.

## Alternatives considered

- **A `migrate` option on `cells`.** Servers would migrate when they start: a bad
  migration is then found with the old servers already gone, and act-pg would need
  a lock and a policy for an app's tool.
- **One set of read-model tables outside the cells.** One migration instead of
  several. But a bad one reaches every customer, and a cell could no longer be
  restored or dropped alone. A moved tenant also breaks the usual "keep the newest
  row" check, because its events get new numbers in the new cell.
- **A table of cells, with a status.** Up and down without a restart. But it can
  disagree with the list, and every server would have to watch it.
- **Refusing to start when a cell with tenants is missing.** A split app leaves cells
  out on purpose, and one missing cell would stop all the others. An app that wants
  it checks `list()` for a cell that is down with tenants, in one line.
- **A naming rule in act-pg,** which draws names until one is free. Names depend on the
  app's users and its login, and the app has to record whose each one is anyway.
- **Only stores, with the apps left to the caller.** Every app then writes the same
  loop, and shuts them down in the right order.
- **A class, or a list of cells on `PostgresStore`.** A store is one log with one commit
  lock, and workers have no tenant to route by. A function reads like `act` and
  `state`, and can wait for the seeding.
- **Call `add` `admit`, like the store's.** The store's lifts a freeze. A sign-up sent
  twice would bring back a customer who was frozen on purpose.
- **Remember where tenants live.** `locate` costs 0.3 ms on a laptop. Konsult tried it:
  after a move, the old answer showed the customer empty books.
- **A method to change `details`.** Nothing needs it while they hold only facts from
  sign-up. It can be added later without breaking anything.
- **`move`, `erase` and web routes in `cells`.** Only the recipe has them. `open`
  gives the stores, so `relocate` and `purge` work as today.
- **Do nothing.** Each app writes the lock and the operator's cases again.

## Stability / charter impact

Additive, a minor of act-pg. No `Store` port change, so the TCK stays as it is.
An app that uses `PostgresStore` directly sees no change, except two empty columns
in `act.tenants` when it has cells. `seed` adds them, as it does for other new
columns, and older versions ignore them.

Sign-ups wait for each other, across all servers, for one short transaction each.
The implementation has to measure that.

Once released, the recipe uses `cells`. Konsult can replace most of its `cells.ts`
and move its migrations out of the server's start.
