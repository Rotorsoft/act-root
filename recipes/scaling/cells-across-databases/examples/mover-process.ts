/**
 * A mover as a process of its own, so that a proof can kill it in the middle
 * of a move. It finishes the moves the directory says are under way, says it
 * is ready, then moves the tenants it is told to. Before each step it tells its
 * parent which one it is about to take.
 */
import { setTimeout as sleep } from "node:timers/promises";
import { Pool, type PoolConfig } from "pg";
import { eraseReadModels } from "../../cells/examples/billing.js";
import { directory as openDirectory } from "./directory.js";
import { mover as openMover, type Side } from "./move.js";

export type MoverSetup = {
  directory: PoolConfig;
  sides: { name: string; cells: string[]; connection: PoolConfig }[];
};
export type MoverMessage =
  | { ready: true }
  | { step: string; tenant: string }
  | { id: number; moved: string; to: string }
  | { id: number; error: string };

const setup = JSON.parse(process.env.MOVER!) as MoverSetup;
const say = (message: MoverMessage) =>
  new Promise<void>((resolve) => process.send!(message, () => resolve()));
const pools = [new Pool({ ...setup.directory, max: 3 })];
const sides = new Map<string, Side>(
  setup.sides.map(({ name, cells, connection }) => {
    const pool = new Pool({ ...connection, max: 3 });
    pools.push(pool);
    return [name, { name, cells, pool, forget: eraseReadModels }];
  })
);
const mover = openMover({
  directory: openDirectory(pools[0]),
  sides,
  // Waits for the parent to hear it, so a kill on a step lands before it.
  progress: (tenant, step) => say({ step, tenant }),
});

// Every step can be repeated: a reaction is running, or another mover still
// holds the tenant. Try again until it works.
async function until<T>(attempt: () => Promise<T>): Promise<T> {
  for (let tries = 0; ; tries++) {
    try {
      return await attempt();
    } catch (error) {
      if (tries > 1_000) throw error;
      await sleep(20);
    }
  }
}

await until(() => mover.finishMoves());
await say({ ready: true });

process.on("message", async ({ id, tenant, to }) => {
  try {
    await until(() => mover.moveTenant(tenant, to));
    await say({ id, moved: tenant, to });
  } catch (error) {
    await say({ id, error: String(error) });
  }
});
process.on("disconnect", async () => {
  await mover.close();
  for (const pool of pools) await pool.end();
  process.exit(0);
});
