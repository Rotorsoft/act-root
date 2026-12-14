/**
 * Runs a real Act app under an animation spec of simulated users and records
 * what the framework does, for the architecture player to replay.
 *
 *   cd packages/<app>
 *   npx tsx ../../.claude/skills/animate-act-architecture/scripts/record.mts \
 *     ../../docs/architecture/<app>.animation.json [--out trace.json]
 *
 * The app is the one its module builds, as shipped: same builder, same build
 * options, same orchestration (auto settle, one drain loop per lane), on an
 * in-memory store. The store is wrapped so every call the framework makes is
 * logged with its time: commits (with each event's cause), subscriptions
 * (correlation marking a target's work, with its lane and priority), claims
 * (a lane's batch and its leases), acks (watermarks advanced, timers set),
 * blocks, and the operator calls (reset, unblock, prioritize).
 *
 * The spec is JSON, with paths relative to the spec file:
 *   { app, title, subtitle,
 *     module, export?,             the module that builds the app
 *     env?: { NAME: value },       set before the app loads
 *     externals?: { id: { label, fetch? } },  outside services; `fetch` (a URL
 *                                  substring, or "*") stubs fetch for them, so a
 *                                  step can take one down
 *     hooks?,                      a module for what can't be data:
 *                                  setup() before the app loads, start() after,
 *                                  projections() the read models as plain rows
 *     scenarios: [{ title, summary, steps }] }   the steps play.mts runs
 * Scenarios run in order on one app and one store, so what each one leaves
 * behind is there for the next. The recorder snapshots projections() after
 * every batch a projection acks.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

process.env.LOG_LEVEL ||= "error";

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const spec_path = args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
if (!spec_path) {
  console.error("usage: record.mts <app>.animation.json [--out trace.json]");
  process.exit(1);
}
const spec = JSON.parse(readFileSync(spec_path, "utf8"));
const near = (p: string) => resolve(dirname(resolve(spec_path)), p);
const file = near(spec.module);

for (const [k, v] of Object.entries(spec.env ?? {})) process.env[k] = String(v);
// Keep the run's console quiet; the recording is the output.
const print = console.log;
console.log = () => {};
console.table = () => {};
// Outside services: a stubbed fetch answers for them, 503 while a step has one down.
const down = new Set<string>();
const real_fetch = globalThis.fetch;
const externals: [string, { label: string; fetch?: string }][] = Object.entries(spec.externals ?? {});
globalThis.fetch = (async (input: any, init?: any) => {
  const url = String(input?.url ?? input);
  const hit = externals.find(([, x]) => x.fetch && (x.fetch === "*" || url.includes(x.fetch)));
  if (!hit) return real_fetch(input, init);
  const status = down.has(hit[0]) ? 503 : 200;
  (globalThis as any).__archExternal?.(hit[0], status);
  return new Response(null, { status });
}) as typeof fetch;

const hooks = spec.hooks ? await import(pathToFileURL(near(spec.hooks)).href) : {};
await hooks.setup?.();

// The same file the repo maps @rotorsoft/act to (tsconfig.paths.json), so the
// store set here is the one the app uses.
const root = resolve(fileURLToPath(import.meta.url), "../../../../..");
const act = await import(pathToFileURL(`${root}/libs/act/src/index.ts`).href);
const { read_config } = await import("./config.mts");

// Every store call the framework makes, with its time.
const t0 = Date.now();
const trace: Record<string, unknown>[] = [];
let projections = new Set<string>(); // projection targets, known once the app loads
const at = () => Date.now() - t0;
const inner = new act.InMemoryStore();
const traced = new Proxy(inner, {
  get(target, prop, receiver) {
    const fn = Reflect.get(target, prop, receiver);
    if (typeof fn !== "function") return fn;
    const name = String(prop);
    return async (...a: any[]) => {
      const started = at();
      const out = await fn.apply(target, a);
      const t = at();
      switch (name) {
        case "commit":
          trace.push({
            t,
            op: "commit",
            events: (out as any[]).map((e) => {
              // A short human label when the payload has one (an agent's name, a ticket's title).
              const label = [e.data?.name, e.data?.title].find((v) => typeof v === "string");
              // The correlation id ties an action to everything its reactions commit after it.
              // Kept whole: an app's correlator may lead with a shared prefix (WolfDesk's starts with the actor).
              const correlation = e.meta?.correlation ? String(e.meta.correlation) : undefined;
              return { id: e.id, name: e.name, stream: e.stream, version: e.version, ...(correlation ? { correlation } : {}), ...(label ? { label: String(label).slice(0, 24) } : {}) };
            }),
            action: a[1]?.causation?.action?.name,
            actor: a[1]?.causation?.action?.actor?.name,
            cause: a[1]?.causation?.event?.id,
          });
          break;
        case "subscribe":
          if (!(a[0] as any[]).length) break;
          trace.push({
            t,
            op: "subscribe",
            streams: (a[0] as any[]).map((s) => ({ stream: s.stream, lane: s.lane ?? "default", priority: s.priority ?? 0, mark: s.correlated_at })),
          });
          break;
        case "claim":
          if ((out as any[]).length)
            trace.push({
              t,
              started,
              op: "claim",
              lane: a[4] ?? "default",
              by: a[2],
              lease_ms: a[3],
              leases: (out as any[]).map((l) => ({ stream: l.stream, at: l.at, retry: l.retry, lagging: l.lagging })),
            });
          break;
        case "ack":
          trace.push({ t, op: "ack", leases: (a[0] as any[]).map((l) => ({ stream: l.stream, at: l.at, retry: l.retry, due: l.due, lane: l.lane })) });
          // A projection's batch is done: snapshot its read model, as the app stores it.
          if (hooks.projections && (a[0] as any[]).some((l) => projections.has(l.stream)))
            trace.push({ t: at(), op: "projection", tables: await hooks.projections() });
          break;
        case "block":
          trace.push({ t, op: "block", leases: (a[0] as any[]).map((l) => ({ stream: l.stream, at: l.at, error: String(l.error ?? "") })) });
          break;
        case "reset":
        case "unblock":
        case "prioritize":
        case "defer":
          trace.push({ t, op: name, input: a[0], value: a[1], count: out });
          break;
      }
      return out;
    };
  },
});
act.store(traced as any);

// The app, as its module builds it.
const mod = await import(pathToFileURL(file).href);
const pick = spec.export;
const app: any = pick ? mod[pick] : Object.values(mod).find((v: any) => v?.registry && typeof v?.do === "function");
if (!app?.registry) {
  console.error(`no built Act exported by ${file}; name it with "export" in the spec`);
  process.exit(1);
}

projections = new Set(read_config(app, dirname(file)).projections);
await hooks.start?.(app);
const { player } = await import("./play.mts");
const play = player(app, hooks, down);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ctx = {
  sleep,
  mark: (label: string, extra: Record<string, unknown> = {}) => trace.push({ t: at(), op: "mark", label, ...extra }),
};
// Outside calls the fetch stub answers (a webhook receiver, a mail server).
(globalThis as any).__archExternal = (id: string, status: number) => trace.push({ t: at(), op: "external", id, status });
// Scenarios run one after another on the same app and store, so the data accumulates.
for (const [i, s] of spec.scenarios.entries()) {
  trace.push({ t: at(), op: "scenario", i, title: s.title, summary: s.summary });
  await play(s, ctx);
}

// Let the framework finish what's due, then stop.
let last = trace.length;
for (let quiet = 0; quiet < 6; ) {
  await sleep(250);
  quiet = trace.length === last ? quiet + 1 : 0;
  last = trace.length;
}

const out = {
  app: spec.app,
  title: spec.title,
  subtitle: spec.subtitle,
  externals: Object.fromEntries(externals.map(([id, x]) => [id, x.label])),
  scenarios: spec.scenarios.map((s: any) => ({ title: s.title, summary: s.summary })),
  source: relative(root, file),
  started: t0, // epoch ms of t = 0, so timers' due times read as "in 1 h"
  spec: relative(root, resolve(spec_path)),
  recorded: new Date().toISOString(),
  config: read_config(app, dirname(file)),
  trace,
};
const out_path = opt("out");
if (out_path) writeFileSync(out_path, JSON.stringify(out));
else print(JSON.stringify(out));
console.error(`recorded ${trace.length} store calls in ${(at() / 1000).toFixed(1)} s`);
process.exit(0);
