/** Which cell each tenant lives in: one table of the app's own. */
import type { Pool } from "pg";

export type Place = { cell: string; moving: boolean };

// Tenants go into stream patterns, so they hold no special characters.
const TENANT = /^[a-z0-9][a-z0-9-]*$/;

export class Directory {
  constructor(
    private readonly pool: Pool,
    private readonly schema = "directory"
  ) {}

  async seed() {
    await this.pool.query(`
      CREATE SCHEMA IF NOT EXISTS "${this.schema}";
      CREATE TABLE IF NOT EXISTS "${this.schema}".tenants (
        tenant text PRIMARY KEY, cell text NOT NULL,
        moving boolean NOT NULL DEFAULT false);`);
  }

  /** Read on every request: a cached place would outlive a move. */
  async find(tenant: string): Promise<Place | undefined> {
    const { rows } = await this.pool.query<Place>(
      `SELECT cell, moving FROM "${this.schema}".tenants WHERE tenant = $1`,
      [tenant]
    );
    return rows[0];
  }

  /**
   * Places a new tenant in the one of these cells that has the fewest tenants,
   * the first of them on a tie. A tenant already placed stays where it is.
   */
  async place(tenant: string, ...cells: string[]): Promise<Place> {
    if (!TENANT.test(tenant)) throw new Error(`Bad tenant id: ${tenant}`);
    await this.pool.query(
      `INSERT INTO "${this.schema}".tenants (tenant, cell)
       SELECT $1, c.cell
       FROM unnest($2::text[]) WITH ORDINALITY AS c (cell, n)
       LEFT JOIN "${this.schema}".tenants t ON t.cell = c.cell
       GROUP BY c.cell, c.n ORDER BY count(t.tenant), c.n LIMIT 1
       ON CONFLICT (tenant) DO NOTHING`,
      [tenant, cells]
    );
    const place = await this.find(tenant);
    if (!place) throw new Error(`No cell for ${tenant}`);
    return place;
  }

  /** Sends a moving tenant's requests to its new cell. */
  async arrive(tenant: string, cell: string) {
    await this.pool.query(
      `UPDATE "${this.schema}".tenants SET cell = $2, moving = false WHERE tenant = $1`,
      [tenant, cell]
    );
  }

  async remove(tenant: string) {
    await this.pool.query(
      `DELETE FROM "${this.schema}".tenants WHERE tenant = $1`,
      [tenant]
    );
  }

  /** While a tenant is moving, its requests are refused. */
  async setMoving(tenant: string, moving: boolean) {
    await this.pool.query(
      `UPDATE "${this.schema}".tenants SET moving = $2 WHERE tenant = $1`,
      [tenant, moving]
    );
  }
}
