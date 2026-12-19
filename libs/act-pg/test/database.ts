import { Client } from "pg";
import { schema } from "./schema.js";

async function as_admin(
  database: string,
  work: (admin: Client) => Promise<void>
): Promise<void> {
  const admin = new Client({
    host: "localhost",
    port: 5431,
    database,
    user: "postgres",
    password: "postgres",
  });
  await admin.connect();
  try {
    await work(admin);
  } finally {
    await admin.end();
  }
}

/**
 * A database of the suite's own, for cells: a tenant lives in one cell of a
 * database, so two suites with an `acme` can't share one. Kept between runs,
 * since dropping one makes Postgres flush to disk, which stalls the others.
 */
export async function database(name: string): Promise<string> {
  const mine = `act_${schema(name)}`;
  await as_admin("postgres", async (admin) => {
    const { rowCount } = await admin.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [mine]
    );
    if (!rowCount) await admin.query(`CREATE DATABASE "${mine}"`);
  });
  return mine;
}

/**
 * A login for `database` without special rights, as an app should have: Postgres
 * skips row-level security for a superuser.
 */
export async function ordinary(
  database: string
): Promise<{ database: string; user: string; password: string }> {
  const user = `${database}_app`;
  await as_admin(database, async (admin) => {
    const { rowCount } = await admin.query(
      "SELECT 1 FROM pg_roles WHERE rolname = $1",
      [user]
    );
    if (!rowCount)
      await admin.query(`CREATE ROLE "${user}" LOGIN PASSWORD 'test'`);
    await admin.query(`
      GRANT CREATE ON DATABASE "${database}" TO "${user}";
      GRANT CREATE ON SCHEMA public TO "${user}";`);
  });
  return { database, user, password: "test" };
}
