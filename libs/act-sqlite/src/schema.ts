import type { InStatement, ResultSet } from "@libsql/client";

type Exec = (stmt: InStatement) => Promise<ResultSet>;

// Creates the store's tables and indexes, and brings the ones an earlier
// version made up to date.
export async function seed_tables(exec: Exec): Promise<void> {
  // Columns that tables made by earlier versions lack. SQLite has no
  // `ADD COLUMN IF NOT EXISTS`; adding one that is there is an error.
  const column = (table: string, definition: string) =>
    exec(`ALTER TABLE ${table} ADD COLUMN ${definition}`).catch(() => {});

  await exec("PRAGMA journal_mode=WAL");
  await exec(`
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        stream TEXT NOT NULL,
        version INTEGER NOT NULL,
        name TEXT NOT NULL,
        data TEXT NOT NULL,
        meta TEXT NOT NULL,
        created TEXT NOT NULL,
        pii TEXT,
        UNIQUE(stream, version)
      )
    `);
  // Migration for tables created before pii_isolation.
  // SQLite's row format skips NULL columns, so events without sensitive
  // declarations pay zero extra bytes.
  await column("events", "pii TEXT");
  await exec("CREATE INDEX IF NOT EXISTS idx_events_stream ON events(stream)");
  await exec("CREATE INDEX IF NOT EXISTS idx_events_name ON events(name)");
  // Partial index over snapshot rows only, so the with_snaps "resume at
  // the latest snapshot" floor (MAX(id) WHERE stream=? AND
  // name='__snapshot__') is an O(log) lookup and costs nothing for
  // streams with no snapshot (the index has no rows for them).
  await exec(
    "CREATE INDEX IF NOT EXISTS idx_events_snapshot ON events(stream, id) WHERE name = '__snapshot__'"
  );
  // Complement of the snapshot index, and the one the drain fetch seeks
  // on: "this stream's non-snapshot events past the watermark", a
  // sargable `stream = ? AND id > ?`. The existing idx_events_stream is
  // stream-only and would walk every event of that stream. Partial over non-snapshot rows so the two
  // indexes partition the table rather than overlapping.
  await exec(
    "CREATE INDEX IF NOT EXISTS idx_events_stream_id ON events(stream, id) WHERE name <> '__snapshot__'"
  );
  await exec(`
      CREATE TABLE IF NOT EXISTS streams (
        stream TEXT PRIMARY KEY,
        source TEXT,
        at INTEGER NOT NULL DEFAULT -1,
        retry INTEGER NOT NULL DEFAULT -1,
        blocked INTEGER NOT NULL DEFAULT 0,
        error TEXT NOT NULL DEFAULT '',
        leased_by TEXT,
        leased_until TEXT,
        priority INTEGER NOT NULL DEFAULT 0,
        lane TEXT NOT NULL DEFAULT 'default',
        deferred_at TEXT,
        correlated_at INTEGER
      )
    `);
  // Migration for tables created before priority lanes.
  await column("streams", "priority INTEGER NOT NULL DEFAULT 0");
  // Migration for tables created before deferred reactions.
  await column("streams", "deferred_at TEXT");
  // Migration for tables created before drain lanes.
  await column("streams", "lane TEXT NOT NULL DEFAULT 'default'");
  // Migration for tables created before the work set.
  await column("streams", "correlated_at INTEGER");
  // Rows that predate the mark get one, at the log's head.
  // `claim` is mark-only now, so a row left at NULL would silently stop
  // being served, and correlate cannot rescue it — its checkpoint is long
  // past those events.
  //
  // Deliberately an over-estimate: it says "worth one look", not "there is
  // work here". The first drain pass claims each such stream once, fetches
  // its window, handles whatever is really there, and acks — after which
  // the watermark catches the mark and the stream leaves the claimable set
  // with an honest position. One extra cycle per pre-existing subscription,
  // paid once, in exchange for a schema step with no per-row probing.
  await exec(
    `UPDATE streams
       SET correlated_at = (SELECT COALESCE(MAX(id), -1) FROM events)
       WHERE correlated_at IS NULL`
  );
  // Correlate checkpoint, keyed per correlator.
  //
  // Its own table rather than a reserved subscription: a subscription row is
  // counted by every stream-scoped operator surface (prioritize / reset /
  // unblock / query_streams / blocked_streams) and would inflate those
  // counts.
  //
  // Keyed because correlators that look for different things read the log
  // for different reasons. One row let a worker running partial behaviour
  // inherit another's position, and would let one hold a lease the other
  // needs. The empty key is the shared row a caller with no correlator
  // reads, and the floor a brand-new key inherits.
  //
  // SQLite cannot drop a primary key, so migrating the older single-row shape
  // means rebuilding: copy the single row's checkpoint across as the shared
  // row, then swap the tables. Guarded on the old `id` column, so a seed
  // against either shape converges and the checkpoint survives.
  const correlated_columns = await exec("PRAGMA table_info(correlated)");
  const legacy = correlated_columns.rows.some((r) => r.name === "id");
  if (legacy) {
    await exec(`
        CREATE TABLE IF NOT EXISTS correlated_keyed (
          key TEXT PRIMARY KEY,
          at INTEGER NOT NULL DEFAULT -1,
          leased_by TEXT,
          leased_until INTEGER
        )
      `);
    await exec(
      "INSERT OR IGNORE INTO correlated_keyed (key, at) SELECT '', at FROM correlated WHERE id = 0"
    );
    await exec("DROP TABLE correlated");
    await exec("ALTER TABLE correlated_keyed RENAME TO correlated");
  } else {
    await exec(`
        CREATE TABLE IF NOT EXISTS correlated (
          key TEXT PRIMARY KEY,
          at INTEGER NOT NULL DEFAULT -1,
          leased_by TEXT,
          leased_until INTEGER
        )
      `);
  }
  await exec("INSERT OR IGNORE INTO correlated (key) VALUES ('')");
  await exec(
    "CREATE INDEX IF NOT EXISTS idx_streams_claim ON streams(blocked, priority DESC, at)"
  );
  // The correlated set IS the index: it holds only streams with
  // work, so `claim` scans candidates instead of every subscription. A
  // stream leaves when `ack` advances `at` to `correlated_at`, and re-enters
  // when correlate raises the mark.
  await exec(
    "CREATE INDEX IF NOT EXISTS idx_streams_correlated_at ON streams(lane, priority DESC, at) WHERE blocked = 0 AND at < correlated_at"
  );
  // The same set without the lane prefix. SQLite can only use an index for
  // ORDER BY when the leading columns are constrained, so a claim with no
  // lane filter — the shape every app that never calls `.withLane` issues —
  // could not use the index above and fell back to sorting the whole
  // eligible set. With this one the scan stops at `lagging + leading` rows.
  await exec(
    "CREATE INDEX IF NOT EXISTS idx_streams_correlated_at_any_lane ON streams(priority DESC, at) WHERE blocked = 0 AND at < correlated_at"
  );
  // Lane filter index.
  await exec("CREATE INDEX IF NOT EXISTS idx_streams_lane ON streams(lane)");
}

export async function drop_tables(exec: Exec): Promise<void> {
  await exec("DROP TABLE IF EXISTS events");
  await exec("DROP TABLE IF EXISTS streams");
  await exec("DROP TABLE IF EXISTS correlated");
}
