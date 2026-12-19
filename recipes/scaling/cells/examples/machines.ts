/** Starts machines as separate processes, and talks to them. */
import { type ChildProcess, fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { Orders, Setup } from "./machine-process.js";

/** The machine died before it answered, so nobody knows what it finished. */
export class Lost extends Error {}

export class MachineProcess {
  private readonly _waiting = new Map<
    number,
    { resolve: (value: never) => void; reject: (error: Error) => void }
  >();
  private _next = 0;
  private _child: ChildProcess;
  readonly ready: Promise<void>;
  readonly exited: Promise<void>;
  alive = true;

  readonly setup: Setup;

  constructor(setup: Setup) {
    this.setup = setup;
    this._child = fork(
      fileURLToPath(new URL("./machine-process.ts", import.meta.url)),
      {
        execArgv: ["--import", "tsx"],
        env: {
          ...process.env,
          LOG_LEVEL: process.env.LOG_LEVEL ?? "fatal",
          MACHINE: JSON.stringify(setup),
        },
      }
    );
    this.exited = new Promise((resolve) =>
      this._child.once("exit", () => resolve())
    );
    this.ready = new Promise((resolve, reject) => {
      this._child.on("message", (message: { ready?: true }) => {
        if (message.ready) resolve();
      });
      this._child.once("exit", () => reject(new Lost(`${setup.name} is gone`)));
    });
    this._child.on("message", (message) => {
      const { id, value, error } = message as {
        id: number;
        value: never;
        error?: string;
      };
      const waiting = this._waiting.get(id);
      this._waiting.delete(id);
      if (error === undefined) waiting?.resolve(value);
      else waiting?.reject(new Error(error));
    });
    this._child.on("exit", () => {
      this.alive = false;
      const lost = new Lost(`${setup.name} is gone`);
      for (const { reject } of this._waiting.values()) reject(lost);
      this._waiting.clear();
    });
  }

  get busy() {
    return this._waiting.size;
  }

  order<K extends keyof Orders>(
    order: K,
    ...args: Parameters<Orders[K]>
  ): Promise<ReturnType<Orders[K]>> {
    if (!this.alive)
      return Promise.reject(new Lost(`${this.setup.name} is gone`));
    const id = this._next++;
    return new Promise((resolve, reject) => {
      this._waiting.set(id, { resolve, reject });
      // A machine that just died takes no more orders; "exit" answers for it.
      this._child.send({ id, order, args }, () => {});
    });
  }

  /** Finishes the work in hand, as on a deploy. */
  async stop() {
    while (this.busy) await new Promise((r) => setTimeout(r, 5));
    await this.order("close");
    await this.exited;
  }

  /** Stops in the middle of whatever it is doing, as in a crash. */
  async kill() {
    this._child.kill("SIGKILL");
    await this.exited;
  }
}
