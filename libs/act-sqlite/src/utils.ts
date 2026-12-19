import { type Committed, type Schemas, ValidationError } from "@rotorsoft/act";

// Rows a query reads per round trip; the client holds one page at a time.
export const QUERY_PAGE_SIZE = 1000;

/**
 * The only in-memory URL libSQL serves from a single database. A bare
 * `:memory:` / `file::memory:` gives every connection a *private*
 * database, and the client is free to run consecutive statements on
 * different connections — `seed()`'s DDL then lands somewhere the next
 * `commit` cannot see, which surfaces as a successful commit followed
 * by "no such table: events" on readback.
 */
const SHARED_MEMORY_URL = "file::memory:?cache=shared";

/**
 * Recognize libSQL's in-memory URL forms: the bare `:memory:` alias and
 * the `file::memory:` URI it expands to, with or without a query string.
 * Mirrors `isInMemoryConfig` in `@libsql/core`.
 */
const is_in_memory_url = (url: string): boolean =>
  url === ":memory:" ||
  url === "file::memory:" ||
  url.startsWith("file::memory:?");

/**
 * Validate and normalize the configured URL.
 *
 * Two failures are turned into loud construction-time errors rather
 * than silent data loss: a missing URL (there is no safe default — a
 * store has to be told where to write) and an explicitly private
 * in-memory database (unusable, for the reason on
 * {@link SHARED_MEMORY_URL}). Every other in-memory spelling is
 * normalized to the shared-cache form so it actually round-trips.
 */
export const resolve_url = (url: unknown): string => {
  if (typeof url !== "string" || url.trim().length === 0)
    throw new ValidationError(
      'SqliteStore config — "url" is required and has no default. Use a file database ("file:myapp.db"), a remote libSQL server ("libsql://…" plus authToken), or ":memory:" for a process-wide shared in-memory database. For isolated throwaway state, prefer InMemoryStore from @rotorsoft/act',
      { url },
      "missing url"
    );
  if (url.startsWith("file::memory:?") && url.includes("cache=private"))
    throw new ValidationError(
      'SqliteStore config — a private in-memory database ("cache=private") cannot back a store: libSQL gives each connection its own database, so writes are accepted and then lost on the next statement. Use ":memory:" for the shared-cache database, a "file:" path, or InMemoryStore from @rotorsoft/act',
      { url },
      "private in-memory url"
    );
  return is_in_memory_url(url) ? SHARED_MEMORY_URL : url;
};

/**
 * Parse a JSON-encoded TEXT column. Dates stay ISO strings: the framework
 * revives them from the declared schema.
 */
export const parse_json = (raw: string): unknown => JSON.parse(raw);

/**
 * Maps an events row to a `Committed` event. `prefix` reads aliased
 * columns, such as the `t_` tail columns joined into a `query_stats` row.
 */
export const to_committed = <E extends Schemas>(
  row: Record<string, unknown>,
  prefix = ""
): Committed<E, keyof E> =>
  ({
    id: Number(row[`${prefix}id`]),
    stream: row[`${prefix}stream`] as string,
    version: Number(row[`${prefix}version`]),
    created: new Date(row[`${prefix}created`] as string),
    name: row[`${prefix}name`] as string,
    data: parse_json(row[`${prefix}data`] as string) as any,
    meta: parse_json(row[`${prefix}meta`] as string) as any,
  }) as Committed<E, keyof E>;

/**
 * SQLite extended result code for a UNIQUE constraint violation
 * (`SQLITE_CONSTRAINT_UNIQUE`). libsql surfaces it on the error's
 * `rawCode`.
 */
const SQLITE_CONSTRAINT_UNIQUE = 2067;

/**
 * Recognize a `(stream, version)` unique-constraint violation from a
 * libsql commit error. Detects via the extended result code when
 * present, falling back to the message text (`UNIQUE constraint failed`)
 * for drivers that surface only the message.
 */
export const is_unique_violation = (e: unknown): boolean => {
  const err = e as { rawCode?: number; message?: unknown };
  return (
    err?.rawCode === SQLITE_CONSTRAINT_UNIQUE ||
    (typeof err?.message === "string" &&
      err.message.includes("UNIQUE constraint failed"))
  );
};
