/**
 * Proves that machines and tenants can come, go and move while customers work:
 * every machine is a process of its own, under load all the time.
 *
 * Run against the docker Postgres on :5431. It takes about a minute, prints what
 * it checked, and exits with 1 when something doesn't hold:
 *
 *   npx tsx recipes/scaling/cells/examples/elastic.ts
 */
import { setTimeout as sleep } from "node:timers/promises";
import { Pool } from "pg";
import { database, ordinary } from "../../../../libs/act-pg/test/database.js";
import { Lost, MachineProcess } from "./machines.js";
import { migrate } from "./migrate.js";

const SECONDS = Number(process.env.PHASE_SECONDS ?? 6);
const CLIENTS = 16;
const CELLS = ["el1", "el2", "el3", "el4"];
const server = {
  host: "localhost",
  port: 5431,
  connectionTimeoutMillis: 10_000,
};
// An ordinary user, so Postgres keeps the tenants apart meanwhile.
const app = { ...server, ...(await ordinary(await database("elastic"))) };
const admin = new Pool({
  ...app,
  user: "postgres",
  password: "postgres",
  max: 3,
});
const pick = <T>(from: readonly T[]) =>
  from[Math.floor(Math.random() * from.length)];

const clean = async () => {
  for (const schema of [...CELLS, "act", "el_log"])
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
};

// --- machines -------------------------------------------------------------

const machines: MachineProcess[] = []; // what the load balancer knows
const killed: string[] = [];
let started = 0;
async function launch(kind: string, cells: string[], worker = true) {
  const name = `${kind}-${++started}`;
  const machine = new MachineProcess({
    name,
    cells,
    worker,
    connection: { ...app, application_name: name, max: cells.length + 6 },
  });
  await machine.ready;
  return machine;
}
const join = async (cells: string[]) => {
  const machine = await launch("machine", cells);
  machines.push(machine);
  return machine;
};
const leave = async (machine: MachineProcess) => {
  machines.splice(machines.indexOf(machine), 1);
  await machine.stop();
};
const crash = async (machine: MachineProcess) => {
  killed.push(machine.setup.name);
  await machine.kill(); // the load balancer finds out by itself
  const at = machines.indexOf(machine);
  if (at >= 0) machines.splice(at, 1);
};

// Once per cell, after a machine has seeded it: logs each delivery of a receipt
// with the machine that made it.
const prepare = (cell: string) =>
  admin.query(`
    CREATE TRIGGER delivered AFTER INSERT OR UPDATE ON ${cell}.receipts
    FOR EACH ROW EXECUTE FUNCTION el_log.delivered()`);

// --- customers ------------------------------------------------------------

const tenants: string[] = [];
const done = new Set<string>(); // "stream/version": the customer saw it succeed
const unknown = new Set<string>(); // no answer, or an error
const answers = new Map<string, number>();
const note = (what: string) => answers.set(what, (answers.get(what) ?? 0) + 1);

async function request(
  tenant: string,
  action: string,
  stream: string,
  body: object
): Promise<boolean> {
  const key = `${tenant}:${stream}/${action === "sendInvoice" ? 0 : 1}`;
  for (;;) {
    const machine = pick(machines);
    if (!machine) {
      await sleep(5);
      continue;
    }
    try {
      const status = await machine.order(
        "request",
        tenant,
        action,
        stream,
        body
      );
      if (status === 200) {
        done.add(key);
        return true;
      }
      if (status === 421) continue; // another group serves this cell
      note(`answered ${status}`);
      if (status !== 503) {
        unknown.add(key);
        return false;
      }
      await sleep(20); // moving
    } catch (error) {
      if (!(error instanceof Lost)) throw error;
      note("machine died");
      unknown.add(key);
      return false;
    }
  }
}
let open = true;
let invoices = 0;
const customer = async () => {
  while (open) {
    const [tenant, stream] = [pick(tenants), `inv-${invoices++}`];
    if (await request(tenant, "sendInvoice", stream, { amount: 10 }))
      await request(tenant, "payInvoice", stream, {});
  }
};
async function signUp(count: number) {
  for (let i = 0; i < count; i++) {
    const tenant = `t${tenants.length}`;
    const status = await pick(machines).order("signup", tenant);
    if (status !== 201) throw new Error(`${tenant}: signup gave ${status}`);
    tenants.push(tenant);
  }
}

// --- the operator, who moves tenants all the time --------------------------

let operator: MachineProcess;
let moving = true;
let moves = 0;
const home = async (tenant: string) => {
  const { rows } = await admin.query<{ cell: string; moving: boolean }>(
    `SELECT cell, frozen_at IS NOT NULL AS moving FROM act.tenants WHERE tenant = $1`,
    [tenant]
  );
  return rows[0];
};
async function until(what: string, attempt: () => Promise<unknown>) {
  let last: unknown;
  for (const end = Date.now() + 60_000; Date.now() < end; await sleep(50))
    try {
      return await attempt();
    } catch (error) {
      last = error; // a reaction is running, or the operator died
    }
  throw new Error(`${what} never worked: ${last}`);
}
const mover = async () => {
  while (moving) {
    const tenant = pick(tenants);
    const { cell: from } = await home(tenant);
    const to = pick(operator.setup.cells.filter((c) => c !== from));
    await until(`moving ${tenant}`, async () => {
      const place = await home(tenant);
      if (place.cell !== to || place.moving)
        await operator.order("move", tenant, to);
    });
    await until(`clearing ${tenant}`, () =>
      operator.order("clear", tenant, from)
    );
    moves++;
  }
};

// --- what must hold -------------------------------------------------------

type Event = { cell: string; stream: string; version: number; name: string };
async function look() {
  const union = (sql: (cell: string) => string) =>
    CELLS.map(sql).join(" UNION ALL ");
  const [events, deliveries, rows, places, blocked] = await Promise.all([
    admin.query<Event>(
      union(
        (c) => `SELECT '${c}' AS cell, stream, version, name FROM ${c}.events`
      )
    ),
    admin.query<{ stream: string; machine: string }>(
      "SELECT stream, machine FROM el_log.deliveries ORDER BY n"
    ),
    admin.query<{ cell: string; stream: string }>(
      union(
        (c) => `SELECT '${c}' AS cell, stream FROM ${c}.invoices WHERE paid`
      )
    ),
    admin.query<{ tenant: string; cell: string; moving: boolean }>(
      "SELECT tenant, cell, frozen_at IS NOT NULL AS moving FROM act.tenants"
    ),
    admin.query<{ stream: string }>(
      union((c) => `SELECT stream FROM ${c}.events_streams WHERE blocked`)
    ),
  ]);
  const by = new Map<string, string[]>();
  for (const { stream, machine } of deliveries.rows)
    by.set(stream, [...(by.get(stream) ?? []), machine]);
  const paid = events.rows.filter((e) => e.name === "InvoicePaid");
  return {
    events: events.rows,
    paid,
    by,
    rows: new Set(rows.rows.map((r) => `${r.cell}/${r.stream}`)),
    places: places.rows,
    blocked: blocked.rows,
  };
}
const repeated = (by: Map<string, string[]>) =>
  [...by].filter(([, machines]) => machines.length > 1);

// --- the story ------------------------------------------------------------

const failures: string[] = [];
const check = (what: string, wrong: unknown[]) => {
  console.log(`${wrong.length ? "FAILED" : "ok    "} ${what}`);
  if (wrong.length)
    failures.push(`${what}: ${JSON.stringify(wrong.slice(0, 5))}`);
};
let before = { done: 0, moves: 0 };
async function phase(what: string, act: () => Promise<unknown>) {
  const start = Date.now();
  await act();
  await sleep(Math.max(0, SECONDS * 1000 - (Date.now() - start)));
  console.log(
    `${what}: ${done.size - before.done} commits, ${moves - before.moves} tenants moved, machines ${machines.map((m) => `${m.setup.name}[${m.setup.cells.join(" ")}]`).join(" ")}`
  );
  before = { done: done.size, moves };
}

await clean();
await admin.query(`
  CREATE SCHEMA el_log;
  CREATE TABLE el_log.deliveries (
    n bigserial PRIMARY KEY, stream text NOT NULL, machine text NOT NULL);
  CREATE FUNCTION el_log.delivered() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER AS $$
  BEGIN
    INSERT INTO el_log.deliveries (stream, machine)
    VALUES (NEW.stream, current_setting('application_name'));
    RETURN NULL;
  END $$;
  GRANT USAGE ON SCHEMA el_log TO "${app.user}";`);

try {
  const three = CELLS.slice(0, 3);
  await migrate({ cells: three, connection: app });
  const mixed = [await join(three)];
  for (const cell of three) await prepare(cell);
  mixed.push(await join(three));
  operator = await launch("operator", three, false);
  await signUp(24);
  const customers = Array.from({ length: CLIENTS }, customer);
  const movers = [mover()];

  await phase("two machines", async () => {});
  await phase("one more machine", async () => mixed.push(await join(three)));
  await phase("a new cell, and sign-ups into it", async () => {
    await migrate({ cells: CELLS, connection: app });
    mixed.push(await join(CELLS));
    await prepare(CELLS[3]);
    const old = operator;
    operator = await launch("operator", CELLS, false);
    await old.stop();
    for (let i = 0; i < 8; i++) {
      const tenant = `t${tenants.length}`;
      const status = await mixed[3].order("signup", tenant);
      if (status !== 201) throw new Error(`${tenant}: signup gave ${status}`);
      tenants.push(tenant);
    }
  });
  await phase("split into two groups", async () => {
    await Promise.all([
      join(CELLS.slice(0, 2)),
      join(CELLS.slice(0, 2)),
      join(CELLS.slice(2)),
      join(CELLS.slice(2)),
    ]);
    for (const machine of mixed) await leave(machine);
  });
  const calm = repeated((await look()).by);
  check("nothing was delivered twice before the first crash", calm);

  await phase("one machine of each group crashes", async () => {
    const one_of = (cell: string) =>
      machines.find((m) => m.setup.cells.includes(cell))!;
    await Promise.all([one_of(CELLS[0]), one_of(CELLS[3])].map(crash));
    await sleep(1000);
    await Promise.all([join(CELLS.slice(0, 2)), join(CELLS.slice(2))]);
  });
  await phase("the operator crashes in the middle of a move", async () => {
    const next = await launch("operator", CELLS, false);
    while (!operator.busy) await sleep(1);
    const dead = operator;
    operator = next; // no await since it was busy, so it still is
    await crash(dead);
  });

  moving = false;
  await Promise.all(movers);
  open = false;
  await Promise.all(customers);
  const quiet = Date.now();
  let now = await look();
  const behind = () =>
    now.paid.filter(
      (e) => !now.by.has(e.stream) || !now.rows.has(`${e.cell}/${e.stream}`)
    );
  while (behind().length && Date.now() - quiet < 60_000) {
    await sleep(100);
    now = await look();
  }
  console.log(
    `reactions caught up ${Date.now() - quiet} ms after the last one`
  );

  const at = new Map<string, number>();
  for (const { stream, version } of now.events)
    at.set(`${stream}/${version}`, (at.get(`${stream}/${version}`) ?? 0) + 1);
  const twice = repeated(now.by);
  check(
    `all ${done.size} commits that customers saw succeed are there, once`,
    [...done].filter((key) => at.get(key) !== 1)
  );
  check(
    "nothing is there that nobody asked for",
    [...at.keys()].filter((key) => !done.has(key) && !unknown.has(key))
  );
  check(
    `each of the ${now.paid.length} payments got its receipt and its row`,
    behind()
  );
  check(
    `the ${twice.length} receipts sent twice were first sent by a machine that crashed`,
    twice.filter(([, by]) => !killed.includes(by[0]))
  );
  const place = new Map(now.places.map((p) => [p.tenant, p.cell]));
  check(
    `each of the ${tenants.length} tenants is in one cell, the one \`locate\` names`,
    [
      ...now.places.filter((p) => p.moving),
      ...now.events.filter((e) => place.get(e.stream.split(":")[0]) !== e.cell),
      ...tenants.filter((t) => !place.has(t)),
    ]
  );
  check("no reaction is blocked", now.blocked);
  console.log(
    `${moves} moves. Without a clear answer: ${unknown.size} of ${done.size + unknown.size} requests. ${JSON.stringify(Object.fromEntries(answers))}`
  );
} finally {
  open = moving = false;
  for (const machine of [...machines, operator!])
    if (machine?.alive) await machine.kill();
  if (!process.env.KEEP) await clean();
  await admin.end();
}
for (const failure of failures) console.error(failure);
process.exit(failures.length ? 1 : 0);
