/**
 * Moves a tenant from one database to another, in steps that can be repeated
 * after a crash: call `moveTenant` again with the same arguments, or
 * `finishMoves` for every move the directory says is under way.
 *
 *   0. intend   the directory records where it goes
 *   1. copy     `relocate`: the copy arrives frozen in `to`; `from` keeps it, frozen
 *   2. point    the directory sends its requests to `to`
 *   3. admit    `to.admit`: it works again, in `to`
 *   4. purge    `from.purge`, then its read-model rows there
 *   5. settle   the directory forgets the move
 *
 * Until step 2, `callOff` puts everything back. From step 2 on, finish it, and
 * move the tenant back if you must.
 */
import { asActor } from "@rotorsoft/act";
import { PostgresStore, relocate } from "@rotorsoft/act-pg";
import type { Pool } from "pg";
import type { Directory } from "./directory.js";

/** One database, as a mover sees it. */
export type Side = {
  name: string;
  /** An ordinary user of that database, the same as its machines use. */
  pool: Pool;
  /** Its cells. A tenant that arrives goes to the one with the fewest. */
  cells: string[];
  /** Deletes one tenant's rows from the app's read models in one cell. */
  forget: (pool: Pool, cell: string, tenant: string) => Promise<unknown>;
};

export type Step = "intend" | "copy" | "point" | "admit" | "purge" | "settle";

export type MoveOptions = {
  directory: Directory;
  /** Every database a tenant may move between, by name. */
  sides: ReadonlyMap<string, Side>;
  /** Called before each step: for logs, and for tests that stop a move there. */
  progress?: (tenant: string, step: Step) => unknown;
};

/** The mover's stores, one per cell it touched. Close them with `close`. */
export function mover({ directory, sides, progress }: MoveOptions) {
  const stores = new Map<string, PostgresStore>();
  const store = async (side: Side, cell: string) => {
    const key = `${side.name}/${cell}`;
    let opened = stores.get(key);
    if (!opened) {
      opened = new PostgresStore({ pool: side.pool, cell });
      await opened.seed(); // nothing new on a cell its machines opened
      stores.set(key, opened);
    }
    return opened;
  };
  const side = (name: string) => {
    const found = sides.get(name);
    if (!found) throw new Error(`No connection to database ${name}`);
    return found;
  };
  // Where the tenant lives in one database, read from its `act.tenants`.
  const home = async (where: Side, tenant: string) =>
    (await store(where, where.cells[0])).locate(tenant);
  // The cell of `to` with the fewest tenants.
  const roomiest = async (to: Side) => {
    const { rows } = await to.pool.query<{ cell: string; n: number }>(
      `SELECT cell, count(*)::int AS n FROM act.tenants
       WHERE cell = ANY($1) GROUP BY cell`,
      [to.cells]
    );
    const count = new Map(rows.map(({ cell, n }) => [cell, n]));
    return [...to.cells].sort(
      (a, b) => (count.get(a) ?? 0) - (count.get(b) ?? 0)
    )[0];
  };
  const forget = (where: Side, cell: string, tenant: string) =>
    asActor({ id: "mover", name: "mover", tenant }, () =>
      where.forget(where.pool, cell, tenant)
    );
  const held = async <T>(tenant: string, work: () => Promise<T>) => {
    const release = await directory.lock(tenant);
    if (!release) throw new Error(`Another mover is working on ${tenant}`);
    try {
      return await work();
    } finally {
      await release();
    }
  };

  // A forget that reached `from` as the copy finished stayed there: repeat it
  // where the tenant lives now, before `from`'s copy is gone.
  const carryForgets = async (
    from: Side,
    cell: string,
    to: Side,
    tenant: string
  ) => {
    const there = await home(to, tenant);
    if (!there) return;
    // As the tenant: row-level security shows its rows and no others.
    const as = <T>(work: () => Promise<T>) =>
      asActor({ id: "mover", name: "mover", tenant }, work);
    const { rows: kept } = await as(() =>
      to.pool.query<{
        stream: string;
        version: number;
      }>(
        `SELECT stream, version FROM "${there.cell}".events
       WHERE tenant = $1 AND pii IS NOT NULL`,
        [tenant]
      )
    );
    const { rows: forgotten } = await as(() =>
      from.pool.query<{ stream: string }>(
        `SELECT DISTINCT e.stream FROM "${cell}".events e
       JOIN unnest($2::text[], $3::int[]) AS k(stream, version)
         ON e.stream = k.stream AND e.version = k.version
       WHERE e.tenant = $1 AND e.pii IS NULL`,
        [tenant, kept.map((k) => k.stream), kept.map((k) => k.version)]
      )
    );
    const into = await store(to, there.cell);
    for (const { stream } of forgotten) await into.forget_pii(stream);
  };

  /** Steps 1 to 5 of a move the directory already records. */
  async function resume(tenant: string) {
    const entry = await directory.find(tenant);
    if (!entry?.moving_to || !entry.moving_from) return entry;
    const from = side(entry.moving_from);
    const to = side(entry.moving_to);
    const there = await home(to, tenant);
    // Not yet admitted in `to`: steps 1 to 3 are still to do.
    if (!there || there.frozen_at) {
      if (entry.database === from.name) {
        await progress?.(tenant, "copy");
        const here = await home(from, tenant);
        if (!here) throw new Error(`${tenant} isn't in ${from.name}`);
        // Into the cell of an earlier copy, which it replaces.
        const cell = there?.cell ?? (await roomiest(to));
        await relocate(
          tenant,
          await store(from, here.cell),
          await store(to, cell)
        );
        await progress?.(tenant, "point");
        await directory.point(tenant);
      }
      await progress?.(tenant, "admit");
      const arrived = await home(to, tenant);
      if (!arrived) throw new Error(`${tenant} never arrived in ${to.name}`);
      await (await store(to, arrived.cell)).admit(tenant);
    }
    // Admitted in `to` by hand, before the directory pointed there.
    if ((await directory.find(tenant))?.database !== to.name)
      await directory.point(tenant);
    await progress?.(tenant, "purge");
    const left = await home(from, tenant);
    if (left) {
      await carryForgets(from, left.cell, to, tenant);
      // Throws while one of its reactions is running there: call it again.
      await (await store(from, left.cell)).purge(tenant);
    }
    // In every cell: a retry no longer knows which one it was in.
    for (const cell of from.cells) await forget(from, cell, tenant);
    await progress?.(tenant, "settle");
    await directory.settle(tenant);
    return directory.find(tenant);
  }

  return {
    /**
     * Moves a tenant to database `to`, or finishes the move to it that was
     * under way. Throws while one of its reactions is running, or while
     * another mover holds it: call it again.
     */
    moveTenant: (tenant: string, to: string) =>
      held(tenant, async () => {
        side(to);
        const entry = await directory.find(tenant);
        if (!entry?.ready) throw new Error(`${tenant} isn't signed up`);
        if (entry.moving_to && entry.moving_to !== to)
          throw new Error(`${tenant} is moving to ${entry.moving_to}`);
        if (!entry.moving_to && entry.database === to) return entry;
        await progress?.(tenant, "intend");
        await directory.intend(tenant, to);
        return resume(tenant);
      }),

    /** Finishes every move the directory says is under way, as after a crash. */
    finishMoves: async () => {
      const finished: string[] = [];
      for (const { tenant } of await directory.moving())
        await held(tenant, async () => {
          await resume(tenant);
          finished.push(tenant);
        });
      return finished;
    },

    /**
     * Calls a move off, before step 2 only: the tenant works again in the
     * database it never left, and the copy in the other one is deleted.
     */
    callOff: (tenant: string) =>
      held(tenant, async () => {
        const entry = await directory.find(tenant);
        if (!entry?.moving_to || !entry.moving_from) return entry;
        if (entry.database !== entry.moving_from)
          throw new Error(
            `${tenant} already works from ${entry.database}: finish the move`
          );
        const from = side(entry.moving_from);
        const to = side(entry.moving_to);
        const copy = await home(to, tenant);
        if (copy) {
          await (await store(to, copy.cell)).purge(tenant);
          // Its projections there may have written rows from the copy.
          await forget(to, copy.cell, tenant);
        }
        const here = await home(from, tenant);
        if (here) await (await store(from, here.cell)).admit(tenant);
        await directory.settle(tenant);
        return directory.find(tenant);
      }),

    /**
     * Makes the directory agree with the databases, as after restoring it from
     * a backup older than the last moves. A tenant that works in exactly one
     * database lives there. Changes nothing for a move under way, and returns
     * what it changed and what it can't decide: a tenant frozen everywhere, in
     * a move the directory forgot, or one that works in two databases.
     */
    async reconcile() {
      const working = new Map<string, string[]>();
      const frozen = new Map<string, string[]>();
      for (const where of sides.values()) {
        const { rows } = await where.pool.query<{
          tenant: string;
          frozen: boolean;
        }>(
          `SELECT tenant, frozen_at IS NOT NULL AS frozen FROM act.tenants
           WHERE cell = ANY($1)`,
          [where.cells]
        );
        for (const { tenant, frozen: is } of rows) {
          const into = is ? frozen : working;
          into.set(tenant, [...(into.get(tenant) ?? []), where.name]);
        }
      }
      const known = new Map(
        (await directory.all()).map((entry) => [entry.tenant, entry])
      );
      const fixed: { tenant: string; was?: string; now: string }[] = [];
      const undecided: {
        tenant: string;
        working: string[];
        frozen: string[];
      }[] = [];
      for (const tenant of new Set([...working.keys(), ...frozen.keys()])) {
        const entry = known.get(tenant);
        if (entry?.moving_to) continue; // `finishMoves` or `callOff` decides
        const here = working.get(tenant) ?? [];
        if (here.length !== 1) {
          undecided.push({
            tenant,
            working: here,
            frozen: frozen.get(tenant) ?? [],
          });
          continue;
        }
        if (entry?.database === here[0] && entry.ready) continue;
        await directory.restore(tenant, here[0]);
        fixed.push({ tenant, was: entry?.database, now: here[0] });
      }
      return { fixed, undecided };
    },

    async close() {
      for (const opened of stores.values()) await opened.dispose();
      stores.clear();
    },
  };
}

export type Mover = ReturnType<typeof mover>;
