/**
 * The tenant directory: which database each tenant lives in. It sits outside
 * every deployment, in a small database of its own, and nothing in a
 * deployment reads it. Inside the database it names, `act.tenants` still says
 * which cell.
 *
 * Sign-ups and moves write it; every request reads it. Never keep its answer
 * in memory: a move changes it.
 */
import type { Pool } from "pg";

/** One tenant's row. */
export type Entry = {
  tenant: string;
  /** The database that serves the tenant's requests. */
  database: string;
  /** False from the moment a sign-up picked the database until it finished there. */
  ready: boolean;
  /** Set while a move is under way, so that a crashed move can be finished. */
  moving_from: string | null;
  moving_to: string | null;
};

/** One database the directory can send tenants to. */
export type Database = { name: string; accepting: boolean };

/** Creates the directory's tables. Run it once, before any edge starts. */
export const migrateDirectory = (pool: Pool) =>
  pool.query(`
    CREATE SCHEMA IF NOT EXISTS directory;
    CREATE TABLE IF NOT EXISTS directory.databases (
      name text PRIMARY KEY,
      accepting boolean NOT NULL DEFAULT true);
    CREATE TABLE IF NOT EXISTS directory.tenants (
      tenant text PRIMARY KEY,
      database text NOT NULL REFERENCES directory.databases (name),
      ready boolean NOT NULL DEFAULT false,
      moving_from text REFERENCES directory.databases (name),
      moving_to text REFERENCES directory.databases (name),
      joined_at timestamptz NOT NULL DEFAULT now(),
      CHECK ((moving_from IS NULL) = (moving_to IS NULL)));`);

const COLUMNS = "tenant, database, ready, moving_from, moving_to";

export function directory(pool: Pool) {
  const one = async (sql: string, values: unknown[]) =>
    (await pool.query<Entry>(sql, values)).rows[0];
  const find = (tenant: string): Promise<Entry | undefined> =>
    one(`SELECT ${COLUMNS} FROM directory.tenants WHERE tenant = $1`, [tenant]);

  return {
    /** Where a tenant lives, read fresh. Undefined for a tenant nobody signed up. */
    find,

    /**
     * The first step of a sign-up. A tenant that has a row keeps it: two
     * sign-ups at once, or one sent again after a crash, find the database the
     * first one picked. Only a new tenant calls `pick`.
     */
    async claim(
      tenant: string,
      pick: (accepting: string[]) => string | Promise<string>
    ): Promise<Entry> {
      const known = await find(tenant);
      if (known) return known;
      const { rows } = await pool.query<{ name: string }>(
        "SELECT name FROM directory.databases WHERE accepting ORDER BY name"
      );
      if (!rows.length) throw new Error("No database takes sign-ups");
      const database = await pick(rows.map(({ name }) => name));
      await pool.query(
        `INSERT INTO directory.tenants (tenant, database) VALUES ($1, $2)
         ON CONFLICT (tenant) DO NOTHING`,
        [tenant, database]
      );
      return (await find(tenant))!;
    },

    /** The last step of a sign-up: the tenant was added in its database. */
    ready: (tenant: string) =>
      pool.query(
        "UPDATE directory.tenants SET ready = true WHERE tenant = $1",
        [tenant]
      ),

    /** Sign-ups that picked a database and never finished there. */
    unfinished: async (olderThanSeconds: number): Promise<Entry[]> =>
      (
        await pool.query<Entry>(
          `SELECT ${COLUMNS} FROM directory.tenants
           WHERE NOT ready AND joined_at < now() - make_interval(secs => $1)`,
          [olderThanSeconds]
        )
      ).rows,

    /**
     * Records a move before it starts. Returns the row as it is now: one that
     * names another destination means a move to it is already under way.
     */
    intend: async (tenant: string, to: string): Promise<Entry | undefined> =>
      (await one(
        `UPDATE directory.tenants
         SET moving_from = database, moving_to = $2
         WHERE tenant = $1 AND ready AND moving_to IS NULL AND database <> $2
         RETURNING ${COLUMNS}`,
        [tenant, to]
      )) ?? find(tenant),

    /** Sends the tenant's requests to the database it is moving to. */
    point: (tenant: string) =>
      pool.query(
        `UPDATE directory.tenants SET database = moving_to
         WHERE tenant = $1 AND moving_to IS NOT NULL`,
        [tenant]
      ),

    /**
     * Holds the tenant for one mover at a time, until `release`. The lock lives
     * in the directory's connection, so a mover that dies lets go of it. Returns
     * undefined while another mover holds it.
     */
    async lock(tenant: string) {
      const client = await pool.connect();
      const { rows } = await client.query<{ held: boolean }>(
        "SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS held",
        [`move:${tenant}`]
      );
      if (!rows[0].held) {
        client.release();
        return undefined;
      }
      return async () => {
        await client.query(
          "SELECT pg_advisory_unlock(hashtextextended($1, 0))",
          [`move:${tenant}`]
        );
        client.release();
      };
    },

    /** Ends a move, finished or called off. */
    settle: (tenant: string) =>
      pool.query(
        `UPDATE directory.tenants SET moving_from = NULL, moving_to = NULL
         WHERE tenant = $1`,
        [tenant]
      ),

    /** Moves that were started and not settled, such as after a crash. */
    moving: async (): Promise<Entry[]> =>
      (
        await pool.query<Entry>(
          `SELECT ${COLUMNS} FROM directory.tenants
           WHERE moving_to IS NOT NULL ORDER BY tenant`
        )
      ).rows,

    /**
     * Writes where a tenant lives, as a database says it does: for `reconcile`,
     * after the directory was restored from a backup.
     */
    restore: (tenant: string, database: string) =>
      pool.query(
        `INSERT INTO directory.tenants (tenant, database, ready) VALUES ($1, $2, true)
         ON CONFLICT (tenant) DO UPDATE
         SET database = $2, ready = true, moving_from = NULL, moving_to = NULL`,
        [tenant, database]
      ),

    /** Every tenant in the directory. */
    all: async (): Promise<Entry[]> =>
      (
        await pool.query<Entry>(
          `SELECT ${COLUMNS} FROM directory.tenants ORDER BY tenant`
        )
      ).rows,

    /** Deletes the row of a tenant that was erased in its database. */
    remove: (tenant: string) =>
      pool.query("DELETE FROM directory.tenants WHERE tenant = $1", [tenant]),

    /** Every database, and whether it takes sign-ups. */
    databases: async (): Promise<Database[]> =>
      (
        await pool.query<Database>(
          "SELECT name, accepting FROM directory.databases ORDER BY name"
        )
      ).rows,

    /** Adds a database, which then takes sign-ups. Repeating it changes nothing. */
    add: (name: string) =>
      pool.query(
        `INSERT INTO directory.databases (name) VALUES ($1)
         ON CONFLICT (name) DO NOTHING`,
        [name]
      ),

    /** Opens or closes a database to sign-ups. Its tenants carry on either way. */
    accept: (name: string, accepting: boolean) =>
      pool.query(
        "UPDATE directory.databases SET accepting = $2 WHERE name = $1",
        [name, accepting]
      ),

    /** How many tenants each database serves. */
    counts: async (): Promise<Map<string, number>> =>
      new Map(
        (
          await pool.query<{ database: string; n: number }>(
            `SELECT database, count(*)::int AS n FROM directory.tenants
             GROUP BY database`
          )
        ).rows.map(({ database, n }) => [database, n])
      ),
  };
}

export type Directory = ReturnType<typeof directory>;
