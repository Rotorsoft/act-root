/**
 * Proves that tenants can move between databases while customers work, through
 * a mover that is killed in the middle of its moves: no commit a customer saw
 * succeed is lost or repeated, no receipt is sent twice, and no tenant ends up
 * in a database the directory doesn't name, empty or not.
 *
 * Two deployments, `east` and `west`, each a database of its own, and the
 * directory in a third, on the docker Postgres on :5431. It takes about a
 * minute, prints what it checked, and exits with 1 when something doesn't hold:
 *
 *   npx tsx recipes/scaling/cells-across-databases/examples/elastic.ts
 */
import "./quiet.js";
import { type ChildProcess, fork } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { database, ordinary } from "../../../../libs/act-pg/test/database.js";
import { type OpenDeployment, openDeployment } from "./deployment.js";
import { migrateDirectory, directory as openDirectory } from "./directory.js";
import { finishSignUps, openEdge } from "./edge.js";
import type { MoverMessage, MoverSetup } from "./mover-process.js";
import { busiest, gauge, leastLoaded, review } from "./placement.js";

const SECONDS = Number(process.env.PHASE_SECONDS ?? 6);
const CLIENTS = 16;
const STALE_CLIENTS = 2;
const CELLS = { east: ["xe1", "xe2"], west: ["xw1", "xw2"] } as const;
type Name = keyof typeof CELLS;
const NAMES = Object.keys(CELLS) as Name[];
const server = {
  host: "localhost",
  port: 5431,
  connectionTimeoutMillis: 10_000,
};
const login = async (name: string) => ({
  ...server,
  ...(await ordinary(await database(name))),
});
const logins = {
  directory: await login("xdirectory"),
  east: await login("xeast_elastic"),
  west: await login("xwest_elastic"),
};
const superuser = (of: (typeof logins)[keyof typeof logins]) =>
  new Pool({ ...of, user: "postgres", password: "postgres", max: 3 });
const admins = {
  directory: superuser(logins.directory),
  east: superuser(logins.east),
  west: superuser(logins.west),
};
const pick = <T>(from: readonly T[]) =>
  from[Math.floor(Math.random() * from.length)];
const user = (request: Request) => {
  const tenant = request.headers.get("x-tenant");
  if (!tenant) throw new Error("no user");
  return { id: "u1", name: "Ann", tenant };
};

const clean = async () => {
  await admins.directory.query("DROP SCHEMA IF EXISTS directory CASCADE");
  for (const name of NAMES)
    for (const schema of [...CELLS[name], "act", "el_log"])
      await admins[name].query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
};

// --- the directory and the deployments -------------------------------------

const directoryPool = new Pool({ ...logins.directory, max: 8 });
const directory = openDirectory(directoryPool);
const deployments = new Map<string, OpenDeployment>();
let loads = new Map<string, Awaited<ReturnType<ReturnType<typeof gauge>>>>();
const edge = openEdge({
  directory,
  deployments,
  user,
  pick: leastLoaded(() => loads),
});
const deploy = async (name: Name) => {
  const opened = await openDeployment({
    name,
    cells: [...CELLS[name]],
    connection: logins[name],
    user,
  });
  deployments.set(name, opened);
  return opened;
};
// As on an upgrade: the edge answers 503 while the deployment is away.
const restart = async (name: Name) => {
  const old = deployments.get(name)!;
  deployments.delete(name);
  await old.close();
  await deploy(name);
};

// Logs each delivery of a receipt, in the database that made it.
const prepare = async (name: Name) => {
  await admins[name].query(`
    CREATE SCHEMA el_log;
    CREATE TABLE el_log.deliveries (
      n bigserial PRIMARY KEY, stream text NOT NULL);
    CREATE FUNCTION el_log.delivered() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER AS $$
    BEGIN
      INSERT INTO el_log.deliveries (stream) VALUES (NEW.stream);
      RETURN NULL;
    END $$;`);
  for (const cell of CELLS[name])
    await admins[name].query(`
      CREATE TRIGGER delivered AFTER INSERT OR UPDATE ON ${cell}.receipts
      FOR EACH ROW EXECUTE FUNCTION el_log.delivered()`);
};

// --- the mover, a process of its own ---------------------------------------

class Mover {
  private _child: ChildProcess;
  private _next = 0;
  private readonly _waiting = new Map<
    number,
    { resolve: () => void; reject: (error: Error) => void }
  >();
  readonly ready: Promise<void>;
  readonly exited: Promise<void>;
  alive = true;
  /** Killed when it is about to take this step. */
  killAt: string | undefined;
  killedAt: string | undefined;

  constructor() {
    const setup: MoverSetup = {
      directory: logins.directory,
      sides: NAMES.map((name) => ({
        name,
        cells: [...CELLS[name]],
        connection: logins[name],
      })),
    };
    this._child = fork(
      fileURLToPath(new URL("./mover-process.ts", import.meta.url)),
      {
        execArgv: ["--import", "tsx"],
        env: {
          ...process.env,
          LOG_LEVEL: process.env.LOG_LEVEL ?? "fatal",
          MOVER: JSON.stringify(setup),
        },
      }
    );
    this.exited = new Promise((resolve) =>
      this._child.once("exit", () => {
        this.alive = false;
        for (const { reject } of this._waiting.values())
          reject(new Error("the mover is gone"));
        this._waiting.clear();
        resolve();
      })
    );
    this.ready = new Promise((resolve, reject) => {
      this._child.on("message", (message: MoverMessage) => {
        if ("ready" in message) resolve();
        else if ("step" in message) {
          if (this.killAt === message.step) {
            this.killedAt = message.step;
            this._child.kill("SIGKILL");
          }
        } else {
          const waiting = this._waiting.get(message.id);
          this._waiting.delete(message.id);
          if ("error" in message) waiting?.reject(new Error(message.error));
          else waiting?.resolve();
        }
      });
      this._child.once("exit", () => reject(new Error("the mover is gone")));
    });
  }

  move(tenant: string, to: string) {
    if (!this.alive) return Promise.reject(new Error("the mover is gone"));
    const id = this._next++;
    return new Promise<void>((resolve, reject) => {
      this._waiting.set(id, { resolve, reject });
      this._child.send({ id, tenant, to }, () => {});
    });
  }

  async stop() {
    this._child.disconnect();
    await this.exited;
  }
}

// --- customers --------------------------------------------------------------

const tenants: string[] = [];
const done = new Set<string>(); // "stream/version": the customer saw it succeed
const unknown = new Set<string>(); // no answer, or an error
const answers = new Map<string, number>();
const note = (what: string) => answers.set(what, (answers.get(what) ?? 0) + 1);
const post = (
  web: {
    request: (path: string, init: RequestInit) => Response | Promise<Response>;
  },
  tenant: string,
  action: string,
  stream: string,
  body: object
) =>
  Promise.resolve(
    web.request(`/api/${tenant}/actions/${action}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-tenant": tenant,
        "x-stream": stream,
      },
      body: JSON.stringify(body),
    })
  );

async function request(
  tenant: string,
  action: string,
  stream: string,
  body: object
): Promise<boolean> {
  const key = `${tenant}:${stream}/${action === "sendInvoice" ? 0 : 1}`;
  for (;;) {
    let status: number;
    try {
      status = (await post(edge.web, tenant, action, stream, body)).status;
    } catch {
      note("no answer");
      unknown.add(key);
      return false;
    }
    if (status === 200) {
      done.add(key);
      return true;
    }
    note(`answered ${status}`);
    if (status !== 503) {
      unknown.add(key);
      return false;
    }
    await sleep(20); // moving, or its deployment is restarting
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
// An edge that kept the directory's answer for a while, and sends the request
// straight to that deployment. It must never find, or make, a tenant that has
// left: the deployment answers 404 or 503.
const stale = async () => {
  while (open) {
    const tenant = pick(tenants);
    const entry = await directory.find(tenant);
    await sleep(50 + Math.random() * 200);
    const deployment = entry && deployments.get(entry.database);
    if (!deployment) continue;
    const stream = `inv-${invoices++}`;
    const key = `${tenant}:${stream}/0`;
    try {
      const { status } = await post(
        deployment.machine.web,
        tenant,
        "sendInvoice",
        stream,
        { amount: 1 }
      );
      note(`stale ${status}`);
      (status === 200 ? done : unknown).add(key);
    } catch {
      unknown.add(key);
    }
  }
};
const signUp = async (tenant: string) => {
  const { status } = await edge.web.request("/signup", {
    method: "POST",
    headers: { "x-tenant": tenant },
  });
  if (status !== 201 && status !== 200)
    throw new Error(`${tenant}: signup gave ${status}`);
  if (!tenants.includes(tenant)) tenants.push(tenant);
  return status;
};
const signUpMany = async (count: number) => {
  for (let i = 0; i < count; i++) await signUp(`t${tenants.length}`);
};

// --- the operator, who moves tenants all the time ----------------------------

let mover!: Mover; // assigned before the story starts
let moving = true;
let moves = 0;
const moveOne = async (tenant: string, to: string) => {
  // A move the mover died in is finished by the next one: wait for it.
  for (;;) {
    try {
      await mover.move(tenant, to);
      moves++;
      return;
    } catch {
      await sleep(50);
    }
  }
};
const shuffle = async () => {
  while (moving) {
    const tenant = pick(tenants);
    const entry = await directory.find(tenant);
    if (!entry?.ready || entry.moving_to) continue;
    await moveOne(tenant, entry.database === "east" ? "west" : "east");
  }
};
const replaceMover = async () => {
  mover = new Mover();
  await mover.ready;
};

// --- what must hold -----------------------------------------------------------

type Event = {
  database: string;
  cell: string;
  stream: string;
  version: number;
};
async function look() {
  const per = await Promise.all(
    NAMES.map(async (name) => {
      const union = (sql: (cell: string) => string) =>
        CELLS[name].map(sql).join(" UNION ALL ");
      const [events, deliveries, rows, places, blocked] = await Promise.all([
        admins[name].query<Event & { name: string }>(
          union(
            (c) =>
              `SELECT '${name}' AS database, '${c}' AS cell, stream, version, name FROM ${c}.events`
          )
        ),
        admins[name].query<{ stream: string }>(
          "SELECT stream FROM el_log.deliveries"
        ),
        admins[name].query<{ stream: string }>(
          union((c) => `SELECT stream FROM ${c}.invoices WHERE paid`)
        ),
        admins[name].query<{ tenant: string; cell: string; frozen: boolean }>(
          "SELECT tenant, cell, frozen_at IS NOT NULL AS frozen FROM act.tenants"
        ),
        admins[name].query<{ stream: string }>(
          union((c) => `SELECT stream FROM ${c}.events_streams WHERE blocked`)
        ),
      ]);
      return { name, events, deliveries, rows, places, blocked };
    })
  );
  const routes = new Map(
    (
      await admins.directory.query<{ tenant: string; database: string }>(
        "SELECT tenant, database FROM directory.tenants"
      )
    ).rows.map(({ tenant, database }) => [tenant, database])
  );
  const sent = new Map<string, number>();
  for (const { deliveries } of per)
    for (const { stream } of deliveries.rows)
      sent.set(stream, (sent.get(stream) ?? 0) + 1);
  const events = per.flatMap(({ events }) => events.rows);
  return {
    events,
    paid: events.filter((e) => e.name === "InvoicePaid"),
    sent,
    rows: new Set(
      per.flatMap(({ name, rows }) =>
        rows.rows.map((r) => `${name}/${r.stream}`)
      )
    ),
    places: per.flatMap(({ name, places }) =>
      places.rows.map((p) => ({ ...p, database: name }))
    ),
    blocked: per.flatMap(({ blocked }) => blocked.rows),
    routes,
  };
}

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
  const counts = await directory.counts();
  console.log(
    `${what}: ${done.size - before.done} commits, ${moves - before.moves} tenants moved, tenants ${NAMES.map((n) => `${n}=${counts.get(n) ?? 0}`).join(" ")}`
  );
  before = { done: done.size, moves };
}
const gauges = new Map<string, () => ReturnType<ReturnType<typeof gauge>>>();
const measure = async () => {
  const read = await Promise.all(NAMES.map((name) => gauges.get(name)!()));
  loads = new Map(read.map((load) => [load.database, load]));
  return read;
};

await clean();
const killedAt: string[] = [];
try {
  await migrateDirectory(admins.directory);
  await admins.directory.query(
    `GRANT USAGE ON SCHEMA directory TO "${logins.directory.user}";
     GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA directory TO "${logins.directory.user}";`
  );
  for (const name of NAMES) {
    await deploy(name);
    await prepare(name);
    await directory.add(name);
    // Each deployment's machine is in this process, so its /metrics is too.
    gauges.set(name, gauge(deployments.get(name)!));
  }
  await measure();
  await signUpMany(16);
  await replaceMover();
  const customers = [
    ...Array.from({ length: CLIENTS }, customer),
    ...Array.from({ length: STALE_CLIENTS }, stale),
  ];
  const shuffling = shuffle();

  await phase("customers work, tenants move between databases", async () => {});
  await phase("sign-ups, each one sent twice at once", async () => {
    for (let i = 0; i < 6; i++) {
      const tenant = `t${tenants.length}`;
      await Promise.all([signUp(tenant), signUp(tenant)]);
    }
  });
  await phase(
    "a sign-up stops after the directory, and the sweep finishes it",
    async () => {
      const tenant = `t${tenants.length}`;
      await directory.claim(tenant, (accepting) => pick(accepting));
      if ((await finishSignUps({ directory, deployments }, 0)) !== 1)
        failures.push(`${tenant}: the sweep didn't finish its sign-up`);
      tenants.push(tenant);
    }
  );
  await phase(
    "the busier database stops taking sign-ups, and its busiest tenants move out",
    async () => {
      await measure();
      await sleep(2000);
      const read = await measure();
      const quieter = Math.min(...read.map((l) => l.commitsPerSecond));
      // Full past the quieter one's rate: only the busier one closes.
      const decisions = await review(directory, read, {
        commitsPerSecond: quieter,
        bytes: Number.MAX_SAFE_INTEGER,
        lagging: Number.MAX_SAFE_INTEGER,
      });
      const closed = decisions
        .filter((d) => d.reasons.length)
        .map((d) => d.database);
      const opened = NAMES.filter((n) => !closed.includes(n));
      console.log(
        `  ${closed.join(" ")} full: ${decisions.flatMap((d) => d.reasons).join(", ")}`
      );
      const signed: string[] = [];
      for (let i = 0; i < 4; i++) {
        const tenant = `t${tenants.length}`;
        await signUp(tenant);
        signed.push(tenant);
      }
      for (const tenant of signed) {
        const at = (await directory.find(tenant))?.database;
        if (closed.length && !opened.includes(at as Name))
          failures.push(`${tenant} signed up in ${at}, which was full`);
      }
      for (const name of closed)
        for (const { tenant } of await busiest(deployments.get(name)!, {
          limit: 3,
        })) {
          const entry = await directory.find(tenant);
          if (entry?.database === name && !entry.moving_to)
            await moveOne(tenant, opened[0]);
        }
      for (const name of NAMES) await directory.accept(name, true);
    }
  );
  for (const step of ["copy", "point", "admit", "purge", "settle"])
    await phase(`the mover is killed before "${step}"`, async () => {
      const dying = mover;
      dying.killAt = step;
      await dying.exited;
      killedAt.push(dying.killedAt!);
      await replaceMover(); // finishes the move the other one left
    });
  await phase("east restarts, as on an upgrade", () => restart("east"));
  await phase("west restarts, as on an upgrade", () => restart("west"));

  moving = false;
  await shuffling;
  open = false;
  await Promise.all(customers);
  await mover.stop();
  const quiet = Date.now();
  let now = await look();
  const behind = () =>
    now.paid.filter(
      (e) =>
        !now.sent.has(e.stream) || !now.rows.has(`${e.database}/${e.stream}`)
    );
  // Workers poll every 10 seconds, so read models of a moved tenant may wait.
  while (behind().length && Date.now() - quiet < 60_000) {
    await sleep(200);
    now = await look();
  }
  console.log(
    `reactions caught up ${Date.now() - quiet} ms after the last one`
  );

  const at = new Map<string, number>();
  for (const { stream, version } of now.events)
    at.set(`${stream}/${version}`, (at.get(`${stream}/${version}`) ?? 0) + 1);
  check(
    `the mover was killed before ${killedAt.join(", ")}`,
    killedAt.length === 5 ? [] : killedAt
  );
  check(
    `all ${done.size} commits that customers saw succeed are there, once`,
    [...done].filter((key) => at.get(key) !== 1)
  );
  check(
    "nothing is there that nobody asked for",
    [...at.keys()].filter((key) => !done.has(key) && !unknown.has(key))
  );
  check(
    `each of the ${now.paid.length} payments got one receipt and its row, in its database`,
    [...behind(), ...now.paid.filter((e) => now.sent.get(e.stream) !== 1)]
  );
  const tenantOf = (stream: string) => stream.split(":")[0];
  check(
    `each of the ${tenants.length} tenants is in one database, the one the directory names, and works`,
    [
      ...tenants.filter(
        (t) =>
          now.places.filter((p) => p.tenant === t).length !== 1 ||
          now.places.find((p) => p.tenant === t)?.database !== now.routes.get(t)
      ),
      ...now.places.filter((p) => p.frozen),
      ...now.events.filter(
        (e) => now.routes.get(tenantOf(e.stream)) !== e.database
      ),
    ]
  );
  check("no move is left under way", await directory.moving());
  check("no sign-up is left unfinished", await directory.unfinished(0));
  check("no reaction is blocked", now.blocked);
  console.log(
    `${moves} moves. Without a clear answer: ${unknown.size} of ${done.size + unknown.size} requests. ${JSON.stringify(Object.fromEntries(answers))}`
  );
} finally {
  open = moving = false;
  if (mover?.alive) await mover.stop();
  for (const deployment of deployments.values()) await deployment.close();
  if (!process.env.KEEP) await clean();
  await directoryPool.end();
  for (const admin of Object.values(admins)) await admin.end();
}
for (const failure of failures) console.error(failure);
process.exit(failures.length ? 1 : 0);
