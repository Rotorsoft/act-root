---
paths:
  - "libs/act/src/internal/{correlate,drain,reaction,settle}*.ts"
  - "libs/act/src/act.ts"
  - "libs/act/src/builders/**"
  - "libs/act-pg/src/**"
  - "libs/act-sqlite/src/**"
---

# Reactions: wiring, lanes, retries, blocking

Easy to get subtly wrong. Read the linked doc before editing related code.

- **Cross-process reactions:** call `store(adapter)` before `act()...build()`; late injection silently does nothing (a scoped Act binds `options.scoped.store`). [cross-process-reactions](../../docs/docs/architecture/cross-process-reactions.md)
- **`reactingTo` is auto-injected** inside reaction handlers; pass it only to override. [state-management § Auto-injected `reactingTo`](../../docs/docs/concepts/state-management.md#auto-injected-reactingto)
- **Lanes:** one drain controller per lane, run in parallel; every reaction to one target must agree on its lane; re-laning takes a restart. [configuration § Lanes](../../docs/docs/concepts/configuration.md#lanes)
- **Backoff is a persisted per-stream schedule:** every worker honors it, and a stream blocks after `maxRetries + 1` attempts. [error-handling § Backoff](../../docs/docs/concepts/error-handling.md#backoff)
- **Blocked streams:** `app.unblock` resumes at the watermark; `app.reset` replays everything (on a webhook, every delivery again). A stream whose lease is always lost blocks too: fix `leaseMillis`. [error-handling § Blocked Streams](../../docs/docs/concepts/error-handling.md#blocked-streams)
- **`NonRetryableError`** blocks the stream at once, but never overrides `blockOnError: false`. [error-handling § Non-retryable errors](../../docs/docs/concepts/error-handling.md#non-retryable-errors)
