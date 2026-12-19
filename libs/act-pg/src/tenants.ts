// A frozen tenant's subscription, as `_resting` reads it.
export type Resting = {
  stream: string;
  source: string | null;
  at: number;
  retry: number;
  blocked: boolean;
  error: string | null;
  priority: number;
  lane: string;
  deferred_at: string | null;
  correlated_at: number | null;
  leased: boolean;
};

// The tenant a stream belongs to; `undefined` for a stream of the cell itself.
export const tenant_of = (stream: string): string | undefined => {
  const end = stream.indexOf(":");
  return end < 0 ? undefined : stream.slice(0, end);
};

// The one tenant whose streams a pattern can match, when its start says so:
// `^acme:` with nothing optional about it. A `|` anywhere may match others.
export const pattern_tenant = (pattern: string): string | undefined =>
  pattern.includes("|")
    ? undefined
    : /^\^([^\\.^$*+?()[\]{}:]+):(?![*+?{])/.exec(pattern)?.[1];

// SQLSTATEs the tenant check raises.
export const TENANT_UNKNOWN = "ACT01";
export const TENANT_FROZEN = "ACT02";

// Core prefixes the source stream with this to name its autoclose target.
const AUTOCLOSE_PREFIX = "__autoclose__:";

// SQL: the tenant of a reaction target; NULL for a target of the cell.
export const target_tenant = (column: string): string => {
  const stream = `replace(${column}, '${AUTOCLOSE_PREFIX}', '')`;
  return `CASE WHEN strpos(${stream}, ':') > 0 THEN split_part(${stream}, ':', 1) END`;
};
