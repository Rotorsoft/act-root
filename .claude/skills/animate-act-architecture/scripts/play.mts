/**
 * Plays an animation spec's scenarios against a built app: the generic driver.
 *
 * A spec (`docs/architecture/<app>.animation.json`) declares the people as
 * data. Each scenario is a list of steps, run in order:
 *
 *   { "mark": "Ada and Ben join the desk" }          a caption for this moment
 *   { "sleep": 600 }                                  wait, in ms
 *   { "do": "OpenTicket", "stream": "ticket-1",       call an action
 *     "actor": "customer 1", "payload": { ... } }
 *   { "parallel": [ step, ... ] }                     run steps at the same time
 *   { "chain": [ step, ... ] }                        run steps in order, as one step of a "parallel"
 *   { "until": { "rows": { "agents": 3 } } }          wait for a read model to hold N rows
 *   { "until": { "state": "Ticket", "stream": "ticket-1", "field": "agentId" },
 *     "as": "agent" }                                 wait for a state field, and name it
 *   { "external": "tracker", "down": true }           take an outside service down (or up)
 *   { "unblock": { "stream": "...", "stream_exact": true } }   app.unblock(...)
 *   { "repeat": 5, "every": 40, "step": { ... } }     run a step n times, with that pause in ms
 *                                                     after each; {n} in it counts from 1, or "from"
 *
 * A recorder can add kinds of its own: record-cells.mts lists the ones for cells.
 *
 * An actor is a role name ("customer 1", "supervisor"), whose id is
 * `{uuid:<name>}`, or `{ "id", "name" }`. Strings take templates:
 *
 *   {uuid:key}   the same random uuid every time for one key
 *   {date:+ms}   a Date that many ms from now
 *   {name:var}   the key whose uuid a bound name holds ("Ada" for an agent id)
 *   {var}        a value bound with "as"
 *
 * A string that is exactly one template becomes that value (a Date stays a
 * Date), so payloads keep the types the action's schema wants.
 */
import { randomUUID } from "node:crypto";

export type Step = Record<string, any>;
export type Scenario = { title: string; summary?: string; steps: Step[] };
export type Hooks = { projections?: () => Promise<Record<string, unknown[]>> };
export type Ctx = { sleep: (ms: number) => Promise<void>; mark: (label: string) => void };

/** Step kinds a recorder adds: each gets the step with its templates filled. */
export type MoreSteps = Record<string, (step: Step) => Promise<unknown>>;

const TEMPLATE = /\{(?:(uuid|date|name):)?([^{}]+)\}/g;

/** A player for one spec: its uuids, bound names and outside services live as long as the run. */
export function player(app: any, hooks: Hooks, down: Set<string>, more: MoreSteps = {}) {
  const uuids = new Map<string, string>();
  const vars = new Map<string, unknown>();
  const uuid = (k: string) => {
    let id = uuids.get(k);
    if (!id) uuids.set(k, (id = randomUUID()));
    return id;
  };
  const value = (kind: string | undefined, arg: string): unknown => {
    if (kind === "uuid") return uuid(arg);
    if (kind === "date") return new Date(Date.now() + Number(arg));
    if (kind === "name") {
      const id = vars.get(arg);
      return [...uuids].find(([, v]) => v === id)?.[0] ?? String(id);
    }
    if (!vars.has(arg)) throw new Error(`unbound name {${arg}}: bind it with "as" first`);
    return vars.get(arg);
  };
  const fill = (v: unknown): any => {
    if (typeof v === "string") {
      const whole = v.match(/^\{(?:(uuid|date|name):)?([^{}]+)\}$/);
      if (whole) return value(whole[1], whole[2]);
      return v.replace(TEMPLATE, (_, kind, arg) => String(value(kind, arg)));
    }
    if (Array.isArray(v)) return v.map(fill);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)]));
    return v;
  };
  const actor = (a: unknown) => (typeof a === "string" ? { id: uuid(a), name: a } : fill(a));

  async function wait(until: any, ctx: Ctx) {
    for (;;) {
      if (until.rows) {
        if (!hooks.projections) throw new Error("until.rows needs a hooks module with projections()");
        const tables = await hooks.projections();
        if (Object.entries(until.rows).every(([t, n]) => (tables[t]?.length ?? 0) >= (n as number))) return;
      } else if (until.state) {
        const { state } = await app.load(until.state, fill(until.stream));
        const v = state?.[until.field];
        if (v !== undefined && v !== null) return v;
      } else throw new Error(`unknown until: ${JSON.stringify(until)}`);
      await ctx.sleep(50);
    }
  }

  async function run(step: Step, ctx: Ctx): Promise<void> {
    const extra = Object.keys(step).find((k) => k in more);
    if (extra) await more[extra](fill(step));
    else if ("mark" in step) ctx.mark(step.mark);
    else if ("sleep" in step) await ctx.sleep(step.sleep);
    else if ("do" in step) await app.do(step.do, { stream: fill(step.stream), actor: actor(step.actor) }, fill(step.payload ?? {}));
    else if ("parallel" in step) await Promise.all(step.parallel.map((s: Step) => run(s, ctx)));
    else if ("chain" in step) for (const s of step.chain) await run(s, ctx);
    else if ("repeat" in step)
      for (let n = step.from ?? 1, left = step.repeat; left > 0; n++, left--) {
        await run(JSON.parse(JSON.stringify(step.step).replaceAll("{n}", String(n))), ctx);
        await ctx.sleep(step.every ?? 0);
      }
    else if ("until" in step) {
      const v = await wait(step.until, ctx);
      if (step.as) vars.set(step.as, v);
    } else if ("external" in step) step.down ? down.add(step.external) : down.delete(step.external);
    else if ("unblock" in step) await app.unblock(fill(step.unblock));
    else throw new Error(`unknown step: ${JSON.stringify(step)}`);
  }

  return async (scenario: Scenario, ctx: Ctx) => {
    for (const step of scenario.steps) await run(step, ctx);
  };
}
