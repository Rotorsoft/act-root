# RFC 2895: `Cells`, opening several cells with the app's own rule

- **Issue:** #2895
- **Author:** Roger Torres
- **Created:** 2026-12-19
- **Extends:** [RFC 2853](2853-cells.md)

## Motivation

`new PostgresStore({ pool, cell })` is one cell. An app with several also has to open
a store for each, seed them in the right order, and choose a cell for each new
tenant. RFC 2853 left that to the recipe "until two apps have written the same
code". Two now have: the [recipe](../recipes/scaling/cells/README.md) and Konsult,
a hosted app that fills its cells 100 customers at a time.

Choosing a cell is the part that goes wrong. The app has to count the tenants, apply
its rule and save the answer, and two sign-ups at once can both count the same free
place. The recipe accepts that: it picks the cell with the fewest tenants, so later
sign-ups even it out. A limit, such as Konsult's 100, can't be evened out afterwards, so
Konsult wrote a lock and a queue of its own.

`act.tenants` also says too little to run a service from: a tenant, its cell and whether
it is frozen. An operator looking at it can't tell when a customer came or who they are.

Naming a tenant goes wrong in the same way. Two sign-ups can draw the same name, and a
name that still has events must never be given again: the new customer would read the old
one's. Only `act.tenants` knows every name in use.

**The framework does the mechanics and the app makes the decisions:** which cells
there are, where a new tenant goes, and what it is called.

```ts no-check
const cells = new Cells({
  pool,
  cells: ["cell1", "cell2", "cell3"],
  place: inChunksOf(100), // the app's own functions
  name: twoWords, // oak-moss-427
});
await cells.seed((cell) => migrate(cell)); // the app's tables, then act's

const apps = new Map(
  [...cells.stores].map(([cell, store]) => [
    cell,
    blueprint.build({ scoped: { store, cache: new InMemoryCache() } }),
  ])
);

// at sign-up
const { tenant } = await cells.create({ name: "Acme Consulting", terms: "2026-12" });
const home = await cells.locate(tenant); // on every request
```

## Public surface added

All in `@rotorsoft/act-pg`. No port method changes.

```ts no-check
/** A cell and how many tenants it has, for the app's rule. */
type CellSize = { cell: string; active: number; frozen: number };

/** Names the cell of a new tenant. Gets the cells in the order they are listed. */
type Placement = (cells: readonly CellSize[]) => string;

/** Draws a name for a new tenant. Asked again when the name is taken. */
type Naming = () => string;

/** `pool`, plus what `PostgresStore` takes, the same for every cell. */
type CellsOptions = {
  pool: pg.Pool;
  cells: readonly string[];
  place: Placement;
  name?: Naming;
  notify?: boolean;
  pii_encryption?: Encryption;
};

/** What the app wants to know about a tenant: any JSON object. */
type TenantDetails = Record<string, unknown>;

// CellTenant gains two fields, so `tenants()` and `locate` return them
type CellTenant = {
  tenant: string;
  frozen_at?: Date;
  created_at: Date;
  details?: TenantDetails;
};

class Cells {
  constructor(options: CellsOptions);
  /** One store per cell, in the order they are listed. */
  readonly stores: ReadonlyMap<string, PostgresStore>;
  seed(prepare?: (cell: string) => Promise<void>): Promise<void>;
  create(details?: TenantDetails): Promise<TenantHome>;
  assign(tenant: string, details?: TenantDetails): Promise<TenantHome>;
  describe(tenant: string, details: TenantDetails): Promise<void>;
  locate(tenant: string): Promise<TenantHome | undefined>;
  dispose(): Promise<void>;
}
```

- **`cells`** are the ones this machine serves. An empty list, a repeated name or an
  invalid one is refused.
- **`seed`** goes cell by cell: it creates the schema, calls `prepare`, then seeds the
  store. The order matters, because `seed` protects the tables it finds, and an app
  that creates its own afterwards leaves them readable by every tenant.
- **`create`** is for sign-up when act keeps the names. It draws from `name` until it has
  one that isn't in `act.tenants`, places it as `assign` does, and returns it. The app
  records whose it is.
  - A frozen tenant's name stays taken. A purged one's is free, as its events are gone too.
  - Each call makes a new tenant, so the app calls it once per customer.
  - It is refused without `name`, and gives up after 100 taken names in a row, since the
    rule has then run out.
- **`assign`** is for sign-up when the app has the name already, such as its user's id. In
  one transaction, on one connection, it takes a lock
  shared by every machine, counts, calls `place` and saves.
  - A tenant that has a cell keeps it, and gets the same answer. If it is frozen it
    stays frozen, and the answer says so.
  - If `place` names a cell that isn't listed, it throws and saves nothing.
  - `place` is synchronous, so nothing slow can hold the lock.
- **`created_at`** is when the tenant first got a cell. act sets it, and a move keeps it.
  For tenants that are already there, `seed` takes the date of their first event, or
  the current time if they have none.
- **`details`** is the app's: a name, where they signed up, the terms they accepted. act
  stores it and never reads it. `assign` saves it only for a new tenant, so a repeated
  sign-up overwrites nothing. `describe` replaces it whole.
  - It's for facts known at sign-up. What changes later, such as a plan, belongs in the
    tenant's events, or the two will disagree.
  - Unlike events it can be erased: `describe(tenant, {})` empties it for a customer who
    leaves but stays frozen, and `purge` deletes the row.
  - `act.tenants` has no row-level security, since it's read before a tenant is known. So
    it's no place for secrets, and a request should never return a row as it is.
- **`locate`** asks Postgres every time, as the store's does. The cell it names may be
  one this machine doesn't serve: `stores.get(home.cell)` is then `undefined`.
- **`dispose`** disposes the stores and leaves the pool open, since the caller owns it.
  Shut the apps down first.

## What stays in the app

| | Why |
|---|---|
| The list and the rules | They are the app's decisions. `place` and `name` have no default, so nobody gets a rule they didn't choose |
| Building an Act per cell | act-pg knows stores, not apps |
| Sending a request to its cell | It depends on the web framework and the login |
| Wrapping a store, for `act-notify` | `withBroker(store, …)` works on each of `stores` |
| Refusing to start when a cell with tenants isn't listed | Wrong for an app that splits its cells between groups of machines |

## Alternatives considered

- **Do nothing.** Each app copies the recipe, with its gap. That was right for one
  app, and RFC 2853 said when to look again.
- **A package of its own, with routing and sign-up pages.** That part does depend on
  the app. What is proposed here needs only Postgres.
- **A list of cells on `PostgresStore`.** A store is one log with one commit lock. One
  that hides several would have to route every port method, and workers have no
  tenant to route by.
- **Built-in rules, such as "fewest tenants", "chunks of 100" or random words.** Each is a
  few lines, and each would be supported for good. The recipe shows them.
- **Make names from the customer's own.** An app can, but the name is in every stream and
  outlives the account. RFC 2853 asks for ids that say nothing about anyone.
- **Call it `admit`, like the store's.** The store's lifts a freeze. A sign-up sent
  twice would then bring back a customer who had been frozen on purpose.
- **An `openCells` list, as in the recipe.** A rule that never names a full cell does
  the same.
- **A column for each detail, such as name and email.** Every app would want others, and
  each one is a change to the table.
- **Keep the details in a table of the app's.** It works today. But the operator would
  have to join two tables, and each app would write the same one.
- **An asynchronous `place`.** It would hold up every other sign-up for as long as it
  takes.
- **Remember where tenants live.** `locate` costs 0.3 ms on a laptop. Konsult tried it:
  after a move, the old answer showed the customer empty books.

## Stability / charter impact

Additive, released as a minor. It adds one class and five types to the adapter's
exports, and two fields to `CellTenant`. The Store port doesn't change, so neither do the
TCK or the other adapters. `seed` adds two columns to `act.tenants`. Older machines
ignore them, so machines can be upgraded one at a time.

The cost is that the order of `seed` and the lock around each sign-up become promises. Sign-ups
also wait for each other, across all machines, for one short transaction each. The
implementation has to measure that.

## Open questions

1. **Is `assign` the right name?** `place` would read well, but it is already the name of
   the rule.
2. **Should `seed` refuse a superuser?** Postgres then keeps no tenants apart, and today
   the store only logs a warning. Konsult refuses to start. Proposed: leave it, since
   changing it belongs to `PostgresStore`, not here.
3. **How does an app notice that a cell with tenants fell off its list?** Proposed: the
   request fails, because `stores.get` finds nothing. An app that wants to know at
   start-up can query `act.tenants`, as Konsult does.
4. **`create` and the app's own records are two steps.** A crash between them leaves a
   tenant without events that nobody uses. Proposed: accept it. It holds a place in its
   cell until the operator purges it.
