/**
 * An `onlyLanes` shard's claim skips rows another worker holds locked. When a
 * peer's marking write holds a row the shard just marked, its claim comes back
 * empty; the settle pass that marked the work claims once more, after the
 * peer's write commits, and runs it.
 */
import { act, dispose, InMemoryCache, state, ZodEmpty } from "@rotorsoft/act";
import { Client } from "pg";
import { z } from "zod";
import { PostgresStore } from "../src/postgres-store.js";
import { schema } from "./schema.js";

const PORT = 5431;
const SCHEMA = schema("locked_claim");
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

// Holds the target's row from a second connection once correlate marks it,
// as a peer shard's marking write does, and lets go when the first claim
// returns.
class PeerLocksTarget extends PostgresStore {
  private _peer: Client | undefined;
  private _locked = false;
  first_claim: number | undefined;

  override async subscribe(...args: Parameters<PostgresStore["subscribe"]>) {
    const result = await super.subscribe(...args);
    const [streams] = args;
    if (
      !this._locked &&
      streams.some(
        (s) => s.stream === "target" && s.correlated_at !== undefined
      )
    ) {
      this._locked = true;
      this._peer = await connect();
      await this._peer.query("BEGIN");
      await this._peer.query(
        `SELECT 1 FROM "${SCHEMA}"."${TABLE}_streams" WHERE stream = 'target' FOR UPDATE`
      );
    }
    return result;
  }

  override async claim(...args: Parameters<PostgresStore["claim"]>) {
    const leases = await super.claim(...args);
    if (this._peer) {
      this.first_claim = leases.length;
      await this._peer.query("COMMIT");
      await this._peer.end();
      this._peer = undefined;
    }
    return leases;
  }
}

const Tick = state({ Tick: z.object({ n: z.number() }) })
  .init(() => ({ n: 0 }))
  .emits({ Ticked: ZodEmpty })
  .patch({ Ticked: (_, s) => ({ n: s.n + 1 }) })
  .on({ tick: ZodEmpty })
  .emit(() => ["Ticked", {}])
  .build();
const actor = { id: "a", name: "a" };

describe("a shard's claim that skips a row a peer holds locked", () => {
  afterEach(async () => {
    await dispose()();
  });

  it("claims again once the peer lets go, and runs the reaction", async () => {
    const s = new PeerLocksTarget({ port: PORT, schema: SCHEMA, table: TABLE });
    await s.drop();
    await s.seed();
    let ran = 0;
    const app = act()
      .withState(Tick)
      .withLane({ name: "b" })
      .on("Ticked")
      .do(async function count() {
        ran++;
      })
      .to("target")
      .build({
        autoSettle: false,
        scoped: { store: s, cache: new InMemoryCache() },
        onlyLanes: ["default"],
      });
    await app.do("tick", { stream: "c", actor }, {});
    await new Promise<void>((resolve) => {
      app.on("settled", () => resolve());
      app.settle({ debounceMs: 0 });
    });
    await app.shutdown();
    await s.dispose();

    // The first claim really found the row locked.
    expect(s.first_claim).toBe(0);
    expect(ran).toBe(1);
  });
});
