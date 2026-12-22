---
name: scaffold-act-app
description: Scaffolds a new TypeScript application using the @rotorsoft/act event sourcing framework. Translates functional specs — event modeling diagrams, event storming artifacts, or user stories — into a working monorepo with domain logic, tRPC API, and React client. Use when the user wants to build a new app, create a new project, or translate a domain model into code using Act.
---

# Scaffold an Act Application

Build a TypeScript monorepo application using `@rotorsoft/act` from a functional specification.

**References, one per build phase** (see "How a scaffold runs"): [act-api.md](act-api.md) (type signatures & gotchas) · [domain.md](domain.md) (states, slices, projections, tests) · [api.md](api.md) (tRPC router & broadcast) · [client.md](client.md) (React hooks & SSE) · [server.md](server.md) (dev/prod servers & deployment) · [monorepo-template.md](monorepo-template.md) (workspace config files). The main agent reads this file and writes the plan; each phase's subagent reads only its own references.

## Spec-to-Code Mapping

| Spec Artifact | Framework Artifact | Builder / API |
|---|---|---|
| Aggregate / Entity | State | `state({ Name: schema })` |
| Command | Action | `.on({ ActionName: schema })` |
| Domain Event | Event + Patch | `.emits({ Event: schema })` + optional `.patch({...})` for custom reducers |
| Business Rule / Guard | Precondition | `.requires([{ description, holds }])` |
| Rule that always holds | Invariant | a refinement on the state's Zod schema, checked before every commit |
| Rule across entities, unique value, shared limit | Loaded state | `.loads(State, target, ["Event"])`; a unique value or a limit is a state of its own |
| Policy / Process Manager | Reaction (Slice or Act) | `.on("Event").do(handler)` |
| Read Model / Query | Projection | `projection("target").on({ Event }).do(handler)` |
| Bounded Context / Feature | Slice | `slice().withState(State)` |
| System / Orchestrator | Act | `act().withActor<T>().withSlice(Slice).build()` |

**Event Modeling**: Blue = Action, Orange = Event + Patch, Green = Projection, Lilac = Reaction, Aggregate swim lane = State.

**Event Storming**: Blue = Action, Orange = Event + Patch, Yellow = State, Lilac = Reaction, Green = Projection, Red = Precondition (business rule).

## Analyze the Specification

Before writing any code, fetch and parse the spec to extract domain artifacts. This section applies to **any** spec format — event modeling diagrams, event storming boards, domain stories, user stories, config files, or prose requirements.

### Fetch and Parse

1. Fetch the spec URL (or read the provided file/text)
2. Identify the format (JSON config, Miro export, markdown, YAML, prose, etc.)
3. Extract domain artifacts using the vocabulary mapping below

### Generic Vocabulary Mapping

Specs use varied terminology. Map to framework concepts:

| Spec Term (any tool/language) | Framework Concept | Builder API |
|---|---|---|
| Aggregate, Entity, Actor, Domain Object | State | `state({ Name: schema })` |
| Command, Action, Intent, Request | Action | `.on({ ActionName: schema })` |
| Domain Event, Fact, State Change | Event | `.emits({ Event: schema })` + optional `.patch({})` for custom reducers |
| Read Model, View, Query Model, Projection | Projection | `projection("target").on({ Event }).do(handler)` |
| Policy, Process Manager, Automation, Saga, Reactor | Reaction | `slice().withState(State).on("Event").do(handler)` |
| Guard, Business Rule, Constraint, Precondition | Precondition | `.requires([{ description, holds }])` (typed over `unknown` when it ignores the payload) |
| Invariant, a rule every state must keep | Invariant | a refinement on the state's Zod schema |
| Unique, one per, at most N, no overlap, both or neither, across entities | Loaded state | `.loads(State, target, ["Event"])` (see domain.md § Rules across streams) |
| Specification, Acceptance Criteria, Given-When-Then, Scenario | Test case | `describe / it` block |
| Screen, UI, View, Page | Client component | tRPC procedure + React component |
| Bounded Context, Module, Feature, Slice | Slice | `slice().withState(State)` |
| External Event, Integration Event | Reaction trigger | Event from another aggregate's stream |
| User Role, Permission, Auth | Actor type + middleware | `withActor<T>()` + tRPC middleware |

### Field Type Mapping

Map spec field types to Zod schemas:

| Spec Type | Zod Schema |
|---|---|
| UUID, ID | `z.uuid()` |
| String, Text | `z.string()` |
| Number, Integer, Int | `z.int()` |
| Double, Float, Decimal | `z.number()` |
| Boolean, Bool | `z.boolean()` |
| Date, DateTime, Timestamp | `z.iso.datetime()` |
| List, Array, Collection | `z.array(innerSchema)` |
| Enum | `z.enum(["A", "B"])` |
| Optional, Nullable | `.optional()` |

### Deriving State Shape

The state schema is the **accumulation of all event fields** for that aggregate:

1. Collect every event the aggregate emits
2. Union all their fields — that is the state shape
3. `init()` returns zero/empty values for each field (`""` for strings, `0` for numbers, `false` for booleans, `[]` for arrays)

### External vs Internal Events

- **Internal events** — emitted by the aggregate's own actions → define in `.emits({})` and optionally `.patch({})` for custom reducers (passthrough is the default)
- **External/integration events** — emitted by other aggregates → handle as **reaction triggers** in a slice (`.on("ExternalEvent").do(handler)`) or at the act level

### Given/When/Then → Tests

Translate spec scenarios directly into test cases:

- **Given** (prior events) → seed events via `app.do()` to set up state
- **When** (action) → dispatch the action under test via `app.do()`
- **Then** (assertions) → assert emitted events, final state (`app.load()`), or expected errors (`rejects.toThrow()`)

```typescript
it("should close an open ticket", async () => {
  // Given — an open ticket
  await app.do("OpenTicket", target, { title: "Bug" });
  // When — close it
  await app.do("CloseTicket", target, { reason: "Fixed" });
  // Then — state reflects closure
  const snap = await app.load(Ticket, target.stream);
  expect(snap.state.status).toBe("Closed");
});
```

## Monorepo Architecture

```
my-app/
├── packages/
│   ├── domain/           # Pure domain logic — zero infrastructure deps
│   │   ├── src/
│   │   │   ├── schemas.ts        # Zod schemas (actions, events, state) + AppActor type
│   │   │   ├── preconditions.ts  # Business rules
│   │   │   ├── <feature>.ts      # State + Slice per feature (co-locate projection)
│   │   │   ├── bootstrap.ts      # act().withActor<T>().withSlice().build()
│   │   │   └── index.ts          # Barrel exports
│   │   └── test/
│   │       └── <feature>.spec.ts
│   └── app/              # Server + Client in one package
│       ├── src/
│       │   ├── api/              # tRPC router (decomposed)
│       │   │   ├── index.ts      # Router composition + AppRouter type
│       │   │   ├── trpc.ts       # tRPC init + middleware (public/authed/admin)
│       │   │   ├── context.ts    # Request context + token verification
│       │   │   ├── helpers.ts    # serializeEvents() for SSE payloads
│       │   │   ├── auth.ts       # Token signing, password hashing
│       │   │   ├── broadcast.ts      # BroadcastChannel + PresenceTracker (via @rotorsoft/act-http/sse)
│       │   │   ├── auth.routes.ts    # Auth endpoints (login, signup, OAuth)
│       │   │   ├── domain.routes.ts  # Generated mutations (trpc(app)) + queries
│       │   │   └── events.routes.ts  # SSE subscriptions (state + events)
│       │   ├── client/           # React + Vite frontend
│       │   │   ├── App.tsx           # Root (providers, splitLink for SSE)
│       │   │   ├── main.tsx          # Entry point
│       │   │   ├── trpc.ts           # tRPC React client
│       │   │   ├── types.ts          # Shared client types
│       │   │   ├── data/             # Static catalog data
│       │   │   ├── hooks/            # Custom hooks (useAuth, useStateStream, useEventStream)
│       │   │   ├── components/       # UI components
│       │   │   ├── views/            # Page-level views
│       │   │   └── styles/           # CSS files
│       │   ├── server.ts         # Production server (static + API)
│       │   └── dev-server.ts     # Dev server (seed data + API)
│       ├── index.html
│       ├── vite.config.ts
│       ├── tsconfig.json         # References app + server configs
│       ├── tsconfig.app.json     # Client + API (bundler resolution)
│       └── tsconfig.server.json  # Server + API (emit JS)
├── package.json
├── pnpm-workspace.yaml
├── tsconfig.base.json
└── vitest.config.ts
```

> **Important:** Every `package.json` that imports `@rotorsoft/act` should have `name` and `version` fields. Act reads `package.json` from CWD at import time; a missing or empty one doesn't stop the app, it falls back to `act-fallback` / `0.0.0-fallback`, so `config()` reports the wrong app.

For complete workspace configuration files, see [monorepo-template.md](monorepo-template.md).

## How a scaffold runs

**The main agent plans; one subagent builds each phase.** The main session never loads the phase references (`domain.md`, `api.md`, `client.md`, `server.md`): each phase's subagent reads only its own, so the session doesn't end up holding all of them at once.

### 1. Plan (main agent)

Parse the spec and map it with the tables above. Then design the states, slices, projections and `.loads`, and write `<app>/PLAN.md`:

- **Schemas:** every action, event and state, with Zod field types
- **Actors:** the `AppActor` type, roles and the `systemActor`
- **States:** fields, `init`, and their invariants
- **Actions:** each one's target stream, preconditions (`.requires`), `.loads` and events emitted
- **Projections:** each read model, the events it folds, and its query functions
- **Reactions:** trigger event, target, and the action it dispatches
- **API:** generated mutations, hand-written routes (auth, admin, queries), SSE subscriptions
- **Screens:** each view, the queries and subscriptions it uses, and the actions it calls
- **Scenarios:** the spec's Given/When/Then cases, which become the domain tests

**Show the plan to the user and wait for approval before any code is written.** A change the user asks for goes into `PLAN.md` first.

### 2. Build phases (one subagent each, in order)

| Phase | Builds | References the subagent reads | Done when |
|---|---|---|---|
| 1. Domain | `packages/domain`: schemas, rules, states, slices, projections, bootstrap, tests | [domain.md](domain.md), [act-api.md](act-api.md), [monorepo-template.md](monorepo-template.md) | `pnpm typecheck` and the domain tests pass |
| 2. API | `packages/app/src/api/` | [api.md](api.md) | `pnpm typecheck` passes |
| 3. Client | `packages/app/src/client/` | [client.md](client.md) | `pnpm typecheck` and `vite build` pass |
| 4. Servers | `server.ts`, `dev-server.ts`, deployment | [server.md](server.md), [monorepo-template.md](monorepo-template.md) | the dev server starts and answers a query |

Each phase's brief names `PLAN.md`, its references (as paths under `.claude/skills/scaffold-act-app/`), the files the previous phases created, the Strict Rules below that apply to it, and the phase's "done when" line. The phase writes its notes to `<scratchpad>/scaffold/<phase>.md` and returns a summary of at most about 40 lines: files changed, commands run, test results, and open questions.

### 3. Check between phases (main agent)

Before starting the next phase, run the phase's checks yourself (`pnpm typecheck`, the tests). A failed phase goes back to **the same subagent** with the failure (`SendMessage`), not fixed in the main session. An open question that changes the plan goes to the user and into `PLAN.md`. After the last phase, walk the Completion Checklist below.

## Strict Rules

1. **Immutable events** — Never modify a published event schema. Add new events instead.
2. **Zod schemas mandatory** — All actions, events, and states require Zod schemas. Use `ZodEmpty` for empty payloads.
3. **Actor context required** — Every `app.do()` needs `Target` with `{ stream, actor: { id, name } }`. Use `withActor<AppActor>()` to enforce typed actors.
4. **Partial patches** — Patch handlers return only changed fields, not the full state.
5. **Causation tracking** — Inside reaction handlers, `app.do()` auto-injects the triggering event as `reactingTo`, maintaining the correlation chain by default. Pass an explicit `reactingTo` to override: `app.do(action, target, payload, customEvent)`.
6. **Domain isolation** — `packages/domain` has zero infrastructure deps (except `@rotorsoft/act` and `zod`).
7. **Isolate tests with `fixture()` / `sandbox()`** — Use `fixture(builder)` from `@rotorsoft/act/test` for the common case: each test gets a fresh, auto-seeded InMemoryStore + InMemoryCache and auto-cleanup, parallel-safe under `test.concurrent`. Reach for `sandbox(builder)` for `beforeAll`-shared setups, multi-Act tests, or when you need the `store`/`cache` handles. Still call `clear*()` for each in-memory projection at the start of each test (projection Maps aren't part of the store). Legacy `store().seed()` in `beforeEach` + `dispose()()` in `afterAll` remains valid only for tests that exercise the singleton port mechanism itself.
8. **TypeScript strict mode** — All packages use `"strict": true`.
9. **ESM only** — All packages use `"type": "module"` and `.js` import extensions.
10. **Single-key records** — `state({})`, a state's `.on({})` and a projection's `.on({})` take exactly one key; more than one throws at runtime. `.emits({})` takes any number of events.
11. **API decomposition** — Generate the domain mutations with `trpc(app, ...)` from `@rotorsoft/act-http/trpc` (typed from the app, no casts), and split the hand-written rest into focused route files (`auth.routes.ts`, `domain.routes.ts` for projection queries, `events.routes.ts`). Keep `trpc.ts` for init + middleware, `context.ts` for request context, `helpers.ts` for shared utilities.
12. **Commits settle on their own** — nothing calls `settle()` after a commit (the one `committed` listener only broadcasts); call `settle()` only for the startup replay; `reset()` and `unblock()` settle on their own.
13. **No redundant timestamps in events** — Never add `createdAt`, `updatedAt`, `openedAt`, `closedAt`, `removedAt`, `registeredAt`, or similar timestamp fields to event schemas. Every committed event already has a `created` timestamp provided by the framework. Use `event.created` in projections. Only include dates that represent *business dates* distinct from when the event was recorded (e.g., `transaction_date` for a trade that happened on a different day than when it was entered).

## Error Handling

| Error | Cause | Resolution |
|---|---|---|
| `ValidationError` | Payload fails Zod validation | Fix payload to match schema |
| `PreconditionError` | A precondition in `.requires()` failed | Check the rule's description |
| `ConcurrencyError` | Stream version mismatch | Retry: reload state and re-dispatch |

Production deployment (PostgresStore, background processing, automated jobs) is phase 4, in [server.md](server.md).

## Completion Checklist

- [ ] `PLAN.md` approved by the user, and still matching what was built
- [ ] All Zod schemas defined for actions, events, and states
- [ ] AppActor type defined extending Actor, systemActor constant exported
- [ ] Every action emits at least one event
- [ ] Patch handlers are pure functions returning partial state
- [ ] Preconditions (`.requires`) guard every action; invariants live in the state schemas
- [ ] Reactions pass triggering event for causation tracking
- [ ] Projections co-located with slices, with query and clear functions
- [ ] Projections register only lifecycle event handlers when using @rotorsoft/act-http/sse broadcast
- [ ] Tests use `fixture(builder)` / `sandbox(builder)` from `@rotorsoft/act/test` for isolation, clearing in-memory projections with `clear*()` at the start of each test
- [ ] Domain package has no infrastructure dependencies
- [ ] All packages use `"type": "module"` and TypeScript strict mode
- [ ] Domain mutations generated with `trpc(app, ...)`, never hand-written, with every action a hand-written route owns (auth) left out by `actions.exclude`; the rest decomposed into route files with typed middleware
- [ ] `broadcast.ts` sets up `BroadcastChannel` + `PresenceTracker`; the generated API publishes with `sse: { channel: broadcast, publish: true }`, and presence is an `overlay` in its own key
- [ ] SSE `onStateChange` subscription runs `runSseSubscription` over `broadcast` for incremental state push
- [ ] SSE `onEvent` subscription wired with `app.on("settled")` for event replay
- [ ] No `app.settle()` in mutations (each commit settles on its own and emits "settled" after reactions)
- [ ] Client `useStateStream` hook uses `applyPatchMessage()` from `@rotorsoft/act-http/sse`
- [ ] Client uses `splitLink` for SSE subscriptions + HTTP for mutations/queries
- [ ] Types compile with `pnpm typecheck`
