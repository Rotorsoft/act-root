import { z } from "zod";

// A NaN or infinite bound makes both window checks false, so a replay of
// any age would pass.
export const MaxAgeSecondsSchema = z.number().min(0).default(300);

// The body is read before the signature is checked, so without a bound
// one unsigned request can stream until the process runs out of memory.
// 1 MiB is Fastify's default body limit.
export const MaxBodyBytesSchema = z
  .number()
  .int()
  .positive()
  .default(1024 * 1024);

// An empty secret would verify against the empty key, while the webhook
// sender reads it as "unsigned", so the two sides would disagree.
export const ReceiverOptionsSchema = z.object({
  secret: z.string().min(1).optional(),
  verify: z.object({ maxAgeSeconds: MaxAgeSecondsSchema }).optional(),
  maxBodyBytes: MaxBodyBytesSchema,
});
