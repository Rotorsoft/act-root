# Domain Package

Pure domain logic in `packages/domain/` — zero infrastructure deps (only `@rotorsoft/act` and `zod`).

**Why a separate domain package?** Domain logic must be testable without databases, HTTP servers, or React. Keeping it isolated forces clean boundaries — if you find yourself importing `cors` or `@trpc/server` here, the dependency is going the wrong direction. The domain package is the only one that matters for correctness; everything else is infrastructure glue.

**Build order matters.** States must exist before slices (slices merge state partials). Schemas must exist before states (states reference them). Preconditions can be defined alongside or before states. Bootstrap comes last — it wires everything together. If you define slices before their states, the build will fail with missing event errors.

## Schemas & Actor Type

All Zod schemas and the custom actor type in `packages/domain/src/schemas.ts`.

**Deciding what goes in schemas.ts vs feature files:** Put *shared* schemas here — the AppActor type, systemActor constant, and any schemas referenced across multiple features. Feature-specific schemas (used by only one state) can live in the feature file instead. The key rule: if two features import the same schema, it belongs in schemas.ts.

```typescript
import type { Actor } from "@rotorsoft/act";
import { ZodEmpty } from "@rotorsoft/act";
import { z } from "zod";

// === Custom Actor (extends base Actor with app-specific fields) ===
export type AppActor = Actor & {
  picture?: string;
  role: "admin" | "user" | "system";
};

export const systemActor: AppActor = { id: "system", name: "System", role: "system" };

// Actions
export const CreateItem = z.object({ name: z.string().min(1) });
export const CloseItem = ZodEmpty;

// Events (immutable — never modify published schemas)
// NOTE: Do NOT add timestamp fields (createdAt, updatedAt, etc.) to events.
// Every committed event has a `created` timestamp from the framework.
// Only include business dates distinct from event creation (e.g., transaction_date).
export const ItemCreated = z.object({ name: z.string(), createdBy: z.string() });
export const ItemClosed = z.object({ closedBy: z.string() });

// State
export const ItemState = z.object({
  name: z.string(),
  status: z.string(),
  createdBy: z.string(),
});
```

Use `ZodEmpty` for empty payloads. Use `.and()` or `.extend()` for composition.

**AppActor pattern**: Extend the base `Actor` type with domain-specific fields like `role` for authorization. Define a `systemActor` constant for reactions and seed scripts.

## Business Rules

An action runs only when its **preconditions** hold, and the state it leaves behind must keep the state's **invariants**. They are different things:

- **A precondition** must be true for one action to run *now*, and can be false at other times: "the ticket must be open to close it", "it's your turn". Declare it on the action.
- **An invariant** must be true of the state *after every action*: "every territory keeps at least one army", "a closed ticket has a closer". Declare it in the state's Zod schema.

A rule that only checks the *input shape* ("name must be non-empty") belongs in the action's Zod schema, not in either.

### Preconditions

Declare them with `.requires()`. `Precondition<S, P>` is `{ description: string; holds: (payload: Readonly<P>, state: Readonly<S>, actor: Actor | undefined, loaded) => boolean }`, and a rule may declare fewer parameters. Type `S` and `P` with the minimal fields the rule reads (contravariance allows assignment to subtypes).

**On the state and actor.** A rule that ignores the payload is typed over `unknown`, so one rule serves every action that needs it. Use the actor for authorization ("only the assigned user can close this ticket"). In `packages/domain/src/preconditions.ts`:

```typescript
import { type Precondition } from "@rotorsoft/act";

export const mustBeOpen: Precondition<{ status: string }, unknown> = {
  description: "Item must be open",
  holds: (_, state) => state.status === "Open",
};
```

**On the payload too.** A rule that combines the state with the incoming action data ("amount + current ≤ cap") is typed over the payload fields it reads:

```typescript
import { type Precondition } from "@rotorsoft/act";

export const withinCap: Precondition<{ contributed: number; cap: number }, { amount: number }> = {
  description: "Contribution must stay within the cap",
  holds: ({ amount }, state) => state.contributed + amount <= state.cap,
};

.on({ AddContribution })
.requires([withinCap])
.emit("ContributionAdded")
```

They run after the payload's Zod validation and before the emit handler, in declaration order. The first that fails refuses the action with a `PreconditionError` (message "failed precondition"); no event is committed, and the CLI, diagram and flow animation list them by name.

### Invariants

Put what must always hold in the state's Zod schema, with refinements where a type can't say it:

```typescript
const Ticket = z
  .object({ status: z.enum(["open", "closed"]), closedBy: z.string().optional() })
  .refine((t) => t.status !== "closed" || !!t.closedBy, "A closed ticket has a closer");
```

Every action checks the state its events fold into against that schema before the commit, and a state the schema rejects refuses the action with a `ValidationError`. Nothing is stored. There's nothing to turn on.

Keep a `throw` inside `.emit()` only for rules that don't fit a predicate: a rule that branches on the state, or one that needs an app-specific error type.

Keep this validation in the aggregate, not the router. The aggregate is the system of record for its rules — router-level checks are invisible to other callers (CLI, reactions, replays) and let bad events sneak in via internal `app.do()` calls.

### Rules across streams

When a spec states a rule across entities, generate `.loads` and the states behind it. Look for these in the spec: "unique", "one per", "at most N", "no overlapping", "both or neither", "only if the other one". Each value that must be unique and each shared limit is **a state of its own**, one stream per value or per resource, not a hidden index.

| Spec says | Generate |
|---|---|
| The email must be unique | An `Email` state with `holder`, one stream per address. Every action that takes or frees an address loads it. |
| A course holds at most 30 students | A `Seats` state with a count, whose schema caps it. `Enroll` loads it and lists `SeatTaken`. |
| Move money between accounts, both or neither | `Transfer` loads `Account` twice, named `from` and `to`, and lists `Debited` and `Credited`. |
| Stock must not go below zero | A `Product` state with `stock.min(0)`. `Reserve` loads it and lists `StockReserved`. |

An action loads the states its decision needs. An event listed on a load goes to that stream, in the action's one commit, with each stream guarded by its version at load. If any moved, nothing is written and the action fails with `ConcurrencyError`; set `maxRetries` so it runs again with fresh loads and the rule sees the new state.

```typescript
import { createHmac } from "node:crypto";

// A stream name can't be forgotten: key it by an HMAC of a sensitive value, never the value.
// Changing the key means refilling these streams.
const email = (value: string) =>
  `email-${createHmac("sha256", process.env.EMAIL_HMAC_KEY!).update(value.trim().toLowerCase()).digest("hex")}`;

export const Email = state({ Email: z.object({ holder: z.string().optional() }) })
  .init(() => ({}))
  .emits({ EmailTaken, EmailReleased })
  .patch({
    EmailTaken: ({ data }) => ({ holder: data.user }),
    EmailReleased: () => ({ holder: undefined }),
  })
  .build();

export const User = state({ User: z.object({ email: z.string() }) })
  .init(() => ({ email: "" }))
  .emits({ Registered: Register, EmailChanged: ChangeEmail })
  .on({ Register }, { maxRetries: 2 })
  .loads(Email, (data) => email(data.email), ["EmailTaken"])
  .requires([{ description: "the email is free", holds: (_, __, ___, { Email }) => !Email.holder }])
  .emit((data, _, { stream }) => [
    ["Registered", data],
    ["EmailTaken", { user: stream }],
  ])
  // One state loaded twice: name each load. The target also sees the action's own state.
  .on({ ChangeEmail }, { maxRetries: 2 })
  .loads(Email, (_, state) => email(state.email), ["EmailReleased"], "current")
  .loads(Email, (data) => email(data.email), ["EmailTaken"], "next")
  .requires([{ description: "the new email is free", holds: (_, __, ___, { next }) => !next.holder }])
  .emit((data, _, { stream }) => [
    ["EmailChanged", data],
    ["EmailReleased", {}],
    ["EmailTaken", { user: stream }],
  ])
  .build();
```

**Rules the generated code must keep:**

- **Every action appends to its own stream too.** An action whose events all go to loaded streams doesn't compile, and neither does a static `.emit("X")` of a listed event. A change to one stream alone belongs on that stream's state.
- **A load with no events is a read.** It isn't guarded, so the commit lands even if that stream moved. If the decision must be refused when it moves, list an event and append to it.
- **Each event goes to one stream.** List it on one load of the action. A target that names no stream, the action's own stream, or a stream another load names refuses with `PreconditionError` before any rule runs, so a transfer to the same account or a change to the address it already has is a 409 for the client.
- **Register every loaded state in the same Act**, with `.withState(...)` in a slice or the app, or `build()` throws. A commit is atomic only inside one store.
- **Put a fixed limit in the loaded state's schema too**, so no action can break it. The precondition gives the caller a clear refusal; the schema is what holds. A limit that can be lowered stays a precondition only: with `taken <= capacity` in the schema, lowering it below the seats taken would be refused, and those enrolled should keep their seats.
- **Reach for a reaction instead** when the other stream can catch up later, and the rule doesn't have to hold at the moment of the commit. A loaded stream every action writes to is a point of contention.

Freeing a value is an action too (a logout, a deactivation): `app.close` runs no action, so free the value first, then close. [`recipes/rules-across-streams`](../../../recipes/rules-across-streams/README.md) has every scenario as a working state with tests.

## States

**Deciding when to use `.patch()` vs passthrough:** Most events don't need custom reducers — if the event data shape matches the state fields you want to update, passthrough works (the event data merges into state). Use `.patch()` only when: (1) the event data needs transformation before it becomes state (e.g., computing a derived field), (2) you need to read current state to compute the new value (e.g., incrementing a counter), or (3) the event updates fields not present in the event data (e.g., setting `status: "Closed"` from a `ClosedBy` event). A common AI mistake is adding `.patch()` entries that just return `({ data }) => data` — this is redundant since passthrough is the default.

**Deciding between `.emit("EventName")` string passthrough and a handler function:** Use the string form when the action payload matches the event data exactly — no transformation needed. Use the handler function when you need to: add fields from the actor (`createdBy: actor.id`), compute values from state, or emit multiple/conditional events. The string form is cleaner and less error-prone.

```typescript
import { state } from "@rotorsoft/act";
import { CreateItem, CloseItem, ItemCreated, ItemClosed, ItemState } from "./schemas.js";
import { mustBeOpen } from "./preconditions.js";

export const Item = state({ Item: ItemState })
  .init(() => ({ name: "", status: "", createdBy: "" }))
  .emits({ ItemCreated, ItemClosed })
  .patch({  // optional — only for events needing custom reducers (passthrough is the default)
    ItemCreated: ({ data }) => ({ name: data.name, createdBy: data.createdBy, status: "Open" }),
    ItemClosed: ({ data }) => ({ closedBy: data.closedBy, status: "Closed" }),
  })
  .on({ CreateItem })
  .emit((data, { state }, { actor }) => ["ItemCreated", { ...data, createdBy: actor.id }])
  .on({ CloseItem })
  .requires([mustBeOpen])
  .emit((_, __, { actor }) => ["ItemClosed", { closedBy: actor.id }])
  .build();
```

**Builder chain**: `state({})` → `.init()` → `.emits({})` → optional `.patch({})` → `.on({})` → optional `.loads(State, target, events?, name?)` (repeatable) → optional `.requires([])` → `.emit(handler | "EventName")` → `.build()`

**Passthrough defaults**: `.emits()` creates default passthrough reducers (`({ data }) => data`) for all events. Use `.patch()` only to override events that need custom logic. Use `.emit("EventName")` when the action payload maps directly to event data.

**Emit handler**: `(actionPayload, snapshot, target, loaded) => [EventName, data]` — destructure as `(data, { state }, { stream, actor }, { Seats })`.

**Partial states**: Multiple states sharing the same name (e.g., `state({ Ticket: PartialA })` and `state({ Ticket: PartialB })`) merge automatically in slices/act. When a partial redeclares an event in `.emits()` without a `.patch()`, it gets a passthrough reducer that yields to any custom reducer from another partial. Two different custom patches for the same event throw at build time.

**Shared event schemas across partials**: when two partials of the same state declare the same event name in `.emits({...})`, both must reference the **same Zod schema instance** — different references throw at build time (ACT-401). Extract any cross-partial event schema to a shared module and import it in every partial that declares it:

```typescript
// schemas/events.ts
export const TicketOpened = z.object({ title: z.string() });

// each partial
import { TicketOpened } from "./schemas/events.js";
state({ Ticket: PartialA }).emits({ TicketOpened })  // shorthand
state({ Ticket: PartialB }).emits({ TicketOpened })  // same reference, no drift
```

This is the canonical pattern for cross-slice events. Inlining the schema (`emits({ TicketOpened: z.object({...}) })`) in each partial produces silent contract drift the type system can't see.

## Slices with Co-located Projections

**When to use a slice vs a standalone reaction at the act level:** Use slices when the reaction is part of a feature's vertical slice — it naturally groups with the state it modifies. Use act-level reactions (`.on("Event").do(handler)`) only for cross-cutting concerns that don't belong to any single feature (e.g., global audit logging). In practice, almost all reactions belong in slices.

**Slice design decisions:**

- **Lifecycle slice first** — every state starts with a lifecycle slice that owns the CRUD-like actions (create, update, close/delete). It may also contain simple reaction flows.
- **One slice per reaction flow** — when reaction chains grow, each serial chain (event → reaction → action → state → event → reaction → …) lives in its own slice. A long serial chain stays in one slice when there is no fan-out at any junction point.
- **Slices are minimal and self-contained** — each slice includes only the state it owns. It defines its own actions, events, patches, reactions, and projections.
- **Single state schema, multiple partials** — one Zod schema defines the full state shape. Each slice declares a partial via `state({ Name: Schema })` with its own `.init()`, `.emits()`, `.patch()`, and `.on()`. The framework merges partials at build time.
- **Redeclare trigger events via `.emits()`** — when a slice reacts to an event it doesn't produce, it redeclares the event in `.emits()` so `.on("EventName")` compiles. The passthrough default is discarded in favor of the custom reducer from the owning partial. **The redeclaration must reuse the original Zod schema reference** — extract it to a shared module and import it (build throws on different references; ACT-401).
- **One custom patch per event enforced at build time** — conflicting custom patches throw. Passthroughs always yield to custom reducers.
- **Serial chains connect slices** — when one slice's output event is another's input with no other subscribers, they can be merged into a single slice.

Group states with reactions and projections for vertical slice architecture. Each feature file exports both the State and Slice, co-locating the projection:

```typescript
import { projection, slice, state } from "@rotorsoft/act";
import { Item } from "./item.js";
import { ItemCreated, ItemClosed } from "./schemas.js";

// === Projection co-located with slice ===
const items = new Map<string, { name: string; status: string }>();

export const ItemProjection = projection("items")
  .on({ ItemCreated })
  .do(async function createItem(event) {
    items.set(event.stream, { name: event.data.name, status: "Open" });
  })
  .on({ ItemClosed })
  .do(async function closeItem(event) {
    const item = items.get(event.stream);
    if (item) item.status = "Closed";
  })
  .build();

// === Query functions for the read model ===
export function getItems() {
  return Object.fromEntries(items.entries());
}

export function clearItems() {
  items.clear();
}

// === Slice ===
export const ItemSlice = slice()
  .withState(Item)
  .withProjection(ItemProjection)
  .on("ItemCreated")  // plain string, NOT record shorthand
  .do(async function notify(event, stream, app) {
    // app is a scoped IAct proxy — dispatch actions, load state, query events
    // reactingTo is auto-injected, maintaining the correlation chain
    await app.do("SomeAction", { stream, actor: systemActor }, payload);
    // To override with a custom event: app.do(action, target, payload, customEvent)
  })
  .to((event) => ({ target: event.stream }))  // target stream for drain processing
  .build();
```

**Prefer a state projection when the read model is the list of the aggregates.** When the rows are just the state's own attributes (the items list, the orders list), don't hand-write per-event handlers — fold through the state itself with `.of()`:

```typescript
import { type CacheEntry, projection } from "@rotorsoft/act";
import { Item } from "./item.js";

const items = new Map<string, CacheEntry<ItemState>>();

export const ItemList = projection("items")
  .of(Item) // every Item event, folded through Item's own reducers
  .flush(async (rows) => {
    for (const row of rows) items.set(row.stream, row); // one row per stream
  })
  .build();

export function getItems() {
  return Object.fromEntries(
    [...items.entries()].map(([id, row]) => [id, row.state])
  );
}
```

The state is the filter (only that state's streams fold), flushes are one row per stream per round (rebuilds are O(streams), not O(events)), and when the sink is a database the flush should be a monotonic upsert keyed on `stream` guarded by `row.event_id`. Reach for hand-written `.on().do()` handlers only when the read model needs something the state does not carry (joins, per-actor indexes, counters across streams). Note: `.of()` always folds the FULL state, never partial slices — for sliced states pass every partial (`.of(TicketCreation, TicketMessaging, TicketOperations)`; same state name, type-enforced): the partials only provide typing and event registration, and `act().build()` resolves the registry-merged state and throws if any partial's events are missing (see wolfdesk's `ticket-projections.ts`). Row massaging (dates to millis, record to count) happens inline in `flush`.

**Co-location pattern**: Keep projection, query functions, and `clear*()` helpers together with the slice. This keeps the read model close to the events that build it.

**Query functions**: Export plain functions (`getItems()`, `getItemsByActor()`) that query the in-memory projection state. These are called from tRPC query procedures.

**clear*() helpers**: Export a `clear*()` function to reset projection state in tests.

**Lifecycle-only projections**: When using `@rotorsoft/act-http/sse` for real-time broadcast, projections only need to persist data for **lifecycle events** (entity created, member added, completed, deleted, etc.) — not every high-frequency operational event. The broadcast cache is the source of truth for full state; the DB stores lightweight summaries for cold-start recovery and list views. See [server.md](server.md) § Projection Optimization Strategies.

## Drizzle Projections (PostgreSQL)

For persistent read models, use Drizzle ORM projections instead of in-memory maps. Schema goes in `packages/domain/src/drizzle/schema.ts`, queries alongside the projection.

**Drizzle migration workflow:** Schema changes → `pnpm drizzle:generate` → review SQL → `pnpm drizzle:migrate`. Migrations run via `drizzle-kit` CLI (never programmatically). See [server.md](server.md) § Drizzle Migrations and [monorepo-template.md](monorepo-template.md) for config files.

```typescript
import { projection } from "@rotorsoft/act";
import { eq } from "drizzle-orm";
import { db, items } from "./drizzle/index.js";

export const ItemProjection = projection("items")
  .on({ ItemCreated })
  .do(async function insertItem({ stream, data, created }) {
    await db().insert(items).values({
      stream, name: data.name, status: "open", createdBy: data.createdBy,
      createdAt: created.toISOString(),
    }).onConflictDoUpdate({
      target: items.id,
      set: { name: data.name, status: "open" },
    });
  })
  .on({ ItemClosed })
  .do(async function closeItem({ stream, data, created }) {
    await db().update(items).set({ status: "closed", updatedAt: created.toISOString() })
      .where(eq(items.stream, stream));
  })
  .build();

// Query functions use Drizzle, not in-memory state
export async function getItems() {
  return db().select().from(items);
}
```

**Key differences from in-memory projections:**
- Query functions are `async` (DB access)
- Use `onConflictDoUpdate` for idempotent projection replay
- No `clear*()` helpers needed — tests use `truncateAll()` or `drizzle-kit migrate` on a test DB
- Schema changes require a Drizzle migration (not just a code change)

**Batched Drizzle projections:** For high-throughput replay (rebuilding projections, catch-up), add `.batch()` to wrap all events in a single DB transaction. Only available on static-target projections:

```typescript
export const ItemProjection = projection("items")
  .on({ ItemCreated })
  .do(async function insertItem({ stream, data, created }) {
    await db().insert(items).values({ stream, name: data.name, status: "open" })
      .onConflictDoUpdate({ target: items.id, set: { name: data.name } });
  })
  .on({ ItemClosed })
  .do(async function closeItem({ stream, data, created }) {
    await db().update(items).set({ status: "closed" }).where(eq(items.stream, stream));
  })
  .batch(async (events, stream) => {
    // All events in one transaction — one DB round-trip
    await db().transaction(async (tx) => {
      for (const event of events) {
        switch (event.name) {
          case "ItemCreated":
            await tx.insert(items).values({ id: event.stream, name: event.data.name, status: "open" })
              .onConflictDoUpdate({ target: items.id, set: { name: event.data.name } });
            break;
          case "ItemClosed":
            await tx.update(items).set({ status: "closed" }).where(eq(items.stream, event.stream));
            break;
        }
      }
    });
  })
  .build();
```

`BatchEvent<TEvents>` is a discriminated union — `switch (event.name)` narrows both `name` and `data`. Add `default: never` for exhaustive checking.

## Cross-Aggregate Projections

**When a projection needs events from another aggregate:** This is the signal that your slice needs `.withState(OtherState)`. Without it, the slice won't know about the other aggregate's events and the projection handlers won't compile. This does NOT mean the slice owns that state — it just makes the events visible. The other aggregate's lifecycle slice still owns its state definition.

Projections can consume events from multiple aggregates. Include the additional state in the slice to make the events available:

```typescript
// inventory.ts — consumes events from both Inventory and Cart aggregates
import { Cart } from "./cart.js";

export const InventorySlice = slice()
  .withState(Cart)        // needed to consume CartPublished events
  .withState(Inventory)
  .withProjection(InventoryProjection)
  .build();
```

## Bootstrap

```typescript
import { act } from "@rotorsoft/act";
import type { AppActor } from "./schemas.js";
import { ItemSlice } from "./item.js";
import { InventorySlice } from "./inventory.js";

// Export the unbuilt builder so tests can hand it to fixture()/sandbox().
export const appBuilder = act()
  .withActor<AppActor>()    // generic actor type — enforces typed actors in app.do()
  .withSlice(ItemSlice)
  .withSlice(InventorySlice);

export const app = appBuilder.build();
```

**`withActor<T>()`**: Sets the actor type for the entire app. All `app.do()` calls will require `target.actor` to satisfy `T`. Define `AppActor` extending `Actor` in schemas.ts.

**Export the builder for tests**: `fixture()` / `sandbox()` need the *unbuilt* builder (they call `.build()` with a scoped store/cache themselves). Export `appBuilder` alongside the built `app` so tests get their own isolated Act per run.

## Tests

**What to test and what not to:** Test domain behavior — actions produce correct events, preconditions refuse actions that can't run now, invariants refuse states that must never exist, reactions trigger expected downstream actions, projections build correct read models. Do NOT test framework internals (event storage, cache behavior, version numbering). Trust the framework for infrastructure; verify your business logic.

**Testing reactions requires two steps** (on an app built with `autoSettle: false`, so nothing settles in the background): First `correlate()` — which discovers target streams *and* marks the work waiting on them — then `drain()` to claim and process it. A common AI mistake is calling only `drain()`; it returns empty, because `claim` follows the mark and nothing has raised one. That applies to already-registered and static targets too, not just newly discovered ones. In tests, always call both explicitly. In production, `settle()` handles this automatically.

```typescript
import { expect } from "vitest";
import { fixture } from "@rotorsoft/act/test";
import type { Target } from "@rotorsoft/act";
import { appBuilder, Item, clearItems, getItems, type AppActor } from "../src/index.js";

const actor: AppActor = { id: "user-1", name: "Test", role: "user" };
// Typed with the app's actor: `withActor<AppActor>()` requires its fields.
const target = (stream = crypto.randomUUID()): Target<AppActor> => ({ stream, actor });

// Each test gets its own isolated Act (fresh, auto-seeded store + cache).
// autoSettle: false, because these tests walk correlate() / drain() by hand.
const test = fixture(appBuilder, { actOptions: { autoSettle: false } });

test("creates an item", async ({ app }) => {
  const t = target();
  await app.do("CreateItem", t, { name: "Test" });
  const snap = await app.load(Item, t.stream);
  expect(snap.state.name).toBe("Test");
});

test("enforces preconditions", async ({ app }) => {
  await expect(app.do("CloseItem", target(), {})).rejects.toThrow();
});

test("processes reactions and projections", async ({ app }) => {
  clearItems();             // reset in-memory projection before this test
  const t = target();
  await app.do("CreateItem", t, { name: "Test" });
  await app.correlate();    // discover targets AND mark their work
  await app.drain({ streamLimit: 10, eventLimit: 100 });

  // Verify projection was updated
  const items = getItems();
  expect(items[t.stream]).toBeDefined();
});
```

For a rule across streams, test the rule, the refusal storing nothing on either stream, and both streams after a commit (`app.load(Seats, stream)`). To test a precondition by name, assert on the rule's description: `rejects.toMatchObject({ description: "Contribution must stay within the cap" })`.

**Test isolation**: `fixture(appBuilder)` gives each test a fresh, auto-seeded store + cache and disposes them automatically — no `store().seed()` / `dispose()()` boilerplate. Reach for `sandbox(appBuilder)` when you need `beforeAll`-shared setup, multiple Acts in one test, or direct `store`/`cache` handles. In-memory projections live outside the store, so still call `clear*()` at the start of any test that asserts on them. Legacy `store().seed()` + `dispose()()` stays valid only for tests that exercise the singleton port mechanism itself.
