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
a hosted app that fills its cells 20 customers at a time.

Choosing a cell is the part that goes wrong. The app has to count the tenants, apply
its rule and save the answer, and two sign-ups at once can both count the same free
place. The recipe accepts that: it picks the cell with the fewest tenants, so later
sign-ups even it out. A limit, such as Konsult's 20, can't be evened out afterwards, so
Konsult wrote a lock and a queue of its own.

**The framework does the mechanics and the app makes the decisions:** which cells
there are, and where a new tenant goes.

```ts no-check
const cells = new Cells({
  pool,
  cells: ["cell1", "cell2", "cell3"],
  place: inChunksOf(20), // the app's own function
});
await cells.seed((cell) => migrate(cell)); // the app's tables, then act's

const apps = new Map(
  [...cells.stores].map(([cell, store]) => [
    cell,
    blueprint.build({ scoped: { store, cache: new InMemoryCache() } }),
  ])
);

await cells.assign(tenant); // at sign-up
const home = await cells.locate(tenant); // on every request
```

## Public surface added

All in `@rotorsoft/act-pg`. No port method changes.

```ts no-check
/** A cell and how many tenants it has, for the app's rule. */
type CellSize = { cell: string; active: number; frozen: number };

/** Names the cell of a new tenant. Gets the cells in the order they are listed. */
type Placement = (cells: readonly CellSize[]) => string;

/** `pool`, plus what `PostgresStore` takes, the same for every cell. */
type CellsOptions = {
  pool: pg.Pool;
  cells: readonly string[];
  place: Placement;
  notify?: boolean;
  pii_encryption?: Encryption;
};

class Cells {
  constructor(options: CellsOptions);
  /** One store per cell, in the order they are listed. */
  readonly stores: ReadonlyMap<string, PostgresStore>;
  seed(prepare?: (cell: string) => Promise<void>): Promise<void>;
  assign(tenant: string): Promise<TenantHome>;
  locate(tenant: string): Promise<TenantHome | undefined>;
  dispose(): Promise<void>;
}
```

- **`cells`** are the ones this machine serves. An empty list, a repeated name or an
  invalid one is refused.
- **`seed`** goes cell by cell: it creates the schema, calls `prepare`, then seeds the
  store. The order matters, because `seed` protects the tables it finds, and an app
  that creates its own afterwards leaves them readable by every tenant.
- **`assign`** is for sign-up. In one transaction, on one connection, it takes a lock
  shared by every machine, counts, calls `place` and saves.
  - A tenant that has a cell keeps it, and gets the same answer. If it is frozen it
    stays frozen, and the answer says so.
  - If `place` names a cell that isn't listed, it throws and saves nothing.
  - `place` is synchronous, so nothing slow can hold the lock.
- **`locate`** asks Postgres every time, as the store's does. The cell it names may be
  one this machine doesn't serve: `stores.get(home.cell)` is then `undefined`.
- **`dispose`** disposes the stores and leaves the pool open, since the caller owns it.
  Shut the apps down first.

## What stays in the app

| | Why |
|---|---|
| The list and the rule | They are the app's decisions. `place` has no default, so nobody gets a rule they didn't choose |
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
- **Built-in rules, such as "fewest tenants" or "chunks of 20".** Each is a line or
  two, and each would be supported for good. The recipe shows both.
- **Call it `admit`, like the store's.** The store's lifts a freeze. A sign-up sent
  twice would then bring back a customer who had been frozen on purpose.
- **An `openCells` list, as in the recipe.** A rule that never names a full cell does
  the same.
- **An asynchronous `place`.** It would hold up every other sign-up for as long as it
  takes.
- **Remember where tenants live.** `locate` costs 0.3 ms on a laptop. Konsult tried it:
  after a move, the old answer showed the customer empty books.

## Stability / charter impact

Additive, released as a minor. It adds one class and three types to the adapter's
exports. `PostgresStore`, `act.tenants` and the Store port don't change, so neither do
the TCK or the other adapters. An app can adopt it on a database that already has
cells: nothing is migrated.

The cost is that the order of `seed` and the lock in `assign` become promises. Sign-ups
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
