# RFC 2827: a declared subscribe

- **Issue:** #2827
- **Author:** Rotorsoft
- **Created:** 2026-12-16

## Motivation

`CorrelateCycle` carried an in-process copy of each target's priority and lane: a bounded LRU for dynamic targets (`maxSubscribedStreams`), a separate map for static ones, `upgraded` and `missed` flags per scanned target, a `_recall` pass that re-read a row after an eviction or a restart, and a `forget_subscribed` hook the close cycle called. The store's `subscribe` already applies the max-priority rule and skips rows that would not change, so the record was a cache of the row, and the row was the truth.

The record existed because one store rule served two callers that need opposite behavior at equal priority. A declared target (`.to({ target, lane })`) re-subscribed at init after a deploy changed its lane must write the new lane at equal priority: that is how a restart re-lanes ([configuration § Re-laning at restart](../docs/docs/concepts/configuration.md#re-laning-at-restart)). A dynamic resolution on the scan path at equal priority with a different lane is a misconfiguration: it is reported and the stored lane kept (#1599, #1582). The store could not tell the two apart, so correlate remembered what each target carried and re-sent the stored values on the scan path, which meant it had to read the row back whenever it had forgotten one.

## Public surface added

- **Public types** — one optional field on `SubscribeInput` (`@rotorsoft/act/types`):

  ```ts
  readonly declared?: boolean;
  ```

  Set by the orchestrator for a target declared in code. A declared subscribe writes `lane` at or above the stored priority, so a restart re-lanes it. An undeclared one (a dynamic resolution) writes `lane` only on insert or strictly above the stored priority: a resolver's opinion never moves a live stream at equal priority. The priority merge (`max`) and the work mark are unchanged by the flag.

- **Deprecations** — `ActOptions.maxSubscribedStreams` and `DEFAULT_MAX_SUBSCRIBED_STREAMS` stay accepted and are ignored, marked `@deprecated`, removed in 3.0.

No new export, builder method, port method or lifecycle event.

## Alternatives considered

- **Do nothing.** The record was ~120 lines of state with three report-once messages and a row read per forgotten target in every multi-lane app, all to answer a question the store could answer in one predicate. Two debug waves found bugs in it (#1582, #1599).
- **A separate `declare` port method.** Init would call it and the scan path `subscribe`. A new required method breaks every adapter; an optional one leaves two code paths to keep in step. A flag on the row is additive and an adapter that ignores it keeps today's `>=` rule, which still works.
- **Make equal priority never re-lane, and move re-laning to an operator call.** This breaks the documented "edit the lane and restart" workflow and gives every deploy a migration step.
- **Keep a static-only record.** Static targets are a bounded, build-time list the cycle already holds (`static_targets`), so a resolution onto one still carries the declared priority and lane. That is configuration, not a copy of a row, and it never goes missing. The dynamic record is what goes.

## Stability / charter impact

Adapter contracts (`Store`) and public types. **Additive**: a new optional field on an input record. An adapter that does not read `declared` applies the old rule (a subscribe at or above the stored priority sets the lane) and keeps passing every TCK case but the one that pins the undeclared equal-priority rule; the TCK's "lanes" block states which. All three in-tree adapters honor the flag in this change, and the differential TCK drives declared and undeclared re-subscribes through all of them.

Behavior that changes without a type change: a dynamic resolution that disagrees with a target's lane at equal priority across two scans is no longer reported (the store keeps the lane, silently). Within one scan it still is. `maxSubscribedStreams` no longer bounds anything.

## Open questions

None.
