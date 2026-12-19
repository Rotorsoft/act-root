/**
 * Turns one store call into one line of a recording: what went in, what came
 * out, and when. Shared by record.mts (one app, one store) and machine.mts
 * (cells), so a call is written the same way in both.
 */
export type TraceRecord = Record<string, unknown>;

/** The store calls worth recording. */
export const TRACED = ["commit", "subscribe", "claim", "ack", "block", "reset", "unblock", "prioritize", "defer"];

/** The record of a finished call, or nothing when it did no work worth showing. */
export function trace_call(name: string, a: any[], out: unknown, started: number, t: number): TraceRecord | undefined {
  switch (name) {
    case "commit":
      return {
        t,
        op: "commit",
        events: (out as any[]).map((e) => {
          // A short human label when the payload has one (an agent's name, a ticket's title).
          const label = [e.data?.name, e.data?.title].find((v) => typeof v === "string");
          // The correlation id ties an action to everything its reactions commit after it.
          // Kept whole: an app's correlator may lead with a shared prefix (WolfDesk's starts with the actor).
          const correlation = e.meta?.correlation ? String(e.meta.correlation) : undefined;
          return { id: e.id, name: e.name, stream: e.stream, version: e.version, ...(correlation ? { correlation } : {}), ...(label ? { label: String(label).slice(0, 24) } : {}) };
        }),
        action: a[1]?.causation?.action?.name,
        actor: a[1]?.causation?.action?.actor?.name,
        cause: a[1]?.causation?.event?.id,
      };
    case "subscribe":
      if (!(a[0] as any[]).length) return;
      return {
        t,
        op: "subscribe",
        streams: (a[0] as any[]).map((s) => ({ stream: s.stream, lane: s.lane ?? "default", priority: s.priority ?? 0, mark: s.correlated_at })),
      };
    case "claim":
      if (!(out as any[]).length) return;
      return {
        t,
        started,
        op: "claim",
        lane: a[4] ?? "default",
        by: a[2],
        lease_ms: a[3],
        leases: (out as any[]).map((l) => ({ stream: l.stream, at: l.at, retry: l.retry, lagging: l.lagging })),
      };
    case "ack":
      return { t, op: "ack", leases: (a[0] as any[]).map((l) => ({ stream: l.stream, at: l.at, retry: l.retry, due: l.due, lane: l.lane })) };
    case "block":
      return { t, op: "block", leases: (a[0] as any[]).map((l) => ({ stream: l.stream, at: l.at, error: String(l.error ?? "") })) };
    case "reset":
    case "unblock":
    case "prioritize":
    case "defer":
      return { t, op: name, input: a[0], value: a[1], count: out };
  }
}
