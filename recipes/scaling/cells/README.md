# Cells: many customers on a few named stores

A **cell** is one store, its cache and an Act built from your one builder. It
has a short name, such as `us1`, and holds many customers (**owners**). You run
a few cells instead of one store per customer, and as many machines as the load
needs.

The design and what is still coming are in [RFC 2853](../../../rfcs/2853-cells.md).
Everything on this page works today; the steps that wait for a ticket say so.

## When to reach for it

- You host hundreds or thousands of customers and want a problem, a release or
  a restore to touch only some of them.
- One store per customer is too much to run: each one adds about 15 database
  objects, an Act and its polling.

With one store that copes, stay there. With a few large customers, give each
its own store: that is a cell with one owner, built the same way
([split stores](../split-stores/README.md)).

## One name, one prefix

| Name | Rule | Where it shows up |
|---|---|---|
| Cell | `us1`: lowercase letters, digits, `_` | Its Postgres schema, the `CELLS` variable, metric labels, log fields, backup names |
| Owner | `acme`: lowercase letters, digits, `-` | The start of every stream, up to the first `:` |

A stream is `acme:inv-1`. Because the owner is in the name, `^acme:` finds one
customer's streams in any query, `prioritize` or `defer`.

## The example

Runs against the docker Postgres on port 5431, with tests:

| File | What it holds |
|---|---|
| [`billing.ts`](examples/billing.ts) | The builder every cell shares. Handlers read `store()` to know which cell they are in |
| [`directory.ts`](examples/directory.ts) | The `owner → cell` table |
| [`machine.ts`](examples/machine.ts) | Opens the cells in `CELLS`, routes requests, exports an owner |
| [`cells.spec.ts`](examples/cells.spec.ts) | Two cells, with machines that join, split and leave |

```bash
npx vitest run recipes/scaling/cells
```

### The directory

Read it on every request. A place kept in memory would still send writes to the
old cell after a move. The answers:

| The request | Status |
|---|---|
| Nobody is signed in | 401 |
| The caller isn't from this owner | 403 |
| The owner isn't placed | 404 |
| The owner's cell isn't served by this machine | 421: the load balancer picked the wrong group |
| The owner is moving | 503, with `Retry-After` |

Check the caller before you route. The owner in the URL is only a claim.

Nothing in the store checks the directory yet, so a routing bug would write a
customer's events to the wrong cell. The `cell` option (#2858) will refuse them.

### Reactions and read models

- A **static target**, such as a projection's, is one per cell. Its rows hold
  many owners, so every read filters by owner.
- A **target per owner** keeps a busy owner from holding up the others. It must
  name its source: `{ target: "acme:receipts", source: "^acme:" }`. Without
  `source` it reads only the first stream that reached it, and the others are
  never delivered.

## Growing and splitting

A machine holds only caches, so adding or stopping one changes nothing in a
cell. Machines serving the same cell share its work through leases.

| You need | You do |
|---|---|
| More capacity | Start machines with the same `CELLS` |
| To split the app | Give groups different `CELLS`, and route requests by the directory |
| Web apart from background work | Build web machines with `drain: false` and `listen: false`. Keep workers on every cell |
| Room for more customers | Add a cell and place new owners there |
| To relieve a busy cell | Move an owner. This waits for `relocate` (#2863) |
| A careful release | Upgrade the group of one cell first. Within a cell, follow the [deploy order](../../../docs/docs/guides/production-checklist.md#deploy-order) |

**To add a cell:** start its machines with the new name in `CELLS` (each one
seeds the schema), teach the load balancer about the group, then place owners
there. The other way round, owners are sent to a cell nobody serves.

**To split a group:** start the new groups first, then stop the old one. Both
may serve a cell for a while. Nothing is delivered twice as long as the old
machines shut down cleanly.

### Connections

All the cells a machine serves in one database share one pool, as in the
example, so connections add up as **machines × pool size**. Cells in another
database need a pool of their own.

Each cell with `notify` keeps one connection for good, so `max` must exceed the
number of cells. Set `connectionTimeoutMillis` on the pool too: without it, a
full pool waits forever ([act-pg § Sharing a pool](../../../libs/act-pg/README.md#sharing-a-pool)).

### Wakeups between machines

- **`notify: true`**, as in the example: one connection per cell on every
  machine. The channel is named after the schema, so cells don't hear each
  other.
- **[`act-notify`](../notify-broker/README.md)**, when those connections are too
  many: one Redis client per machine, with **one channel per cell**:

```ts
withBroker(
  new PostgresStore({ pool, schema: cell, notify: false }),
  new RedisBroker({ publisher, subscriber, channel: `act:${cell}` })
);
```

On one shared channel, every cell is told about every other cell's streams.

## Operating them

| Question | Answer |
|---|---|
| Is a cell healthy? | `instrument(app, { registry, labels: { cell } })` for each one, served at `/metrics` in the example. `max by (cell) (act_streams_blocked) > 0` names the one to look at |
| What is it doing? | The [inspector](../../../packages/inspector/README.md), opened on the cell's schema. In logs, `log().child({ cell })` |
| Is one owner too busy? | `app.prioritize({ stream: "^acme:" }, -5)` |
| Can I back up one cell? | `pg_dump --schema=us1` |
| Can I give a customer their data? | `exportOwner` in the example: `app.restore` with a source that asks for `^acme:` only, and `stream_rename` to drop the prefix |
| Can I erase a customer? | `app.forget(stream)` per stream removes sensitive fields today. #2862 removes everything the owner has |

## Letting someone read one customer

Support staff sometimes need to look at one customer's data in Postgres, and
nobody else's. [`sql/read-access.sql`](sql/read-access.sql) sets that up for a
cell with row-level security, and [its test](examples/read-access.spec.ts) runs
it against a live app.

1. As an administrator, create a group and a login for each person:

```sql
CREATE ROLE cell_readers NOLOGIN;
CREATE ROLE ann LOGIN PASSWORD '…' IN ROLE cell_readers;
```

2. As the app's role, run the script on each cell. Add your own read models to
   it, next to `invoices`:

```bash
sed -e 's/{{schema}}/us1/g; s/{{table}}/events/g; s/{{readers}}/cell_readers/g' \
  sql/read-access.sql | psql "$APP_DATABASE_URL"
```

3. Grant a customer, and take it back when the work is done:

```sql
INSERT INTO us1.reader_grants VALUES ('ann', 'acme');
DELETE FROM us1.reader_grants WHERE reader = 'ann';
```

Ann then reads the events, subscriptions and invoices of `acme`, and can't
write. `SELECT *` on `events` is refused, because the `pii` column isn't
granted: name the columns.

The app is unaffected as long as its role **owns the tables**, since Postgres
doesn't apply policies to a table's owner. Don't run the app as another role,
and don't add `FORCE ROW LEVEL SECURITY`: reactions would silently miss events.

What this doesn't cover:

- **Notifications.** Any database user can `LISTEN`, and hears the stream names
  of every owner. Give readers a login on a replica, where `LISTEN` doesn't
  work. It also keeps their slow queries away from the app.
- **Server logs** can hold the values of failed or slow statements. Keep them
  from readers.
- **Personal data outside sensitive fields.** Readers see `data` and `meta`, the
  actor's name included.
