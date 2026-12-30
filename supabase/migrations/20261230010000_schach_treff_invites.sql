-- Schach-Treff by invitation (owner, 25.12.2026). This migration changes nothing for players: while
-- the community is open it needs no links. Closing it is a separate step right before the launch,
-- supabase/releases/schach_treff_invite_only.sql. World Chat and private rooms keep their rules.
BEGIN;

-- Rooms as before, and the general Schach-Treff once it is closed.
CREATE FUNCTION private.invites_allowed(p_kind text, p_slug text, p_is_open boolean) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = '' AS $fn$
  SELECT p_kind = 'room' OR (p_kind = 'community' AND p_slug = 'chessaz-deutsch' AND NOT p_is_open);
$fn$;
REVOKE ALL ON FUNCTION private.invites_allowed(text, text, boolean) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.create_club_invite(p_club_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE plain text;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM public.chess_club_members m JOIN public.chess_clubs c ON c.id = m.club_id
    WHERE m.club_id = p_club_id AND m.user_id = auth.uid() AND m.role IN ('admin', 'moderator')
      AND private.invites_allowed(c.kind, c.slug, c.is_open)) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_club_id::text, 2));
  IF (SELECT count(*) FROM public.chess_club_invites WHERE club_id = p_club_id AND expires_at > now() AND uses < max_uses) >= 10 THEN
    RAISE EXCEPTION 'invite_limit' USING ERRCODE = '23514';
  END IF;
  plain := encode(extensions.gen_random_bytes(16), 'hex');
  INSERT INTO public.chess_club_invites(club_id, created_by, token_hash)
    VALUES (p_club_id, auth.uid(), encode(sha256(convert_to(plain, 'UTF8')), 'hex'));
  RETURN plain;
END
$fn$;

CREATE OR REPLACE FUNCTION public.revoke_club_invites(p_club_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.chess_club_members m JOIN public.chess_clubs c ON c.id = m.club_id
    WHERE m.club_id = p_club_id AND m.user_id = auth.uid() AND m.role = 'admin'
      AND NOT c.is_open AND private.invites_allowed(c.kind, c.slug, c.is_open)) THEN
    RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501';
  END IF;
  -- Share the creation lock so a concurrently generated link has a defined order.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_club_id::text, 2));
  UPDATE public.chess_club_invites SET expires_at = now()
    WHERE club_id = p_club_id AND expires_at > now() AND uses < max_uses;
END
$fn$;

COMMIT;
