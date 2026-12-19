/**
 * The app every cell runs: one builder, built once per cell.
 *
 * A stream is named `<tenant>:<rest>`. Handlers ask `store()` which cell they
 * are in, so the same code writes each cell's own read models.
 */
import {
  act,
  projection,
  state,
  store,
  tenantOf,
  ZodEmpty,
} from "@rotorsoft/act";
import type { PostgresStore } from "@rotorsoft/act-pg";
import type { Pool } from "pg";
import { z } from "zod";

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

/**
 * What a tenant chose for itself, in its stream `<tenant>:settings`. Without the
 * `:` it would belong to the cell, and every tenant could read it.
 */
export const Settings = state({ Settings: z.object({ currency: z.string() }) })
  .init(() => ({ currency: "USD" }))
  .emits({ CurrencyChosen: z.object({ currency: z.string() }) })
  .patch({ CurrencyChosen: ({ data }) => data })
  .on({ chooseCurrency: z.object({ currency: z.string().length(3) }) })
  .emit((settings) => ["CurrencyChosen", settings])
  .build();

export const billing = (pool: Pool) =>
  act()
    .withState(Invoice)
    .withState(Settings)
    // A row per tenant. Each tenant's requests see their own.
    .withProjection(
      projection("settings")
        .of(Settings)
        .flush(async (rows) => {
          for (const { stream, state } of rows)
            await pool.query(
              `INSERT INTO "${here()}".settings (tenant, currency)
               VALUES ($1, $2)
               ON CONFLICT (tenant) DO UPDATE SET currency = $2`,
              [tenantOf(stream), state.currency]
            );
        })
        .build()
    )
    // One target per cell, for all of its tenants.
    .withProjection(
      projection("invoices")
        .of(Invoice)
        .flush(async (rows) => {
          for (const { stream, state } of rows)
            await pool.query(
              `INSERT INTO "${here()}".invoices (stream, tenant, amount, paid)
               VALUES ($1, $2, $3, $4)
               ON CONFLICT (stream) DO UPDATE SET amount = $3, paid = $4`,
              [stream, tenantOf(stream), state.amount, state.paid]
            );
        })
        .build()
    )
    // One target per tenant, so a busy tenant doesn't hold up the others.
    // It reads many streams, so it has to name them: without `source` it
    // would only ever read the first one that reached it.
    .on("InvoicePaid")
    .do(async function sendReceipt(event) {
      await pool.query(
        `INSERT INTO "${here()}".receipts (event_id, tenant, stream)
         VALUES ($1, $2, $3)
         ON CONFLICT (event_id) DO UPDATE SET sent = receipts.sent + 1`,
        [event.id, tenantOf(event.stream), event.stream]
      );
    })
    .to((event) => {
      const tenant = tenantOf(event.stream);
      return { target: `${tenant}:receipts`, source: `^${tenant}:` };
    });

/**
 * The read models of one cell, beside its events. Machines may open a new cell
 * at the same moment, so they take turns, on the lock `seed` uses too. The
 * second statement makes the one that waited see what the other created.
 */
export const seedReadModels = (pool: Pool, cell: string) =>
  pool.query(`
    SELECT pg_advisory_xact_lock(hashtext('${cell}'));
    SELECT 1 FROM pg_catalog.pg_namespace LIMIT 1;
    CREATE SCHEMA IF NOT EXISTS "${cell}";
    CREATE TABLE IF NOT EXISTS "${cell}".invoices (
      stream text PRIMARY KEY, tenant text NOT NULL,
      amount numeric NOT NULL, paid boolean NOT NULL);
    CREATE TABLE IF NOT EXISTS "${cell}".settings (
      tenant text PRIMARY KEY, currency text NOT NULL);
    CREATE TABLE IF NOT EXISTS "${cell}".receipts (
      event_id int PRIMARY KEY, tenant text NOT NULL,
      stream text NOT NULL, sent int NOT NULL DEFAULT 1);`);

export async function eraseReadModels(
  pool: Pool,
  cell: string,
  tenant: string
) {
  for (const table of ["invoices", "receipts", "settings"])
    await pool.query(`DELETE FROM "${cell}".${table} WHERE tenant = $1`, [
      tenant,
    ]);
}
