# RFC 2827: the store owns the subscription row

- **Issue:** #2827
- **Author:** Rotorsoft
- **Created:** 2026-12-16

## Motivation

`CorrelateCycle` carried an in-process copy of each target's priority and lane: a bounded LRU for dynamic targets (`maxSubscribedStreams`), a separate map for static ones, `upgraded` and `missed` flags per scanned target, a `_recall` pass that re-read a row after an eviction or a restart, and a `forget_subscribed` hook the close cycle called. The store's `subscribe` already keeps the priority max, lets a subscribe at or above it set the lane, and skips rows that would not change. The record was a cache of the row, and the row was the truth.

The record existed to hold one case: two dynamic resolvers naming different lanes for one target at equal priority. The store's rule lets the later one write the lane, so correlate remembered what each target carried and re-sent that instead, reading the row back whenever it had forgotten one. That is a misconfiguration (the static equivalent throws at build) held in place by ~120 lines of state, which two debug waves found bugs in.

## Public surface added

None. `SubscribeInput` and every adapter are unchanged.

Removed: `ActOptions.maxSubscribedStreams` and `DEFAULT_MAX_SUBSCRIBED_STREAMS` (on `@rotorsoft/act` and `@rotorsoft/act/types`). There is nothing left for them to bound.

## Alternatives considered

- **Do nothing.** The record cost a row read per forgotten target in every multi-lane app, to answer a question the store answers in one predicate.
- **A `declared` flag on `SubscribeInput`.** Init would set it, so only a declaration could re-lane at equal priority and a resolver never could. It works, and was built first, but it adds a field to the port and a second rule to every adapter in order to protect a misconfigured pair of resolvers, which the within-scan report already names. One rule for every caller is simpler and reads the same for static and dynamic targets: the highest priority owns the lane, equal priority writes it, so a restart re-lanes anything whose declaration or resolver changed.
- **A separate `declare` port method.** Two code paths in every adapter for one bit of difference.
- **Keep a static-only record.** The build-time list would pin a static target's row against a dynamic resolution at a higher priority. That contradicts the documented max rule, which holds between two static reactions; it now holds between a static and a dynamic one too.
- **Deprecate `maxSubscribedStreams` instead of removing it.** The framework is new and has few users; an accepted-and-ignored option is a shim with nothing behind it.

## Stability / charter impact

No port or type is added. `ActOptions.maxSubscribedStreams` and `DEFAULT_MAX_SUBSCRIBED_STREAMS` are removed: `build()` refuses unknown keys, so an app still passing the option fails at build, and the fix is to delete that line. It ships in a minor by the maintainer's decision: the framework is new, has few users, and a major release for a one-line deletion would cost more than it protects.

Behavior that changes without a type change:

- Two dynamic resolutions disagreeing on a target's lane at equal priority: within one scan the first still wins and the conflict is logged; across scans the row now follows the latest, silently, where it used to keep the first and log.
- A dynamic resolution at a higher priority onto a static target now raises the row, as the max rule says; it used to be dropped.
- A dynamic target whose first resolution lands outside its own fetch window gets no row until something marks it. Unmarked rows were never claimable, so delivery is unchanged; `CorrelatePass.subscribed` and stream listings no longer show it early.

## Open questions

None.
