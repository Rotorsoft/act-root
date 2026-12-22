/**
 * One database as a whole deployment: its cells, migrated, and a machine of
 * the cells recipe serving them. It knows nothing of the directory or of any
 * other database. Here it runs in this process; in production each one is its
 * own group of machines behind its own load balancer.
 */
import type { PoolConfig } from "pg";
import { Pool } from "pg";
import { eraseReadModels } from "../../cells/examples/billing.js";
import { openMachine, type User } from "../../cells/examples/machine.js";
import { migrate } from "../../cells/examples/migrate.js";
import type { Deployment } from "./edge.js";
import type { Side } from "./move.js";
import type { Gauged } from "./placement.js";

export type DeploymentOptions = {
  /** The database's name in the directory. */
  name: string;
  /** Its cells. Name them apart from other databases' cells: `ea1`, `we1`. */
  cells: string[];
  /** An ordinary user of this database. */
  connection: PoolConfig;
  user: (request: Request) => User | Promise<User>;
  /** `false` for a machine that only serves requests. */
  worker?: boolean;
};

export async function openDeployment({
  name,
  cells,
  connection,
  user,
  worker = true,
}: DeploymentOptions) {
  // Migrate first, then start: one run per cell of this database.
  await migrate({ cells, connection });
  const machine = await openMachine({
    cells,
    connection: { ...connection, max: cells.length + 6 },
    user,
    worker,
  });
  // For the operator: moves and load readings. Same user as the machine.
  const pool = new Pool({ ...connection, max: 4 });
  const deployment: Deployment & Side & Gauged = {
    name,
    cells,
    pool,
    fetch: async (request) => machine.web.fetch(request),
    onboard: (tenant) => machine.onboard(tenant),
    forget: eraseReadModels,
    metrics: async () => [await (await machine.web.request("/metrics")).text()],
  };
  return {
    ...deployment,
    machine,
    async close() {
      await machine.close();
      await pool.end();
    },
  };
}

export type OpenDeployment = Awaited<ReturnType<typeof openDeployment>>;
