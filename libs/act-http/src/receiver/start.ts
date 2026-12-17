import type {
  Receiver,
  ReceiverBuilder,
  ReceiverContext,
  ReceiverOptions,
  Validator,
} from "@rotorsoft/act-ops/receiver";
import { Hono } from "hono";
import { track_in_flight } from "../api/in-flight.js";
import type { CheckWebhookOptions } from "./check.js";
import { webhookMiddleware } from "./hono/index.js";

/**
 * Recommended factory for "I want to receive webhooks." Returns a
 * {@link ReceiverBuilder} the operator configures fluently:
 *
 * ```ts
 * import { receiver } from "@rotorsoft/act-http/receiver";
 * import { InMemoryIdempotencyStore } from "@rotorsoft/act-ops/idempotency";
 * import { z } from "zod";
 *
 * const r = receiver({
 *   port: 4001,
 *   store: new InMemoryIdempotencyStore(),
 *   secret: process.env.WEBHOOK_SECRET,
 * })
 *   .on("OrderConfirmed", z.object({
 *     orderId: z.string(),
 *     total: z.number(),
 *   }), async (event, ctx) => {
 *     // event.orderId and event.total are typed
 *     // ctx.key is the deduplicated Idempotency-Key
 *     await process_order(event.orderId, event.total);
 *   })
 *   .build();
 *
 * await r.listen();
 * ```
 *
 * Matches Act's builder pattern: `receiver(...)` is the factory,
 * `.on()` registers handlers fluently, `.build()` finalizes and
 * produces an immutable {@link Receiver} — at which point the type
 * loses `.on()` and gains the runtime methods (`listen` / `close` /
 * `fetch`). The lifecycle phases are split at the type level.
 *
 * Internally uses Hono for routing — the universal-runtime choice
 * that gives one code path coverage across Node, AWS Lambda,
 * Cloudflare Workers, Vercel Edge, Bun, and Deno. For operators
 * with an existing tRPC / Express / Fastify / Hono app who need to
 * compose the receiver with their own middleware stack, the
 * lower-level `webhookMiddleware` from
 * `@rotorsoft/act-http/receiver/<framework>` is the escape hatch.
 *
 * `@hono/node-server` is imported lazily inside `.listen()` so
 * Lambda / edge consumers (who never call `.listen()`) don't need
 * it installed.
 */
export function receiver(
  options: ReceiverOptions & Pick<CheckWebhookOptions, "maxBodyBytes">
): ReceiverBuilder {
  const app = new Hono<{
    Variables: { idempotency: { key: string; deduped: boolean } };
  }>();

  // Keys whose winning delivery is still running in this receiver. A
  // duplicate that loses the claim is either behind a committed success
  // (safe to answer 204, "stop retrying") or behind an attempt whose
  // outcome is still unknown. In the second case a 204 would end the
  // sender's retries, and if the original then fails and releases, the
  // delivery is lost. The store can't tell the two apart, so the receiver
  // remembers which claims it won and hasn't finalized yet.
  const tracker = track_in_flight(options.store);
  const middleware = webhookMiddleware({
    store: tracker.store,
    secret: options.secret,
    maxBodyBytes: options.maxBodyBytes,
  });

  let built = false;

  const builder: ReceiverBuilder = {
    on<T>(
      name: string,
      schema: Validator<T>,
      handler: (event: T, ctx: ReceiverContext) => Promise<void>
    ): ReceiverBuilder {
      if (built) {
        throw new Error(
          `Cannot register handler "${name}" after .build() — handlers are frozen once the receiver is built.`
        );
      }

      app.post(`/${name}`, middleware, async (c) => {
        let validated: T;
        try {
          const body = await c.req.json();
          validated = schema.parse(body);
        } catch (err) {
          return c.json(
            {
              error: "validation-failed",
              detail: (err as Error).message,
            },
            422
          );
        }

        const idem = c.get("idempotency");
        if (idem.deduped && tracker.in_flight(idem.key)) {
          // The original is still running and may yet fail. Ask the
          // sender to come back instead of telling it to stop: a 5xx is
          // retryable by every sender, including Act's webhook reaction.
          c.header("Retry-After", "1");
          return c.json({ error: "in-flight" }, 503);
        }
        if (!idem.deduped) {
          try {
            await handler(validated, { key: idem.key });
          } catch (err) {
            // Transient failure: release the tentative claim so the
            // sender's retry re-processes instead of being deduped
            // into a silent success and permanently lost. Finalize through
            // the context's `settled`-guarded finalizer, NOT the raw store —
            // the `webhookMiddleware` this route mounts auto-finalizes after
            // `next()` too, and hitting the raw store here double-fires (a
            // stale second `release` can delete a concurrent retry's live
            // claim, breaking exactly-once). The guard collapses both into
            // one store call.
            await idem.release();
            return c.json(
              {
                error: "handler-failed",
                detail: (err as Error).message,
              },
              500
            );
          }
          // Success: promote the tentative claim to a durable record so every
          // later retry of this key dedups — again via the guarded finalizer,
          // not the raw store.
          await idem.commit();
        }

        return c.body(null, 204);
      });

      return builder;
    },

    build(): Receiver {
      built = true;

      // `any`: server lifecycle handle from @hono/node-server
      let server: any | undefined;
      // The listen in progress, if any. `server` is only assigned after the
      // lazy import resolves, so without this a `close()` issued while
      // `listen()` is still pending would see no server, return, and leave
      // the port bound once the import finished; a second `listen()` would
      // also start a second server.
      let starting: Promise<void> | undefined;

      return {
        listen(): Promise<void> {
          starting ??= (async () => {
            const { serve } = await import("@hono/node-server");
            const launched = serve({ fetch: app.fetch, port: options.port });
            server = launched;
            try {
              // A server that can't bind (EADDRINUSE, EACCES) emits `error`
              // and never `listening`: reject with it instead of hanging, so
              // the caller sees the failure and `close()` isn't left waiting
              // on a start that never finishes.
              await new Promise<void>((resolve, reject) => {
                launched.once("listening", () => resolve());
                launched.once("error", reject);
              });
            } catch (error) {
              server = undefined;
              starting = undefined;
              throw error;
            }
          })();
          return starting;
        },

        async close(): Promise<void> {
          if (starting) {
            const pending = starting;
            starting = undefined;
            // A start that failed has nothing to close.
            await pending.catch(() => {});
          }
          if (!server) return;
          const s = server;
          server = undefined;
          await new Promise<void>((resolve) => s.close(() => resolve()));
        },

        async fetch(request: Request): Promise<Response> {
          return app.fetch(request);
        },
      };
    },
  };

  return builder;
}
