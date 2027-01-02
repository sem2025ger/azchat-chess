import { useMemo, useState } from 'react';
import { ChevronDown, MapPin } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { supabase } from '../../services/supabase';
import { countryFlag, countryOptions } from '../../utils/country';

const copy = {
  en: { choose: 'Choose country', label: 'Country', none: 'No country', failed: 'The country was not saved. Please try again.' },
  de: { choose: 'Land wählen', label: 'Land', none: 'Kein Land', failed: 'Das Land wurde nicht gespeichert. Bitte versuche es noch einmal.' },
  ru: { choose: 'Выбрать страну', label: 'Страна', none: 'Без страны', failed: 'Страна не сохранилась. Попробуйте ещё раз.' },
  ua: { choose: 'Вибрати країну', label: 'Країна', none: 'Без країни', failed: 'Країну не збережено. Спробуйте ще раз.' },
  az: { choose: 'Ölkə seç', label: 'Ölkə', none: 'Ölkəsiz', failed: 'Ölkə yadda saxlanmadı. Yenidən cəhd edin.' },
  tr: { choose: 'Ülke seç', label: 'Ülke', none: 'Ülke yok', failed: 'Ülke kaydedilmedi. Lütfen tekrar deneyin.' },
} as const;

/** The country of the own account. Nothing is shown to other players until one is chosen. */
export default function CountryPicker({ value, onSaved }: { value?: string; onSaved: () => Promise<void> }) {
  const { language } = useLanguage();
  const words = copy[language];
  const options = useMemo(() => countryOptions(language), [language]);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const current = options.find(option => option.code === value);

  async function save(code: string) {
    setSaving(true);
    setFailed(false);
    try {
      const { error } = await supabase.rpc('set_my_country', { p_country: code || null });
      if (error) {
        console.error('Country was not saved:', error.code);
        setFailed(true);
      } else {
        await onSaved();
      }
    } catch (error) {
      console.error('Country was not saved:', error);
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return <>
    <label data-country-picker className={'relative inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.045] px-3 text-[12px] font-semibold normal-case tracking-normal text-[#c1d4c9] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-teal-300' + (saving ? ' opacity-60' : '')}>
      {current ? <span aria-hidden="true" className="text-[15px] leading-none">{countryFlag(current.code)}</span>
        : <MapPin size={12} aria-hidden="true" className="shrink-0 text-teal-300"/>}
      <span aria-hidden="true" className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">{current?.name ?? words.choose}</span>
      <ChevronDown size={14} aria-hidden="true" className="shrink-0"/>
      <select aria-label={words.label} value={current?.code ?? ''} disabled={saving} onChange={event => void save(event.target.value)}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
        <option value="">{words.none}</option>
        {options.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
      </select>
    </label>
    {failed && <p role="alert" className="w-full text-[12px] font-semibold normal-case tracking-normal text-rose-300">{words.failed}</p>}
  </>;
}
