/**
 * A Postgres database that lives as long as one recording, on the repo's docker
 * server (localhost:5431). The app gets an ordinary login, because Postgres
 * doesn't keep tenants apart for a superuser.
 */
import { createRequire } from "node:module";

// `pg` comes from the package the recorder runs in.
const pg = createRequire(`${process.cwd()}/package.json`)("pg");
const server = { host: "localhost", port: 5431 };
const as_admin = { ...server, user: "postgres", password: "postgres" };

export async function open_database(name: string) {
  const user = `${name}_app`;
  const postgres = new pg.Client({ ...as_admin, database: "postgres" });
  await postgres.connect();
  const drop = async () => {
    await postgres.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await postgres.query(`DROP ROLE IF EXISTS "${user}"`);
  };
  await drop();
  await postgres.query(`CREATE DATABASE "${name}"`);
  await postgres.query(`CREATE ROLE "${user}" LOGIN PASSWORD 'test'`);
  await postgres.query(`GRANT CREATE ON DATABASE "${name}" TO "${user}"`);
  // The recorder's own eyes: it sees every tenant's rows, to show them in the picture.
  const admin = new pg.Pool({ ...as_admin, database: name, max: 2 });
  admin.on("error", () => {});
  return {
    connection: { ...server, database: name, user, password: "test", max: 5, connectionTimeoutMillis: 10_000 },
    query: async (sql: string, values?: unknown[]) => (await admin.query(sql, values)).rows as any[],
    async close() {
      await admin.end();
      await drop();
      await postgres.end();
    },
  };
}
