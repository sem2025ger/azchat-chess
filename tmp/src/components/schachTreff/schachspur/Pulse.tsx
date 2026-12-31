import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Maximize2, Minimize2 } from 'lucide-react';
import { supabase } from '../../../services/supabase';
import { SchachspurHistory } from './History';
import { GameViewer } from '../v2/Stage2';
import type { ChatGameResult } from '../v2/core';
import { useSchachTreffCopy } from '../copy';
import { useSchachspurCopy } from './copy';
import { usePulseCopy } from './pulseCopy';
import { usePulseSectionsCopy } from './pulseSectionsCopy';
import { pulseDemo } from './pulseMode';
import './style.css';
import './pulse.css';

type Player = { name:string; id:string; today:number; playing?:boolean; total?:number; wins?:number; draws?:number; losses?:number };
const fields=['online','playing','games','today','guests'] as const;
type Snapshot=Record<(typeof fields)[number],number>&{at:number;since:number;items:Player[]};
type GameRow={id:string;anchor:string;name:string;opponent:string;completed_at:string;result:string;time_control:string};
type Saved={id:string;anchor:string};
const names=['Ладья_QA','Гамбит_QA','Слон_QA','Пешка_QA'];
const specs:[number,number,string,string,string,string][]=[
  [0,1,'2026-12-31T18:20:00Z','3+2','1-0','1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0'],
  [2,0,'2026-12-31T18:10:00Z','5+0','0-1','1. f3 e5 2. g4 Qh4# 0-1'],
  [1,0,'2026-12-31T18:00:00Z','10+0','1/2-1/2','1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Be7 1/2-1/2'],
  [3,2,'2026-12-30T20:15:00Z','3+2','1-0','1. e4 e5 2. Nf3 d6 3. Bc4 Bg4 4. Nc3 g6 5. Nxe5 Bxd1 6. Bxf7+ Ke7 7. Nd5# 1-0'],
  [1,3,'2026-12-30T17:32:00Z','5+3','1/2-1/2','1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 1/2-1/2'],
];
const demoGames:ChatGameResult[]=specs.map(([w,b,completed_at,time_control,result,pgn],i)=>({
  match_id:'demo-game-'+i,white_id:'demo-'+w,black_id:'demo-'+b,white_name:names[w],black_name:names[b],
  completed_at,time_control,result,pgn,initial_fen:null,termination_reason:null,challenge_id:'',message_id:''
}));
function demoData():Snapshot {
  return {online:6,playing:2,games:1,today:3,guests:2,since:Date.parse('2026-12-31T00:00:00+01:00'),
    at:Date.parse('2026-12-31T20:00:00+01:00'),items:names.map((name,i)=>{
      const id='demo-'+i,g=demoGames.filter(g=>g.white_id===id||g.black_id===id);
      const wins=g.filter(x=>x.result===(x.white_id===id?'1-0':'0-1')).length;
      const draws=g.filter(x=>x.result==='1/2-1/2').length;
      return {id,name,today:g.filter(x=>x.completed_at.startsWith('2026-12-31')).length,
        playing:i===0||i===3,total:g.length,wins,draws,losses:g.length-wins-draws};
    })};
}
const dateFmt=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',dateStyle:'short'});
const timeFmt=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'});
async function request(path:string,signal:AbortSignal,owner?:string){
  const url=new URL('/api/pulse'+path,import.meta.env.VITE_SERVER_URL);
  if(url.protocol!=='https:'&&!['localhost','127.0.0.1'].includes(url.hostname))throw Error();
  const session=(await supabase.auth.getSession()).data.session;
  if(!session?.access_token||(owner&&session.user.id!==owner))throw Error();
  const res=await fetch(url,{headers:{Authorization:'Bearer '+session.access_token},cache:'no-store',
    referrerPolicy:'no-referrer',redirect:'error',credentials:'omit',
    signal:AbortSignal.any([signal,AbortSignal.timeout(12000)])});
  if(!res.ok)throw Error();
  return res.json();
}
function valid(x:Snapshot){return Array.isArray(x?.items)&&x.items.length<=32&&x.items.every(p=>
  typeof p?.id==='string'&&typeof p.name==='string'&&Number.isSafeInteger(p.today)&&p.today>=0)
  &&[...fields.map(k=>x[k]),x.at,x.since].every(v=>Number.isSafeInteger(v)&&v>=0)}
function savedRead(key:string):Saved[]{try{
  const x:unknown=JSON.parse(localStorage.getItem(key)||'[]');
  return Array.isArray(x)?x.filter((s:Saved)=>typeof s?.id==='string'&&typeof s.anchor==='string').slice(0,40):[];
}catch{return []}}
function fromGame(g:ChatGameResult,anchor:string):GameRow{
  return {id:g.match_id,anchor,name:g.white_name??'—',
    opponent:g.black_name??'—',completed_at:g.completed_at,
    time_control:g.time_control,result:g.result};
}
async function getGame(id:string,anchor:string,isDemo:boolean,signal:AbortSignal):Promise<ChatGameResult|null>{
  if(isDemo)return demoGames.find(g=>g.match_id===id&&(g.white_id===anchor||g.black_id===anchor))??null;
  const r=await supabase.rpc('schachspur_game',{p_user:anchor,p_match:id}).abortSignal(signal);
  if(r.error)throw Error();
  const g=r.data;
  if(!g||g.match_id!==id||!(g.white_id===anchor||g.black_id===anchor)||!g.completed_at)return null;
  return {...g,challenge_id:'',message_id:''};
}
export default function Pulse({closeMenu}:{closeMenu:()=>void}){
  const c=usePulseCopy(),isDemo=pulseDemo();
  const [owner,setOwner]=useState(()=>isDemo?'demo':''),[open,show]=useState(false);
  const known=useRef(isDemo?'demo':'');
  useEffect(()=>{
    if(isDemo){known.current='demo';setOwner('demo');return}
    const abort=new AbortController();let generation=0;let timer=0;
    function clear(){known.current='';setOwner('');show(false)}
    async function check(){
      const g=++generation;
      try{
        const s=(await supabase.auth.getSession()).data.session;
        if(!s){if(g===generation&&!abort.signal.aborted)clear();return}
        const x=await request('/access',abort.signal,s.user.id);
        if(!abort.signal.aborted&&generation===g){if(x?.owner===true){known.current=s.user.id;setOwner(s.user.id)}else clear()}
      }catch{if(generation===g&&!abort.signal.aborted)clear()}
      finally{if(!abort.signal.aborted&&generation===g)timer=window.setTimeout(()=>void check(),20000)}
    }
    void check();
    const sub=supabase.auth.onAuthStateChange((event,session)=>{
      if(event==='SIGNED_OUT'||(known.current&&known.current!==session?.user.id)){
        generation++;clear();clearTimeout(timer);
      }
      if(event==='SIGNED_IN'&&!known.current){clearTimeout(timer);window.setTimeout(()=>{if(!abort.signal.aborted)void check()},0)}
    });
    return()=>{abort.abort();clearTimeout(timer);sub.data.subscription.unsubscribe()}
  },[isDemo]);
  if(!owner||(isDemo&&owner!=='demo')||(!isDemo&&owner==='demo'))return null;
  return <><button type="button" onClick={()=>{show(true);closeMenu()}}>{c.title}{isDemo?' · DEMO':''}</button>
    {open&&createPortal(<Panel key={owner} owner={owner} isDemo={isDemo} close={()=>show(false)}/>,document.body)}</>;
}
function Panel({owner,isDemo,close}:{owner:string;isDemo:boolean;close:()=>void}){
  const c=usePulseCopy(),s=useSchachspurCopy(),t=useSchachTreffCopy(),l=usePulseSectionsCopy();
  const [full,setFull]=useState(false);
  const [tab,setTab]=useState(0),[search,setSearch]=useState(''),[day,setDay]=useState(''),[chosen,choose]=useState('');
  const [data,setData]=useState<Snapshot|null>(isDemo?demoData():null),[failed,fail]=useState(false),[retry,reload]=useState(0);
  const [rows,setRows]=useState<GameRow[]>([]),[loadingRows,rowsLoading]=useState(false),[rowError,setRowError]=useState(false);
  const [viewer,setViewer]=useState<ChatGameResult|null>(null),[gameError,setGameError]=useState(false),[gamePending,setGamePending]=useState(false);
  const storageKey='chessaz.pulse.qa.saved.v1.'+owner;
  const [saved,setSaved]=useState<Saved[]>(()=>savedRead(storageKey));
  const ref=useRef<HTMLDialogElement>(null),requestRef=useRef<AbortController|null>(null);
  const archiveScope=useRef('');
  const active=useRef(data);active.current=data;
  useEffect(()=>{const el=ref.current!;el.showModal();return()=>el.close()},[]);
  useEffect(()=>{
    if(isDemo)return;
    const a=new AbortController();let timer=0;
    async function load(){try{
      const x=await request('',a.signal,owner);if(a.signal.aborted)return;if(!valid(x))throw Error();
      setData(x);fail(false);timer=window.setTimeout(load,20000);
    }catch{if(!a.signal.aborted){setData(null);fail(true);choose('');setViewer(null)}}}
    void load();return()=>{a.abort();clearTimeout(timer)};
  },[owner,isDemo,retry]);
  useEffect(()=>()=>requestRef.current?.abort(),[]);
  const player=data?.items.find(p=>p.id===chosen);
  const allowed=data?.items.map(p=>p.id).sort().join(',')??'';
  useEffect(()=>{setViewer(null);requestRef.current?.abort();setGamePending(false)},[allowed]);
  useEffect(()=>{
    if(tab<3||!data||player)return;
    const a=new AbortController();const signature=[tab,allowed,tab===4?saved.map(x=>x.anchor+':'+x.id).join(','):''].join('|');
    if(archiveScope.current!==signature){archiveScope.current=signature;setRows([]);rowsLoading(true)}
    setRowError(false);const snapshot=data;
    async function load(){try{
      if(!isDemo)await request('/access',a.signal,owner);
      const out:GameRow[]=[];
      if(tab===4){
        for(let i=0;i<saved.length;i+=4){
          const batch=await Promise.all(saved.slice(i,i+4).filter(x=>snapshot.items.some(p=>p.id===x.anchor))
            .map(async x=>{const g=await getGame(x.id,x.anchor,isDemo,a.signal);return g?fromGame(g,x.anchor):null}));
          out.push(...batch.filter((r):r is GameRow=>!!r));
        }
      }else if(isDemo){
        for(const g of demoGames)out.push(fromGame(g,g.white_id!));
      }else{
        for(let i=0;i<snapshot.items.length;i+=4){
          const batch=await Promise.all(snapshot.items.slice(i,i+4).map(async p=>{
            const r=await supabase.rpc('schachspur_list',{p_user:p.id,p_before:null,p_before_id:null}).abortSignal(a.signal);
            if(r.error)throw Error();
            if(r.data?.state==='hidden'||r.data?.state==='unavailable')return [];
            if(r.data?.state!=='ok'||!Array.isArray(r.data.rows))throw Error();
            return r.data.rows.slice(0,25).map((g:Omit<GameRow,'anchor'|'name'|'opponent'> & {color:'w'|'b';opponent:string|null})=>{
              if (!g || typeof g.id!=='string' || (g.color!=='w'&&g.color!=='b') ||
                typeof g.completed_at!=='string' || !Number.isFinite(Date.parse(g.completed_at))) throw Error();
              return {id:g.id,anchor:p.id,name:g.color==='w'?p.name:g.opponent??'—',
                opponent:g.color==='b'?p.name:g.opponent??'—',completed_at:g.completed_at,
                result:g.result,time_control:g.time_control};
            });
          }));
          out.push(...batch.flat());
        }
      }
      if(!a.signal.aborted)setRows([...new Map(out.map(g=>[g.id,g])).values()].sort((a,b)=>b.completed_at.localeCompare(a.completed_at)));
    }catch{if(!a.signal.aborted){setRows([]);setRowError(true)}}finally{if(!a.signal.aborted)rowsLoading(false)}}
    void load();return()=>a.abort();
  },[tab,data,player,saved,isDemo,retry,owner,allowed]);
  function switchTab(i:number){ref.current?.querySelector<HTMLElement>(':scope > .pulse-content, :scope > .schachspur-history')?.scrollTo({top:0});archiveScope.current='';requestRef.current?.abort();setViewer(null);choose('');setSearch('');setDay('');setGameError(false);setGamePending(false);setTab(i)}
  function writeSaved(next:Saved[]){setSaved(next);try{localStorage.setItem(storageKey,JSON.stringify(next))}catch{/* session only */}}
  function toggle(g:GameRow){writeSaved(saved.some(x=>x.id===g.id)?saved.filter(x=>x.id!==g.id):[...saved,{id:g.id,anchor:g.anchor}].slice(-40))}
  async function openGame(g:GameRow){
    requestRef.current?.abort();const a=new AbortController();requestRef.current=a;setGamePending(true);setGameError(false);
    try{
      if(!isDemo)await request('/access',a.signal,owner);
      if(!active.current?.items.some(p=>p.id===g.anchor))throw Error();
      const v=await getGame(g.id,g.anchor,isDemo,a.signal);if(!v)throw Error();
      if(!a.signal.aborted&&active.current?.items.some(p=>p.id===g.anchor))setViewer(v);
    }catch{if(!a.signal.aborted)setGameError(true)}finally{if(!a.signal.aborted)setGamePending(false)}
  }
  const list=data?.items.filter(p=>(tab!==1||p.playing===true)&&(tab!==2||p.today>0)&&p.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))??[];
  const demoHistory=player&&isDemo?demoGames.filter(g=>g.white_id===player.id||g.black_id===player.id).map(g=>fromGame(g,player.id)):[];
  function gameRows(games:GameRow[]){
    const visible=games.filter(g=>!day||dateFmt.format(new Date(g.completed_at))===day);
    return <div className="pulse-list">{visible.map(g=><div key={g.id} className="pulse-row">
      <div><strong>{g.name} — {g.opponent}</strong><small>{dateFmt.format(new Date(g.completed_at))} · {timeFmt.format(new Date(g.completed_at))} · {g.time_control}</small></div>
      <b>{g.result}</b><button type="button" disabled={gamePending} onClick={()=>void openGame(g)}>{l.open}</button>
      <button type="button" aria-pressed={saved.some(x=>x.id===g.id)} onClick={()=>toggle(g)}>{saved.some(x=>x.id===g.id)?'★ '+l.remove:'☆ '+l.save}</button>
    </div>)}{!visible.length&&<p>{l.empty}</p>}</div>
  }
  return <dialog ref={ref} aria-label={c.title} className={"schachspur-dialog pulse"+(full?" pulse-full":"")} onCancel={event=>{
    event.preventDefault();
    if(full)setFull(false);else close();
  }}>
    <header><div><small>{isDemo?l.demo:'ChessAZ · QA · '+l.owner}</small><h2>{c.title}</h2></div>
      {player&&<button type="button" onClick={()=>choose('')}>← {c.title}</button>}
      <button type="button" className="pulse-window-toggle" aria-label={full?s.restore:s.expand} title={full?s.restore:s.expand} aria-pressed={full} onClick={()=>setFull(value=>!value)}>{full?<Minimize2 size={18}/>:<Maximize2 size={18}/>}</button>
      <button type="button" onClick={close} aria-label={t.close}>×</button></header>
    {failed?<p role="alert">{t.error} <button type="button" onClick={()=>reload(v=>v+1)}>{s.retry}</button></p>:!data?<p role="status">{s.loading}</p>:<>
      <dl className="schachspur-stats">{fields.map(k=><div key={k}><dt>{c[k]}</dt><dd>{data[k]}</dd></div>)}
        <div><dt>{c.visits}</dt><dd>{data.items.length}</dd></div></dl>
      <p>{c.note} · {c.since} {timeFmt.format(data.since)} – {timeFmt.format(data.at)} · Europe/Berlin</p>
      <nav className="pulse-tabs" aria-label={c.title}>{[l.all,l.live,l.played,l.archive,l.saved].map((label,i)=>
        <button key={i} type="button" aria-pressed={tab===i} onClick={()=>switchTab(i)}>{label}{i===4?' · '+saved.length:''}</button>)}</nav>
      {player?(isDemo?<section className="pulse-content"><h3>{s.title} · {player.name}</h3>
        <p>{s.today}: {player.today} · {s.total}: {player.total}</p>{gameRows(demoHistory)}</section>:
        <SchachspurHistory key={player.id} userId={player.id} username={player.name}/>):tab<3?
        <section className="pulse-content"><div className="pulse-heading"><h3>{[l.all,l.live,l.played][tab]} · {list.length}</h3>
          <input type="search" aria-label={l.search} placeholder={l.search} value={search} onChange={e=>setSearch(e.target.value)}/></div>
          <p>{l.scope}</p><div className="pulse-list">{list.map(p=><div key={p.id} className="pulse-row">
            <span className="pulse-avatar">{Array.from(p.name)[0]}</span><div><button type="button" className="pulse-name" onClick={()=>choose(p.id)}>{p.name}</button>
              {p.playing&&<small className="pulse-playing">● {l.live}</small>}</div>
            <div><small>{s.today}</small><b>{p.today}</b></div>
            <div><small>{s.total} · {s.wins}/{s.draws}/{s.losses}</small><b>{p.total??'—'} · {p.wins??'—'}/{p.draws??'—'}/{p.losses??'—'}</b></div>
            <button type="button" onClick={()=>choose(p.id)}>{s.title} →</button></div>)}{!list.length&&<p>{l.empty}</p>}</div></section>:
        <section className="pulse-content"><div className="pulse-heading"><h3>{tab===3?l.archive:l.saved}</h3>
          <select aria-label={s.date} value={day} onChange={e=>setDay(e.target.value)}><option value="">{s.date} · —</option>{[...new Set(rows.map(g=>dateFmt.format(new Date(g.completed_at))))].map(d=><option key={d}>{d}</option>)}</select></div>
          <p>{tab===3?l.limited:l.scope}</p>
          {loadingRows?<p role="status">{s.loading}</p>:rowError?<p role="alert">{t.error}<button type="button" onClick={()=>reload(v=>v+1)}>{s.retry}</button></p>:gameRows(rows)}
          {tab===4&&!loadingRows&&!rowError&&saved.filter(x=>!rows.some(r=>r.id===x.id)).map(x=><div className="pulse-row" key={x.id}><span>{l.savedUnavailable}</span><button type="button" onClick={()=>writeSaved(saved.filter(v=>v.id!==x.id))}>{l.remove}</button></div>)}</section>}
      {gameError&&<p role="alert">{s.gameUnavailable}</p>}
      {viewer&&<GameViewer key={viewer.match_id} game={viewer} onClose={()=>setViewer(null)} archive/>}
    </>}</dialog>;
}