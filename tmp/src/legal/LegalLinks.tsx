import { Link } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import type { Language } from '../translations';
import { legalOperator } from './operator';

const notice: Record<Language, [before: string, link: string]> = {
  de: ['Wie wir deine Daten verarbeiten, steht in der', 'Datenschutzerklärung'],
  en: ['How we process your data is explained in the', 'privacy policy'],
  az: ['Məlumatlarınızı necə emal etdiyimiz burada yazılıb:', 'Məxfilik siyasəti'],
  tr: ['Verilerinizi nasıl işlediğimiz burada açıklanır:', 'Gizlilik politikası'],
  ua: ['Як ми обробляємо ваші дані, описано тут:', 'Політика конфіденційності'],
  ru: ['Как мы обрабатываем ваши данные, написано здесь:', 'Политика конфиденциальности'],
};

/** German names in every language: "Impressum" has to be recognisable as such. */
export function LegalLinks({ className = '' }: { className?: string }) {
  if (!legalOperator) return null;
  const link = 'rounded px-1 py-1 text-neutral-400 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#9fb4c5]';
  return <div data-legal-links className={'flex flex-wrap items-center justify-center gap-x-3 text-[11px] leading-4 ' + className}>
    <Link className={link} to="/impressum">Impressum</Link>
    <Link className={link} to="/datenschutz">Datenschutz</Link>
  </div>;
}

/** Information for people who register. It is not a consent, so there is no checkbox. */
export function RegistrationPrivacyNotice() {
  const { language } = useLanguage();
  if (!legalOperator) return null;
  const [before, link] = notice[language];
  return <p data-registration-privacy className="mt-3 text-center text-sm max-md:text-xs text-neutral-400">
    {before} <Link className="text-neutral-200 underline underline-offset-4" to="/datenschutz">{link}</Link>
  </p>;
}
