/**
 * One machine in a process of its own, driven over IPC by `elastic.ts` and
 * `cells-cost.ts`. Requests go through the machine's own routes.
 */
import { once } from "node:events";
import type { PoolConfig } from "pg";
import { openMachine } from "./machine.js";

export type Orders = {
  request(tenant: string, action: string, stream: string, body: object): number;
  signup(tenant: string): number;
  move(tenant: string, cell: string): void;
  clear(tenant: string, cell: string): void;
  /** Commits for random tenants, `perSecond` in all or as fast as it can. */
  load(options: {
    tenants: { tenant: string; cell: string }[];
    seconds: number;
    atOnce: number;
    perSecond?: number;
  }): number;
  close(): void;
};
export type Setup = {
  name: string;
  cells: string[];
  worker: boolean;
  connection: PoolConfig;
};

if (process.send) {
  const { name, ...setup } = JSON.parse(process.env.MACHINE!) as Setup;
  const machine = await openMachine({
    ...setup,
    user: (request) => ({
      id: name,
      name,
      tenant: request.headers.get("x-tenant")!,
    }),
  });
  const orders: {
    [K in keyof Orders]: (
      ...args: Parameters<Orders[K]>
    ) => Promise<ReturnType<Orders[K]>>;
  } = {
    request: async (tenant, action, stream, body) =>
      (
        await machine.web.request(`/api/${tenant}/actions/${action}`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-tenant": tenant,
            "x-stream": stream,
          },
          body: JSON.stringify(body),
        })
      ).status,
    signup: async (tenant) =>
      (
        await machine.web.request("/signup", {
          method: "POST",
          headers: { "x-tenant": tenant },
        })
      ).status,
    move: (tenant, cell) => machine.move(tenant, cell),
    clear: (tenant, cell) => machine.clear(tenant, cell),
    load: async ({ tenants, seconds, atOnce, perSecond }) => {
      const start = performance.now();
      let [started, commits] = [0, 0];
      await Promise.all(
        Array.from({ length: atOnce }, async () => {
          while (performance.now() - start < seconds * 1000) {
            const n = started++;
            if (perSecond) {
              const wait = start + (n * 2000) / perSecond - performance.now();
              if (wait > 0) await new Promise((r) => setTimeout(r, wait));
            }
            const { tenant, cell } =
              tenants[Math.floor(Math.random() * tenants.length)];
            const { app } = machine.cells.get(cell)!;
            const stream = `${tenant}:${name}-${start | 0}-${n}`;
            const actor = { id: name, name, tenant };
            await app.do("sendInvoice", { stream, actor }, { amount: 1 });
            await app.do("payInvoice", { stream, actor }, {});
            commits += 2;
          }
        })
      );
      return commits;
    },
    close: () => machine.close(),
  };
  process.on(
    "message",
    async ({ id, order, args }: { id: number; order: "close"; args: [] }) => {
      const answer = await orders[order](...args).then(
        (value) => ({ id, value }),
        (error: Error) => ({ id, error: error.message })
      );
      process.send!(answer, () => {
        if (order === "close") process.exit(0);
      });
    }
  );
  process.send({ ready: true });
  await once(process, "disconnect"); // the runner is gone
  process.exit(1);
}
