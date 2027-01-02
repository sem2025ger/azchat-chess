-- Owner, 02.01.2027: no flag until the player chooses a country.
-- The column default gave every new account 'AZ'. The site never had a way to choose a
-- country, so every stored 'AZ' comes from that default and says nothing about the player.
BEGIN;
ALTER TABLE public.profiles ALTER COLUMN country_code DROP DEFAULT;
UPDATE public.profiles SET country_code = NULL WHERE country_code = 'AZ';
COMMIT;
