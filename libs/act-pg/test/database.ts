import { Client } from "pg";
import { schema } from "./schema.js";

/**
 * A database of the suite's own, for cells: a tenant lives in one cell of a
 * database, so two suites with an `acme` can't share one. Kept between runs,
 * since dropping one makes Postgres flush to disk, which stalls the others.
 */
export async function database(name: string): Promise<string> {
  const mine = `act_${schema(name)}`;
  const admin = new Client({
    host: "localhost",
    port: 5431,
    database: "postgres",
    user: "postgres",
    password: "postgres",
  });
  await admin.connect();
  try {
    const { rowCount } = await admin.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [mine]
    );
    if (!rowCount) await admin.query(`CREATE DATABASE "${mine}"`);
  } finally {
    await admin.end();
  }
  return mine;
}
