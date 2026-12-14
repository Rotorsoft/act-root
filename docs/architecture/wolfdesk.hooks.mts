/**
 * What WolfDesk's animation spec can't say as data: a clean database before the
 * run, and the read models as plain rows (only the fields a reader needs to
 * follow the story). See wolfdesk.animation.json.
 */
const db_module = () => import("../../packages/wolfdesk/src/drizzle/index.js");

/** Starts the day with empty read models. */
export async function start() {
  const { agents, db, init_tickets_db, tickets } = await db_module();
  await init_tickets_db();
  await db.delete(tickets).execute();
  await db.delete(agents).execute();
}

/** WolfDesk's read models, as its projections wrote them. */
export async function projections() {
  const { agents, db, tickets } = await db_module();
  const team = await db.select().from(agents).execute();
  const name = (id?: string | null) => team.find((a) => a.id === id)?.name ?? "";
  const rows = await db.select().from(tickets).execute();
  return {
    tickets: rows.map((t) => ({
      ticket: t.id,
      agent: name(t.agentId),
      status: t.closedById ? "closed" : t.resolvedById ? "resolved" : t.escalationId ? "escalated" : t.agentId ? "assigned" : "open",
    })),
    agents: team.map((a) => ({ agent: a.name, open: a.open })),
  };
}
