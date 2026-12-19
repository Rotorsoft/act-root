/**
 * The app every cell runs: one builder, built once per cell.
 *
 * A stream is named `<owner>:<rest>`. Handlers ask `store()` which cell they
 * are in, so the same code writes each cell's own read models.
 */
import { act, projection, state, store, ZodEmpty } from "@rotorsoft/act";
import type { PostgresStore } from "@rotorsoft/act-pg";
import type { Pool } from "pg";
import { z } from "zod";

export const ownerOf = (stream: string) => stream.split(":")[0];

/** The schema of the cell the running handler belongs to. */
const here = () => (store() as PostgresStore).config.schema;

export const Invoice = state({
  Invoice: z.object({ amount: z.number(), paid: z.boolean() }),
})
  .init(() => ({ amount: 0, paid: false }))
  .emits({
    InvoiceSent: z.object({ amount: z.number() }),
    InvoicePaid: ZodEmpty,
  })
  .patch({
    InvoiceSent: ({ data }) => ({ amount: data.amount }),
    InvoicePaid: () => ({ paid: true }),
  })
  .on({ sendInvoice: z.object({ amount: z.number().positive() }) })
  .emit((invoice) => ["InvoiceSent", invoice])
  .on({ payInvoice: ZodEmpty })
  .emit(() => ["InvoicePaid", {}])
  .build();

export const billing = (pool: Pool) =>
  act()
    .withState(Invoice)
    // One target per cell, for all of its owners.
    .withProjection(
      projection("invoices")
        .of(Invoice)
        .flush(async (rows) => {
          for (const { stream, state } of rows)
            await pool.query(
              `INSERT INTO "${here()}".invoices (stream, owner, amount, paid)
               VALUES ($1, $2, $3, $4)
               ON CONFLICT (stream) DO UPDATE SET amount = $3, paid = $4`,
              [stream, ownerOf(stream), state.amount, state.paid]
            );
        })
        .build()
    )
    // One target per owner, so a busy owner doesn't hold up the others.
    // It reads many streams, so it has to name them: without `source` it
    // would only ever read the first one that reached it.
    .on("InvoicePaid")
    .do(async function sendReceipt(event) {
      await pool.query(
        `INSERT INTO "${here()}".receipts (event_id, owner, stream)
         VALUES ($1, $2, $3)
         ON CONFLICT (event_id) DO UPDATE SET sent = receipts.sent + 1`,
        [event.id, ownerOf(event.stream), event.stream]
      );
    })
    .to((event) => {
      const owner = ownerOf(event.stream);
      return { target: `${owner}:receipts`, source: `^${owner}:` };
    });

/** The read models of one cell, beside its events. */
export const seedReadModels = (pool: Pool, cell: string) =>
  pool.query(`
    CREATE TABLE IF NOT EXISTS "${cell}".invoices (
      stream text PRIMARY KEY, owner text NOT NULL,
      amount numeric NOT NULL, paid boolean NOT NULL);
    CREATE TABLE IF NOT EXISTS "${cell}".receipts (
      event_id int PRIMARY KEY, owner text NOT NULL,
      stream text NOT NULL, sent int NOT NULL DEFAULT 1);`);

export async function eraseReadModels(pool: Pool, cell: string, owner: string) {
  for (const table of ["invoices", "receipts"])
    await pool.query(`DELETE FROM "${cell}".${table} WHERE owner = $1`, [
      owner,
    ]);
}
