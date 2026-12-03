\set QUIET 1
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT format('SELECT %L, count(*) FROM %I.%I;', n.nspname || '.' || c.relname, n.nspname, c.relname)
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relkind IN ('r','p')
  AND (n.nspname IN ('public','private')
    OR (n.nspname = 'auth' AND c.relname IN ('users','identities'))
    OR (n.nspname = 'supabase_migrations' AND c.relname = 'schema_migrations'))
ORDER BY n.nspname, c.relname
\gexec
COMMIT;
