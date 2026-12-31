# Cells: many customers on a few named stores

A **cell** is one store, its cache and an Act built from your one builder. It
has a short name, such as `us1`, and holds many customers (**tenants**). You run
a few cells instead of one store per customer, and as many machines as the load
needs.

**What Act does for you**, once the store has a `cell` name:

- It remembers which cell each tenant lives in, and refuses a write anywhere else.
- It shows each request only its own tenant's rows.
- It opens the cells you list, and gives each new tenant one of them, by your rule.
- It moves a tenant to another cell, and deletes one, without stopping the others.

**What you write:** streams that start with the tenant, an actor that names it, and
a `tenant` column in your read models. Then the web side: who is calling, and
what to answer. The example has all of it, for you to copy and change.

**See it run:** [Many customers, a few cells](https://rotorsoft.github.io/act-root/architecture/cells.html)
plays a recorded, narrated run of this example: sign-ups, requests, who sees what,
a machine that joins, and a customer that moves.

The design is in [RFC 2853](../../../rfcs/2853-cells.md) and
[RFC 2895](../../../rfcs/2895-open-cells.md).

## When to reach for it

- You host hundreds or thousands of customers and want a problem, a release or
  a restore to touch only some of them.
- One store per customer is too much to run: each one adds about 15 database
  objects, an Act and its polling.

With one store that copes, stay there. With a few large customers, give each
its own store: that is a cell with one tenant, built the same way
([split stores](../split-stores/README.md)).

## One name, one prefix

| Name | Rule | Where it shows up |
|---|---|---|
| Cell | `us1`: up to 16 lowercase letters and digits, starting with a letter | Its Postgres schema, the `CELLS` variable, metric labels, log fields, backup names |
| Tenant | `acme`: lowercase letters, digits, `-` | The start of every stream, up to the first `:`, and the actor's `tenant` |

A stream is `acme:inv-1`. Because the tenant is in the name, `^acme:` finds one
customer's streams in any query, `prioritize` or `defer`.

Three words that are easy to mix up:

| Word | What it is | How many |
|---|---|---|
| Cell | Data: one schema with its events and read models | A few. Add one for more customers |
| Machine | One running process | Any number. Add one for more load |
| App | The Act object a machine builds for a cell | One per cell on each machine |

**One database is one deployment.** It has its own machines, cells and customers,
and knows nothing of any other database. Start with one. A second one, for another
region or a customer who wants to be alone, is a whole installation of its own,
with a directory in front that says which database each customer lives in:
[cells across databases](../cells-across-databases/README.md).

## The example

Runs against the docker Postgres on port 5431, with tests:

| File | What it holds |
|---|---|
| [`billing.ts`](examples/billing.ts) | The builder every cell shares. Handlers ask `cell()` which cell they are in |
| [`migrate.ts`](examples/migrate.ts) | Creates the read models in every cell, before any machine starts |
| [`machine.ts`](examples/machine.ts) | Opens the cells in `CELLS` with act-pg's [`cells`](../../../libs/act-pg/README.md#cells-opening-several-and-placing-new-tenants), signs tenants up, routes requests, and moves, erases or exports a tenant |
| [`cells.spec.ts`](examples/cells.spec.ts) | Two cells, with machines that join, split and leave |
| [`tenant-access.spec.ts`](examples/tenant-access.spec.ts) | Tenants [kept apart](#keeping-tenants-apart) by Postgres |
| [`elastic.ts`](examples/elastic.ts) | The [proof](#nothing-is-lost-meanwhile): machines in separate processes join, split and crash while tenants move |
| [`cells-cost.ts`](examples/cells-cost.ts) | Measures more cells, machines and tenants |

```bash
npx vitest run recipes/scaling/cells
```

### Where a tenant lives

Act keeps one table for the whole database, `act.tenants`, with one row per
tenant. You don't create or write it:

| tenant | cell | frozen_at | created_at | details |
|---|---|---|---|---|
| acme | us1 | | 2026-12-01 09:00 | `{"terms":"2026-12"}` |
| zeta | us2 | 2026-12-19 10:15 | 2026-12-02 14:30 | |

`saas.add("acme")` adds the row, and `saas.locate("acme")` reads it. `frozen_at` is
set while the tenant can't write, as in a move. `details` is what you want to keep
from the sign-up.

Ask `locate` on every request. A place kept in memory would be wrong after a move.
The example answers:

| The request | Status |
|---|---|
| Nobody is signed in | 401 |
| The caller isn't from this tenant | 403 |
| The tenant has no cell | 404 |
| The tenant's cell isn't served by this machine | 421: the load balancer picked the wrong group. When no group serves the cell, have it answer 503: the cell is down, and the customer isn't gone |
| The tenant is frozen | 503, with `Retry-After` |

Check the caller before you route. The tenant in the URL is only a claim.

Every commit checks the same row. So a request that was routed just before a move,
or a routing bug, gets an error and never splits a customer's history in two
([the rules](../../../libs/act-pg/README.md#cells-which-tenants-a-store-writes-for)).

### Signing up

`POST /signup` gives a new customer a cell with `saas.add`, with nobody else
involved. The example's rule, `place`, picks the cell with the fewest tenants.
Customers never see the name of their cell.

A sign-up sent twice is safe: a tenant has one row, so the second one finds the
cell that the first one chose. Sign-ups of different customers that arrive together
take turns, also on different machines, so a rule can keep to a limit, such as 100
tenants per cell.

| You want | You do |
|---|---|
| No more sign-ups in a full cell | Name it in `full`, which `place` skips |
| To choose the cell yourself | `machine.onboard("acme", "us2")` |
| Sign-ups in a split app | Send `/signup` to a group that serves every open cell. A group picks only among its own |
| A tenant in another cell later | [Move it](#moving-a-customer) |

The tenant is the one `user` returns for the caller, never a name in the
request, or anyone could ask for somebody else's. So your login gives each new
company its own id, after the checks you need, such as a confirmed email.

### Reactions and read models

- A **static target**, such as a projection's, is one per cell. Its rows hold
  many tenants, so every read filters by tenant.
- A **target per tenant** keeps a busy tenant from holding up the others. It must
  name its source: `{ target: "acme:receipts", source: "^acme:" }`. Without
  `source` it reads only the first stream that reached it, and the others are
  never delivered.

Each cell runs its own reactions, so trouble stays in its cell. Inside one:

| What goes wrong | Who notices | What to do |
|---|---|---|
| A projection fails on one tenant's event | Its read model stops for the whole cell. Commits go on | Fix the handler, then [`app.unblock`](../../../docs/docs/concepts/error-handling.md#blocked-streams) |
| A reaction with a target per tenant fails | That tenant | The same |
| A reaction is slow, such as a call to another service | Every reaction in its lane, whatever the target | Give it a [lane](../../../docs/docs/concepts/configuration.md#lanes) of its own: `{ target, source, lane: "mail" }` |
| One tenant is too busy for the others | The cell | [Move it](#moving-a-customer) to a cell with machines of its own |

## Growing and splitting

A machine holds only caches, so adding or stopping one changes nothing in a
cell. Machines serving the same cell share its work through leases.

| You need | You do |
|---|---|
| More capacity | Start machines with the same `CELLS` |
| To split the app | Give groups different `CELLS`, and route requests by `locate` |
| Web apart from background work | Build web machines with `drain: false` and `listen: false`. Keep workers on every cell |
| Room for more customers | Add a cell and place new tenants there |
| To relieve a busy cell | [Move a tenant](#moving-a-customer) |
| A careful release | Upgrade the group of one cell first. Within a cell, follow the [deploy order](../../../docs/docs/guides/production-checklist.md#deploy-order) |

**Migrate first, then restart.** The read models are the app's, so
[`migrate.ts`](examples/migrate.ts) runs before any machine starts, on every cell
in `CELLS`. Put your migration tool there. If it fails, the old machines still run.

**To add a cell:** put its name in `CELLS`, migrate, and start its machines, which
create the rest. Teach the load balancer about the group before it takes sign-ups.
The other way round, tenants are sent to a cell nobody serves.

**To take a cell down:** leave it out of `CELLS` and restart. Nothing is deleted.
Its tenants can't work and its reactions wait, until it is back. The machines log a
warning with the number of tenants
([every case](../../../libs/act-pg/README.md#cells-opening-several-and-placing-new-tenants)).

**To split a group:** start the new groups first, then stop the old one. Both
may serve a cell for a while. Nothing is delivered twice as long as the old
machines shut down cleanly.

**When a machine crashes,** another one picks up its reactions once their leases
run out. In a quiet cell no commit would wake it, so the example's workers also
look for work now and then (`app.start_correlations()`).

### Nothing is lost meanwhile

[`elastic.ts`](examples/elastic.ts) checks all of this at once. Every machine is a
process of its own, customers send requests without a break, and tenants move
between cells the whole time. Meanwhile machines join, a cell is added, the app
splits into two groups, a machine of each group is killed, and so is the one that
was moving a tenant.

```bash
npx tsx recipes/scaling/cells/examples/elastic.ts
```

It takes about a minute, and fails unless all of this holds:

- Every commit a customer saw succeed is there, once, and nothing else is.
- Every payment got its receipt and its read-model row.
- A receipt was sent twice only if the machine that first sent it was killed.
- Every tenant is in one cell, the one `locate` names, and no reaction is blocked.

### How big a cell

**Up to 5,000 tenants in a cell is what we measured,** and it isn't a limit: from
100 to 5,000 tenants a cell lost about 5% of its commits, and reactions started
4 ms later ([the numbers](../../PERFORMANCE.md#scenario-d--cells)). So let the
other things decide:

- **How many customers one problem may touch.** A release, a failing projection
  or a restore concerns a whole cell.
- **How busy they are.** Cells of one database share its Postgres, so another cell
  adds room for customers, not for commits.
- **As few cells as that allows.** On one machine, 16 cells handled 29% fewer
  commits than one.

### Connections

All the cells a machine serves share one pool, as in the example, so connections
add up as **machines × pool size**.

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
  new PostgresStore({ pool, cell, notify: false }),
  new RedisBroker({ publisher, subscriber, channel: `act:${cell}` })
);
```

On one shared channel, every cell is told about every other cell's streams.

## Operating them

| Question | Answer |
|---|---|
| Is a cell healthy? | `instrument(app, { registry, labels: { cell } })` for each one, served at `/metrics` in the example. `max by (cell) (act_streams_blocked) > 0` names the one to look at |
| Which cells are there? | `saas.list()`: each cell with its number of tenants, and whether this machine serves it. Without an app, the inspector's **Cells** tab |
| Who lives in it? | `store.tenants()`. For all cells at once: `SELECT * FROM act.tenants`, or the inspector's **Cells** tab |
| Where does a tenant live? | `saas.locate(tenant)` |
| What is it doing? | The [inspector](../../../packages/inspector/README.md), opened on the cell's schema with the app's own login: it sees every tenant. In logs, `log().child({ cell })` |
| Is one tenant too busy? | `app.prioritize({ stream: "^acme:" }, -5)` |
| Can I back up one cell? | Yes: `pg_dump --schema=us1`, as a superuser. It leaves out `act.tenants`, so back up the whole database too |
| Can I give a customer their data? | `exportTenant` in the example: `app.restore` with a source that asks for `^acme:` only, and `stream_rename` to drop the prefix |
| Can I erase a customer? | `app.forget(stream)` removes the sensitive fields of one stream. `store.purge(tenant)` removes everything: see [below](#erasing-a-customer) |

### Moving a customer

`machine.move(tenant, cell)` in the example does it, on a machine that serves both
cells. After a crash, call it again. Inside are two calls:

1. **`relocate(tenant, from, to)`** freezes the tenant, so its requests get a 503.
   Then it moves the events and subscriptions and makes `to` the tenant's cell, all
   in one transaction. It throws while one of the tenant's reactions is running: try
   again.
2. **`to.admit(tenant)`** lets it work again. Its reactions go on in the new cell
   where the old one left off.

Other customers work on meanwhile, in both cells.

**A large customer holds up the new cell briefly.** With 100,000 events, the move
took 4 seconds, and other customers' commits there waited up to 2 of them
([numbers](../../../libs/act-pg/PERFORMANCE.md)). Choose a quiet moment.

**To call it off** when step 1 failed, `from.admit(tenant)`: nothing has moved.
After step 1, move it back the same way.

**Read models fill themselves.** A projection of the new cell sees the moved
events as new, and may need a moment to catch up. A shared reaction with an outside
effect, such as sending mail, would also see them as new. Give those a target per
tenant. `relocate` returns the names of all shared targets in `shared_targets`.

**Old read-model rows stay behind**, and so do rows a reaction wrote, such as
receipts, which aren't events. Copy the ones you need, then delete them with
`machine.clear(tenant, oldCell)`.

### Recovering one customer from a backup

1. Restore the cell's backup into **another database**, such as `us1_backup`.
   Don't point any machine at it.
2. Open it as a store: `new PostgresStore({ pool: backupPool, cell: "us1", pii_encryption })`,
   with the same encryption key as the cell. If the backup held only the cell's
   schema, call `seed()` and `admit(tenant)` on it first.
3. `machine.erase(tenant)` deletes the damaged copy and its read-model rows, so check
   the backup first. Requests get a 404 until step 4. Switch off sign-up, or the
   customer could start again from nothing.
4. `relocate(tenant, backup, us1)` copies it, since the two are different databases.
   Then `us1.admit(tenant)`. The projections write the read models again, so delete
   none of their rows after this step.

Whatever happened after the backup is gone. Reactions continue from where the
backup was, so what they did since then is done again.

### Erasing a customer

`machine.erase(tenant)` in the example does steps 1, 3 and 4. Every step can be
repeated, so after a crash you start over.

1. **`store.freeze(tenant)`** refuses its requests.
2. **Export it**, if the customer is owed a copy.
3. **`store.purge(tenant)`** deletes its events, its subscriptions and its row in
   `act.tenants`. It throws while one of the tenant's reactions is running: try
   again. Reactions that haven't run never will, so let them finish first if they
   matter.
4. **Delete its read-model rows**, after the purge and never before it. A
   projection that was reading the tenant's events at that moment may still write
   a row, so delete them once more a little later.
5. **Delete its files** and whatever else the app keeps elsewhere.
6. **Backups** keep their copy until they expire. With a
   [key per customer](../../../docs/docs/guides/pii-encryption-at-rest.md#a-key-per-customer),
   deleting the key makes the sensitive fields in them unreadable.

Events of the cell itself (streams without a `:`) stay, so don't put a
customer's data in them.

## Keeping tenants apart

A cell does it by itself, with Postgres row-level security (RLS). A query that
forgets its `WHERE tenant = …` returns only the caller's rows, another tenant's
stream reads as empty, and a write to it is refused. Reactions and projections
still see every tenant.

You do three things:

1. **Put `tenant` in the actor**, from the login. `app.do`, `app.load` and the
   act-http APIs pass it on. Wrap anything else a request does in
   `asActor(actor, …)`, as the example machine does. An action, load or query
   that names no tenant is refused, so you can't forget it.
2. **Give each read model a `tenant` column**, and create it before `seed()`.
3. **Connect as an ordinary user** that owns the tables. Postgres doesn't apply
   RLS to a superuser, and `seed()` logs a warning if you use one:

```sql
CREATE ROLE cell_app LOGIN PASSWORD '…';
GRANT CREATE ON DATABASE app TO cell_app;
```

   Use the same user for every cell of the database, since they share `act.tenants`.

Keep the tenant filter and the check of the tenant in the URL. RLS is there for
the day one is forgotten.

| | Admission (`admit`, `freeze`) | Row-level security |
|---|---|---|
| Is about | Hosting: which cell a tenant lives in | Privacy: which rows a request may touch |
| Refuses | A write for a tenant that lives elsewhere, or is frozen | Any read or write of another tenant's rows |
| Applies to | Requests and reactions | Requests |

**A tenant's settings** go in a stream of its own, `acme:settings`, and a
projection can keep one row per tenant, as [`billing.ts`](examples/billing.ts)
does. Each tenant sees only its own. Don't name the stream just `acme`: without a
`:` it belongs to the cell, and every tenant could read it.

**Operators** read across tenants through the store: `store.query(…)`, outside any
request.

It costs a request about 0.3 ms on a laptop, and a reaction under 0.2
([numbers](../../../libs/act-pg/PERFORMANCE.md#2879--what-keeping-tenants-apart-costs)).
What it doesn't cover, and how to use `psql` or a connection pooler with it, is
in the [act-pg README](../../../libs/act-pg/README.md#cells-each-tenant-sees-only-its-own-rows).

## Letting someone read one customer

Support staff sometimes need to look at one customer's data in Postgres, and
nobody else's. [`sql/read-access.sql`](sql/read-access.sql) sets that up for a
cell, also with row-level security, and [its test](examples/read-access.spec.ts) runs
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
SET act.tenant = ':'; -- you work for every tenant here
INSERT INTO us1.reader_grants VALUES ('ann', 'acme');
DELETE FROM us1.reader_grants WHERE reader = 'ann';
```

Ann then reads the events, subscriptions and invoices of `acme`, and can't
write. `SELECT *` on `events` is refused, because the `pii` column isn't
granted: name the columns.

The app is unaffected: it has a policy of its own, and these apply to readers
only.

What this doesn't cover:

- **Notifications.** Any database user can `LISTEN`, and hears the stream names
  of every tenant. Give readers a login on a replica, where `LISTEN` doesn't
  work. It also keeps their slow queries away from the app.
- **Server logs** can hold the values of failed or slow statements. Keep them
  from readers.
- **Personal data outside sensitive fields.** Readers see `data` and `meta`, the
  actor's name included.
