/**
 * How the cells recipe's own machine takes what cells.animation.json says:
 * requests over its web side, reads of a whole table, and the operator's calls.
 */
import { asActor } from "@rotorsoft/act";
import {
  type MachineOptions,
  openMachine,
  type User,
} from "../../recipes/scaling/cells/examples/machine.js";

export { migrate as prepare } from "../../recipes/scaling/cells/examples/migrate.js";

type Ask = {
  ask: string;
  by: User;
  of: string;
  stream?: string;
  payload?: unknown;
};

export async function open(
  options: Pick<MachineOptions, "cells" | "connection">
) {
  const machine = await openMachine({
    ...options,
    // Stands in for a login.
    user: (request) => JSON.parse(request.headers.get("x-user")!),
  });
  const [{ app }] = machine.cells.values();
  return {
    app,
    saas: machine.saas,
    request({ ask, by, of, stream, payload }: Ask) {
      const [method, path] =
        ask === "signup"
          ? ["POST", "/signup"]
          : stream
            ? ["POST", `/api/${of}/actions/${ask}`]
            : ["GET", `/api/${of}/${ask}`];
      return machine.web.request(path, {
        method,
        headers: {
          "content-type": "application/json",
          "x-user": JSON.stringify(by),
          "x-stream": stream ?? "",
        },
        ...(stream && { body: JSON.stringify(payload ?? {}) }),
      });
    },
    /** A query that forgot its `WHERE tenant = …`. */
    async read({ cell, table, by }: { cell: string; table: string; by: User }) {
      const sql = `SELECT * FROM ${cell}.${table}`;
      const { rows } = await asActor(by, () =>
        machine.cells.get(cell)!.sql(sql)
      );
      return { sql, rows };
    },
    calls: {
      /** `move` throws while one of the tenant's reactions runs: call it again. */
      async move(tenant: string, cell: string) {
        for (let tries = 1; ; tries++)
          try {
            return await machine.move(tenant, cell);
          } catch (error) {
            if (tries === 20) throw error;
            await new Promise((r) => setTimeout(r, 50));
          }
      },
      clear: machine.clear,
    },
    close: machine.close,
  };
}
