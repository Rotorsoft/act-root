// The picture of one app on one store. player.html inlines it, so it shares the player's helpers
// and its state S, and gives it what every view does: INTRO, prepare, view_state, apply, tick, draw_view and config_html.
let events, order, subscribed, routed, colorIndex, labels, ROWH = 25;
const INTRO = `One recorded day of ${REC.app ?? "the app"}, the real app on the real Act. Each color is one stream, so you can follow it.`;

// ---------------- what the recording holds ----------------
// Reaction targets as patterns: a target finds its reactions, and its source stream.
const rows = [];
for (const r of CFG.reactions) {
  let row = rows.find((x) => x.key === r.target);
  if (!row) {
    const esc = r.target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace("\\{stream\\}", "(.+)");
    rows.push(row = { key: r.target, lane: r.lane, handlers: [], on: new Set(), re: new RegExp(`^${esc}$`), dynamic: r.target.includes("{stream}") });
  }
  row.handlers.push(r.handler);
  r.on.forEach((e) => row.on.add(e));
}
// An exact target wins; among patterns, the most specific wins ("reassign:{stream}" before "{stream}").
const rowOf = (t) => rows.find((r) => !r.dynamic && r.re.test(t)) ?? rows.filter((r) => r.dynamic && r.re.test(t)).sort((a, b) => b.key.length - a.key.length)[0];
const sourceOf = (t) => { const r = rowOf(t); const m = r?.dynamic && t.match(r.re); return m ? m[1] : order.includes(t) ? t : null; };
// Candy colors: one per event stream, shared by every target that belongs to it.
const PALETTE = ["#ff6b8a", "#4dabff", "#ffb020", "#36c98e", "#a56bff", "#ff8a3d", "#2ec4c6", "#e85dd8", "#8ac926", "#ff595e"];
// A correlation's own color, in the order chains first appear: every event in one chain shares it.
const CORR = ["#ffd166", "#9bf6ff", "#ffadad", "#caffbf", "#bdb2ff", "#ffc6ff", "#fdffb6", "#ffb4a2", "#b5ead7", "#e2c2ff", "#f4a261", "#a3c4f3", "#d4e09b", "#f6bd60", "#84dcc6", "#f7a1c4", "#c3bef0", "#ffe5d9"];
const corrOrder = [];
for (const r of TRACE) if (r.op === "commit") for (const e of r.events) if (e.correlation && !corrOrder.includes(e.correlation)) corrOrder.push(e.correlation);
const corrColor = (id) => CORR[corrOrder.indexOf(id) % CORR.length];
// Four characters from the whole id, not its first four: a correlator may start every id with
// the same prefix (WolfDesk's leads with the actor), which would make separate chains look like one.
const short4 = (id) => { let h = 2166136261; for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0; return h.toString(36).padStart(4, "0").slice(-4); };
const tag = (g, x, y, id) => {
  if (!id) return;
  const t = el(g, "g", {});
  el(t, "title", {}, `correlation ${id}`);
  el(t, "rect", { x, y, width: 36, height: 15, rx: 7.5, fill: corrColor(id), stroke: "var(--ink)", "stroke-width": 1.5 });
  el(t, "text", { x: x + 18, y: y + 11, "text-anchor": "middle", style: "font:700 9.5px var(--f-mono)" }, short4(id));
};
const color = (stream) => { const src = sourceOf(stream) ?? stream; return colorIndex.has(src) ? PALETTE[colorIndex.get(src) % PALETTE.length] : "#c9c0b0"; };
// A numbered stream (ticket-3) reads as itself; anything else by its label (an agent's name).
const nick = (stream) => { const src = sourceOf(stream) ?? stream; return clip(/^[a-z]+-\d{1,4}$/i.test(src) ? src : labels.get(src) ?? src, 16); };

const LANES = CFG.lanes.map((l) => l.name);
const roleOf = (name = "someone") => { const [first, ...rest] = name.split(" "); return rest.length && /^(\d+|[A-Z])/.test(rest.join(" ")) ? first : name; };
// People across every scenario, so the strip stays put.
const people = [];
for (const r of TRACE) {
  if (r.op === "commit" && r.cause === undefined) { const p = roleOf(r.actor); if (!people.includes(p)) people.push(p); }
  if (["unblock", "reset", "prioritize"].includes(r.op) && !people.includes("operator")) people.push("operator");
}
const externals = Object.entries(REC.externals ?? {});

const PERSON_COLORS = ["#ff6b8a", "#4dabff", "#ffb020", "#36c98e", "#a56bff", "#ff8a3d"];
// People: little figures, one per role.
{
  const g = el(L.zones, "g", { class: "blk" }); blocks.set("people", g);
  people.forEach((p, i) => {
    const cx = 46, cy = 30 + i * 96, c = p === "operator" ? "#6e5cff" : PERSON_COLORS[i % PERSON_COLORS.length];
    el(g, "path", { d: `M ${cx - 20} ${cy + 50} q 0 -28 20 -28 q 20 0 20 28 z`, fill: c, stroke: "var(--ink)", "stroke-width": 2.5 });
    el(g, "circle", { cx, cy: cy + 9, r: 12, fill: "#ffe0c2", stroke: "var(--ink)", "stroke-width": 2.5 });
    el(g, "text", { x: cx, y: cy + 68, "text-anchor": "middle", style: "font:600 13px var(--f-display)" }, p);
    A[`person:${p}`] = [cx + 22, cy + 32];
  });
}
// Zones, top to bottom in the order the data moves; the rail on the right carries reactions' calls back up.
const RIGHT = 1536, RAILX = 1569;
zone("actions", 100, 10, RIGHT - 100, 186, "var(--lemon)", "① Actions change state", "load the state · check its rules · commit events");
const LOGY = 208;
zone("log", 100, LOGY, RIGHT - 100, 110, "var(--peach)", "② Event log", "append-only: every commit, in order");
const SETY = 330, SETH = 382;
zone("settle", 100, SETY, RIGHT - 100, SETH, "var(--mint)", "③ Settle", "correlate → claim a batch → handle → ack, lane by lane");
const BOTY = 724;
zone("projections", 100, BOTY, 1090, 168, "var(--sky)", "④ Projections", "read models, folded from events");
if (externals.length) zone("outside", 1206, BOTY, RIGHT - 1206, 168, "#fff", "Outside world", "");
{
  // The rail: a reaction's handler calls an action, whose events start the loop again.
  const g = el(L.zones, "g", { class: "blk" }); blocks.set("rail", g);
  A.rail = el(g, "path", { d: `M ${RIGHT + 2} ${SETY + 200} H ${RAILX} V 104 H ${RIGHT + 2}`, fill: "none", stroke: "var(--ink)", "stroke-width": 3, "stroke-dasharray": "2 7", "stroke-linecap": "round" });
  el(g, "path", { d: `M ${RIGHT + 12} 96 L ${RIGHT + 2} 104 L ${RIGHT + 12} 112 z`, fill: "var(--ink)" });
  el(g, "text", { x: RAILX + 13, y: 412, transform: `rotate(-90 ${RAILX + 13} 412)`, "text-anchor": "middle", style: "font:700 13px var(--f-display)" }, "reactions call actions");
}
const SUBX = 122, SUBY = SETY + 36, SUBH = SETH - 48, SUBW = 880, LOOPX = 1018, LOOPW = RIGHT - 18 - 1018, ROW0 = SUBY + 58, ROWS_H = SUBH - 66;
// Rows shrink to fit when there are many target streams.
function prepare() {
  events = new Map(); order = [];
  for (const r of TRACE) if (r.op === "commit") for (const e of r.events) { events.set(e.id, e); if (!order.includes(e.stream)) order.push(e.stream); }
  // Every event's targets, the way the reactions route it.
  subscribed = [];
  for (const r of TRACE) if (r.op === "subscribe") for (const x of r.streams) if (!subscribed.includes(x.stream)) subscribed.push(x.stream);
  routed = new Map(subscribed.map((t) => [t, []]));
  for (const e of [...events.values()].sort((a, b) => a.id - b.id))
    for (const t of subscribed) { const row = rowOf(t); if (row?.on.has(e.name) && (!row.dynamic || row.key.replace("{stream}", e.stream) === t)) routed.get(t).push(e.id); }
  colorIndex = new Map(order.map((x, k) => [x, k]));
  labels = new Map();
  for (const e of events.values()) if (e.label && !labels.has(e.stream)) labels.set(e.stream, e.label);
  END = TRACE.at(-1).t + 600;
}
{
  const g = el(L.zones, "g", { class: "blk" }); blocks.set("subs", g);
  el(g, "rect", { x: SUBX + 3, y: SUBY + 3, width: SUBW, height: SUBH, rx: 14, fill: "var(--ink)" });
  el(g, "rect", { x: SUBX, y: SUBY, width: SUBW, height: SUBH, rx: 14, fill: "#fff", stroke: "var(--ink)", "stroke-width": 2 });
  el(g, "text", { class: "zt", x: SUBX + 14, y: SUBY + 26 }, "Subscriptions");
  el(g, "text", { class: "zs", x: SUBX + 140, y: SUBY + 26 }, "each source stream splits into one target stream per reaction that reads it");
  [["source", 14], ["→ reaction · its target stream", 146], ["read up to", 440], ["events waiting", 508], ["lease", 750]].forEach(([t, dx]) => el(g, "text", { class: "zs", x: SUBX + dx, y: SUBY + 48, style: "font-weight:600" }, t));
}
const loops = {};
const LANE_FILL = ["#d9ccff", "#bfe3ff", "#ffd6e3", "#d7f5a8"];
const laneH = (SUBH - 14 * (LANES.length - 1)) / LANES.length;
LANES.forEach((lane, i) => {
  const y = SUBY + i * (laneH + 14);
  const cfg = CFG.lanes.find((l) => l.name === lane);
  const g = el(L.zones, "g", { class: "blk" }); blocks.set(`loop:${lane}`, g);
  el(g, "rect", { x: LOOPX + 3, y: y + 3, width: LOOPW, height: laneH, rx: 14, fill: "var(--ink)" });
  el(g, "rect", { x: LOOPX, y, width: LOOPW, height: laneH, rx: 14, fill: LANE_FILL[i % LANE_FILL.length], stroke: "var(--ink)", "stroke-width": 2 });
  el(g, "text", { class: "zt", x: LOOPX + 14, y: y + 26 }, `↻ ${lane} lane`);
  el(g, "text", { class: "zs", x: LOOPX + LOOPW - 14, y: y + 26, "text-anchor": "end" }, `${fmt(cfg.leaseMillis)} lease · up to ${cfg.streamLimit} per batch`);
  const stations = ["claim", "handle", "ack"].map((s, k) => {
    const sx = LOOPX + 14 + k * 100;
    const r = el(g, "rect", { x: sx, y: y + 38, width: 88, height: 28, rx: 14, fill: "#fff", stroke: "var(--ink)", "stroke-width": 2 });
    el(g, "text", { x: sx + 44, y: y + 57, "text-anchor": "middle", style: "font:600 14px var(--f-display)" }, s);
    if (k < 2) el(g, "text", { x: sx + 94, y: y + 57, "text-anchor": "middle", style: "font:700 14px var(--f-display)" }, "→");
    return r;
  });
  const tray = el(L.dyn, "g", { class: "dyn" }); dyns.set(`loop:${lane}`, tray);
  loops[lane] = { y, h: laneH, stations, tray, status: el(g, "text", { class: "zs", x: LOOPX + 318, y: y + 57 }, "") };
  A[`loop:${lane}`] = [LOOPX + 6, y + laneH / 2];
  A[`handle:${lane}`] = [LOOPX + 158, y + 52];
});
externals.forEach(([id, label], i) => {
  const g = el(L.zones, "g", { class: "blk" }); blocks.set(`ext:${id}`, g);
  const x = 1240 + i * 100, y = BOTY + 56;
  el(g, "path", { d: `M ${x} ${y + 40} q -18 0 -18 -16 q 0 -16 18 -16 q 4 -16 24 -16 q 18 0 24 14 q 22 -2 24 16 q 2 18 -18 18 z`, fill: "#fff", stroke: "var(--ink)", "stroke-width": 2.5 });
  el(g, "text", { x: x + 22, y: y + 60, "text-anchor": "middle", style: "font:600 12px var(--f-display)" }, label);
  A[`ext:${id}`] = [x + 22, y + 24];
  A[`extText:${id}`] = el(g, "text", { x: x + 22, y: y + 30, "text-anchor": "middle", style: "font:700 14px var(--f-mono)" }, "");
});
for (const id of ["actions", "subs", "log"]) { G[id] = el(L.dyn, "g", { class: "dyn" }); dyns.set(id, G[id]); }
// Cards slide within their zone, never over the people.
const clipActions = el(el(svg, "defs"), "clipPath", { id: "clip-actions" });
el(clipActions, "rect", { x: 104, y: 14, width: RIGHT - 108, height: 178, rx: 16 });
G.actions.setAttribute("clip-path", "url(#clip-actions)");
G.proj = el(L.dyn, "g", { class: "dyn" }); dyns.set("projections", G.proj);

// ---------------- replay ----------------
const view_state = () => ({ log: [], cards: [], subs: new Map(), loops: Object.fromEntries(LANES.map((l) => [l, null])), ext: {} });
const sub = (t) => { let s = S.subs.get(t); if (!s) S.subs.set(t, s = { t, lane: rowOf(t)?.lane ?? "default", mark: -1, at: -1, lease: null, retry: 0, due: false, blocked: false, born: S.pt }); s.changed = S.pt; return s; };
const waiting = (s) => (routed.get(s.t) ?? []).filter((id) => id > s.at && id <= s.mark);
// Rows grouped by source stream (the stream a target reads from), each group in the order it
// first appeared; targets that read many streams (projections, a shared webhook) come last.
const groupOf = (t) => (rowOf(t)?.dynamic ? sourceOf(t) : null);
// A group folds to one line once every target in it has been caught up for a while.
// Events parked behind a timer don't count: the target is resting until its time comes.
const busy = (s) => s.lease || s.blocked || (waiting(s).length && !s.due) || S.pt - s.changed < 2.5 || S.current?.rows?.includes(s.t);
const layout = () => {
  const list = [...S.subs.values()].sort((a, b) => a.born - b.born);
  const groups = [...new Set(list.map((s) => groupOf(s.t)))].sort((a, b) => (a === null) - (b === null));
  const rows = [];
  for (const g of groups) {
    const members = list.filter((s) => groupOf(s.t) === g);
    if (members.some(busy)) members.forEach((s, k) => rows.push({ g, t: s.t, first: k === 0, last: k === members.length - 1 }));
    else rows.push({ g, folded: members, first: true, last: true });
  }
  return rows;
};
const subOrder = () => layout().map((r) => r.t ?? r.folded[0].t);
// How long until a timer wakes, from where the replay is in the recorded run.
const until = (due) => {
  if (typeof due !== "number" || !REC.started) return "later";
  const ms = due - (REC.started + Math.max(0, S.rt));
  if (ms <= 0) return "now";
  return ms >= 86_400_000 ? `in ${Math.round(ms / 86_400_000)} d` : ms >= 3_000_000 ? `in ${Math.round(ms / 3_600_000)} h` : ms >= 60_000 ? `in ${Math.round(ms / 60_000)} min` : `in ${Math.ceil(ms / 1000)} s`;
};
const reactionOf = (t) => [...new Set((rowOf(t)?.handlers ?? []).map((h) => (h.startsWith("__") ? "close policy" : h.replace(/_fold$/, " projection").replace(/_deliver$/, ""))))].join(" / ");
const BIG = 13; // events shown as big chips; the rest of the history shrinks to dots
const CW = 84, CS = 90; // a log chip's width, and its step
const logXY = (id) => {
  const i = S.log.findIndex((e) => e.id === id), old = Math.max(0, S.log.length - BIG);
  const dotsW = old ? Math.max(60, Math.min(240, Math.ceil(old / 4) * 13 + 20)) : 0;
  return i < old ? [134 + Math.floor(i / 4) * 13, LOGY + 50 + (i % 4) * 14] : [126 + dotsW + (i - old) * CS + CW / 2, LOGY + 70];
};
const subY = (t) => { const rows = layout(); const i = rows.findIndex((r) => r.t === t || r.folded?.some((s) => s.t === t)); return ROW0 + Math.max(0, i) * ROWH + ROWH / 2; };
// A dot flies in an arc from one place to another, or follows `via` corners (the rail) without one.
const dot = (from, to, fill, dur = 0.8, delay = 0, via) => S.dots.push({ from, to, fill, t0: S.pt + delay, dur, via });
const CARD_IN = [262, 110]; // where the newest action card sits
function loopOfCause(cause) {
  const e = events.get(cause);
  return LANES.find((l) => S.loops[l]?.items.some((it) => sourceOf(it.stream) === (e && sourceOf(e.stream)))) ?? LANES[0];
}
function apply(r) {
  if (r.op === "commit") {
    const card = { r, at: S.pt };
    S.cards.unshift(card);
    S.cards = S.cards.slice(0, 5);
    let lag = 0.6;
    if (r.cause === undefined) dot(A[`person:${roleOf(r.actor)}`], CARD_IN, color(r.events[0].stream), 0.6);
    else {
      // A reaction's handler called this action: name it, and send its call up the rail.
      const lane = loopOfCause(r.cause), src = sourceOf(events.get(r.cause)?.stream ?? "");
      const item = S.loops[lane]?.items.find((it) => sourceOf(it.stream) === src);
      // Of the reactions on that target, the one the causing event triggers.
      const why = events.get(r.cause)?.name, mine = item && CFG.reactions.find((c) => c.on.includes(why) && rowOf(item.stream)?.handlers.includes(c.handler));
      card.by = { reaction: mine ? mine.handler : item ? reactionOf(item.stream) : "a reaction", lane };
      const [hx, hy] = A[`handle:${lane}`];
      dot([hx, hy], CARD_IN, color(r.events[0].stream), 1.4, 0, [[RAILX, hy], [RAILX, 104]]);
      S.railAt = S.pt; lag = 1.4;
    }
    // A reaction's events carry its mark into the log, so the loop stays visible there too.
    for (const e of r.events) { S.log.push({ ...e, at: S.pt + lag, by: card.by }); dot([CARD_IN[0], 190], () => logXY(e.id), card.by ? "#6e5cff" : color(e.stream), 0.6, lag - 0.2); }
  } else if (r.op === "subscribe") {
    for (const x of r.streams) {
      const s = sub(x.stream);
      if (x.mark !== undefined && x.mark > (S.correlated ?? -1)) S.correlated = x.mark;
      if (x.mark !== undefined && x.mark > s.mark) { s.mark = x.mark; dot(() => logXY(x.mark), () => [SUBX + 470, subY(x.stream)], color(x.stream), 0.9); }
    }
  } else if (r.op === "claim") {
    const batch = { lane: r.lane, at: S.pt, state: "handle", items: r.leases.map((l) => { const s = sub(l.stream); s.lease = r.lane; s.retry = l.retry; s.due = false; s.at = l.at; return { stream: l.stream, retry: l.retry, events: waiting(s).slice(0, CFG.eventLimit ?? 10) }; }) };
    S.loops[r.lane] = batch;
    for (const it of batch.items) dot(() => [SUBX + 750, subY(it.stream)], [LOOPX + 40, loops[r.lane].y + 84], color(it.stream), 0.7);
  } else if (r.op === "ack" || r.op === "block") {
    for (const l of r.leases) {
      const s = sub(l.stream);
      s.lease = null;
      // a timer due right away is a retry backoff; anything later is a wait worth showing
      if (r.op === "ack") { s.at = l.at; s.due = l.due && REC.started && l.due - REC.started - r.t > 1500 ? l.due : !!l.due && l.due; if (s.at >= s.mark) s.retry = 0; } else s.blocked = true; // caught up: the retries are over
      for (const lane of LANES) { const b = S.loops[lane]; const it = b?.items.find((x) => x.stream === l.stream); if (it && b.state === "handle") it.done = r.op === "ack" ? (l.due ? "⏱" : "✓") : "✕"; }
    }
    for (const lane of LANES) { const b = S.loops[lane]; if (b && b.state === "handle" && b.items.some((x) => x.done)) { b.state = r.op === "block" ? "blocked" : "ack"; b.ackAt = S.pt; } }
  } else if (r.op === "unblock") {
    for (const s of S.subs.values()) if (s.blocked && (r.input?.stream === s.t || (Array.isArray(r.input) && r.input.includes(s.t)))) { s.blocked = false; s.retry = 0; }
    if (A["person:operator"]) dot(A["person:operator"], [SUBX + 770, subY(typeof r.input?.stream === "string" ? r.input.stream : "")], "#6e5cff", 0.9);
  } else if (r.op === "projection") {
    // Keep each row's last change, so the table shows what just moved.
    const prev = S.tables ?? {};
    S.changes ??= {};
    for (const [n, rows] of Object.entries(r.tables))
      for (const row of rows) {
        const k = `${n}:${Object.values(row)[0]}`, was = (prev[n] ?? []).find((x) => Object.values(x)[0] === Object.values(row)[0]);
        if (!was || JSON.stringify(was) !== JSON.stringify(row)) S.changes[k] = S.pt;
      }
    S.tables = r.tables;
  } else if (r.op === "scenario") {
    S.scn = r.i;
  } else if (r.op === "external") {
    S.ext[r.id] = { status: r.status, until: S.pt + 1.8 };
    const lane = LANES.find((l) => S.loops[l]?.state === "handle") ?? LANES.at(-1);
    dot(A[`handle:${lane}`], A[`ext:${r.id}`], r.status >= 500 ? "#e0344a" : "#1f9d63", 0.6);
  }
}

function tick() {} // nothing here waits to land

// ---------------- draw ----------------
function draw_view() {
  // ① Actions: the newest card slides in at the left.
  clear(G.actions);
  const slide = S.cards[0] ? ease(Math.min(1, (S.pt - S.cards[0].at) / 0.45)) : 1;
  S.cards.forEach((card, i) => {
    const x = 124 + (i - 1 + slide) * 292, y = 42;
    if (x > 1300) return;
    const r = card.r, first = r.events[0];
    const own = r.events.filter((e) => e.stream === first.stream);
    const g = el(G.actions, "g", { opacity: Math.max(0.4, 1 - i * 0.15) });
    el(g, "rect", { x: x + 4, y: y + 4, width: 276, height: 146, rx: 14, fill: "var(--ink)" });
    el(g, "rect", { x, y, width: 276, height: 146, rx: 14, fill: "#fff", stroke: "var(--ink)", "stroke-width": 2.5 });
    const by = card.by;
    if (by) el(g, "rect", { x: x - 4, y: y - 4, width: 284, height: 154, rx: 17, fill: "none", stroke: "#6e5cff", "stroke-width": 3, "stroke-dasharray": "8 5" });
    el(g, "text", { x: x + 14, y: y + 23, style: "font:700 16px var(--f-display)" }, clip(r.action ?? "commit", 20));
    tag(g, x + 226, y + 11, first.correlation);
    el(g, "text", { x: x + 14, y: y + 40, style: `font:${by ? 700 : 500} 12px var(--f-display);fill:${by ? "#6e5cff" : "var(--soft)"}` }, by ? `↻ called by ${clip(by.reaction, 18)} · ${by.lane} lane` : `by ${clip(r.actor ?? "", 28)}`);
    el(g, "rect", { x: x + 14, y: y + 48, width: 248, height: 46, rx: 10, fill: color(first.stream), "fill-opacity": 0.3, stroke: color(first.stream), "stroke-width": 2 });
    el(g, "text", { x: x + 26, y: y + 67, style: "font:600 14px var(--f-display)" }, `${CFG.actions?.[r.action] ?? "State"} · ${nick(first.stream)}`);
    el(g, "text", { x: x + 26, y: y + 85, class: "mono" }, `${own[0].version === 0 ? "new" : `v${own[0].version - 1}`} → v${own.at(-1).version}   ✓ rules hold`);
    // Full event names: as many chips as fit, each as wide as the card allows.
    const shown = r.events.slice(0, 2), cw = shown.length === 1 ? 248 : 121;
    shown.forEach((e, k) => chip(g, x + 14 + k * (cw + 6), y + 104, cw, 30, color(e.stream), clip(e.name, Math.floor(cw / 7)), { size: 11 }));
    if (r.events.length > 2) el(g, "text", { x: x + 262, y: y + 98, "text-anchor": "end", class: "zs", style: "font-size:11px" }, `+${r.events.length - 2} more`);
  });

  // ② Subscriptions: each source stream splits into a target per reaction, drawn as a fork.
  clear(G.subs);
  const rowsNow = layout();
  ROWH = Math.max(13, Math.min(25, ROWS_H / Math.max(1, rowsNow.length)));
  const fs = Math.min(12, ROWH - 5);
  rowsNow.forEach((row, i) => {
    const y = ROW0 + i * ROWH, mid = y + ROWH / 2, base = mid + Math.min(5, ROWH / 4), g = row.g;
    const c = g ? color(g) : "#a89f8f";
    if (row.first) {
      const ph = Math.min(22, ROWH - 2);
      chip(G.subs, SUBX + 12, mid - ph / 2, 104, ph, c, undefined, { rx: ph / 2 });
      el(G.subs, "text", { x: SUBX + 64, y: mid + 4, "text-anchor": "middle", style: `font:700 ${Math.min(12, ph - 8)}px var(--f-mono)` }, g ? clip(nick(g), 13) : "many streams");
    }
    const x0 = SUBX + 126;
    if (row.folded) {
      // a quiet group, folded: how many targets, and the timers still waiting
      el(G.subs, "line", { x1: SUBX + 116, y1: mid, x2: SUBX + 140, y2: mid, stroke: c, "stroke-width": 3, "stroke-dasharray": "3 3" });
      const timers = row.folded.filter((s) => s.due).length, parked = row.folded.filter((s) => s.due).reduce((n, s) => n + waiting(s).length, 0);
      el(G.subs, "text", { x: SUBX + 150, y: base, style: `font:600 ${fs}px var(--f-display);fill:var(--soft)` }, `${row.folded.length} target${row.folded.length === 1 ? "" : "s"}: ${row.folded.map((s) => reactionOf(s.t)).join(", ")}`);
      el(G.subs, "text", { x: SUBX + 750, y: base, style: `font:600 ${Math.min(13, ROWH - 4)}px var(--f-display);fill:var(--soft)` }, timers ? `⏱ ${timers} · ${parked} parked` : "caught up");
      return;
    }
    const s = S.subs.get(row.t), fill = LANE_FILL[LANES.indexOf(s.lane) % LANE_FILL.length];
    if (s.lease || s.blocked) el(G.subs, "rect", { x: SUBX + 136, y: y + 1, width: SUBW - 144, height: ROWH - 2, rx: Math.min(8, ROWH / 2), fill: s.blocked ? "#ffd0d6" : fill });
    if (!row.first) el(G.subs, "line", { x1: x0, y1: mid - ROWH, x2: x0, y2: mid, stroke: c, "stroke-width": 3 });
    if (row.first && !row.last) el(G.subs, "line", { x1: SUBX + 116, y1: mid, x2: x0, y2: mid, stroke: c, "stroke-width": 3 });
    el(G.subs, "line", { x1: row.first ? SUBX + 116 : x0, y1: mid, x2: SUBX + 140, y2: mid, stroke: c, "stroke-width": 3 });
    el(G.subs, "path", { d: `M ${SUBX + 138} ${mid - 4} L ${SUBX + 145} ${mid} L ${SUBX + 138} ${mid + 4} z`, fill: c });
    el(G.subs, "text", { x: SUBX + 150, y: base, style: `font:700 ${fs + 1}px var(--f-display)` }, clip(reactionOf(row.t), 18));
    el(G.subs, "text", { x: SUBX + 290, y: base, style: `font:500 ${fs - 1}px var(--f-mono);fill:var(--soft)` }, clip(row.t, 22));
    el(G.subs, "text", { x: SUBX + 440, y: base, style: `font:500 ${fs}px var(--f-mono)` }, s.at < 0 ? "—" : `#${s.at}`);
    const q = waiting(s);
    q.slice(0, 8).forEach((id, k) => chip(G.subs, SUBX + 508 + k * 30, y + 2, 26, ROWH - 5, color(events.get(id).stream), id, { size: Math.min(10, ROWH - 7), rx: Math.min(5, ROWH / 3) }));
    if (q.length > 8) el(G.subs, "text", { x: SUBX + 508 + 8 * 30, y: base, class: "zs" }, `+${q.length - 8}`);
    const st = s.blocked ? "✕ blocked" : s.lease ? `🔒 ${s.lease} lane${s.retry ? ` · retry ${s.retry}` : ""}` : s.due ? `⏱ wakes ${until(s.due)}` : s.retry ? `retry ${s.retry} · backing off` : q.length ? "waiting" : "caught up";
    el(G.subs, "text", { x: SUBX + 750, y: base, style: `font:600 ${Math.min(13, ROWH - 4)}px var(--f-display);fill:${s.blocked || s.retry ? "var(--bad)" : s.due ? "var(--wait)" : s.lease ? "var(--ink)" : "var(--soft)"}` }, st);
  });

  // The rows a caption is about get a ring of their own.
  const named = S.current?.rows ?? [];
  rowsNow.forEach((row, i) => {
    if (!row.t || !named.includes(row.t)) return;
    const y = ROW0 + i * ROWH;
    el(G.subs, "rect", { x: SUBX + 140, y: y - 1, width: SUBW - 148, height: ROWH, rx: Math.min(9, ROWH / 2), fill: "none", stroke: "#6e5cff", "stroke-width": 3, "stroke-dasharray": "7 4" });
  });

  // ④ Projections: the read models as the app stored them, a few basic fields each.
  clear(G.proj);
  const tables = Object.entries(S.tables ?? {});
  const widths = tables.map(([, rows]) => Math.max(1, Object.keys(rows[0] ?? { x: 1 }).length));
  const total = widths.reduce((a, b) => a + b, 0) || 1;
  let tx = 116;
  const PY = BOTY + 40;
  tables.forEach(([name, rows], k) => {
    const w2 = (1066 * widths[k]) / total, cols = Object.keys(rows[0] ?? {});
    el(G.proj, "rect", { x: tx, y: PY, width: w2 - 10, height: 118, rx: 10, fill: "#fff", stroke: "var(--ink)", "stroke-width": 1.5 });
    el(G.proj, "text", { x: tx + 10, y: PY + 18, style: "font:700 13px var(--f-display)" }, name);
    el(G.proj, "text", { x: tx + w2 - 20, y: PY + 18, "text-anchor": "end", class: "zs", style: "font-size:11px" }, `${rows.length} row${rows.length === 1 ? "" : "s"}`);
    const cw = (w2 - 20) / Math.max(1, cols.length);
    cols.forEach((col, j) => el(G.proj, "text", { x: tx + 10 + j * cw, y: PY + 33, class: "zs", style: "font-size:10px;font-weight:600" }, col));
    const recent = (row) => S.changes?.[`${name}:${Object.values(row)[0]}`] ?? 0;
    [...rows].sort((a, b) => recent(b) - recent(a)).slice(0, 5).forEach((row, r) => {
      const ry = PY + 48 + r * 15;
      if (S.pt - recent(row) < 1.6) el(G.proj, "rect", { x: tx + 4, y: ry - 11, width: w2 - 18, height: 14, rx: 4, fill: "var(--lemon)" });
      cols.forEach((col, j) => {
        const v = String(row[col] ?? "");
        const isStream = j === 0 && colorIndex.has(v);
        if (isStream) el(G.proj, "circle", { cx: tx + 13 + j * cw, cy: ry - 4, r: 4, fill: color(v), stroke: "var(--ink)", "stroke-width": 1 });
        el(G.proj, "text", { x: tx + 10 + j * cw + (isStream ? 9 : 0), y: ry, style: "font:600 10px var(--f-mono)" }, clip(v, Math.floor(cw / 6.6)));
      });
    });
    tx += w2;
  });
  if (!tables.length) el(G.proj, "text", { x: 120, y: PY + 30, class: "zs" }, "no rows yet");

  // The loops: the batch each lane holds, and where it is in claim → handle → ack.
  for (const lane of LANES) {
    const lp = loops[lane], b = S.loops[lane];
    clear(lp.tray);
    const fresh = b && (b.state === "handle" || S.pt - b.ackAt < LINGER);
    const stage = !fresh ? -1 : b.state === "handle" ? (S.pt - b.at < 0.6 ? 0 : 1) : 2;
    lp.stations.forEach((r, k) => r.setAttribute("fill", k === stage ? (b.state === "blocked" ? "#ff8a9a" : "var(--lemon)") : "#fff"));
    lp.status.textContent = !fresh ? "idle" : b.state === "blocked" ? "out of retries ✕" : stage === 2 ? "acked ✓" : `${b.items.length} stream${b.items.length === 1 ? "" : "s"} leased`;
    if (!fresh) continue;
    const maxRows = Math.max(1, Math.floor((lp.h - 82) / 24));
    b.items.slice(0, maxRows).forEach((it, k) => {
      const y = lp.y + 76 + k * 24;
      el(lp.tray, "circle", { cx: LOOPX + 26, cy: y + 11, r: 7, fill: rowOf(it.stream)?.dynamic ? color(it.stream) : "#c9c0b0", stroke: "var(--ink)", "stroke-width": 1.5 });
      el(lp.tray, "text", { x: LOOPX + 40, y: y + 16, class: "monob" }, clip(it.stream, 24));
      const prog = it.done ? 1 : Math.min(0.92, (S.pt - b.at) / 1.6);
      el(lp.tray, "rect", { x: LOOPX + 250, y: y + 4, width: 160, height: 14, rx: 7, fill: "#fff", stroke: "var(--ink)", "stroke-width": 1.5 });
      el(lp.tray, "rect", { x: LOOPX + 251, y: y + 5, width: 158 * prog, height: 12, rx: 6, fill: it.done === "✕" ? "var(--bad)" : color(it.stream) });
      el(lp.tray, "text", { x: LOOPX + 420, y: y + 16, class: "monob" }, it.done ?? (it.retry ? `retry ${it.retry}` : `${it.events.length} event${it.events.length === 1 ? "" : "s"}`));
    });
    if (b.items.length > maxRows) el(lp.tray, "text", { x: LOOPX + 250, y: lp.y + 26, class: "zs", style: "font-size:12px" }, `+ ${b.items.length - maxRows} more in this batch`);
  }
  for (const [id] of externals) { const e = S.ext[id], tx = A[`extText:${id}`]; tx.textContent = e && e.until > S.pt ? e.status : ""; tx.style.fill = e?.status >= 500 ? "var(--bad)" : "var(--good)"; }

  // ③ Event log: the newest events as big chips on the right, the whole history before them as dots.
  clear(G.log);
  const big = S.log.slice(-BIG), old = S.log.slice(0, -BIG);
  const dotsW = old.length ? Math.max(60, Math.min(240, Math.ceil(old.length / 4) * 13 + 20)) : 0;
  old.forEach((e, i) => el(G.log, "circle", { cx: 134 + Math.floor(i / 4) * 13, cy: LOGY + 50 + (i % 4) * 14, r: 5, fill: color(e.stream), stroke: e.by ? "#6e5cff" : "var(--ink)", "stroke-width": e.by ? 2.2 : 1.2 }));
  if (old.length) el(G.log, "text", { x: 122, y: LOGY + 106, class: "zs", style: "font-size:10px" }, `${old.length} earlier`);
  const byReactions = S.log.filter((e) => e.by).length, cur = S.correlated ?? -1;
  el(G.log, "text", { x: RIGHT - 18, y: LOGY + 28, "text-anchor": "end", class: "zs" }, `${S.log.length} events in the store${byReactions ? ` · ↻ ${byReactions} from reactions` : ""} · tag = correlation id`);
  big.forEach((e, i) => {
    const x = 126 + dotsW + i * CS, y = LOGY + 39, age = S.pt - (e.at ?? 0), pop = Math.max(0, Math.min(1, age / 0.35));
    const g = el(G.log, "g", { transform: `translate(${x + CW / 2},${y + 31}) scale(${0.6 + 0.4 * ease(pop)}) translate(${-x - CW / 2},${-y - 31})` });
    // Correlation hasn't read this event yet: faded, with a dashed edge, until it does.
    const pending = e.id > cur;
    if (pending) g.setAttribute("opacity", 0.5);
    chip(g, x, y, CW, 62, color(e.stream), undefined, { rx: 9 });
    if (pending) el(g, "rect", { x: x + 4, y: y + 4, width: CW - 8, height: 54, rx: 6, fill: "none", stroke: "var(--ink)", "stroke-width": 1.5, "stroke-dasharray": "3 3" });
    if (e.by) el(g, "rect", { x: x - 4, y: y - 4, width: CW + 8, height: 70, rx: 12, fill: "none", stroke: "#6e5cff", "stroke-width": 2.5, "stroke-dasharray": "6 4" });
    el(g, "text", { x: x + 6, y: y + 19, style: "font:700 12.5px var(--f-mono)" }, `${e.by ? "↻" : ""}#${e.id}`);
    tag(g, x + CW - 40, y + 7, e.correlation);
    const lines = words(e.name, 0, 3); // one word per line
    lines.forEach((ln, j) => el(g, "text", { x: x + CW / 2, y: y + [46, 40, 35][lines.length - 1] + j * 12, "text-anchor": "middle", style: "font:600 10.5px var(--f-display)" }, ln));
  });

  // The rail lights up while a reaction's call travels it.
  const lit = S.railAt !== undefined && S.pt - S.railAt < 1.8;
  A.rail.setAttribute("stroke", lit ? "#6e5cff" : "var(--ink)");
  A.rail.setAttribute("stroke-width", lit ? 5 : 3);
  A.rail.setAttribute("stroke-dashoffset", lit ? -S.pt * 40 : 0);

  // The correlation cursor: how far correlate has read the log.
  if (cur >= 0) {
    const i = big.findIndex((e) => e.id > cur);
    const k = i < 0 ? big.length : i;
    const cx = k > 0 ? 126 + dotsW + k * CS - 3 : 126 + dotsW - 6;
    if (k > 0 || old.length) {
      el(G.log, "line", { x1: cx, y1: LOGY + 34, x2: cx, y2: LOGY + 104, stroke: "#6e5cff", "stroke-width": 3 });
      el(G.log, "text", { x: cx + 6, y: LOGY + 104, style: "font:700 11px var(--f-display);fill:#6e5cff" }, `correlate read ▸ #${cur}`);
    }
  }
}

// ---------------- config window ----------------
const config_html = () => `<h2>What Act ran</h2><p>${esc(REC.source)} as its module builds it, on an in-memory store, played from ${esc(REC.spec ?? REC.driver)}. Replayed ${Math.round(1 / SLOW * 10) / 10}× slower, skipping quiet stretches and holding while the narrator speaks.</p>
  <h2>Lanes</h2><table><tr><th>lane</th><th>lease</th><th>per batch</th></tr>${CFG.lanes.map((l) => `<tr><td>${esc(l.name)}</td><td>${esc(fmt(l.leaseMillis))}</td><td>${esc(l.streamLimit)}</td></tr>`).join("")}</table>
  <h2>Reactions</h2><table><tr><th>handler</th><th>on</th><th>target</th><th>lane</th><th>retries</th></tr>${CFG.reactions.map((r) => `<tr><td>${esc(r.handler)}</td><td>${esc(r.on.join(", "))}</td><td>${esc(r.target)}</td><td>${esc(r.lane)}</td><td>${esc(r.maxRetries)}${r.backoff ? `, backoff from ${esc(fmt(r.backoff.baseMs))}` : ""}</td></tr>`).join("")}</table>`;
