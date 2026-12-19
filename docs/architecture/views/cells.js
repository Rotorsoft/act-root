// The picture of one app that serves many tenants: people on top, the machines and the table that
// says where each tenant lives below them, then the cells with their events, subscriptions and
// read models. player.html inlines it, so it shares the player's helpers and its state S, and gives
// it what every view does: INTRO, prepare, view_state, apply, tick, draw_view and config_html.
const INTRO = "A recorded run of the real app: one process per machine, and a real Postgres. Each color is one customer, so you can follow it.";
document.body.classList.add("cells");

// ---------------- what the recording holds ----------------
const CELLS = REC.cells, PEOPLE = Object.keys(REC.people);
const MACHINES = [...new Set(TRACE.filter((r) => r.op === "start").map((r) => r.machine))];
const TENANTS = [...new Set(Object.values(REC.people).filter(Boolean))];
const OPERATOR = TRACE.some((r) => r.op === "call");
const TENANT_COLORS = ["#ff8fa6", "#6bbcff", "#ffc24d", "#5fd6a4", "#bd93ff", "#ffa366", "#5cd3d5", "#f08be4"];
const CELL_COLORS = ["var(--mint)", "var(--sky)", "var(--lilac)", "var(--peach)"];
const tenantOf = (stream) => (stream.includes(":") ? stream.slice(0, stream.indexOf(":")) : undefined);
const color = (tenant) => (TENANTS.includes(tenant) ? TENANT_COLORS[TENANTS.indexOf(tenant) % TENANT_COLORS.length] : "#d8cfbf");
// The reaction behind a target, and whether one of its events is for that target.
const reactionOf = (target) => CFG.reactions.find((r) => r.target === target) ?? CFG.reactions.find((r) => r.target === `{tenant}:${target.slice(target.indexOf(":") + 1)}`);
const wants = (target, e) => CFG.reactions.some((r) => r.on.includes(e.name) && r.target.replace("{tenant}", tenantOf(e.stream) ?? "").replace("{stream}", e.stream) === target);

// ---------------- static layout ----------------
const text = (g, x, y, label, size = 13, opts = {}) =>
  el(g, "text", { x, y, "text-anchor": opts.anchor ?? "start", style: `font:${opts.weight ?? 600} ${size}px var(--f-${opts.mono ? "mono" : "display"});fill:${opts.fill ?? "var(--ink)"}` }, label);
const box = (g, x, y, w, h, fill, opts = {}) =>
  el(g, "rect", { x, y, width: w, height: h, rx: opts.rx ?? 12, fill, stroke: opts.stroke ?? "var(--ink)", "stroke-width": opts.line ?? 2, ...(opts.dash ? { "stroke-dasharray": opts.dash } : {}) });
const pill = (g, x, y, label, fill, w = label.length * 7.4 + 18) => { box(g, x, y, w, 21, fill, { rx: 10.5, line: 1.8 }); text(g, x + w / 2, y + 15, label, 12, { mono: true, anchor: "middle", weight: 700 }); return w; };
const layer = (id) => { const g = el(L.dyn, "g", { class: "dyn" }); dyns.set(id, g); return (G[id] = g); };

// People: who asks, with the tenant each one works for.
const WHO = [...PEOPLE, ...(OPERATOR ? ["operator"] : [])], PW = 1560 / WHO.length;
{
  WHO.forEach((name, i) => {
    const g = el(L.zones, "g", { class: "blk" }); blocks.set(`person:${name}`, g);
    const cx = 46 + i * PW, tenant = REC.people[name], fill = name === "operator" ? "#6e5cff" : color(tenant);
    el(g, "path", { d: `M ${cx - 22} 62 q 0 -28 22 -28 q 22 0 22 28 z`, fill, stroke: "var(--ink)", "stroke-width": 2.5 });
    el(g, "circle", { cx, cy: 22, r: 13, fill: "#ffe0c2", stroke: "var(--ink)", "stroke-width": 2.5 });
    text(g, cx, 80, name, 15, { anchor: "middle" });
    if (tenant) pill(g, cx - (tenant.length * 7.4 + 18) / 2, 86, tenant, fill);
    A[`person:${name}`] = [cx + 20, 46];
    layer(`person:${name}`);
  });
}

// Machines: one process each, with an app for every cell it opens.
const MY = 124, MH = 182, DIRX = 1206, MW = (DIRX - 34 - 14 * (MACHINES.length - 1)) / MACHINES.length;
const machineX = (m) => 16 + MACHINES.indexOf(m) * (MW + 14);
const CY = 356, CH = 534, CW = (1568 - 18 * (CELLS.length - 1)) / CELLS.length;
const cellX = (c) => 16 + CELLS.indexOf(c) * (CW + 18);
{
  const g = el(L.zones, "g", { class: "blk" }); blocks.set("machine", g);
  el(g, "rect", { x: 16, y: MY, width: DIRX - 34, height: MH, fill: "none" });
  for (const m of MACHINES) {
    const frame = el(L.zones, "g", { class: "blk" }); blocks.set(`machine:${m}`, frame);
    el(frame, "rect", { x: machineX(m), y: MY, width: MW, height: MH, fill: "none" });
    A[`machine:${m}`] = [machineX(m) + MW / 2, MY + 52];
    layer(`machine:${m}`);
  }
}
{
  const g = el(L.zones, "g", { class: "blk" }); blocks.set("tenants", g);
  el(g, "rect", { class: "shadow", x: DIRX + 4, y: MY + 4, width: 378, height: MH, rx: 16 });
  el(g, "rect", { class: "zone", x: DIRX, y: MY, width: 378, height: MH, rx: 16, fill: "var(--lemon)" });
  text(g, DIRX + 16, MY + 26, "act.tenants", 17, { weight: 700 });
  el(g, "text", { class: "zs", x: DIRX + 122, y: MY + 26 }, "one table: where each tenant lives");
  ["tenant", "lives in", ""].forEach((h, i) => el(g, "text", { class: "zs", x: DIRX + 18 + i * 120, y: MY + 47, style: "font-size:12px" }, h));
  layer("tenants");
}

// Cells: one store each, with its events, its subscriptions and its read models.
const EVH = 116, SUBW = CW * 0.47, LOWY = CY + 40 + EVH + 12, LOWH = CH - (LOWY - CY) - 12;
CELLS.forEach((c, i) => {
  const x = cellX(c), id = `cell:${c}`;
  const g = el(L.zones, "g", { class: "blk" }); blocks.set(id, g);
  el(g, "rect", { class: "shadow", x: x + 5, y: CY + 5, width: CW, height: CH, rx: 18 });
  el(g, "rect", { class: "zone", x, y: CY, width: CW, height: CH, rx: 18, fill: CELL_COLORS[i % CELL_COLORS.length] });
  text(g, x + 16, CY + 27, `cell ${c}`, 18, { weight: 700 });
  el(g, "text", { class: "zs", x: x + 92, y: CY + 27 }, "one store, home of");
  const part = (key, title, sub, px, py, w, h) => {
    const p = el(L.zones, "g", { class: "blk" }); blocks.set(`${id}:${key}`, p);
    box(p, px, py, w, h, "#fff");
    text(p, px + 12, py + 21, title, 15, { weight: 700 });
    el(p, "text", { class: "zs", x: px + 20 + title.length * 8, y: py + 21, style: "font-size:12px" }, sub);
    layer(`${id}:${key}`);
  };
  layer(id);
  part("events", "Events", "append-only, in order", x + 12, CY + 40, CW - 24, EVH);
  part("subs", "Subscriptions", "who reads, and what's waiting", x + 12, LOWY, SUBW, LOWH);
  part("models", "Read models", "tables for the screens", x + 24 + SUBW, LOWY, CW - SUBW - 36, LOWH);
  A[`${id}`] = [x + 260, CY + 20];
  A[`${id}:models`] = [x + 24 + SUBW + (CW - SUBW - 36) / 2, LOWY + 60];
});
const appXY = (m, c) => { const cells = S.machines.get(m)?.cells ?? CELLS, w = (MW - 24) / cells.length; return [machineX(m) + 12 + cells.indexOf(c) * w + w / 2, MY + 130]; };

function prepare() { END = TRACE.at(-1).t + 4000 * SLOW; }

// ---------------- replay ----------------
const view_state = () => ({
  later: [], chain: new Map(), machines: new Map(), homes: new Map(), bubbles: new Map(), look: null, read: null,
  cells: new Map(CELLS.map((c) => [c, { log: [], subs: new Map(), tables: {}, changes: {}, landed: 0 }])),
});
// Moves of one request, or of one cell's background work, follow each other: `fn` changes the
// picture when the move lands. A long queue speeds up, so the picture stays with the recording.
const then = (key, dur, fn, from = 0) => {
  const start = Math.max(S.pt, S.chain.get(key) ?? 0, from), d = start - S.pt > 1.2 ? dur * 0.35 : dur;
  S.chain.set(key, start + d);
  S.later.push({ at: start + d, fn });
  return [start - S.pt, d];
};
const dot = (from, to, fill, dur, delay) => S.dots.push({ from, to, fill, t0: S.pt + delay, dur });
function tick() {
  const due = S.later.filter((x) => S.pt >= x.at);
  if (!due.length) return;
  S.later = S.later.filter((x) => S.pt < x.at);
  for (const x of due.sort((a, b) => a.at - b.at)) x.fn();
}
const CHIP = 92, BIG = Math.floor((CW - 24 - 20) / CHIP);
const eventXY = (c, id) => {
  const log = S.cells.get(c).log, i = log.findIndex((e) => e.id === id), old = Math.max(0, log.length - BIG + (log.length > BIG ? 1 : 0));
  const left = cellX(c) + 22 + (old ? CHIP : 0);
  return i < 0 ? [left + Math.min(log.length, BIG - 1) * CHIP + 40, CY + 112] : i < old ? [cellX(c) + 40, CY + 112] : [left + (i - old) * CHIP + 42, CY + 112];
};
const rowY = (c, target) => LOWY + 38 + Math.max(0, targets(c).findIndex((s) => s.target === target)) * 46;
const targets = (c) => [...S.cells.get(c).subs.values()].sort((a, b) => !!tenantOf(a.target) - !!tenantOf(b.target));
const homeXY = (tenant) => [DIRX + 40, MY + 66 + Math.max(0, [...S.homes.keys()].indexOf(tenant)) * 27];
const sub = (c, target) => { const subs = S.cells.get(c).subs; let s = subs.get(target); if (!s) subs.set(target, (s = { target, at: -1, mark: -1, lease: null })); return s; };
const waiting = (c, s) => S.cells.get(c).log.filter((e) => e.id > s.at && e.id <= s.mark && wants(s.target, e));
const say_request = (r) => (r.ask === "signup" ? "sign up" : r.stream ? `${r.ask} ${r.stream}` : `${r.ask} of ${r.of}`);

function apply(r) {
  const cell = r.cell && S.cells.get(r.cell), req = r.request && `request ${r.request}`, me = A[`machine:${r.machine}`];
  if (r.op === "scenario") { S.scn = r.i; S.read = null; S.bubbles.clear(); }
  else if (r.op === "start") S.machines.set(r.machine, { cells: r.cells, at: S.pt, work: new Map() });
  else if (r.op === "stop") S.machines.get(r.machine).stopped = true;
  else if (r.op === "request") {
    const [d, dur] = then(req, 0.6, () => (S.machines.get(r.machine).asked = { who: r.who, tenant: r.tenant, text: say_request(r), at: S.pt }));
    dot(A[`person:${r.who}`], me, color(r.tenant), dur, d);
    S.bubbles.set(r.who, { text: say_request(r) });
  } else if (r.op === "locate" && req) {
    const [d, dur] = then(req, 0.8, () => {});
    dot(me, () => homeXY(r.tenant), color(r.tenant), dur / 2, d);
    dot(() => homeXY(r.tenant), me, color(r.tenant), dur / 2, d + dur / 2);
    if (r.home) S.later.push({ at: S.pt + d + dur / 2, fn: () => (S.look = { tenant: r.tenant, until: S.pt + 1.6 }) });
  } else if (r.op === "admit") {
    const [d, dur] = then(req ?? "operator", 0.7, () => S.homes.set(r.tenant, { cell: r.cell, at: S.pt }));
    dot(me, () => homeXY(r.tenant), color(r.tenant), dur, d);
  } else if (r.op === "freeze") {
    const [d, dur] = then("operator", 0.5, () => { const home = S.homes.get(r.tenant); if (home) home.frozen = true; });
    dot(me, () => homeXY(r.tenant), "#6e5cff", dur, d);
  } else if (r.op === "commit") {
    const [d, dur] = then(req ?? r.cell, 0.7, () => { for (const e of r.events) cell.log.push({ ...e, at: S.pt }); cell.log.sort((a, b) => a.id - b.id); });
    cell.landed = S.pt + d + dur;
    for (const e of r.events) dot(me, () => eventXY(r.cell, e.id), color(tenantOf(e.stream)), dur, d);
  } else if (r.op === "answer") {
    const bad = r.status >= 400;
    const [d, dur] = then(req, 0.5, () => {
      S.bubbles.set(r.who, { text: bad ? `${r.status} · ${r.body}` : `${r.status} · ${say_request(r)} ✓`, bad });
      const m = S.machines.get(r.machine);
      if (m.asked?.who === r.who) m.asked.done = S.pt;
    });
    dot(me, A[`person:${r.who}`], bad ? "#e0344a" : color(r.tenant), dur, d);
  } else if (r.op === "read") {
    S.read = null;
    S.machines.get(r.machine).asked = { who: r.who, tenant: r.tenant, text: r.sql ?? `SELECT * FROM ${r.cell}.${r.table}`, at: S.pt };
    const key = `read ${r.t}`, models = A[`cell:${r.cell}:models`];
    let [d, dur] = then(key, 0.5, () => {}); dot(A[`person:${r.who}`], me, color(r.tenant), dur, d);
    [d, dur] = then(key, 0.6, () => (S.read = { cell: r.cell, table: r.table, error: r.error, keys: r.rows?.map((row) => String(Object.values(row)[0])) })); dot(me, models, color(r.tenant), dur, d);
    [d, dur] = then(key, 0.9, () => { S.bubbles.set(r.who, r.error ? { text: r.error, bad: true } : { text: `${r.rows.length} row${r.rows.length === 1 ? "" : "s"}: ${Object.values(r.rows[0] ?? {})[0] ?? ""}` }); S.machines.get(r.machine).asked.done = S.pt; }); dot(models, A[`person:${r.who}`], r.error ? "#e0344a" : color(r.tenant), dur, d);
  } else if (r.op === "subscribe") {
    const fn = () => { for (const x of r.streams) { const s = sub(r.cell, x.stream); if (x.mark !== undefined) s.mark = Math.max(s.mark, x.mark); } };
    const marked = r.streams.filter((x) => x.mark !== undefined);
    if (!marked.length) return fn();
    const [d, dur] = then(r.cell, 0.5, fn, cell.landed);
    for (const x of marked) dot(() => eventXY(r.cell, x.mark), () => [cellX(r.cell) + 200, rowY(r.cell, x.stream) + 30], color(tenantOf(x.stream)), dur, d);
  } else if (r.op === "claim") {
    const [d, dur] = then(r.cell, 0.6, () => {
      for (const l of r.leases) sub(r.cell, l.stream).lease = r.machine;
      S.machines.get(r.machine).work.set(r.cell, { at: S.pt, items: r.leases.map((l) => ({ target: l.stream, events: waiting(r.cell, sub(r.cell, l.stream)) })) });
    });
    for (const l of r.leases) dot(() => [cellX(r.cell) + 200, rowY(r.cell, l.stream) + 30], () => appXY(r.machine, r.cell), color(tenantOf(l.stream)), dur, d);
  } else if (r.op === "ack" || r.op === "block") {
    const [d, dur] = then(r.cell, 0.7, () => {
      for (const l of r.leases) { const s = sub(r.cell, l.stream); s.at = Math.max(s.at, l.at); s.blocked = r.op === "block"; if (s.lease === r.machine) s.lease = null; }
      const work = S.machines.get(r.machine).work.get(r.cell);
      if (work) work.done = S.pt;
    });
    for (const l of r.leases) dot(() => appXY(r.machine, r.cell), A[`cell:${r.cell}:models`], color(tenantOf(l.stream)), dur, d);
  } else if (r.op === "tables") {
    then(r.cell, 0.05, () => {
      for (const [name, rows] of Object.entries(r.tables)) {
        const was = new Map((cell.tables[name] ?? []).map((row) => [Object.values(row)[0], JSON.stringify(row)]));
        for (const row of rows) if (was.get(Object.values(row)[0]) !== JSON.stringify(row)) cell.changes[`${name} ${Object.values(row)[0]}`] = S.pt;
      }
      cell.tables = r.tables;
    });
  } else if (r.op === "call") {
    S.machines.get(r.machine).asked = { who: "operator", text: `${r.call}(${r.args.join(", ")})`, at: S.pt };
    S.bubbles.set("operator", { text: `${r.call}(${r.args.join(", ")})` });
    dot(A["person:operator"], me, "#6e5cff", 0.6, 0);
  } else if (r.op === "called") {
    then("operator", 0.4, () => { S.bubbles.set("operator", { text: `${r.call}(${r.args.join(", ")}) ✓` }); const asked = S.machines.get(r.machine).asked; if (asked?.who === "operator") asked.done = S.pt; });
  } else if (r.op === "moved") {
    const from = S.cells.get(r.from), to = S.cells.get(r.to);
    const busy = Math.max(S.chain.get(r.from) ?? 0, S.chain.get(r.to) ?? 0, from.landed, to.landed);
    const [d, dur] = then("operator", 1.5, () => {
      const mine = (e) => tenantOf(e.stream) === r.tenant, old = from.log.filter(mine);
      from.log = from.log.filter((e) => !mine(e));
      to.log = [...to.log, ...r.events.map((e) => ({ ...e, at: S.pt }))].sort((a, b) => a.id - b.id);
      // Each target keeps its place: the last moved event it had read.
      const place = (id) => { const n = old.filter((e) => e.id <= id).length; return n ? r.events[n - 1].id : -1; };
      for (const s of [...from.subs.values()]) if (tenantOf(s.target) === r.tenant) { from.subs.delete(s.target); to.subs.set(s.target, { ...s, at: place(s.at), mark: place(s.mark) }); }
      S.homes.set(r.tenant, { cell: r.to, at: S.pt, frozen: true });
    }, busy);
    for (const c of [r.from, r.to]) S.chain.set(c, S.pt + d + dur);
    r.events.forEach((e, i) => dot([cellX(r.from) + 60 + i * 60, CY + 112], [cellX(r.to) + 60 + (i + 1) * 70, CY + 112], color(r.tenant), dur - 0.4, d + i * 0.05));
  }
}

// ---------------- draw ----------------
// On a phone the picture is wider than the screen: bring what the caption is about into view.
let followed = null;
function follow() {
  const stage = svg.parentNode, focus = blocks.get(S.current?.focus.at(-1));
  if (followed === S.current || stage.scrollWidth <= stage.clientWidth) return;
  followed = S.current;
  if (S.current?.card) stage.scrollTo({ left: (stage.scrollWidth - stage.clientWidth) / 2 });
  if (!focus) return;
  const r = focus.getBoundingClientRect(), s = stage.getBoundingClientRect();
  stage.scrollTo({ left: stage.scrollLeft + r.left - s.left - Math.max(0, (s.width - r.width) / 2), behavior: "smooth" });
}
function draw_view() {
  follow();
  for (const g of Object.values(G)) if (g !== G.card) clear(g);

  // What each person asked, and the answer.
  for (const [who, b] of S.bubbles) {
    const x = 84 + WHO.indexOf(who) * PW, n = Math.floor((PW - 104) / 7.4), lines = [];
    for (const w of b.text.split(" ")) lines.length && `${lines.at(-1)} ${w}`.length <= n ? (lines[lines.length - 1] += ` ${w}`) : lines.push(w);
    const shown = lines.slice(0, 3), w = Math.max(...shown.map((l) => Math.min(n, l.length))) * 7.4 + 22;
    const g = G[`person:${who}`];
    box(g, x, 14, w, 14 + shown.length * 17, b.bad ? "#ffd0d6" : "#fff", { rx: 10 });
    shown.forEach((l, i) => text(g, x + 11, 33 + i * 17, clip(l, n), 12, { mono: true, fill: b.bad ? "#a3142a" : "var(--ink)" }));
  }

  // The machines, each with the request in hand and its app for every cell.
  for (const m of MACHINES) {
    const g = G[`machine:${m}`], x = machineX(m), on = S.machines.get(m);
    if (!on || on.stopped) {
      box(g, x, MY, MW, MH, "none", { dash: "8 7", rx: 16, stroke: "#a89f8f" });
      if (on) text(g, x + MW / 2, MY + MH / 2 + 5, `${m} stopped`, 15, { anchor: "middle", fill: "var(--soft)" });
      continue;
    }
    el(g, "rect", { class: "shadow", x: x + 4, y: MY + 4, width: MW, height: MH, rx: 16 });
    el(g, "rect", { class: "zone", x, y: MY, width: MW, height: MH, rx: 16, fill: "var(--paper)" });
    text(g, x + 14, MY + 25, m, 17, { weight: 700 });
    el(g, "text", { class: "zs", x: x + 22 + m.length * 9, y: MY + 25 }, "one process");
    box(g, x + 12, MY + 36, MW - 24, 30, "#fff", { rx: 9, line: 1.6 });
    const asked = on.asked && !(S.pt - on.asked.done > 1.5) ? on.asked : null;
    if (asked) {
      el(g, "circle", { cx: x + 27, cy: MY + 51, r: 7, fill: asked.who === "operator" ? "#6e5cff" : color(asked.tenant), stroke: "var(--ink)", "stroke-width": 1.8 });
      text(g, x + 41, MY + 56, clip(`${asked.who}: ${asked.text}`, Math.floor((MW - 70) / 7.3)), 12, { mono: true });
    } else text(g, x + 24, MY + 56, "ready for any request", 12.5, { fill: "var(--soft)", weight: 500 });
    const w = (MW - 24) / on.cells.length;
    on.cells.forEach((c, i) => {
      const ax = x + 12 + i * w, work = on.work.get(c), fresh = work && !(S.pt - work.done > 1.3);
      // The app works on its cell.
      el(g, "line", { x1: ax + w / 2 - 3, y1: MY + MH, x2: cellX(c) + 330 + MACHINES.indexOf(m) * 60, y2: CY, stroke: fresh ? "#6e5cff" : "#a89f8f", "stroke-width": fresh ? 4 : 2, "stroke-dasharray": fresh ? "9 5" : "3 6" });
      box(g, ax, MY + 74, w - 6, 98, CELL_COLORS[CELLS.indexOf(c) % CELL_COLORS.length], { rx: 10, line: fresh ? 3 : 1.8, stroke: fresh ? "#6e5cff" : "var(--ink)" });
      text(g, ax + 10, MY + 92, `app for ${c}`, 13.5, { weight: 700 });
      if (!fresh) return;
      work.items.slice(0, 3).forEach((it, k) => {
        el(g, "circle", { cx: ax + 15, cy: MY + 108 + k * 20, r: 5.5, fill: color(tenantOf(it.target)), stroke: "var(--ink)", "stroke-width": 1.5 });
        text(g, ax + 25, MY + 112 + k * 20, `${clip(it.target, Math.floor((w - 55) / 7.4))}${work.done ? " ✓" : ""}`, 12.2, { mono: true });
      });
    });
  }

  // Where each tenant lives.
  [...S.homes].forEach(([tenant, home], i) => {
    const y = MY + 53 + i * 27, look = S.look?.tenant === tenant && S.pt < S.look.until;
    if (look || S.pt - home.at < 1.5) box(G.tenants, DIRX + 8, y - 2, 362, 26, "#fff", { rx: 8, line: 2.5, stroke: "#6e5cff" });
    pill(G.tenants, DIRX + 16, y, tenant, color(tenant));
    text(G.tenants, DIRX + 138, y + 16, home.cell, 14, { mono: true, weight: 700 });
    if (home.frozen) text(G.tenants, DIRX + 210, y + 16, "❄ frozen: it waits", 13, { fill: "#4a3bd1" });
  });

  for (const c of CELLS) {
    const id = `cell:${c}`, x = cellX(c), { log, tables, changes } = S.cells.get(c);
    let px = x + 218;
    for (const [tenant, home] of S.homes) if (home.cell === c) px += pill(G[id], px, CY + 11, tenant, home.frozen ? "#fff" : color(tenant)) + 8;

    // Events: the newest as chips, how many came before.
    const g = G[`${id}:events`], cut = log.length > BIG ? log.length - BIG + 1 : 0;
    if (cut) { text(g, x + 62, CY + 108, `+${cut}`, 20, { anchor: "middle", weight: 700 }); text(g, x + 62, CY + 126, "earlier", 12, { anchor: "middle", fill: "var(--soft)" }); }
    if (!log.length) text(g, x + 26, CY + 112, "nothing yet", 13, { fill: "var(--soft)", weight: 500 });
    log.slice(cut).forEach((e, i) => {
      const ex = x + 22 + (cut ? CHIP : 0) + i * CHIP, tenant = tenantOf(e.stream), k = ease(Math.min(1, (S.pt - e.at) / 0.35)), still = S.homes.get(tenant)?.frozen;
      const chip_g = el(g, "g", { opacity: still ? 0.5 : 1, transform: `translate(${ex + 42},${CY + 112}) scale(${0.6 + 0.4 * k}) translate(${-ex - 42},${-CY - 112})` });
      chip(chip_g, ex, CY + 76, 84, 70, color(tenant), undefined, { rx: 9 });
      text(chip_g, ex + 8, CY + 93, `#${e.id}`, 12, { mono: true, weight: 700 });
      text(chip_g, ex + 42, CY + 113, clip(e.stream, 12), 11.3, { mono: true, anchor: "middle", weight: 700 });
      text(chip_g, ex + 42, CY + 133, clip(e.name, 14), 12.5, { anchor: "middle" });
    });

    // Subscriptions: one row per target, with the events it waits for and who leases it.
    targets(c).slice(0, 7).forEach((s, i) => {
      const sg = G[`${id}:subs`], y = LOWY + 32 + i * 46, r = reactionOf(s.target), tenant = tenantOf(s.target), q = waiting(c, s);
      box(sg, x + 20, y, SUBW - 16, 42, s.blocked ? "#ffd0d6" : s.lease ? "#ece7ff" : "#fffaf0", { rx: 9, line: s.lease ? 2.6 : 1.4, stroke: s.lease ? "#6e5cff" : "#d9cdb5" });
      el(sg, "circle", { cx: x + 33, cy: y + 14, r: 6, fill: color(tenant), stroke: "var(--ink)", "stroke-width": 1.6 });
      text(sg, x + 45, y + 18, clip(s.target, 18), 12.5, { mono: true, weight: 700 });
      el(sg, "text", { class: "zs", x: x + 45, y: y + 34, style: "font-size:12px" }, `${r?.projection ? "projection" : "reaction"}, ${tenant ? `only ${tenant}` : "every tenant"}`);
      text(sg, x + SUBW - 4, y + 18, s.blocked ? "✕ blocked" : s.lease ? `🔒 ${s.lease}` : q.length ? "waiting" : s.at < 0 ? "no events yet" : "caught up", 12, { anchor: "end", fill: s.lease ? "#4a3bd1" : "var(--soft)" });
      q.slice(0, 6).forEach((e, k) => el(sg, "rect", { x: x + SUBW - 20 - k * 18, y: y + 24, width: 14, height: 12, rx: 3, fill: color(tenantOf(e.stream)), stroke: "var(--ink)", "stroke-width": 1.4 }));
    });

    // Read models: the rows of every tenant in one table. While someone reads it, only what they got.
    const mg = G[`${id}:models`], mx = x + 24 + SUBW, mw = CW - SUBW - 36, names = Object.keys(tables);
    let y = LOWY + 46;
    names.forEach((name, n) => {
      const rows = tables[name], cols = Object.keys(rows[0] ?? {}), room = Math.floor((LOWH - 60 - names.length * 42) * (n ? 0.36 : 0.64) / 17);
      const read = S.read?.cell === c && S.read.table === name ? S.read : null;
      if (read?.error) box(mg, mx + 6, y - 16, mw - 12, 30 + Math.min(room, rows.length) * 17, "#ffd0d6", { rx: 8, stroke: "var(--bad)" });
      text(mg, mx + 12, y, `${c}.${name}`, 13, { mono: true, weight: 700 });
      text(mg, mx + mw - 12, y, read?.error ? "refused" : `${rows.length} row${rows.length === 1 ? "" : "s"}`, 12, { anchor: "end", fill: read?.error ? "var(--bad)" : "var(--soft)" });
      const cw = (mw - 24) / Math.max(1, cols.reduce((s, col, j) => s + (j || cols.length < 4 ? 1 : 1.5), 0)), colX = cols.map((_, j) => mx + 12 + (j ? (cols.length < 4 ? j : j + 0.5) * cw : 0));
      cols.forEach((col, j) => el(mg, "text", { class: "zs", x: colX[j], y: y + 15, style: "font-size:12px" }, col));
      const fresh = (row) => changes[`${name} ${Object.values(row)[0]}`] ?? 0;
      const shown = [...rows].sort((a, b) => fresh(b) - fresh(a)).slice(0, room);
      shown.forEach((row, k) => {
        const ry = y + 32 + k * 17, key = String(Object.values(row)[0]), got = read?.keys?.includes(key);
        const rg = el(mg, "g", { opacity: read && !got ? 0.16 : 1 });
        el(rg, "rect", { x: mx + 6, y: ry - 12, width: mw - 12, height: 16, rx: 4, fill: color(row.tenant), "fill-opacity": S.pt - fresh(row) < 1.4 || got ? 0.95 : 0.4, ...(got ? { stroke: "#6e5cff", "stroke-width": 2.5 } : {}) });
        cols.forEach((col, j) => text(rg, colX[j], ry, clip(String(row[col]), 13), 12, { mono: true }));
      });
      if (rows.length > room) text(mg, mx + mw / 2 , y, `newest ${room} shown`, 11, { anchor: "middle", fill: "var(--soft)", weight: 500 });
      y += 50 + room * 17;
    });
  }
}

// ---------------- config window ----------------
const config_html = () => `<h2>What ran</h2><p>${esc(REC.source)}, on a real Postgres, with every machine a process of its own, played from ${esc(REC.spec)}. Each move is a recorded call or request. Replayed ${Math.round(1 / SLOW)}× slower, skipping quiet stretches.</p>
  <h2>Cells</h2><p>${CELLS.map(esc).join(", ")}: one Postgres schema each, in one database.</p>
  <h2>Reactions</h2><table><tr><th>handler</th><th>on</th><th>target</th></tr>${CFG.reactions.map((r) => `<tr><td>${esc(r.handler)}</td><td>${esc(r.on.join(", "))}</td><td>${esc(r.target)}</td></tr>`).join("")}</table>`;
