/** Who hears a commit when several stores share a broker. */
import { InMemoryStore } from "@rotorsoft/act";
import { LoopbackBroker, withBroker } from "../src/index.js";

describe("several stores on a broker", () => {
  const heard_by_other = async (a: LoopbackBroker, b: LoopbackBroker) => {
    const us1 = withBroker(new InMemoryStore(), a);
    const us2 = withBroker(new InMemoryStore(), b);
    const heard: string[] = [];
    const dispose = await us2.notify(({ stream }) => heard.push(stream));
    await us1.commit([{ stream: "acme:1", msgs: [{ name: "E", data: {} }] }], {
      correlation: "c",
      causation: {},
    });
    await dispose();
    return heard;
  };

  it("stores on one channel hear each other's streams, and on separate channels don't", async () => {
    const shared = new LoopbackBroker();
    expect(await heard_by_other(shared, shared)).toEqual(["acme:1"]);
    expect(
      await heard_by_other(new LoopbackBroker(), new LoopbackBroker())
    ).toEqual([]);
  });
});
