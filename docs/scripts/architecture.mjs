#!/usr/bin/env node
/**
 * Architecture animations: replays docs/architecture/<app>.recording.json,
 * recorded runs of real Act apps, on the docs site and as video. The sibling
 * of flows.mjs: a flow map shows an app's domain (actions, events, reactions);
 * a recording shows Act running it (commits, correlation, lanes, batches,
 * leases, retries, timers, blocks), call by call. Recordings are made by the
 * animate-act-architecture skill's record.mts.
 *
 * Every caption is worked out here, from the recording, and narrated: the
 * `lines` command lists them in <app>.voice.json, architecture-voice.py renders
 * a clip per line into docs/architecture/voice/, and the page embeds the clips.
 *
 *   node scripts/architecture.mjs build                    every recording -> static/architecture/<name>.html + index.html
 *   node scripts/architecture.mjs lines                    write <app>.voice.json for every recording (then run architecture-voice.py)
 *   node scripts/architecture.mjs render <recording> <out.html> [--standalone]
 *   node scripts/architecture.mjs video <name> [--out file.mp4|file.gif] [--size 1920x1080] [--speed 1]
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CELL_OPS, cell_captions, speak_cells } from "./architecture-cells.mjs";
import { record } from "./record.mjs";

const DOCS = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SPECS = join(DOCS, "architecture");
const VOICE = join(SPECS, "voice");
const OUT = join(DOCS, "static", "architecture");
const OPS = ["commit", "subscribe", "claim", "ack", "block", "reset", "unblock", "prioritize", "defer", "mark", "external", "scenario", "projection"];


/** Returns the problems that make a recording unplayable. */
export function validate(rec) {
  const problems = [];
  if (!rec.config?.lanes?.length) problems.push("no config.lanes: record with record.mts");
  if (!rec.config?.reactions) problems.push("no config.reactions: record with record.mts");
  if (!Array.isArray(rec.trace) || !rec.trace.length) problems.push("an empty trace");
  let last = -Infinity;
  for (const [i, r] of (rec.trace ?? []).entries()) {
    if (!OPS.includes(r.op) && !(rec.cells && CELL_OPS.includes(r.op))) problems.push(`trace[${i}]: unknown op ${r.op}`);
    if (!(r.t >= last)) problems.push(`trace[${i}]: out of time order`);
    last = r.t;
  }
  const lanes = new Set((rec.config?.lanes ?? []).map((l) => l.name));
  for (const r of rec.config?.reactions ?? []) if (!lanes.has(r.lane)) problems.push(`reaction ${r.handler} rides undeclared lane ${r.lane}`);
  return problems;
}

// ---------------- captions ----------------

/** What the narrator says for a caption: no markup, and stream names read as words. */
export function speakable(say) {
  return say
    .replace(/\*\*|\*|`/g, "")
    .replace(/__autoclose__:/g, "autoclose for ")
    // a short prefix is an acronym, spelled out so the voice doesn't swallow a letter:
    // sla:ticket-1 reads "ess ell ay for ticket 1"
    .replace(/\b([a-z]{2,3}):([a-z]+-\d+)/g, (_, p, s) => `${p.split("").map((c) => LETTERS[c] ?? c).join(" ")} for ${s}`)
    .replace(/\b([a-z]+):([a-z]+-\d+)/g, "$1 for $2")
    .replace(/\b([a-z]+)-(\d+)\b/g, "$1 $2")
    .replace(/app\.unblock/g, "app dot unblock")
    .replace(/\b([a-z]+(?:-[a-z]+)+)\b/g, (m) => m.replace(/-/g, " "))
    .replace(/\b([A-Z][a-z]+)([A-Z][a-z]+)\b/g, "$1 $2")
    .replace(/✕|⏱/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(^|[.!?]\s+)([a-z])/g, (_, a, b) => a + b.toUpperCase());
}
const LETTERS = { a: "ay", b: "bee", c: "see", d: "dee", e: "ee", f: "eff", g: "gee", h: "aitch", i: "eye", j: "jay", k: "kay", l: "ell", m: "em", n: "en", o: "oh", p: "pee", q: "cue", r: "ar", s: "ess", t: "tee", u: "you", v: "vee", w: "double you", x: "ex", y: "why", z: "zee" };
const key = (text) => createHash("sha1").update(text).digest("hex").slice(0, 12);

/**
 * The captions of every scenario, in order: a title card, the spec's
 * chapter marks, and the first time Act does each thing (explained once across
 * the whole sequence, so later scenarios only explain what's new).
 */
export function captions(rec) {
  if (rec.cells) return in_order(cell_captions(rec), (say) => speakable(speak_cells(say, rec.cells)));
  const cfg = rec.config;
  const lanes = cfg.lanes.map((l) => l.name);
  const others = lanes.filter((l) => l !== "default");
  const ext = (id) => (rec.externals?.[id] ?? id).toLowerCase();
  const pattern = (target) => new RegExp(`^${target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace("\\{stream\\}", "(.+)")}$`);
  const sourceOf = (stream) => { for (const r of cfg.reactions) if (r.target !== "{stream}" && r.target.includes("{stream}")) { const m = stream.match(pattern(r.target)); if (m) return m[1]; } return undefined; };
  const framework = (stream) => stream.startsWith("__autoclose__:");
  const seen = new Set();
  const out = [];
  const once = (id, t, say, focus, rows) => { if (!seen.has(id)) { seen.add(id); out.push({ t, say, focus, ...(rows ? { rows } : {}) }); } };
  const handler = (target) => { const r = cfg.reactions.find((c) => pattern(c.target).test(target) && (c.target !== "{stream}" || !sourceOf(target))); return r?.handler.startsWith("__") ? "the close policy" : r?.handler; };
  const wait = (ms) => (ms >= 86_400_000 ? `${Math.round(ms / 86_400_000)} days` : ms >= 3_000_000 ? `${Math.round(ms / 3_600_000)} hour${Math.round(ms / 3_600_000) === 1 ? "" : "s"}` : ms >= 60_000 ? `${Math.round(ms / 60_000)} minutes` : `${Math.max(1, Math.round(ms / 1000))} seconds`);
  const parked = new Map(); // target -> due, while a timer holds it
  const committed = [];     // every event so far, to tell which reaction a wake belongs to
  // The reaction that runs next on a target: the one whose trigger is the first event after its watermark.
  const waking = (target, at) => {
    const src = sourceOf(target);
    const candidates = cfg.reactions.filter((c) => c.target !== "{stream}" && pattern(c.target).test(target));
    const next = committed.find((e) => e.id > at && e.stream === src && candidates.some((c) => c.on.includes(e.name)));
    const c = next && candidates.find((x) => x.on.includes(next.name));
    return c ? (c.handler.startsWith("__") ? "the close policy" : c.handler) : handler(target);
  };
  const latest = new Map(); // source stream -> its newest event name
  // The close policy runs only on the events that can retire a stream, and the config lists them.
  const closing = new Set(cfg.reactions.filter((c) => c.framework || c.handler.startsWith("__")).flatMap((c) => c.on));
  // What a stream holds, by its state's name ("the ticket"), from the action that last wrote it.
  const kind = new Map();
  const what = (stream) => (kind.has(stream) ? `the ${kind.get(stream).toLowerCase()}` : `\`${stream}\``);
  const span = (ms) => (ms >= 86_400_000 ? `${Math.round(ms / 86_400_000)}-day` : wait(ms));
  for (const r of rec.trace) {
    if (r.op === "commit") for (const e of r.events) { latest.set(e.stream, e.name); committed.push(e); if (cfg.actions?.[r.action] && r.cause === undefined) kind.set(e.stream, cfg.actions[r.action]); }
    // A timer comes due: its reaction wakes and runs, on its own target.
    if (r.op === "claim")
      for (const l of r.leases)
        if (parked.has(l.stream)) {
          if (!framework(l.stream) && sourceOf(l.stream))
            once(`wake:${l.stream.split(":")[0]}`, r.t, `The timer on \`${l.stream}\` comes due, and **${waking(l.stream, l.at)}** wakes up to run. It waited on its own target, so nothing else on \`${sourceOf(l.stream)}\` waited with it.`, ["subs", `loop:${r.lane}`], [l.stream]);
          parked.delete(l.stream);
        }
    if (r.op === "ack")
      for (const l of r.leases) {
        // a timer due right away is a retry backoff, not a wait worth a caption
        if (l.due && l.due - (rec.started ?? 0) - r.t > 1500) parked.set(l.stream, l.due);
        // The reason for a separate target: the ticket's own stream keeps going while a timer waits.
        const src = l.stream;
        const waiting = [...parked.keys()].find((t) => !framework(t) && sourceOf(t) === src);
        if (!l.due && l.at >= 0 && waiting)
          once("parallel", r.t, `Here's why \`${waiting}\` exists. Its timer is parked for ${wait(parked.get(waiting) - (rec.started ?? 0) - r.t)}, yet \`${src}\` just handled its own events. On one shared stream, those events would wait behind the timer.`, ["subs"], [waiting, src]);
      }
    if (r.op === "subscribe")
      for (const x of r.streams)
        if (framework(x.stream) && parked.has(x.stream) && closing.has(latest.get(x.stream.replace(/^__autoclose__:/, "")))) {
          const src = x.stream.replace(/^__autoclose__:/, ""), ms = parked.get(x.stream) - (rec.started ?? 0) - r.t;
          once("policy-queue", r.t, `\`${latest.get(src)}\` joins the queue of \`${x.stream}\`, behind its ${span(ms)} timer. When the timer comes due, the close policy finds \`${latest.get(src)}\` at the head, parks again until ${wait(ms)} after it, and then retires ${what(src)}.`, ["subs"], [x.stream]);
        }
    if (r.op === "scenario") {
      out.push({ t: r.t, card: true, scenario: r.i, say: `Scenario ${r.i + 1}: **${r.title}.** ${r.summary ?? ""}`.trim(), focus: [] });
    }
    if (r.op === "mark") out.push({ t: r.t, say: `**${r.label}.**`, focus: [], chapter: true });
    if (r.op === "commit" && r.cause === undefined)
      once("commit", r.t, `**${r.actor}** calls \`${r.action}\`. Act loads the **${cfg.actions?.[r.action] ?? "state"}**, checks its rules, and commits ${r.events.map((e) => `\`${e.name}\``).join(" and ")} to the log.`, ["people", "actions", "log"]);
    if (r.op === "subscribe") {
      once("subscribe", r.t, "**Correlation** reads each new event and gives every target stream whose reactions want it a row in **subscriptions**. The event waits in that row's queue.", ["log", "subs"]);
      // A source stream split into several targets: say why, once.
      const by = new Map();
      for (const x of r.streams) { const src = sourceOf(x.stream); if (src) by.set(src, [...(by.get(src) ?? []), x.stream]); }
      const [src, targets] = [...by].find(([, t]) => t.length > 1) ?? [];
      if (src)
        once("fanout", r.t, `Why more than one row for \`${src}\`? A reaction that waits on a **timer** parks the whole target stream it reads into, so ${rec.app ?? "the app"} gives each independent timer its own target: ${targets.map((t) => `\`${t}\``).join(" and ")}. ${src} itself stays free for its other reactions.`, ["subs"]);
    }
    if (r.op === "claim")
      once(`claim:${r.lane}`, r.t, `The **${r.lane} lane** claims a **batch** of streams with events waiting, up to ${cfg.lanes.find((l) => l.name === r.lane).streamLimit}, and **leases** each one so nobody else runs it.`, ["subs", `loop:${r.lane}`]);
    if (r.op === "claim" && r.leases.length > 2)
      once("batch", r.t, `This batch holds **${r.leases.length} streams at once**. Their handlers run side by side, and each stream's own events still run in order.`, ["subs", `loop:${r.lane}`]);
    if (r.op === "claim" && r.leases.length >= cfg.lanes.find((l) => l.name === r.lane).streamLimit)
      once("full", r.t, `The batch is **full**: ${r.leases.length} streams, the lane's limit. The rest wait for the next batch.`, ["subs", `loop:${r.lane}`]);
    if (r.op === "claim" && r.leases.some((l) => cfg.projections?.includes(l.stream)))
      once("projection", r.t, `A **projection** is a reaction too: \`${r.leases.find((l) => cfg.projections.includes(l.stream)).stream}\` folds the events it reads into a **read model**, the table the app's screens query.`, ["subs", `loop:${r.lane}`, "projections"]);
    if (r.op === "ack" && r.leases.some((l) => l.at >= 0 && !l.due))
      once("ack", r.t, "**Ack** moves each stream's *read up to* mark past the events it handled, and lets go of its lease.", ["subs", ...lanes.map((l) => `loop:${l}`)]);
    if (r.op === "commit" && r.cause !== undefined)
      once("react", r.t, `A handler calls \`${r.action}\`. Reactions change state too, and their events land back in the log.`, ["actions", "rail", ...lanes.map((l) => `loop:${l}`), "log"]);
    if (r.op === "ack" && r.leases.some((l) => l.due && framework(l.stream)))
      once("policy", r.t, (() => {
        const l = r.leases.find((x) => x.due && framework(x.stream)), src = l.stream.replace(/^__autoclose__:/, "");
        return `\`${latest.get(src)}\` is the first event the **close policy** (declared with \`.autocloses\`) acts on, so only now does Act add its target, \`${l.stream}\`. It parks on a timer for ${wait(l.due - (rec.started ?? 0) - r.t)}, then retires \`${src}\`.`;
      })(), ["subs"], [r.leases.find((x) => x.due && framework(x.stream)).stream]);
    if (r.op === "ack" && r.leases.some((l) => l.due && !framework(l.stream)))
      once("defer", r.t, `\`${r.leases.find((l) => l.due && !framework(l.stream)).stream}\` is on a **timer**: it's acked up to now and parked until its time comes, without taking a place in a batch.`, ["subs"]);
    if (r.op === "claim" && r.leases.some((l) => l.retry))
      once(`retry:${r.lane}`, r.t, `\`${r.leases.find((l) => l.retry).stream}\` **failed**, so it's claimed again after a **backoff**: the same events, in the same order, a little later.`, ["subs", `loop:${r.lane}`]);
    if (r.op === "external" && r.status < 300)
      once("ok", r.t, `The webhook reaches the ${ext(r.id)}, which answers **${r.status}**.`, [`ext:${r.id}`, ...others.map((l) => `loop:${l}`)]);
    if (r.op === "external" && r.status >= 500)
      once("down", r.t, `The ${ext(r.id)} answers **${r.status}**, and the webhook's handler throws.`, [`ext:${r.id}`, ...others.map((l) => `loop:${l}`)]);
    if (r.op === "block")
      once("block", r.t, `\`${r.leases[0].stream}\` ran out of retries and is **blocked**. Its events wait, in order, while the other lane keeps going.`, ["subs", ...lanes.map((l) => `loop:${l}`)]);
    if (r.op === "unblock")
      once("unblock", r.t, "An operator calls `app.unblock`. The stream is claimed again and drains what it was holding.", ["people", "subs", ...others.map((l) => `loop:${l}`)]);
  }
  return in_order(out, speakable);
}

/** Captions by time, each with what the voice says and the key of its clip. */
function in_order(out, speak) {
  const sorted = out.map((c, i) => ({ ...c, i })).sort((a, b) => a.t - b.t || a.i - b.i);
  for (const c of sorted) { delete c.i; c.voice = speak(c.say); c.key = key(c.voice); }
  return sorted;
}

// ---------------- render ----------------

const esc_attr = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const wrap = (body) =>
  `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n</head>\n<body>\n${body}\n</body>\n</html>\n`;

/** The narration clips a page needs, as data URIs, with their lengths. */
function voice_for(slug, caps) {
  const manifest = join(SPECS, `${slug}.voice.json`);
  if (!existsSync(manifest)) return {};
  const lengths = new Map(JSON.parse(readFileSync(manifest, "utf8")).map((l) => [l.key, l.seconds]));
  const clips = {};
  for (const c of caps) {
    const file = join(VOICE, `${c.key}.m4a`);
    if (!clips[c.key] && existsSync(file) && lengths.get(c.key))
      clips[c.key] = { seconds: lengths.get(c.key), src: `data:audio/mp4;base64,${readFileSync(file).toString("base64")}` };
  }
  return clips;
}

/** Renders a recording into the player, with its captions and narration. */
export function render(rec, { standalone = false } = {}) {
  const caps = captions(rec);
  const data = { ...rec, captions: caps, voice: voice_for(rec.slug, caps) };
  const page = readFileSync(join(SPECS, "player.html"), "utf8")
    .replace("/* __VIEW__ */", () => readFileSync(join(SPECS, "views", rec.cells ? "cells.js" : "app.js"), "utf8"))
    .replace("__TITLE__", () => esc_attr(rec.title ?? "Act at runtime"))
    .replace("__DESCRIPTION__", () => esc_attr(rec.subtitle ?? ""))
    .replace("__RECORDING_JSON__", () => JSON.stringify(data).replace(/</g, "\\u003c"));
  return standalone ? wrap(page) : page;
}

function load_spec(path) {
  const rec = JSON.parse(readFileSync(path, "utf8"));
  rec.slug ??= basename(path).replace(/\.recording\.json$/, "");
  const problems = validate(rec);
  if (problems.length) {
    console.error(`${basename(path)}:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
    process.exit(1);
  }
  return rec;
}

const recordings = () => readdirSync(SPECS).filter((f) => f.endsWith(".recording.json")).sort().map((f) => load_spec(join(SPECS, f)));

function gallery(specs) {
  const cards = specs
    .map((s) => `<a class="card" href="${esc_attr(s.slug)}.html"><span class="name">${esc_attr(s.title)}</span><span class="desc">${esc_attr(s.subtitle)}</span><span class="meta">${(s.scenarios ?? []).length || 1} scenario${(s.scenarios ?? []).length === 1 ? "" : "s"} · ${s.cells ? `${s.cells.length} cells` : `${s.config.lanes.length} lanes`} · ${esc_attr(s.source)}</span></a>`)
    .join("\n");
  return wrap(`<title>Act Architecture Animations</title>
<meta name="description" content="Recorded runs of real Act applications, replayed: how the framework settles reactions.">
<style>
body { margin: 0; background: #fff6e5; color: #1f1a33; font: 16px/1.55 system-ui, sans-serif; }
main { max-width: 960px; margin: 0 auto; padding: 48px 20px; display: grid; gap: 24px; }
h1 { font-size: 34px; margin: 0; } p { margin: 0; color: #6b6380; max-width: 64ch; } a { color: #6e5cff; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr)); gap: 16px; }
.card { display: grid; gap: 6px; padding: 18px; background: #fff; border: 2.5px solid #1f1a33; border-radius: 16px; box-shadow: 4px 4px 0 #1f1a33; text-decoration: none; color: #1f1a33; }
.name { font-weight: 700; font-size: 20px; } .desc { color: #6b6380; font-size: 14px; } .meta { font: 12px ui-monospace, monospace; color: #6b6380; }
</style>
<main>
  <h1>Act architecture animations</h1>
  <p>Each page replays recorded runs of a real Act application, with narration: people call actions, and Act commits, correlates, claims, leases, retries, defers and acks, call by call. <a href="../docs/guides/architecture-animations">Make one for your app</a>.</p>
  <div class="grid">
${cards}
  </div>
</main>`);
}

function build() {
  mkdirSync(OUT, { recursive: true });
  const specs = recordings();
  for (const spec of specs) writeFileSync(join(OUT, `${spec.slug}.html`), render(spec, { standalone: true }));
  writeFileSync(join(OUT, "index.html"), gallery(specs));
  const missing = specs.flatMap((s) => { const v = voice_for(s.slug, captions(s)); return captions(s).filter((c) => !v[c.key]).map(() => s.slug); });
  console.log(`architecture: ${specs.map((s) => s.slug).join(", ") || "none"} -> static/architecture/${missing.length ? ` (${missing.length} lines have no voice clip yet: run lines, then architecture-voice.py)` : ""}`);
}

/** Writes <app>.voice.json: every line the narrator says, keeping known lengths. */
function lines() {
  for (const spec of recordings()) {
    const path = join(SPECS, `${spec.slug}.voice.json`);
    const known = new Map(existsSync(path) ? JSON.parse(readFileSync(path, "utf8")).map((l) => [l.key, l.seconds]) : []);
    const rows = [...new Map(captions(spec).map((c) => [c.key, { key: c.key, text: c.voice, seconds: known.get(c.key) ?? null }])).values()];
    writeFileSync(path, `${JSON.stringify(rows, null, 2)}\n`);
    console.log(`${basename(path)}: ${rows.length} lines, ${rows.filter((r) => !r.seconds).length} to render`);
  }
}

function arg(args, name, fallback) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
}

async function video(args) {
  const name = args.find((a) => !a.startsWith("--") && !args[args.indexOf(a) - 1]?.startsWith("--"));
  if (!name) throw new Error("usage: architecture.mjs video <name> [--out file.mp4]");
  const spec_path = name.endsWith(".recording.json") ? resolve(name) : join(SPECS, `${name}.recording.json`);
  const spec = load_spec(spec_path);
  const [width, height] = arg(args, "size", "1920x1080").split("x").map(Number);
  await record({
    html: render(spec, { standalone: true }),
    hash: "record",
    out: resolve(arg(args, "out", `${basename(spec_path, ".recording.json")}.mp4`)),
    width,
    height,
    speed: arg(args, "speed", "1"),
    channel: arg(args, "channel", "chrome"),
    fps: arg(args, "fps", "12"),
    gifWidth: arg(args, "gif-width") ? Number(arg(args, "gif-width")) : undefined,
  });
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === "build") build();
else if (cmd === "lines") lines();
else if (cmd === "render") {
  const [input, output] = args.filter((a) => !a.startsWith("--"));
  if (!input || !output) throw new Error("usage: architecture.mjs render <recording> <out.html> [--standalone]");
  writeFileSync(output, render(load_spec(resolve(input)), { standalone: args.includes("--standalone") }));
  console.log(`wrote ${output}`);
} else if (cmd === "video") await video(args);
else if (cmd && existsSync(cmd)) throw new Error(`unknown command; did you mean: render ${cmd} <out.html>`);
else {
  console.error("usage: architecture.mjs build | lines | render <recording> <out.html> [--standalone] | video <name> [options]");
  process.exit(1);
}
