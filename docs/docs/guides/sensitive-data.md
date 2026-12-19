---
id: sensitive-data
title: Handling sensitive data
description: Isolating, redacting, and irreversibly forgetting PII in an Act event store.
sidebar_position: 2.5
---

# Handling sensitive data

The event log is append-only. That's the property that makes event sourcing work — and it's also what makes "delete the user's email when they ask us to" awkward. You can't `UPDATE events SET data = ...` without breaking the contract every reducer and projection depends on.

Act's answer is to keep the sensitive bits out of `events.data` in the first place. The framework splits PII off into a separate column at commit time, gates reads through an actor-aware disclosure predicate, and gives operators a single `app.forget(stream)` call that wipes that column in place — leaving the rest of the row, including every causation reference, structurally intact.

This guide walks through the declarative surface, the read-path semantics, the erasure recipe, and the boundaries the framework deliberately does not cross.

## What this guide answers

- When do I need `sensitive()` and what does it actually change about commit / load?
- How do I make sure operators can forget user data on request?
- What does the framework redact for me, and what's still my job?
- Where does encryption belong?

## The declarative surface — `sensitive(...)`

Marking a Zod schema field with `sensitive(...)` is a pure annotation. The static type of the schema is unchanged; the function returns the same schema instance after registering a marker the orchestrator inspects at build time.

```ts no-check
import { z } from "zod";
import { sensitive, state } from "@rotorsoft/act";

const UserRegistered = z.object({
  email: sensitive(z.string().email()),
  name: sensitive(z.string()),
  plan: z.enum(["free", "pro"]), // not sensitive — stays in events.data
});

export const User = state({ User: UserSchema })
  .init(() => ({ id: "", plan: "free" }))
  .emits({ UserRegistered })
  .patch({
    UserRegistered: (event, state) => ({
      ...state,
      id: event.stream,
      plan: event.data.plan,
    }),
  })
  .on({ register: registerSchema })
  .emit((payload, _snapshot, target) => [
    "UserRegistered",
    {
      email: payload.email,
      name: payload.name,
      plan: payload.plan,
    },
  ])
  .discloses((event, actor) => actor.id === event.stream || actor.role === "admin")
  .build();
```

At commit time the framework splits the emitted event by the marked keys. The shape that goes to the store is:

```jsonc
// events.data
{ "plan": "pro" }
// events.pii  (separate column)
{ "email": "alice@example.com", "name": "Alice" }
```

Both columns live in the same row, in the same transaction. The non-sensitive payload stays where reducers and projections expect it; the sensitive payload lives in a column the rest of the system never depends on for derivation. Adapters that declare the `pii_isolation` capability — every in-tree adapter does (InMemoryStore, PostgresStore, SqliteStore) — persist the split. Adapters that don't ignore the field and `app.forget(...)` throws when you call it, not at build. Call it once in a test against your production adapter, so the gap shows up in dev rather than during a compliance audit.

Schema-evolution rules still apply. The reducer for `UserRegistered` continues to see the merged event shape after replay; the split is invisible to it. When a sensitive field's type changes, version the event the same way you would any other breaking change (`UserRegistered_v2`) — see [event schema evolution](../architecture/event-schema-evolution.md).

One build-time constraint to know: a state whose events declare any `sensitive(...)` field cannot also declare `.snap()`. Snapshots write derived state into `__snapshot__.data`, which `forget_pii` can't reach. Building an Act with that combination throws with a clear message — the misconfiguration is surfaced in dev, not silently months later. PII-aware states also bypass the snapshot cache by design; see [Cache contract on PII-aware states](#cache-contract-on-pii-aware-states) below.

The same constraint reaches one runtime operation: **`app.close({ stream, restart: true })` does not apply to a stream owned by a PII-aware state.** A restart seed *is* a snapshot, so it inherits the problem exactly. The stream lands in `close()`'s `skipped` list with an error logged and nothing mutated — deliberately, because tombstoning a stream the caller asked to keep alive would be strictly more destructive than the operation they requested. Closing the same stream **without** `restart` retires it normally, and `.autocloses({ keep: { days: N } })` is unaffected: a windowed close prunes behind an existing snapshot and writes no seed, so a PII-aware state simply has no qualifying snapshot to prune behind and lands in `skipped` the same way.

None of this is a policy choice about how much PII may be persisted — it is structural. State in a PII-aware reducer chain derives from the actor-gated event view, so there is no actor-independent state to freeze into a snapshot in the first place. Making these states snapshottable means moving gating from the event to the derived state, which is a different framework than the one documented here. That trade was written up and declined in [RFC 1405](https://github.com/Rotorsoft/act-root/blob/master/rfcs/1405-snapshot-pii-sidecar.md); the practical consequence is that a long-lived PII-bearing aggregate replays its full history on a cold read, and if that becomes the bottleneck the lever is a shorter-lived stream design, not a snapshot.

### Where `sensitive(...)` can sit

`sensitive(...)` marks a schema wherever it appears in an event's top-level shape, including behind `.optional()`, `.nullable()`, `.default()`, `.readonly()` and `.catch()`, on either side of a pipe (`z.preprocess(fn, sensitive(z.string()))`, `z.string().pipe(sensitive(z.string()))`), inside `z.lazy()`, and inside a `z.union` / `z.discriminatedUnion` variant (a key sensitive in *any* variant is split, since the stored payload could be that variant). The event schema itself can be an intersection (`a.and(b)`), a `z.lazy()` or a pipe (`.transform()`, `.pipe()`): its fields are found through it the same way.

Refinements chained **after** the call are fine too, `.transform()` and `.pipe()` included: `sensitive(z.string()).min(1)` and `sensitive(z.string().min(1))` behave identically, and so do `sensitive(z.string()).transform(fn)` and `sensitive(z.string().transform(fn))`.

The one place the marker is **not** followed is a field nested inside a `z.object` declared within the payload — only the event's own top-level keys are split. If you need PII in a nested object, lift it to a top-level key.

**Declare sensitive fields as strings.** A caller who may not see a sensitive field reads `"[REDACTED]"` or `"[SHREDDED]"` in its place, and so does any state field a reducer copies it into, whatever its name. For a `string` field that fits its type. For a `sensitive(z.number())`, a date, an enum or an object it doesn't: the type says `number` and the value is a string. The first `build()` names each such field in one warning (`Act has N sensitive field(s) whose type isn't a string: …`): the event field, and the state field of the same name. A copy under another name can't be seen from the types, so check those yourself. It's advice, not a refusal: the app runs as before. To clear it, store the value as a string (an ISO date, a formatted amount) and parse it where it's read with the plaintext.

### Which fields are sensitive — `registry.sensitive_fields`

An app answers the question itself: `app.registry.sensitive_fields(name)` returns the sensitive top-level fields of any action or event the app registers, typed to those names, and `[]` for one with none. The framework splits and gates an event's fields; it does nothing with a `sensitive(...)` in an action's payload, but reports it, so tooling that describes the input can mark it. act-http's OpenAPI document marks those request-body fields `writeOnly`.

```ts no-check
app.registry.sensitive_fields("UserRegistered"); // ["email", "name"]
app.registry.sensitive_fields("register");       // the action's payload
```

`sensitiveFields(schema)`, which reads one schema, is deprecated and removed in 3.0.

## Reading sensitive events — the auth-aware load

`IAct.load` has two shapes that differ only in how they answer the question "is this caller allowed to see the plaintext?"

The bare-stream form is default-deny. The caller has no authorization context, so every sensitive field comes back as `"[REDACTED]"`:

```ts no-check
const snap = await app.load(User, "user-42");
// snap.event.data.email === "[REDACTED]"
// snap.event.data.name  === "[REDACTED]"
// snap.event.data.plan  === "pro"
```

Use this in background workers, observability probes, replay scripts — anywhere the call has no actor and no business seeing the plaintext.

The auth-aware form takes a `LoadTarget` carrying the actor, and runs the state's `.discloses(predicate)` against it:

```ts no-check
const snap = await app.load(User, {
  stream: "user-42",
  actor: { id: "user-42", name: "Alice", role: "user" },
});
// Predicate returned true (actor owns the stream) → plaintext.
// snap.event.data.email === "alice@example.com"
// snap.event.data.name  === "Alice"
```

When the predicate returns `false` — wrong tenant, wrong role, anonymous read — sensitive fields come back as `"[REDACTED]"` exactly as in the anonymous case. There is no third "raw" mode. A state with no `.discloses(...)` declaration default-denies on every external read, which is the fail-safe stance: forgetting to declare the predicate cannot accidentally expose data.

Every gated read drops the isolated `pii` sidecar from the returned event — `load` included. Plaintext survives only inside `event.data`, and only on the authorized path; it never rides in a raw `event.pii` field to a caller. The raw event surfaces — `app.query(...)`, `app.query_array(...)` and the `fetched` events returned by `app.drain(...)` — carry no authorization context, so they **default-deny** exactly like a bare-stream `load`: every declared sensitive field comes back `"[REDACTED]"` (or `"[SHREDDED]"` once forgotten). The store returns the raw column faithfully; the gate lives in the orchestrator. There is no actor-authorized query — a handler that genuinely needs plaintext reads through `app.load(stream, { actor })`, where the disclosure predicate can run.

The same gating applies to reducers and projections in PII-aware states: the reducer chain runs against the actor-gated view, so derived `state` reflects only what the calling actor is allowed to see. Reaction handlers and projection handlers, by contrast, never see the sensitive keys at all — the framework strips them before invoking the handler, so a misconfigured projection writing `event.data.email` into a column gets `undefined`, not a sentinel string that looks like real data. The strictness is deliberate.

When a reaction genuinely needs PII (e.g. a welcome-email handler that has to read the address), opt back in explicitly by calling `app.load(stream, { actor: systemActor })` inside the handler. Pulling PII through the gate at the call site makes the security-relevant path visible in code review.

### The state check on PII-aware states

Every action checks the state it leaves against the state's schema before it commits ([Invariants](../concepts/state-management.md#invariants)). On a PII-aware state that state is folded through the committing actor's view, so a field the actor can't read holds `"[REDACTED]"`, and after `forget` every caller's holds `"[SHREDDED]"`. The check ignores a failure whose value is exactly one of those two strings: it can only come from stored history, which passed the check when it was committed with the real value. Every other failure still refuses the action, and so does a marker string on a state with no sensitive events. A state field can stay typed strictly (`email: z.email().optional()`) and the stream keeps taking actions from any actor, after an erasure too.

One limit: a field a reducer derives from a sensitive value (`contact: data.email.toLowerCase()`) holds `"[redacted]"` for an actor who can't read the source, which is not a marker, so that actor's actions are refused. Copy sensitive values into state as they are, or type a derived field loosely.

## Forgetting — `app.forget(stream)`

When a user requests deletion, you don't rewrite history. You wipe the PII column for every event on their stream, leaving the rest of the event log intact:

```ts no-check
const { eventCount } = await app.forget("user-42");
// eventCount === 7 (all events on the stream had their pii column nulled)
```

The call is irreversible. After it returns, the row's `pii` column is `NULL`. Subsequent loads — even by an authorized actor — return `"[SHREDDED]"` for every sensitive field on those events, because the framework can tell the column was wiped versus merely redacted:

```ts no-check
const snap = await app.load(User, {
  stream: "user-42",
  actor: adminActor, // .discloses returns true
});
// snap.event.data.email === "[SHREDDED]"  (data is gone, no auth question)
// snap.event.data.name  === "[SHREDDED]"
// snap.event.data.plan  === "pro"          (non-sensitive untouched)
```

`forget` is idempotent. Calling it twice on the same stream returns `eventCount: 0` on the second call and does not re-emit the lifecycle event. The append-only invariant on `events.data` is preserved — only the separately-isolated PII column is mutated.

The framework's `forget` flow does three things in order: it delegates to the store's `forget_pii(stream)` capability, invalidates the cache entry for the stream (so the next load reflects the wipe), and emits a `forgotten` lifecycle event with `{ stream, at, eventCount }`. The lifecycle event is your hook for compliance bookkeeping:

```ts no-check
app.on("forgotten", async ({ stream, at, eventCount }) => {
  await auditLog.write({
    kind: "pii_forgotten",
    stream,
    at,
    eventCount,
    requestId: currentRequestId(),
  });
  // Cascade to any external read models the framework doesn't reach.
  await searchIndex.deleteByStream(stream);
  await analyticsStore.purgeStream(stream);
});
```

A typical GDPR-erasure recipe looks like this:

```ts no-check
async function handleErasureRequest(userId: string) {
  // 1. Wipe the PII column on the user's event stream.
  const { eventCount } = await app.forget(`user-${userId}`);

  // 2. Cascade to projection tables the framework doesn't own.
  await db.delete(userProfiles).where(eq(userProfiles.id, userId));
  await db.delete(userSessions).where(eq(userSessions.userId, userId));

  // 3. Record the compliance event (the `forgotten` listener above does
  //    this too — pick one source of truth).
  await complianceLog.record({ userId, eventCount, at: new Date() });
}
```

Disk reclamation is adapter-dependent. PostgreSQL's autovacuum reclaims the freed space lazily; SQLite needs a `PRAGMA incremental_vacuum` or `VACUUM` to release pages back to the OS. For strict-deletion jurisdictions, the [production checklist](./production-checklist.md) covers the operator step.

## What the framework does NOT do

The boundaries matter as much as the surface. The framework owns isolation and erasure of the PII column. It does **not**:

- **Ship encryption at rest.** Encryption-at-rest is the operator's database-layer concern (pgcrypto, RDS / Cloud SQL TDE, SQLite SEE, encrypted filesystems). It applies uniformly to `events.data` and `events.pii` because both live in the same row. For an application-layer encryption pattern that complements `sensitive(...)`, see the sibling guide on [PII encryption at rest](./pii-encryption-at-rest.md).
- **Manage keys.** No key derivation, no envelope encryption, no KMS integration. For a key per customer, whose deletion also erases their data in backups, use the adapters' `pii_encryption` with a [`keyId`](./pii-encryption-at-rest.md#a-key-per-customer).
- **Broadcast a sensitive state.** A commit's snapshot is folded over the committing actor's view, so publishing it to a `BroadcastChannel` sends that view to every subscriber. The generated `trpc` and `hono` transports refuse `sse` for a state with sensitive events; a hand-written broadcast must load each subscriber's own view instead.
- **Erase what was never marked sensitive.** `app.forget(stream)` empties the PII column and nothing else. The actor's `id` and `name` stay in each event's metadata, so use an opaque id and a name you may keep. A blocked stream keeps its handler's error text, so don't put personal data in an error message.
- **Cascade `forget` to projections.** `app.forget(stream)` wipes the event store's PII column. Projection tables, search indexes, analytics pipelines, third-party CRMs, and warm caches outside the framework are the operator's responsibility. The `forgotten` lifecycle event is the hook to wire those cascades onto.
- **Keep sensitive values out of stream names.** A stream name can't be forgotten, so `email-ann@x.io` stays in the store after `app.forget`, and Act can't tell what a stream name contains. A stream keyed by a sensitive value uses an HMAC of it, with a key the operator holds: `createHmac("sha256", key).update(value).digest("hex")` from `node:crypto`. A plain hash of a guessable value can be reversed, and changing the key means refilling those streams ([the recipe](https://github.com/rotorsoft/act-root/tree/master/recipes/rules-across-streams/examples/fill-streams.ts)).
- **Cascade `forget` to external systems already delivered.** A webhook fired on `UserRegistered` carrying the plaintext email is now downstream — `forget` cannot recall it. If a receiver needs to participate in erasure, send them a follow-up "forget this user" event rather than expecting the framework to reach across the network.

## Archiving a sensitive state

`app.forget` can't reach what has left the store. An archiver reads with `with_pii: false`, as the [archival recipe](https://github.com/Rotorsoft/act-root/blob/master/recipes/scaling/archival/README.md) does, unless the archive is itself under your retention policy.

## Cache contract on PII-aware states

States whose events declare any `sensitive(...)` field never populate the snapshot cache. The reason is structural: state in a PII-aware reducer chain derives from the **actor-gated event view**, so the cached state would vary by caller. Caching a snapshot produced for an admin actor and serving it to a regular user would leak plaintext past the disclosure predicate, and there's no safe per-caller key that doesn't reintroduce the same problem at the cache layer.

Pure states (no sensitive markers anywhere in their event union) cache normally — the snapshot is purely derived from `events.data` and is identical for every caller. The cache split is transparent: `state.pii_aware` is `true` when the state's events declare any sensitive fields, and the load path consults it on every read.

This is a deliberate performance trade-off rather than a bug. PII-aware states pay the full replay cost on every load; pure states keep the existing fast path. If your hot read path is on a PII-aware state, profile it — a state mostly serving authenticated reads on long streams may benefit from being split into a small sensitive state plus a larger pure projection that the cache can cover.

## Pointers

- `libs/act/src/types/schemas.ts` — `sensitive(zodType)` public marker, which re-exports the sentinels
- `libs/act/src/internal/sensitive.ts` — the marker and the lookup that reads it
- `libs/act/src/types/registry.ts` — `registry.sensitive_fields`
- `libs/act/src/types/schemas.ts` — `sensitive()` and the `REDACTED` / `SHREDDED` sentinels
- `libs/act/src/internal/pii.ts` — `pii_split`, `pii_gate`, `pii_strip`, the transforms the orchestrator calls
- `libs/act/src/builders/state-builder.ts` — `.discloses(predicate)` builder method
- `libs/act/src/builders/act-builder.ts` — three-pass PII wiring (events / states / batch handlers) at build time
- `libs/act/src/act.ts` — `forget(stream)` orchestrator method and `forgotten` lifecycle event
- `libs/act/src/types/action.ts` — `IAct.load` overloads, `LoadTarget`, `Snapshot`
- `libs/act/src/types/ports.ts` — `Store.forget_pii(stream)` and the `Message.pii` field
- `libs/act-tck/src/store-tck.ts` — the `pii_isolation` capability suite every adapter is validated against
- [Architecture → Extension points § Store contract](../architecture/extension-points.md#store-contract) — the `forget_pii` method and `pii_isolation` capability gate
- [PII encryption at rest](./pii-encryption-at-rest.md) — operator-side encryption recipes that complement `sensitive(...)`
