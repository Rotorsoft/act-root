/**
 * The captions of a recording made on cells (several machines, many tenants):
 * each thing Act does for tenants, explained the first time it happens. Like
 * captions() in architecture.mjs, they are worked out from the recording, so
 * every app with cells gets the same explanations.
 */

/** The calls only a cells recording holds. */
export const CELL_OPS = ["start", "stop", "request", "answer", "locate", "admit", "freeze", "purge", "read", "tables", "call", "called", "moved"];

const LETTERS = { 0: "zero", 1: "one", 2: "two", 3: "three", 4: "four", 5: "five", 6: "six", 7: "seven", 8: "eight", 9: "nine" };

/** Spells what a voice would misread: `us1` as "U S one", `acme:inv-1` as "acme, inv 1". */
export function speak_cells(say, cells) {
  const spoken = (cell) => [...cell].map((c) => LETTERS[c] ?? c.toUpperCase()).join(" ");
  return cells
    .reduce((s, cell) => s.replace(new RegExp(`\\b${cell}\\b`, "g"), spoken(cell)), say)
    .replace(/act\.tenants/g, "the act tenants table")
    .replace(/\b(machine) (\d)\b/gi, (_, m, n) => `${m} ${LETTERS[n]}`)
    .replace(/\b([a-z]+):([a-z]+)-(\d+)/g, "$1, $2 $3")
    .replace(/\b([a-z]+):([a-z]+)\b/g, "$1 $2")
    .replace(/\binv (\d+)/g, "invoice $1");
}

const list = (items) => (items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}` : items[0]);
const tenant_of = (stream) => (stream.includes(":") ? stream.slice(0, stream.indexOf(":")) : undefined);

/** Every caption but the order and the voice, which architecture.mjs adds. */
export function cell_captions(rec) {
  const out = [];
  const seen = new Set();
  const once = (id, t, say, focus) => {
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ t, say, focus });
  };
  const projections = new Set(rec.config.projections);
  const homes = new Map(); // tenant -> its cell
  const frozen = new Set();
  const moved = new Map(); // tenant -> the cell it moved to
  const refused = new Set(); // requests a frozen tenant has to send again
  const machines = [];
  const cells = list(rec.cells.map((c) => `\`${c}\``));
  for (const r of rec.trace) {
    const machine = `machine:${r.machine}`, cell = `cell:${r.cell}`, M = `**${r.machine?.replace(/^m/, "M")}**`;
    if (r.op === "scenario") out.push({ t: r.t, card: true, scenario: r.i, say: `Scenario ${r.i + 1}: **${r.title}.** ${r.summary ?? ""}`.trim(), focus: [] });
    if (r.op === "mark") out.push({ t: r.t, say: `**${r.label}.**`, focus: [], chapter: true });
    if (r.op === "start") {
      machines.push(r.machine);
      if (machines.length === 1) once("cell", r.t, `A **cell** is one store, with its own events, subscriptions and read models. This app has ${rec.cells.length}: ${cells}.`, rec.cells.map((c) => `cell:${c}`));
      if (machines.length === 1) once("machine", r.t, `A **machine** is one running process. ${M} opens ${r.cells.length > 1 ? "every cell" : "its cell"} and builds an **app** for each one, from the same code.`, [machine]);
      else if (machines.length === 2) once("second", r.t, `${M} does the same. A machine keeps no data of its own, so it doesn't matter which one you talk to.`, [machine]);
      else once(`start:${r.machine}`, r.t, `${M} joins. It opens the same cells and is ready to work. Nothing changes in the cells.`, [machine]);
    }
    if (r.op === "stop") once("stop", r.t, `${M} finishes what it has in hand and stops. Every event is in the cells, so nothing is lost and the others carry on.`, [machine]);
    if (r.op === "admit") {
      const first = !homes.size, from = homes.get(r.tenant);
      if (first) once("admit", r.t, `\`${r.tenant}\` is a new **tenant**, Act's word for a customer. Act writes one row for it, in one table for all cells: ${r.tenant} lives in \`${r.cell}\`.`, ["tenants", cell]);
      else if (!from && ![...homes.values()].includes(r.cell)) once("admit2", r.t, `\`${r.tenant}\` gets a home in \`${r.cell}\`. A tenant lives in one cell at a time, with all of its data.`, ["tenants", cell]);
      if (frozen.has(r.tenant)) once("readmit", r.t, `\`${r.tenant}\` may work again, now in \`${r.cell}\`. Its reactions go on from where they were.`, ["tenants", cell]);
      frozen.delete(r.tenant);
      homes.set(r.tenant, r.cell);
    }
    if (r.op === "request" && r.ask !== "signup") once("request", r.t, `**${r.who}** sends a request. It names the tenant, \`${r.tenant}\`, and any machine can take it. This one goes to ${r.machine}.`, [`person:${r.who}`, machine]);
    if (r.op === "locate" && r.home && seen.has("request")) once("locate", r.t, `The machine looks up where \`${r.tenant}\` lives, as it does for every request. The answer is \`${r.home.cell}\`.`, [machine, "tenants"]);
    if (r.op === "commit") {
      const e = r.events[0], tenant = tenant_of(e.stream);
      if (refused.has(tenant) && moved.get(tenant) === r.cell) once("carry-on", r.t, `**${r.actor}**'s request is sent again. The machine looks \`${tenant}\` up, finds \`${r.cell}\`, and the work lands there.`, [machine, "tenants", `${cell}:events`]);
      once("commit", r.t, `The event lands in \`${r.cell}\`, on the stream \`${e.stream}\`. The part before the colon is the tenant, so every event says whose it is.`, [machine, `${cell}:events`]);
      if (r.cell !== homes.values().next().value) once("commit2", r.t, `**${r.actor}** works for \`${tenant}\`, so the same kind of request ends in \`${r.cell}\`. The code is the same, and only the cell differs.`, [machine, `${cell}:events`]);
      if (frozen.size && !frozen.has(tenant)) once("meanwhile", r.t, `Meanwhile **${r.actor}** keeps working in \`${r.cell}\`. Only \`${[...frozen][0]}\` waits.`, [`person:${r.actor}`, `${cell}:events`]);
    }
    if (r.op === "read" && r.rows) {
      const others = [...homes].filter(([t, c]) => c === r.cell && t !== r.tenant).map(([t]) => t);
      once("read", r.t, `**${r.who}** asks for the whole \`${r.table}\` table, and gets only the rows of \`${r.tenant}\`. Postgres hides the rows of ${list(others)}, because the request says who it's for.`, [`person:${r.who}`, `${cell}:models`]);
      if (r.tenant !== homes.keys().next().value) once("read2", r.t, `**${r.who}** sends the very same query, and gets only the rows of \`${r.tenant}\`.`, [`person:${r.who}`, `${cell}:models`]);
    }
    if (r.op === "read" && r.error) once("no-tenant", r.t, "A request that names **no tenant** is refused. So code that forgets to say who it's for gets an error, and never somebody's data.", [`person:${r.who}`, `${cell}:models`]);
    if (r.op === "answer" && r.status === 403) once("403", r.t, `**${r.who}** works for \`${r.tenant}\` and asks for the data of \`${r.of}\`. The machine answers **403** before it touches any cell.`, [`person:${r.who}`, machine]);
    if (r.op === "claim") {
      const shared = r.leases.find((l) => projections.has(l.stream)), own = r.leases.filter((l) => tenant_of(l.stream));
      const here = [...homes].filter(([, c]) => c === r.cell).map(([t]) => t);
      if (shared && seen.has("commit")) once("projection", r.t, `A **projection** picks the event up and writes a row in a read model, the table the screens use. ${M} **leases** the work, so no other machine does it too.`, [machine, `${cell}:subs`, `${cell}:models`]);
      if (shared && own.length > 1) {
        once("shared", r.t, `\`${shared.stream}\` is one projection for the whole cell. It reads the events of ${list(here)} together. A reaction doesn't answer anyone's request, so it sees every tenant.`, [machine, `${cell}:subs`, `${cell}:models`]);
        once("per-tenant", r.t, `\`${own[0].stream}\` and \`${own[1].stream}\` are the same reaction, with a queue for each tenant. A busy customer doesn't hold up the others.`, [`${cell}:subs`]);
      }
      if (machines.indexOf(r.machine) > 1) once("share", r.t, `${M} takes its first work, in \`${r.cell}\`. Whichever machine is free leases what's waiting, so they share the load with no plan.`, [machine, `${cell}:subs`]);
    }
    if (r.op === "freeze") {
      frozen.add(r.tenant);
      once("freeze", r.t, `First, Act **freezes** \`${r.tenant}\`: from now on its new work has to wait, so nothing changes while it moves.`, ["tenants"]);
    }
    if (r.op === "answer" && r.status === 503) {
      refused.add(r.tenant);
      once("503", r.t, `**${r.who}** works for \`${r.tenant}\`, and gets a **503**: try again soon.`, [`person:${r.who}`, "tenants"]);
    }
    if (r.op === "moved") {
      moved.set(r.tenant, r.to);
      once("moved", r.t, `Then its ${r.events.length} events and its subscriptions move to \`${r.to}\` in **one step**, together with its row in the table. All of it moves, or none of it does.`, [`cell:${r.from}`, "tenants", `cell:${r.to}`]);
    }
  }
  out.push({ t: rec.trace.at(-1).t, say: "So: a **cell** holds the data, a **machine** does the work, and a **tenant** is a customer who lives in one cell. Add machines for more load, and cells for more customers.", focus: [] });
  return out;
}
