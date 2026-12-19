// The tenant a stream belongs to; `undefined` for a stream of the cell itself.
export const tenant_of = (stream: string): string | undefined => {
  const end = stream.indexOf(":");
  return end < 0 ? undefined : stream.slice(0, end);
};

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
