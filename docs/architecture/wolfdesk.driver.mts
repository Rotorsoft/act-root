/**
 * Simulated people for recording a real WolfDesk run (see the
 * animate-act-architecture skill's record.mts). The app is WolfDesk as
 * `packages/wolfdesk/src/bootstrap.ts` builds it; this file only plays the
 * people around it, the way `src/main.ts` and the tests do. The scenarios run
 * one after another on the same app and store, so tickets, subscriptions and
 * read models pile up as the day goes on:
 *
 * 1. The desk opens: two agents join, the first ticket is opened, assigned by
 *    a reaction, and answered (WolfDesk's development delivery channel flakes
 *    once per message, so the deliver reaction's retry is real)
 * 2. A rush: a third agent joins and four customers open tickets at once
 * 3. Timers: a ticket with three deadlines; WolfDesk's own timers escalate
 *    it, reassign it and close it, each on its own target
 * 4. The tracker goes down: the escalation webhook retries, backs off and
 *    blocks while the default lane keeps going, until an operator unblocks it
 * 5. Tickets get resolved: Act's close policy starts counting the 90 days
 *    after which a resolved ticket retires
 */
import { randomUUID } from "node:crypto";

let trackerDown = false;

export const meta = {
  app: "WolfDesk",
  title: "WolfDesk at Runtime",
  subtitle: "One recorded day of the real WolfDesk app: actions commit to state, and Act settles the reactions, lane by lane, batch by batch.",
  externals: { tracker: "Incident tracker" },
};

export function setup() {
  // WolfDesk's delivery channel flakes once per message in development.
  process.env.NODE_ENV = "development";
  process.env.WOLFDESK_DELIVERY_FAILS = "1";
  // The webhook captures fetch as it loads: stub the incident tracker.
  globalThis.fetch = (async () => {
    const status = trackerDown ? 503 : 200;
    (globalThis as any).__archExternal?.("tracker", status);
    return new Response(null, { status });
  }) as typeof fetch;
  // Keep the run's console quiet; the recording is the output.
  console.log = () => {};
  console.table = () => {};
}

const db_module = () => import("../../packages/wolfdesk/src/drizzle/index.js");

/** WolfDesk's read models, as its projections wrote them. */
export async function projections() {
  const { agents, db, tickets } = await db_module();
  const team = await db.select().from(agents).execute();
  const name = (id?: string | null) => team.find((a) => a.id === id)?.name ?? "";
  const rows = await db.select().from(tickets).execute();
  return {
    // Only the fields a reader needs to follow the story.
    tickets: rows.map((t) => ({
      ticket: t.id,
      agent: name(t.agentId),
      status: t.closedById ? "closed" : t.resolvedById ? "resolved" : t.escalationId ? "escalated" : t.agentId ? "assigned" : "open",
    })),
    agents: team.map((a) => ({ agent: a.name, open: a.open })),
  };
}

type Ctx = { sleep: (ms: number) => Promise<void>; mark: (label: string, extra?: Record<string, unknown>) => void };
const person = (name: string) => ({ id: randomUUID(), name });

// The desk, shared by every scenario.
const category = randomUUID();
const team: { id: string; name: string }[] = [];
const customers: Record<string, { id: string; name: string }> = {};
let next = 1;

async function hire(app: any, sleep: Ctx["sleep"], names: string[]) {
  const { agents, db } = await db_module();
  const { agentStream } = await import("../../packages/wolfdesk/src/agent.js");
  for (const name of names) {
    const a = { id: randomUUID(), name };
    team.push(a);
    await app.do("AddAgent", { stream: agentStream(a.id), actor: person("desk admin") }, { name, supportCategoryId: category });
  }
  // The assign reaction picks from the agents projection: wait until it holds the desk.
  while ((await db.select().from(agents).execute()).length < team.length) await sleep(50);
}

async function open(app: any, closeAfter?: Date) {
  const n = next++;
  const customer = (customers[`ticket-${n}`] = person(`customer ${n}`));
  await app.do("OpenTicket", { stream: `ticket-${n}`, actor: customer }, {
    productId: randomUUID(),
    supportCategoryId: category,
    priority: ["Low", "Medium", "High"][n % 3],
    title: `Ticket ${n}`,
    message: "It doesn't work",
    ...(closeAfter ? { closeAfter } : {}),
  });
  return `ticket-${n}`;
}

// Only the owner or the assigned agent can write: reply as the agent the
// assign reaction picked, once it has.
async function reply(app: any, sleep: Ctx["sleep"], stream: string) {
  let agentId: string | undefined;
  while (!(agentId = (await app.load("Ticket", stream)).state.agentId)) await sleep(50);
  const agent = team.find((a) => a.id === agentId)!;
  await app.do("AddMessage", { stream, actor: { id: agent.id, name: `agent ${agent.name}` } }, { body: "On it", to: customers[stream].id, attachments: {} });
}

const urgent = (app: any, stream: string, escalateMs: number, reassignMs = 60 * 60_000) =>
  app.do("AssignTicket", { stream, actor: person("supervisor") }, {
    agentId: team[0].id,
    escalateAfter: new Date(Date.now() + escalateMs),
    reassignAfter: new Date(Date.now() + reassignMs),
  });

export const scenarios = [
  {
    title: "The desk opens",
    summary: "Two agents join, the first ticket is opened, a reaction assigns it, and the agent's reply goes out by email.",
    async drive(app: any, { sleep, mark }: Ctx) {
      const { agents, db, init_tickets_db, tickets } = await db_module();
      await init_tickets_db();
      await db.delete(tickets).execute();
      await db.delete(agents).execute();
      mark("Ada and Ben join the support desk");
      await hire(app, sleep, ["Ada", "Ben"]);
      await sleep(600);
      mark("A customer opens ticket 1");
      const t = await open(app);
      await sleep(1_200);
      mark("The assigned agent replies");
      await reply(app, sleep, t);
      await sleep(2_500);
    },
  },
  {
    title: "A rush of tickets",
    summary: "Cy joins, then four customers open tickets at once, and the default lane handles them in batches, side by side.",
    async drive(app: any, { sleep, mark }: Ctx) {
      mark("Cy joins the desk for the rush");
      await hire(app, sleep, ["Cy"]);
      await sleep(400);
      mark("Four customers open tickets at the same moment");
      await Promise.all([1, 2, 3, 4].map(() => open(app)));
      await sleep(3_000);
    },
  },
  {
    title: "Timers",
    summary: "A new ticket gets three deadlines. WolfDesk's own timers escalate it, reassign it, and finally close it, each on its own target.",
    async drive(app: any, { sleep, mark }: Ctx) {
      mark("A customer opens a ticket that closes itself if idle, and a supervisor gives it a short escalation deadline");
      const t = await open(app, new Date(Date.now() + 9_000));
      await urgent(app, t, 3_000, 6_000);
      await sleep(1_000);
      mark("Nobody touches the ticket, so the timers do the work");
      await sleep(10_000);
    },
  },
  {
    title: "The tracker goes down",
    summary: "The escalation webhook's receiver fails; the webhook retries, backs off and blocks, until an operator unblocks it.",
    async drive(app: any, { sleep, mark }: Ctx) {
      trackerDown = true;
      mark("The incident tracker is down, and a new ticket is about to escalate", { external: "tracker", down: true });
      const t = await open(app);
      await urgent(app, t, 1_000);
      await sleep(1_500);
      mark("Meanwhile, another customer opens a ticket on the default lane");
      await open(app);
      await sleep(4_000);
      trackerDown = false;
      mark("The incident tracker is back", { external: "tracker", down: false });
      await sleep(300);
      mark("An operator unblocks the escalation webhook");
      await app.unblock({ stream: "ticket-escalation-webhooks", stream_exact: true });
      await sleep(1_500);
    },
  },
  {
    title: "Tickets get resolved",
    summary: "Customers mark their tickets resolved, and Act's close policy starts counting the 90 days until each one retires.",
    async drive(app: any, { sleep, mark }: Ctx) {
      mark("Two customers mark their tickets resolved");
      for (const stream of ["ticket-1", "ticket-2"])
        await app.do("MarkTicketResolved", { stream, actor: customers[stream] }, {});
      await sleep(3_000);
    },
  },
];
