/**
 * Records an app that serves many tenants from a few cells, on machines that
 * come and go. record.mts hands over to it when the spec has `cells`.
 *
 * Each machine is a process of its own (machine.mts) that opens the app's real
 * machine. All of them share one Postgres database, made for the recording and
 * dropped after it. The recording holds every store call with the machine that
 * made it and the cell it was for, every request with its answer, and the read
 * models of a cell after each batch it acks.
 *
 * On top of what record.mts reads, the spec has:
 *   cells: ["us1", "us2"]          the cells, in the order they are drawn
 *   readModels: { table: [columns] }   the tables of a cell to show; the first column is the key
 *   replay: { "slow": 0.04 }       recorded ms per ms of playback
 *   people: { "Ann": "acme", "a visitor": null }   who asks, and for which tenant
 * and its steps can be:
 *   { "start": "machine 1", "cells": [...] }     start a machine (default: every cell)
 *   { "stop": "machine 1" }                      shut it down cleanly
 *   { "ask": "sendInvoice", "by": "Ann", "stream": "inv-1", "payload": {...},
 *     "of": "acme", "on": "machine 2" }          a request. `of` is the tenant it asks about,
 *                                                the person's own by default. Without `on`, the
 *                                                machines take turns, as behind a load balancer.
 *                                                A 503 is sent again after its Retry-After.
 *                                                Any other refusal needs "expect": <status>.
 *   { "read": "invoices", "cell": "us1", "by": "Ann" }   read a whole table as that person
 *   { "call": "move", "args": ["acme", "us2"] }  something the operator does
 *   { "frozen": "acme" }                         wait until that tenant is frozen, in the middle of a move
 * `until.rows` names a table with its cell: { "us1.invoices": 2 }.
 *
 * The hooks module exports `open({ cells, connection })`, which returns:
 *   app                                 the Act of one cell, to read its reactions from
 *   saas                                what act-pg's `cells` returned, which the machine calls for
 *                                       every sign-up and lookup
 *   request({ ask, by, of, stream, payload })   answers as the web side does (a Response)
 *   read({ cell, table, by })           { sql, rows }
 *   calls: { name(...args) }            what an operator can do
 *   close()
 * and, when the app has tables of its own, `prepare({ cells, connection })` to create them.
 */
import { type ChildProcess, fork } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { open_database } from "./cell-database.mts";
import { player } from "./play.mts";
import type { TraceRecord } from "./trace.mts";

type Running = { name: string; process: ChildProcess; send: (kind: string, m?: object) => Promise<any> };

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../../..");
const now = () => performance.timeOrigin + performance.now();
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function record_cells(spec: any, spec_path: string, out_path?: string) {
  const near = (p: string) => resolve(dirname(spec_path), p);
  const database = await open_database(`anim_${spec.app.toLowerCase().replace(/\W+/g, "_")}`);
  const t0 = now();
  const trace: (TraceRecord & { t: number })[] = [];
  const machines: Running[] = [];
  const homes = new Map<string, string>();
  let config: unknown;

  // The read models of a cell, after a change. Reads asked for meanwhile share the next one.
  const read_tables = async (cell: string) =>
    Object.fromEntries(
      await Promise.all(
        Object.entries(spec.readModels as Record<string, string[]>).map(async ([table, columns]) => [
          table,
          await database.query(`SELECT ${columns.map((c) => `"${c}"`).join(", ")} FROM "${cell}"."${table}" ORDER BY 1`),
        ])
      )
    );
  const reading = new Map<string, Promise<void>>();
  const snapshot = (cell: string) => {
    if (reading.has(cell)) return;
    reading.set(
      cell,
      sleep(5).then(async () => {
        reading.delete(cell);
        trace.push({ t: now(), op: "tables", cell, tables: await read_tables(cell) });
      })
    );
  };

  // A tenant admitted in another cell than before has moved: read what arrived there.
  const moves: Promise<void>[] = [];
  const arrived = async (tenant: string, from: string, to: string, t: number) => {
    const events = await database.query(`SELECT id, name, stream, version FROM "${to}".events WHERE tenant = $1 ORDER BY id`, [tenant]);
    trace.push({ t, op: "moved", tenant, from, to, events });
  };
  const frozen = new Set<string>();
  const keep = (record: any) => {
    if (record.op === "freeze") frozen.add(record.tenant);
    if (record.op === "admit") {
      const from = homes.get(record.tenant);
      if (from && from !== record.cell) moves.push(arrived(record.tenant, from, record.cell, record.started));
      homes.set(record.tenant, record.cell);
      frozen.delete(record.tenant);
    }
    trace.push(record);
    if (record.op === "ack") snapshot(record.cell);
    if (record.op === "called") for (const cell of spec.cells) snapshot(cell);
  };

  const start = async (name: string, cells: string[]) => {
    const child = fork(`${here}/machine.mts`, [
      JSON.stringify({ name, cells, connection: database.connection, hooks: near(spec.hooks), source: near(spec.module) }),
    ]);
    const answers = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
    let next = 0;
    await new Promise<void>((ready, failed) => {
      child.on("exit", (code) => code && failed(new Error(`${name} exited with ${code}`)));
      child.on("message", (m: any) => {
        if (m.record) keep(m.record);
        else if (m.ready) {
          config ??= m.ready;
          ready();
        } else {
          const waiting = answers.get(m.id);
          answers.delete(m.id);
          if (m.error) waiting?.reject(new Error(`${name}: ${m.error}`));
          else waiting?.resolve(m.result);
        }
      });
    });
    machines.push({
      name,
      process: child,
      send: (kind, m) =>
        new Promise((resolve, reject) => {
          answers.set(++next, { resolve, reject });
          child.send({ id: next, kind, ...m });
        }),
    });
  };
  const stop = async (name: string) => {
    const [machine] = machines.splice(machines.findIndex((m) => m.name === name), 1);
    await machine.send("close");
    machine.process.kill();
  };

  let turn = 0;
  let requests = 0;
  const pick = (name?: string) => {
    const machine = name ? machines.find((m) => m.name === name) : machines[turn++ % machines.length];
    if (!machine) throw new Error(`${name ?? "a machine"} isn't running`);
    return machine;
  };
  const person = (name: string) => {
    if (!(name in spec.people)) throw new Error(`unknown person ${name}: add them to "people"`);
    return { id: name, name, ...(spec.people[name] ? { tenant: spec.people[name] } : {}) };
  };
  const ask = async (step: any): Promise<void> => {
    const by = person(step.by);
    const { stream, payload, of = by.tenant } = step;
    const { status, retry_after } = await pick(step.on).send("request", { request: ++requests, ask: step.ask, by, of, stream, payload });
    if (status === 503) {
      await sleep(retry_after * 1000);
      return ask(step);
    }
    if (status >= 400 && status !== step.expect) throw new Error(`${step.ask} by ${step.by} was answered ${status}`);
  };

  const projections = async () =>
    Object.fromEntries(
      (await Promise.all((spec.cells as string[]).map(async (cell) => Object.entries(await read_tables(cell)).map(([table, rows]) => [`${cell}.${table}`, rows])))).flat()
    );
  const play = player(undefined, { projections }, new Set(), {
    start: (s) => start(s.start, s.cells ?? spec.cells),
    stop: (s) => stop(s.stop),
    ask,
    read: (s) => pick(s.on).send("read", { cell: s.cell, table: s.read, by: person(s.by) }),
    call: (s) => pick(s.on).send("call", { call: s.call, args: s.args }),
    frozen: async (s) => {
      while (!frozen.has(s.frozen)) await sleep(1);
    },
  });
  const ctx = { sleep, mark: (label: string) => void trace.push({ t: now(), op: "mark", label }) };

  try {
    const { prepare } = await import(pathToFileURL(near(spec.hooks)).href);
    await prepare?.({ cells: spec.cells, connection: database.connection });
    for (const [i, s] of spec.scenarios.entries()) {
      trace.push({ t: now(), op: "scenario", i, title: s.title, summary: s.summary });
      await play(s, ctx);
    }
    // Let the reactions finish what's left.
    for (let last = -1; last !== trace.length; ) {
      last = trace.length;
      await sleep(1000);
    }
    await Promise.all(moves);
  } finally {
    const played = trace.length;
    await Promise.all([...machines].map((m) => stop(m.name)));
    trace.length = played; // the curtain, not the play
    await database.close();
  }

  const out = {
    app: spec.app,
    title: spec.title,
    subtitle: spec.subtitle,
    ...(spec.replay ? { replay: spec.replay } : {}),
    cells: spec.cells,
    people: spec.people,
    scenarios: spec.scenarios.map((s: any) => ({ title: s.title, summary: s.summary })),
    source: relative(root, near(spec.module)),
    started: Math.round(t0),
    spec: relative(root, spec_path),
    recorded: new Date().toISOString(),
    config,
    trace: in_order(trace, t0),
  };
  if (out_path) writeFileSync(out_path, JSON.stringify(out));
  else console.log(JSON.stringify(out));
  console.error(`recorded ${trace.length} calls on ${spec.cells.length} cells in ${((now() - t0) / 1000).toFixed(1)} s`);
}

/**
 * The records of every machine in one order, in ms from the start. Another
 * machine can hear of a commit before the one that made it gets its answer, so
 * a commit goes before the first record that already knows its events.
 */
function in_order(trace: (TraceRecord & { t: number })[], t0: number) {
  const committed = new Set<string>();
  for (const r of trace as any[]) {
    if (r.op !== "commit") continue;
    for (const e of r.events) committed.add(`${r.cell}#${e.id}`);
    const id = r.events.at(-1).id;
    for (const x of trace as any[]) {
      const knows = x.cell === r.cell && ((x.op === "subscribe" && x.streams.some((s: any) => s.mark >= id)) || (x.op === "ack" && x.leases.some((l: any) => l.at >= id)));
      if (knows && x.t <= r.t) r.t = x.t - 0.001;
    }
  }
  // What the tenant committed after its move is a commit of its own.
  for (const r of trace as any[]) if (r.op === "moved") r.events = r.events.filter((e: any) => !committed.has(`${r.to}#${e.id}`));
  return trace
    .sort((a, b) => a.t - b.t)
    .map(({ t, started, ...r }: any) => ({ t: Math.round((t - t0) * 10) / 10, ...r }));
}
