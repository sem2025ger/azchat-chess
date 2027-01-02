-- Owner, 02.01.2027: a player chooses the country in the profile. Browsers may only read
-- profiles, so this function is the single way to write it, and only for the own account.
BEGIN;
CREATE FUNCTION public.set_my_country(p_country text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE
  chosen text := nullif(upper(btrim(p_country)), '');
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501'; END IF;
  -- ISO 3166-1, and XK for Kosovo. The same list is in tmp/src/utils/country.ts.
  IF chosen IS NOT NULL AND NOT (chosen ~ '^[A-Z]{2}$' AND chosen = ANY (string_to_array(
    'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW', ' '))) THEN
    RAISE EXCEPTION 'unknown_country' USING ERRCODE = '22023';
  END IF;
  -- A deleted account stays an empty placeholder.
  UPDATE public.profiles SET country_code = chosen WHERE id = auth.uid() AND role IS DISTINCT FROM 'deleted';
  IF NOT FOUND THEN RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501'; END IF;
  RETURN chosen;
END
$fn$;
REVOKE ALL ON FUNCTION public.set_my_country(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_my_country(text) TO authenticated;
COMMIT;
