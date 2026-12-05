-- =============================================================================
-- HASH-on-stream partitioning: forward migration
-- =============================================================================
--
-- What this file does
--   Converts an unpartitioned Act events table into one partitioned by
--   HASH (stream) with {{partitions}} child partitions. Streams table is
--   untouched.
--   The shared events_id_seq is preserved (advanced, never recreated).
--
-- Placeholders to substitute (use sed / envsubst before piping to psql)
--   {{schema}}      schema name (matches PostgresConfig.schema)
--   {{table}}       events table name (matches PostgresConfig.table)
--   {{partitions}}  partition count, in [2, 64] (run.sh defaults it to 16)
--
-- Pre-state
--   Regular (unpartitioned) table {{schema}}.{{table}} with the standard
--   Act events schema:
--     id serial PRIMARY KEY,
--     name text, data jsonb,
--     stream text, version int,
--     created timestamptz, meta jsonb, pii jsonb
--   Standard indexes (the ones PostgresStore.seed() creates):
--     UNIQUE (stream, version)                  -- {{table}}_stream_ix
--     (name)                                    -- {{table}}_name_ix
--     (created, id)                             -- {{table}}_created_id_ix
--     ((meta ->> 'correlation'))                -- {{table}}_correlation_ix
--     (stream, id) WHERE name =  '__snapshot__' -- {{table}}_snapshot_ix
--     (stream, id) WHERE name <> '__snapshot__' -- {{table}}_stream_id_ix
--   Sequence {{schema}}.{{table}}_id_seq owns the id column.
--   The new table copies its columns from this one (LIKE … INCLUDING
--   DEFAULTS), so a column seed() has widened, such as varchar to text,
--   arrives already widened; seed() can't alter a partition-key column.
--
-- Post-state
--   Partitioned table {{schema}}.{{table}} with composite PK (id, stream),
--   {{partitions}} hash partitions, the six standard indexes under their
--   standard names, and the sequence owned by its id column. The original
--   table is renamed to {{schema}}.{{table}}_pre_partition_backup, with its
--   indexes renamed to match, and left in place.
--
-- Tuning
--   The partition count is {{partitions}}. Acceptable range is [2, 64];
--   outside that you should reconsider whether HASH partitioning is the
--   right strategy. run.sh substitutes it from PARTITIONS (default 16).
--
-- Expected throughput
--   10k-30k rows/sec sustained copy on commodity PG 17 + NVMe SSD. For a
--   100M-row events table, plan for 1-3 hours of online copy in Phase 1.
--
-- Lock window
--   Phase 2's swap holds ACCESS EXCLUSIVE on {{schema}}.{{table}} for the
--   time it takes to drain late rows and rename two tables. Expect seconds
--   under low write load; minutes if Phase 1 ran for hours under heavy
--   write traffic.
--
-- Disk peak
--   2x the source events table during the copy window. Verify free disk
--   before starting.
--
-- =============================================================================

\set ON_ERROR_STOP on
BEGIN;

-- == Phase 1 ==
-- Build the partitioned shape and copy bulk data with reads and writes
-- flowing normally against {{schema}}.{{table}}.

-- Create the partitioned target table. Composite PK because PG requires
-- the partition key (stream) to be part of every unique constraint.
-- The partition key can't be altered later, and seed() widens a varchar
-- stream to text on boot. A store no current act-pg has booted still has
-- varchar columns, which LIKE would copy: refuse before anything runs.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = '{{schema}}' AND table_name = '{{table}}'
          AND column_name IN ('name', 'stream')
          AND data_type = 'character varying'
    ) THEN
        RAISE EXCEPTION 'name/stream are still varchar: boot the app once on a current act-pg, whose seed() widens them to text, then re-run';
    END IF;
END
$$;

-- The columns, their types, NOT NULLs and defaults (the id's nextval on the
-- shared sequence included) are copied from the live table, so they match
-- whatever seed() last made it.
CREATE TABLE "{{schema}}"."{{table}}_partitioned" (
    LIKE "{{schema}}"."{{table}}" INCLUDING DEFAULTS,
    PRIMARY KEY (id, stream)
) PARTITION BY HASH (stream);

-- Create the child partitions, one per MODULUS {{partitions}} / REMAINDER r
-- bucket, named {{table}}_p00, {{table}}_p01, ...
DO $$
BEGIN
    FOR r IN 0..{{partitions}} - 1 LOOP
        EXECUTE format(
            'CREATE TABLE %I.%I PARTITION OF %I.%I FOR VALUES WITH (MODULUS %s, REMAINDER %s)',
            '{{schema}}', '{{table}}_p' || lpad(r::text, 2, '0'),
            '{{schema}}', '{{table}}_partitioned', {{partitions}}, r
        );
    END LOOP;
END
$$;

-- Create partitioned indexes. PG propagates these to every child partition
-- automatically; each child gets its own physical B-tree.
CREATE UNIQUE INDEX "{{table}}_partitioned_stream_ix"
    ON "{{schema}}"."{{table}}_partitioned" (stream COLLATE pg_catalog."default", version);

CREATE INDEX "{{table}}_partitioned_name_ix"
    ON "{{schema}}"."{{table}}_partitioned" (name COLLATE pg_catalog."default");

CREATE INDEX "{{table}}_partitioned_created_id_ix"
    ON "{{schema}}"."{{table}}_partitioned" (created, id);

CREATE INDEX "{{table}}_partitioned_correlation_ix"
    ON "{{schema}}"."{{table}}_partitioned" ((meta ->> 'correlation') COLLATE pg_catalog."default");

CREATE INDEX "{{table}}_partitioned_snapshot_ix"
    ON "{{schema}}"."{{table}}_partitioned" (stream COLLATE pg_catalog."default", id)
    WHERE name = '__snapshot__';

CREATE INDEX "{{table}}_partitioned_stream_id_ix"
    ON "{{schema}}"."{{table}}_partitioned" (stream COLLATE pg_catalog."default", id)
    WHERE name <> '__snapshot__';

-- Bulk copy. PG routes each row to the correct child based on hash(stream).
-- This is the slow step. Reads and writes against the source continue normally.
INSERT INTO "{{schema}}"."{{table}}_partitioned" (id, name, data, stream, version, created, meta, pii)
SELECT id, name, data, stream, version, created, meta, pii
FROM "{{schema}}"."{{table}}";

-- == Phase 2 ==
-- Atomic swap. Acquires ACCESS EXCLUSIVE for the late-row drain and rename.

LOCK TABLE "{{schema}}"."{{table}}" IN ACCESS EXCLUSIVE MODE;

-- Drain late rows: anything that landed during the Phase 1 copy.
INSERT INTO "{{schema}}"."{{table}}_partitioned" (id, name, data, stream, version, created, meta, pii)
SELECT s.id, s.name, s.data, s.stream, s.version, s.created, s.meta, s.pii
FROM "{{schema}}"."{{table}}" s
LEFT JOIN "{{schema}}"."{{table}}_partitioned" p ON p.id = s.id AND p.stream = s.stream
WHERE p.id IS NULL;

-- Advance the shared sequence past the highest copied id. The sequence is
-- never recreated; only advanced. Recreating it would silently break the
-- framework's global id monotonicity invariant.
SELECT setval(
    '"{{schema}}"."{{table}}_id_seq"',
    GREATEST(
        (SELECT COALESCE(MAX(id), 0) FROM "{{schema}}"."{{table}}_partitioned"),
        (SELECT last_value FROM "{{schema}}"."{{table}}_id_seq")
    ),
    true
);

-- Rename: source becomes the backup, partitioned becomes the live table.
-- Renaming a table keeps its index names, so the indexes move too: the
-- backup's standard names step aside and the new table takes them. Left
-- alone, seed()'s CREATE INDEX IF NOT EXISTS would find each name on the
-- backup and never build the missing ones on the live table.
ALTER TABLE "{{schema}}"."{{table}}" RENAME TO "{{table}}_pre_partition_backup";
ALTER TABLE "{{schema}}"."{{table}}_partitioned" RENAME TO "{{table}}";
DO $$
DECLARE
    ix text;
    owner text;
BEGIN
    FOREACH ix IN ARRAY ARRAY['stream', 'name', 'created_id', 'correlation', 'snapshot', 'stream_id'] LOOP
        SELECT tablename INTO owner FROM pg_indexes
        WHERE schemaname = '{{schema}}' AND indexname = '{{table}}_' || ix || '_ix';
        IF owner IS NOT NULL THEN
            EXECUTE format('ALTER INDEX %I.%I RENAME TO %I', '{{schema}}',
                '{{table}}_' || ix || '_ix', owner || '_' || ix || '_ix');
        END IF;
        EXECUTE format('ALTER INDEX %I.%I RENAME TO %I', '{{schema}}',
            '{{table}}_partitioned_' || ix || '_ix', '{{table}}_' || ix || '_ix');
    END LOOP;
END
$$;

-- The sequence belongs to the live table's id from now on. Left owned by
-- the backup, dropping the backup would fail ("other objects depend on
-- it"), and dropping it with CASCADE would take the live id default along.
ALTER SEQUENCE "{{schema}}"."{{table}}_id_seq" OWNED BY "{{schema}}"."{{table}}".id;

COMMIT;

-- The migration is complete. Run the Phase 3 verification queries from the
-- README before declaring success and before dropping the backup table.
