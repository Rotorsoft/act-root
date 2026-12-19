/**
 * A pool that tells Postgres which tenant each connection works for, so the
 * policies of `sql/web-access.sql` show that tenant's rows and nothing else.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { Pool, type PoolClient } from "pg";

const current = new AsyncLocalStorage<string>();

/** Everything `work` reads and writes through a `TenantPool` is this tenant's. */
export const asTenant = <T>(tenant: string, work: () => T): T =>
  current.run(tenant, work);

type Done = Parameters<Pool["connect"]>[0];

export class TenantPool extends Pool {
  // Every time, because the last request on this connection may have been
  // another tenant's. Outside `asTenant` it is empty, which matches no rows.
  private async _checkout(): Promise<PoolClient> {
    const tenant = current.getStore() ?? "";
    const client = await super.connect();
    try {
      await client.query("SELECT set_config('app.tenant', $1, false)", [
        tenant,
      ]);
      return client;
    } catch (error) {
      client.release(true); // never hand it out with the wrong tenant
      throw error;
    }
  }

  // `pool.query` takes its connection from here too, with a callback.
  override connect(): Promise<PoolClient>;
  override connect(done: Done): void;
  override connect(done?: Done): Promise<PoolClient> | void {
    const client = this._checkout();
    if (!done) return client;
    client.then(
      (c) => done(undefined, c, (destroy) => c.release(destroy)),
      (error: Error) => done(error, undefined, () => {})
    );
  }
}
