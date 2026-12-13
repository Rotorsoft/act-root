import { type Cache, ConcurrencyError, type Store } from "@rotorsoft/act";
import { sandbox } from "@rotorsoft/act/test";
import { Chance } from "chance";
import { eq } from "drizzle-orm";
import { builder, tenantCorrelator } from "../src/bootstrap.js";
import { db, tickets } from "../src/drizzle/index.js";
import { Priority } from "../src/schemas/index.js";
import { type Actions, addDesk, makeActions, target } from "./actions.js";

const chance = new Chance();

// finds projected ticket by stream
async function findTicket(stream: string) {
  return (
    await db.select().from(tickets).where(eq(tickets.id, stream)).limit(1)
  ).at(0);
}

// Each test waits for its outcome (up to 20s in settle) on a loaded runner.
describe("tickets", { timeout: 30_000 }, () => {
  // Per-suite isolated Act built from the shared wolfdesk builder — the
  // scoped store/cache replace the singleton port; the Drizzle projection
  // DB is shared (external) and reset below.
  let app: ReturnType<typeof builder.build>;
  let cache: Cache;
  let store: Store;
  let dispose: () => Promise<void>;
  let addMessage: Actions["addMessage"];
  let assignTicket: Actions["assignTicket"];
  let closeTicket: Actions["closeTicket"];
  let escalateTicket: Actions["escalateTicket"];
  let markTicketResolved: Actions["markTicketResolved"];
  let openTicket: Actions["openTicket"];
  let requestTicketEscalation: Actions["requestTicketEscalation"];

  beforeAll(async () => {
    const ctx = await sandbox(builder, {
      actOptions: { correlator: tenantCorrelator, autoSettle: false },
    });
    app = ctx.app;
    cache = ctx.cache;
    store = ctx.store;
    dispose = ctx.dispose;
    ({
      addMessage,
      assignTicket,
      closeTicket,
      escalateTicket,
      markTicketResolved,
      openTicket,
      requestTicketEscalation,
    } = makeActions(app, (await addDesk(app)).category));

    await db.delete(tickets).catch((e) => console.error(e));
    // app.on("acked", (leases) => console.log("acked", leases));
  });

  afterAll(async () => {
    await dispose();
  });

  const DAY = 24 * 60 * 60 * 1000;
  const future = () => new Date(Date.now() + DAY);
  // True while a reaction is still running somewhere or hasn't resolved a
  // failure: a stream leased (the app's own wake may hold one this test's
  // pass can't lease), or with work it hasn't consumed that's due now or
  // waiting out a backoff. A deliberate defer stores `retry: -1`, so an
  // hour-long timer doesn't count; a blocked stream never runs again.
  const busy = async () => {
    const now = Date.now();
    let busy = false;
    await store.query_streams((s) => {
      if (s.blocked) return;
      const leased = !!s.leased_until && s.leased_until.getTime() > now;
      const unresolved =
        s.correlated_at !== undefined &&
        s.at < s.correlated_at &&
        (s.retry >= 0 || s.deferred_at === undefined || s.deferred_at <= now);
      if (leased || unresolved) busy = true;
    });
    return busy;
  };
  // Correlate+drain until the projected row shows the outcome the test
  // expects and nothing is left to run (each pass wakes the streams whose
  // due-time has passed and runs the next hop of a defer chain). A pass that
  // leased nothing isn't enough: a stream waiting out a backoff, or leased
  // by the app's own wake, leases nothing to this pass. The lease outlives
  // any pass, so a slow pass never loses its ack.
  const settle = async (
    stream: string,
    done: (row: Awaited<ReturnType<typeof findTicket>>) => boolean
  ) => {
    let last_id = -1;
    await vi.waitFor(
      async () => {
        const scan = await app.correlate({ limit: 200 });
        const pass = await app.drain({
          streamLimit: 100,
          eventLimit: 100,
          leaseMillis: 10_000,
        });
        const quiet =
          !pass.leased.length && scan.last_id === last_id && !(await busy());
        last_id = scan.last_id;
        expect(quiet && done(await findTicket(stream))).toBe(true);
      },
      { timeout: 20_000, interval: 10 }
    );
  };

  it("projection", async () => {
    const now = new Date();
    const t = target(chance.guid(), "projecting");
    const title = "projecting";
    const message = "opening a new ticket for projection";

    // Due-now deadlines so the deferred escalate and reassign automations
    // fire and populate their projection columns. The manual assign is
    // committed before the first drain, so its escalate defer is the one that
    // fires now. Only an open ticket escalates, so the close comes after.
    await openTicket(
      t,
      title,
      message,
      chance.guid(),
      chance.guid(),
      Priority.Low,
      future()
    );
    await assignTicket(t, chance.guid(), now, now);
    await addMessage(t, "first message");
    await settle(t.stream, (row) => !!row?.escalationId && !!row.reassignAfter);
    await markTicketResolved(t);
    await closeTicket(t);
    await settle(t.stream, (row) => !!row?.closedById);

    const ticket = await findTicket(t.stream);
    expect(ticket?.id).toBe(t.stream);
    expect(ticket?.userId).toBeDefined();
    expect(ticket?.agentId).toBeDefined();
    expect(ticket?.title).toBe(title);
    // Opening a ticket carries its first message (the creation reducer
    // stores it in state.messages), so open + addMessage = 2. The old
    // per-event projection undercounted by starting at 0 and counting
    // only MessageAdded; the fold projects the state as it truly is.
    expect(ticket?.messages).toBe(2);
    // The delivery reaction raced the timers on this ticket and still marked
    // its message before the close.
    const delivered = Object.values(
      (await app.load("Ticket", t.stream)).state.messages
    ).filter((m) => m.wasDelivered);
    expect(delivered).toHaveLength(1);
    expect(ticket?.closedById).toBeDefined();
    expect(ticket?.resolvedById).toBeDefined();
    expect(ticket?.escalationId).toBeDefined();
    expect(ticket?.closeAfter).toBeDefined();
    expect(ticket?.escalateAfter).toBeDefined();
    expect(ticket?.reassignAfter).toBeDefined();

    // The row never lies: columns equal the full-state fold ground truth.
    // Fresh replay through the registry-merged state is the fold ground
    // truth — invalidate first so the oracle exercises the cold path.
    await cache.invalidate(t.stream);
    const truth = await app.load("Ticket", t.stream);
    expect(ticket?.title).toBe(truth.state.title);
    expect(ticket?.messages).toBe(Object.keys(truth.state.messages).length);
    expect(ticket?.agentId).toBe(truth.state.agentId);
    expect(ticket?.escalationId).toBe(truth.state.escalationId);
  });

  // Timing automations are now deferred reactions (src/ticket-timers.ts), not
  // polling jobs. Each test sets a due-now deadline so the reaction fires on the
  // next drain; a few correlate+drain passes let the defer chain settle.
  describe("automations (deferred reactions)", () => {
    it("should escalate ticket at its escalateAfter", async () => {
      const now = new Date();
      const t = target(chance.guid(), "auto escalate");

      // Assign with an immediate escalate deadline (reassign stays in the
      // future). The manual assign is committed before the first drain, so its
      // escalate defer is the first timer the sla:<id> target sees and fires now.
      await openTicket(t, "auto escalate", "Hello");
      await assignTicket(t, chance.guid(), now);
      await settle(t.stream, (row) => !!row?.escalationId);

      const ticket = await findTicket(t.stream);
      expect(ticket?.agentId).toBeDefined();
      expect(ticket?.escalationId).toBeDefined();

      const snapshot = await app.load("Ticket", t.stream);
      expect(snapshot.state.escalationId).toBeDefined();
    });

    it("should escalate in its action after losing a race", async () => {
      const t = target(chance.guid(), "race to escalate");
      await openTicket(t, "race to escalate", "Hello");
      const commit = store.commit.bind(store);
      const spy = vi
        .spyOn(store, "commit")
        .mockImplementationOnce(async (a) => {
          throw new ConcurrencyError(a[0].stream, 0, [], 0);
        });
      spy.mockImplementation(commit);
      const [snap] = await escalateTicket(t);
      spy.mockRestore();
      expect(snap.state.escalationId).toBeDefined();
    });

    it("should close ticket at its closeAfter", async () => {
      const t = target(chance.guid(), "auto close me");
      const now = new Date();

      await openTicket(
        t,
        "auto close me",
        "Hello",
        chance.guid(),
        chance.guid(),
        Priority.High,
        now
      );
      const [snap] = await markTicketResolved(t);
      expect(snap.state.resolvedById).toBeDefined();

      await settle(t.stream, (row) => !!row?.closedById);

      const ticket = await findTicket(t.stream);
      expect(ticket?.resolvedById).toBeDefined();
      expect(ticket?.closeAfter).toBe(now.getTime());
      expect(ticket?.closedById).toBeDefined();

      const snapshot = await app.load("Ticket", t.stream);
      expect(snapshot.state.closedById).toBeDefined();
    });

    it("should leave a resolved ticket unescalated", async () => {
      const t = target(chance.guid(), "resolved first");
      // Assigned before the first drain, so this due-now deadline is the one
      // the escalate defer fires on.
      await openTicket(t, "resolved first", "Hello");
      await assignTicket(t, chance.guid(), new Date(), future());
      await markTicketResolved(t);
      await settle(t.stream, (row) => !!row?.resolvedById);
      const ticket = await findTicket(t.stream);
      expect(ticket?.escalationId).toBeNull();
    });

    it("should reassign an escalated, unanswered ticket", async () => {
      const now = new Date();
      const t = target(chance.guid(), "auto re-assign me");
      const agentId = chance.guid();

      // Let the assign-on-open reaction assign first (future deadlines), then
      // manually assign LAST with a due-now reassignAfter (a far-future escalate
      // so nothing auto-escalates), so live state carries the due-now deadline.
      await openTicket(t, "auto re-assign me", "Hello");
      await app.correlate({ limit: 200 });
      await app.drain();
      await assignTicket(t, agentId, future(), now);

      // Escalation is the precondition for reassignment; the reassign defer
      // reads reassignAfter from state and fires because it's already due.
      await escalateTicket(t);
      await settle(
        t.stream,
        (row) => !!row?.agentId && row.agentId !== agentId
      );

      const ticket = await findTicket(t.stream);
      expect(ticket?.agentId).toBeDefined();
      expect(ticket?.agentId).not.toEqual(agentId);
      expect(ticket?.reassignAfter).toBeGreaterThan(now.getTime());

      const snapshot = await app.load("Ticket", t.stream);
      expect(snapshot.state.agentId).toBeDefined();
      expect(snapshot.state.agentId).not.toEqual(agentId);
      expect(snapshot.state.reassignAfter?.getTime()).toBeGreaterThan(
        now.getTime()
      );
    });
  });

  describe("reactions", () => {
    it("should assign agent to new ticket", async () => {
      const t = target(undefined, "should assign agent");
      await openTicket(t, "assign agent", "Hello");
      await app.correlate({ limit: 120 }); // 120 to reach the previous event
      await app.drain();

      const snapshot = await app.load("Ticket", t.stream);
      expect(snapshot.state.agentId).toBeDefined();
    });

    it("should deliver new ticket", async () => {
      const t = target(undefined, "should deliver new ticket");
      await openTicket(t, "deliver", "Hello");
      await addMessage(t, "the body");
      await app.correlate({ limit: 120 }); // 120 to reach the previous event
      await app.drain();

      const snapshot = await app.load("Ticket", t.stream);
      const lastMsg = Object.values(snapshot.state.messages).at(-1);
      expect(lastMsg?.wasDelivered).toBeDefined();
    });

    it("should request escalation", async () => {
      const t = target(undefined, "should request escalation");
      await openTicket(t, "request escalation", "Hello");
      await requestTicketEscalation(t);
      await app.correlate({ limit: 120 }); // 120 to reach the previous event
      await app.drain();

      const snapshot = await app.load("Ticket", t.stream);
      expect(snapshot.state.escalationId).toBeDefined();
    });
  });
});
