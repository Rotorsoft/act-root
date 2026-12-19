/** What an app sees once a tenant's encryption key is deleted. */
import { randomBytes } from "node:crypto";
import { act, SHREDDED, sensitive, state } from "@rotorsoft/act";
import { sandbox } from "@rotorsoft/act/test";
import { z } from "zod";
import { SqliteStore } from "../src/index.js";

const User = state({ User: z.object({ email: z.string(), plan: z.string() }) })
  .init(() => ({ email: "", plan: "" }))
  .emits({
    Registered: z.object({ email: sensitive(z.string()), plan: z.string() }),
  })
  .patch({ Registered: ({ data }) => data })
  .on({ register: z.object({ email: z.string(), plan: z.string() }) })
  .emit("Registered")
  .discloses(() => true)
  .build();

describe("deleting a tenant's encryption key", () => {
  it("shreds that tenant's sensitive fields and nobody else's", async () => {
    const keys = new Map([
      ["acme", randomBytes(32)],
      ["zeta", randomBytes(32)],
    ]);
    const ctx = await sandbox(act().withState(User), {
      store: () =>
        new SqliteStore({
          url: "file::memory:",
          pii_encryption: {
            algorithm: "aes-256-gcm",
            keyId: (stream) => stream.split(":")[0],
            keyProvider: (id) => keys.get(id),
            keyTtlMs: 0,
          },
        }),
    });
    try {
      const { app } = ctx;
      const actor = { id: "a", name: "a" };
      for (const tenant of ["acme", "zeta"])
        await app.do(
          "register",
          { stream: `${tenant}:1`, actor },
          { email: `${tenant}@x.io`, plan: "pro" }
        );
      keys.delete("acme");
      const load = async (stream: string) =>
        (await app.load(User, { stream, actor })).state;
      expect(await load("acme:1")).toEqual({ email: SHREDDED, plan: "pro" });
      expect(await load("zeta:1")).toEqual({
        email: "zeta@x.io",
        plan: "pro",
      });
    } finally {
      await ctx.dispose();
    }
  });
});
