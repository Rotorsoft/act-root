/** Which streams a dynamic target reads when several of them resolve to it. */
import { z } from "zod";
import { act, state } from "../src/index.js";
import { sandbox } from "../src/test/index.js";

const Item = state({ Item: z.object({ n: z.number() }) })
  .init(() => ({ n: 0 }))
  .emits({ Added: z.object({ n: z.number() }) })
  .patch({ Added: ({ data }) => data })
  .on({ add: z.object({ n: z.number() }) })
  .emit((a) => ["Added", a])
  .build();

const actor = { id: "a", name: "a" };

describe("a dynamic target shared by several streams", () => {
  const delivered = async (source?: string) => {
    const seen: string[] = [];
    const ctx = await sandbox(
      act()
        .withState(Item)
        .on("Added")
        .do(async function collect(event) {
          seen.push(event.stream);
        })
        .to(() => ({ target: "acme:all", ...(source && { source }) })),
      { actOptions: { autoSettle: false } }
    );
    try {
      for (const stream of ["acme:1", "acme:2", "acme:3"])
        await ctx.app.do("add", { stream, actor }, { n: 1 });
      for (let i = 0; i < 4; i++) {
        await ctx.app.correlate();
        await ctx.app.drain();
      }
      return seen;
    } finally {
      await ctx.dispose();
    }
  };

  it("delivers only the first stream when the target names no source", async () => {
    expect(await delivered()).toEqual(["acme:1"]);
  });

  it("delivers every stream the source names", async () => {
    expect(await delivered("^acme:")).toEqual(["acme:1", "acme:2", "acme:3"]);
  });
});
