/**
 * The step of a deploy that runs before any machine starts: it brings the app's
 * own tables up to date in every cell. Your migration tool goes here.
 *
 *   CELLS=us1,us2 npx tsx migrate.ts
 */
import { pathToFileURL } from "node:url";
import { Pool, type PoolConfig } from "pg";
import { migrateCell } from "./billing.js";

export async function migrate({
  cells,
  connection,
}: {
  cells: string[];
  /** The same user as the machines, so that they own the tables. */
  connection: PoolConfig;
}) {
  const pool = new Pool({ ...connection, max: 1 });
  try {
    for (const cell of cells) await migrateCell(pool, cell);
  } finally {
    await pool.end();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href)
  await migrate({
    cells: process.env.CELLS!.split(","),
    connection: { connectionString: process.env.DATABASE_URL },
  });
