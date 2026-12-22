---
paths:
  - "libs/act/src/builders/**"
  - "libs/act/src/internal/event-sourcing.ts"
  - "packages/**/src/**"
  - "recipes/**/*.ts"
---

# States, actions and events

- **Business rules are preconditions; invariants are the state schema.** A rule goes in `.requires([...])` and refuses with `PreconditionError`; what must hold after every action goes in the state's Zod schema. [state-management § Preconditions](../../docs/docs/concepts/state-management.md#preconditions)
- **One fold, before the commit (the decider rule):** reducers see `id` −1 during an action, so read `data` and `version`; the final state is checked once against the state schema. [state-management § What an action checks](../../docs/docs/concepts/state-management.md#what-an-action-checks-in-order)
- **Single-key records:** `state({})`, a state's `.on({})` and a projection's `.on({})` take exactly one key; `.emits({})` takes any number.
- **Cross-slice event schemas:** two partials declaring the same event must share one Zod schema instance. [state-management § Cross-slice event schemas](../../docs/docs/concepts/state-management.md#cross-slice-event-schemas--reference-identity)
- **Rules across streams are `.loads`:** an event listed on a load is appended to that stream in the same commit, guarded by its version at load; a load without events is an unguarded read. One store only, and never a sensitive value in a stream name (use an HMAC). [rules-across-streams](../../docs/docs/guides/rules-across-streams.md)
- **`_v<n>` event names are load-bearing:** adding `Foo_v2` deprecates `Foo`, and a static `.emit("Foo")` or `.autocloses({ is: "Foo" })` then throws at build (name both there while old streams close). [event-schema-evolution](../../docs/docs/architecture/event-schema-evolution.md#the-versioning-convention-is-the-deprecation-signal-act-403)
