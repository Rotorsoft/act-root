/**
 * Reads what Act will run from a built app: lanes with their budgets, and every
 * reaction with its trigger events, target, lane, priority, retries and backoff.
 * Shared by extract.mts and record.mts so both read an app the same way.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(import.meta.url), "../../../../..");
const { DEFAULT_STREAM_LIMIT, DEFAULT_EVENT_LIMIT, DEFAULT_LEASE_MILLIS } = await import(
  `${root}/libs/act/src/internal/config.ts`
);

export type ReactionConfig = {
  id: string;
  handler: string;
  on: string[];
  target: string;
  dynamic?: true;
  lane: string;
  priority?: number;
  maxRetries: number;
  backoff?: unknown;
  blockOnError?: false;
  projection?: string;
  framework?: true;
  defer?: string;
};

export type AppConfig = {
  lanes: { name: string; leaseMillis: number; streamLimit: number }[];
  eventLimit: number;
  events: string[];
  /** Each action's state, by name. */
  actions: Record<string, string>;
  projections: string[];
  reactions: ReactionConfig[];
};

// A dynamic resolver runs on a placeholder event; STREAM and data fields come
// back as {stream} and {data.field} in the target template.
// In a cell, a stream starts with its tenant, which comes back as {tenant}.
const placeholder = (name: string, stream: string) => ({
  id: 0,
  name,
  stream,
  version: 0,
  created: new Date(0),
  data: new Proxy({}, { get: (_, k) => (typeof k === "string" ? `DATA.${k}` : undefined) }),
  meta: { correlation: "", causation: {} },
});
const template = (s: unknown) =>
  typeof s === "string" ? s.replace(/TENANT:STREAM|STREAM/g, "{stream}").replace(/TENANT/g, "{tenant}").replace(/DATA\.(\w+)/g, "{data.$1}") : undefined;

/**
 * Reads a built Act. `source_dir` is scanned for timers the runtime can't show.
 * With `tenants`, streams are named `<tenant>:<rest>`.
 */
export function read_config(app: any, source_dir: string, { tenants = false } = {}): AppConfig {
  // Handlers are wrapped at build, so their code isn't readable here. Scan the
  // app's own source instead: a `.defer(` right before `.do(... function name`,
  // or a `DeferSignal` inside `function name`. One hidden in a helper is missed.
  const sources = readdirSync(source_dir, { recursive: true })
    .map(String)
    .filter((f) => /\.(m?ts|m?js)$/.test(f) && !f.includes("node_modules"))
    .map((f) => readFileSync(join(source_dir, f), "utf8"))
    .join("\n");
  const deferred = (name: string) => {
    const at = sources.indexOf(`function ${name}(`);
    if (at < 0) return false;
    const before = sources.slice(Math.max(0, at - 160), at);
    const ends = ["\n  .to(", "\n}\n", "\n  .on("].map((m) => sources.indexOf(m, at)).filter((i) => i > at);
    const body = sources.slice(at, Math.min(at + 1500, ...ends));
    return /\.defer\(/.test(before) || /DeferSignal/.test(body);
  };

  const reactions = new Map<string, ReactionConfig>();
  const projections = new Set<string>();
  for (const [event, reg] of Object.entries(app.registry.events) as [string, any][]) {
    for (const [name, r] of reg.reactions as Map<string, any>) {
      let resolved: any;
      const dynamic = typeof r.resolver === "function";
      try {
        resolved = dynamic ? r.resolver(placeholder(event, tenants ? "TENANT:STREAM" : "STREAM")) : r.resolver;
      } catch {
        resolved = undefined;
      }
      const target = template(resolved?.target) ?? "?";
      const fold = name.endsWith("_fold");
      if (fold) projections.add(target);
      const id = `${name}@${target}`;
      const seen = reactions.get(id);
      if (seen) {
        seen.on.push(event);
        continue;
      }
      reactions.set(id, {
        id,
        handler: name,
        on: [event],
        target,
        ...(dynamic ? { dynamic: true as const } : {}),
        lane: resolved?.lane ?? "default",
        ...(resolved?.priority ? { priority: resolved.priority } : {}),
        maxRetries: r.options.maxRetries,
        ...(r.options.backoff ? { backoff: r.options.backoff } : {}),
        ...(r.options.blockOnError === false ? { blockOnError: false as const } : {}),
        ...(fold ? { projection: target } : {}),
        ...(name.startsWith("__") ? { framework: true as const } : {}),
        ...(deferred(name) ? { defer: "timer" } : {}),
      });
    }
  }
  return {
    lanes: [
      { name: "default", leaseMillis: DEFAULT_LEASE_MILLIS, streamLimit: DEFAULT_STREAM_LIMIT },
      ...app.lanes.map((l: any) => ({
        name: l.name,
        leaseMillis: l.leaseMillis ?? DEFAULT_LEASE_MILLIS,
        streamLimit: l.streamLimit ?? DEFAULT_STREAM_LIMIT,
      })),
    ],
    eventLimit: DEFAULT_EVENT_LIMIT,
    events: Object.keys(app.registry.events),
    actions: Object.fromEntries(Object.entries(app.registry.actions).map(([a, st]: [string, any]) => [a, st.name])),
    projections: [...projections],
    reactions: [...reactions.values()],
  };
}
