import { useEffect, useMemo, useState } from 'react';
import { analysisCopy } from './copy';
import { asPositionGame, loadOpeningCorpus, practicalAlternative, queryCorpus, type Corpus } from '../../utils/openingCorpus';
import { openingGame, openingMove } from '../../utils/openingTree';
import type { AnalysisLoad } from '../../utils/analysisWorkspace';
import type { PositionGame } from '../../services/positions';

const strings = {
  ru: { title:'Дебютное дерево', data:'Турнирная база', archive:'Выгрузки октябрь–ноябрь 2026', both:'Рейтинг обоих', share:'Частота', score:'Очки', actual:'Белые / ничья / чёрные', practical:'Практическая альтернатива', sample:'Только статистика; не оценка движка', no:'В этой выборке позиция не найдена', limit:'Индекс до 20-го хода', examples:'Партии по позиции', info:'Вариант с результатом в практике', popular:'Популярный ход', source:'Источник', full:'Вся выборка', book:'Справочник дебютов · без статистики' },
  en: { title:'Opening tree', data:'Tournament archive', archive:'October–November 2026 exports', both:'Both ratings', share:'Frequency', score:'Score', actual:'White / draw / black', practical:'Practical alternative', sample:'Game statistics only, not engine evaluation', no:'Position not found in this sample', limit:'Indexed through move 20', examples:'Games in this position', info:'Move with practical results', popular:'Popular move', source:'Source', full:'Entire sample', book:'Opening reference · no statistics' },
  de: { title:'Eröffnungsbaum', data:'Turnierarchiv', archive:'Exporte Oktober–November 2026', both:'Beide Elo', share:'Häufigkeit', score:'Punkte', actual:'Weiß / Remis / Schwarz', practical:'Praktische Alternative', sample:'Nur Partiestatistik, keine Engine-Bewertung', no:'Stellung in dieser Auswahl nicht gefunden', limit:'Bis zum 20. Zug indexiert', examples:'Partien zur Stellung', info:'Zug mit Praxisergebnissen', popular:'Beliebter Zug', source:'Quelle', full:'Gesamte Auswahl', book:'Eröffnungslexikon · ohne Statistik' },
  az: { title:'Debüt ağacı', data:'Turnir arxivi', archive:'Oktyabr–noyabr 2026 arxivi', both:'Hər iki reytinq', share:'Tezlik', score:'Xal', actual:'Ağ / heç-heçə / qara', practical:'Praktik alternativ', sample:'Yalnız statistika, mühərrik qiyməti deyil', no:'Bu seçimdə mövqe tapılmadı', limit:'20-ci gedişədək indekslənib', examples:'Mövqeyə uyğun partiyalar', info:'Praktik nəticəli gediş', popular:'Populyar gediş', source:'Mənbə', full:'Bütün seçim', book:'Debüt məlumatı · statistikasız' },
  tr: { title:'Açılış ağacı', data:'Turnuva arşivi', archive:'Ekim–Kasım 2026 dışa aktarımı', both:'Her iki reyting', share:'Sıklık', score:'Puan', actual:'Beyaz / beraberlik / siyah', practical:'Pratik alternatif', sample:'Sadece istatistik, motor değerlendirmesi değil', no:'Bu örneklemde konum bulunamadı', limit:'20. hamleye kadar indeksli', examples:'Konumdaki oyunlar', info:'Pratik sonuçları olan hamle', popular:'Popüler hamle', source:'Kaynak', full:'Tüm örneklem', book:'Açılış rehberi · istatistik yok' },
  ua: { title:'Дебютне дерево', data:'Турнірний архів', archive:'Експорти жовтень–листопад 2026', both:'Рейтинг обох', share:'Частота', score:'Очки', actual:'Білі / нічия / чорні', practical:'Практична альтернатива', sample:'Лише статистика, не оцінка рушія', no:'Позицію не знайдено у вибірці', limit:'Індекс до 20-го ходу', examples:'Партії за позицією', info:'Хід із практичним результатом', popular:'Популярний хід', source:'Джерело', full:'Уся вибірка', book:'Дебютний довідник · без статистики' },
};
export type TreeLanguage = keyof typeof strings;
type Props = { fen: string; language: TreeLanguage; onMove: (from:string,to:string,promotion?:string)=>unknown;
  onGame: (analysis: AnalysisLoad,game:PositionGame)=>void; reference: {san:string;from:string;to:string;promotion?:string}[]; };
const sortLabels = {ru:'Сортировка', en:'Sort', de:'Sortierung', az:'Sıralama', tr:'Sıralama', ua:'Сортування'};
const loc = { ru:'ru-RU', en:'en-GB', de:'de-DE', az:'az-AZ', tr:'tr-TR', ua:'uk-UA' };
function ResultBar({counts,language}:{counts:number[];language:TreeLanguage}) {
  const format = (v:number) => v.toLocaleString(loc[language],{maximumFractionDigits:1})+'%';
  const total = counts.reduce((a,b)=>a+b,0);
  const values = counts.map(v => total ? 100*v/total : 0);
  return <span className="az-result-cell">
    <span className="az-outcomes">{values.map((v,i)=><span key={i}>{format(v)}</span>)}</span>
    <span className="az-strip" aria-hidden="true">{counts.map((n,i)=><i key={i} style={{flex:n}} />)}</span>
  </span>;
}
export default function BroadcastTree({fen,language,onMove,onGame,reference}:Props) {
  const l = strings[language], words = analysisCopy[language];
  const [corpus,setCorpus] = useState<Corpus | 'error' | null>(null);
  const [retry,setRetry] = useState(0);
  const [rating,setRating] = useState(2400);
  const [sort,setSort] = useState<'newest'|'strongest'>('newest');
  const [page,setPage] = useState({fen,visible:8});
  const visible = page.fen===fen?page.visible:8;
  const setVisible = (value:number) => setPage({fen,visible:value});
  const [invalidFen,setInvalidFen] = useState<string>();
  const invalid = invalidFen===fen;
  useEffect(()=>{
    let current=true;
    loadOpeningCorpus().then(c=>{if(current)setCorpus(c);}).catch(()=>{if(current)setCorpus('error');});
    return ()=>{current=false;};
  },[retry]);
  const result = useMemo(()=>corpus && corpus !== 'error' ? queryCorpus(corpus,fen,rating,sort) : null,[corpus,fen,rating,sort]);
  const pct=(v:number)=>v>0&&v<0.05?'<' +(0.1).toLocaleString(loc[language])+'%':v.toLocaleString(loc[language],{maximumFractionDigits:1})+'%';
  const num=(v:number)=>v.toLocaleString(loc[language]);
  const alt=result && practicalAlternative(result.rows);
  const play=(san:string)=>{try { if(onMove(...openingMove(fen,san))===false)setInvalidFen(fen); } catch {setInvalidFen(fen);}};
  const fallback=reference.length>0 && <div className="az-reference"><small>{l.book}</small><div className="az-book">{reference.map(m=><button type="button" key={m.san} onClick={()=>play(m.san)}>{m.san}</button>)}</div></div>;
  if(corpus===null)return <p role="status">{words.loading}</p>;
  if(corpus==='error')return <><p role="alert">{words.loadError} <button type="button" onClick={()=>{setCorpus(null);setRetry(v=>v+1);}}>{words.retry}</button></p>{fallback}</>;
  return <section className="az-corpus" aria-label={l.title}>
    <div className="az-corpus-meta"><strong>{l.data}</strong><small>{l.archive} · {words.games}: {num(corpus.manifest.count)} · {l.limit}</small></div>
    <div className="az-filter az-corpus-filters">
      <label>{l.both}<select aria-label={l.both} value={rating} onChange={e=>{setRating(Number(e.target.value));setVisible(8);}}><option value="2400">2400+</option><option value="2500">2500+</option><option value="2600">2600+</option><option value="2700">2700+</option></select></label>
      <label>{sortLabels[language]}<select aria-label={sortLabels[language]} value={sort} onChange={e=>{setSort(e.target.value==='strongest'?'strongest':'newest');setVisible(8);}}><option value="newest">{language==='ru'?'Новые':language==='de'?'Neueste':language==='az'?'Yeni':language==='tr'?'En yeni':language==='ua'?'Нові':'Newest'}</option><option value="strongest">{language==='ru'?'Сильнейшие':language==='de'?'Stärkste':language==='az'?'Ən güclü':language==='tr'?'En güçlü':language==='ua'?'Найсильніші':'Strongest'}</option></select></label>
    </div>
    {invalid&&<p role="alert">{words.gameError}</p>}
    {!result?.matches.length ? <><p role="status">{l.no}</p>{fallback}</> : <>
      <div className="az-corpus-summary"><strong>{words.games}: {num(result.matches.length)}</strong><small>{l.actual}</small><ResultBar counts={result.outcomes} language={language}/></div>
      {result.rows.length>0&&<div className="az-stat-table" role="table" aria-label={l.title}>
        <div className="az-stat-row az-stat-header" role="row"><span role="columnheader">{language==='ru'?'Ход':language==='de'?'Zug':language==='az'?'Gediş':language==='tr'?'Hamle':language==='ua'?'Хід':'Move'}</span><span role="columnheader">{words.games}</span><span role="columnheader">{l.share}</span><span role="columnheader" title={l.actual}>{words.white} / = / {words.black}</span></div>
        {result.rows.map(row=><div className="az-stat-row" role="row" key={row.san}>
          <span role="cell"><button type="button" className="az-move" onClick={()=>play(row.san)}>{row.san}</button></span><span role="cell">{num(row.count)}</span><span role="cell">{pct(row.share)}</span><span role="cell"><ResultBar counts={row.outcomes} language={language}/></span>
        </div>)}
      </div>}
      {alt&&<div className="az-practical"><strong>{l.practical}</strong><div><button type="button" onClick={()=>play(alt.best.san)}>{alt.best.san} ↗</button><span>{l.score}: {pct(alt.best.score)} ({num(alt.best.count)}) · {l.popular} {alt.popular.san}: {pct(alt.popular.score)}</span></div><small>{l.sample} · {words.turn}: {fen.split(' ')[1]==='w'?words.white:words.black}</small></div>}
      <h3>{l.examples}</h3>
      {result.matches.slice(0,visible).map(match=>{
        const g=asPositionGame(match,fen);
        return <div key={g.id} className="az-example"><button type="button" className="az-game" onClick={()=>{try{onGame(openingGame(fen,g),g);}catch{setInvalidFen(fen);}}}><span>{g.white} <small>{g.whiteRating}</small> – {g.black} <small>{g.blackRating}</small></span><strong>{g.result}</strong><small>{g.date} · {g.event}</small></button><a href={g.sourceUrl} target="_blank" rel="noopener noreferrer" className="az-source-link" aria-label={l.source}>↗</a></div>;
      })}
      {result.matches.length>visible&&<button type="button" className="az-more" onClick={()=>setVisible(visible+8)}>{words.more}</button>}
    </>}
    <footer className="az-source"><a href="https://database.lichess.org/#broadcasts" target="_blank" rel="noopener noreferrer">Lichess Broadcast</a> · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a></footer>
  </section>;
}
