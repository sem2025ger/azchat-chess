\set QUIET 1
\if :{?catchup_in_transaction}
\else
  BEGIN READ ONLY;
\endif
\if :capture_baseline
\set baseline_json '[]'
\endif

WITH additions(version, name) AS (
  VALUES
    ('20261214230000', 'world_chat_room'),
    ('20261215010000', 'schach_treff_voice_review'),
    ('20261216010000', 'klubbrett')
), production(version, name) AS (
  -- Production history read on 2026-12-24, after the 266d5c8 catch-up.
  VALUES
    ('20260713', 'completed_match_persistence_contract'),
    ('20260725000000', 'bootstrap_production_schema'),
    ('20260915000000', 'allow_timeout_termination_reason'),
    ('20261015232121', 'production_bootstrap_private_trigger'),
    ('20261015232213', 'add_fk_covering_indexes'),
    ('20261015232736', 'restrict_browser_table_privileges'),
    ('20261019215514', 'durable_active_games'),
    ('20261024032143', 'chessaz_deutsch_community_foundation'),
    ('20261024032151', 'chessaz_deutsch_tournament_calendar'),
    ('20261025163216', '20261025164000_schach_treff_private_usernames'),
    ('20261025173000', 'schach_treff_username_available'),
    ('20261025184000', 'schach_treff_pinned_message'),
    ('20261026140945', 'schach_treff_challenges'),
    ('20261026142707', 'schach_treff_private_rooms'),
    ('20261026145050', 'schach_treff_summary_and_challenge_recovery'),
    ('20261026145100', 'schach_treff_invite_limits'),
    ('20261026184317', 'spieler_v1'),
    ('20261026201936', 'spieler_review_privacy'),
    ('20261026210344', 'spieler_hide_abuse_limits'),
    ('20261026224500', 'clubs_nrw_v1'),
    ('20261027001000', 'spieler_clubs_nrw_fk'),
    ('20261027003816', 'spieltag_v1'),
    ('20261027015306', 'vorbereitung_v1'),
    ('20261027024137', 'vorbereitung_names_v1'),
    ('20261105154705', 'schach_treff_moderation'),
    ('20261105221809', 'team_tournaments_m1'),
    ('20261106034400', 'team_tournaments_m3_foundation'),
    ('20261111030000', 'team_tournaments_open_create'),
    ('20261112050000', 'schach_treff_v2_reactions_threads_feedback'),
    ('20261112070000', 'schach_treff_v2_stage2_dm_positions_results'),
    ('20261122230000', 'team_tournaments_online_foundation'),
    ('20261122233000', 'team_tournaments_online_play'),
    ('20261124045000', 'individual_tournament_drafts'),
    ('20261124060000', 'individual_tournament_lifecycle')
), current_history AS (
  SELECT m.version, m.name,
    encode(sha256(convert_to(to_jsonb(m)::text, 'UTF8')), 'hex') AS row_sha256
  FROM supabase_migrations.schema_migrations AS m
), baseline AS (
  SELECT version, name, row_sha256
  FROM jsonb_to_recordset(:'baseline_json'::jsonb) AS b(version text, name text, row_sha256 text)
), expected AS (
  SELECT version, name FROM baseline
  UNION ALL
  SELECT version, name FROM additions
), actual AS (
  SELECT version, name FROM current_history
)
SELECT
  (SELECT count(*) = 34 FROM current_history)
    AND NOT EXISTS (
      SELECT version, name FROM current_history EXCEPT SELECT version, name FROM production
    ) AS baseline_ok,
  (SELECT count(*) = 34 FROM baseline)
    AND (SELECT count(*) = 37 AND count(DISTINCT version) = 37 FROM expected)
    AND (SELECT count(*) = 37 FROM actual)
    AND NOT EXISTS (
      (SELECT * FROM expected EXCEPT ALL SELECT * FROM actual)
      UNION ALL
      (SELECT * FROM actual EXCEPT ALL SELECT * FROM expected)
    )
    AND NOT EXISTS (
      SELECT 1 FROM baseline JOIN current_history USING (version)
      WHERE baseline.row_sha256 IS DISTINCT FROM current_history.row_sha256
    ) AS history_ok,
  to_regclass('public.durable_games') IS NOT NULL
    AND to_regclass('public.chess_club_challenges') IS NOT NULL
    AND to_regclass('public.team_tournaments') IS NOT NULL
    AND to_regclass('public.individual_tournament_players') IS NOT NULL
    AND to_regclass('public.schach_voice_files') IS NOT NULL
    AND to_regclass('public.kb_seasons') IS NOT NULL
    AND EXISTS (SELECT 1 FROM public.chess_clubs WHERE slug = 'world-chat') AS tables_ok,
  (SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.version), '[]'::jsonb)
   FROM current_history AS m) AS history_json
\gset

\if :capture_baseline
  \if :baseline_ok
  \else
    DO $history_error$ BEGIN RAISE EXCEPTION 'Expected exactly the 34 known history rows'; END; $history_error$;
  \endif
\else
  \if :history_ok
  \else
    DO $history_error$ BEGIN RAISE EXCEPTION 'Migration history differs from the original 34 rows and 3 expected pairs'; END; $history_error$;
  \endif
  \if :tables_ok
  \else
    DO $history_error$ BEGIN RAISE EXCEPTION 'Required catch-up table missing'; END; $history_error$;
  \endif
\endif
\if :{?catchup_in_transaction}
\else
  COMMIT;
  \echo :history_json
\endif
