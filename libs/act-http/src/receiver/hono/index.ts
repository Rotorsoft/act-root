/**
 * @packageDocumentation
 * @module act-http/receiver/hono
 *
 * Hono adapter for the receiver-side webhook check.
 *
 * Usage:
 *
 * ```ts
 * import { Hono } from "hono";
 * import { webhookMiddleware } from "@rotorsoft/act-http/receiver/hono";
 * import { InMemoryIdempotencyStore } from "@rotorsoft/act-ops/idempotency";
 *
 * const app = new Hono();
 * const dedup = new InMemoryIdempotencyStore();
 *
 * app.post(
 *   "/webhooks/orders",
 *   webhookMiddleware({ store: dedup, secret: process.env.WEBHOOK_SECRET }),
 *   async (c) => {
 *     const idem = c.get("idempotency") as { key: string; deduped: boolean };
 *     if (idem.deduped) return c.json({ status: "dedup-skipped", key: idem.key });
 *     // ... process the inbound event ...
 *     return c.json({ status: "processed", key: idem.key });
 *   }
 * );
 * ```
 *
 * On failure: returns `c.json({ error: <reason> }, status)` directly
 * (Hono short-circuits when middleware returns a Response). On
 * success: stashes `c.set("idempotency", { key, deduped })` and
 * continues with `await next()`.
 *
 * **Two-phase dedup**: the claim `checkWebhook` makes is *tentative*.
 * Because Hono middleware wraps the downstream chain, this adapter
 * finalizes the claim automatically after `await next()`: a downstream
 * 2xx/3xx **commits** the key (later retries dedup); any **4xx or 5xx**
 * (or a thrown handler) **releases** it, so the sender's corrected retry
 * re-processes instead of being silently dropped. Fail-safe is
 * toward reprocessing: releasing a deterministic 4xx costs bounded
 * re-delivery, while committing it would lose a delivery the handler
 * never accepted (the shipped `receiver()` returns 422 on a schema
 * mismatch, where the handler never runs). Operators who need explicit
 * control can still call `c.get("idempotency").commit()` / `.release()`.
 *
 * **Raw body**: the middleware reads the body itself, up to
 * `maxBodyBytes` (1 MiB by default), before any check runs. A larger
 * body, by `Content-Length` or counted as it streams, is refused with
 * `413 { error: "body-too-large" }` without reading the rest.
 */
import type { ReceiverOptions } from "@rotorsoft/act-ops/receiver";
import type { Context, MiddlewareHandler, Next } from "hono";
import { bodyLimit } from "hono/body-limit";
import { type CheckWebhookOptions, checkWebhook } from "../check.js";
import { make_idempotency } from "../finalize.js";
import { MaxBodyBytesSchema, ReceiverOptionsSchema } from "../options.js";

/**
 * Variables this middleware contributes to the Hono context. The
 * generic on the returned {@link MiddlewareHandler} threads it
 * through so route handlers downstream of `app.post(..., webhookMiddleware(...), handler)`
 * see `c.get("idempotency")` typed without a manual cast.
 *
 * `commit` / `release` finalize the tentative claim — call one after
 * the handler resolves its outcome. This adapter also finalizes
 * automatically based on the response status, so explicit calls are
 * only needed when the auto-detection doesn't fit.
 */
export type WebhookVariables = {
  idempotency: {
    key: string;
    deduped: boolean;
    commit: () => void | Promise<void>;
    release: () => void | Promise<void>;
  };
};

const HonoOptionsSchema = ReceiverOptionsSchema.extend({
  maxBodyBytes: MaxBodyBytesSchema,
});

/**
 * Build a Hono middleware that verifies the request signature (when
 * `secret` is set), enforces `Idempotency-Key`, and claims the key
 * on the configured store. See the module-level docs for usage.
 *
 * `maxBodyBytes` is the largest body it reads, 1 MiB by default. The
 * other adapters take a body their framework already parsed, under the
 * framework's own limit; this one reads the body itself.
 */
export function webhookMiddleware(
  options: CheckWebhookOptions & Pick<ReceiverOptions, "maxBodyBytes">
): MiddlewareHandler<{ Variables: WebhookVariables }> {
  const { maxBodyBytes } = HonoOptionsSchema.parse(options);
  const limit = bodyLimit({
    maxSize: maxBodyBytes,
    onError: (c) => c.json({ error: "body-too-large" }, 413),
  });
  return (c, next) =>
    limit(c, async () => {
      const refused = await check(c, next);
      if (refused) c.res = refused;
    });

  async function check(
    c: Context<{ Variables: WebhookVariables }>,
    next: Next
  ) {
    const headers = headers_bag(c.req.raw.headers);
    const rawBody = await c.req.text();
    const result = await checkWebhook(headers, rawBody, options);
    if (!result.ok) {
      return c.json({ error: result.reason }, result.status);
    }
    const idempotency = make_idempotency(options.store, result);
    c.set("idempotency", idempotency);
    try {
      await next();
    } catch (err) {
      await idempotency.release();
      throw err;
    }
    // Commit only a genuine success (2xx/3xx); release on any 4xx/5xx so a
    // failed delivery's corrected same-key retry re-processes instead of being
    // deduped into a silent success.
    if (c.res.status >= 400) await idempotency.release();
    else await idempotency.commit();
  }
}

function headers_bag(
  headers: Headers
): Record<string, string | string[] | undefined> {
  const out: Record<string, string | string[] | undefined> = {};
  headers.forEach((value, key) => {
    out[key] = value;
  });
  return out;
}
