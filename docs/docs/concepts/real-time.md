---
id: real-time
title: Real-Time with SSE
---

import Scene from "@site/src/components/Scene";
import ssePatches from "@site/src/scenes/sse-patches";

# Real-Time with act-http/sse

`@rotorsoft/act-http/sse` broadcasts incremental state updates over Server-Sent Events. Each event-sourced commit emits a *domain patch* (a partial state update); the broadcast layer forwards those patches keyed by event version, so subscribers can apply them to their cached state without ever refetching.

> SSE is one of two HTTP-shaped integration paths. For the outbound side — webhooks, downstream services, message buses — see [External integration patterns](../guides/external-integration.md). The two are independent; an app can run both.

```bash
npm install @rotorsoft/act-http
```

> **Coming from `@rotorsoft/act-sse`?** Import from `@rotorsoft/act-http/sse` instead; the four methods it renamed and that package's status are in the [deprecation policy](https://github.com/Rotorsoft/act-root/blob/master/STABILITY.md#deprecation-policy).


### Clearing a field

A reducer clears a field by patching it away, and `@rotorsoft/act-patch` accepts either spelling:

```ts no-check
.patch({ Cleared: () => ({ result: 0, left: undefined, operator: undefined }) })
```

Both `undefined` and `null` mean *delete this key*. On the wire only `null` survives — `JSON.stringify` drops `undefined`-valued keys, and every SSE transport serializes frames as JSON. The broadcast layer normalizes `undefined` to `null` when it builds a frame ([#1471](https://github.com/Rotorsoft/act-root/issues/1471)), so both spellings behave identically for live subscribers and you can keep writing whichever reads better.

Inside a list there is nothing to delete, because a patch replaces the whole list. An optional field left out of an item (`{ sku, note: undefined }`) stays out, live and on reconnect.

The normalization applies to the frame only. Server-side cached state is produced by `apply_patch`, which handles `undefined` natively, so a reconnecting client's reseed has the key absent rather than set to `null`.

If you build a transport of your own over these patches, do the same normalization — a patch that crosses a JSON boundary must encode deletes as `null`, outside lists.

## See it running

The multi-transport calculator demo wires SSE end-to-end next to tRPC, Hono REST, and OpenAPI:

- `packages/server/src/api.ts` — publishes every commit to a `BroadcastChannel` with `sse.publish`, and generates the typed `subscribe.Calculator` tRPC subscription and the `GET /api/sse/Calculator?stream=<id>` endpoint with `trpc(app, { sse })` and `hono(app, { sse })`.
- `packages/client/src/Calculator.tsx` — subscribes through `trpc.subscribe.Calculator.useSubscription`, whose frames are typed from the server's router, applies each patch with `applyPatchMessage`, resubscribes on `behind` for a fresh state, and renders it live under the keypad.

Run `pnpm dev:http` from the repo root and press keys at [http://localhost:3000](http://localhost:3000) — the live panel updates on every commit without refetching, from either transport or another browser tab.

## Architecture

<Scene scene={ssePatches} />

## The version contract

`_v` on every state object is always `snap.version` — the event store's monotonic stream version at the head of the stream. There is no separate counter, no clock-based ordering. The event store is the single source of truth for ordering; the broadcast layer is just a fan-out.

A state with [`.snap`](state-management.md#snapshots) takes one more version than its events when a snapshot fires: the snapshot event is the stream's head, so `snap.version` is one past `snap.event.version`. Publish that version as an empty patch, so every version reaches the client. Otherwise the next commit starts one past where the client is, and every live client reads it as **behind** and refetches.

## Server-side

### BroadcastChannel

Manages per-stream subscriber sets and an LRU state cache for reconnects:

```typescript no-check
import { BroadcastChannel } from "@rotorsoft/act-http/sse";
import type { BroadcastState, PatchMessage } from "@rotorsoft/act-http/sse";

type AppState = BroadcastState & {
  // your domain state fields
  name: string;
  status: string;
};

const broadcast = new BroadcastChannel<AppState>({
  cacheSize: 50, // LRU entries; default 50, at least 1
  // Called when a subscriber callback throws. The frame still reaches every
  // other subscriber and the publish still returns — a bad consumer must not
  // break the publisher. Defaults to console.error.
  onSubscriberError: (error, streamId) => metrics.sseSubscriberError.inc(),
  // Called when overlay-contributed state is lost — overlay() finding no
  // cached baseline, or the LRU evicting an entry that carried overlay keys.
  // Live subscribers get a `_resync` frame so they refetch; a steady stream
  // of these means cacheSize is too small for the working set. A throw is
  // caught and routed to onSubscriberError. Defaults to a no-op.
  onOverlayMiss: (streamId) => metrics.sseOverlayMiss.inc(),
});
```

:::note
The snake_case member names these classes originally shipped with (`publish_overlay`, `get_state`, `get_subscriber_count`, `cache_size`, `get_online`, `is_online`) are gone in 2.0; the [migration guide](../guides/migrating-to-2.x.md) lists their replacements.
:::

:::caution[A restart close]
`close({ restart: true })` starts a stream's versions over, and a client ahead of them would read every patch as `stale`. Tell clients to refetch, and publish the seed, or a client that has only the SSE stream has no state to come back to. A windowed prune keeps its versions, so skip it:

```typescript no-check
app.on("closed", ({ truncated }) => {
  for (const [stream, { before, committed }] of truncated) {
    if (before) continue;
    broadcast.resync(stream);
    if (committed.name === SNAP_EVENT)
      broadcast.publish(stream, { ...committed.data, _v: committed.version });
  }
});
```
:::

:::caution[A restore into the app's own store]
`app.restore(source)` replaces the log and clears the app's cache, but the channel is a cache of its own: it keeps the replaced log's states and versions, so a reconnect gets the old state and a live client ahead of the restored versions reads every patch as `stale`. A restore emits no event, so resync the channel's streams where you call it:

```typescript no-check
await app.restore(backup);
// Copy first: resync forgets each stream it tells to refetch.
for (const [stream] of [...broadcast.cache.entries()]) broadcast.resync(stream);
```
:::

### Broadcasting a commit

Let the framework publish. With the generated transports, `sse: { channel, publish: true }` publishes every commit; without them, `publishCommits(app, channel)` from `@rotorsoft/act-http/sse` does the same and returns a function that stops it. Both listen to `committed`, which fires once per stream a commit appended to (the streams an action [`.loads`](state-management.md#rules-across-streams-loads) included), and send, for each stream:

- the new state, with `_v` set to the stream's head version;
- one domain patch per emitted event, in commit order;
- an empty patch when a `.snap` took the next version, so a live client doesn't read the next commit as a gap.

Write your own `committed` listener only when the broadcast view carries computed fields, or to publish only some streams; [Real-time recipes § 5](../guides/real-time-recipes.md#5-only-one-stream-or-a-few) shows one that builds the same state and patches.

`publish()` writes the new state to the LRU cache (so reconnects can read it) and pushes a `PatchMessage<AppState>` to subscribers. The keys of the message are absolute event versions (`baseV + 1`, `baseV + 2`, …), so subscribers can apply them directly to their cached state without computing offsets.

### Overlays (non-event state changes)

Some state changes don't have a corresponding event — typically presence ("alice is online") or computed-field refreshes. Use `overlay()`:

```typescript no-check
broadcast.overlay(streamId, {
  onlineUsers: presence.online(streamId),
});
```

This applies the overlay to the cached state, leaves `_v` unchanged, and emits a single-key patch message at the cached version, tagged with an `_overlay: true` marker. The marker is what lets a live, caught-up client apply it: without it, a same-version message is indistinguishable from a stale patch the client already has, so `applyPatchMessage` would drop it. With it, `applyPatchMessage` merges the overlay on top of the client's current state (keeping `_v`), so presence reaches already-connected viewers, not just reconnecting ones.

### Presence

Overlay data survives the next commit: `publish()` carries overlay-contributed keys onto the new cached state unless the domain state speaks to them ([#1473](https://github.com/Rotorsoft/act-root/issues/1473)), so a reconnecting client reseeds with the same presence a live client is holding. A domain state that sets or drops one of those keys still wins — the store is authoritative for its own fields.

That carry lives in the LRU cache, so it lasts as long as the entry does. If the stream ages out of the cache the overlay data is genuinely gone, and the server says so rather than letting it vanish quietly: evicting an entry that carried overlay keys sends the stream's live subscribers a resync, so they refetch instead of showing presence the server has forgotten ([#1648](https://github.com/Rotorsoft/act-root/issues/1648)), and then fires `onOverlayMiss`. A steady trickle of those means `cacheSize` is too small for the working set.

The resync goes first, and the hook is wrapped: a throwing `onOverlayMiss` is caught and handed to `onSubscriberError` ([#1674](https://github.com/Rotorsoft/act-root/issues/1674)). That ordering matters because eviction runs inside `publish()`, for a stream other than the one being published — an escaping throw would cost the evicted stream its recovery frame and the publishing stream the frame for a version already written to the cache. The publisher's clients would self-heal on the next commit; the evicted stream's clients never would.

`online()` returns a `Set`, which `JSON.stringify` encodes as `{}` — so the broadcast layer converts a `Set` to an array before it reaches the cache or the wire ([#1472](https://github.com/Rotorsoft/act-root/issues/1472), completed for `publish()` in [#1646](https://github.com/Rotorsoft/act-root/issues/1646)). Clients receive `["alice", "bob"]`, and a reconnecting client's reseed matches what a live one holds. The two paths run the same normalization; the one thing the cache deliberately does not adopt is the wire's delete encoding, since a reseed must show a cleared key as absent rather than `null`. A `Map` is left alone: unlike a `Set` it has no unambiguous JSON encoding, so pass one already shaped the way you want it sent.

`PresenceTracker` is a ref-counted online-status tracker designed for multi-tab clients (each tab opens its own SSE; `add` / `remove` maintain a per-identity counter):

```typescript no-check
import { PresenceTracker } from "@rotorsoft/act-http/sse";

const presence = new PresenceTracker();

// On SSE connect
presence.add(streamId, identityId);

// On SSE disconnect
presence.remove(streamId, identityId);

// Query
presence.online(streamId); // Set<string>
presence.isOnline(streamId, identityId); // boolean
```

### If you use the generated transports

You may not need to write a subscription handler at all. Both `trpc(app, { sse })` and `hono(app, { sse })` from `@rotorsoft/act-http` accept an `sse: { channel: broadcast }` option that walks the registry and emits one subscription — or one streaming `GET /api/sse/<stateName>?stream=<id>` endpoint — per registered state, all reading from your `BroadcastChannel`. Pass `publish: true` and the generator publishes every commit to the channel too. Overlays (presence) survive a publish, so they don't need it off; leave it off to publish yourself only when the broadcast view carries computed fields. The generator owns subscription, accounting, cleanup, and the wire format. A served state whose events declare `sensitive(...)` fields is refused at build (leave its actions out with `actions`): a commit's snapshot is the committing actor's view, and the channel would send it to every subscriber. See [Auto-generated API surfaces § Real-time subscriptions](../guides/auto-generated-api.md#real-time-subscriptions), and the runnable demo in `packages/server` + `packages/client` (`pnpm dev:http` from the repo root). [Real-time recipes](../guides/real-time-recipes.md) walks through the options by screen.

The section below is the custom-server path, for hosts the generators don't cover. It runs the generators' own loop, `runSseSubscription` from `@rotorsoft/act-http/api`, which queues every patch up to `maxPending` and swaps an overflow for one `_resync`, so no version is skipped silently.

### tRPC subscription (custom server)

`act-http/sse` doesn't dictate the wire format; your tRPC handler decides. `runSseSubscription` yields `{ kind: "state", data }` once with the cached state, when the channel has one (it has no app to load from, so query the state yourself when no `state` frame comes), then `{ kind: "patch", data }` for every message the channel publishes, and ends when the signal aborts:

```typescript no-check
import { runSseSubscription } from "@rotorsoft/act-http/api";

export const onStateChange = publicProcedure
  .input(z.object({ streamId: z.string(), identityId: z.string().optional() }))
  .subscription(async function* ({ input, signal }) {
    const { streamId, identityId } = input;
    if (identityId) presence.add(streamId, identityId);
    try {
      yield* runSseSubscription(broadcast, streamId, undefined, signal);
    } finally {
      if (identityId) presence.remove(streamId, identityId);
    }
  });
```

The channel serves everybody, and this handler asks nobody. If tenants share your app, check that the stream is the caller's before you subscribe. The generated transports do it for you, for an actor with a [`tenant`](../guides/auto-generated-api.md#the-actors-tenant).

## Client-side

### applyPatchMessage

:::note Safe to import from a browser
The `sse` subpath's client half — `applyPatchMessage`, `patch`, and the wire types — depends only on `@rotorsoft/act-patch`, which has no dependencies of its own. The server half (`BroadcastChannel`) never imports the framework either; its default `onSubscriberError` logs to the console, so pass your logger there. That keeps Node APIs such as `AsyncLocalStorage` out of a client bundle. CI enforces this with `pnpm check:browser-safe`, which walks the built subpath's imports, dynamic `import()` included, and fails on any Node builtin.
:::


```typescript no-check
import { applyPatchMessage } from "@rotorsoft/act-http/sse";

onData: (frame) => {
  if (frame.kind === "state") {
    utils.getState.setData({ streamId }, frame.data);
    return;
  }
  const cached = utils.getState.getData({ streamId });
  const result = applyPatchMessage(frame.data, cached);

  if (result.ok) {
    utils.getState.setData({ streamId }, result.state);
  } else if (result.reason === "behind") {
    utils.getState.invalidate({ streamId }); // missed versions — refetch
  }
  // "stale" → no-op; the cache is already past these versions
};
```

`applyPatchMessage(msg, cached)` returns `{ ok: true, state } | { ok: false, reason: "stale" | "behind" }`:

- **Contiguous** — `min(msg.keys)` is exactly `cachedV + 1`. Apply patches in version order via the deep-merge from `@rotorsoft/act-patch`; final `_v` = `max(msg.keys)`. A **fresh client with no baseline** resumes from `cachedV = -1`, so the genesis patch (version `0`, the first event of any stream) is contiguous and folds onto init state — a first patch at version ≥ 1 is instead **behind**, since it can't be built from init alone.
- **Overlay** — the message carries `_overlay: true` (from `overlay()`) and its version equals `cachedV`. Merge it on top of the cached state, leaving `_v` unchanged. This is how presence and computed-field refreshes reach a caught-up client; an ordinary same-version message (no marker) stays **stale**.
- **Stale** — `max(msg.keys) <= cachedV` for a client that **has** a baseline (and not a current-version overlay). The client is already ahead (e.g., a mutation response landed before the SSE patch arrived). No-op. A fresh client is never stale.
- **Behind** — `min(msg.keys) > cachedV + 1`. The client missed versions and must resync via a full refetch.

## Key rules

1. **`_v` is `snap.version`** — the event store's stream version is the single source of truth. Never invent a version, and publish a snapshot's version as an empty patch.
2. **One broadcast function** — every code path that calls `app.do()` should funnel through the same publish helper. Multiple publish sites with different state shapes is how double-apply bugs start.
3. **Broadcast from snapshots, not projections** — projections are eventually consistent and may lag. Broadcast from the snapshots returned by `app.do()`.
4. **Presence is an overlay, not an event** — use `overlay()` so connect/disconnect doesn't pollute the event log.

## The double-apply bug

If a projection falls back to the broadcast cache on a miss, it reads state that already has event patches applied. Re-applying those same patches corrupts counters and indices.

```typescript no-check
// BUG — broadcast cache holds post-event snapshots
let state = projCache.get(id) ?? broadcast.state(id); // ← already patched!
mutator(state); // patches applied a second time

// FIX — fall back to durable storage only
let state = projCache.get(id) ?? (await db.select(id)) ?? defaultState();
mutator(state);
```

The broadcast cache exists for *reconnect seeding* and for `overlay()`'s read-modify-write. Everything else should go through the database.
