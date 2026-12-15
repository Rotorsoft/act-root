/**
 * Every lane of a process has its own settle loop, and a commit wakes them
 * all. A scan marks every lane's targets, so two scans at once would lock rows
 * another lane is claiming: the claim skips them, reads that as caught up, and
 * the lane rests with work waiting. One scan at a time per process prevents it.
 */
import { act, dispose, InMemoryCache, state, ZodEmpty } from "@rotorsoft/act";
import { Client } from "pg";
import { PostgresStore } from "../src/postgres-store.js";
import { schema } from "./schema.js";

const PORT = 5431;
const SCHEMA = schema("lanes_one_scan");
const TABLE = "events";

const connect = async () => {
  const client = new Client({
    host: "localhost",
    port: PORT,
    user: "postgres",
    password: "postgres",
    database: "postgres",
  });
  await client.connect();
  return client;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const signal = () => {
  let fire!: () => void;
  const done = new Promise<void>((r) => {
    fire = r;
  });
  return { done, fire: () => fire() };
};

// Lines up two marking writes the way the race does. The first waits for the
// second to arrive; then the second holds the rows locked, as its own
// statement would, until a claim has come back and its lane could rest. With
// one scan at a time no second write arrives, and the first goes on alone.
class TwoMarkingWrites extends PostgresStore {
  marking_writes = 0;
  private readonly _second_arrived = signal();
  private readonly _first_written = signal();
  private readonly _rows_locked = signal();
  private readonly _claimed = signal();

  override async subscribe(...args: Parameters<PostgresStore["subscribe"]>) {
    if (!args[0].some((s) => s.correlated_at !== undefined))
      return super.subscribe(...args);
    const write = ++this.marking_writes;
    if (write === 1) {
      await Promise.race([this._second_arrived.done, sleep(300)]);
      const result = await super.subscribe(...args);
      this._first_written.fire();
      if (this.marking_writes > 1) await this._rows_locked.done;
      return result;
    }
    if (write === 2) {
      this._second_arrived.fire();
      await this._first_written.done;
      const peer = await connect();
      await peer.query("BEGIN");
      await peer.query(
        `SELECT 1 FROM "${SCHEMA}"."${TABLE}_streams" FOR UPDATE`
      );
      this._rows_locked.fire();
      await this._claimed.done;
      await sleep(100);
      await peer.query("COMMIT");
      await peer.end();
    }
    return super.subscribe(...args);
  }

  override async claim(...args: Parameters<PostgresStore["claim"]>) {
    const leases = await super.claim(...args);
    if (this.marking_writes) this._claimed.fire();
    return leases;
  }
}

const Tick = state({ Tick: ZodEmpty })
  .init(() => ({}))
  .emits({ Ticked: ZodEmpty })
  .on({ tick: ZodEmpty })
  .emit(() => ["Ticked", {}])
  .build();
const actor = { id: "a", name: "a" };

describe("one process with several lanes", () => {
  afterEach(async () => {
    await dispose()();
  });

  it("runs every lane's reaction after one commit", async () => {
    const s = new TwoMarkingWrites({
      port: PORT,
      schema: SCHEMA,
      table: TABLE,
    });
    await s.drop();
    await s.seed();
    const ran: string[] = [];
    const app = act()
      .withState(Tick)
      .withLane({ name: "slow" })
      .on("Ticked")
      .do(async function on_default() {
        ran.push("default");
      })
      .to("on-default")
      .on("Ticked")
      .do(async function on_slow() {
        ran.push("slow");
      })
      .to({ target: "on-slow", lane: "slow" })
      .build({ scoped: { store: s, cache: new InMemoryCache() } });

    await app.do("tick", { stream: "c", actor }, {});
    await sleep(1_500);
    await app.shutdown();
    await s.dispose();

    expect(ran.sort()).toEqual(["default", "slow"]);
    expect(s.marking_writes).toBe(1);
  });
});
