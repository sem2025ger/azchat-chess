import {useEffect,useId,useRef,useState,useMemo} from 'react';
import {Chess,type Square} from 'chess.js';
import {MiniBoard} from '../Stage2';
import {Toast} from '../Toast';
import {supabase} from '../../../../services/supabase';
import {boardLabels,copy,line,mobileBoardCopy,mobileSolveCopy,type Piece} from './copy';
import './style.css';

type Game={players:string;event:string;year:number;moves:string[];ply:number;idea:Record<string,string>};
type Team={name:string;board:Piece[]};
type State={available?:boolean;admin?:boolean;teams?:Team[];winners?:string[];board?:Piece[];today:number;limit:number;total:number;mode:string;game?:Game};
type Step={black?:boolean;id:string;fen:string;wrong?:boolean;after:string;outcome?:string;from:string;to:string};
async function request<T>(club:string,action:string,extra={}):Promise<T>{
 const url=new URL('/api/schach-treff/club-board',import.meta.env.VITE_SERVER_URL);
 if(url.protocol!=='https:'&&!['localhost','127.0.0.1'].includes(url.hostname)) throw Error();
 const token=(await supabase.auth.getSession()).data.session?.access_token;
 if(!token) throw Error();
 const result=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({club,action,...extra})});
 if(!result.ok) throw Error();
 return result.json();
}
function cell(s:string){return (8-Number(s[1]))*8+'abcdefgh'.indexOf(s[0])}
function diagram(board:Piece[]){
 const cells=Array(64).fill('1');
 for(const p of board) cells[cell(p.square)]=p.color==='w'?p.type.toUpperCase():p.type;
 return cells.join('').match(/.{8}/g)!.join('/').replace(/1+/g,x=>String(x.length));
}
function Replay({game,lang}:{game:Game;lang:string}){
 const t=copy(lang);
 const frames=useMemo(()=>{
  const chess=new Chess();
  return [chess.fen(),...game.moves.map(move=>{chess.move(move);return chess.fen()})];
 },[game]);
 const [ply,seek]=useState(game.ply),[playing,play]=useState(false);
 useEffect(()=>{
  if(!playing)return;
  const timer=setTimeout(()=>{if(ply===frames.length-1) play(false);else seek(ply+1)},850);
  return ()=>clearTimeout(timer);
 },[ply,playing,frames.length]);
 return <><strong>{game.players}</strong><div>{game.event} · {game.year}</div>
 <MiniBoard fen={frames[ply]} label={game.players} coordinates/>
 <p>{game.idea[lang]||game.idea.en}</p><div className="kb-controls">
 <button disabled={!ply} onClick={()=>{play(false);seek(ply-1)}}>{t[12]}</button>
 <button onClick={()=>{if(ply===frames.length-1)seek(0);play(!playing)}}>{t[playing?15:14]}</button>
 <button disabled={ply===frames.length-1} onClick={()=>{play(false);seek(ply+1)}}>{t[13]}</button>
 </div></>;
}
export default function ClubBoard({club,lang,tick,refresh,mobile=false,onChooseClub}:{club:string;lang:string;tick:unknown;refresh:()=>unknown;mobile?:boolean;onChooseClub?:()=>void}){
 const t=copy(lang), key='kb:'+club;
 const help=mobileBoardCopy(lang), [practiceButton,practiceDone,checking,practiceHint,goal,firstCredit]=mobileSolveCopy(lang), bodyId=useId();
 const [white,black,history,unavailable]=boardLabels(lang);
 const [collapsed,fold]=useState(()=>{
  try{return localStorage.getItem(key)==='1'}catch{return false}
 });
 function toggle(){
  fold(!collapsed);
  try{localStorage.setItem(key,collapsed?'0':'1')}catch{/* Storage is optional. */}
 }
 const [data,set]=useState<State>(),[modal,open]=useState(''),[note,say]=useState('');
 const [step,show]=useState<Step>(),[selected,pick]=useState(''),[promotion,promote]=useState('q');
 const [busy,wait]=useState(false),[landing,land]=useState(''),[error,warn]=useState('');
 const [result,setResult]=useState('');
 const dialog=useRef<HTMLDialogElement>(null),version=useRef(0),index=useRef(1);
 const board=data?.board,game=data?.game;
 const practice=data?.mode==='practice';
 useEffect(()=>{
  let active=true; const n=++version.current;
  request<State>(club,'state').then(next=>{if(active&&n===version.current)set(next)}).catch(()=>{if(active&&n===version.current)set(undefined)});
  return ()=>{active=false};
 },[club,tick]);
 const previous=useRef<number>(undefined);
 const solving=useRef(false), pendingMove=useRef(false);
 useEffect(()=>{
  const prior=previous.current;
  previous.current=board?.length;
  if(!board||prior===undefined||board.length<=prior)return;
  const p=board.at(-1)!;
  const start=setTimeout(()=>{
   land(p.square);
   const placement=line(lang,JSON.stringify(p),p.name||'');
   if(!(mobile&&solving.current))say(mobile?placement+' · '+help[3]+': '+board.length+' / '+data?.total:placement);
  },0);
  const end=setTimeout(()=>{land('');if(game&&!mobile)open('detail')},470);
  return ()=>{clearTimeout(start);clearTimeout(end)};
 },[board?.length,lang,mobile]); // eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{solving.current=modal==='puzzle';if(modal)dialog.current?.showModal();else dialog.current?.close()},[modal]);
 async function act(action:string,move?:string){
  if(busy||(mobile&&pendingMove.current))return;
  if(mobile)pendingMove.current=true;
  wait(true);warn('');
  try{
   if(action==='join'){version.current++;set(await request<State>(club,action));return}
   if(action==='start'){
    const first=await request<Step>(club,action);
    first.black=first.fen.split(' ')[1]==='b';index.current=1;setResult('');pick('');show(first);open('puzzle');return;
   }
   const next=await request<Step>(club,'move',{id:step?.id,index:index.current,move});
   pick('');
   if(next.wrong){warn(t[6]);return}
   if(next.outcome){
    const message=t[({practice:5,participant:25,repeat:26} as Record<string,number>)[next.outcome]??7];
    if(mobile){
     if(step&&move){
      const final=new Chess(step.fen);
      try{const played=final.move(move);show({...step,fen:final.fen(),from:played.from,to:played.to})}catch{/* Keep the last known board if display cannot advance. */}
     }
     setResult(next.outcome==='practice'?practiceDone:next.outcome==='placed'?help[5]:message);
    }else{open('');say(message)}
    version.current++;set(await request<State>(club,'state'));void refresh();return;
   }
   index.current+=2;
   show({...step!,fen:next.fen,from:mobile&&move?move.slice(0,2):step!.from,to:mobile&&move?move.slice(2,4):step!.to});
   const pause=mobile?(window.matchMedia('(prefers-reduced-motion: reduce)').matches?0:180):300;
   if(pause)await new Promise(resolve=>setTimeout(resolve,pause));
   show({...step!,fen:next.after,from:next.from,to:next.to});
  }catch{if(modal)warn(t[21]);else say(t[21])}finally{pendingMove.current=false;wait(false)}
 }
 function square(s:string){
  if(!step||busy||result||(mobile&&pendingMove.current))return;
  const chess=new Chess(step.fen),p=chess.get(s as Square);
  if(p?.color===chess.turn()){pick(selected===s?'':s);return}
  if(selected)void act('move',selected+s+(chess.get(selected as Square)?.type==='p'&&/[18]$/.test(s)?promotion:''));
 }
 const progress=board&&board.length+' / '+data?.total;
 const teams=data?.teams;
 const size=Math.min(328,window.innerWidth-70);
 const flipped=step?.black;
 const showTeams=(all:boolean)=>teams?.slice(0,all?undefined:4).map((team,i)=><div className="kb-team" key={i}>
  <MiniBoard fen={diagram(team.board)} size={all?96:44} label={team.name}/><span>{team.name}</span>{team.board.length}/{data?.total}</div>);
 const placements=board?.map(p=><div key={p.square}>{line(lang,JSON.stringify(p),p.name||'')}</div>);
 const target=step?.to&&step.from?(flipped?63-cell(step.to):cell(step.to)):0;
 const delta=step?.from?(flipped?-1:1):0;
 // Piece art occupies 88% of a square; one square is ~114% of the image.
 const moveDistance=114;
 const renderBoard=<button type="button" className={'kb-mini '+(landing&&game?'kb-glow':'')} aria-label={mobile?help[7]:t[0]} onClick={()=>open('detail')}>
    <MiniBoard fen={diagram(board||[])} label={t[0]} size={78}/>
 </button>;
 const content=!data?<span>{t[0]} · {t[21]}</span>:teams?<div className="kb-over">
    {!!data.winners?.length&&<strong>{t[11]} · {data.winners.join(', ')}</strong>}
    {mobile&&<small className="kb-over-title">{help[9]} · {help[3].toLocaleLowerCase()}</small>}
    <div className="kb-grid">{showTeams(false)}</div>
    {teams.length>4?<button type="button" onClick={()=>open('all')}>{t[9]}</button>:!mobile&&<small>{t[0]}</small>}
    {mobile&&onChooseClub&&<button type="button" className="kb-primary kb-club-entry" aria-haspopup="dialog" onClick={onChooseClub}>{help[1]}</button>}
  </div>:data.available===false?<span role="status">{t[0]} · {unavailable}</span>:!board?<div><strong>{t[0]}</strong> · {t[2]} {data.admin&&<button type="button" disabled={busy} onClick={()=>act('join')}>{t[1]}</button>}</div>:
  <>{renderBoard}
   {landing&&<style>{'.kb-mini .st2-board>span:nth-child('+(cell(landing)+1)+'){--kb-land:kb-land;--kb-ring:kb-ring}'}</style>}
   <div className={mobile?'kb-room-body':undefined}>
   {!mobile&&<strong>{t[0]}</strong>}
   <div aria-live="polite">{mobile?<><strong>{help[3]}: {progress}</strong><div>{help[4]}: {data.today} / {data.limit}</div></>:<>{progress} · {t[16]} {data.today} / {data.limit}</>}</div>
   {mobile&&game
     ?<button type="button" className="kb-primary" onClick={()=>open('detail')}>{help[6]}</button>
     :<button type="button" className="kb-primary" disabled={busy} onClick={()=>act('start')}>{mobile?(practice?practiceButton:help[2]):t[3]}</button>}
   {mobile&&practice&&!game&&<p className="kb-practice-hint">{practiceHint}</p>}
   </div></>;
 return <section className={'kb '+(collapsed?'kb-fold ':'')+(mobile?'kb-mobile':'')} aria-label={t[0]}>
  {mobile?<><button type="button" className="kb-header" aria-expanded={!collapsed} aria-controls={bodyId} onClick={toggle}>
    <span><strong>{t[0]}</strong><small>{collapsed&&board?help[3]+': '+progress:help[0]}</small></span><span className="kb-chevron" aria-hidden="true">⌄</span>
  </button><div id={bodyId} className="kb-body" hidden={collapsed}>{!collapsed&&content}</div></>:
  <><button type="button" className="kb-toggle" aria-expanded={!collapsed} aria-label={t[collapsed?23:22]} onClick={toggle}>{collapsed?'＋':'−'}</button>
  {collapsed?<strong>{t[0]} {progress}</strong>:content}</>}
  {note&&<Toast message={note} tone="status" closeLabel={t[10]} onClose={()=>say('')}/>}
  <dialog ref={dialog} className={'st2-player-dialog kb-dialog'+(mobile?' kb-mobile-dialog':'')} aria-label={modal==='puzzle'?t[3]:t[0]} onCancel={()=>open('')} onClick={e=>{if(e.target===dialog.current&&!(mobile&&modal==='puzzle'))open('')}}>
   <article><header><strong>{modal==='puzzle'?t[3]:t[0]}</strong><button onClick={()=>open('')}>{t[10]}</button></header>
   {modal==='all'?<div className="kb-grid">{showTeams(true)}</div>:modal==='puzzle'&&step?
   <>{!result&&<>{!mobile&&data?.mode!=='home'&&<p>{t[data?.mode==='first'?4:5]}</p>}
   <strong>{flipped?black:white}</strong>
   {mobile&&<p className="kb-move-hint">{practice?practiceHint:goal}{data?.mode==='first'&&<> <span className="kb-first-credit">{firstCredit}</span></>}</p>}</>}
   <div className="kb-puzzle">{step.from&&<style>{'.kb-puzzle .st2-board>'+(mobile?':is(button,span)':'button')+':nth-child('+(target+1)+') img{--kb-reply:kb-reply;--dx:'+delta*(cell(step.from)%8-cell(step.to)%8)*moveDistance+'%;--dy:'+delta*(Math.floor(cell(step.from)/8)-Math.floor(cell(step.to)/8))*moveDistance+'%}'}</style>}
   <MiniBoard fen={step.fen} flipped={flipped} selected={selected} onSquare={result?undefined:square} size={size} label={t[3]} coordinates/></div>
   <div role="status" className={result?'kb-result':undefined}>{result||error||(mobile&&busy?checking:'')}</div>
   {selected&&new Chess(step.fen).get(selected as Square)?.type==='p'&&selected[1]===(flipped?'2':'7')&&<select aria-label={t[24]} value={promotion} onChange={e=>promote(e.target.value)}>{Array.from('qrbn',(p,i)=><option key={p} value={p}>{t[20].split(' ')[i+1]}</option>)}</select>}
   <small>Lichess · CC0</small></>:modal==='detail'&&board&&data?<>{game?<Replay game={game} lang={lang}/>:<MiniBoard fen={diagram(board)} size={size} label={t[0]} coordinates/>}
   {!game&&<p>{progress} · {t[8]} {data.total-board.length}</p>}
   {game?<details><summary>{history} · {board.length}</summary>{placements}</details>:placements}</>:null}</article>
  </dialog>
 </section>;
}
