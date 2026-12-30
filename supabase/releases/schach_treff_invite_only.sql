-- Closes the general Schach-Treff: from now on only an invitation link lets new people in.
-- Members stay, World Chat stays open. Run it only after migration 20261230010000 and the site
-- version that shows the invitation card. Production only after the owner's separate yes.
-- To open it again: UPDATE public.chess_clubs SET is_open = true WHERE slug = 'chessaz-deutsch';
BEGIN;
DO $check$ BEGIN
  IF to_regprocedure('private.invites_allowed(text,text,boolean)') IS NULL THEN
    RAISE EXCEPTION 'STOP: migration 20261230010000_schach_treff_invites is missing';
  END IF;
  -- Without an admin nobody could create a link, and the room would stay closed for everyone.
  IF NOT EXISTS (SELECT 1 FROM public.chess_club_members m JOIN public.chess_clubs c ON c.id = m.club_id
    WHERE c.slug = 'chessaz-deutsch' AND m.role = 'admin') THEN
    RAISE EXCEPTION 'STOP: Schach-Treff has no admin yet';
  END IF;
END $check$;
UPDATE public.chess_clubs SET is_open = false WHERE slug = 'chessaz-deutsch' AND kind = 'community';
COMMIT;
SELECT slug, CASE WHEN is_open THEN 'open' ELSE 'by invitation' END AS entry FROM public.chess_clubs WHERE slug IN ('chessaz-deutsch', 'world-chat') ORDER BY slug;
