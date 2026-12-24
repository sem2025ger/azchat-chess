\set QUIET 1
-- Read the catalog only. Print DDL that makes the service tables of the
-- throwaway rehearsal stack accept the rows of this database. Never run the
-- output against production.
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog;
-- New labels for enum types that both sides have.
SELECT format('DO $sync$ BEGIN IF to_regtype(%L) IS NOT NULL THEN ALTER TYPE %I.%I ADD VALUE IF NOT EXISTS %L; END IF; END $sync$;',
  format('%I.%I', n.nspname, t.typname), n.nspname, t.typname, e.enumlabel)
FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid JOIN pg_namespace n ON n.oid = t.typnamespace
WHERE n.nspname IN ('auth', 'storage')
ORDER BY n.nspname, t.typname, e.enumsortorder;
SELECT format('CREATE TABLE IF NOT EXISTS %I.%I (); GRANT ALL ON TABLE %I.%I TO postgres;',
  n.nspname, c.relname, n.nspname, c.relname)
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname IN ('auth', 'storage') AND c.relkind IN ('r', 'p')
ORDER BY n.nspname, c.relname;
-- A missing column of a service-defined type is held as text.
SELECT format('ALTER TABLE %I.%I ADD COLUMN IF NOT EXISTS %I %s;', n.nspname, c.relname, a.attname,
  CASE WHEN t.typnamespace = 'pg_catalog'::regnamespace THEN format_type(a.atttypid, a.atttypmod) ELSE 'text' END)
FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_type t ON t.oid = a.atttypid
WHERE n.nspname IN ('auth', 'storage') AND c.relkind IN ('r', 'p')
  AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = ''
ORDER BY n.nspname, c.relname, a.attnum;
COMMIT;
