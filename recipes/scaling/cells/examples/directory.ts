/** Which cell each owner lives in: one table of the app's own. */
import type { Pool } from "pg";

export type Place = { cell: string; moving: boolean };

// Owners go into stream patterns, so they hold no special characters.
const OWNER = /^[a-z0-9][a-z0-9-]*$/;

export class Directory {
  constructor(
    private readonly pool: Pool,
    private readonly schema = "directory"
  ) {}

  async seed() {
    await this.pool.query(`
      CREATE SCHEMA IF NOT EXISTS "${this.schema}";
      CREATE TABLE IF NOT EXISTS "${this.schema}".owners (
        owner text PRIMARY KEY, cell text NOT NULL,
        moving boolean NOT NULL DEFAULT false);`);
  }

  /** Read on every request: a cached place would outlive a move. */
  async find(owner: string): Promise<Place | undefined> {
    const { rows } = await this.pool.query<Place>(
      `SELECT cell, moving FROM "${this.schema}".owners WHERE owner = $1`,
      [owner]
    );
    return rows[0];
  }

  /** Places a new owner. An owner already placed stays where it is. */
  async place(owner: string, cell: string) {
    if (!OWNER.test(owner)) throw new Error(`Bad owner id: ${owner}`);
    await this.pool.query(
      `INSERT INTO "${this.schema}".owners (owner, cell) VALUES ($1, $2)
       ON CONFLICT (owner) DO NOTHING`,
      [owner, cell]
    );
  }

  /** Sends a moving owner's requests to its new cell. */
  async arrive(owner: string, cell: string) {
    await this.pool.query(
      `UPDATE "${this.schema}".owners SET cell = $2, moving = false WHERE owner = $1`,
      [owner, cell]
    );
  }

  async remove(owner: string) {
    await this.pool.query(
      `DELETE FROM "${this.schema}".owners WHERE owner = $1`,
      [owner]
    );
  }

  /** While an owner is moving, its requests are refused. */
  async setMoving(owner: string, moving: boolean) {
    await this.pool.query(
      `UPDATE "${this.schema}".owners SET moving = $2 WHERE owner = $1`,
      [owner, moving]
    );
  }
}
