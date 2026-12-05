<p align="left">
  <a href="https://github.com/rotorsoft/act-root/actions/workflows/ci-cd.yml"><img src="https://github.com/rotorsoft/act-root/actions/workflows/ci-cd.yml/badge.svg?branch=master" alt="Build Status"></a>
  <a href="https://github.com/rotorsoft/act-root/actions/workflows/conformance.yml"><img src="https://github.com/rotorsoft/act-root/actions/workflows/conformance.yml/badge.svg?branch=master" alt="Store Conformance"></a>
  <a href="https://coveralls.io/github/Rotorsoft/act-root?branch=master"><img src="https://coveralls.io/repos/github/Rotorsoft/act-root/badge.svg?branch=master" alt="Coverage Status"></a>
  <img src="https://img.shields.io/github/repo-size/rotorsoft/act-root?style=flat-square" alt="Repo Size">
</p>

<p align="center">
  <a href="https://rotorsoft.github.io/act-root/"><img src="./assets/wordmark.png" alt="Act — Fluent Event Sourcing for TypeScript" width="67%"></a>
  <a href="https://payhip.com/b/7ezLy"><img src="./assets/cover.jpg" alt="Practical Event Sourcing in TypeScript — Book Cover" width="30%"></a>
</p>

<p align="center">
  <a href="https://rotorsoft.github.io/act-root/docs/intro"><img src="https://img.shields.io/badge/Get_Started-→-3bb0ff?style=for-the-badge&labelColor=11141b" alt="Get Started"></a>
  <a href="https://rotorsoft.github.io/act-root/"><img src="https://img.shields.io/badge/Documentation-7c5cff?style=for-the-badge&labelColor=11141b" alt="Documentation"></a>
  &nbsp;
  <a href="https://payhip.com/b/7ezLy"><img src="https://img.shields.io/badge/Get_the_Book-📖-blue?style=for-the-badge" alt="Get the Book"></a>
</p>

## What it is

Act is an event-sourcing framework for TypeScript built on three primitives: actions, state, and reactions. An action commits events, state folds them, and reactions run on what was committed. Pick a store at bootstrap (Postgres for production, SQLite for embedded, in-memory for tests); the application code stays the same.

<a href="https://rotorsoft.github.io/act-root/flows/wolfdesk.html">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/flow-dark.gif">
    <img src="./assets/flow-light.gif" alt="The WolfDesk example's flow animation: a customer opens a ticket, the assign reaction picks an agent, messages are added and delivered, and the ticket is resolved; at each action the state checks its preconditions one by one before the events commit" width="100%">
  </picture>
</a>

<sub>The WolfDesk help desk, animated from its builders: actions pass the state's ▲ preconditions and commit events, projections fold them, and reactions pick them up and call more actions. [Play it live](https://rotorsoft.github.io/act-root/flows/wolfdesk.html), or [see how it's made](https://rotorsoft.github.io/act-root/docs/guides/flow-animations).</sub>

The primitives:

| | |
|---|---|
| Action | The change you want to make. Validated against a Zod schema, checked against named preconditions (rules on the state, the actor and the payload), emitted as zero or more immutable events that must keep the state's invariants (its schema), committed under optimistic concurrency. |
| State | The data you care about. Defined as a Zod schema, evolved by emit-and-patch, served back through `load()` with snapshot and cache layers in front of replay. |
| Reaction | What happens as a result. Fires in commit order, retried under back-pressure with configurable backoff, blocked-stream surfaced to operators when a downstream wedges. |

## 30-second demo

```sh
npm i @rotorsoft/act zod   # ESM only: "type": "module" in package.json
```

Prefer a running project over a snippet? `npx degit rotorsoft/act-starter my-app` — a minimal, commented starter with a state, a projection, a reaction, a generated REST API, and tests ([Rotorsoft/act-starter](https://github.com/Rotorsoft/act-starter)).


```ts
import { act, state } from "@rotorsoft/act";
import { z } from "zod";

const Counter = state({ Counter: z.object({ count: z.number() }) })
  .init(() => ({ count: 0 }))
  .emits({ Incremented: z.object({ by: z.number() }) })
  .patch({ Incremented: ({ data }, s) => ({ count: s.count + data.by }) })
  .on({ increment: z.object({ by: z.number() }) })
  .emit("Incremented")
  .build();

const app = act().withState(Counter).build();
await app.do("increment", { stream: "c1", actor: { id: "1", name: "u" } }, { by: 5 });

const snap = await app.load(Counter, "c1");
console.log(snap.state); // { count: 5 }
```

Next, [`hello.ts`](packages/calculator/src/hello.ts) adds a reaction to this counter (`pnpm -F calculator dev:hello`).

## Rules across streams

**New in 2.0.** A rule that spans streams, such as a unique email or a limited number of seats, needs no saga. An action loads the other stream with `.loads`, decides, and commits to every stream at once: all of it lands or none of it does.

```ts no-check
.on({ Enroll })
.loads(Seats, (data) => `course-${data.course}`, ["SeatTaken"])
.requires([{ description: "a free seat", holds: (_, __, ___, { Seats }) => Seats.taken < Seats.capacity }])
.emit((data) => [["Enrolled", data], ["SeatTaken", {}]])
```

Every pattern, what a race does and what it costs: [Rules across streams](docs/docs/guides/rules-across-streams.md). [Watch it play](https://rotorsoft.github.io/act-root/flows/rules-across-streams.html).

## What's in the box

| | |
|---|---|
| Production stores | Postgres, SQLite, and in-memory all pass the same `runStoreTck`. Application code doesn't change between them; only the bootstrap line differs. |
| Zod end to end | Schemas define every action, event, and state shape at runtime and generate the TypeScript types at compile time. One source of truth, full inference into reducers, projections, and queries. |
| No external broker | The event store carries the message-bus role. Other processes see a commit through `notify` (Postgres `LISTEN`/`NOTIFY`), or through an opt-in poll (`start_correlations`, or a lane's `cycleMs`); without either, an idle worker waits for its own next commit. See [cross-process reactions](https://rotorsoft.github.io/act-root/docs/architecture/cross-process-reactions). |
| HTTP integrations | Outbound `webhook` reaction helper with auto Idempotency-Key, status-classified retries, and a published receiver-side dedup contract. SSE for incremental state broadcast lives on the same subpath. |
| Live inspector | A web app you point at any Act store. Browse the event log, watch correlation and drain in real time, inspect blocked streams, page through subscription positions. |
| Interactive diagrams | An SVG of the domain model with click-through to source, plus the `act` CLI that walks the same content in the terminal. |
| Time-travel | `app.load(State, id, _, { before: N })` reconstructs state at any historical event id or timestamp through the same call you use for the current state. |
| Recovery loop | `app.blocked_streams()` surfaces what's wedged. `app.unblock(...)` resumes from the watermark without replaying history; `app.reset(...)` rebuilds projections from scratch. |
| AI scaffolding | The bundled Claude Code skill turns a functional spec into a working monorepo. Domain, tRPC API, React client, vitest. |

## Packages

### Core

| Package | Description |
|---|---|
| [@rotorsoft/act](https://github.com/rotorsoft/act-root/tree/master/libs/act)<br>[![npm](https://img.shields.io/npm/v/@rotorsoft/act.svg?style=flat-square&label=)](https://www.npmjs.com/package/@rotorsoft/act)&nbsp;[![downloads](https://img.shields.io/npm/dm/@rotorsoft/act.svg?style=flat-square&label=)](https://www.npmjs.com/package/@rotorsoft/act) | The framework. State, actions, reactions, slices, projections, the correlate / drain / settle loop, snapshots, cache, recovery. Zod-typed end to end. |
| [@rotorsoft/act&#x2011;pg](https://github.com/rotorsoft/act-root/tree/master/libs/act-pg)<br>[![npm](https://img.shields.io/npm/v/@rotorsoft/act-pg.svg?style=flat-square&label=)](https://www.npmjs.com/package/@rotorsoft/act-pg)&nbsp;[![downloads](https://img.shields.io/npm/dm/@rotorsoft/act-pg.svg?style=flat-square&label=)](https://www.npmjs.com/package/@rotorsoft/act-pg) | Postgres store. Atomic stream claiming via `FOR UPDATE SKIP LOCKED`, connection pooling, optional `LISTEN`/`NOTIFY` for cross-process wakeups. |
| [@rotorsoft/act&#x2011;sqlite](https://github.com/rotorsoft/act-root/tree/master/libs/act-sqlite)<br>[![npm](https://img.shields.io/npm/v/@rotorsoft/act-sqlite.svg?style=flat-square&label=)](https://www.npmjs.com/package/@rotorsoft/act-sqlite)&nbsp;[![downloads](https://img.shields.io/npm/dm/@rotorsoft/act-sqlite.svg?style=flat-square&label=)](https://www.npmjs.com/package/@rotorsoft/act-sqlite) | libSQL store for single-node and edge deployments. |
| [@rotorsoft/act&#x2011;patch](https://github.com/rotorsoft/act-root/tree/master/libs/act-patch)<br>[![npm](https://img.shields.io/npm/v/@rotorsoft/act-patch.svg?style=flat-square&label=)](https://www.npmjs.com/package/@rotorsoft/act-patch)&nbsp;[![downloads](https://img.shields.io/npm/dm/@rotorsoft/act-patch.svg?style=flat-square&label=)](https://www.npmjs.com/package/@rotorsoft/act-patch) | Immutable deep-merge patch utility used by state reducers. Zero dependencies, browser-safe. |
| [@rotorsoft/act&#x2011;crypto](https://github.com/rotorsoft/act-root/tree/master/libs/act-crypto)<br>[![npm](https://img.shields.io/npm/v/@rotorsoft/act-crypto.svg?style=flat-square&label=)](https://www.npmjs.com/package/@rotorsoft/act-crypto)&nbsp;[![downloads](https://img.shields.io/npm/dm/@rotorsoft/act-crypto.svg?style=flat-square&label=)](https://www.npmjs.com/package/@rotorsoft/act-crypto) | Authenticated envelope encryption (AES-256-GCM, versioned wire format) for adapters that want column-level encryption with operator-controlled keys. |

### Integrations

| Package | Description |
|---|---|
| [@rotorsoft/act&#x2011;http](https://github.com/rotorsoft/act-root/tree/master/libs/act-http)<br>[![npm](https://img.shields.io/npm/v/@rotorsoft/act-http.svg?style=flat-square&label=)](https://www.npmjs.com/package/@rotorsoft/act-http)&nbsp;[![downloads](https://img.shields.io/npm/dm/@rotorsoft/act-http.svg?style=flat-square&label=)](https://www.npmjs.com/package/@rotorsoft/act-http) | Outbound `webhook` helper with auto Idempotency-Key, status-classified retries, and a published receiver-side dedup contract. The `/sse` subpath broadcasts incremental state to live UIs. |
| [@rotorsoft/act&#x2011;ops](https://github.com/rotorsoft/act-root/tree/master/libs/act-ops)<br>[![npm](https://img.shields.io/npm/v/@rotorsoft/act-ops.svg?style=flat-square&label=)](https://www.npmjs.com/package/@rotorsoft/act-ops)&nbsp;[![downloads](https://img.shields.io/npm/dm/@rotorsoft/act-ops.svg?style=flat-square&label=)](https://www.npmjs.com/package/@rotorsoft/act-ops) | Operational primitives for Act apps and act-independent receivers — receiver-side idempotency and the receiver port. No peer dep on `@rotorsoft/act`, so non-Act consumers can speak the same contract without the orchestrator. |
| [@rotorsoft/act&#x2011;pino](https://github.com/rotorsoft/act-root/tree/master/libs/act-pino)<br>[![npm](https://img.shields.io/npm/v/@rotorsoft/act-pino.svg?style=flat-square&label=)](https://www.npmjs.com/package/@rotorsoft/act-pino)&nbsp;[![downloads](https://img.shields.io/npm/dm/@rotorsoft/act-pino.svg?style=flat-square&label=)](https://www.npmjs.com/package/@rotorsoft/act-pino) | Pino logger adapter for transports, redaction, async sinks. |
| [@rotorsoft/act&#x2011;otel](https://github.com/rotorsoft/act-root/tree/master/libs/act-otel)<br>[![npm](https://img.shields.io/npm/v/@rotorsoft/act-otel.svg?style=flat-square&label=)](https://www.npmjs.com/package/@rotorsoft/act-otel)&nbsp;[![downloads](https://img.shields.io/npm/dm/@rotorsoft/act-otel.svg?style=flat-square&label=)](https://www.npmjs.com/package/@rotorsoft/act-otel) | Prometheus metrics bridge over the lifecycle events. |
| [@rotorsoft/act&#x2011;notify](https://github.com/rotorsoft/act-root/tree/master/libs/act-notify)<br>[![npm](https://img.shields.io/npm/v/@rotorsoft/act-notify.svg?style=flat-square&label=)](https://www.npmjs.com/package/@rotorsoft/act-notify)&nbsp;[![downloads](https://img.shields.io/npm/dm/@rotorsoft/act-notify.svg?style=flat-square&label=)](https://www.npmjs.com/package/@rotorsoft/act-notify) | Notify-broker decorator — ride Redis (or any broker) for cross-process wakeups. |
| [@rotorsoft/act&#x2011;diagram](https://github.com/rotorsoft/act-root/tree/master/libs/act-diagram)<br>[![npm](https://img.shields.io/npm/v/@rotorsoft/act-diagram.svg?style=flat-square&label=)](https://www.npmjs.com/package/@rotorsoft/act-diagram)&nbsp;[![downloads](https://img.shields.io/npm/dm/@rotorsoft/act-diagram.svg?style=flat-square&label=)](https://www.npmjs.com/package/@rotorsoft/act-diagram) | Interactive SVG of the domain model with click-through to source. Also ships the `act` CLI for the same content in the terminal. |
| [@rotorsoft/act&#x2011;tck](https://github.com/rotorsoft/act-root/tree/master/libs/act-tck)<br>[![npm](https://img.shields.io/npm/v/@rotorsoft/act-tck.svg?style=flat-square&label=)](https://www.npmjs.com/package/@rotorsoft/act-tck)&nbsp;[![downloads](https://img.shields.io/npm/dm/@rotorsoft/act-tck.svg?style=flat-square&label=)](https://www.npmjs.com/package/@rotorsoft/act-tck) | Executable conformance kit for the Store, Cache and Logger ports, and for idempotency stores and wakeup brokers. Third-party adapters validate themselves against it. |

### Workspace apps (not on npm)

| Package | Description |
|---|---|
| [@rotorsoft/act&#x2011;inspector](https://github.com/rotorsoft/act-root/tree/master/packages/inspector) | Web app you point at any Act store. Browse the event log, watch correlation and drain in real time, inspect blocked streams, page through subscription positions. |

## AI-assisted scaffolding

The repo ships a [Claude Code](https://claude.ai/code) skill at [`.claude/skills/scaffold-act-app`](./.claude/skills/scaffold-act-app/). Drop a functional spec into Claude Code and ask it to build the app: event-modeling diagrams, event-storming boards, JSON configs, user stories, and prose all work. The skill maps the spec's vocabulary into framework concepts (aggregates into states, commands into actions, policies into reactions, read models into projections), scaffolds the monorepo, and walks the build process end to end with production guidance for Postgres, background processing, automated jobs, and error handling.

To install:

```sh
# In the project root
mkdir -p .claude/skills
cp -r /path/to/act-root/.claude/skills/scaffold-act-app .claude/skills/

# Or globally for all your projects
cp -r /path/to/act-root/.claude/skills/scaffold-act-app ~/.claude/skills/
```

Then ask Claude Code: **"Build me an app from this spec: `<link-or-file>`"**.

## Quality signals

100% statement, branch, function, and line coverage on every PR. Property-based tests cover commit version monotonicity, claim/lease lifecycle, cache/store coherence, correlate→drain delivery exactness, and close idempotency. A weekly bench run fails when an adapter's numbers regress past its budget against the checked-in baseline; numbers are in [PERFORMANCE.md](./libs/act/PERFORMANCE.md). The three in-tree stores (Postgres, SQLite, InMemory) pass the same [TCK](./libs/act-tck) and every PR runs that TCK against PostgreSQL 18 and the pinned libSQL; the [conformance workflow](https://github.com/rotorsoft/act-root/actions/workflows/conformance.yml) adds PostgreSQL 14–17, the latest libSQL and a multi-process stress run every week. Public API stability is governed by [STABILITY.md](./STABILITY.md): breaking changes require an explicit `BREAKING CHANGE:` footer and a written migration note.

## Documentation

- [Get started](https://rotorsoft.github.io/act-root/docs/intro) — walkthrough from install to a working app
- [Concepts](https://rotorsoft.github.io/act-root/docs/intro) — state management, event sourcing, error handling, real-time, testing, configuration
- [Architecture](https://rotorsoft.github.io/act-root/docs/architecture) — concurrency model, cache and snapshots, correlation and drain, cross-process reactions, priority lanes, close cycle, schema evolution, extension points
- [Guides](https://rotorsoft.github.io/act-root/docs/intro) — production checklist, projections to a database, external integration, writing a custom store/cache/logger, contributing a new package
- [API reference](https://rotorsoft.github.io/act-root/docs/api/) — typedoc, refreshed on every push to `master`
- [Performance](./libs/act/PERFORMANCE.md) — throughput numbers per store, CI regression guard, optimization history
- [Philosophy](./docs/PHILOSOPHY.md) — DDD / Event Sourcing / CQRS lineage, integration patterns, why this shape
- [The book](https://payhip.com/b/7ezLy) — _Practical Event Sourcing in TypeScript_, Event Sourcing / CQRS / DDD applied end to end through a multiplayer Risk game

## Examples

- [Calculator](./packages/calculator/src/) — actions are key presses, a digit board tracks how many times each digit has been pressed. The hello-world for the framework.
- [WolfDesk](./packages/wolfdesk/src/) — reference implementation of the WolfDesk ticketing system from Vlad Khononov's [_Learning Domain-Driven Design_](https://a.co/d/1udDtcE). Multi-slice domain, real workflows, blocked-stream recovery, webhook integration.
- [Multi-transport HTTP demo](./packages/server/src/) — exposes the calculator over **tRPC**, **Hono REST**, and **OpenAPI** on a single Hono root, all generated from one Act registry via `@rotorsoft/act-http`. The Vite client toggles between transports against the same stream. See the [auto-generated API guide](./docs/docs/guides/auto-generated-api.md) for the narrative; the shape the AI-scaffolding skill produces.

## Contributing

Fork, branch, install (`pnpm install`), test (`pnpm test`), lint (`pnpm lint`), commit, push, PR. Conventional commits. 100% coverage gate. The full pre-handoff workflow lives in [CONTRIBUTING.md](./CONTRIBUTING.md#pre-handoff-workflow); the per-package contributing guide is in [docs/docs/guides/contributing-new-package.md](./docs/docs/guides/contributing-new-package.md). Open an issue or join [GitHub Discussions](https://github.com/rotorsoft/act-root/discussions) for questions.

## Versioning

[SemVer](https://semver.org/). What semver protects and what it doesn't is in [STABILITY.md](./STABILITY.md), which also publishes the [support window](./STABILITY.md#support-window) (which majors are maintained, for how long), the [deprecation policy](./STABILITY.md#deprecation-policy), and the [security-fix policy](./STABILITY.md#security-fixes). Release notes and breaking changes are in each package's `CHANGELOG.md` (for example [libs/act/CHANGELOG.md](./libs/act/CHANGELOG.md)).

## License

MIT
