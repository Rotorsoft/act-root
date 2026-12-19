/** What `app.forget` leaves behind: only fields marked sensitive are erased. */
import { z } from "zod";
import { act, NonRetryableError, sensitive, state } from "../src/index.js";
import { sandbox } from "../src/test/index.js";

const User = state({ User: z.object({ email: z.string() }) })
  .init(() => ({ email: "" }))
  .emits({ Registered: z.object({ email: sensitive(z.string()) }) })
  .patch({ Registered: ({ data }) => data })
  .on({ register: z.object({ email: z.string() }) })
  .emit((a) => ["Registered", a])
  .build();

describe("app.forget", () => {
  it("leaves the actor and a blocked stream's error text", async () => {
    const ctx = await sandbox(
      act()
        .withState(User)
        .on("Registered")
        .do(async function welcome() {
          throw new NonRetryableError("no mailbox for ann@x.io");
        })
        .to("mailer"),
      { actOptions: { autoSettle: false } }
    );
    try {
      const { app } = ctx;
      const actor = { id: "u1", name: "Ann" };
      await app.do("register", { stream: "u1", actor }, { email: "ann@x.io" });
      await app.correlate();
      await app.drain();

      expect((await app.forget("u1")).eventCount).toBe(1);

      const actors: unknown[] = [];
      await app.query({ stream: "u1" }, (e) =>
        actors.push(e.meta.causation.action?.actor)
      );
      expect(actors).toEqual([actor]);
      const [blocked] = await app.blocked_streams();
      expect(blocked.error).toContain("ann@x.io");
    } finally {
      await ctx.dispose();
    }
  });
});
