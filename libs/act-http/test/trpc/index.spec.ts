/**
 * Adapter-generated tRPC router for `@rotorsoft/act-http/trpc`.
 *
 * Uses an in-memory `Act` with two states (Calculator + Ticket) so the
 * cross-state action surface is observable: every action lands as a
 * top-level mutation, names stay unique across states (the framework
 * enforces this), and stream/actor resolution flows through the same
 * seams regardless of owning state.
 *
 * Runtime coverage: flat emission across states, the internal actor
 * middleware, stream extraction, idempotency dedup, error mapping
 * (validation / concurrency / unknown / non-Error throws). Type-level
 * coverage via `expectTypeOf` for procedure inputs.
 */
import {
  act,
  ConcurrencyError,
  NonRetryableError,
  PreconditionError,
  StreamClosedError,
  state,
  tenant,
  ValidationError,
  ZodEmpty,
} from "@rotorsoft/act";
import { fixture } from "@rotorsoft/act/test";
import { InMemoryIdempotencyStore } from "@rotorsoft/act-ops/idempotency";
import { initTRPC, TRPCError } from "@trpc/server";
import { getHTTPStatusCodeFromError } from "@trpc/server/unstable-core-do-not-import";
import { assert, describe, expect, vi } from "vitest";
import { z } from "zod";
import { toApiError } from "../../src/api/errors.js";
import { authenticated, type TrpcOptions, trpc } from "../../src/trpc/index.js";

const Calculator = state({
  Calculator: z.object({ display: z.string() }),
})
  .init(() => ({ display: "" }))
  .emits({
    KeyPressed: z.object({ key: z.string() }),
    Cleared: ZodEmpty,
  })
  .patch({
    KeyPressed: ({ data }, s) => ({ display: s.display + data.key }),
    Cleared: () => ({ display: "" }),
  })
  .on({ PressKey: z.object({ key: z.string().min(1) }) })
  .emit((a) => ["KeyPressed", { key: a.key }])
  .on({ Clear: ZodEmpty })
  .emit(() => ["Cleared", {}])
  .build();

const Ticket = state({
  Ticket: z.object({ title: z.string(), open: z.boolean() }),
})
  .init(() => ({ title: "", open: false }))
  .emits({ TicketOpened: z.object({ title: z.string() }) })
  .patch({
    TicketOpened: ({ data }) => ({ title: data.title, open: true }),
  })
  .on({ OpenTicket: z.object({ title: z.string() }) })
  .emit((a) => ["TicketOpened", { title: a.title }])
  .build();

const builder = act().withState(Calculator).withState(Ticket);

const test = fixture(builder);

type Ctx = {
  actorId: string;
  actorName: string;
  tenant: string;
  idempotencyKey?: string;
};

const default_options = (): TrpcOptions<Ctx> => ({
  actor: (ctx) => ({ id: ctx.actorId, name: ctx.actorName }),
  stream: async (_action, _input, ctx) => `tenant-${ctx.tenant}`,
});

const make_ctx = (overrides: Partial<Ctx> = {}): Ctx => ({
  actorId: "u-1",
  actorName: "alice",
  tenant: "acme",
  ...overrides,
});

describe("trpc(app, options) — generated router", () => {
  test("emits one flat mutation per registered action across all states", ({
    app,
  }) => {
    const router = trpc<Ctx, typeof app>(app, default_options());
    const def = router._def.procedures;
    expect(Object.keys(def).sort()).toEqual([
      "Clear",
      "OpenTicket",
      "PressKey",
    ]);
  });

  test("generates only the selected actions", ({ app }) => {
    const keys = (actions: object) =>
      Object.keys(
        trpc(app, { ...default_options(), actions } as never)._def.procedures
      ).sort();
    expect(keys({ exclude: ["OpenTicket"] })).toEqual(["Clear", "PressKey"]);
    expect(keys({ include: ["OpenTicket"] })).toEqual(["OpenTicket"]);
    // Neither list, as plain JavaScript can pass: every action.
    expect(keys({})).toEqual(["Clear", "OpenTicket", "PressKey"]);
  });

  test("refuses a selection that names both lists or an unregistered action", ({
    app,
  }) => {
    const generate = (actions: object) => () =>
      trpc(app, { ...default_options(), actions } as never);
    expect(generate({ include: ["Clear"], exclude: ["PressKey"] })).toThrow(
      "pass `actions.include` or `actions.exclude`, not both"
    );
    expect(generate({ exclude: ["Remove", "Clear"] })).toThrow(
      'trpc: `actions` names "Remove", which the app doesn\'t register.'
    );
  });

  test("each emitted procedure is callable as a top-level mutation", ({
    app,
  }) => {
    const router = trpc<Ctx, typeof app>(app, default_options());
    const t = initTRPC.context<Ctx>().create();
    const caller = t.createCallerFactory(router)(make_ctx());
    expect(typeof caller.PressKey).toBe("function");
    expect(typeof caller.Clear).toBe("function");
    expect(typeof caller.OpenTicket).toBe("function");
  });

  test("threads actor (via internal middleware) and stream into app.do", async ({
    app,
  }) => {
    const do_spy = vi.spyOn(app, "do");
    const router = trpc<Ctx, typeof app>(app, default_options());
    const t = initTRPC.context<Ctx>().create();
    const caller = t.createCallerFactory(router)(make_ctx());

    const snapshots = await caller.PressKey({ key: "5" });
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0].event?.name).toBe("KeyPressed");
    expect(snapshots[0].event?.stream).toBe("tenant-acme");
    expect(do_spy).toHaveBeenCalledWith(
      "PressKey",
      {
        stream: "tenant-acme",
        actor: { id: "u-1", name: "alice" },
      },
      { key: "5" }
    );
  });

  test("takes a caller-addressed state's stream from { stream, payload }", async ({
    app,
  }) => {
    const do_spy = vi.spyOn(app, "do");
    const router = trpc(app, {
      ...default_options(),
      streams: { Calculator: /^calc-\d+$/ },
    });
    const t = initTRPC.context<Ctx>().create();
    const caller = t.createCallerFactory(router)(make_ctx());

    await caller.PressKey({ stream: "calc-7", payload: { key: "5" } });
    expect(do_spy).toHaveBeenCalledWith(
      "PressKey",
      { stream: "calc-7", actor: { id: "u-1", name: "alice" } },
      { key: "5" }
    );
    // Other states keep resolving through `stream`.
    await caller.OpenTicket({ title: "t" });
    expect(do_spy).toHaveBeenLastCalledWith(
      "OpenTicket",
      expect.objectContaining({ stream: "tenant-acme" }),
      { title: "t" }
    );
    // A stream outside the pattern, or none, is refused before app.do.
    do_spy.mockClear();
    await expect(
      caller.PressKey({ stream: "ticket-1", payload: { key: "5" } })
    ).rejects.toMatchObject({
      code: "UNPROCESSABLE_CONTENT",
      message: 'INVALID_STREAM: "ticket-1" is not a stream of Calculator',
    });
    await expect(
      caller.PressKey({ payload: { key: "5" } } as never)
    ).rejects.toMatchObject({ code: "UNPROCESSABLE_CONTENT" });
    await expect(caller.PressKey(undefined as never)).rejects.toMatchObject({
      code: "UNPROCESSABLE_CONTENT",
    });
    expect(do_spy).not.toHaveBeenCalled();
  });

  test("refuses at generation a state with no stream, or a pattern for an unregistered one", ({
    app,
  }) => {
    const { stream: _, ...no_stream } = default_options();
    expect(() =>
      trpc(app, { ...no_stream, streams: { Calculator: () => true } })
    ).toThrow(
      'trpc: no stream for "Ticket": list the state in `streams`, or pass a `stream` resolver.'
    );
    expect(() =>
      trpc(app, { ...default_options(), streams: { Ledger: /x/ } } as never)
    ).toThrow(
      'trpc: `streams` names "Ledger", which the app doesn\'t register.'
    );
    // A state no generated action reaches needs no stream.
    const router = trpc(app, {
      ...no_stream,
      streams: { Calculator: () => true },
      actions: { exclude: ["OpenTicket"] },
    });
    expect(Object.keys(router._def.procedures).sort()).toEqual([
      "Clear",
      "PressKey",
    ]);
  });

  test("maps a malformed body to 422 UNPROCESSABLE_CONTENT (parity with Hono/OpenAPI)", async ({
    app,
  }) => {
    const router = trpc<Ctx, typeof app>(app, default_options());
    const t = initTRPC.context<Ctx>().create();
    const caller = t.createCallerFactory(router)(make_ctx());

    // Empty key violates the action's `.min(1)` Zod constraint. The generator
    // validates in-resolver (not via tRPC's `.input()`, which would hardcode a
    // BAD_REQUEST 400), so the failure routes through `to_trpc_error` as the
    // same ValidationError a malformed `app.do` payload raises → 422, matching
    // the Hono/OpenAPI transports.
    try {
      await caller.PressKey({ key: "" });
      throw new Error("expected the malformed body to reject");
    } catch (err) {
      assert(err instanceof TRPCError);
      expect(err.code).toBe("UNPROCESSABLE_CONTENT");
      expect(getHTTPStatusCodeFromError(err)).toBe(422);
    }
  });

  describe("expectedVersion (optimistic concurrency)", () => {
    test("threads the resolved value through Target.expectedVersion", async ({
      app,
    }) => {
      const do_spy = vi.spyOn(app, "do").mockResolvedValueOnce([]);
      const router = trpc<Ctx, typeof app>(app, {
        ...default_options(),
        expectedVersion: () => 7,
      });
      const t = initTRPC.context<Ctx>().create();
      const caller = t.createCallerFactory(router)(make_ctx());

      await caller.PressKey({ key: "5" });
      expect(do_spy).toHaveBeenCalledWith(
        "PressKey",
        {
          stream: "tenant-acme",
          actor: { id: "u-1", name: "alice" },
          expectedVersion: 7,
        },
        { key: "5" }
      );
    });

    test("undefined return value leaves expectedVersion off the target", async ({
      app,
    }) => {
      const do_spy = vi.spyOn(app, "do").mockResolvedValueOnce([]);
      const router = trpc<Ctx, typeof app>(app, {
        ...default_options(),
        expectedVersion: () => undefined,
      });
      const t = initTRPC.context<Ctx>().create();
      const caller = t.createCallerFactory(router)(make_ctx());

      await caller.PressKey({ key: "5" });
      expect(do_spy).toHaveBeenCalledWith(
        "PressKey",
        // No `expectedVersion` key — the target is the plain shape.
        { stream: "tenant-acme", actor: { id: "u-1", name: "alice" } },
        { key: "5" }
      );
    });
  });

  test("wraps unknown thrown values as INTERNAL_SERVER_ERROR", async ({
    app,
  }) => {
    const router = trpc<Ctx, typeof app>(app, default_options());
    const t = initTRPC.context<Ctx>().create();
    const caller = t.createCallerFactory(router)(make_ctx());

    vi.spyOn(app, "do").mockRejectedValueOnce(new Error("disk on fire"));
    await expect(caller.PressKey({ key: "5" })).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
    });
  });

  test("non-Error throws still surface as TRPCError", async ({ app }) => {
    const router = trpc<Ctx, typeof app>(app, default_options());
    const t = initTRPC.context<Ctx>().create();
    const caller = t.createCallerFactory(router)(make_ctx());

    vi.spyOn(app, "do").mockRejectedValueOnce("not-an-error-instance");
    await expect(caller.PressKey({ key: "5" })).rejects.toBeInstanceOf(
      TRPCError
    );
  });

  test("actor 'throw to deny' surfaces as UNAUTHORIZED (401), matching Hono", async ({
    app,
  }) => {
    // The extractor denies with a plain Error. Before the fix this fell through
    // to_trpc_error → toApiError(500) → INTERNAL_SERVER_ERROR; Hono's
    // `authenticated` middleware returns 401. The guide promises they're
    // identical, so the generated router must map an extractor throw to
    // UNAUTHORIZED (401), preserving the message.
    const router = trpc<Ctx, typeof app>(app, {
      ...default_options(),
      actor: () => {
        throw new Error("denied");
      },
    });
    const t = initTRPC.context<Ctx>().create();
    const caller = t.createCallerFactory(router)(make_ctx());
    const err = await caller.PressKey({ key: "5" }).catch((e) => e);
    expect(err).toBeInstanceOf(TRPCError);
    expect((err as TRPCError).code).toBe("UNAUTHORIZED");
    expect((err as TRPCError).message).toBe("denied");
    expect(getHTTPStatusCodeFromError(err as TRPCError)).toBe(401);
  });

  test("a non-Error actor deny still maps to UNAUTHORIZED (401)", async ({
    app,
  }) => {
    const router = trpc<Ctx, typeof app>(app, {
      ...default_options(),
      actor: () => {
        throw "nope"; // non-Error throw
      },
    });
    const t = initTRPC.context<Ctx>().create();
    const caller = t.createCallerFactory(router)(make_ctx());
    const err = await caller.PressKey({ key: "5" }).catch((e) => e);
    expect((err as TRPCError).code).toBe("UNAUTHORIZED");
    expect(getHTTPStatusCodeFromError(err as TRPCError)).toBe(401);
  });

  // A client speaking both tRPC and Hono/OpenAPI must see the same HTTP status
  // for the same framework error. tRPC serializes each mapped code to a
  // status via getHTTPStatusCodeFromError; assert it equals what Hono/OpenAPI
  // produce through the shared `toApiError` table — the one unavoidable
  // exception is StreamClosedError (410 Gone), which tRPC has no code for and
  // surfaces as 404 Not Found.
  describe("cross-transport wire-status parity", () => {
    const parity: ReadonlyArray<{
      label: string;
      throws: () => Error;
      trpcStatus: number;
      trpcCode: string;
      sameAsHono: boolean;
    }> = [
      {
        label: "ConcurrencyError",
        throws: () => new ConcurrencyError("tenant-acme", 0, [], 1),
        trpcStatus: 412,
        trpcCode: "PRECONDITION_FAILED",
        sameAsHono: true,
      },
      {
        label: "PreconditionError",
        throws: () =>
          new PreconditionError(
            "PressKey",
            { key: "5" },
            { stream: "tenant-acme", actor: { id: "u-1", name: "alice" } },
            {} as never,
            "calculator must be open"
          ),
        trpcStatus: 409,
        trpcCode: "CONFLICT",
        sameAsHono: true,
      },
      {
        label: "ValidationError",
        throws: () =>
          new ValidationError("PressKey", { key: "5" }, {
            issues: [],
          } as never),
        trpcStatus: 422,
        trpcCode: "UNPROCESSABLE_CONTENT",
        sameAsHono: true,
      },
      {
        label: "NonRetryableError",
        throws: () => new NonRetryableError("permanently busted"),
        trpcStatus: 400,
        trpcCode: "BAD_REQUEST",
        sameAsHono: true,
      },
      {
        label: "StreamClosedError (410 → 404, the documented exception)",
        throws: () => new StreamClosedError("tenant-acme"),
        trpcStatus: 404,
        trpcCode: "NOT_FOUND",
        sameAsHono: false,
      },
    ];

    for (const { label, throws, trpcStatus, trpcCode, sameAsHono } of parity) {
      test(`${label} → tRPC ${trpcCode} (HTTP ${trpcStatus})`, async ({
        app,
      }) => {
        const router = trpc<Ctx, typeof app>(app, default_options());
        const t = initTRPC.context<Ctx>().create();
        const caller = t.createCallerFactory(router)(make_ctx());
        const thrown = throws();
        vi.spyOn(app, "do").mockRejectedValueOnce(thrown);
        const err = await caller.PressKey({ key: "5" }).catch((e) => e);
        expect(err).toBeInstanceOf(TRPCError);
        expect(err.code).toBe(trpcCode);
        const wire = getHTTPStatusCodeFromError(err as TRPCError);
        expect(wire).toBe(trpcStatus);
        // Parity with the Hono/OpenAPI wire status via the shared table.
        const hono = toApiError(thrown).status;
        if (sameAsHono) {
          expect(wire).toBe(hono);
        } else {
          expect(hono).toBe(410); // Gone on REST
          expect(wire).toBe(404); // Not Found on tRPC — no 410 code
        }
      });
    }
  });

  describe("idempotency", () => {
    test("fresh key dispatches the handler and returns the snapshots", async ({
      app,
    }) => {
      const router = trpc<Ctx, typeof app>(app, {
        ...default_options(),
        idempotency: {
          store: new InMemoryIdempotencyStore(),
          keyFrom: (ctx) => ctx.idempotencyKey,
        },
      });
      const t = initTRPC.context<Ctx>().create();
      const caller = t.createCallerFactory(router)(
        make_ctx({ idempotencyKey: "fresh-1" })
      );

      const snapshots = await caller.PressKey({ key: "7" });
      expect(snapshots[0].event?.name).toBe("KeyPressed");
    });

    test("missing key throws BAD_REQUEST", async ({ app }) => {
      const router = trpc<Ctx, typeof app>(app, {
        ...default_options(),
        idempotency: {
          store: new InMemoryIdempotencyStore(),
          keyFrom: () => undefined,
        },
      });
      const t = initTRPC.context<Ctx>().create();
      const caller = t.createCallerFactory(router)(make_ctx());

      await expect(caller.PressKey({ key: "8" })).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
    });

    test("duplicate claim throws CONFLICT (original result not cached)", async ({
      app,
    }) => {
      const store = new InMemoryIdempotencyStore();
      const router = trpc<Ctx, typeof app>(app, {
        ...default_options(),
        idempotency: {
          store,
          keyFrom: (ctx) => ctx.idempotencyKey,
        },
      });
      const t = initTRPC.context<Ctx>().create();
      const caller = t.createCallerFactory(router)(
        make_ctx({ idempotencyKey: "dup-1" })
      );

      await caller.PressKey({ key: "1" });
      await expect(caller.PressKey({ key: "1" })).rejects.toMatchObject({
        code: "CONFLICT",
      });
    });

    test("a duplicate of a still-running call throws a retryable SERVICE_UNAVAILABLE, and is not lost when the original fails", async ({
      app,
    }) => {
      let fail!: () => void;
      const parked = new Promise<never>((_, reject) => {
        fail = () => reject(new Error("downstream down"));
      });
      const do_spy = vi.spyOn(app, "do").mockImplementationOnce(() => parked);
      const router = trpc<Ctx, typeof app>(app, {
        ...default_options(),
        idempotency: {
          store: new InMemoryIdempotencyStore(),
          keyFrom: (ctx) => ctx.idempotencyKey,
        },
      });
      const t = initTRPC.context<Ctx>().create();
      const caller = t.createCallerFactory(router)(
        make_ctx({ idempotencyKey: "slow-1" })
      );

      const original = caller.PressKey({ key: "5" });
      await expect(caller.PressKey({ key: "5" })).rejects.toMatchObject({
        code: "SERVICE_UNAVAILABLE",
      });

      fail();
      await expect(original).rejects.toMatchObject({
        code: "INTERNAL_SERVER_ERROR",
      });

      // The client retries as told, and the action runs this time.
      await caller.PressKey({ key: "5" });
      expect(do_spy).toHaveBeenCalledTimes(2);
      await expect(caller.PressKey({ key: "5" })).rejects.toMatchObject({
        code: "CONFLICT",
      });
    });
  });

  describe("authenticated (standalone export)", () => {
    test("injects the resolved actor onto downstream ctx", async () => {
      const t = initTRPC.context<{ uid: string }>().create();
      const authed = t.procedure.use(
        authenticated((ctx: { uid: string }) => ({
          id: ctx.uid,
          name: `user-${ctx.uid}`,
        }))
      );
      const router = t.router({
        whoami: authed.query(({ ctx }) => ctx.actor),
      });
      const caller = t.createCallerFactory(router)({ uid: "alice" });
      expect(await caller.whoami()).toEqual({
        id: "alice",
        name: "user-alice",
      });
    });

    test("runs the procedures behind it for the actor's tenant", async () => {
      const t = initTRPC.context<{ tenant: string }>().create();
      const authed = t.procedure.use(
        authenticated((ctx: { tenant: string }) => ({
          id: "a",
          name: "a",
          tenant: ctx.tenant,
        }))
      );
      const router = t.router({
        mine: authed.query(async () => {
          await Promise.resolve();
          return tenant();
        }),
      });
      const caller = t.createCallerFactory(router)({ tenant: "acme" });
      expect(await caller.mine()).toBe("acme");
    });

    test("propagates errors thrown by the extractor", async () => {
      const t = initTRPC.context<{ uid?: string }>().create();
      const authed = t.procedure.use(
        authenticated((ctx: { uid?: string }) => {
          if (!ctx.uid)
            throw new TRPCError({
              code: "UNAUTHORIZED",
              message: "no uid in ctx",
            });
          return { id: ctx.uid, name: ctx.uid };
        })
      );
      const router = t.router({
        whoami: authed.query(({ ctx }) => ctx.actor),
      });
      const caller = t.createCallerFactory(router)({});
      await expect(caller.whoami()).rejects.toMatchObject({
        code: "UNAUTHORIZED",
      });
    });
  });
});

describe("action input is parsed once", () => {
  // A transform that appends "!" — a second parse of the first parse's
  // output would store "a!!".
  const Shout = state({ Shout: z.object({ text: z.string() }) })
    .init(() => ({ text: "" }))
    .emits({ Shouted: z.object({ text: z.string() }) })
    .patch({ Shouted: ({ data }) => ({ text: data.text }) })
    .on({ Shout: z.object({ text: z.string().transform((s) => `${s}!`) }) })
    .emit((a) => ["Shouted", { text: a.text }])
    .build();
  const shout_test = fixture(act().withState(Shout));

  shout_test(
    "runs a transforming schema once, and resolvers see the parsed value",
    async ({ app }) => {
      const seen: unknown[] = [];
      const router = trpc<Ctx, typeof app>(app, {
        ...default_options(),
        stream: async (_action, input) => {
          seen.push(input);
          return "shout-1";
        },
      });
      const t = initTRPC.context<Ctx>().create();
      const caller = t.createCallerFactory(router)(make_ctx());
      const out = await caller.Shout({ text: "a" });
      expect(out[0].state.text).toBe("a!");
      expect(seen).toEqual([{ text: "a!" }]);
    }
  );

  shout_test(
    "runs a transforming schema once on the idempotent path",
    async ({ app }) => {
      const router = trpc<Ctx, typeof app>(app, {
        ...default_options(),
        idempotency: {
          store: new InMemoryIdempotencyStore(),
          keyFrom: () => "shout-k",
        },
      });
      const t = initTRPC.context<Ctx>().create();
      const caller = t.createCallerFactory(router)(make_ctx());
      const out = await caller.Shout({ text: "a" });
      expect(out[0].state.text).toBe("a!");
    }
  );
});
