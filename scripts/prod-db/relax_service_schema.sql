-- Throwaway rehearsal stack only. Supabase owns auth and storage; an older or
-- newer local version may enforce rules that production does not have.
DO $relax$
DECLARE item record;
BEGIN
  FOR item IN
    SELECT con.conrelid::regclass AS relation, con.conname
    FROM pg_constraint con JOIN pg_class c ON c.oid = con.conrelid
    WHERE con.contype = 'c' AND c.relnamespace IN ('auth'::regnamespace, 'storage'::regnamespace)
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', item.relation, item.conname);
  END LOOP;
  FOR item IN
    SELECT c.oid::regclass AS relation, a.attname
    FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
    WHERE c.relnamespace IN ('auth'::regnamespace, 'storage'::regnamespace)
      AND c.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped
      AND a.attnotnull AND a.attidentity = ''
      AND NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = c.oid AND i.indisprimary AND a.attnum = ANY (i.indkey))
  LOOP
    EXECUTE format('ALTER TABLE %s ALTER COLUMN %I DROP NOT NULL', item.relation, item.attname);
  END LOOP;
END
$relax$;
