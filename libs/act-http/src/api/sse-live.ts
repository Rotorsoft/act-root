import type { BroadcastChannel } from "../sse/broadcast.js";
import { resync_frame } from "../sse/frames.js";
import type { PatchMessage } from "../sse/types.js";
import { is_stream_of } from "./dispatch.js";
import { DEFAULT_SSE_MAX_PENDING_PER_CONNECTION } from "./sse-defaults.js";
import type { SettledSource, SseSettledFrame } from "./sse-settled.js";
import type { SseAccounting } from "./sse-wiring.js";

/** One stream a `$live` subscription follows, with the state it belongs to. */
export type LiveSource = { readonly state: string; readonly stream: string };

/**
 * Says whether the subscriber may see a source, given the state the channel
 * holds for it, and which state to open with; `undefined` sends none.
 */
export type SourceReader = (
  source: LiveSource,
  cached: unknown
) => Promise<{ readonly visible: boolean; readonly state?: unknown }>;

/**
 * A `$live` frame: one stream's cached state or patch, tagged with its state
 * and stream, or the targets a settle advanced.
 */
export type SseLiveFrame =
  | {
      readonly kind: "state";
      readonly state: string;
      readonly stream: string;
      readonly data: unknown;
    }
  | {
      readonly kind: "patch";
      readonly state: string;
      readonly stream: string;
      readonly data: unknown;
    }
  | SseSettledFrame;

/**
 * One `$live` subscription: the patches of every source stream and, with a
 * settled source, the targets each drain advanced, in one feed that takes
 * one slot of the connection cap.
 *
 * Every source starts with its cached state, or with what `read` returns. A
 * source `read` hides sends nothing, and is asked for again when it changes.
 * The subscription opens first, so a commit that lands during a load is queued
 * behind the state. The frames share one queue of `max_pending`. When a
 * stream's patch finds it full, that stream's pending frames give way to one
 * `_resync`, so its versions never skip silently and the other streams keep
 * theirs; the queue can run over by at most one such frame per stream. A settle
 * that finds it full joins the newest pending `settled` frame.
 */
export async function* run_live_subscription(
  // `any`: one channel carries every state; the frames are typed by the generators
  channel: BroadcastChannel<any>,
  sources: readonly LiveSource[],
  settled: SettledSource | undefined,
  accounting: SseAccounting | undefined,
  signal: AbortSignal | undefined,
  options: {
    maxPending?: number;
    on_cap_exceeded?: () => never;
    read?: SourceReader;
  } = {}
): AsyncGenerator<SseLiveFrame> {
  const acquired = accounting ? accounting.acquire() : false;
  if (accounting && !acquired) options.on_cap_exceeded?.();
  const max_pending =
    options.maxPending ?? DEFAULT_SSE_MAX_PENDING_PER_CONNECTION;
  const pending: SseLiveFrame[] = [];
  let resolve_wait: (() => void) | null = null;
  const wake = () => resolve_wait?.();
  const hidden = new Set<string>();
  const read = async (source: LiveSource, cached?: unknown) => {
    if (!options.read) return cached;
    const { visible, state } = await options.read(source, cached);
    if (visible) hidden.delete(source.stream);
    else hidden.add(source.stream);
    return state;
  };

  const enqueue_patch = (source: LiveSource, msg: PatchMessage<any>) => {
    if (pending.length < max_pending) {
      pending.push({ kind: "patch", ...source, data: msg });
      return wake();
    }
    for (let i = pending.length - 1; i >= 0; i--) {
      const frame = pending[i]!;
      if (frame.kind !== "settled" && frame.stream === source.stream)
        pending.splice(i, 1);
    }
    pending.push({ kind: "patch", ...source, data: resync_frame() });
    wake();
  };
  const on_acked = (acked: readonly { stream: string }[]) => {
    const targets = [...new Set(acked.map((l) => l.stream))];
    if (!targets.length) return;
    let last = pending.length - 1;
    while (last >= 0 && pending[last]!.kind !== "settled") last--;
    if (pending.length >= max_pending && last >= 0) {
      const frame = pending[last] as SseSettledFrame;
      pending[last] = {
        kind: "settled",
        data: { targets: [...new Set([...frame.data.targets, ...targets])] },
      };
    } else pending.push({ kind: "settled", data: { targets } });
    wake();
  };

  const unsubscribes = sources.map((source) =>
    channel.subscribe(source.stream, (msg) => enqueue_patch(source, msg))
  );
  settled?.on("acked", on_acked);
  signal?.addEventListener("abort", wake);
  try {
    // All read at open, so what is committed from here on comes as patches.
    const states = await Promise.all(
      sources.map((source) => read(source, channel.state(source.stream)))
    );
    for (const [i, source] of sources.entries())
      if (states[i] !== undefined)
        yield { kind: "state", ...source, data: states[i] };
    while (!signal?.aborted) {
      if (pending.length === 0) {
        await new Promise<void>((resolve) => {
          resolve_wait = resolve;
        });
        if (signal?.aborted) break;
      }
      const frame = pending.shift()!;
      if (frame.kind !== "settled" && hidden.has(frame.stream)) {
        await read(frame, null);
        if (hidden.has(frame.stream)) continue;
      }
      yield frame;
    }
  } finally {
    signal?.removeEventListener("abort", wake);
    for (const unsubscribe of unsubscribes) unsubscribe();
    settled?.off("acked", on_acked);
    if (acquired) accounting?.release();
  }
}

/**
 * The sources a `$live` request names, checked: every state must be one the
 * transport serves, every stream must match its state's pattern when it has
 * one, a stream belongs to one state, and the request must name something,
 * within `max_streams`. A state listed with no streams (`undefined`) names
 * none. Returns the refusal's message, or the sources with each stream once.
 */
export function live_sources(
  request: {
    readonly streams?: Readonly<Record<string, readonly string[] | undefined>>;
    readonly settled?: boolean;
  },
  served: ReadonlySet<string>,
  patterns: Readonly<
    Record<string, RegExp | ((stream: string) => boolean) | undefined>
  >,
  max_streams: number
): { sources: LiveSource[] } | { refused: string } {
  const sources = new Map<string, LiveSource>();
  for (const [state, streams] of Object.entries(request.streams ?? {})) {
    if (!streams) continue;
    if (!served.has(state)) return { refused: `no live state "${state}"` };
    for (const stream of streams) {
      const matches =
        typeof stream === "string" &&
        stream.length > 0 &&
        is_stream_of(state, stream, patterns);
      if (!matches)
        return { refused: `"${String(stream)}" is not a stream of ${state}` };
      const listed = sources.get(stream);
      if (listed && listed.state !== state)
        return {
          refused: `"${stream}" is listed under both ${listed.state} and ${state}`,
        };
      sources.set(stream, { state, stream });
    }
  }
  if (!sources.size && !request.settled)
    return { refused: "name at least one stream, or settled" };
  if (sources.size > max_streams)
    return {
      refused: `${sources.size} streams, more than the ${max_streams} a subscription follows`,
    };
  return { sources: [...sources.values()] };
}
