# Cells across databases

[Cells](../cells/README.md) put many customers in one Postgres. When one database
isn't enough, run several. Each one is a whole deployment of its own, as before.
In front of them sits a **directory**: a small table that says which database
each customer lives in.

```text
              request ─▶ edge ─▶ directory: acme → west
                           │
            ┌──────────────┴──────────────┐
            ▼                             ▼
   east: machines, cells          west: machines, cells
   act.tenants: zeta → ea1        act.tenants: acme → we2
```

Nothing in Act changes. A database still knows nothing of the others, and its
`act.tenants` still says which of its cells a customer is in. The directory only
picks the database.

## When to reach for it

- One Postgres is full: of commits, of storage, or of connections. More cells in
  the same database add room for customers, not for commits
  ([How big a cell](../cells/README.md#how-big-a-cell)).
- Customers have to live in a region, or one wants a database of its own.
- A problem, a release or a restore should touch fewer customers than one database
  holds.

With one database that copes, stay there: the directory is one more thing to run
and back up, and moving a customer between databases costs more than moving it
between cells.

## The pieces

| Piece | What it is | In the example |
|---|---|---|
| Directory | A table `tenant → database` in a small database of its own. Sign-ups and moves write it; every request reads it | [`directory.ts`](examples/directory.ts) |
| Edge | The one door: checks who is calling, reads the directory, sends the request on | [`edge.ts`](examples/edge.ts) |
| Deployment | One database, its cells and its machines, exactly as in the cells recipe | [`deployment.ts`](examples/deployment.ts) |
| Mover | Moves a customer from one database to another, in steps it can repeat | [`move.ts`](examples/move.ts) |
| Placement | Which database takes the next sign-up, by load | [`placement.ts`](examples/placement.ts) |

The example runs every deployment in one process to keep it short. In
production each is a group of machines behind its own load balancer, and the edge
reaches it over the network.

## The directory

`migrateDirectory` in [`directory.ts`](examples/directory.ts) creates it:

```sql
CREATE SCHEMA IF NOT EXISTS directory;
CREATE TABLE IF NOT EXISTS directory.databases (
  name text PRIMARY KEY,
  accepting boolean NOT NULL DEFAULT true);   -- takes sign-ups
CREATE TABLE IF NOT EXISTS directory.tenants (
  tenant text PRIMARY KEY,
  database text NOT NULL REFERENCES directory.databases (name),  -- serves its requests
  ready boolean NOT NULL DEFAULT false,       -- false while a sign-up is under way
  moving_from text REFERENCES directory.databases (name),        -- set while a move
  moving_to text REFERENCES directory.databases (name),          -- is under way
  joined_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((moving_from IS NULL) = (moving_to IS NULL)));
```

It holds one row per customer, and nothing about them but where they are. Every
request reads one row by its key, so it stays small and fast. It can be the only
table in its database, or a schema in any Postgres you already run, but not one of
the deployments: then that one database's outage takes every customer with it.

**Never keep its answer.** An edge that remembers "acme is in east" sends acme's
requests to east after acme has moved. Read it on every request. One row by its
key costs a fraction of a millisecond. If you must save the reads, keep an answer
for a few seconds at most, and treat every refusal below as "the answer is old".

**It is the one thing every customer shares.** If it is down, nobody can be
routed. Run it as you run anything every request needs: a Postgres with a standby.
Its rows are few, so a failover is quick.

## Routing a request

1. **Directory:** which database. No row means no such customer: 404.
2. **Database:** its machines' load balancer. From here on it is the cells recipe:
   the machine asks `locate` for the cell, and serves it or answers 421.
3. **If the answer is a refusal, ask the directory again** and send it once more
   to the database it names now.

| The deployment answers | It means | The edge |
|---|---|---|
| 404 | The customer isn't in this database: it moved away | Reads the directory again |
| 421 | Another group of machines serves its cell | Reads the directory again; still the same database, so passes it on, for that deployment's load balancer to send to the right group |
| 503 | It is frozen: a move is under way | Reads the directory again; still the same database, so passes the 503 on, with `Retry-After` |
| a refused commit | It moved, in the middle of this request (the machine turns it into a 503) | Same as 503 |

None of these committed anything, so sending the request again is safe. A request
that is answered by a database the directory no longer names is passed on as it
is: the edge never loops.

**A refusal never means "sign this customer up".** Only a sign-up adds a customer.
After a move and `purge`, the old database knows nothing of the customer. A
request routed there by an old answer gets a 404 and nothing more. If anything
turned that 404 into a sign-up, the customer would start again there, empty, while
its events sit in the other database. The edge in the example signs up only on
`POST /signup`, and the deployments' own `/signup` is closed behind it.

## Signing up

1. **Write the directory** (`directory.claim`): pick a database among those that
   take sign-ups, and insert the row with `ON CONFLICT DO NOTHING`. Then read the
   row back: whatever is there now is the customer's database.
2. **Add the customer there** (`saas.add` in that database, `deployment.onboard` in
   the example): its own placement rule picks the cell.
3. **Mark the row ready** (`directory.ready`).

**Two sign-ups of one customer at once** both pick a database, but only one insert
wins. Both read the winner's row back and add the customer to the same database.
`saas.add` can be repeated, and inside one database sign-ups take turns, so the
customer gets one cell. The spec signs one customer up six times at once, with
`pick` alternating between databases: it ends up in one.

**A crash between steps 1 and 2** leaves a row that isn't ready, and nothing in the
database. Requests get a 503: the edge never adds a customer from a request.
Either the customer signs up again, which finds the row and finishes step 2, or a
sweep does it for every row that has stayed unready for a while
(`finishSignUps` in [`edge.ts`](examples/edge.ts)). Run it every minute or so.

**A crash between steps 2 and 3** is the same: step 2 again changes nothing, and
step 3 follows.

## Moving a customer to another database

`mover.moveTenant(tenant, to)` in [`move.ts`](examples/move.ts) does it. Every step
can be repeated, so after a crash run it again, or run `mover.finishMoves()` for
every move the directory says is under way.

| Step | What it does | Requests get |
|---|---|---|
| 0. intend | The directory records the move (`moving_from`, `moving_to`) | Served by `from` |
| 1. copy | `relocate(tenant, from, to)`: freezes it in `from`, copies its events and its reactions' places into `to`, where it arrives frozen | 503 from `from` |
| 2. point | The directory names `to` | 503 from `to` |
| 3. admit | `to.admit(tenant)` | Served by `to` |
| 4. purge | Repeats in `to` any `forget` that reached `from` as the copy finished, then `from.purge(tenant)` and its read-model rows in `from` | Served by `to` |
| 5. settle | The directory forgets the move | Served by `to` |

The customer is frozen from step 1 to step 3, so every request gets a 503 with
`Retry-After` and nothing is half done. Other customers work on in both databases.

**One mover at a time per customer.** The mover holds a lock in the directory for
the whole move. A mover that dies lets go of it, because the lock dies with its
connection. A second mover meanwhile throws, and can try again.

**Read models fill themselves.** `relocate` copies the events with new ids in
`to`, and its projections see them as new. Nothing commits there to wake them, so
the workers' poll finds them (every 10 seconds in the example). A reaction with a
target per customer, such as the receipts, keeps its place: what it sent in `from`
isn't sent again in `to`.

**What isn't an event stays in `from`,** such as rows a reaction wrote. Step 4
deletes the customer's read-model rows there. Copy any you need before that, as in
[the cells recipe](../cells/README.md#moving-a-customer).

**`relocate` between databases needs** a connection to each at once, as the
same ordinary user the machines use, and the right to create temporary tables in
`to`'s database. A large customer holds up `to`'s other commits while the copy goes
in. Between two cells of one database, 100,000 events took about 4 seconds
([numbers](../../../libs/act-pg/PERFORMANCE.md)); between databases the events also
cross the network first, before the lock. Choose a quiet moment for large ones.

### Calling a move off

**Before step 2,** `mover.callOff(tenant)`: it deletes the copy in `to`, with any
read-model rows its projections wrote there, admits the customer in `from` again,
and the directory forgets the move. Nothing was lost: `from` still has everything.

**From step 2 on,** requests go to `to`, which may already have taken commits that
`from` doesn't have. Finish the move, then move the customer back. `callOff`
refuses.

## Placing customers by load

A database is full when its Postgres is, and a count of customers doesn't say
when that is: one busy customer can do more than a hundred quiet ones. Watch three
numbers per database:

| Number | Where it comes from | Full when |
|---|---|---|
| Commits per second | `act_events_committed_total` from [act-otel](../../../libs/act-otel/README.md), with `instrument(app, { labels: { cell } })` on every machine | Near what that Postgres was measured to take |
| Storage | `pg_database_size(current_database())` | Near the disk, or the size you can still restore in your window |
| Reaction lag | Targets with events they haven't handled: `at < correlated_at` in each cell's `events_streams` | Growing, rather than going up and down |

In Prometheus, give each deployment's scrape job a `database` label, then:

```promql
sum by (database) (rate(act_events_committed_total[5m]))
```

[`placement.ts`](examples/placement.ts) reads the same numbers straight from the
machines and the database, for a setup without Prometheus:

- **`gauge(deployment)`** returns one database's load.
- **`review(directory, loads, limits)`** closes each database that is past a limit
  to sign-ups, and opens it again when it isn't. Its customers carry on either way.
  It never closes the last open one: sign-ups failing is a page, not a rule.
- **`leastLoaded(...)`** is a `pick` for the edge: the open database with the
  fewest commits per second, then the fewest customers.
- **`busiest(deployment)`** lists the customers with the most commits lately. Move
  a few of those out of a full database: they free the most for the least copying.

Closing a database to sign-ups is cheap and safe, so close it early. Moving
customers out is the slower answer, for a database that is already full.

## Operating it

| Question | Answer |
|---|---|
| Where does a customer live? | `SELECT database FROM directory.tenants WHERE tenant = $1`, then `locate` in that database |
| How many customers per database? | `directory.counts()` |
| Is a database full? | `review` above, or the three numbers in your dashboards |
| Is a move stuck? | `directory.moving()`, then `mover.finishMoves()` |
| Did a sign-up stop halfway? | `directory.unfinished(seconds)`, then `finishSignUps` |

**Migrations** run per database, once per cell, as in the cells recipe:
`migrate({ cells, connection })` against each database's own connection. A new
database is migrated before the directory hears of it (`directory.add(name)`).

**Upgrade one database at a time.** Each one is a deployment of its own: migrate it,
roll its machines, watch it, then go on to the next. While a database's machines
are all away, the edge answers 503 for its customers, and the others carry on. The
proof restarts each in turn under load. Leave moves between two databases for when
both run the same version.

**Back up each database, and the directory.** Restoring one database touches only
its customers. The directory is small, so back it up often. A directory restored
from an older backup can name the wrong database for customers that moved since.
That isn't dangerous: a request routed by it gets a 404, and nothing is
recreated. To put it right, `mover.reconcile()` reads every database's
`act.tenants` and points each customer at the one database where it works. It
leaves alone, and returns, what it can't decide: a customer frozen in both
databases by a move the directory no longer remembers. Both hold the same
events: the copy went in whole, and nothing commits while a customer is frozen.
So keep either. Record the move in the directory from the one you keep, then call
it off, as the spec does. Rows that aren't events, such as receipts, are only in
the database it came from, so keep that one if you can tell.

**Erasing a customer** is the cells recipe's `erase` in its database, then
`directory.remove(tenant)`, in that order, so that no request finds a row for a
customer that is half erased. If it stops between the two, run `remove` again:
until then a sign-up of the same name finds the old row and is told it is done.

## What it gives up

- **No transaction or query spans two databases.** A commit is in one database.
  A report over every customer goes to a warehouse, fed by projections or exports
  from each database. A customer that must see another's data in the same commit
  has to live in the same database.
- **A customer that outgrows a database** is still one customer: moving it moves
  the problem. Close the books, archive or partition its streams
  ([the scaling recipes](../README.md)), or give it a database of its own.
- **The directory is a dependency of every request.** It is small and simple, but
  it must be up.
- **A move freezes the customer for the length of the copy,** and leaves its
  read models briefly behind in the new database.

## Proof

[`examples/elastic.ts`](examples/elastic.ts) runs two databases behind the edge
with 16 customers sending invoices and payments all the time, plus two clients
that keep old answers and go straight to a database. A mover, a process of its own,
moves customers back and forth between the databases the whole time. Meanwhile:
sign-ups, each sent twice at once; a sign-up that stops after the directory; the
busier database closed to sign-ups and its busiest customers moved out; the mover
killed before each of the five steps of a move, and a new one finishing them; and
each database restarted in turn.

```bash
npx tsx recipes/scaling/cells-across-databases/examples/elastic.ts
```

A run on a laptop, with the docker Postgres:

```text
ok     the mover was killed before copy, point, admit, purge, settle
ok     all 83851 commits that customers saw succeed are there, once
ok     nothing is there that nobody asked for
ok     each of the 41551 payments got one receipt and its row, in its database
ok     each of the 27 tenants is in one database, the one the directory names, and works
ok     no move is left under way
ok     no sign-up is left unfinished
ok     no reaction is blocked
409 moves. Without a clear answer: 59 of 83910 requests.
```

Every request without a clear answer came from the clients that skip the
directory: they got a 404 or a 503, as they should, and none of them created
anything. Through the edge, every request was answered 200 in the end; 6,972
times it was a 503 first, while a customer moved or a database restarted. After
the load stopped, the read models of the last customers moved took 28 seconds to
catch up: nothing commits in the new database to wake them, so they wait for the
workers' poll.

[`examples/across.spec.ts`](examples/across.spec.ts) checks each piece on its own:
sign-ups (repeated, at once, crashed), refusals that never sign anyone up, a move
with its events, reactions and read models, a move stopped before each step and
finished, a move called off, a request that a move overtakes, one mover at a time,
placement by load, a directory restored from an older backup, and that every
customer is served by exactly one database, the one the directory names.
