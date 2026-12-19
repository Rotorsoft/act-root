/**
 * A database for one test file. A tenant lives in one cell of a database, so two
 * files with an `acme` can't share one. Kept between runs.
 */
import { Client } from "pg";

const suffix = process.env.ACT_TEST_SCHEMA_SUFFIX ?? "local";

export async function testDatabase(name: string): Promise<string> {
  const mine = `${name}_${suffix}`;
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
