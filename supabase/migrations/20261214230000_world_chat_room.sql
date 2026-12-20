INSERT INTO public.chess_clubs (slug, name, description, country_code, is_open, kind)
VALUES ('world-chat', 'World Chat', 'Worldwide chess discussion on ChessAZ.', 'ZZ', true, 'community')
ON CONFLICT (slug) DO NOTHING;

DO $guard$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.chess_clubs
    WHERE slug = 'world-chat' AND kind = 'community' AND is_open
  ) THEN
    RAISE EXCEPTION 'Existing world-chat is not an open community';
  END IF;
END;
$guard$;
