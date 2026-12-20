/**
 * One machine of a cells recording, in a process of its own, as it would be in
 * production. record-cells.mts starts it, sends it what the simulated people
 * and the operator do, and gets back every store call it makes.
 *
 * The app's hooks module opens the real machine: `open({ cells, connection })`
 * returns `{ app, saas, request, read, calls, close }` (see record-cells.mts).
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { read_config } from "./config.mts";
import { TRACED, trace_call } from "./trace.mts";

process.env.LOG_LEVEL ||= "error";

const { name, cells, connection, hooks, source } = JSON.parse(process.argv[2]);
const root = resolve(fileURLToPath(import.meta.url), "../../../../..");
const { PostgresStore } = await import(pathToFileURL(`${root}/libs/act-pg/src/index.ts`).href);

// One clock for every process on this computer, finer than a millisecond.
const now = () => performance.timeOrigin + performance.now();
// The request a store call belongs to. Reactions start from a request too, and then go on without it.
const during = new AsyncLocalStorage<number>();
const BACKGROUND = ["subscribe", "claim", "ack", "block"];
const send = (record: Record<string, unknown>) => {
  const request = BACKGROUND.includes(String(record.op)) ? undefined : during.getStore();
  process.send?.({ record: { ...record, machine: name, ...(request ? { request } : {}) } });
};

// Every store this process opens reports its calls, with the cell it was for.
for (const method of [...TRACED, "admit", "freeze", "purge"]) {
  const original = PostgresStore.prototype[method];
  PostgresStore.prototype[method] = async function (...args: any[]) {
    const cell = this.config.cell;
    const started = now();
    const out = await original.apply(this, args);
    const t = now();
    const record = TRACED.includes(method)
      ? trace_call(method, args, out, started, t)
      : { t, started, op: method, tenant: args[0] };
    if (record) send({ ...record, cell });
    return out;
  };
}

const machine = await (await import(pathToFileURL(hooks).href)).open({ cells, connection });

// A sign-up and a lookup concern the whole database, so `cells` does them, not a store.
const { add, locate } = machine.saas;
machine.saas.add = async (tenant: string, details?: object) => {
  const started = now();
  const home = await add(tenant, details);
  send({ t: now(), started, op: "admit", tenant, cell: home.cell });
  return home;
};
machine.saas.locate = async (tenant: string) => {
  const started = now();
  const home = await locate(tenant);
  send({ t: now(), started, op: "locate", tenant, home, cell: cells[0] });
  return home;
};

const handlers: Record<string, (m: any) => Promise<unknown>> = {
  async request({ request, ask, by, of, stream, payload }) {
    const ref = { ask, who: by.name, tenant: by.tenant, of, stream };
    return during.run(request, async () => {
      send({ t: now(), op: "request", ...ref });
      const response: Response = await machine.request({ ask, by, of, stream, payload });
      const body = await response.text();
      // An action answers with its events, which the commit already shows.
      send({ t: now(), op: "answer", ...ref, status: response.status, ...(response.ok && stream ? {} : { body: body.slice(0, 400) }) });
      return { status: response.status, retry_after: Number(response.headers.get("retry-after") ?? 0) };
    });
  },
  async read({ cell, table, by }) {
    const ref = { op: "read", cell, table, who: by.name, tenant: by.tenant };
    try {
      send({ t: now(), ...ref, ...(await machine.read({ cell, table, by })) });
    } catch (error) {
      send({ t: now(), ...ref, error: (error as Error).message });
    }
  },
  async call({ call, args }) {
    send({ t: now(), op: "call", call, args });
    await machine.calls[call](...args);
    send({ t: now(), op: "called", call, args });
  },
  async close() {
    await machine.close();
    send({ t: now(), op: "stop" });
  },
};

process.on("message", async ({ id, kind, ...m }: any) => {
  try {
    process.send?.({ id, result: await handlers[kind](m) });
  } catch (error) {
    process.send?.({ id, error: String((error as Error).stack ?? error) });
  }
});

send({ t: now(), op: "start", cells });
process.send?.({ ready: read_config(machine.app, dirname(source), { tenants: true }) });
