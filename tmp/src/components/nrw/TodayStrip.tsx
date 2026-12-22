import type { ReactNode } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { isPublishedToday, newsDateFormats, relativeNewsTime, type News, type NewsLocale, type NewsState } from './newsData';

type Kind = 'nrw' | 'bundesliga' | 'bochum' | 'calendar';

function TodayCard({ kind, tag, children }: { kind: Kind; tag: string; children: ReactNode }) {
 return <article className="nrw-v3-today-card" data-kind={kind}>
  <span className="nrw-v3-today-tag">{tag}</span>
  {children}
 </article>;
}

function CardContent({ title, meta, href, action }: { title: string; meta: string; href: string; action: string }) {
 return <>
  <h3 className="nrw-v3-today-title">{title}</h3>
  {meta && <p className="nrw-v3-today-meta">{meta}</p>}
  <a className="nrw-v3-today-action" href={href} target="_blank" rel="noopener noreferrer">
   {action}<ArrowUpRight size={14} aria-hidden="true"/>
  </a>
 </>;
}

const dateRank = (value: string | null) => value ? Date.parse(value) : -Infinity;
function newest(items: readonly News[]) {
 return items.reduce<News | undefined>((latest, item) =>
  !latest || dateRank(item.publishedAt) > dateRank(latest.publishedAt) ? item : latest, undefined);
}

export function TodayStrip({ state, language, tr, bundesligaUrl, calendarUrl, bochumDistrict }: {
 state: NewsState;
 language: NewsLocale;
 tr: (key: string) => string;
 bundesligaUrl: string;
 calendarUrl: string;
 bochumDistrict: { name: string; url: string; description: string };
}) {
 const { news, now, updatedAt, sourcesOk, newsLoading, newsError } = state;
 const formats = newsDateFormats(language);
 const newestNrw = newest(news.filter(item => item.region !== 'bochum'));
 const newestBochum = newest(news.filter(item => item.region === 'bochum'));
 const todayCount = news.filter(item => isPublishedToday(item.publishedAt, now)).length;
 const freshness = newsError && news.length ? tr('Nachrichten konnten nicht aktualisiert werden.')
  : updatedAt && sourcesOk && isPublishedToday(updatedAt, now)
   ? todayCount
    ? tr('Neue Meldungen heute: {count}').replace('{count}', formats.number.format(todayCount))
    : tr('Heute keine neuen Meldungen')
   : null;
 const update = updatedAt && sourcesOk !== null
  ? tr('Stand {time} · {count} Quellen')
   .replace('{time}', formats.clock.format(new Date(updatedAt)))
   .replace('{count}', formats.number.format(sourcesOk))
  : null;

 const story = (item: News | undefined, fallback?: ReactNode) => {
  if (newsLoading) return <div className="nrw-v3-today-skeleton" aria-hidden="true"><span/><span/><span/></div>;
  if (newsError) return <p className="nrw-v3-today-meta">{tr('Nachrichten gerade nicht verfügbar')}</p>;
  if (!item) return fallback ?? <p className="nrw-v3-today-meta">{tr('Nachrichten gerade nicht verfügbar')}</p>;
  const meta = [item.source, item.publishedAt && relativeNewsTime(formats.relative, item.publishedAt, now)].filter(Boolean).join(' · ');
  return <CardContent title={item.title} meta={meta} href={item.url} action={tr('Artikel öffnen')}/>;
 };

 return <section className="nrw-v3-today" aria-labelledby="nrw-v3-today-title">
  <div className="nrw-v3-today-heading">
   <h2 id="nrw-v3-today-title">{tr('Heute und diese Woche')}</h2>
   {update && updatedAt && <time dateTime={updatedAt} title={update + ' · ' + formats.absolute.format(new Date(updatedAt))}>
    {freshness ? freshness + ' · ' + formats.clock.format(new Date(updatedAt)) : update}
   </time>}
  </div>
  <div className="nrw-v3-today-grid" aria-busy={newsLoading}>
   <TodayCard kind="nrw" tag={tr('NRW')}>{story(newestNrw)}</TodayCard>
   <TodayCard kind="bundesliga" tag="Bundesliga"><CardContent title={tr('Schach-Bundesliga')}
    meta={tr('Tabellen, Runden und Ergebnisse')} href={bundesligaUrl} action={tr('Zur Bundesliga')}/></TodayCard>
   <TodayCard kind="bochum" tag={tr('Bochum')}>{story(newestBochum, <CardContent title={bochumDistrict.name}
    meta={tr(bochumDistrict.description)} href={bochumDistrict.url} action={tr('Zum Schachbezirk')}/>)}</TodayCard>
   <TodayCard kind="calendar" tag={tr('Kalender')}><CardContent title={tr('NRW-Turnierkalender')}
    meta={tr('Offizieller Kalender des Deutschen Schachbunds')} href={calendarUrl} action={tr('Zum Kalender')}/></TodayCard>
  </div>
 </section>;
}
