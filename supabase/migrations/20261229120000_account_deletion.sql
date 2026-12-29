-- Account deletion on request (Art. 17 DSGVO).
-- Finished games belong to two players, and many tables reference profiles without
-- ON DELETE. The profile row therefore stays as an anonymous placeholder: every
-- personal value is removed, the opponent keeps the game. The server afterwards
-- soft-deletes the auth user, which clears e-mail, password, metadata and sessions.
BEGIN;

CREATE FUNCTION public.erase_account(p_user uuid, p_confirm text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE
  who public.profiles%ROWTYPE;
  placeholder text;
BEGIN
  SELECT * INTO who FROM public.profiles WHERE id = p_user FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'account_not_found' USING ERRCODE = '22023'; END IF;
  -- Repeated call after the auth step failed: nothing personal is left here.
  IF who.role = 'deleted' THEN RETURN; END IF;
  IF p_confirm IS DISTINCT FROM who.username THEN RAISE EXCEPTION 'confirmation_mismatch' USING ERRCODE = '22023'; END IF;

  IF EXISTS (SELECT 1 FROM public.durable_games g WHERE g.state->>'status' = 'active'
      AND p_user::text IN (g.state->'userIds'->>'w', g.state->'userIds'->>'b')) THEN
    RAISE EXCEPTION 'active_game' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.individual_tournament_events e JOIN public.individual_tournament_drafts d ON d.id = e.id
      WHERE d.organizer_id = p_user AND e.status NOT IN ('finished', 'cancelled'))
    OR EXISTS (SELECT 1 FROM public.team_tournament_roles r JOIN public.team_tournaments t ON t.id = r.tournament_id
      WHERE r.user_id = p_user AND r.role = 'organizer' AND t.status <> 'finished') THEN
    RAISE EXCEPTION 'active_tournament' USING ERRCODE = '22023';
  END IF;
  -- Needs a person: the only admin of a public community, or a player whose
  -- objection against publication must outlive the account.
  IF EXISTS (SELECT 1 FROM public.spieler_opt_out o WHERE o.user_id = p_user)
    OR EXISTS (SELECT 1 FROM public.chess_club_members m JOIN public.chess_clubs c ON c.id = m.club_id
      WHERE m.user_id = p_user AND m.role = 'admin' AND c.kind = 'community'
        AND NOT EXISTS (SELECT 1 FROM public.chess_club_members o WHERE o.club_id = m.club_id AND o.role = 'admin' AND o.user_id <> p_user)) THEN
    RAISE EXCEPTION 'manual_review' USING ERRCODE = '22023';
  END IF;

  -- A private room keeps an admin.
  UPDATE public.chess_club_members m SET role = 'admin'
    FROM (SELECT DISTINCT ON (o.club_id) o.club_id, o.user_id
      FROM public.chess_club_members mine
      JOIN public.chess_clubs c ON c.id = mine.club_id AND c.kind = 'room'
      JOIN public.chess_club_members o ON o.club_id = mine.club_id AND o.user_id <> p_user
      WHERE mine.user_id = p_user AND mine.role = 'admin'
        AND NOT EXISTS (SELECT 1 FROM public.chess_club_members a WHERE a.club_id = mine.club_id AND a.role = 'admin' AND a.user_id <> p_user)
      ORDER BY o.club_id, (o.role = 'moderator') DESC, o.joined_at, o.user_id) heir
    WHERE m.club_id = heir.club_id AND m.user_id = heir.user_id;

  -- Messages: same state as "message deleted"; the voice trigger queues the audio file.
  UPDATE public.chess_club_message_reports SET resolved_at = now()
    WHERE resolved_at IS NULL AND message_id IN (SELECT id FROM public.chess_club_messages WHERE author_id = p_user AND kind <> 'challenge');
  UPDATE public.chess_club_messages SET body = NULL, deleted_at = now(), deleted_by = p_user, hidden_at = NULL
    WHERE author_id = p_user AND deleted_at IS NULL AND kind <> 'challenge';
  UPDATE public.chess_club_challenges SET status = 'cancelled'
    WHERE status = 'open' AND p_user IN (created_by, target_user_id);
  UPDATE public.chess_clubs SET pinned_body = NULL, pinned_by = NULL, pinned_at = NULL WHERE pinned_by = p_user;
  UPDATE public.chess_clubs SET created_by = NULL WHERE created_by = p_user;

  DELETE FROM public.chess_club_message_reactions WHERE user_id = p_user;
  DELETE FROM public.chess_club_message_reports WHERE reporter_id = p_user;
  DELETE FROM public.chess_club_read_state WHERE user_id = p_user;
  DELETE FROM public.chess_club_invites WHERE created_by = p_user;
  DELETE FROM public.chess_club_event_participants WHERE user_id = p_user;
  DELETE FROM public.chess_club_tournament_entries WHERE user_id = p_user;
  DELETE FROM public.chess_club_members WHERE user_id = p_user;
  DELETE FROM public.chess_user_blocks WHERE p_user IN (blocker_id, blocked_id);
  DELETE FROM public.chessaz_feedback WHERE user_id = p_user;
  DELETE FROM public.chat_messages WHERE player_id = p_user;
  DELETE FROM public.matchmaking_queue WHERE player_id = p_user;
  DELETE FROM public.clubs_nrw_roles WHERE user_id = p_user;
  DELETE FROM public.clubs_nrw_members WHERE user_id = p_user;
  DELETE FROM public.spieltag_team_members WHERE user_id = p_user;
  DELETE FROM public.spieler_claims WHERE user_id = p_user;
  DELETE FROM public.team_tournament_organizers WHERE user_id = p_user;
  DELETE FROM public.team_tournament_roles WHERE user_id = p_user;
  DELETE FROM private.username_backfill_log WHERE user_id = p_user;

  -- Tournaments of other people keep their table, without the name.
  DELETE FROM public.individual_tournament_players p USING public.individual_tournament_events e
    WHERE e.id = p.event_id AND p.user_id = p_user AND e.status = 'registration';
  UPDATE public.individual_tournament_players SET user_id = NULL, name = 'Geloescht ' || player_no WHERE user_id = p_user;
  DELETE FROM public.individual_tournament_drafts d WHERE d.organizer_id = p_user
    AND NOT EXISTS (SELECT 1 FROM public.individual_tournament_events e WHERE e.id = d.id);

  -- No direct messages to the placeholder and no public list of its games.
  INSERT INTO public.chess_chat_settings(user_id, dm_policy, hide_games) VALUES (p_user, 'none', true)
    ON CONFLICT (user_id) DO UPDATE SET dm_policy = 'none', hide_games = true, updated_at = now();

  LOOP
    placeholder := 'Geloescht_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.profiles WHERE lower(username) = lower(placeholder));
  END LOOP;
  UPDATE public.profiles SET username = placeholder, role = 'deleted', country_code = NULL,
    rating_blitz = NULL, rating_rapid = NULL, rating_bullet = NULL, created_at = NULL WHERE id = p_user;
END
$fn$;
REVOKE ALL ON FUNCTION public.erase_account(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.erase_account(uuid, text) TO service_role;

COMMIT;
