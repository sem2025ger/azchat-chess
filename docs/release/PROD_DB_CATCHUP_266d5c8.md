# ChessAZ production database catch-up for 266d5c8

This is an owner runbook, not authorization to release. Target source: `266d5c8a9c9c001128e438cb9b6714c1c69aaafa`.

## Before release
- Verify that merging this PR cannot assign a deployment to the public Vercel domain. Render auto-deploy must remain off. Preserve the active Vercel and Render deployments as rollback targets.
- Confirm GitHub's `production-db` environment restricts jobs to `main`, requires the owner's review, and has the URL and encryption secrets configured. Do not copy secret values into the run log or chat.
- Run the workflow first with `mode=backup-and-rehearse`. This is a separate approval, not approval to apply. Keep production writes quiescent during the backup and through the migration. Confirm the verified encrypted archive is retrievable in an approved location, record its SHA-256 and capture window, and retain it before continuing. The rehearsal must restore the data, migration history and custom signup trigger, and successfully apply the bundle on the disposable stack. Compare rollback clients with the new schema in isolation or agree up front to keep maintenance in place and use a forward fix.
- This repository is public; normal Actions artifacts are not private storage. Do not start a production backup until the archive destination and key custody are approved. Prefer restricted backup storage; never publish an unencrypted dump or share its passphrase.
- Confirm recovery scope: a logical database dump does not contain Storage file bytes or Supabase project configuration. Verify separate coverage if required; do not treat table counts alone as proof of full application recovery.

## Release in this order
1. Keep the public maintenance page in place. After separate owner approval, dispatch `mode=apply` on `main` with `confirm=APPLY 266d5c8`. It must create a fresh backup and pass the rehearsal again before the separately gated apply job. Require `APPLIED`, migration verification and 28 additional history records. On any failure, determine whether the transaction committed before retrying or deploying.
2. Deploy commit `266d5c8a9c9c001128e438cb9b6714c1c69aaafa` to Render service `chessaz-api`. Continue only if Render and `/health` identify that exact SHA and the endpoint returns HTTP 200.
3. Build that exact application revision for the Vercel production project as a **staged production deployment**, without assigning production domains. Verify the review URL is protected, `chessaz.de` still serves maintenance, and the staged frontend points to the intended API and database.
4. On the staged URL with authorized test accounts, on mobile, verify sign-in, lobby, one full two-player game with persisted result, and Schach-Treff feed, post, linked reply and opening the position in analysis. Stop on any failure. Promote that exact tested build only with owner approval, then check the public domain serves it and repeat basic availability checks.

## Recovery

- A SQL error before commit rolls back the transaction. An error in the checks after commit does not undo it; stop and establish database state before any retry or deployment.
- After commit, use **Render Rollback**, **Vercel Instant Rollback**, or re-enable maintenance as appropriate for an application issue. Leave the committed database in place unless the owner makes a separate recovery decision. The migrations also alter existing objects; this rehearsal does not prove that the older application is compatible with the new schema.
- Restore a database backup only as a last resort under a separate owner-approved recovery plan. A restore is not a harmless rollback: writes since the backup can be lost. Establish the affected write window and recovery plan before restoring.

## Existing CI rehearsal scope

The test uses disposable PostgreSQL 17 databases, the six supplied baseline migrations and synthetic history aliases. It checks all 49 new table names, all 28 history entries, repeat rejection, transaction rollback and the legacy duplicate constraint. It does not inspect a live Supabase project or prove compatibility with real production data.
