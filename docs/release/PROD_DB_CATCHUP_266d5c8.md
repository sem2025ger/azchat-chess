# ChessAZ production database catch-up for 266d5c8

This is an owner runbook, not authorization to release. Target source: `266d5c8a9c9c001128e438cb9b6714c1c69aaafa`.

## Before release

- Confirm a fresh, restorable backup of Supabase project `kmwfvvliundhuovoakoa`. Record the backup identifier and recovery point.
- From the repository root, run `sha256sum supabase/releases/prod_catchup_266d5c8.sql`. The reviewed bundle must match `6803ba1e190732973af06f2d749cf31dcb5fe77665819e69a0cc437c5d9b0512`. Stop if it differs.
- Record the current Vercel production deployment ID for `azchat-chess` and the current Render commit for `chessaz-api`. Confirm that you can select those rollback targets.

## Release in this order

1. In the **production** Supabase project `kmwfvvliundhuovoakoa`, paste the complete SQL file into SQL Editor and run it once, as one query. Do not select or run only a portion. Confirm success through the final `COMMIT`. On any error (including `PREFLIGHT` or lock timeout), stop before deploying anything and preserve the error for investigation. Do not bypass the preflight or rerun blindly if the outcome is unclear.
2. Deploy commit `266d5c8` to Render service `chessaz-api` without changing environment variables or flags. Continue only if `/health` returns HTTP 200 and its `commit` is `266d5c8a9c9c001128e438cb9b6714c1c69aaafa`.
3. Deploy the same commit to Vercel project `azchat-chess` with `VITE_MAINTENANCE_MODE=true`. Confirm the deployment corresponds to the expected SHA and serves maintenance mode.
4. Turn maintenance off for that release and verify the resulting deployment serves the same commit. On a phone, log in, open the lobby, complete one game, and open Schach-Treff. If a check fails, re-enable maintenance and assess application rollback.

## Recovery

- A SQL error before commit rolls back the transaction; no partial schema or history changes should remain. If the editor disconnects and the commit status is unknown, stop and establish the database state before any retry or deployment.
- After commit, use **Render Rollback**, **Vercel Instant Rollback**, or re-enable maintenance as appropriate for an application issue. Leave the committed database in place unless the owner makes a separate recovery decision. The migrations also alter existing objects; this rehearsal does not prove that the older application is compatible with the new schema.
- Restore a database backup only as a last resort under a separate owner-approved recovery plan. A restore is not a harmless rollback: writes since the backup can be lost. Establish the affected write window and recovery plan before restoring.

## Rehearsal scope

The test uses disposable PostgreSQL 17 databases, the six supplied baseline migrations and synthetic history aliases. It checks all 49 new table names, all 28 history entries, repeat rejection, transaction rollback and the legacy duplicate constraint. It does not inspect a live Supabase project or prove compatibility with real production data.
