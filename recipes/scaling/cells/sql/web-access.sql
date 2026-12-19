-- Keeps the tenants of one cell apart for requests: the database user they
-- connect as sees the rows of one tenant at a time, the one in `app.tenant`.
-- Run it as the user that owns the tables, once per cell and after the app has
-- seeded it. Running it again changes nothing.
--
--   {{schema}}  the cell, such as us1
--   {{table}}   the events table, `events` unless you changed it
--   {{web}}     the user that requests connect as
--
-- Workers connect as the owner, and Postgres doesn't apply policies to a
-- table's owner. So never use FORCE ROW LEVEL SECURITY here: it would hide
-- events from the reactions.

BEGIN;

GRANT USAGE ON SCHEMA "{{schema}}" TO "{{web}}";
GRANT SELECT, INSERT ON "{{schema}}"."{{table}}" TO "{{web}}";
GRANT UPDATE (pii) ON "{{schema}}"."{{table}}" TO "{{web}}"; -- app.forget
GRANT USAGE ON ALL SEQUENCES IN SCHEMA "{{schema}}" TO "{{web}}";
GRANT SELECT ON "{{schema}}"."{{table}}_tenants" TO "{{web}}"; -- checked by a commit
GRANT SELECT ON "{{schema}}"."{{table}}_streams" TO "{{web}}"; -- read by the metrics
GRANT SELECT ON "{{schema}}".invoices TO "{{web}}"; -- your read models

-- Without a tenant the setting is empty or missing, and matches nothing. A
-- stream without a ":" belongs to the cell, not to a tenant.
ALTER TABLE "{{schema}}"."{{table}}" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS one_tenant ON "{{schema}}"."{{table}}";
CREATE POLICY one_tenant ON "{{schema}}"."{{table}}" TO "{{web}}"
  USING (
    split_part(stream, ':', 1) = NULLIF(current_setting('app.tenant', true), '')
    AND strpos(stream, ':') > 0
  );

ALTER TABLE "{{schema}}"."{{table}}_streams" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS one_tenant ON "{{schema}}"."{{table}}_streams";
CREATE POLICY one_tenant ON "{{schema}}"."{{table}}_streams" TO "{{web}}"
  USING (
    split_part(stream, ':', 1) = NULLIF(current_setting('app.tenant', true), '')
    AND strpos(stream, ':') > 0
  );

ALTER TABLE "{{schema}}"."{{table}}_tenants" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS one_tenant ON "{{schema}}"."{{table}}_tenants";
CREATE POLICY one_tenant ON "{{schema}}"."{{table}}_tenants" TO "{{web}}"
  USING (tenant = NULLIF(current_setting('app.tenant', true), ''));

ALTER TABLE "{{schema}}".invoices ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS one_tenant ON "{{schema}}".invoices;
CREATE POLICY one_tenant ON "{{schema}}".invoices TO "{{web}}"
  USING (tenant = NULLIF(current_setting('app.tenant', true), ''));

COMMIT;
