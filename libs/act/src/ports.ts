import { ConsoleLogger } from "./adapters/console-logger.js";
import { InMemoryCache } from "./adapters/in-memory-cache.js";
import { InMemoryStore } from "./adapters/in-memory-store.js";
import { config } from "./config.js";
import { register_disposer, run_disposers } from "./disposers.js";
import { check } from "./internal/config.js";
import { current_ports, current_tenant, run_acting } from "./scoped.js";
import type {
  Actor,
  Cache,
  Disposable,
  Disposer,
  ExitCode,
  Logger,
  Scoped,
  Store,
} from "./types/index.js";

/**
 * Port/adapter infrastructure for the Act framework.
 *
 * All infrastructure concerns (logging, storage, caching) are managed as
 * singleton adapters injected via port functions. Each port follows the same
 * pattern: first call wins with a sensible default, optional adapter injection.
 *
 * - `log()` — structured logging (default: ConsoleLogger)
 * - `store()` — event persistence (default: InMemoryStore)
 * - `cache()` — state checkpoints (default: InMemoryCache)
 * - `dispose()` — register cleanup functions for graceful shutdown
 *
 * @module ports
 */

// ---------------------------------------------------------------------------
// Port factory
// ---------------------------------------------------------------------------

/**
 * Factory function that creates or returns the injected adapter.
 * @internal
 */
type Injector<Port extends Disposable> = (adapter?: Port) => Port;

/** Singleton adapter registry, keyed by injector function name. */
const adapters = new Map<string, Disposable>();

/**
 * Creates a singleton port with optional adapter injection.
 *
 * The first call initializes the adapter (using the provided adapter or the
 * injector's default). Subsequent calls return the cached singleton. Adapters
 * are disposed in reverse registration order during {@link disposeAndExit}.
 *
 * @param injector - Named function that creates the default adapter
 * @returns Port function: call with no args to get the singleton, or pass an
 *          adapter on the first call to override the default
 *
 * @example
 * ```typescript
 * const store = port(function store(adapter?: Store) {
 *   return adapter || new InMemoryStore();
 * });
 * const s = store(); // InMemoryStore
 * ```
 */
export function port<Port extends Disposable>(injector: Injector<Port>) {
  return (adapter?: Port): Port => {
    if (!adapters.has(injector.name)) {
      const injected = injector(adapter);
      adapters.set(injector.name, injected);
      // log() is now in adapters (or this IS the log port we just registered),
      // so the recursive call resolves immediately. Routing through the logger
      // means level gating (e.g. silenced in tests at fatal) takes effect.
      log().info(`[act] + ${injector.name}:${injected.constructor.name}`);
    }
    return adapters.get(injector.name) as Port;
  };
}

// ---------------------------------------------------------------------------
// Ports: log, store, cache
// ---------------------------------------------------------------------------

/**
 * Gets or injects the singleton logger.
 *
 * By default, Act uses a built-in {@link ConsoleLogger} that emits JSON lines
 * in production (compatible with GCP, AWS CloudWatch, Datadog) and colorized
 * output in development — zero external dependencies.
 *
 * For pino, inject a `PinoLogger` from `@rotorsoft/act-pino` before building
 * your application.
 *
 * @param adapter - Optional logger implementation to inject
 * @returns The singleton logger instance
 *
 * @example Default console logger
 * ```typescript
 * import { log } from "@rotorsoft/act";
 * const logger = log();
 * logger.info("Application started");
 * ```
 *
 * @see {@link Logger} for the interface contract
 * @see {@link ConsoleLogger} for the default implementation
 */
export const log = port(function log(adapter?: Logger) {
  const cfg = config();
  return (
    adapter ||
    new ConsoleLogger({
      level: cfg.logLevel,
      pretty: cfg.env !== "production",
    })
  );
});

/**
 * Gets or injects the singleton event store.
 *
 * By default, Act uses an {@link InMemoryStore} suitable for development and
 * testing. For production, inject a persistent store like `PostgresStore` from
 * `@rotorsoft/act-pg` before building your application.
 *
 * **Important:** Store injection must happen before creating any Act instances.
 * Once set, the store cannot be changed without restarting the application.
 *
 * @param adapter - Optional store implementation to inject
 * @returns The singleton store instance
 *
 * @example Default in-memory store
 * ```typescript
 * import { store } from "@rotorsoft/act";
 * const s = store();
 * ```
 *
 * @see {@link Store} for the interface contract
 * @see {@link InMemoryStore} for the default implementation
 */
// ALS check lives outside `port()` — its cache fires only once, so the
// per-call branch on a scoped Act has to be in the public wrapper.
const _store = port(function store(adapter?: Store): Store {
  if (adapter) check("store", adapter);
  return adapter ?? new InMemoryStore();
});

export const store = ((adapter?: Store): Store => {
  return current_ports()?.store ?? _store(adapter);
}) as (adapter?: Store) => Store;

/**
 * Gets or injects the singleton cache.
 *
 * By default, Act uses an {@link InMemoryCache} (LRU, maxSize 1000). For
 * distributed deployments, inject a Redis-backed cache before building your
 * application.
 *
 * @param adapter - Optional cache implementation to inject
 * @returns The singleton cache instance
 *
 * @see {@link Cache} for the interface contract
 * @see {@link InMemoryCache} for the default implementation
 */
const _cache = port(function cache(adapter?: Cache) {
  return adapter ?? new InMemoryCache();
});

export const cache = ((adapter?: Cache): Cache => {
  return current_ports()?.cache ?? _cache(adapter);
}) as (adapter?: Cache) => Cache;

/**
 * The ports bag an Act without `ActOptions.scoped` runs in: the singleton
 * adapters, read through the same frame a scoped Act uses.
 *
 * Every Act entering a frame is what keeps its ports its own. Without one, a
 * shared Act called from inside a tenant's handler inherited that tenant's
 * frame and committed to the tenant's store.
 *
 * The properties are getters on purpose. The adapters are resolved lazily and
 * injected after `act().build()` in the normal case — `store(new PgStore())`
 * in application setup, or a test's `beforeEach` — so capturing them when the
 * bag is made would pin whatever existed at build time. They read the raw
 * resolvers rather than the public `store()`/`cache()`, which consult the
 * frame this bag *is* and would recurse.
 */
export const unscoped_ports = (): Scoped => DEFAULT_SCOPE;

const DEFAULT_SCOPE: Scoped = {
  get store() {
    return _store();
  },
  get cache() {
    return _cache();
  },
};

// ---------------------------------------------------------------------------
// Disposal
// ---------------------------------------------------------------------------

// Registered cleanup functions live in `disposers.ts`, which holds
// lifetime-bound entries weakly so registering never pins its target.

/**
 * Disposes all registered adapters and disposers, then exits the process.
 *
 * Execution order:
 * 1. Custom disposers (registered via {@link dispose}) — in reverse order
 * 2. Port adapters (log, store, cache) — in reverse registration order
 * 3. Adapter registry is cleared
 * 4. Process exits (skipped in test environment), with 1 when any of them threw:
 *    a failure is logged and the rest still run
 *
 * In production, `"ERROR"` exits are silently ignored to avoid crashing on
 * transient failures (e.g. an uncaught promise in a non-critical path).
 *
 * @param code - Exit code: `"EXIT"` for clean shutdown (exit 0),
 *               `"ERROR"` for abnormal termination (exit 1)
 */
export async function disposeAndExit(code: ExitCode = "EXIT"): Promise<void> {
  if (code === "ERROR" && config().env === "production") {
    // Surface the swallow so incident triage can see it. Without this
    // log the framework looks unresponsive after an uncaught exception
    // in prod — exactly when operators most need a breadcrumb.
    log().warn(
      "disposeAndExit('ERROR') ignored in production — process kept alive"
    );
    return;
  }

  // Run sequentially in reverse registration order so a disposer can rely on
  // later-registered disposers (and adapters on later-registered adapters)
  // having already finished — Promise.all would race them. A failure is
  // logged and the rest still run, so the process always gets to exit.
  const failures = await run_disposers();
  for (const adapter of [...adapters.values()].reverse()) {
    try {
      await adapter.dispose();
      log().info(`[act] - ${adapter.constructor.name}`);
    } catch (error) {
      failures.push(error);
    }
  }
  adapters.clear();
  for (const error of failures) log().error(error, "Dispose failed");
  const failed = code === "ERROR" || failures.length > 0;
  config().env !== "test" && process.exit(failed ? 1 : 0);
}

/**
 * Registers a cleanup function for graceful shutdown.
 *
 * Disposers are called automatically on SIGINT, SIGTERM, uncaught exceptions,
 * and unhandled rejections. They execute in reverse registration order before
 * port adapters are disposed.
 *
 * @param disposer - Async function to call during cleanup. Omit to get a
 *                   reference to {@link disposeAndExit} without registering.
 * @returns Function to manually trigger disposal and exit
 *
 * @example
 * ```typescript
 * import { dispose } from "@rotorsoft/act";
 *
 * const db = connectDatabase();
 * dispose(async () => await db.close());
 *
 * // In tests
 * afterAll(async () => await dispose()());
 * ```
 *
 * @see {@link disposeAndExit} for the full shutdown sequence
 */
export function dispose(
  disposer?: Disposer
): (code?: ExitCode) => Promise<void> {
  disposer && register_disposer(disposer);
  return disposeAndExit;
}

/**
 * Runs `work` for an actor: until it ends, a store that keeps tenants apart
 * shows and changes only the rows of `actor.tenant`. `app.do` and the APIs of
 * `@rotorsoft/act-http` do this already; call it where a request reads the
 * database on its own.
 *
 * An actor without a tenant keeps the one already acting. When there is none,
 * `work` runs for the default, `""`, which a store that keeps tenants apart
 * refuses and any other ignores.
 *
 * @example
 * ```typescript
 * await asActor(user, () => pool.query("SELECT * FROM us1.invoices"));
 * ```
 */
export function asActor<T>(actor: Actor | undefined, work: () => T): T {
  const named = actor?.tenant ?? (tenant() === undefined ? "" : undefined);
  return named === undefined ? work() : run_acting(named, work);
}

/**
 * The tenant the running code works for, for stores that keep tenants apart:
 *
 * - a name, inside a request;
 * - `""`, the default, when the request named none;
 * - `null` in background work (reactions, projections, timers, notifications),
 *   which serves every tenant;
 * - `undefined` outside all of them, as when an operator calls the store.
 */
export function tenant(): string | null | undefined {
  return current_tenant();
}

/**
 * The tenant a stream belongs to: the text before its first `:`, so `acme` for
 * `acme:inv-1`. `undefined` for a stream without one, which every tenant shares.
 */
export function tenantOf(stream: string): string | undefined {
  const end = stream.indexOf(":");
  return end < 0 ? undefined : stream.slice(0, end);
}
