\set ON_ERROR_STOP on
\if :{?commit_catchup}
\else
  \set commit_catchup off
\endif

BEGIN;
-- Lock the Auth rows that can create profiles as well as the application data
-- and migration history. EXCLUSIVE still allows a plain read or pg_dump.
LOCK TABLE auth.users, auth.identities, supabase_migrations.schema_migrations
  IN EXCLUSIVE MODE NOWAIT;
SELECT format('LOCK TABLE %I.%I IN EXCLUSIVE MODE NOWAIT;', n.nspname, c.relname)
FROM pg_catalog.pg_class AS c
JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
WHERE n.nspname IN ('public', 'private')
  AND c.relkind IN ('r', 'p') AND NOT c.relispartition
ORDER BY n.nspname, c.relname
\gexec

\set catchup_in_transaction on
\set capture_baseline on
\ir verify_catchup.sql
\set baseline_json :history_json
\i :bundle_body
\set capture_baseline off
\ir verify_catchup.sql

\if :commit_catchup
  COMMIT;
\else
  ROLLBACK;
\endif
