import { randomUUID } from "node:crypto";
import { slice, state } from "@rotorsoft/act";
import { Agent, agentStream } from "./agent.js";
import {
  CloseTicket,
  MarkTicketResolved,
  OpenTicket,
  Priority,
  TicketClosed,
  TicketCreationState,
  TicketOpened,
  TicketResolved,
} from "./schemas/ticket.schemas.js";
import { assignAgent } from "./services/agent.js";
import { TicketOperations } from "./ticket-operations.js";
import {
  mustBeOpen,
  mustBeUserOrAgent,
  mustNotBeOpen,
} from "./ticket-preconditions.js";

// A ticket holds its agent's slot until it's resolved or closed, whichever comes
// first. With no slot to free there's no agent to load, and TicketDropped is
// dropped from the commit.
const slotHolder = (state: { agentId?: string; resolvedById?: string }) =>
  state.agentId && !state.resolvedById ? agentStream(state.agentId) : undefined;

// --- State ---
export const TicketCreation = state({ Ticket: TicketCreationState })
  .init(() => ({
    title: "",
    productId: "",
    supportCategoryId: "",
    userId: "",
    priority: Priority.Low,
    messages: {},
  }))
  .emits({ TicketOpened, TicketClosed, TicketResolved })
  .patch({
    TicketOpened: ({ data }) => {
      const { message, messageId, userId, ...other } = data;
      return {
        ...other,
        userId,
        messages: {
          [messageId]: {
            messageId,
            from: userId,
            body: message,
            attachments: {},
          },
        },
      };
    },
  })

  .on({ OpenTicket })
  .requires([mustNotBeOpen])
  .emit((data, _, { actor }) => {
    return [
      "TicketOpened",
      { ...data, userId: actor.id, messageId: randomUUID() },
    ];
  })

  .on({ CloseTicket }, { maxRetries: 4 })
  .loads(Agent, (_, state) => slotHolder(state), ["TicketDropped"])
  .requires([mustBeOpen])
  .emit((_, __, { actor }) => [
    ["TicketClosed", { closedById: actor.id }],
    ["TicketDropped", {}],
  ])

  .on({ MarkTicketResolved }, { maxRetries: 4 })
  .loads(Agent, (_, state) => slotHolder(state), ["TicketDropped"])
  .requires([mustBeOpen, mustBeUserOrAgent])
  .emit((_, __, { actor }) => [
    ["TicketResolved", { resolvedById: actor.id }],
    ["TicketDropped", {}],
  ])

  // Online close-the-books policy (the operator recipes reference this
  // declaration instead of redefining a toy ticket). A ticket retires
  // 90 days after it closes or resolves — the return / dispute /
  // customer-success window. There's no time limit on an open ticket: a
  // close runs no action, so retiring an assigned ticket would keep its
  // agent's slot for good. An open ticket ends through `CloseTicket`, on its
  // `closeAfter` timer.
  .autocloses({
    is: ["TicketClosed", "TicketResolved"],
    after: { days: 90 },
  })

  .build();

// --- Slice ---
// prettier-ignore
export const TicketCreationSlice = slice()
  .withState(Agent)
  .withState(TicketCreation)
  .withState(TicketOperations)

  .on("TicketOpened")
  .do(async function assign(event, _target, app) {
    // Waiting can outlast the need: the ticket may be done, or someone may have
    // taken it by hand.
    const { state } = await app.load("Ticket", event.stream);
    if (state.resolvedById || state.closedById || state.agentId) return;
    const agent = await assignAgent(
      event.stream,
      event.data.supportCategoryId,
      event.data.priority
    );
    await app.do(
      "AssignTicket",
      {
        stream: event.stream,
        actor: { id: randomUUID(), name: "assign reaction" },
      },
      agent,
      { reactingTo: event }
    );
  })
  // Waiting for a free agent is a timer, so it can't hold the ticket's own
  // stream. It shares sla:<id> with the escalate deadline (ticket-timers.ts),
  // which only starts once an agent is assigned.
  .to((event) => ({ target: `sla:${event.stream}`, source: event.stream }))
  .build();
