/**
 * The edge: the one door in front of every deployment. It checks who is
 * calling, asks the directory which database serves the tenant, and passes the
 * request to that deployment, which picks the cell with `locate` as before.
 *
 * Deployments are reachable only through it. Their own `/signup` stays closed:
 * a sign-up must write the directory first.
 */
import { Hono } from "hono";
import type { Directory, Entry } from "./directory.js";

/** One database, as the edge sees it: its machines' front door. */
export type Deployment = {
  name: string;
  /** Sends a request to one of its machines, as a load balancer would. */
  fetch: (request: Request) => Promise<Response>;
  /** Adds a tenant in one of its cells, by its own rule. Can be repeated. */
  onboard: (tenant: string) => Promise<string>;
};

export type EdgeOptions = {
  directory: Directory;
  /** The deployments this edge can reach, by database name. */
  deployments: ReadonlyMap<string, Deployment>;
  /** Who is calling. Throws when nobody is. */
  user: (request: Request) => { tenant: string } | Promise<{ tenant: string }>;
  /** Picks a database for a new tenant, among those that take sign-ups. */
  pick: (accepting: string[]) => string | Promise<string>;
};

// Answers that may mean the request went to a database the tenant has left.
// None of them committed anything, so the request can go again.
const LOOK_AGAIN = new Set([404, 421, 503]);
// A move ends with one change of database, so a request follows it at most
// once. A few more tries cover a second move right after the first.
const TRIES = 3;

export function openEdge({ directory, deployments, user, pick }: EdgeOptions) {
  const caller = async (request: Request) =>
    (async () => user(request))().catch(() => null);
  const busy = (text: string) =>
    new Response(text, { status: 503, headers: { "Retry-After": "2" } });
  const served = (entry: Entry) => deployments.get(entry.database);

  const web = new Hono();

  web.post("/signup", async (c) => {
    const who = await caller(c.req.raw);
    if (!who) return c.text("Who are you?", 401);
    // The directory first: from here on the tenant has one database, the
    // one every later sign-up of it finds.
    const entry = await directory.claim(who.tenant, pick);
    if (entry.ready) return c.json({ tenant: who.tenant }, 200);
    const deployment = served(entry);
    if (!deployment) return busy(`${entry.database} is down`);
    await deployment.onboard(who.tenant);
    await directory.ready(who.tenant);
    return c.json({ tenant: who.tenant }, 201);
  });

  web.all("/api/:tenant/*", async (c) => {
    const tenant = c.req.param("tenant");
    const who = await caller(c.req.raw);
    if (!who) return c.text("Who are you?", 401);
    if (who.tenant !== tenant) return c.text("Not yours", 403);
    let answer: Response | undefined;
    let last: string | undefined;
    for (let attempt = 0; attempt < TRIES; attempt++) {
      // Read fresh every time: an answer from before a move is wrong after it.
      const entry = await directory.find(tenant);
      if (!entry) return c.text("No such tenant", 404);
      // A sign-up that hasn't finished. Never finish it from a request: only a
      // sign-up, or the sweep that retries them, adds a tenant.
      if (!entry.ready) return busy("Signing up, try again soon");
      // The same database as last time: its answer stands.
      if (entry.database === last) return answer!;
      const deployment = served(entry);
      if (!deployment) return busy(`${entry.database} is down`);
      last = entry.database;
      answer = await deployment.fetch(c.req.raw.clone());
      if (!LOOK_AGAIN.has(answer.status)) return answer;
    }
    return answer!;
  });

  return { web };
}

/**
 * Finishes sign-ups that picked a database and stopped there, such as after a
 * crash. Run it now and then. Repeating it changes nothing.
 */
export async function finishSignUps(
  { directory, deployments }: Pick<EdgeOptions, "directory" | "deployments">,
  olderThanSeconds = 30
) {
  let finished = 0;
  for (const entry of await directory.unfinished(olderThanSeconds)) {
    const deployment = deployments.get(entry.database);
    if (!deployment) continue;
    await deployment.onboard(entry.tenant);
    await directory.ready(entry.tenant);
    finished++;
  }
  return finished;
}
