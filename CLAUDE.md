# CLAUDE.md

Instructions for Claude Code here: **fixing and extending the framework**, and **bootstrapping Act apps** (the `scaffold-act-app` skill). Docs for people live in `docs/`. **Keep it under 9 KB** (`wc -c CLAUDE.md`): guidance tied to specific files goes in a path-scoped rule under `.claude/rules/`.

## Before you start

This file is auto-loaded, which isn't the same as having read it. Before drafting a slice plan or making the first edit:

1. **Be on a branch.** If `git branch --show-current` returns `master`, create `act-<issue>-<slug>` first; never commit on master.
2. **Read Development Workflow and Rules for contributing below.** A slice that touches `libs/act/src/types/ports.ts` updates `libs/act-tck/src/` in the same slice.
3. **Read the rules for the files you'll change,** in `.claude/rules/`. They load on their own when you open a matching file, but a plan is drafted before that, so read the ones you'll need first:
   - `reactions.md`: cross-process wiring, `reactingTo`, lanes, backoff, blocked streams, `NonRetryableError`
   - `state.md`: preconditions vs invariants, the decider rule, single-key records, shared event schemas, `.loads`, `_v<n>` names
   - `close.md`: windowed close, days-only, `.autocloses` with versioned names
   - `tests.md`: `fixture`/`sandbox`, running vitest from the root
   - `naming.md`, `config-validation.md`: read before creating a file under `libs/`, `packages/`, `recipes/` or `test/`

## Overview

Act is an event sourcing + CQRS framework for TypeScript, built around DDD aggregates and reaction-driven workflows: **Actions → {State} ← Reactions**. A pnpm monorepo:

- **`libs/`**: `act` (core), `act-pg`, `act-sqlite`, `act-patch`, `act-http`, `act-pino`, `act-notify`, `act-otel`, `act-crypto`, `act-ops`, `act-tck`, `act-diagram`; each README says what it is.
- **`packages/`**: examples (`calculator`, `wolfdesk`, `server` + `client`) and `inspector` (`@rotorsoft/act-inspector`).
- **`recipes/`**: operator playbooks (scaling, close-the-books, archival, partitioning, observability, timers); start at [recipes/README.md](recipes/README.md).
- **Code map** (`libs/act/src/`): `builders/`; `internal/event-sourcing.ts` (`load`, `action`, `snap`); `internal/{correlate-cycle,drain-cycle,reaction-dispatch,settle,close-cycle}.ts`; `ports.ts` with in-memory `adapters/`.
- **Three layers, enforced by `libs/act/test/architecture.spec.ts`:** `types/` declares every public type and contract value; the public runtime modules implement them and declare no public types; `internal/` is private, never re-exported, and receives what it needs instead of reaching for ambient state (`scoped.ts` owns every `AsyncLocalStorage`). The root `index.ts` lists every runtime export, and `adapter.ts` imports only from `types/`. If a rule blocks you, inject the thing; don't widen the rule.

## Commands

```bash
pnpm install / build / test          # test runs everything with coverage
pnpm check:stability                 # public-surface snapshot (after build; -u to update)
pnpm typecheck / lint / lint:fix
npx vitest run <file>                # one spec, always from the REPO ROOT
pnpm -F <package> test               # one package
pnpm dev:calculator                  # also dev:wolfdesk, dev:http
pnpm act [dir] [-q Name]             # contracts explorer
```

## Constraints

- **Node ≥ 22.23.4** (CI runs 26; weekly `node-compat` tests 22 and 24); **pnpm** at the `packageManager` version.
- **TypeScript 7** everywhere except `docs`, which stays on TS 6 until typedoc supports TS 7. Strict mode, ESM only (`.js` import extensions).
- Every action, event and state has a Zod schema; every action needs actor context (`{ id, name }`).
- Events are immutable: evolve them with [versioned event names](docs/docs/architecture/event-schema-evolution.md).
- Public API stability is governed by [STABILITY.md](STABILITY.md): read it before changing a builder API, an `IAct` method, a `Store`/`Cache` contract, a lifecycle event or a public type export.

## Anywhere in the code

- **Scoped ports:** `ActOptions.scoped` takes `store` and `cache` together; a cache shared across stores collides on stream keys. [extension-points § Scoped ports](docs/docs/architecture/extension-points.md#scoped-ports-per-act)
- **Projection rebuild:** use `app.reset(targets)`, never `store().reset(targets)`, or a settled app skips the replay. [event-sourcing § Projection Rebuild](docs/docs/concepts/event-sourcing.md#projection-rebuild)

## Where to find what

- **Framework reference:** `docs/docs/concepts/`, `architecture/` and `guides/`; find a page with `rg -l <topic> docs/docs`. Errors, retries, blocked streams and debugging: [error-handling.md](docs/docs/concepts/error-handling.md).
- **Before changing runtime behavior:** [behavior-contracts.md](docs/docs/architecture/behavior-contracts.md) (each guarantee and its test) and [design-decisions.md](docs/docs/architecture/design-decisions.md) (deliberate non-goals).
- **Performance:** `libs/act/PERFORMANCE.md`, `libs/act-pg/PERFORMANCE.md`. Benchmarks run on real adapters (act-pg on port 5431, or act-sqlite) in the adapter's `bench/`.

## Development Workflow

- **A core feature** updates `types/`, is tested, shown in an example, and supported in all three stores.
- **A new `/libs` package** follows [contributing-new-package.md](docs/docs/guides/contributing-new-package.md); **seed a baseline tag before the first merge** or semantic-release starts at `1.0.0`.
- **Stability charter:** decide whether a public change is additive or breaking ([STABILITY.md](STABILITY.md)); breaking needs a `BREAKING CHANGE:` footer and a migration note. If unsure, ask. **New public surface needs an RFC** ([STABILITY.md § Adding new covered surface](STABILITY.md#adding-new-covered-surface)).
- **Changing a port interface** (Store, Cache, Logger) updates its TCK in `libs/act-tck/src/` in the same slice: [CONTRIBUTING.md § Changing a port interface](CONTRIBUTING.md#changing-a-port-interface).
- **Pre-handoff (mandatory):** run `/release-check`. In the same PR, fix every doc that describes what changed (grep for the old name or shape), and give every new runtime claim in the docs a test and a [behavior-contract](docs/docs/architecture/behavior-contracts.md) row. [CONTRIBUTING.md § Pre-handoff workflow](CONTRIBUTING.md#pre-handoff-workflow).
- **Documentation discipline:** READMEs show current patterns; reference goes in `docs/docs/`, app-building guidance in the scaffold skill. Every ` ```ts ` block in `docs/docs/**` compiles in CI (`pnpm -F docs check:snippets`) or carries a `no-check` marker ([docs/scripts/README.md](docs/scripts/README.md)).
- **UI changes:** try them in a browser before reporting done.

## Rules for contributing

- **100% coverage on every metric is a merge gate,** with no exceptions for defensive fallbacks. **No `/* c8 ignore */` or `/* v8 ignore */` in any `libs/act*/src/`** (only the `act-diagram` CLI, with inline reasons). Remove an unreachable branch, or hit it with a fault-injection or private-state test (`libs/act-pg/test/store.error.spec.ts`, `libs/act-sqlite/test/store.error.spec.ts`).
- **Every API built on Act is end-to-end type safe.** A wrapper (`trpc`, `hono`, `sse`, …) carries each action's payload and `Snapshot[]` result to the client. A route typed `any`/`unknown`, or a test that casts a wrapper's result, is a wrapper defect; a new wrapper ships with a type-level test (`libs/act-http/test/typed-api.spec.ts`).
- **Integration helpers live in separate packages, never in core.**
- **No manual version bumps.** Semantic-release owns `version`; the only manual step is seeding a new package's `0.0.0` tag.
- **Don't modify working code without explicit approval.** Propose first when the user hasn't asked for code.
- **Conventional commits** (`<type>(<scope>): <subject>`; feat, fix, docs, style, refactor, test, chore; scope is the package). The subject starts lowercase and never with a type name; identifiers after the first word keep their case.
- **Never `--no-verify` or `--no-gpg-sign`.** If a hook fails, fix the cause.
- **PR auto-close uses GitHub numbers:** `Closes #735`.

### Naming conventions

Exported functions, builder methods and options fields are camelCase; port methods and record fields snake_case; exported constants `SCREAMING_SNAKE`; factories short lowercase; types PascalCase; internals short snake_case. Full rules: [`.claude/rules/naming.md`](.claude/rules/naming.md). Every option is validated where its bag enters, one way only: `check("<kind>", options)` in core, an inline `<Type>OptionsSchema.parse` in a satellite, never a `resolve*`/`check_*`/`assert_*`/`validate_*` wrapper: [`.claude/rules/config-validation.md`](.claude/rules/config-validation.md).

## Claude Code configuration

`.claude/` holds hooks, rules, commands (`/pr`, `/release-check`, `/scaffold-package`), subagents and skills. Ticket → PR: implement → `/release-check` → `act-code-reviewer` → `/pr <issue#>`.
