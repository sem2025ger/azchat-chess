-- Account deletion on request (Art. 17 DSGVO).
-- Finished games belong to two players, and many tables reference profiles without
-- ON DELETE. The profile row therefore stays as an anonymous placeholder: every
-- personal value is removed, the opponent keeps the game. The server afterwards
-- soft-deletes the auth user, which clears e-mail, password, metadata and sessions.
BEGIN;

-- State of every deletion, so that a restart never forgets an open one. Finished rows stay:
-- they hold only the random id and show what to delete again after restoring a backup.
CREATE TABLE private.account_deletions (
  user_id uuid PRIMARY KEY,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
ALTER TABLE private.account_deletions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.account_deletions FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.erase_account(p_user uuid, p_confirm text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE
  who public.profiles%ROWTYPE;
  placeholder text;
  alias uuid := gen_random_uuid();
  rooms uuid[];
BEGIN
  SELECT * INTO who FROM public.profiles WHERE id = p_user FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'account_not_found' USING ERRCODE = '22023'; END IF;
  -- The server repeats the call after the auth step. It then clears whatever a
  -- request that was already running has written meanwhile, without new questions.
  IF who.role IS DISTINCT FROM 'deleted' THEN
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
  -- Rooms and events of other members keep their title unless it contains the old name.
  IF who.role IS DISTINCT FROM 'deleted' THEN
    UPDATE public.chess_clubs SET name = 'Schachraum' WHERE created_by = p_user AND kind = 'room' AND position(lower(who.username) IN lower(name)) > 0;
    UPDATE public.chess_clubs SET description = '' WHERE created_by = p_user AND kind = 'room' AND position(lower(who.username) IN lower(description)) > 0;
    UPDATE public.chess_club_events SET title = 'Turnier' WHERE created_by = p_user AND position(lower(who.username) IN lower(title)) > 0;
    UPDATE public.individual_tournament_drafts SET name = 'Turnier' WHERE organizer_id = p_user AND position(lower(who.username) IN lower(name)) > 0;
  END IF;
  UPDATE public.chess_clubs SET created_by = NULL WHERE created_by = p_user;

  DELETE FROM public.chess_club_message_reactions WHERE user_id = p_user;
  DELETE FROM public.chess_club_message_reports WHERE reporter_id = p_user;
  DELETE FROM public.chess_club_read_state WHERE user_id = p_user;
  DELETE FROM public.chess_club_invites WHERE created_by = p_user;
  DELETE FROM public.chess_club_event_participants WHERE user_id = p_user;
  DELETE FROM public.chess_club_tournament_entries WHERE user_id = p_user;
  rooms := ARRAY(SELECT m.club_id FROM public.chess_club_members m JOIN public.chess_clubs c ON c.id = m.club_id
    WHERE m.user_id = p_user AND c.kind IN ('room', 'dm'));
  DELETE FROM public.chess_club_members WHERE user_id = p_user;
  -- A private room or direct chat without any member left is of no use to anyone.
  DELETE FROM public.chess_clubs c WHERE c.id = ANY(rooms)
    AND NOT EXISTS (SELECT 1 FROM public.chess_club_members m WHERE m.club_id = c.id)
    AND NOT EXISTS (SELECT 1 FROM public.clubs_nrw_room_links l WHERE l.room_id = c.id);
  DELETE FROM public.chess_user_blocks WHERE p_user IN (blocker_id, blocked_id);
  -- Published recordings and unused uploads alike; the server removes the files.
  UPDATE public.schach_voice_files SET expires_at = now()
    WHERE path LIKE '%/' || p_user::text || '/%' AND (expires_at IS NULL OR expires_at > now());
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
  DELETE FROM spieler_admin.review_events WHERE user_id = p_user;

  -- The club keeps its board: solved puzzles move to an id that belongs to nobody.
  INSERT INTO public.kb_players(season, actor, club) SELECT season, alias, club FROM public.kb_players WHERE actor = p_user;
  UPDATE public.kb_solves SET actor = alias WHERE actor = p_user;
  DELETE FROM public.kb_players WHERE actor = p_user;

  -- Tournaments of other people keep their table, without the name.
  DELETE FROM public.individual_tournament_players p USING public.individual_tournament_events e
    WHERE e.id = p.event_id AND p.user_id = p_user AND e.status = 'registration';
  UPDATE public.individual_tournament_players p SET user_id = NULL, name = 'Geloescht ' || p.player_no
      || CASE WHEN EXISTS (SELECT 1 FROM public.individual_tournament_players o WHERE o.event_id = p.event_id
        AND o.player_no <> p.player_no AND lower(o.name) = 'geloescht ' || p.player_no)
        THEN ' ' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8) ELSE '' END
    WHERE p.user_id = p_user;
  DELETE FROM public.individual_tournament_drafts d WHERE d.organizer_id = p_user
    AND NOT EXISTS (SELECT 1 FROM public.individual_tournament_events e WHERE e.id = d.id);

  -- No direct messages to the placeholder and no public list of its games.
  INSERT INTO public.chess_chat_settings(user_id, dm_policy, hide_games) VALUES (p_user, 'none', true)
    ON CONFLICT (user_id) DO UPDATE SET dm_policy = 'none', hide_games = true, updated_at = now();

  IF who.role IS NOT DISTINCT FROM 'deleted' THEN RETURN; END IF;
  LOOP
    placeholder := 'Geloescht_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.profiles WHERE lower(username) = lower(placeholder));
  END LOOP;
  UPDATE public.profiles SET username = placeholder, role = 'deleted', country_code = NULL,
    rating_blitz = NULL, rating_rapid = NULL, rating_bullet = NULL, created_at = NULL WHERE id = p_user;
  INSERT INTO private.account_deletions(user_id) VALUES (p_user) ON CONFLICT (user_id) DO NOTHING;
END
$fn$;
REVOKE ALL ON FUNCTION public.erase_account(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.erase_account(uuid, text) TO service_role;

-- Deletions that are not finished yet; the server goes on with them after every start.
CREATE FUNCTION public.unfinished_account_deletions() RETURNS TABLE (user_id uuid, auth_deleted boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  RETURN QUERY SELECT a.user_id, u.id IS NULL OR u.deleted_at IS NOT NULL
    FROM private.account_deletions a LEFT JOIN auth.users u ON u.id = a.user_id
    WHERE a.finished_at IS NULL ORDER BY a.started_at LIMIT 50;
END
$fn$;

-- Last step: clears late writes once more and finishes only when the sign-in data and all
-- voice files are gone. Returns false while something is left.
CREATE FUNCTION public.complete_account_deletion(p_user uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM private.account_deletions a WHERE a.user_id = p_user) THEN
    RAISE EXCEPTION 'no_deletion' USING ERRCODE = '22023';
  END IF;
  PERFORM public.erase_account(p_user, '');
  IF EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_user AND u.deleted_at IS NULL)
    OR EXISTS (SELECT 1 FROM public.schach_voice_files f WHERE f.path LIKE '%/' || p_user::text || '/%') THEN RETURN false; END IF;
  UPDATE private.account_deletions a SET finished_at = coalesce(a.finished_at, now()) WHERE a.user_id = p_user;
  RETURN true;
END
$fn$;
REVOKE ALL ON FUNCTION public.unfinished_account_deletions(), public.complete_account_deletion(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.unfinished_account_deletions(), public.complete_account_deletion(uuid) TO service_role;

-- A game and a deletion of the same account wait for each other: erase_account locks the
-- profile first and then looks for a running game, a new game needs the same row.
CREATE FUNCTION private.refuse_game_of_deleted_account() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE player record;
BEGIN
  FOR player IN SELECT p.role FROM public.profiles p
    WHERE p.id IN ((NEW.state->'userIds'->>'w')::uuid, (NEW.state->'userIds'->>'b')::uuid) ORDER BY p.id FOR KEY SHARE LOOP
    IF player.role = 'deleted' THEN RAISE EXCEPTION 'account_deleted' USING ERRCODE = '42501'; END IF;
  END LOOP;
  RETURN NEW;
END
$fn$;
REVOKE ALL ON FUNCTION private.refuse_game_of_deleted_account() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER durable_games_account_guard BEFORE INSERT ON public.durable_games
  FOR EACH ROW EXECUTE FUNCTION private.refuse_game_of_deleted_account();

-- An access token that was issued before the deletion stays valid until it expires.
-- PostgREST runs this check before every request once the next migration switches it on.
CREATE FUNCTION public.refuse_deleted_account() RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'deleted') THEN
    RAISE EXCEPTION 'account_deleted' USING ERRCODE = '42501';
  END IF;
END
$fn$;
GRANT EXECUTE ON FUNCTION public.refuse_deleted_account() TO anon, authenticated, service_role;

COMMIT;
