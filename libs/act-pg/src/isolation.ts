import { NonRetryableError, tenant } from "@rotorsoft/act";
import type pg from "pg";
import { TenantSchema } from "./config.js";
import type { Cell } from "./tenants.js";

// The connection setting that names whose rows a statement may touch.
const SETTING = "act.tenant";

// Its value for work that serves every tenant. No tenant can be called that.
const EVERY_TENANT = ":";

const POLICY = "one_tenant";

type Connect = () => Promise<pg.PoolClient>;
type Done = (
  error: Error | undefined,
  client: pg.PoolClient | undefined,
  done: (release?: any) => void
) => void;

// What each connection was last told.
const told = new WeakMap<pg.PoolClient, string>();

// `connect` for a pool that names the running tenant on every connection it
// hands out. A store passes its `cell`: it may work outside a request, for every
// tenant, and it refuses a request that named none. The caller's own queries may
// be about other tables, so there Postgres refuses, when they touch the cell's.
function naming(connect: Connect, cell?: string) {
  const checkout = async (): Promise<pg.PoolClient> => {
    const mine = tenant();
    if (mine === "" && cell)
      throw new NonRetryableError(
        `no tenant named for cell "${cell}": put \`tenant\` in the actor, or run it inside asActor(actor, ...)`
      );
    const name =
      mine === null || (mine === undefined && cell)
        ? EVERY_TENANT
        : mine
          ? TenantSchema.parse(mine)
          : "";
    const client = await connect();
    if (told.get(client) === name) return client;
    told.delete(client);
    try {
      await client.query(`SELECT set_config('${SETTING}', $1, false)`, [name]);
    } catch (error) {
      client.release(true); // never hand it out with another tenant's name
      throw error;
    }
    told.set(client, name);
    return client;
  };
  return (done?: Done) => {
    const client = checkout();
    if (!done) return client;
    // `pool.query` takes its connection this way.
    client.then(
      (c) => done(undefined, c, (destroy) => c.release(destroy)),
      (error: Error) => done(error, undefined, () => {})
    );
  };
}

const plain = new WeakMap<pg.Pool, Connect>();

/**
 * The pool as a cell's store uses it. The caller's own queries through `pool`
 * name their tenant from here on too.
 */
export function tenant_pool(pool: pg.Pool, cell: string): pg.Pool {
  let connect = plain.get(pool);
  if (!connect) {
    connect = pool.connect.bind(pool) as Connect;
    plain.set(pool, connect);
    pool.connect = naming(connect) as pg.Pool["connect"];
  }
  const own = naming(connect, cell);
  return new Proxy(pool, {
    get: (target, key, receiver) =>
      key === "connect" ? own : Reflect.get(target, key, receiver),
  });
}

/**
 * Lets the user that owns the cell's tables touch one tenant's rows at a time:
 * in the events, and in each table of the cell with a `tenant` column. Changes
 * only what is missing. Returns the reason when Postgres won't enforce it.
 */
export async function isolate_tenants(
  client: pg.PoolClient,
  cell: Cell,
  schema: string,
  table: string
): Promise<string | undefined> {
  // Raises instead of hiding the rows: an empty answer reads as "no data", and
  // a worker would move its reactions past events it never saw.
  await client.query(
    `CREATE OR REPLACE FUNCTION ${cell.tenant}()
     RETURNS text LANGUAGE plpgsql STABLE AS $tenant$
     DECLARE named text := current_setting('${SETTING}', true);
     BEGIN
       IF named IS NULL OR named = '' THEN
         RAISE EXCEPTION 'no tenant named for cell "${cell.name}"'
           USING ERRCODE = 'insufficient_privilege',
             HINT = 'In an app, run it inside asActor(actor, ...). In psql, SET ${SETTING} = ''<tenant>'', or '':'' for every tenant.';
       END IF;
       RETURN named;
     END
     $tenant$;`
  );
  const { rows } = await client.query<{ name: string }>(
    `SELECT c.relname AS name
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = $1 AND c.relkind IN ('r', 'p') AND (n.nspname, c.relname) <> ('act', 'tenants')
       AND pg_has_role(c.relowner, 'USAGE')
       AND (c.relname = $2 OR EXISTS (
         SELECT 1 FROM pg_attribute a
         WHERE a.attrelid = c.oid AND a.attname = 'tenant' AND NOT a.attisdropped))
       AND NOT (c.relrowsecurity AND c.relforcerowsecurity AND EXISTS (
         SELECT 1 FROM pg_policy p
         WHERE p.polrelid = c.oid AND p.polname = '${POLICY}'))
     ORDER BY c.relname`,
    [schema, table]
  );
  for (const { name } of rows) {
    const target = `"${schema}"."${name.replaceAll('"', '""')}"`;
    // Workers first, so they pay nothing per row. A stream without a ":"
    // belongs to the cell, and a tenant's commit may write to it.
    const mine =
      name === table
        ? `tenant = (SELECT ${cell.tenant}()) OR tenant IS NULL`
        : `tenant::text = (SELECT ${cell.tenant}())`;
    await client.query(
      `ALTER TABLE ${target} ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;
       DROP POLICY IF EXISTS ${POLICY} ON ${target};
       CREATE POLICY ${POLICY} ON ${target} TO CURRENT_USER
         USING ((SELECT ${cell.tenant}()) = '${EVERY_TENANT}' OR ${mine});`
    );
  }
  const { rows: user } = await client.query<{ name: string; skips: boolean }>(
    `SELECT rolname AS name, rolsuper OR rolbypassrls AS skips
     FROM pg_roles WHERE rolname = current_user`
  );
  return user[0].skips
    ? `Cell "${cell.name}" can't keep its tenants apart: Postgres doesn't apply row-level security to "${user[0].name}", a superuser or a user with BYPASSRLS. Connect as an ordinary user that owns the tables.`
    : undefined;
}
