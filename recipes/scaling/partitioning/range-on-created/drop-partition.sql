-- =============================================================
-- RANGE-on-created partitioning — partition-drop archival
-- =============================================================
--
-- WARNING: this script is destructive. Running it without prior
-- cold-storage archival (step 2 of the three-phase pattern in
-- README.md) means the events in dropped partitions are GONE.
-- There is no per-row recovery — the only path back is your real
-- database backup, which is a long restore.
--
-- CONSISTENCY WARNING: `DROP PARTITION` deletes events. Act
-- reconstructs aggregate state via `app.load(stream)` by replaying
-- every event for the stream from version 1 forward. If you drop
-- a partition containing events for a stream that's still alive
-- (no tombstone or snapshot at or after the cutoff), the next
-- `load()` returns silently wrong state. The first SQL block in
-- this script is the pre-flight check that catches this case;
-- if it raises, abort the run and retire / snapshot the named
-- streams via `app.close()` (with `restart: true` to keep them live) first. Do not skip
-- the check. See README.md → "Consistency: retire or snapshot
-- before drop" for the full explanation.
--
-- Before wiring this into cron:
--
--   1. Verify the cold-storage dump step. The pg_dump call below
--      is commented out — operator wires their own destination
--      (S3, GCS, tape, whatever the retention policy says).
--   2. Run it once manually with a known-safe cutoff and inspect
--      the output. The script logs every partition it would
--      detach before it touches anything.
--   3. Confirm the regulator accepts partition-drop as physical
--      disposal in your jurisdiction. Some don't.
--
-- Placeholders this script expects:
--
--   {{schema}}   — schema name, e.g. "public"
--   {{table}}    — events table name, e.g. "events"
--   {{cutoff}}   — date in 'YYYY-MM-DD' form. Partitions whose
--                  upper bound is <= this date are eligible for
--                  drop. Computed by the caller, NOT this script,
--                  so the retention policy lives next to the cron.
--
-- Example cutoff calc (six-year retention, drop partitions fully
-- behind that boundary):
--
--   CUTOFF=$(date -u -d "6 years ago" +%Y-%m-01)
--
-- Run shape: substitute the placeholders, as for forward.sql, and
-- run it twice. The first run checks and detaches; the drop step
-- is skipped. Archive and verify the detached tables, then run it
-- again with `--set drop=1` to drop them:
--
--   render() {
--     sed -e "s|{{schema}}|public|g" -e "s|{{table}}|events|g" \
--         -e "s|{{cutoff}}|$CUTOFF|g" drop-partition.sql
--   }
--   render | psql --set ON_ERROR_STOP=1            # check + detach
--   # ... pg_dump each detached table, verify the copies ...
--   render | psql --set ON_ERROR_STOP=1 --set drop=1   # drop
--
-- =============================================================

\set ON_ERROR_STOP on

BEGIN;

-- =============================================================
-- Step 0 — consistency guard (DO NOT REMOVE).
-- =============================================================
--
-- For every stream that has events older than the cutoff, this
-- check confirms there is ALSO a tombstone or snapshot marker
-- on or after the cutoff. Streams that pass are either retired
-- (tombstone) or snapshotted forward (their `load()` won't reach
-- the dropped events). Streams that fail are the ones whose
-- aggregate state would be silently corrupted by the drop.
--
-- The expected output of this query is ZERO rows. Any rows mean
-- you must retire those streams via app.close() or snapshot them
-- via app.close([{ stream, restart: true }]) BEFORE re-running this script. The transaction
-- is rolled back if the check fails — no partition is touched.
DO $$
DECLARE
    unsafe_count int;
BEGIN
    SELECT count(DISTINCT e.stream)
    INTO unsafe_count
    FROM {{schema}}.{{table}} e
    WHERE e.created < '{{cutoff}}'::date
      AND NOT EXISTS (
        SELECT 1
        FROM {{schema}}.{{table}} guard
        WHERE guard.stream = e.stream
          AND guard.created >= '{{cutoff}}'::date
          AND guard.name IN ('__tombstone__', '__snapshot__')
      );

    IF unsafe_count > 0 THEN
        RAISE EXCEPTION
            'partition-drop aborted: % stream(s) have events before % '
            'with no tombstone or snapshot at or after that date. '
            'Dropping now would silently corrupt aggregate state on '
            'next load(). Run app.close() (restart: true keeps them live) on those '
            'streams first, then re-run this script.',
            unsafe_count,
            '{{cutoff}}';
    END IF;

    RAISE NOTICE
        'Consistency check passed: every stream with events before % '
        'has a tombstone or snapshot marker on or after that date.',
        '{{cutoff}}';
END
$$;

-- Build the list of partitions whose declared upper bound is
-- already <= the cutoff. pg_inherits + relpartbound is the
-- supported way to enumerate range partitions and their bounds
-- on PG 14+.
CREATE TEMP TABLE _drop_candidates AS
SELECT
    inhrelid::regclass         AS partition_oid,
    inhrelid                   AS partition_relid,
    pg_get_expr(c.relpartbound, c.oid) AS bound_expr,
    -- Range partitions store bounds as a parseable expression.
    -- Extract the upper bound by regex; for ranges shaped
    -- FOR VALUES FROM ('YYYY-MM-01') TO ('YYYY-MM-01') the
    -- captured group is the "TO" boundary.
    -- A timestamptz bound prints with its time and offset
    -- ('2025-07-01 00:00:00+00'), so match the date at its start.
    (regexp_match(
        pg_get_expr(c.relpartbound, c.oid),
        'TO \(''([0-9]{4}-[0-9]{2}-[0-9]{2})'
    ))[1]::date AS upper_bound
FROM pg_inherits i
JOIN pg_class c ON c.oid = i.inhrelid
WHERE i.inhparent = '{{schema}}.{{table}}'::regclass;

-- Diagnostic: show the operator what's about to be touched.
-- This is the safety check — if the count is wrong or the
-- cutoff is wrong, ABORT now before the DETACH runs.
SELECT
    partition_oid::text AS partition,
    bound_expr,
    upper_bound,
    upper_bound <= '{{cutoff}}'::date AS will_drop
FROM _drop_candidates
ORDER BY upper_bound;

-- Detach every partition that's fully behind the cutoff. DETACH
-- is metadata-only; the data still lives on disk in the
-- detached child table. CONCURRENTLY avoids blocking writers
-- to the parent table, at the cost of a short transaction
-- split. Use plain DETACH if your maintenance window allows it.
DO $$
DECLARE
    p_oid regclass;
BEGIN
    FOR p_oid IN
        SELECT partition_oid FROM _drop_candidates
        WHERE upper_bound <= '{{cutoff}}'::date
        ORDER BY upper_bound
    LOOP
        EXECUTE format(
            'ALTER TABLE {{schema}}.{{table}} '
            'DETACH PARTITION %s;',
            p_oid
        );
        RAISE NOTICE 'Detached %', p_oid;
    END LOOP;
END
$$;

COMMIT;


-- -------------------------------------------------------------
-- Cold-storage hook — OPERATOR WIRES THIS.
-- -------------------------------------------------------------
--
-- After DETACH, each former partition is a regular table whose
-- name follows the {{table}}_pYYYY_MM pattern. The cold-storage
-- copy must complete (and be verified) BEFORE the DROP TABLE
-- step below.
--
-- The recipe leaves this commented out because the destination
-- is operator-specific. A typical shape uses pg_dump from a
-- shell wrapper (NOT inside this SQL file — pg_dump is a
-- client-side tool):
--
--   for p in $(psql -At -c "SELECT relname FROM pg_class
--                          WHERE relname ~ '^{{table}}_p[0-9]{4}_[0-9]{2}$'
--                            AND NOT EXISTS (
--                              SELECT 1 FROM pg_inherits
--                              WHERE inhrelid = pg_class.oid
--                            )"); do
--     pg_dump \
--       --schema={{schema}} \
--       --table={{schema}}.$p \
--       --format=custom \
--       --file=/tmp/$p.dump
--     aws s3 cp /tmp/$p.dump s3://events-archive/{{table}}/$p.dump
--   done
--
-- Verify the upload (checksum, bytes-on-destination) before
-- running the DROP step. Once dropped there is no second chance.
-- =============================================================


-- -------------------------------------------------------------
-- Drop step — only run AFTER cold-storage archival is verified.
-- It runs only when the caller passes `--set drop=1`, so a run
-- without it stops after the detach and the archive can happen
-- in between.
-- -------------------------------------------------------------

\if :{?drop}
BEGIN;

DO $$
DECLARE
    rel record;
BEGIN
    -- Detached partitions are ordinary tables whose names still
    -- match the partition naming convention. Identify them by
    -- absence from pg_inherits (i.e. they no longer belong to
    -- the parent).
    FOR rel IN
        SELECT n.nspname, c.relname
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = '{{schema}}'
          -- Exactly the partition names forward.sql creates
          -- ({{table}}_pYYYY_MM). A LIKE '{{table}}_p%' would also
          -- match the migration backup, {{table}}_pre_partition.
          AND c.relname ~ '^{{table}}_p[0-9]{4}_[0-9]{2}$'
          AND c.relkind = 'r'
          AND NOT EXISTS (
              SELECT 1 FROM pg_inherits
              WHERE inhrelid = c.oid
          )
    LOOP
        EXECUTE format(
            'DROP TABLE %I.%I;',
            rel.nspname, rel.relname
        );
        RAISE NOTICE 'Dropped %.%', rel.nspname, rel.relname;
    END LOOP;
END
$$;

COMMIT;
\else
\echo 'Detach done; nothing dropped. Archive and verify the detached tables, then re-run with --set drop=1.'
\endif

-- =============================================================
-- After successful run:
--
--   - The events table no longer contains any rows from dropped
--     partitions.
--   - Disk space returns to the filesystem in one extent free.
--   - No VACUUM follow-up is needed; nothing was DELETEd.
--   - The cold-storage copy in S3 / GCS / tape is your only
--     remaining trace of the dropped data.
--
-- If something went wrong mid-run, see the recovery section in
-- README.md. The short version: detached-but-not-dropped
-- partitions are still on disk and can be re-attached with
-- ALTER TABLE ... ATTACH PARTITION as long as no concurrent
-- commit landed a duplicate id in the now-empty range.
-- =============================================================
