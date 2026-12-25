export const regionLabels = {
 nrw: 'Nordrhein-Westfalen',
 ruhrgebiet: 'Ruhrgebiet',
 niederrhein: 'Niederrhein',
 mittelrhein: 'Mittelrhein',
 owl: 'Ostwestfalen-Lippe',
 muensterland: 'Münsterland',
 suedwestfalen: 'Südwestfalen',
 bochum: 'Bochum',
} as const;

export const categoryLabels = {
 landesverband: 'Landesverband',
 jugend_schule: 'Jugend & Schule',
 region: 'Regionen',
} as const;

export type NewsRegion = keyof typeof regionLabels;
export type NewsCategory = keyof typeof categoryLabels;
export type NewsLocale = 'de'|'en'|'az'|'tr'|'ua'|'ru';
export type News = {
 title: string;
 url: string;
 source: string;
 shortName: string;
 publishedAt: string | null;
} & ({ region: NewsRegion; category: NewsCategory } | { region: 'de'; category: 'deutschland' });
export type NewsState = {
 news: News[];
 now: number;
 updatedAt: string | null;
 sourcesOk: number | null;
 newsLoading: boolean;
 newsError: boolean;
 newsRefreshing?: boolean;
};

export const isRegion = (value: unknown): value is NewsRegion =>
 typeof value === 'string' && Object.hasOwn(regionLabels, value);
export const isCategory = (value: unknown): value is NewsCategory =>
 typeof value === 'string' && Object.hasOwn(categoryLabels, value);
export const isDate = (value: unknown): value is string =>
 typeof value === 'string' && Number.isFinite(Date.parse(value));

const locales = { de:'de-DE', en:'en-GB', az:'az-AZ', tr:'tr-TR', ua:'uk-UA', ru:'ru-RU' } as const;

const berlinCalendarDate = new Intl.DateTimeFormat('en-CA', {
 timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function isPublishedToday(value: string | null, now: number) {
 if (!isDate(value)) return false;
 const published = Date.parse(value);
 return published <= now && berlinCalendarDate.format(published) === berlinCalendarDate.format(now);
}

const berlinDay = (timestamp: number) => {
 const parts = Object.fromEntries(berlinCalendarDate.formatToParts(timestamp).map(({ type, value }) => [type, value]));
 return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)) / 86_400_000;
};

export function groupNewsByBerlinDate(items: readonly News[], now: number) {
 const groups: { label: 'Heute' | 'Diese Woche' | 'Früher'; items: News[] }[] = [
  { label: 'Heute', items: [] }, { label: 'Diese Woche', items: [] }, { label: 'Früher', items: [] },
 ];
 const today = berlinDay(now);
 for (const item of items) {
  const timestamp = item.publishedAt ? Date.parse(item.publishedAt) : NaN;
  const age = Number.isFinite(timestamp) && timestamp <= now ? today - berlinDay(timestamp) : NaN;
  groups[age === 0 ? 0 : age >= 1 && age <= 6 ? 1 : 2].items.push(item);
 }
 return groups.filter(group => group.items.length > 0);
}

const berlinDateAndTime = new Intl.DateTimeFormat('de-DE', {
 timeZone: 'Europe/Berlin',
 day: '2-digit', month: '2-digit', year: 'numeric',
 hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function formatAzerbaijaniDate(date: Date, clockOnly = false) {
 const { day, month, year, hour, minute } = Object.fromEntries(
  berlinDateAndTime.formatToParts(date).map(({ type, value }) => [type, value] as const),
 );
 const clock = `${hour}:${minute}`;
 return clockOnly ? clock : `${day}.${month}.${year.padStart(4, '0')}, ${clock}`;
}

type NewsTimeUnit = 'minute' | 'hour' | 'day';
type RelativeNewsFormatter = { format: (amount: number, unit: NewsTimeUnit) => string };

const azerbaijaniTimeUnits = { minute: 'dəqiqə', hour: 'saat', day: 'gün' } as const;
const azerbaijaniRelative: RelativeNewsFormatter = {
 format(amount, unit) {
  if (amount === 0) return 'indicə';
  if (amount === -1 && unit === 'day') return 'dünən';
  return `${Math.abs(amount)} ${azerbaijaniTimeUnits[unit]} ${amount < 0 ? 'əvvəl' : 'sonra'}`;
 },
};

export function newsDateFormats(language: NewsLocale) {
 const locale = locales[language];
 const number = new Intl.NumberFormat(locale);
 if (language === 'az') {
  return {
   clock: { format: (date: Date) => formatAzerbaijaniDate(date, true) },
   absolute: { format: formatAzerbaijaniDate },
   relative: azerbaijaniRelative,
   number,
  };
 }
 return {
  clock: new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' }),
  absolute: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Berlin' }),
  relative: new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }),
  number,
 };
}

export function relativeNewsTime(formatter: RelativeNewsFormatter, value: string, now: number) {
 const minutes = (Date.parse(value) - now) / 60_000;
 if (Math.abs(minutes) < 60) return formatter.format(Math.trunc(minutes), 'minute');
 if (Math.abs(minutes) < 24 * 60) return formatter.format(Math.trunc(minutes / 60), 'hour');
 return formatter.format(Math.trunc(minutes / (24 * 60)), 'day');
}
