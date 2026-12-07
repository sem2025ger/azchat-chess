\set QUIET 1
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog;
DO $guard$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_trigger
    WHERE tgrelid = 'auth.users'::regclass
      AND tgname = 'on_auth_user_created' AND NOT tgisinternal
      AND tgenabled = 'O'
      AND tgfoid = 'private.handle_new_user()'::regprocedure
  ) THEN
    RAISE EXCEPTION 'Missing or unexpected ChessAZ signup trigger';
  END IF;
END
$guard$;
SELECT pg_catalog.pg_get_triggerdef(oid) || ';'
FROM pg_catalog.pg_trigger
WHERE tgrelid = 'auth.users'::regclass AND tgname = 'on_auth_user_created';
COMMIT;
