# Cells: many customers on a few named stores

A **cell** is one store, its cache and an Act built from your one builder. It
has a short name, such as `us1`, and holds many customers (**tenants**). You run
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
its own store: that is a cell with one tenant, built the same way
([split stores](../split-stores/README.md)).

## One name, one prefix

| Name | Rule | Where it shows up |
|---|---|---|
| Cell | `us1`: up to 16 lowercase letters and digits | Its Postgres schema, the `CELLS` variable, metric labels, log fields, backup names |
| Tenant | `acme`: lowercase letters, digits, `-` | The start of every stream, up to the first `:` |

A stream is `acme:inv-1`. Because the tenant is in the name, `^acme:` finds one
customer's streams in any query, `prioritize` or `defer`.

## The example

Runs against the docker Postgres on port 5431, with tests:

| File | What it holds |
|---|---|
| [`billing.ts`](examples/billing.ts) | The builder every cell shares. Handlers read `store()` to know which cell they are in |
| [`directory.ts`](examples/directory.ts) | The `tenant → cell` table |
| [`tenant-pool.ts`](examples/tenant-pool.ts) | The pool that keeps each request to [its own tenant](#keeping-tenants-apart) |
| [`machine.ts`](examples/machine.ts) | Opens the cells in `CELLS`, signs tenants up, routes requests, exports a tenant |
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
| The caller isn't from this tenant | 403 |
| The tenant isn't placed | 404 |
| The tenant's cell isn't served by this machine | 421: the load balancer picked the wrong group |
| The tenant is moving | 503, with `Retry-After` |

Check the caller before you route. The tenant in the URL is only a claim.

The directory can be wrong, so the store checks too. Built with `cell`, it writes
only for tenants it has [admitted](../../../libs/act-pg/README.md#cells-which-tenants-a-store-writes-for),
and a routing bug is a 400 instead of a history in two cells.

### Signing up

`POST /signup` gives a new customer a cell, with nobody else involved. It goes
to the cell with the fewest tenants, counted in the directory. Customers never
see the name of their cell.

1. **The directory decides**, and holds one row per tenant. A sign-up sent twice
   finds the same row, so it can't end in two cells.
2. **That cell admits the tenant.** If the machine stops in between, the next try
   finishes the work. Until then, the cell refuses the tenant's writes.

Sign-ups that arrive together may count the same numbers and choose the same
cell. The next ones even it out.

| You want | You do |
|---|---|
| No more sign-ups in a full cell | Leave it out of `openCells` |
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

## Growing and splitting

A machine holds only caches, so adding or stopping one changes nothing in a
cell. Machines serving the same cell share its work through leases.

| You need | You do |
|---|---|
| More capacity | Start machines with the same `CELLS` |
| To split the app | Give groups different `CELLS`, and route requests by the directory |
| Web apart from background work | Build web machines with `drain: false` and `listen: false`. Keep workers on every cell |
| Room for more customers | Add a cell and place new tenants there |
| To relieve a busy cell | [Move a tenant](#moving-a-customer) |
| A careful release | Upgrade the group of one cell first. Within a cell, follow the [deploy order](../../../docs/docs/guides/production-checklist.md#deploy-order) |

**To add a cell:** start its machines with the new name in `CELLS` (each one
seeds the schema), run [`web-access.sql`](sql/web-access.sql) on it, teach the
load balancer about the group, then place tenants there. The other way round, tenants are sent to a cell nobody serves.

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
  new PostgresStore({ pool, cell, notify: false }),
  new RedisBroker({ publisher, subscriber, channel: `act:${cell}` })
);
```

On one shared channel, every cell is told about every other cell's streams.

## Operating them

| Question | Answer |
|---|---|
| Is a cell healthy? | `instrument(app, { registry, labels: { cell } })` for each one, served at `/metrics` in the example. `max by (cell) (act_streams_blocked) > 0` names the one to look at |
| Who lives in it? | `store.tenants()`, compared with the directory |
| What is it doing? | The [inspector](../../../packages/inspector/README.md), opened on the cell's schema. In logs, `log().child({ cell })` |
| Is one tenant too busy? | `app.prioritize({ stream: "^acme:" }, -5)` |
| Can I back up one cell? | `pg_dump --schema=us1` |
| Can I give a customer their data? | `exportTenant` in the example: `app.restore` with a source that asks for `^acme:` only, and `stream_rename` to drop the prefix |
| Can I erase a customer? | `app.forget(stream)` removes the sensitive fields of one stream. `store.purge(tenant)` removes everything: see [below](#erasing-a-customer) |

### Moving a customer

`machine.move(tenant, cell)` in the example does steps 1 to 4, and
`machine.clear(tenant, oldCell)` does step 5. The machine that runs them serves
both cells. After a crash, call the same one again.

1. **Refuse its requests**: mark it as moving in the directory.
2. **`relocate(tenant, from, to)`** copies its events and subscriptions. It throws
   while one of the tenant's reactions is running: try again.
3. **`to.admit(tenant)`** starts its reactions in the new cell, where the old one
   left off.
4. **Point the directory** at the new cell. Requests work again.
5. **Clear the old copy** when you are satisfied: `from.purge(tenant)`, then its
   read-model rows there.

**A large customer holds up the new cell briefly.** With 100,000 events, the move
took 4 seconds, and other customers' commits there waited up to 2 of them
([numbers](../../../libs/act-pg/PERFORMANCE.md)). Choose a quiet moment.

**To call it off** before step 3: `to.purge(tenant)`, delete its read-model rows in
the new cell, `from.admit(tenant)`, and take the mark off in the directory.

**Read models fill themselves.** A projection of the new cell sees the copied
events as new, and may need a moment to catch up after step 4. A shared reaction
with an outside effect, such as sending mail, would also see them as new. Give
those a target per tenant. `relocate` returns the names of all shared targets in
`shared_targets`.

**Receipts and other rows a reaction wrote** aren't events, so they stay in the old
cell. Copy the ones you need before step 5.

### Recovering one customer from a backup

1. Restore the cell's backup into **another database**, such as `us1_backup`.
   Don't point any machine at it.
2. Open it as a store: `new PostgresStore({ pool: backupPool, cell: "us1", pii_encryption })`,
   with the same encryption key as the cell.
3. Refuse the tenant's requests in the directory, then `us1.freeze(tenant)` and
   `us1.purge(tenant)`. This deletes the damaged copy, so check the backup first.
4. `relocate(tenant, backup, us1)`, then `us1.admit(tenant)`.
5. Delete and refill its read-model rows, and accept its requests again.

Whatever happened after the backup is gone. Reactions continue from where the
backup was, so what they did since then is done again.

### Erasing a customer

`machine.erase(tenant)` in the example does steps 1, 3, 4 and 6. Every step can be
repeated, so after a crash you start over.

1. **Refuse its requests** in the directory, then `store.freeze(tenant)`.
2. **Export it**, if the customer is owed a copy.
3. **`store.purge(tenant)`** deletes its events, subscriptions and admission. It
   throws while one of the tenant's reactions is running: try again. Reactions
   that haven't run never will, so let them finish first if they matter.
4. **Delete its read-model rows**, after the purge and never before it. A
   projection that was reading the tenant's events at that moment may still write
   a row, so delete them once more a little later.
5. **Delete its files** and whatever else the app keeps elsewhere.
6. **Take it out of the directory**, last, so a repeat still finds the cell.
7. **Backups** keep their copy until they expire. With a
   [key per customer](../../../docs/docs/guides/pii-encryption-at-rest.md#a-key-per-customer),
   deleting the key makes the sensitive fields in them unreadable.

Events of the cell itself (streams without a `:`) stay, so don't put a
customer's data in them.

## Keeping tenants apart

A cell decides **where** a tenant's data lives. It doesn't stop one tenant from
reading another's: if a query forgets its `WHERE tenant = …`, the cell won't
notice. Postgres can, with row-level security (RLS). Use both.

| | Cell | Row-level security |
|---|---|---|
| Is about | Hosting: which database schema a tenant lives in | Privacy: which rows a request may touch |
| Refuses | A write for a tenant the cell hasn't admitted, or has frozen | Any read or write of another tenant's rows |
| Applies to | Requests and workers | Requests |

Requests and workers connect as **two database users**. Workers own the tables,
so reactions and projections see every tenant. Requests connect as a user that
sees one tenant at a time.

1. As an administrator, create the user that requests connect as:

```sql
CREATE ROLE cell_web LOGIN PASSWORD '…';
```

2. As the user that owns the tables, run the script on each cell. Add your own
   read models to it, next to `invoices`:

```bash
sed -e 's/{{schema}}/us1/g; s/{{table}}/events/g; s/{{web}}/cell_web/g' \
  sql/web-access.sql | psql "$APP_DATABASE_URL"
```

3. Give the machine that user as `webConnection`. Its pool, a
   [`TenantPool`](examples/tenant-pool.ts), names the tenant to Postgres each time
   it hands out a connection. The machine wraps every request in
   `asTenant(tenant, …)`, after checking who is calling.

A forgotten filter then returns only the caller's rows, another tenant's stream
reads as empty, and a write to it is refused. A request without a tenant sees
nothing. [The tests](examples/tenant-access.spec.ts) try each of these.

**What it costs:** one more round trip each time a request takes a connection.
Two runs of [`tenant-access-cost.ts`](examples/tenant-access-cost.ts) on a laptop
(Postgres 18 in docker, 200,000 events of 200 tenants, 100,000 read-model rows):

| | Without | With |
|---|---|---|
| Load a stream, 1 at a time | 0.47–0.53 ms | 0.87–0.99 ms |
| Load a stream, 10 at once | 0.70–0.71 ms | 1.32–1.33 ms |
| Commit, 1 at a time | 0.78–0.83 ms | 1.01–1.09 ms |
| Commit, 10 at once | 2.00–2.03 ms | 2.30–2.35 ms |
| Read-model query | 7.1–15.1 ms | no clear difference |

It grows with the distance to the database, so measure it on yours. A state that
Act has in its cache still costs one query.

What it doesn't cover:

- **Injected SQL.** Whoever can run their own SQL as the web user can name
  another tenant. This catches mistakes in your code, so keep using parameters.
- **Act's cache.** A state that is already in memory is returned without asking
  Postgres. Keep checking the tenant in the URL, as the example does.
- **Workers.** They see every tenant, so a reaction that writes a read model must
  name the right one.
- **`seed`, `admit`, `freeze`, `purge` and `relocate`.** The web user can't run
  them. The owner does.
- **A connection pooler in transaction mode**, such as PgBouncer. It shares one
  connection between requests, which would mix up their tenants. Use session
  mode.
- **Streams of the cell itself**, without a `:`. A request can't see or write them.

Workers must **own the tables**, since Postgres doesn't apply policies to a
table's owner. Don't add `FORCE ROW LEVEL SECURITY`: reactions would silently
miss events.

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
  of every tenant. Give readers a login on a replica, where `LISTEN` doesn't
  work. It also keeps their slow queries away from the app.
- **Server logs** can hold the values of failed or slow statements. Keep them
  from readers.
- **Personal data outside sensitive fields.** Readers see `data` and `meta`, the
  actor's name included.
