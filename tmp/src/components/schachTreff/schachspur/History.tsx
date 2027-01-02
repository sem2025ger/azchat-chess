import { useCallback, useEffect, useRef, useState } from 'react';
import { X, ChevronLeft, ChevronRight, Maximize2, Minimize2 } from 'lucide-react';
import { supabase } from '../../../services/supabase';
import { useOptionalLanguage } from '../../../context/LanguageContext';
import { useSchachTreffCopy } from '../copy';
import { GameViewer } from '../v2/Stage2';
import type { ChatGameResult } from '../v2/core';
import { nameStyle } from '../v2/Parts';
import { useSchachspurCopy } from './copy';
import './style.css';

type ResultState = 'ok' | 'hidden' | 'unavailable';
type Summary = { state: ResultState; name?: string; visible_only?: boolean; total?: number; today?: number; wins?: number; draws?: number; losses?: number; opponents?: { id: string; name: string | null; games: number }[] };
type Row = { id: string; completed_at: string; opponent: string | null; color: 'w' | 'b'; result: string; time_control: string };
type Cursor = { completed_at: string; id: string } | null;
type Page = { state: ResultState; rows?: Row[]; has_more?: boolean };
type Data = { summary: Summary; page: Page };

export function SchachspurHistory({ userId, username, windowControls = false }: { userId: string; username: string; windowControls?: boolean }) {
  const c = useSchachspurCopy(), t = useSchachTreffCopy();
  const locale = useOptionalLanguage()?.language ?? 'de';
  const date = new Intl.DateTimeFormat(locale === 'ua' ? 'uk' : locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Berlin' });
  const [expanded, setExpanded] = useState(false);
  const [cursors, setCursors] = useState<Cursor[]>([null]);
  const [data, setData] = useState<Data | null>(null);
  const [error,setError] = useState(false);
  const [retry,setRetry] = useState(0);
  const [viewer,setViewer] = useState<ChatGameResult | null>(null);
  const [gamePending,setGamePending] = useState<string | null>(null);
  const [gameError,setGameError] = useState(false);
  const gameRequest = useRef<AbortController | null>(null);
  const gameTrigger = useRef<HTMLButtonElement | null>(null);
  const cursor = cursors[cursors.length-1];
  useEffect(() => {
    const abort = new AbortController();
    let active = true;
    Promise.all([
      supabase.rpc('schachspur_summary',{p_user:userId}).abortSignal(abort.signal),
      supabase.rpc('schachspur_list',{p_user:userId,p_before:cursor?.completed_at ?? null,p_before_id:cursor?.id ?? null}).abortSignal(abort.signal),
    ]).then(([summary,page]) => {
      if (!active) return;
      if (summary.error || page.error || !summary.data?.state || !page.data?.state) setError(true);
      else setData({ summary:summary.data as Summary, page:page.data as Page });
    }, () => { if (active) setError(true); });
    return () => { active=false; abort.abort(); };
  },[userId,cursor,retry]);
  useEffect(() => () => gameRequest.current?.abort(), []);
  const selectGame = useCallback(async (id:string, trigger:HTMLButtonElement) => {
    gameRequest.current?.abort();
    const abort = new AbortController();
    gameRequest.current = abort;
    gameTrigger.current = trigger;
    setGamePending(id); setGameError(false);
    try {
      const result = await supabase.rpc('schachspur_game',{p_user:userId,p_match:id}).abortSignal(abort.signal);
      if (abort.signal.aborted) return;
      if (result.error || !result.data) { setGameError(true); return; }
      // GameViewer uses these presentation fields, not the club challenge IDs.
      setViewer({...result.data,challenge_id:'',message_id:''} as ChatGameResult);
    } catch { if (!abort.signal.aborted) setGameError(true); }
    finally { if (!abort.signal.aborted) setGamePending(null); }
  },[userId]);
  function closeGame() { setViewer(null); requestAnimationFrame(() => gameTrigger.current?.focus()); }
  function changePage(next:Cursor[]){setData(null);setError(false);setGameError(false);setCursors(next);}
  function tryAgain(){setData(null);setError(false);setRetry(n=>n+1);}
  const state = data?.summary.state !== 'ok' ? data?.summary.state : data?.page.state;
  const rows = data?.page.rows ?? [];
  const name = data?.summary.name ?? username;
  return <section className="schachspur-history" data-schachspur-history data-window-control={windowControls || undefined} data-history-expanded={windowControls && expanded || undefined}>
    <header className="schachspur-header">
      <span className="schachspur-avatar" style={nameStyle(userId)} aria-hidden="true">{Array.from(name)[0]?.toLocaleUpperCase() ?? '?'}</span>
      <div>{windowControls ? <><h2 id="st-player-name">{c.title}</h2><p className="schachspur-player-name">{name}</p></> : <><h2 id="st-player-name">{name}</h2><p>{c.title}</p></>}</div>
      {windowControls && <button type="button" className="schachspur-window-toggle" aria-label={expanded ? c.restore : c.expand} title={expanded ? c.restore : c.expand} aria-pressed={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? <Minimize2 size={18} aria-hidden="true"/> : <Maximize2 size={18} aria-hidden="true"/>}</button>}
    </header>
    {error ? <div role="alert" className="schachspur-state">{t.error}<button type="button" className="st2-secondary" onClick={tryAgain}>{c.retry}</button></div>
      : !data ? <p role="status" className="schachspur-state">{c.loading}</p>
      : state === 'hidden' || state === 'unavailable' ? <p role="status" className="schachspur-state" data-state={state}>{state==='hidden'?c.hidden:c.unavailable}</p>
      : <>
        <div className="schachspur-today"><strong>{c.today}: {data.summary.today ?? 0}</strong>
          {(data.summary.opponents ?? []).length>0 && <ul>{data.summary.opponents?.map((op,i)=><li key={op.id??i}>{op.name??'—'} <strong>{op.games}</strong></li>)}</ul>}
        </div>
        <dl className="schachspur-stats">
          {[[data.summary.visible_only?c.visible:c.total,data.summary.total],[c.wins,data.summary.wins],[c.draws,data.summary.draws],[c.losses,data.summary.losses]].map(([label,count])=><div key={label}><dt>{label}</dt><dd>{count??0}</dd></div>)}
        </dl>
        {rows.length===0 ? <p className="schachspur-state">{c.empty}</p> : <div className="schachspur-table-scroll"><table className="schachspur-table">
          <thead><tr>{[c.date,c.opponent,c.color,c.result,c.control].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{rows.map(row=><tr key={row.id} onClick={e=>{if(gamePending===null && !(e.target as HTMLElement).closest("button")){const button=e.currentTarget.querySelector("button");if(button)void selectGame(row.id,button);}}}>
            <td><button type="button" className="schachspur-row-button" data-match={row.id} disabled={gamePending!==null} onClick={e=>void selectGame(row.id,e.currentTarget)}>{date.format(new Date(row.completed_at))}</button></td>
            <td>{row.opponent??'—'}</td><td>{row.color==='w'?c.white:c.black}</td><td>{row.result}</td><td>{row.time_control}</td>
          </tr>)}</tbody>
        </table></div>}
        {gamePending && <p role="status">{c.loading}</p>}
        {gameError && <p role="alert">{c.gameUnavailable}</p>}
        <nav className="schachspur-pages" aria-label={c.title}>
          <button type="button" className="st2-secondary" disabled={cursors.length===1||!!gamePending} onClick={()=>changePage(cursors.slice(0,-1))}><ChevronLeft size={16}/> {c.previous}</button>
          <span>{cursors.length}</span>
          <button type="button" className="st2-secondary" disabled={!data.page.has_more||!rows.length||!!gamePending} onClick={()=>changePage([...cursors,rows[rows.length-1]])}>{c.next} <ChevronRight size={16}/></button>
        </nav>
      </>}
    {viewer && <GameViewer key={viewer.match_id} game={viewer} onClose={closeGame} archive />}
  </section>;
}

export function SchachspurDialog({userId,username,onClose}:{userId:string;username:string;onClose:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const t=useSchachTreffCopy();
  useEffect(()=>{const el=dialog.current;el?.showModal();return()=>{el?.close();};},[]);
  return <dialog ref={dialog} className="st2-modal schachspur-dialog" aria-labelledby="st-player-name" onCancel={onClose} onClose={onClose}>
    <button type="button" className="st2-icon-button schachspur-close" aria-label={t.close} onClick={onClose}><X size={20}/></button>
    <SchachspurHistory key={userId} userId={userId} username={username} windowControls/>
  </dialog>;
}
