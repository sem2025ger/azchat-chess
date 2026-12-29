-- Additive, compatible with the old server. Apply only after owner approval.
BEGIN;

ALTER TABLE public.matches ADD COLUMN game_kind text NOT NULL DEFAULT 'unknown'
  CHECK (game_kind IN ('matchmaking','challenge','private','tournament','unknown'));

-- At durable completion the original state still exists; compacted rows cannot
-- prove matchmaking. Ignore caller-supplied values, including forged kinds.
CREATE FUNCTION private.schachspur_set_kind() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' SET lock_timeout = '50ms' AS $fn$
DECLARE saved_state jsonb;
BEGIN
  NEW.game_kind := 'unknown';
  BEGIN
    SELECT d.state INTO saved_state
    FROM public.durable_games d
    WHERE d.match_id = NEW.id AND d.room_id::text = NEW.source_room_id
      AND NOT d.result_saved AND d.state ? 'moves';
    IF FOUND THEN
      NEW.game_kind := CASE
        WHEN NOT (saved_state ? 'isPrivate') THEN 'matchmaking'
        WHEN saved_state->'isPrivate' = 'true'::jsonb THEN 'private'
        WHEN saved_state->'isPrivate' = '"tournament"'::jsonb THEN 'tournament'
        WHEN saved_state->'isPrivate' = '"challenge"'::jsonb THEN 'challenge'
        ELSE 'unknown' END;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    NEW.game_kind := 'unknown';
  END;
  RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.schachspur_set_kind() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER schachspur_set_kind BEFORE INSERT ON public.matches
FOR EACH ROW EXECUTE FUNCTION private.schachspur_set_kind();

UPDATE public.matches m SET game_kind = 'challenge'
WHERE m.status = 'completed' AND EXISTS (
  SELECT 1 FROM public.chess_club_challenges ch
  WHERE ch.status = 'accepted' AND ch.room_id::text = m.source_room_id
    AND ((ch.created_by=m.white_id AND ch.accepted_by=m.black_id)
      OR (ch.created_by=m.black_id AND ch.accepted_by=m.white_id))
);

CREATE INDEX matches_schachspur_white_idx ON public.matches(white_id, completed_at DESC, id DESC)
  WHERE status='completed' AND completed_at IS NOT NULL;
CREATE INDEX matches_schachspur_black_idx ON public.matches(black_id, completed_at DESC, id DESC)
  WHERE status='completed' AND completed_at IS NOT NULL;

-- Only the definer RPCs may invoke this predicate. Callers must also enforce
-- the relevant membership / player scope and completed status.
CREATE FUNCTION private.schachspur_public_match(p_kind text, p_white uuid, p_black uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT COALESCE(p_kind IN ('matchmaking','challenge'), false)
    AND p_white IS NOT NULL AND p_black IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.chess_chat_settings s
      WHERE s.user_id IN (p_white,p_black) AND s.hide_games);
$fn$;
REVOKE ALL ON FUNCTION private.schachspur_public_match(text,uuid,uuid) FROM PUBLIC, anon, authenticated;

-- Berlin calendar days are 23 or 25 hours on DST transitions.
CREATE FUNCTION private.schachspur_berlin_bounds(p_now timestamptz)
RETURNS TABLE(day_start timestamptz,day_end timestamptz)
LANGUAGE sql STABLE SET search_path = '' AS $fn$
  SELECT ((p_now AT TIME ZONE 'Europe/Berlin')::date)::timestamp AT TIME ZONE 'Europe/Berlin',
    (((p_now AT TIME ZONE 'Europe/Berlin')::date)+1)::timestamp AT TIME ZONE 'Europe/Berlin';
$fn$;
REVOKE ALL ON FUNCTION private.schachspur_berlin_bounds(timestamptz) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.schachspur_summary(p_user uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE
  actor uuid := auth.uid();
  answer jsonb;
  v_day_start timestamptz;
  v_day_end timestamptz;
BEGIN
  IF actor IS NULL OR p_user IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id=p_user)
    OR (actor<>p_user AND NOT EXISTS (
      SELECT 1 FROM public.chess_club_members a JOIN public.chess_club_members b ON a.club_id=b.club_id
      WHERE a.user_id=actor AND b.user_id=p_user))
  THEN RETURN jsonb_build_object('state','unavailable'); END IF;
  IF actor<>p_user AND EXISTS (SELECT 1 FROM public.chess_chat_settings WHERE user_id=p_user AND hide_games)
  THEN RETURN jsonb_build_object('state','hidden'); END IF;

  SELECT bounds.day_start,bounds.day_end INTO v_day_start,v_day_end FROM private.schachspur_berlin_bounds(pg_catalog.now()) bounds;
  WITH visible AS MATERIALIZED (
    SELECT m.*, CASE WHEN m.white_id=p_user THEN m.black_id ELSE m.white_id END AS opponent_id
    FROM public.matches m
    WHERE m.status='completed' AND m.completed_at IS NOT NULL AND p_user IN (m.white_id,m.black_id)
      AND (actor IN (m.white_id,m.black_id) OR private.schachspur_public_match(m.game_kind,m.white_id,m.black_id))
  ), today_opponents AS (
    SELECT v.opponent_id, p.username AS name, count(*) AS games
    FROM visible v LEFT JOIN public.profiles p ON p.id=v.opponent_id
    WHERE v.completed_at >= v_day_start AND v.completed_at < v_day_end
    GROUP BY v.opponent_id,p.username
  )
  SELECT jsonb_build_object('state','ok','visible_only',actor<>p_user,
    'total',count(*),
    'wins',count(*) FILTER (WHERE winner_id=p_user),
    'draws',count(*) FILTER (WHERE result='1/2-1/2'),
    'losses',count(*) FILTER (WHERE winner_id IS NOT NULL AND winner_id<>p_user),
    'today',count(*) FILTER (WHERE completed_at >= v_day_start AND completed_at < v_day_end),
    'opponents',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',opponent_id,'name',name,'games',games)
       ORDER BY games DESC,name,opponent_id) FROM today_opponents),'[]'::jsonb),
    'name',(SELECT username FROM public.profiles WHERE id=p_user))
  INTO answer FROM visible;
  RETURN answer;
END $fn$;

CREATE FUNCTION public.schachspur_list(p_user uuid, p_before timestamptz DEFAULT NULL, p_before_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE
  actor uuid := auth.uid();
  answer jsonb;
BEGIN
  IF actor IS NULL OR p_user IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id=p_user)
    OR (actor<>p_user AND NOT EXISTS (
      SELECT 1 FROM public.chess_club_members a JOIN public.chess_club_members b ON a.club_id=b.club_id
      WHERE a.user_id=actor AND b.user_id=p_user))
  THEN RETURN jsonb_build_object('state','unavailable'); END IF;
  IF actor<>p_user AND EXISTS (SELECT 1 FROM public.chess_chat_settings WHERE user_id=p_user AND hide_games)
  THEN RETURN jsonb_build_object('state','hidden'); END IF;
  IF (p_before IS NULL) <> (p_before_id IS NULL) THEN
    RAISE EXCEPTION 'invalid_cursor' USING ERRCODE='22023';
  END IF;

  WITH selected AS MATERIALIZED (
    SELECT m.id,m.completed_at,p.username AS opponent,
      CASE WHEN m.white_id=p_user THEN 'w' ELSE 'b' END AS color,
      m.result,m.time_control
    FROM public.matches m LEFT JOIN public.profiles p ON p.id=CASE WHEN m.white_id=p_user THEN m.black_id ELSE m.white_id END
    WHERE m.status='completed' AND m.completed_at IS NOT NULL AND p_user IN (m.white_id,m.black_id)
      AND (actor IN (m.white_id,m.black_id) OR private.schachspur_public_match(m.game_kind,m.white_id,m.black_id))
      AND (p_before IS NULL OR (m.completed_at,m.id)<(p_before,p_before_id))
    ORDER BY m.completed_at DESC,m.id DESC LIMIT 26
  ), page AS (SELECT * FROM selected ORDER BY completed_at DESC,id DESC LIMIT 25)
  SELECT jsonb_build_object('state','ok','rows',COALESCE((SELECT jsonb_agg(to_jsonb(page)
    ORDER BY completed_at DESC,id DESC) FROM page),'[]'::jsonb),'has_more',(SELECT count(*)>25 FROM selected))
  INTO answer;
  RETURN answer;
END $fn$;

CREATE FUNCTION public.schachspur_game(p_user uuid,p_match uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE
  actor uuid := auth.uid();
  answer jsonb;
BEGIN
  IF actor IS NULL OR p_user IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id=p_user)
    OR (actor<>p_user AND NOT EXISTS (
      SELECT 1 FROM public.chess_club_members a JOIN public.chess_club_members b ON a.club_id=b.club_id
      WHERE a.user_id=actor AND b.user_id=p_user))
    OR (actor<>p_user AND EXISTS (SELECT 1 FROM public.chess_chat_settings WHERE user_id=p_user AND hide_games))
  THEN RETURN NULL; END IF;
  SELECT jsonb_build_object('match_id',m.id,'white_id',m.white_id,'black_id',m.black_id,
    'white_name',w.username,'black_name',b.username,'result',m.result,'termination_reason',m.termination_reason,
    'time_control',m.time_control,'completed_at',m.completed_at,'pgn',m.pgn,'initial_fen',m.initial_fen)
  INTO answer FROM public.matches m
  LEFT JOIN public.profiles w ON w.id=m.white_id LEFT JOIN public.profiles b ON b.id=m.black_id
  WHERE m.id=p_match AND m.status='completed' AND m.completed_at IS NOT NULL
    AND p_user IN (m.white_id,m.black_id)
    AND (actor IN (m.white_id,m.black_id) OR private.schachspur_public_match(m.game_kind,m.white_id,m.black_id));
  RETURN answer;
END $fn$;

REVOKE ALL ON FUNCTION public.schachspur_summary(uuid),public.schachspur_list(uuid,timestamptz,uuid),
  public.schachspur_game(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schachspur_summary(uuid),public.schachspur_list(uuid,timestamptz,uuid),
  public.schachspur_game(uuid,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.club_player_summary(p_user uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE
  actor uuid := auth.uid();
  answer jsonb;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
  IF p_user IS NULL OR (actor<>p_user AND NOT EXISTS (
    SELECT 1 FROM public.chess_club_members a JOIN public.chess_club_members b ON a.club_id=b.club_id
    WHERE a.user_id=actor AND b.user_id=p_user))
  THEN RAISE EXCEPTION 'not_allowed' USING ERRCODE='42501'; END IF;
  IF actor<>p_user AND EXISTS (SELECT 1 FROM public.chess_chat_settings WHERE user_id=p_user AND hide_games)
  THEN RETURN '{"completed_games":0,"last_games":[],"hidden":true}'::jsonb; END IF;
  WITH visible AS MATERIALIZED (
    SELECT m.* FROM public.matches m
    WHERE m.status='completed' AND m.completed_at IS NOT NULL AND p_user IN (m.white_id,m.black_id)
      AND (actor IN (m.white_id,m.black_id) OR private.schachspur_public_match(m.game_kind,m.white_id,m.black_id))
  )
  SELECT jsonb_build_object('completed_games',(SELECT count(*) FROM visible),
    'visible_only',actor<>p_user,
    'last_games',COALESCE((SELECT jsonb_agg(g.value ORDER BY g.completed_at DESC,g.id DESC) FROM (
      SELECT m.id,m.completed_at,jsonb_build_object('opponent',p.username,'time_control',m.time_control,
        'result',m.result,'color',CASE WHEN m.white_id=p_user THEN 'w' ELSE 'b' END) AS value
      FROM visible m LEFT JOIN public.profiles p ON p.id=CASE WHEN m.white_id=p_user THEN m.black_id ELSE m.white_id END
      ORDER BY m.completed_at DESC,m.id DESC LIMIT 3) g),'[]'::jsonb)) INTO answer;
  RETURN answer;
END $fn$;
REVOKE ALL ON FUNCTION public.club_player_summary(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.club_player_summary(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.club_chat_game_results(p_club uuid, p_since timestamptz DEFAULT NULL)
RETURNS TABLE (challenge_id uuid, message_id uuid, match_id uuid, white_id uuid, black_id uuid,
  white_name text, black_name text, result text, termination_reason text, time_control text,
  completed_at timestamptz, pgn text, initial_fen text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT ch.id,ch.message_id,m.id,m.white_id,m.black_id,pw.username,pb.username,
    m.result,m.termination_reason,m.time_control,m.completed_at,m.pgn,m.initial_fen
  FROM public.chess_club_challenges ch
  JOIN public.matches m ON m.source_room_id=ch.room_id::text
  LEFT JOIN public.profiles pw ON pw.id=m.white_id
  LEFT JOIN public.profiles pb ON pb.id=m.black_id
  WHERE ch.club_id=p_club AND ch.status='accepted' AND ch.room_id IS NOT NULL
    AND m.status='completed' AND m.completed_at IS NOT NULL AND m.result IS NOT NULL
    AND m.game_kind='challenge'
    AND ((ch.created_by=m.white_id AND ch.accepted_by=m.black_id)
      OR (ch.created_by=m.black_id AND ch.accepted_by=m.white_id))
    AND (p_since IS NULL OR m.completed_at>=p_since)
    AND EXISTS (SELECT 1 FROM public.chess_club_members mm WHERE mm.club_id=p_club AND mm.user_id=auth.uid())
    AND private.schachspur_public_match(m.game_kind,m.white_id,m.black_id)
  ORDER BY m.completed_at DESC LIMIT 50;
$fn$;
REVOKE ALL ON FUNCTION public.club_chat_game_results(uuid,timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.club_chat_game_results(uuid,timestamptz) TO authenticated;

COMMIT;
