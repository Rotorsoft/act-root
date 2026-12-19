-- Lets a person read some tenants of one cell, straight from Postgres, and
-- nothing else. Run it as the role the app connects with, once per cell and
-- after the app has seeded it. Running it again changes nothing.
--
--   {{schema}}   the cell, such as us1
--   {{table}}    the events table, `events` unless you changed it
--   {{readers}}  a group role every reader belongs to
--
-- The app's role owns the tables, and Postgres doesn't apply policies to a
-- table's owner. So never use FORCE ROW LEVEL SECURITY here: it would hide
-- events from the reactions.

BEGIN;

-- Who may read whom.
CREATE TABLE IF NOT EXISTS "{{schema}}".reader_grants (
  reader name NOT NULL,
  tenant text NOT NULL,
  PRIMARY KEY (reader, tenant)
);

GRANT USAGE ON SCHEMA "{{schema}}" TO "{{readers}}";
GRANT SELECT ON "{{schema}}".reader_grants TO "{{readers}}";
-- Every column but `pii`, so sensitive fields stay out of reach.
GRANT SELECT (id, name, data, stream, version, created, meta)
  ON "{{schema}}"."{{table}}" TO "{{readers}}";
GRANT SELECT ON "{{schema}}"."{{table}}_streams" TO "{{readers}}";
GRANT SELECT ON "{{schema}}".invoices TO "{{readers}}"; -- your read models

ALTER TABLE "{{schema}}".reader_grants ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS own_grants ON "{{schema}}".reader_grants;
CREATE POLICY own_grants ON "{{schema}}".reader_grants FOR SELECT TO "{{readers}}"
  USING (reader = current_user);

-- A stream without a ":" belongs to the cell, not to a tenant.
ALTER TABLE "{{schema}}"."{{table}}" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS granted_tenants ON "{{schema}}"."{{table}}";
CREATE POLICY granted_tenants ON "{{schema}}"."{{table}}" FOR SELECT TO "{{readers}}"
  USING (
    split_part(stream, ':', 1) = ANY (ARRAY(
      SELECT g.tenant FROM "{{schema}}".reader_grants g))
    AND strpos(stream, ':') > 0
  );

ALTER TABLE "{{schema}}"."{{table}}_streams" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS granted_tenants ON "{{schema}}"."{{table}}_streams";
CREATE POLICY granted_tenants ON "{{schema}}"."{{table}}_streams" FOR SELECT TO "{{readers}}"
  USING (
    split_part(stream, ':', 1) = ANY (ARRAY(
      SELECT g.tenant FROM "{{schema}}".reader_grants g))
    AND strpos(stream, ':') > 0
  );

ALTER TABLE "{{schema}}".invoices ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS granted_tenants ON "{{schema}}".invoices;
CREATE POLICY granted_tenants ON "{{schema}}".invoices FOR SELECT TO "{{readers}}"
  USING (tenant = ANY (ARRAY(
    SELECT g.tenant FROM "{{schema}}".reader_grants g)));

COMMIT;
