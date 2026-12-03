\set QUIET 1
BEGIN READ ONLY;
\if :check_existing
SELECT version FROM supabase_migrations.schema_migrations WHERE version IN ('20260713', '20260725000000', '20260915000000', '20261019215514', '20261025173000', '20261025184000', '20261026140945', '20261026142707', '20261026145050', '20261026145100', '20261026184317', '20261026201936', '20261026210344', '20261026224500', '20261027001000', '20261027003816', '20261027015306', '20261027024137', '20261105154705', '20261105221809', '20261106034400', '20261111030000', '20261112050000', '20261112070000', '20261122230000', '20261122233000', '20261124045000', '20261124060000') ORDER BY version;
\else
DO $verify$
DECLARE missing_count integer;
BEGIN
  SELECT count(*) INTO missing_count
  FROM (VALUES
    ('production_bootstrap_private_trigger'),
    ('add_fk_covering_indexes'),
    ('restrict_browser_table_privileges'),
    ('chessaz_deutsch_community_foundation'),
    ('chessaz_deutsch_tournament_calendar'),
    ('schach_treff_private_usernames'),
    ('completed_match_persistence_contract'),
    ('bootstrap_production_schema'),
    ('allow_timeout_termination_reason'),
    ('durable_active_games'),
    ('schach_treff_username_available'),
    ('schach_treff_pinned_message'),
    ('schach_treff_challenges'),
    ('schach_treff_private_rooms'),
    ('schach_treff_summary_and_challenge_recovery'),
    ('schach_treff_invite_limits'),
    ('spieler_v1'),
    ('spieler_review_privacy'),
    ('spieler_hide_abuse_limits'),
    ('clubs_nrw_v1'),
    ('spieler_clubs_nrw_fk'),
    ('spieltag_v1'),
    ('vorbereitung_v1'),
    ('vorbereitung_names_v1'),
    ('schach_treff_moderation'),
    ('team_tournaments_m1'),
    ('team_tournaments_m3_foundation'),
    ('team_tournaments_open_create'),
    ('schach_treff_v2_reactions_threads_feedback'),
    ('schach_treff_v2_stage2_dm_positions_results'),
    ('team_tournaments_online_foundation'),
    ('team_tournaments_online_play'),
    ('individual_tournament_drafts'),
    ('individual_tournament_lifecycle')
  ) AS expected(name)
  WHERE NOT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations m WHERE m.name = expected.name);
  IF missing_count <> 0 THEN
    RAISE EXCEPTION 'Migration history verification failed: % missing names', missing_count;
  END IF;
  IF to_regclass('public.durable_games') IS NULL
    OR to_regclass('public.chess_club_challenges') IS NULL
    OR to_regclass('public.team_tournaments') IS NULL
    OR to_regclass('public.individual_tournament_players') IS NULL THEN
    RAISE EXCEPTION 'Required catch-up table missing';
  END IF;
END
$verify$;
\endif
COMMIT;
