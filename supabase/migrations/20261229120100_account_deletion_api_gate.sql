-- Separate step on purpose: this setting concerns every request of the Data API, even while
-- account deletion is switched off. Apply it right before ACCOUNT_DELETION_ENABLED=true.
-- It does not cover Realtime and Storage. To undo it:
--   ALTER ROLE authenticator RESET pgrst.db_pre_request; NOTIFY pgrst, 'reload config';
BEGIN;
DO $hook$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_db_role_setting s JOIN pg_catalog.pg_roles r ON r.oid = s.setrole, unnest(s.setconfig) c
      WHERE r.rolname = 'authenticator' AND c LIKE 'pgrst.db_pre_request=%' AND c <> 'pgrst.db_pre_request=public.refuse_deleted_account') THEN
    RAISE EXCEPTION 'another db_pre_request is already configured';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticator') THEN
    ALTER ROLE authenticator SET pgrst.db_pre_request = 'public.refuse_deleted_account';
    NOTIFY pgrst, 'reload config';
  END IF;
END $hook$;
COMMIT;
