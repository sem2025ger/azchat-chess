import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdtemp,readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';import {join} from 'node:path';
import {createServer} from 'vite';import react from '@vitejs/plugin-react';

const fixture=`import '@fontsource/inter/300.css';import '@fontsource/inter/400.css';import '@fontsource/inter/500.css';import '@fontsource/inter/600.css';import '@fontsource/inter/700.css';import '@fontsource/inter/800.css';import '@fontsource/inter/900.css';import '/src/index.css';import React from 'react';import{createRoot}from'react-dom/client';import{MemoryRouter,BrowserRouter,Routes,Route}from'react-router-dom';import{LanguageProvider,useLanguage}from'/src/context/LanguageContext.tsx';import Chat from'/src/screens/ChessAZCommunityScreen.tsx';import Invite from'/src/screens/ClubInviteScreen.tsx';import Layout from'/src/components/Layout.tsx';import{ClubUnreadProvider}from'/src/components/schachTreff/unread.tsx';import{ThemeProvider}from'/src/context/ThemeContext.tsx';localStorage.setItem('app-language','ru');function Probe(){const {setLanguage}=useLanguage();window.setFixtureLanguage=setLanguage;return null}createRoot(document.getElementById('root')).render(<LanguageProvider>{import.meta.env.VITE_SCHACH_TREFF_MODERATION_ENABLED==='true'?<ThemeProvider><ClubUnreadProvider userId={new URLSearchParams(location.search).has('guest')?undefined:'11111111-1111-4111-8111-111111111111'}><BrowserRouter><Probe/><Routes><Route element={<Layout/>}><Route path='/chat' element={<Chat/>}/></Route></Routes></BrowserRouter></ClubUnreadProvider></ThemeProvider>:location.pathname==='/room-fixture'?<MemoryRouter><Probe/><Chat/></MemoryRouter>:<BrowserRouter><Probe/><Routes><Route path='/schach-treff/einladung/:token' element={<Invite/>}/><Route path='/chat' element={<Chat/>}/></Routes></BrowserRouter>}</LanguageProvider>);`;
const worldFixture=`import '/src/index.css';import React from 'react';import{createRoot}from'react-dom/client';import App from'/src/App.tsx';localStorage.setItem('app-language','ru');createRoot(document.getElementById('root')).render(<App/>);`;
const db=`const uid='11111111-1111-4111-8111-111111111111', room='22222222-2222-4222-8222-222222222222', guest='33333333-3333-4333-8333-333333333333', dm='44444444-4444-4444-8444-444444444444';
const mobileFixture = new URLSearchParams(location.search).has('mobileFixture');
const worldFixture = location.pathname==='/world-chat';
const world = '66666666-6666-4666-8666-666666666666';
let worldJoined = false;
const positionFixture = new URLSearchParams(location.search).has('positionFixture');
const longThreadFixture = new URLSearchParams(location.search).has('longThreadFixture');
const positionFen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1';
const feed = Array.from({length:28}, (_, index) => ({
  id:'message-'+index, author_id:index===20 ? uid : index>=21 && index<=24 || index>=26 ? guest : index%2 ? uid : guest,
  body:['Добро пожаловать в Schach-Treff!','Кто хочет сыграть тренировочную партию?','Я буду онлайн после восьми.','Отлично, давайте обсудим дебют после партии.'][index%4],
  created_at:new Date(Date.UTC(2026,10,4,12,0,0)+(index+(index>=24?6:0))*60000).toISOString()
}));
if(positionFixture) feed[27].fen=positionFen;
const worldFeed=[
  {id:'world-1',author_id:guest,body:'Привет из World Chat! Кто сыграет блиц?',created_at:'2026-12-14T20:01:00Z'},
  {id:'world-2',author_id:uid,body:'Давайте сыграем 3 + 2, а потом разберём партию.',created_at:'2026-12-14T20:02:00Z'},
  {id:'world-3',author_id:guest,body:'С удовольствием. Обсудим дебют здесь.',created_at:'2026-12-14T20:03:00Z',fen:positionFen},
  {id:'world-reply',parent_id:'world-3',author_id:uid,body:'Существующий ответ позицией',created_at:'2026-12-14T20:04:00Z',fen:positionFen},
];
if(longThreadFixture) {
  const polls = new Map();
  const schedule = window.setInterval.bind(window);
  const cancel = window.clearInterval.bind(window);
  window.setInterval = (callback, delay, ...args) => {
    const id = schedule(callback, delay, ...args);
    if(delay===12000) polls.set(id,()=>callback(...args));
    return id;
  };
  window.clearInterval = id => {polls.delete(id);cancel(id);};
  window.pollFixtureThread = () => {for(const poll of polls.values()) poll();};
  feed[27].fen=positionFen;
  feed.push(...Array.from({length:27}, (_, index) => ({
    id:'thread-reply-'+index, parent_id:'message-27', author_id:guest,
    body:index===26?'1... Nh6':'Thread reply '+(index+1),
    created_at:new Date(Date.UTC(2026,10,4,13,index)).toISOString(),
    ...(index===26 ? {fen:'rnbqkb1r/pppppppp/7n/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 1 2'} : {})
  })));
  window.appendFixturePosition = () => feed.push({
    id:'thread-reply-new', parent_id:'message-27', author_id:guest, body:'2. Nf3',
    created_at:new Date(Date.UTC(2026,10,4,13,27)).toISOString(),
    fen:'rnbqkb1r/pppppppp/7n/8/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 2 2'
  });
}
const counts = { [uid]: 4, [room]: 2 };
const reactions = [{message_id:'message-27',user_id:guest,reaction:'!'}];
window.fixtureKeepBadges = true;
const reports = [{message_id:'message-25',body:'Сообщение, на которое пожаловались',kind:'text',hidden:true,reasons:['spam','abuse','other']}];
export const supabase = {
  channel(){let sync;const channel={on(type,event,callback){if(type==='presence')sync=callback;return channel},subscribe(callback){if(mobileFixture){callback?.('SUBSCRIBED');sync?.()}return channel},presenceState(){return mobileFixture&&!new URLSearchParams(location.search).has('emptyOnline') ? {[guest]:[{}]} : {}},track(){return Promise.resolve('ok')}};return channel},removeChannel(){return Promise.resolve()},
  rpc(name, payload) {
    const ok = data => Promise.resolve({data,error:null});
    if(name==='get_club_unread_counts') return ok(Object.entries(counts).map(([id,count])=>({club_id:id,is_general:id===uid,unread_count:count})));
    if(name==='mark_club_read') {
      if(!window.fixtureKeepBadges) counts[payload.p_club_id]=0;
      window.fixtureMarked=payload;
      return ok(null);
    }
    if(name==='list_club_message_reports') return ok(reports);
    if(name==='report_club_message') {window.fixtureReport=payload;return ok(null)}
    if(name==='restore_club_message') {
      window.fixtureRestore=payload;
      reports.splice(reports.findIndex(row=>row.message_id===payload.p_message_id),1);
      return ok(null);
    }
    if(name==='delete_club_message' || name==='clear_club_chat') {
      for(const row of feed) if(name==='clear_club_chat' || row.id===payload.p_message_id) {
        row.body=null;row.deleted_at=new Date().toISOString();
      }
      window.fixtureDelete=payload;
      return ok(null);
    }
    if(name==='revoke_club_invites') {window.fixtureRevoked=payload;return ok(null)}
    if(name==='club_player_summary') return {abortSignal(){return Promise.resolve({data:new URLSearchParams(location.search).has('polish') ? {completed_games:24,last_games:[{opponent:'LongPlayerNameWithoutSpaces0123456789',time_control:'5+0',result:'1-0',color:'w'},{opponent:'nar',time_control:'3+2',result:'1-0',color:'b'},{opponent:'Maksim',time_control:'10+0',result:'1/2-1/2',color:'b'}]} : {completed_games:0,last_games:[]},error:null})}};
    if(name==='club_chat_game_results') return ok([]);
    if(name==='create_club_invite' && payload.p_club_id===room) {
      window.fixtureInvites = (window.fixtureInvites || 0) + 1;
      if(window.fixtureInviteLimit) return {data:null,error:{message:'invite_limit'}};
      return {data:'a'.repeat(32),error:null};
    }
    if(name==='join_club_by_invite'){
      sessionStorage.setItem('fixtureJoinCalls',String(Number(sessionStorage.getItem('fixtureJoinCalls')||0)+1));
      sessionStorage.setItem('fixtureInviteToken',payload.p_token);
      const q=new URLSearchParams(location.search).get('scenario');
      if(q==='slow')return new Promise(resolve=>setTimeout(()=>resolve({data:room,error:null}),750));
      if(q==='expired')return Promise.resolve({data:null,error:{message:'invite_expired'}});
      if(q==='unexpected')return Promise.resolve({data:null,error:{message:'unknown_error'}});
      if(q==='badroom')return Promise.resolve({data:'bad-room-id',error:null});
      if(q==='rejected')return Promise.reject(Error('fixture denied'));
      sessionStorage.setItem('fixtureJoinedRoom',room);
      return Promise.resolve({data:room,error:null});
    }
    throw Error('Unexpected RPC '+name);
  },
  from(table) {
    let single=false, columns='', deleting=false;
    let roomReadSignal;
    const filters=new Map();
    const q={not(){return q},is(){return q},select(v){columns=v;return q},eq(k,v){filters.set(k,v);return q},in(){return q},gte(){return q},order(){return q},limit(){return q},
      maybeSingle(){single=true;return q},delete(){deleting=true;return q},
      abortSignal(signal){roomReadSignal=signal;return q},
      insert(row) {
        if(worldFixture && table==='chess_club_members') {
          if(row.club_id!==world || row.user_id!==uid || row.role!=='member') throw Error('Wrong World Chat join target');
          window.fixtureWorldJoins=(window.fixtureWorldJoins??0)+1;
          const joinCase=new URLSearchParams(location.search).get('join');
          if(joinCase==='denied' && window.fixtureWorldJoins===1) return Promise.resolve({error:{code:'42501'}});
          if(joinCase==='duplicate') {worldJoined=true;return Promise.resolve({error:{code:'23505'}});}
          worldJoined=true;
          return Promise.resolve({error:null});
        }
        if(worldFixture && table==='chess_club_messages') {
          if(row.club_id!==world) throw Error('Wrong World Chat post target');
          window.fixtureWorldPost=row;
          worldFeed.push({ ...row, id:'world-post-'+worldFeed.length, created_at:new Date().toISOString() });
          return Promise.resolve({error:null});
        }
        if(mobileFixture && table==='chess_club_message_reactions'){window.fixtureReaction={action:'insert',...row};reactions.push(row);return Promise.resolve({error:null});}
        if(table!=='chess_club_messages') throw Error('Unexpected write');
        if(positionFixture) window.fixturePositionWrite=row;
        feed.push({...row,id:'message-'+feed.length,created_at:new Date().toISOString()});
        return Promise.resolve({error:null});
      },
      then(resolve,reject) {
        let rows=[];
        if(table==='chess_clubs' && columns==='id,dm_key' && filters.get('kind')==='dm'){
          window.fixtureDirectListRequests=(window.fixtureDirectListRequests??0)+1;
          if(roomReadSignal && window.fixtureDirectListRequests===1 && new URLSearchParams(location.search).has('clubDirectSlow')){
            return new Promise(done=>{window.releaseDirectList=()=>done({data:[{id:dm,dm_key:uid+':'+guest}],error:null});}).then(resolve,reject);
          }
        }
        if(roomReadSignal && table==='chess_clubs' && columns==='id,name' && filters.get('kind')==='room'){
          window.fixtureClubListRequests=(window.fixtureClubListRequests??0)+1;
          if(window.fixtureClubListRequests===1 && new URLSearchParams(location.search).has('clubListFailOnce')){
            return new Promise(done=>{window.finishClubListFailure=()=>done({data:null,error:{code:'',message:'fixture transport failure'},status:0});}).then(resolve,reject);
          }
        }
        if(mobileFixture && table==='chess_club_message_reactions' && deleting){
          window.fixtureReaction={action:'delete',...Object.fromEntries(filters)};
          const index=reactions.findIndex(row=>[...filters].every(([key,value])=>row[key]===value));
          if(index>=0)reactions.splice(index,1);
          return Promise.resolve({error:null}).then(resolve,reject);
        }
        if(table==='chess_clubs') {
          rows=filters.get('kind')==='room'||filters.get('id')===room
            ? [{id:room,name:'Schachverein',kind:'room',is_open:false,slug:'room-schachverein'},...(new URLSearchParams(location.search).has('duplicate') ? [{id:guest,name:'Schachverein'}] : [])]
            : [{id:uid,name:'ChessAZ Deutsch',kind:'community',is_open:true,slug:'chessaz-deutsch'}];
          if(filters.get('slug')==='world-chat' || filters.get('id')===world) {
            rows=new URLSearchParams(location.search).has('missing') ? [] : [{id:world,name:'World Chat',slug:'world-chat',kind:'community',is_open:true}];
          }
          if(mobileFixture && (filters.get('kind')==='dm' || filters.get('id')===dm)) rows=[{id:dm,name:'Direct message',kind:'dm',dm_key:uid+':'+guest}];
          if(columns==='pinned_body,pinned_by' && filters.get('id')===room) rows=[{pinned_by:guest,pinned_body:('В пятницу тренировка по эндшпилю. Присоединяйтесь к разбору партий. ').repeat(6)}];
        } else if(table==='chess_club_members') {
          const params=new URLSearchParams(location.search);
          rows=[{user_id:uid,role:params.get('role') || (params.has('club')?'admin':'member')},{user_id:guest,role:'member'}];
          if(worldFixture && filters.get('club_id')===world && filters.has('user_id') && !worldJoined) rows=[];
          if(params.has('manyMembers')) rows.push(...Array.from({length:24},(_,i)=>({user_id:'55555555-5555-4555-8555-'+String(i).padStart(12,'0'),role:'member'})));
        } else if(table==='profiles') {
          rows=[{id:uid,username:'Sofia'},{id:guest,username:'Maksim'}];
          if(new URLSearchParams(location.search).has('manyMembers')) rows.push(...Array.from({length:24},(_,i)=>({id:'55555555-5555-4555-8555-'+String(i).padStart(12,'0'),username:'Fixture player '+String(i+1)})));
        } else if(table==='chess_club_messages') {
          if (worldFixture && worldJoined) {
            if (columns==='id,fen') rows=worldFeed.filter(row=>row.fen && !row.parent_id);
            else if (filters.get('club_id')!==world) rows=[];
            else if (columns==='parent_id') rows=worldFeed.filter(row=>row.parent_id);
            else if (filters.has('parent_id')) rows=worldFeed.filter(row=>row.parent_id===filters.get('parent_id'));
            else rows=worldFeed.filter(row=>!row.parent_id).reverse();
          } else if (worldFixture) rows=[];
          else if(mobileFixture && filters.has('parent_id')) {window.fixtureThreadRoot=filters.get('parent_id');rows=feed.filter(row=>row.parent_id===filters.get('parent_id'));}
          else if(positionFixture && columns==='id,fen') rows=feed.filter(row=>row.fen && !row.parent_id);
          else rows=columns==='parent_id'
            ? (longThreadFixture ? feed.filter(row=>row.parent_id) : mobileFixture ? [{parent_id:'message-27'}] : [])
            : feed.filter(row=>!row.parent_id).reverse();
          if(mobileFixture && new URLSearchParams(location.search).has('delayFeed') && columns.includes('body') && !window.releaseFeed) {
            return new Promise(done=>{window.releaseFeed=()=>done({data:rows,error:null});}).then(resolve,reject);
          }
          if(longThreadFixture && filters.get('parent_id')==='message-27' && !window.releaseFixtureThread) {
            return new Promise(release=>{window.releaseFixtureThread=()=>release({data:rows,error:null});}).then(resolve,reject);
          }
          if(longThreadFixture && filters.get('parent_id')==='message-27') {
            window.fixtureThreadPolls = (window.fixtureThreadPolls || 0) + 1;
          }
        }
        else if(mobileFixture && table==='chess_club_message_reactions') rows=reactions.slice();
        else if(table==='chess_club_challenges' && !worldFixture) rows=[{
          id:'challenge-26',message_id:'message-26',created_by:guest,target_user_id:uid,
          time_control:'3+2',status:'open',expires_at:'2099-12-31T23:59:59Z',room_id:null
        }];
        if(mobileFixture && table==='chess_club_challenges') rows.push(...['cancelled','expired','accepted'].map((status,index)=>({id:'status-'+status,message_id:'message-'+(23+index),created_by:guest,target_user_id:uid,time_control:'5+0',status,expires_at:'2099-12-31T23:59:59Z',room_id:null}))); 
        return Promise.resolve({data:single?(rows[0]||null):rows,error:null}).then(resolve,reject);
      }
    };return q;
  }
};`;
export const makePlugin=worldFlag=>({name:'schach-treff-fixture',enforce:'pre',resolveId(id){if(id==='/__room_fixture.tsx')return id;if(/context\/AuthContext(?:\.tsx)?$/.test(id))return '\0room-auth';if(/context\/SocketContext(?:\.tsx)?$/.test(id))return '\0room-socket';if(/services\/supabase(?:\.ts)?$/.test(id))return '\0room-db';},load(id){if(id==='/__room_fixture.tsx')return worldFlag === null ? fixture : worldFixture;if(id==='\0room-auth')return `const user={id:'11111111-1111-4111-8111-111111111111'};export function AuthProvider({children}){return children}export function useAuth(){return {user:new URLSearchParams(location.search).has('guest')?null:user,isLoading:false}}`;if(id==='\0room-socket')return `const socket={on(){},off(){},emit(){},timeout(){return {emit(event,payload,cb){if(event==='club_challenge_create')(window.fixtureChallengePayloads??=[]).push(payload);cb?.(null,{ok:true})}}}};export function SocketProvider({children}){return children}export function useSocket(){return {socket,isConnected:true}}`;if(id==='\0room-db')return db},configureServer(server){server.middlewares.use(async(req,res,next)=>{if(!/^\/(?:room-fixture(?:\?|$)|schach-treff\/einladung\/|(?:chat|world-chat|home)(?:\?|$))/.test(req.url))return next();res.setHeader('content-type','text/html');res.end(await server.transformIndexHtml('/room-fixture','<!doctype html><html><head><title>ChessAZ</title><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0"><div id="root"></div><script type="module" src="/__room_fixture.tsx"></script></body></html>'));});}});
export async function checkRoomLayout(moderation = false, polish = false, worldFlag = null, welcomeLayout = false){
 const server=await createServer({configFile:false,define:{'import.meta.env.VITE_WORLD_CHAT_ENABLED':JSON.stringify(worldFlag?'true':'false'),'import.meta.env.VITE_VORBEREITUNG_ENABLED':JSON.stringify(polish&&worldFlag===null?'true':'false'),'import.meta.env.VITE_SPIELER_V1_ENABLED':JSON.stringify(worldFlag!==null?'true':'false'),'import.meta.env.VITE_SERVER_URL':JSON.stringify('http://127.0.0.1:9'),'import.meta.env.VITE_SCHACH_TREFF_V2':JSON.stringify(polish?'true':'false'),'import.meta.env.VITE_CLUBS_NRW_ENABLED':JSON.stringify(polish?'true':'false'),'import.meta.env.VITE_SPIELTAG_ENABLED':JSON.stringify(moderation&&polish?'true':'false'),'import.meta.env.VITE_SCHACH_TREFF_MODERATION_ENABLED':JSON.stringify(moderation?'true':'false')},cacheDir:join(tmpdir(),'room-vite-'+process.pid),optimizeDeps:{noDiscovery:true,include:['react','react-dom/client','react-router-dom','lucide-react']},plugins:[makePlugin(worldFlag),react()],server:{host:'127.0.0.1',port:0,hmr:false,fs:{strict:false}}});let chrome,ws,profile;const pending=new Map();
 try{await server.listen();const bin=process.env.CHROME_BIN||['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);assert.ok(bin,'Chromium required for Schach-Treff layout');profile=await mkdtemp(join(tmpdir(),'schach-rooms-'));chrome=spawn(bin,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-first-run','--remote-allow-origins=*','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:['ignore','ignore','pipe']});let stderr='';chrome.stderr.on('data',c=>stderr=(stderr+c).slice(-4000));const pause=ms=>new Promise(r=>setTimeout(r,ms));let port;for(let i=0;i<600;i++){if(chrome.exitCode!==null)throw Error(stderr);try{port=Number((await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]);if(port)break}catch{}await pause(50)}assert.ok(port,stderr);const targets=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true})});let seq=0;ws.addEventListener('message',({data})=>{const m=JSON.parse(data),p=pending.get(m.id);if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result)}});const cdp=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout '+method))},20000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}))});const evaluate=async expression=>{let x=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(x.exceptionDetails)throw Error(JSON.stringify(x.exceptionDetails));return x.result.value};const wait=async expression=>{for(let i=0;i<240;i++){if(await evaluate('Boolean('+expression+')'))return;await pause(50)}throw Error('Fixture did not load '+expression)};await cdp('Runtime.enable');await cdp('Page.enable');await cdp('Page.bringToFront');await cdp('Emulation.setFocusEmulationEnabled',{enabled:true});if(process.env.SECTIONS_CAPTURE)await mkdir(process.env.SECTIONS_CAPTURE,{recursive:true});
 const waitForInter=()=>wait(`document.fonts.status==='loaded'&&[...document.fonts].some(f=>f.family.replace(/['"]/g,'')==='Inter'&&f.status==='loaded')`);
   if (welcomeLayout && worldFlag === null) {
     const root = server.resolvedUrls.local[0];
     await cdp('Network.enable');
     await cdp('Network.setBlockedURLs', { urls: ['https://*'] });
     const resize = (width, mobile = false) => cdp('Emulation.setDeviceMetricsOverride', {
       width, height: 900, deviceScaleFactor: 1, mobile,
     });
     const open = async path => {
       await cdp('Page.navigate', { url: root + path });
       await wait("document.querySelector('.st-messages .st-message') && document.querySelector('.st-composer')");
     };
     const labels = {
       de: ['Für deutschsprachige Schachspieler', 'Schach verbindet', 'Spielen', 'Reden', 'Freunde finden'],
       ru: ['для немецкоязычных шахматистов', 'Шахматы объединяют', 'Играйте', 'Общайтесь', 'Заводите друзей'],
     };
     for (const width of [1024, 1280, 1440, 1920]) {
       await resize(width);
       await open('chat?role=member');
       for (const [language, [existingMotto, motto, ...items]] of Object.entries(labels)) {
         const context = language + ' at ' + width + 'px';
         await evaluate('window.setFixtureLanguage(' + JSON.stringify(language) + ')');
         await wait('document.querySelector(".st2-welcome-motto")?.textContent === ' + JSON.stringify(motto));
         await evaluate("document.fonts.ready.then(() => true)");
         const layout = await evaluate(`(() => {
           const chat = document.querySelector('.st-chat'), feed = chat.querySelector('.st-messages');
           const header = chat.querySelector('.st-chat-header'), countryLine = header.querySelector('.st2-dach');
           const oldMotto = header.querySelector('h2'), welcome = chat.querySelector('.st2-welcome');
           const motto = welcome.querySelector('p'), row = welcome.querySelector('ul');
           const online = header.querySelector('.st2-online'), seeks = [...document.querySelectorAll('.st2-seek-trigger')];
           const rect = element => element.getBoundingClientRect();
           const box = rect(welcome), rowBox = rect(row);
           const fits = element => {
             const r = rect(element), range = document.createRange();
             range.selectNodeContents(element);
             const ink = range.getBoundingClientRect();
             return r.left >= box.left - 1 && r.right <= box.right + 1
               && r.top >= box.top && r.bottom <= box.bottom
               && ink.left >= r.left - 1 && ink.right <= r.right + 1
               && r.height <= Math.max(parseFloat(getComputedStyle(element).lineHeight), 16) + 1;
           };
           const rows = [...row.querySelectorAll('li')];
           return {
             count: document.querySelectorAll('.st2-welcome').length,
             followsHeader: header.nextElementSibling === welcome,
             belowDach: rect(countryLine).bottom <= box.top,
             aboveFeed: box.bottom <= rect(feed).top && box.bottom <= rect(feed.querySelector('.st-message')).top + (feed.scrollTop || 0) + 1,
             motto: motto.textContent, items: rows.map(li => li.textContent),
             singleLine: fits(motto) && rows.every(li => fits(li) && Math.abs(rect(li).top - rowBox.top) < 1),
             noScroll: document.documentElement.scrollWidth <= innerWidth + 1
               && chat.scrollWidth <= chat.clientWidth + 1 && welcome.scrollWidth <= welcome.clientWidth + 1,
             fullWidth: Math.abs(box.left - rect(feed).left) < 1 && Math.abs(box.right - rect(feed).right) < 1,
             height: box.height,
             widths: [box.width, rowBox.width, chat.clientWidth, chat.scrollWidth, document.documentElement.scrollWidth],
             existingHeader: oldMotto.textContent.includes(${JSON.stringify(existingMotto)})
               && header.querySelectorAll('h2').length === 1 && rect(oldMotto).height > 0
               && rect(countryLine).height > 0 && countryLine.querySelectorAll('svg').length === 3,
             onlinePresent: Boolean(online?.getAttribute('aria-label')),
             onlineHidden: rect(online).width === 0,
             seekUnchanged: seeks.length === 1 && !!seeks[0].closest('.st2-rooms-seek') && rect(seeks[0]).height >= 44,
             feedScrolls: feed.clientHeight > 0 && feed.scrollHeight > feed.clientHeight,
           };
         })()`);
         const diagnostic = context + ': ' + JSON.stringify(layout);
         assert.equal(layout.count, 1, diagnostic);
         assert.equal(layout.motto, motto, diagnostic);
         assert.deepEqual(layout.items, items, diagnostic);
         assert.ok(layout.followsHeader && layout.belowDach && layout.aboveFeed && layout.fullWidth, diagnostic);
         assert.ok(layout.singleLine && layout.noScroll, diagnostic);
         if (width === 1280) assert.ok(layout.height <= 96, diagnostic);
         assert.ok(layout.existingHeader && layout.seekUnchanged && layout.onlinePresent, diagnostic);
         assert.ok(layout.onlineHidden, 'Online pill remains hidden by the pre-existing desktop General header rule: ' + diagnostic);
         assert.ok(layout.feedScrolls, diagnostic);
         const atBottom = "(() => {const e=document.querySelector('.st-messages');return e.scrollHeight-e.clientHeight-e.scrollTop<=2;})()";
         await evaluate("document.querySelector('.st-messages').scrollTop=document.querySelector('.st-messages').scrollHeight");
         await wait(atBottom);
         const newest = 'Newest fixture message, ' + context;
         await evaluate("document.querySelector('.st-composer input').focus()");
         await cdp('Input.insertText', { text: newest });
         await wait("!document.querySelector('.st-composer .st-send').disabled");
         await evaluate("document.querySelector('.st-composer').requestSubmit()");
         await wait('([...document.querySelectorAll(".st-messages .st-message")].at(-1)?.textContent.includes(' + JSON.stringify(newest) + ') && (' + atBottom + '))');
         if (process.env.SECTIONS_CAPTURE && [1280, 1440].includes(width)) {
           await evaluate("document.querySelector('.st-messages').scrollTop=0");
           await evaluate("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))");
           const clip = await evaluate(`(() => {
             const chat = document.querySelector('.st-chat').getBoundingClientRect();
             const first = document.querySelector('.st-messages .st-message').getBoundingClientRect();
             const x = Math.floor(chat.left), y = Math.floor(chat.top);
             return {x, y, width: Math.ceil(chat.right) - x, height: Math.ceil(first.bottom) + 8 - y, scale: 1};
           })()`);
           const shot = await cdp('Page.captureScreenshot', { format: 'png', clip });
           await writeFile(join(process.env.SECTIONS_CAPTURE, 'Welcome-' + width + '-' + language.toUpperCase() + '.png'), Buffer.from(shot.data, 'base64'));
           await evaluate("document.querySelector('.st-messages').scrollTop=document.querySelector('.st-messages').scrollHeight");
         }
       }
     }
     await resize(1280);
     await open('chat?club=22222222-2222-4222-8222-222222222222&role=member');
     await wait("document.querySelector('.st-chat-header h2')?.textContent==='Schachverein'");
     assert.equal(await evaluate("Boolean(document.querySelector('.st2-welcome'))"), false, 'club room');
     await open('chat?mobileFixture=1&club=44444444-4444-4444-8444-444444444444&role=member');
     await wait("document.querySelector('.st2-dm-title')?.textContent==='Maksim' && document.querySelector('.st2-direct-name')?.textContent==='Maksim'");
     assert.equal(await evaluate("window.fixtureDirectListRequests"), 1, 'desktop DM header and sidebar share one authorized directory query');
     assert.equal(await evaluate("Boolean(document.querySelector('.st2-welcome'))"), false, 'direct message');
     await evaluate("window.desktopChatDocumentMarker = 'DM navigation'");
     await evaluate("document.querySelector('.st-back-general').click()");
     await wait("!new URLSearchParams(location.search).has('club') && document.querySelector('.st2-welcome') && document.querySelector('.st-message') && document.querySelector('.st2-direct > a')");
     await evaluate("document.querySelector('.st2-direct > a').click()");
     await wait("document.querySelector('.st2-dm-title')?.textContent==='Maksim' && document.querySelector('.st-message')");
     assert.equal(await evaluate("window.desktopChatDocumentMarker"), 'DM navigation', 'DM and General links do not reload the desktop document');
     for (const width of [375, 390]) {
       await resize(width, true);
       await open('chat?mobileFixture=1&role=member');
       await wait("document.querySelector('.st-mobile-v2')");
       assert.equal(await evaluate("Boolean(document.querySelector('.st2-welcome'))"), false, 'mobile ' + width);
     }
     return;
   }
 if (worldFlag !== null) {
   const root=server.resolvedUrls.local[0];
   await cdp('Network.enable');
   await cdp('Network.setBlockedURLs',{urls:['https://*']});
   await cdp('Emulation.setDeviceMetricsOverride',{width:1366,height:900,deviceScaleFactor:1,mobile:false});
   await cdp('Page.navigate',{url:root+'world-chat'});
   await wait("document.querySelector('aside a[href=\"/profile\"]')");
   assert.equal(await evaluate("Boolean(document.querySelector('aside a[href=\"/spieler\"]'))"),false);
   if (!worldFlag) {
     await wait("location.pathname==='/home'");
     assert.equal(await evaluate("Boolean(document.querySelector('aside a[href=\"/world-chat\"]'))"),false);
     assert.equal(await evaluate("Boolean(document.querySelector('[data-world-chat]'))"),false);
     return;
   }
   // About on desktop: title and silver Close on one row, whole text, nothing sticks out.
   const checkAbout=async room=>{
     await evaluate("document.querySelector('.st-menu>button').click()");await wait("document.querySelector('.st-menu nav')");
     await evaluate("[...document.querySelectorAll('.st-menu nav>button:not(.st2-feedback)')].at(-1).click()");
     await wait("document.querySelector('dialog[open] .st2-about')");
     const about=await evaluate(`(()=>{const d=document.querySelector('dialog[open]'),h=d.querySelector('h2'),x=d.querySelector('.st-close'),a=h.getBoundingClientRect(),b=x.getBoundingClientRect(),box=d.getBoundingClientRect();return {
       labelled:d.getAttribute('aria-labelledby')===h.id,font:getComputedStyle(h).fontFamily,brand:d.querySelector('.st-brand-wordmark').textContent,items:d.querySelectorAll('.st2-about li svg').length,
       row:Math.abs((a.top+a.bottom)/2-(b.top+b.bottom)/2),apart:b.left-a.left,close:getComputedStyle(x).color,wide:d.scrollWidth-d.clientWidth,tall:d.scrollHeight-d.clientHeight,share:!!d.querySelector('.st2-about-share button'),inside:box.top>=0&&box.bottom<=innerHeight}})()`);
     assert.ok(about.labelled&&about.font.includes('Bodoni Moda')&&about.brand==='Chessaz.de'&&about.items===5&&about.row<=8&&about.apart>100&&about.close==='rgb(221, 226, 230)'&&about.wide<=0&&about.tall<=0&&about.inside&&about.share===(room==='world'),room+' '+JSON.stringify(about));
     if(process.env.SECTIONS_CAPTURE){const shot=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(join(process.env.SECTIONS_CAPTURE,'About-desktop-'+room+'.png'),Buffer.from(shot.data,'base64'));}
     await evaluate("document.querySelector('dialog[open] .st-close').click()");await wait("!document.querySelector('dialog[open]')");
   };
   const click=selector=>evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
   assert.equal(await evaluate("document.querySelector('aside a[href=\"/profile\"]').nextElementSibling.getAttribute('href')"),'/world-chat');
   await wait("document.querySelector('.st2-general-motto')?.textContent.includes('Шахматы объединяют мир') && document.querySelector('.st-messages')?.textContent.includes('Привет из World Chat')");
   assert.equal(await evaluate("document.querySelector('[data-world-chat] .st-columns').children.length"),3);
   assert.equal(await evaluate("Boolean(document.querySelector('[data-world-chat] .st2-dach'))"),false);
   await evaluate("document.fonts.ready");
   if(process.env.SECTIONS_CAPTURE) {
     const shot=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
     await writeFile(join(process.env.SECTIONS_CAPTURE,'World-Chat-and-desktop-navigation-1366x900.png'),Buffer.from(shot.data,'base64'));
   }
   await checkAbout('world');
   // Tournaments, members and ranking share the About look: no gold in any of the menu windows.
   for(const [i,name] of ['tournaments','members','ranking'].entries()){
     await evaluate("document.querySelector('.st-menu>button').click()");await wait("document.querySelector('.st-menu nav')");
     await evaluate(`[...document.querySelectorAll('.st-menu nav>button:not(.st2-feedback)')][${i}].click()`);
     await wait("document.querySelector('dialog[open]>.st2-about-title')");
     const seen=await evaluate(`(()=>{const d=document.querySelector('dialog[open]'),h=d.querySelector('h2');return {labelled:d.getAttribute('aria-labelledby')===h.id,size:getComputedStyle(h).fontSize,gold:[...d.querySelectorAll('*')].filter(e=>getComputedStyle(e).color==='rgb(217, 174, 91)').length,wide:d.scrollWidth-d.clientWidth}})()`);
     assert.ok(seen.labelled&&seen.size==='27px'&&!seen.gold&&seen.wide<=0,name+' '+JSON.stringify(seen));
     if(name==='members')assert.equal(await evaluate("(()=>{const text=e=>[e.querySelector('.st2-members-label').textContent,[...e.querySelectorAll('.st2-members li')].map(li=>[li.textContent,!!li.querySelector('.st2-dot'),[...li.querySelectorAll('.st2-icon-small')].map(b=>b.title)])];return JSON.stringify(text(document.querySelector('dialog[open] .st2-side')))===JSON.stringify(text(document.querySelector('.st-columns>.st2-side')))})()"),true,'the members window repeats the members column');
     if(process.env.SECTIONS_CAPTURE){const shot=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(join(process.env.SECTIONS_CAPTURE,'Panel-'+name+'.png'),Buffer.from(shot.data,'base64'));}
     await evaluate("document.querySelector('dialog[open] .st-close').click()");await wait("!document.querySelector('dialog[open]')");
   }
   await evaluate("[...document.querySelectorAll('.st2-settings-link')].at(-1).click()");await wait("document.querySelector('dialog[open] .st2-settings-form .st2-primary:not(:disabled)')");
   assert.equal(await evaluate("getComputedStyle(document.querySelector('dialog[open] .st2-settings-form .st2-primary')).color"),'rgb(221, 226, 230)','Save is silver graphite');
   const settings=await evaluate("(()=>{const d=document.querySelector('dialog[open]');return {wide:d.scrollWidth-d.clientWidth,close:d.querySelector('.st2-modal-head button').getBoundingClientRect().width}})()");
   assert.ok(settings.wide<=0&&settings.close===44,JSON.stringify(settings));
   if(process.env.SECTIONS_CAPTURE){const shot=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(join(process.env.SECTIONS_CAPTURE,'Settings-desktop.png'),Buffer.from(shot.data,'base64'));}
   await evaluate("document.querySelector('dialog[open] .st2-modal-head button').click()");await wait("!document.querySelector('dialog[open]')");
   await evaluate("document.querySelector('[data-world-chat] .st-composer input').focus()");
   // The frame of the message field is silver steel with champagne, not gold, and the field keeps its size.
   const field=await evaluate(`(()=>{const e=document.activeElement,s=getComputedStyle(e),outline=s.outlineColor,on=e.getBoundingClientRect();e.blur();const off=e.getBoundingClientRect();e.focus();return {outline,same:Math.abs(on.width-off.width)<.1&&Math.abs(on.height-off.height)<.1}})()`);
   assert.ok(field.same&&!field.outline.includes('217, 174, 91'),JSON.stringify(field));
   if(process.env.SECTIONS_CAPTURE){const shot=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(join(process.env.SECTIONS_CAPTURE,'Composer-desktop-world.png'),Buffer.from(shot.data,'base64'));}
   await cdp('Input.insertText',{text:'World fixture post'});
   await wait("!document.querySelector('[data-world-chat] .st-send').disabled");
   assert.equal(await evaluate("[...document.querySelectorAll('[data-world-chat] .st-composer input')].at(0).value"),'World fixture post');
   await evaluate("document.querySelector('[data-world-chat] .st-composer').requestSubmit()");
   await wait("window.fixtureWorldPost?.body==='World fixture post'");
   await wait("document.querySelector('.st-messages')?.textContent.includes('World fixture post')");
   const cardActions=selector=>evaluate(`[...document.querySelectorAll(${JSON.stringify(selector+' .st2-card-actions button')})].map(button=>button.textContent.trim())`);
   const coordinatesOutside=selector=>evaluate(`(()=> {
     const board=document.querySelector(${JSON.stringify(selector)}), rect=board.getBoundingClientRect();
     const labels=css=>[...board.querySelectorAll(css)];
     const ranks=labels('.st2-rank'), files=labels('.st2-file');
     const small=label=>getComputedStyle(label).fontSize==='9px';
     return {
       ranks:ranks.map(e=>e.textContent).join(''), files:files.map(e=>e.textContent).join(''),
       fits:ranks.every(e=>small(e)&&e.getBoundingClientRect().right<=rect.left+.1)
         &&files.every(e=>small(e)&&e.getBoundingClientRect().top>=rect.bottom+2),
       square:Math.abs(rect.width-rect.height)<1,
     };
   })()`);
   const coordsWhite={ranks:'87654321',files:'abcdefgh',fits:true,square:true};
   const coordsBlack={ranks:'12345678',files:'hgfedcba',fits:true,square:true};
   assert.deepEqual(await coordinatesOutside('.st-messages .st2-position .st2-board'),coordsWhite);
   await click('.st-messages .st2-position .st2-flip-board');
   assert.deepEqual(await coordinatesOutside('.st-messages .st2-position .st2-board'),coordsBlack);

   assert.deepEqual(await cardActions('.st-messages'),['Открыть в анализе']);
   assert.equal(await evaluate("getComputedStyle(document.querySelector('.st-messages .st2-bronze-outline')).color"),'rgb(211, 206, 194)');
   assert.equal(await evaluate("getComputedStyle(document.querySelector('.st-messages .st2-bronze-outline')).backgroundColor"),'rgb(36, 40, 43)');
   assert.ok(await evaluate("Boolean(document.querySelector('.st-composer button[aria-label=\"Отправить позицию\"]'))"));
   await click('.st-messages .st2-replies');
   await wait("document.querySelector('.st2-thread-list .st2-position')");
   assert.deepEqual(await cardActions('.st2-thread'),['Открыть в анализе','Открыть в анализе']);
   assert.deepEqual(await coordinatesOutside('.st2-thread .st2-position .st2-board'),coordsWhite);
   await evaluate("document.querySelector('.st2-thread-form input').focus()");
   await cdp('Input.insertText',{text:'World text reply'});
   await evaluate("document.querySelector('.st2-thread-form').requestSubmit()");
   await wait("window.fixtureWorldPost?.parent_id==='world-3' && window.fixtureWorldPost.body==='World text reply' && !window.fixtureWorldPost.fen && document.querySelector('.st2-thread-list')?.textContent.includes('World text reply')");
   await cdp('Page.navigate',{url:root+'world-chat?club=22222222-2222-4222-8222-222222222222'});
   await wait("document.querySelector('.st-messages')?.textContent.includes('Привет из World Chat')");
   assert.equal(await evaluate("Boolean(document.querySelector('[data-world-chat] .st-back-general'))"),false);
   assert.equal(await evaluate("window.fixtureWorldJoins"),1);
   await cdp('Page.navigate',{url:root+'world-chat?join=duplicate'});
   await wait("document.querySelector('.st-messages')?.textContent.includes('Привет из World Chat')");
   await cdp('Page.navigate',{url:root+'world-chat?join=denied'});
   await wait("document.querySelector('[data-world-chat] .st-surface button')");
   assert.equal(await evaluate("window.fixtureWorldJoins"),1);
   await click('[data-world-chat] .st-surface button');
   await wait("document.querySelector('.st-messages')?.textContent.includes('Привет из World Chat')");
   await cdp('Page.navigate',{url:root+'world-chat?missing=1'});
   await wait("document.querySelector('[data-world-chat]')?.textContent.includes('Мировой чат ещё не настроен')");
   await cdp('Page.navigate',{url:root+'world-chat?guest=1'});
   await wait("document.querySelector('[data-world-chat] a[href=\"/profile?returnTo=%2Fworld-chat\"]')");
   assert.equal(await evaluate("window.fixtureWorldJoins"),undefined);
   await cdp('Page.navigate',{url:root+'chat?positionFixture=1'});
   await wait("document.querySelectorAll('.st2-dach svg').length===3");
   assert.equal(await evaluate("Boolean(document.querySelector('[data-world-chat]'))"),false);
   await wait("document.querySelector('.st-messages .st2-position')");
   assert.deepEqual(await cardActions('.st-messages'),['Ответить позицией','Открыть в анализе']);
   assert.equal(await evaluate("getComputedStyle(document.querySelector('.st-messages .st2-bronze-outline')).color"),'rgb(211, 206, 194)');
   assert.equal(await evaluate("getComputedStyle(document.querySelector('.st-messages .st2-bronze-outline')).backgroundColor"),'rgb(36, 40, 43)');
   assert.equal(await evaluate("getComputedStyle(document.querySelector('.st-messages .st2-position .st2-secondary')).backgroundColor"),'rgb(31, 41, 37)');
   assert.deepEqual(await coordinatesOutside('.st-messages .st2-position .st2-board'),coordsWhite);
   assert.equal(await evaluate("Boolean(document.querySelector('.st-club-board-header,.kb'))"),false);
   if (welcomeLayout) {
     await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
     await cdp('Page.navigate', { url: root + 'world-chat' });
     await wait("document.querySelector('[data-world-chat] .st-messages .st-message')");
     assert.equal(await evaluate("Boolean(document.querySelector('.st2-welcome'))"), false, 'World Chat');
     assert.ok(await evaluate("document.querySelector('.st2-general-motto').textContent.includes('Шахматы объединяют мир')"));
     if (process.env.SECTIONS_CAPTURE) {
       await evaluate('document.fonts.ready.then(() => true)');
       const shot = await cdp('Page.captureScreenshot', { format: 'png' });
       await writeFile(join(process.env.SECTIONS_CAPTURE, 'World-Chat-1280.png'), Buffer.from(shot.data, 'base64'));
     }
   }
   return;
 }
 if (moderation && polish) {
   const root=server.resolvedUrls.local[0], base=root+'chat?mobileFixture=1&role=member&polish=1';
   const capture=async name=>{if(process.env.SECTIONS_CAPTURE){const shot=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(join(process.env.SECTIONS_CAPTURE,'schach-treff-mobile-v2-'+name+'.png'),Buffer.from(shot.data,'base64'));}};
   const click=async selector=>{await wait(`document.querySelector(${JSON.stringify(selector)})`);await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);};
   const closeSheet=async()=>{await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await wait("!document.querySelector('dialog[open]')");};
   const checkUnreadDot=async()=>{
    await wait("document.documentElement.hasAttribute('data-schach-treff-unread')");
    const result=await evaluate(`(()=>{const root=document.documentElement,tile=document.querySelector('[data-mobile-app-nav] a[href="/chat"]'),icon=tile.firstElementChild,style=()=>getComputedStyle(icon,'::after'),s=style(),r=icon.getBoundingClientRect(),t=tile.getBoundingClientRect(),left=r.right-parseFloat(s.right)-parseFloat(s.width),top=r.top+parseFloat(s.top);const active={content:s.content,gradient:s.backgroundImage,width:s.width,height:s.height,animation:s.animationName,inside:left>=r.right&&left+8+1.5<=t.right&&top-1.5>=t.top};root.removeAttribute('data-schach-treff-unread');const absent=style().content;root.setAttribute('data-schach-treff-unread','');return {active,absent};})()`);
    assert.equal(result.active.gradient,'linear-gradient(135deg, rgb(91, 123, 234), rgb(157, 124, 240))');
    assert.equal(result.active.width,'8px');assert.equal(result.active.height,'8px');assert.equal(result.active.animation,'none');assert.ok(result.active.inside,JSON.stringify(result));assert.equal(result.absent,'none');
   };
   const settle=()=>evaluate("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))");
   // The first opening paints the root while replies are still being fetched.
   // A long thread needs a scrollbar as soon as the replies arrive.
   await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
   await cdp('Page.navigate',{url:base+'&delayFeed=1'});
   await wait("window.releaseFeed && document.querySelector('.st-composer textarea')");
   await evaluate(`(()=>{
     const field=document.querySelector('.st-composer textarea');
     Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,'draft');
     field.dispatchEvent(new Event('input',{bubbles:true}));
   })()`);
   await settle();
   assert.equal(await evaluate("document.querySelector('.st-composer .st-send').disabled"),true);
   await evaluate("window.releaseFeed()");
   await wait("document.querySelector('.st2-replies') && !document.querySelector('.st-composer .st-send').disabled");
   assert.equal(await evaluate("document.querySelector('.st-composer textarea').value"),'draft');
   await cdp('Page.navigate',{url:base+'&longThreadFixture=1'});
   await wait("document.querySelector('.st2-replies')?.textContent.includes('27')");
   await waitForInter();
   await click('.st2-replies');
   await wait("window.releaseFixtureThread && document.querySelector('.st2-thread-root .st2-board')");
   const openingFrames=await evaluate(`(async()=>{
     const scroller=document.querySelector('.st2-thread-content');
     const board=scroller.querySelector('.st2-thread-root .st2-board');
     const frames=[];
     for(let i=0;i<18;i++){
       await new Promise(resolve=>requestAnimationFrame(resolve));
       const {left,width}=board.getBoundingClientRect();
       frames.push({left,width,available:scroller.clientWidth,
         replies:scroller.querySelectorAll('.st2-thread-list > li').length});
       if(i===2) window.releaseFixtureThread();
     }
     return frames;
   })()`);
   assert.equal(openingFrames[0].replies,0,'measure the board before replies arrive');
   assert.equal(openingFrames.at(-1).replies,27,'measure the board after all replies arrive');
   assert.ok(openingFrames.every(frame=>Math.abs(frame.left-openingFrames[0].left)<=1
      && Math.abs(frame.width-openingFrames[0].width)<=1),
     'opening a long thread keeps the board horizontally stable: '+JSON.stringify(openingFrames));
   await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:720,deviceScaleFactor:1,mobile:true});
   await settle();
   const rootThreadBoard='.st2-thread-root .st2-board';
   const viewedThreadBoard='.st2-thread-list > li:nth-child(27) .st2-board';
   const threadBoardInView=selector=>`(()=>{
     const view=document.querySelector('.st2-thread-content'), board=view.querySelector(${JSON.stringify(selector)});
     if(!board)return false;
     const frame=view.getBoundingClientRect(), pos=board.getBoundingClientRect();
     return pos.top>=frame.top-1 && pos.bottom<=frame.bottom+1;
   })()`;
   const scrollThreadTo=selector=>evaluate(`(()=>{
     const view=document.querySelector('.st2-thread-content'), item=view.querySelector(${JSON.stringify(selector)});
     const frame=view.getBoundingClientRect(), pos=item.getBoundingClientRect();
     view.scrollTop+=pos.top-frame.top-(view.clientHeight-pos.height)/2;
   })()`);
   const textInThread='.st2-thread-list > li:nth-child(14)';
   const centeredJump='Boolean(document.querySelector(".st2-position-jump .lucide-locate-fixed"))';
   const jumpButtonBounds=()=>evaluate(`(()=>{
     const r=document.querySelector('.st2-position-jump').getBoundingClientRect();
     return [r.left,r.top,r.width,r.height];
   })()`);
   assert.ok(await evaluate(threadBoardInView(rootThreadBoard)+' && '+centeredJump),
     'opening the thread keeps the current-position button visible over the root');
   const rootedJumpBounds=await jumpButtonBounds();
   await scrollThreadTo(textInThread);
   await wait("document.querySelector('.st2-position-jump .lucide-arrow-up')");
   assert.deepEqual(await jumpButtonBounds(),rootedJumpBounds,'the arrow and center icons occupy the same space');
   await click('.st2-position-jump');
   await wait(threadBoardInView(rootThreadBoard)+' && '+centeredJump);
   await evaluate("(()=>{const view=document.querySelector('.st2-thread-content');view.scrollTop=view.scrollHeight})()");
   await settle();
   await wait(threadBoardInView(viewedThreadBoard)+' && '+centeredJump);
   await evaluate('window.appendFixturePosition();window.pollFixtureThread()');
   await wait("document.querySelector('.st2-thread-list > li:last-child > p')?.textContent==='2. Nf3'");
   await settle();
   await wait(threadBoardInView('.st2-thread-list > li:last-child .st2-board')+
     ' && document.querySelector(".st2-position-jump .lucide-arrow-up")');
   await scrollThreadTo(textInThread);
   await wait("document.querySelector('.st2-position-jump .lucide-arrow-down')");
   const jumpFrames=await evaluate(`(async()=>{
     const scroller=document.querySelector('.st2-thread-content');
     const item=scroller.querySelector('.st2-thread-list > li:nth-child(27)');
     const board=item.querySelector('.st2-board');
     const card=item.querySelector('.st2-position');
     const actions=card.querySelector('.st2-card-actions');
     const form=document.querySelector('.st2-thread-form');
     const read=()=>({top:card.getBoundingClientRect().top,width:board.getBoundingClientRect().width,
       actionsTop:actions.getBoundingClientRect().top,scroll:scroller.scrollTop,polls:window.fixtureThreadPolls||0,
       actionGap:form.getBoundingClientRect().top-actions.getBoundingClientRect().bottom,
       actionsUnclipped:actions.getBoundingClientRect().bottom<=scroller.getBoundingClientRect().bottom+1});
     const start=scroller.scrollTop;
     const frames=[];
     document.querySelector('.st2-position-jump').click();
     const landed=read();
     for(let i=0;i<12;i++){
       await new Promise(resolve=>requestAnimationFrame(resolve));
       frames.push(read());
       if(i===2) window.pollFixtureThread();
     }
     return {start,landed,frames};
   })()`);
   assert.ok(jumpFrames.landed.scroll>jumpFrames.start && await evaluate(threadBoardInView(viewedThreadBoard)),
     'the jump goes back to the viewed board after a newer position arrives');
   assert.ok(jumpFrames.frames.at(-1).polls>jumpFrames.landed.polls,'the thread refreshed after the jump');
   assert.ok([jumpFrames.landed,...jumpFrames.frames].every(frame=>frame.actionGap>=7.75 && frame.actionsUnclipped),
     'both position actions fit with at least 8px above the reply composer: '+JSON.stringify(jumpFrames.landed));
   assert.ok(jumpFrames.frames.every(frame=>frame.scroll===jumpFrames.landed.scroll
      && Math.abs(frame.top-jumpFrames.landed.top)<0.25
      && Math.abs(frame.actionsTop-jumpFrames.landed.actionsTop)<0.25
      && Math.abs(frame.width-jumpFrames.landed.width)<0.25),
     'the viewed position and its actions stay at the landing point through a reply refresh: '+JSON.stringify(jumpFrames));
   const viewedActions='.st2-thread-list > li:nth-child(27) .st2-card-actions';
   const viewedActionBottom=()=>evaluate(`(()=>{
     const view=document.querySelector('.st2-thread-content'), actions=view.querySelector('${viewedActions}');
     return actions.getBoundingClientRect().bottom-view.getBoundingClientRect().bottom;
   })()`);
   await evaluate(`(()=>{
     const view=document.querySelector('.st2-thread-content'), actions=view.querySelector('${viewedActions}');
     view.scrollTop+=actions.getBoundingClientRect().bottom-view.getBoundingClientRect().bottom-14;
   })()`);
   await settle();
   assert.ok(await evaluate(threadBoardInView(viewedThreadBoard)+' && '+centeredJump));
   assert.ok(await viewedActionBottom()>10,'a fully visible board can still have clipped actions');
   await click('.st2-position-jump');
   await settle();
   assert.ok(await viewedActionBottom()<=1,'using the button with a visible board brings its actions into view');
   assert.ok(await evaluate(threadBoardInView(viewedThreadBoard)+' && '+centeredJump));
   await evaluate(`(()=>{
     const draft=document.querySelector('.st2-thread-form textarea');
     draft.focus();Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(draft,'Current board draft');
     draft.dispatchEvent(new Event('input',{bubbles:true}));
   })()`);
   await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:420,screenWidth:390,screenHeight:844,deviceScaleFactor:1,mobile:true});
   await wait("document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard')");
   await scrollThreadTo(viewedThreadBoard);
   await settle();
   const viewedWidth=await evaluate(`document.querySelector('${viewedThreadBoard}').getBoundingClientRect().width`);
   await scrollThreadTo(textInThread);
   await wait("document.querySelector('.st2-position-jump .lucide-arrow-down')");
   await click('.st2-position-jump');
   await wait(threadBoardInView(viewedThreadBoard));
   assert.equal(await evaluate(`document.querySelector('${viewedThreadBoard}').getBoundingClientRect().width`),viewedWidth);
   assert.ok(await evaluate("document.activeElement?.matches('.st2-thread-form textarea') && document.activeElement.value==='Current board draft'"),
     'returning to the viewed board keeps the keyboard and draft');
   const tapThreadJump=async()=>{
     const point=await evaluate(`(()=>{
       const button=document.querySelector('.st2-position-jump'),r=button.getBoundingClientRect();
       return {x:r.left+r.width/2,y:r.top+r.height/2};
     })()`);
     await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
     await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   };
   await scrollThreadTo(textInThread);
   await wait("document.querySelector('.st2-position-jump .lucide-arrow-down')");
   await tapThreadJump();
   await wait(threadBoardInView(viewedThreadBoard));
   assert.ok(await evaluate("document.activeElement?.matches('.st2-thread-form textarea') && document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard')"),
     'a real touch on the jump preserves an already open keyboard');
   for (const activation of ['click','touch']) {
     // Android Back can restore the full viewport while the textarea retains focus.
     await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:720,screenWidth:390,screenHeight:844,deviceScaleFactor:1,mobile:true});
     await wait("!document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard')");
     assert.ok(await evaluate("document.activeElement===document.querySelector('.st2-thread-form textarea')"),
       'precondition: keyboard closed without blurring the draft editor');
     await scrollThreadTo(viewedThreadBoard);
     await settle();
     await scrollThreadTo(textInThread);
     await wait("document.querySelector('.st2-position-jump .lucide-arrow-down')");
     if (activation==='touch') await tapThreadJump();
     else await click('.st2-position-jump');
     await wait(threadBoardInView(viewedThreadBoard));
     await settle();
     assert.ok(await evaluate("(()=>{const input=document.querySelector('.st2-thread-form textarea');return document.activeElement!==input && input.value==='Current board draft' && !document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard')})()"),
       'closed keyboard stays closed and the unsent draft survives: '+activation);
     assert.ok(await viewedActionBottom()<=1,'position actions remain visible after keyboard dismissal: '+activation);
     if (activation==='click') {
       await evaluate("document.querySelector('.st2-thread-form textarea').focus()");
       await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:420,screenWidth:390,screenHeight:844,deviceScaleFactor:1,mobile:true});
       await wait("document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard')");
     }
   }
   const viewportGeometry=()=>evaluate(`(()=>{const page=document.querySelector('.st-mobile-v2'),title=page.querySelector('.st-mobile-v2-title'),more=title.querySelector('button'),composer=page.querySelector('.st-composer'),nav=document.querySelector('[data-mobile-app-nav]'),ancestors=[];for(let e=page;e;e=e.parentElement)ancestors.push({node:e.tagName,id:e.id,overflow:e.scrollHeight-e.clientHeight,scrollTop:e.scrollTop});const r=e=>e.getBoundingClientRect();return {ancestors,scrollTop:document.scrollingElement.scrollTop,top:r(title).top,titleBottom:r(title).bottom,moreTop:r(more).top,moreBottom:r(more).bottom,keyboard:page.hasAttribute('data-st-keyboard'),navHidden:getComputedStyle(nav).display==='none',gap:(getComputedStyle(nav).display==='none'?(visualViewport?.height??innerHeight):r(nav).top)-r(composer).bottom,navBottom:r(nav).bottom,visible:visualViewport?.height??innerHeight,layout:innerHeight,feed:page.querySelector('.st-messages').clientHeight,atEnd:(()=>{const f=page.querySelector('.st-messages');return f.scrollHeight-f.clientHeight-f.scrollTop<=2})()}})()`);
   const viewportFits=async context=>{
     await waitForInter();
     await settle();
     const g=await viewportGeometry();
     const fits=g.scrollTop===0&&g.ancestors.every(a=>a.scrollTop===0&&a.overflow<=1)&&g.top>=-1&&g.moreTop>=-1&&g.moreBottom<=g.titleBottom+1&&g.titleBottom<g.visible&&g.keyboard===g.navHidden&&g.gap>=6&&g.gap<=10&&g.navBottom<=g.visible+1&&g.feed>0;
     if(!fits){
       const diagnostics=await evaluate(`(()=>{
         const overflowing=[];
         for(let e=document.querySelector('.st-mobile-v2');e;e=e.parentElement){
           const overflow=e.scrollHeight-e.clientHeight;
           if(overflow<=1)continue;
           overflowing.push({tagName:e.tagName,className:e.className,overflow,
             children:[...e.children].map(c=>({tagName:c.tagName,className:c.getAttribute('class')??'',
               height:c.getBoundingClientRect().height,scrollHeight:c.scrollHeight}))});
         }
         return {overflowing,fontStatus:document.fonts.status,
           loadedFontFamilies:[...new Set([...document.fonts].filter(f=>f.status==='loaded').map(f=>f.family))]};
       })()`);
       assert.ok(fits,context+' '+JSON.stringify({...g,...diagnostics}));
     }
     if(context==='stress 125'){
       const fonts=await evaluate(`({fontStatus:document.fonts.status,loadedFontFamilies:[...new Set([...document.fonts].filter(f=>f.status==='loaded').map(f=>f.family))]})`);
       console.log(context+' '+JSON.stringify({...fonts,ancestors:g.ancestors}));
     }
     return g;
   };
   const coordinatesFit=selector=>evaluate(`(()=>{
     const board=document.querySelector(${JSON.stringify(selector)});
     const rect=board.getBoundingClientRect();
     const next=board.nextElementSibling ?? board.parentElement.querySelector('.st2-position-status,.st2-line');
     const ranks=[...board.querySelectorAll('.st2-rank')].map(label=>label.getBoundingClientRect());
     const files=[...board.querySelectorAll('.st2-file')].map(label=>label.getBoundingClientRect());
     return ranks.length===8&&files.length===8
       && ranks.every(label=>label.width>0&&label.left>=0&&label.right<=rect.left+.1&&label.top>=rect.top&&label.bottom<=rect.bottom)
       && files.every(label=>label.height>0&&label.top>=rect.bottom&&label.bottom<=next.getBoundingClientRect().top&&label.right<=innerWidth);
   })()`);
   const positionFits=async(width,height,captureName)=>{await click('.st2-position-trigger');await wait("document.querySelector('dialog[open] .st2-position-form .st2-board-play button')");await fitsSheet(width,height);const g=await evaluate(`(()=>{const d=document.querySelector('dialog[open]'),form=d.querySelector('.st2-position-form'),b=form.querySelector('.st2-board'),h=d.querySelector('h2'),r=b.getBoundingClientRect(),hr=h.getBoundingClientRect(),style=getComputedStyle(h);return {w:r.width,h:r.height,available:form.clientWidth,squares:b.querySelectorAll('button').length,scroll:d.scrollWidth-d.clientWidth,verticalScroll:getComputedStyle(form.querySelector('.st2-position-content')).overflowY,sendVisible:(()=>{const s=form.querySelector(':scope>button[type=submit]').getBoundingClientRect(),b=d.getBoundingClientRect();return s.height>=44&&s.top>=b.top&&s.bottom<=Math.min(b.bottom,innerHeight)})(),titleHeight:hr.height,lineHeight:parseFloat(style.lineHeight),titleFits:h.scrollWidth<=h.clientWidth+1,wordBreak:style.wordBreak,wrap:style.overflowWrap}})()`);assert.ok(Math.abs(g.w-Math.min(g.available-14,350,width-70))<=1&&Math.abs(g.w-g.h)<=1&&g.squares===64&&g.scroll<=1&&['auto','scroll'].includes(g.verticalScroll)&&g.sendVisible&&g.titleFits&&g.wordBreak==='normal'&&g.wrap==='normal',JSON.stringify(g));assert.ok(await coordinatesFit('dialog[open] .st2-board-play'),'coordinates fit outside the composer board');
     assert.equal(await evaluate("document.querySelector('dialog[open] .st2-line-text').textContent.trim()"),'');
     if(captureName)await capture(captureName);await closeSheet();};
   const fitsSheet=async(width,height)=>{const box=await evaluate(`(()=>{const d=document.querySelector('dialog[open]'),r=d.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,scroll:d.scrollWidth,client:d.clientWidth}})()`);assert.ok(box.left>=-1&&box.right<=width+1&&box.top>=-1&&box.bottom<=height+1&&box.scroll<=box.client+1,JSON.stringify(box));};
   for(const [width,height] of [[360,640],[390,844],[430,932]]){
    await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});await cdp('Page.navigate',{url:base+'&manyMembers=1'});
    await wait("document.querySelector('.st-mobile-play:not(:disabled)')");await evaluate("window.setFixtureLanguage('ru')");
    await click('.st-mobile-play');await wait("document.querySelector('.st-mobile-challenge[open]')");
    await waitForInter();
    const visibleActions=()=>evaluate(`(()=>{const d=document.querySelector('.st-mobile-challenge[open]'),r=d.getBoundingClientRect();return [...d.querySelectorAll('.st-mobile-challenge-actions button')].map(b=>{const x=b.getBoundingClientRect();return x.height>=44&&x.top>=r.top&&x.bottom<=Math.min(r.bottom,innerHeight)&&x.left>=r.left&&x.right<=r.right});})()`);
    assert.deepEqual(await visibleActions(),[true,true]);
    await click('.st-mobile-challenge-kind button:nth-of-type(2)');await wait("document.querySelectorAll('.st-mobile-opponents button').length>=20");await settle();
    assert.deepEqual(await visibleActions(),[true,true]);
    const scroll=await evaluate(`(()=>{const e=document.querySelector('.st-mobile-opponents');const d=document.querySelector('.st-mobile-challenge'),content=d.querySelector('.st-mobile-challenge-content');e.scrollTop=e.scrollHeight;return {opponents:e.scrollTop,dialog:d.scrollTop,content:getComputedStyle(content).overflowY};})()`);
    assert.ok(scroll.opponents>0&&scroll.dialog===0&&scroll.content==='auto',JSON.stringify(scroll));
    assert.deepEqual(await visibleActions(),[true,true]);await capture('personal-actions-'+width+'x'+height);await closeSheet();
   }
   for(const width of [360,390,430]){const height=844;await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});await cdp('Page.navigate',{url:base});await wait("document.querySelector('.st-mobile-play:not(:disabled)')&&document.querySelector('.st-composer')&&document.querySelector('.st-mobile-online-list button')");
     const emblem = '.st-mobile-play .st-mobile-play-emblem';
     await wait(`document.querySelector('${emblem} img')?.naturalWidth > 0`);
     await waitForInter();
     const playArtwork = await evaluate(`(() => {
       const frame = document.querySelector('${emblem}');
       const image = frame.querySelector('img');
       const {width, height} = frame.getBoundingClientRect();
       return {src: image.getAttribute('src'), alt: image.alt, width, height, radius: getComputedStyle(frame).borderRadius};
     })()`);
     assert.deepEqual(playArtwork, {src:'/brand/mobile-matchmaking-scene.webp',alt:'',width:24,height:24,radius:'50%'});
     for(const zoom of [100,125]){await evaluate(`document.documentElement.style.fontSize=17*${zoom}/100+'px'`);
       for(const lang of ['de','en','ua','az','tr','ru']){await evaluate(`window.setFixtureLanguage('${lang}')`);await wait(`document.documentElement.lang==='${lang==='ua'?'uk':lang}'`);await waitForInter();
         const geometry=await evaluate(`(()=>{const f=document.querySelector('.st-messages'),c=document.querySelector('.st-composer'),nav=document.querySelector('[data-mobile-app-nav]'),labels=[...nav.querySelectorAll('.site-nav-label')];return {legacy:!!document.querySelector('.st-mobile-legacy,.st-mobile-community,.st-mobile-directory,.st-mobile-members'),menu:[...document.querySelectorAll('.st-mobile-v2 button,.st-mobile-v2 summary')].filter(e=>e.getClientRects().length&&e.textContent.trim()==='⋯').length,feed:f.clientHeight,overflow:f.scrollWidth-f.clientWidth,composerOverflow:c.scrollWidth-c.clientWidth,composerBottom:c.getBoundingClientRect().bottom,navTop:nav.getBoundingClientRect().top,doc:document.documentElement.scrollWidth,title:document.title,labels:labels.map(e=>{const style=getComputedStyle(e),node=e.firstChild,r=e.getBoundingClientRect(),link=e.closest('a').getBoundingClientRect(),lines={};for(let i=0;i<node.textContent.length;i++){const range=document.createRange();range.setStart(node,i);range.setEnd(node,i+1);const rects=[...range.getClientRects()].filter(rect=>rect.width>0&&rect.height>0);const char=rects[0]??range.getBoundingClientRect();const key=char.top.toFixed(2);(lines[key]??=[]).push(node.textContent[i]);if(rects.some(rect=>rect.left<link.left-1||rect.right>link.right+1||rect.left<r.left-1||rect.right>r.right+1))return {text:e.textContent,outside:true,char:node.textContent[i],rects:rects.map(rect=>({left:rect.left,right:rect.right,top:rect.top})),label:{left:r.left,right:r.right},link:{left:link.left,right:link.right},font:style.font}}return {whiteSpace:style.whiteSpace,overflowWrap:style.overflowWrap,textOverflow:style.textOverflow,lines:Object.values(lines).map(chars=>chars.join('')),text:e.textContent,left:r.left,right:r.right,scroll:e.scrollWidth,client:e.clientWidth}}),actions:[...document.querySelectorAll('.st-message-actions>summary')].map(e=>{const header=e.closest('.st-message-heading'),r=e.getBoundingClientRect(),h=header?.getBoundingClientRect(),challenge=header?.querySelector('.st-challenge-icon')?.getBoundingClientRect();return !!h&&r.width>=44&&r.height>=44&&r.top>=h.top-1&&r.bottom<=h.bottom+1&&r.right<=h.right+1&&(!challenge||challenge.width>=44&&challenge.height>=44&&challenge.right<=r.left+1&&Math.abs(challenge.top-r.top)<=1)})}})()`);
         assert.ok(!geometry.legacy&&geometry.menu===1&&geometry.feed>0&&geometry.overflow<=1&&geometry.composerOverflow<=1&&geometry.composerBottom<=geometry.navTop+1&&geometry.doc<=width+1&&geometry.title!=='tmp',lang+' '+zoom+' '+width+' '+JSON.stringify(geometry));
         assert.equal(geometry.labels.length,5,'five mobile links including Spieltag');
         assert.deepEqual(await evaluate("[...document.querySelectorAll('[data-mobile-app-nav] a')].map(a=>a.getAttribute('href'))"),['/home','/game','/chat','/spieltag','/profile']);
         assert.ok(geometry.labels.every(l=>!l.outside&&l.textOverflow==='clip'&&l.overflowWrap==='normal'&&l.scroll<=l.client+1&&(l.text==='Schach-Treff'?(l.lines.join('')===l.text&&(l.lines.length===1||JSON.stringify(l.lines)===JSON.stringify(['Schach-','Treff']))):((l.whiteSpace==='nowrap'&&l.lines.length===1&&l.lines[0]===l.text)||(l.whiteSpace==='normal'&&l.lines.length<=2&&l.lines.map(s=>s.trim()).join(' ')===l.text)))),JSON.stringify(geometry.labels));
         assert.ok(geometry.labels.slice(1).every((l,i)=>l.left>=geometry.labels[i].right-1),JSON.stringify(geometry.labels));
         assert.equal(geometry.actions.length,0,'no boxed message actions in mobile headers');
         assert.ok(await evaluate("!document.querySelector('.st-message-heading .st-challenge-icon,.st-message-grouped .st-message-heading')&&[...document.querySelectorAll('.st-message-grouped .st-mobile-grouped-time')].every(e=>{const r=e.getBoundingClientRect(),line=e.parentElement.getBoundingClientRect();return r.right<=line.right+1&&r.top>=line.top-1&&r.bottom<=line.bottom+1})"),'grouped messages have inline time, no redundant header');
         await viewportFits(lang+' '+zoom+' '+width);
         if(zoom===100&&lang==='de')await checkUnreadDot();
         assert.ok(await evaluate(`(()=>{const p=document.querySelector('.st-mobile-v2'),top=p.querySelector('.st-mobile-v2-top'),chat=p.querySelector('.st-chat'),nav=document.querySelector('[data-mobile-app-nav] a[href=\"/chat\"]'),icon=nav.querySelector('div>svg'),label=nav.querySelector('.site-nav-label'),r=e=>e.getBoundingClientRect(),cx=e=>(r(e).left+r(e).right)/2;return r(top).top-r(p).top>=11&&r(top).top-r(p).top<=13&&r(chat).top-r(top).bottom>=-1&&r(chat).top-r(top).bottom<=5&&Math.abs(cx(icon)-cx(nav))<=1&&Math.abs(cx(label)-cx(nav))<=1})()`),'compact top and centered Schach-Treff icon/label');
         // 8810c988 fixes Play at 44px and centers it within the taller feed toolbar.
          assert.ok(await evaluate("(()=>{const top=document.querySelector('.st-mobile-v2-top'),heading=top.querySelector('h1'),strip=top.querySelector('.st-mobile-online'),menu=top.querySelector('.st-mobile-v2-more').getBoundingClientRect(),room=top.querySelector('.st-mobile-room-trigger').getBoundingClientRect(),play=top.querySelector('.st-mobile-play').getBoundingClientRect();return heading.getBoundingClientRect().height<=1&&top.querySelector('.st-mobile-active-general').textContent===heading.textContent&&(!strip||(getComputedStyle(strip).display==='none'&&strip.getClientRects().length===0))&&Math.abs((menu.top+menu.height/2)-(play.top+play.height/2))<=2&&[menu,room,play].every(r=>r.width>=44&&r.height>=44)})()"),'general chat shown in its own control, no presence row');
         const take=width===390&&zoom===125&&lang==='ru';if(take){await capture('chat');await capture('bottom-nav');}
         if(lang==='ru')await positionFits(width,height,take?'position-125':undefined);
         await click('.st-mobile-room-trigger');await wait("document.querySelector('.st-mobile-sheet[open] .st-room-list>a')");await fitsSheet(width,height);await wait("document.querySelector('.st-mobile-sheet[open] .st-unread-badge')");assert.ok(await evaluate("[...document.querySelectorAll('.st-mobile-sheet[open] .st-unread-badge')].every(e=>{const r=e.getBoundingClientRect();return r.height>0&&r.height<=24&&Math.abs(r.width-r.height)<=1})"),'single-digit unread counts are round');if(take)await capture('rooms');await closeSheet();
         await click('.st-mobile-play');await wait("document.querySelector('.st-mobile-challenge[open]')");await fitsSheet(width,height);
         const challenge=await evaluate(`(()=>{const d=document.querySelector('.st-mobile-challenge[open]'),[a,b]=d.querySelectorAll('.st-mobile-challenge-kind button'),p=d.querySelector('.st-mobile-primary'),s=d.querySelector('.st-mobile-secondary');return {open:a.getAttribute('aria-pressed')==='true',separate:b.getBoundingClientRect().top>=a.getBoundingClientRect().bottom,colors:getComputedStyle(p).backgroundColor!==getComputedStyle(s).backgroundColor,targets:[...d.querySelectorAll('button')].every(e=>e.getBoundingClientRect().height>=44),opponents:!!d.querySelector('.st-mobile-opponents')}})()`);
         assert.ok(challenge.open&&challenge.separate&&challenge.colors&&challenge.targets&&!challenge.opponents,JSON.stringify(challenge));if(take)await capture('challenge-open');
         const controls=await evaluate(`(()=>{const f=document.querySelector('.st-mobile-times'),buttons=[...f.querySelectorAll('button')],r=buttons.map(b=>b.getBoundingClientRect());return {values:buttons.map(b=>b.querySelector('strong').textContent),labels:buttons.map(b=>b.querySelector('small').textContent),selected:buttons.filter(b=>b.getAttribute('aria-pressed')==='true').map(b=>b.querySelector('strong').textContent),equal:r.every(b=>Math.abs(b.width-r[0].width)<1&&Math.abs(b.height-r[0].height)<1&&b.width>=44&&b.height>=44),gap:getComputedStyle(f).gap,rows:r.map(b=>b.top),overflow:buttons.some(b=>b.scrollWidth>b.clientWidth+1)};})()`);
         assert.deepEqual(controls.values,['1+0','3+0','3+2','5+0','10+0','15+10']);
         const labels={de:['Bullet','Blitz','Schnellschach'],en:['Bullet','Blitz','Rapid'],ru:['Пуля','Блиц','Рапид'],ua:['Куля','Бліц','Рапід'],az:['Bullet','Blits','Rapid'],tr:['Bullet','Blitz','Hızlı']}[lang];
         assert.deepEqual(controls.labels,[labels[0],labels[1],labels[1],labels[1],labels[2],labels[2]]);
         assert.deepEqual(controls.selected,['3+2']);assert.ok(controls.equal&&!controls.overflow&&controls.gap==='8px'&&controls.rows[0]===controls.rows[2]&&controls.rows[3]===controls.rows[5]&&controls.rows[3]>controls.rows[0],JSON.stringify(controls));
         if(zoom===100&&(lang==='de'||lang==='ru')&&(width===360||width===390))await capture('challenge-'+lang+'-'+width+'x'+height);
         if(width===360&&zoom===100&&lang==='de'){
          for(const [index,value] of [[1,'1+0'],[2,'3+0'],[6,'15+10'],[3,'3+2']]){
           await click('.st-mobile-times button:nth-of-type('+index+')');await click('.st-mobile-challenge .st-mobile-primary');await wait("!document.querySelector('.st-mobile-challenge[open]')");
           assert.equal(await evaluate('window.fixtureChallengePayloads.at(-1).timeControl'),value);
           await click('.st-mobile-play');await wait("document.querySelector('.st-mobile-challenge[open]')");
          }
         }
         await click('.st-mobile-challenge-kind button:nth-of-type(2)');await wait("document.querySelector('.st-mobile-opponents button')");await click('.st-mobile-opponents button');await fitsSheet(width,height);if(take)await capture('challenge-personal');await closeSheet();
         await click('.st-mobile-v2-more');await wait("document.querySelector('.st-mobile-sheet[open] .st-mobile-sheet-rows')");
         const memberCountLabel={de:'2 Mitglieder',en:'2 members',ru:'2 участника',ua:'2 учасники',az:'2 üzv',tr:'2 üye'}[lang];
         const menuMeta=await evaluate("document.querySelector('.st-mobile-sheet[open] .st-mobile-sheet-meta').textContent");
         assert.equal(menuMeta.split(' · ')[0],memberCountLabel);
         await fitsSheet(width,height);if(take)await capture('club-menu');
         await click('.st-mobile-sheet-rows>button:first-child');await wait("document.querySelector('.st-mobile-sheet[open] .st2-members li')");await fitsSheet(width,height);if(take)await capture('members');await closeSheet();
         await click('.st-mobile-v2-more');
         const rankingButton='dialog.st-mobile-sheet[open] .st-mobile-sheet-rows>button:nth-child(2)';
         await wait(`document.querySelector(${JSON.stringify(rankingButton)})`);
         const rankingTitle=await evaluate(`document.querySelector(${JSON.stringify(rankingButton)}).textContent`);
         await click(rankingButton);
         await wait(`document.querySelector('.st-mobile-sheet[open] h2')?.textContent===${JSON.stringify(rankingTitle)}&&!document.querySelector('.st-mobile-sheet-rows')`);
         // A queued native close event from the previous panel must not close a reopened dialog.
         await evaluate("document.querySelector('dialog.st-mobile-sheet[open]').dispatchEvent(new Event('close'))");
         await settle();
         assert.equal(await evaluate("document.querySelector('.st-mobile-sheet[open] h2')?.textContent"),rankingTitle,'stale close event cannot dismiss the reopened ranking dialog');
         await fitsSheet(width,height);if(take)await capture('ranking');await closeSheet();
         await click('.st-mobile-v2-more');await wait("document.querySelector('dialog.st-mobile-sheet[open] .st-mobile-sheet-rows>button:nth-of-type(3),dialog.st-mobile-sheet[open] .st-mobile-sheet-rows>button:nth-of-type(4)')");
         await evaluate("[...document.querySelectorAll('dialog.st-mobile-sheet[open] .st-mobile-sheet-rows>button')].filter(b=>!b.querySelector('svg')).at(-1).click()");
         await wait("document.querySelector('dialog.st-mobile-sheet[open] .st2-about')");
         const about=await evaluate(`(()=>{const d=document.querySelector('dialog.st-mobile-sheet[open]'),h=d.querySelector('.st-mobile-sheet-head h2'),x=d.querySelector('.st-mobile-sheet-head>button'),b=d.querySelector('.st-brand-wordmark'),r=x.getBoundingClientRect();return {items:d.querySelectorAll('.st2-about li svg').length,titles:d.querySelectorAll('h2').length,labelled:d.getAttribute('aria-labelledby')===h.id,close:x.getAttribute('aria-label'),closeSize:Math.min(r.width,r.height),textClose:!!d.querySelector('.st-close'),brand:b?.textContent,brandFont:b&&getComputedStyle(b).fontFamily,text:d.querySelector('.st2-about').textContent}})()`);
         assert.ok(about.titles===1&&about.labelled&&about.close&&about.closeSize>=44&&about.items===5&&!about.textClose&&about.brand==='Chessaz.de'&&about.brandFont.includes('Bodoni Moda')&&!about.text.includes('ChessAZ'),lang+' '+JSON.stringify(about));
         await fitsSheet(width,height);if(take)await capture('about');if(zoom===100&&width===390)await capture('about-'+lang);
         await click('dialog.st-mobile-sheet[open] .st-mobile-sheet-head>button');await wait("!document.querySelector('dialog[open]')");
         assert.equal(await evaluate("[...document.querySelectorAll('.st-challenge-card')].filter(e=>!e.querySelector('.st-challenge-status')&&!e.querySelector('button')).length"),3,'expired, cancelled and accepted statuses are not duplicated');
       }
     }
   }
   // Real-phone regressions: enlarged nav line boxes, shorter visible window and keyboard focus.
   for(const zoom of [125,150])for(const toolbar of [0,56]){
     const width=390,height=844-toolbar,suffix=zoom+(toolbar?'-toolbar':'');
     await cdp('Emulation.setDeviceMetricsOverride',{width,height,screenWidth:width,screenHeight:844,deviceScaleFactor:1,mobile:true});
     await cdp('Page.navigate',{url:base});
     await wait("document.querySelector('.st-mobile-play:not(:disabled)')&&document.querySelector('.st-mobile-reaction-trigger')");
     await evaluate(`(()=>{document.documentElement.style.fontSize=17*${zoom}/100+'px';const style=document.createElement('style');style.textContent='[data-mobile-app-nav] .site-nav-label{line-height:2.4!important}';document.head.appendChild(style);})()`);
     await evaluate("window.setFixtureLanguage('ru')");
     await wait("document.documentElement.lang==='ru'&&document.querySelector('.st2-reaction-row')");
     assert.ok(await evaluate("(()=>{const form=document.querySelector('.st-composer'),input=form.querySelector('textarea');return form.autocomplete==='off'&&input.autocomplete==='off'&&input.name==='chat-message'&&input.inputMode==='text'&&input.enterKeyHint==='send'})()"),'mobile chat is identified as plain message input, not a personal-data form');
     const before=await viewportFits('stress '+suffix);
     assert.ok(before.visible<=height+1,'shortened visible viewport is actually applied');
     await evaluate("(()=>{const f=document.querySelector('.st-messages');f.scrollTop=f.scrollHeight;document.querySelector('.st-composer textarea').focus();})()");
     await viewportFits('focused '+suffix);
     const setDraft=async body=>{await evaluate(`(()=>{const e=document.querySelector('.st-composer textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,${JSON.stringify(body)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`);await settle();};
     const key=async(shift=false)=>{await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,modifiers:shift?8:0,text:'\r'});await cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,modifiers:shift?8:0});await settle();};
     const one=await evaluate("document.querySelector('.st-composer textarea').getBoundingClientRect().height");
     await setDraft('первая');await key(true);
     assert.ok(await evaluate("document.querySelector('.st-composer textarea').value.includes('\\n')"),'Shift+Enter inserts a newline');
     await setDraft('первая\nвторая\nтретья');const three=await evaluate("document.querySelector('.st-composer textarea').getBoundingClientRect().height");
     assert.ok(three>one+30,'textarea grows to three lines');await capture('composer-three-lines-'+suffix);
     await setDraft('1\n2\n3\n4\n5\n6');const cap=await evaluate("(()=>{const e=document.querySelector('.st-composer textarea');return {h:e.getBoundingClientRect().height,scroll:e.scrollHeight,client:e.clientHeight}})()");
     assert.ok(cap.h<=110&&cap.h>three&&cap.scroll>cap.client,'textarea caps at four lines then scrolls');
     await setDraft('mobile enter test');await key();await wait("document.querySelector('.st-composer textarea').value===''&&[...document.querySelectorAll('.st-mobile-reaction-trigger')].some(e=>e.textContent==='mobile enter test')");
     assert.ok(await evaluate("document.querySelector('.st-send').disabled"),'Enter submits and clears input');
     await setDraft('');await viewportFits('after multiline '+suffix);

     // A focused field alone does not emulate a keyboard. Also exercise a reduced viewport.
     const keyboardHeight=520;
     await cdp('Emulation.setDeviceMetricsOverride',{width,height:keyboardHeight,screenWidth:width,screenHeight:844,deviceScaleFactor:1,mobile:true});
     await wait("document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard')");
     const keyboard=await viewportFits('keyboard-sized viewport '+suffix);
     assert.ok(keyboard.visible<=keyboardHeight+1&&keyboard.visible<before.visible-120,'viewport actually shrank');
     assert.ok(keyboard.navHidden&&keyboard.atEnd&&keyboard.feed>before.feed-(before.visible-keyboard.visible),'keyboard hides navigation, recovers feed space and keeps the newest message visible');
     // The 44px Play button stays centered at enlarged text sizes with the keyboard open.
     assert.ok(await evaluate("(()=>{const top=document.querySelector('.st-mobile-v2-top'),menu=top.querySelector('.st-mobile-v2-more').getBoundingClientRect(),room=top.querySelector('.st-mobile-room-trigger').getBoundingClientRect(),play=top.querySelector('.st-mobile-play').getBoundingClientRect();return Math.abs((menu.top+menu.height/2)-(play.top+play.height/2))<=2&&[menu,room,play].every(r=>r.height>=44&&r.width>=44)})()"),'keyboard leaves both navigation controls with accessible targets');
     await capture('keyboard-'+suffix);
     assert.ok(await evaluate("document.activeElement===document.querySelector('.st-composer textarea')&&getComputedStyle(document.querySelector('.st-mobile-online')).display==='none'"),'composer stays focused; presence strip compacts');
     await cdp('Emulation.setDeviceMetricsOverride',{width,height,screenWidth:width,screenHeight:844,deviceScaleFactor:1,mobile:true});
     await wait("!document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard')");
     const restored=await viewportFits('restored viewport '+suffix);
     assert.ok(!restored.navHidden&&restored.atEnd,'navigation and latest message restore after keyboard closes');
     await evaluate("(()=>{const f=document.querySelector('.st-messages');f.scrollTop=0;})()");
     await settle();
     await cdp('Emulation.setDeviceMetricsOverride',{width,height:keyboardHeight,screenWidth:width,screenHeight:844,deviceScaleFactor:1,mobile:true});
     await wait("document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard')");
     assert.ok(await evaluate("document.querySelector('.st-messages').scrollTop<=2"),'reading history must not jump to newest message on keyboard open');
     await cdp('Emulation.setDeviceMetricsOverride',{width,height,screenWidth:width,screenHeight:844,deviceScaleFactor:1,mobile:true});
     await wait("!document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard')");
     await evaluate("document.querySelector('.st-composer textarea').blur();document.querySelector('[data-route-scroll]').scrollTop=100;window.scrollTo(0,100)");
     await viewportFits('blurred '+suffix);
     assert.equal(await evaluate("document.querySelectorAll('.st2-tools').length"),0,'quick reactions start hidden');
     assert.ok(await evaluate("Boolean(document.querySelector('.st2-reaction-row .st2-reaction')&&document.querySelector('.st2-reaction-row .st2-replies'))"),'existing reactions and reply count stay visible');
     assert.equal(await evaluate("document.querySelectorAll('.st-message .st-message-actions,.st-message .st-challenge-icon').length"),0,'no per-message action buttons');
     await capture('viewport-chat-'+suffix);await capture('viewport-nav-'+suffix);
     const tap=async(own)=>{const p=await evaluate(`(()=>{const e=[...document.querySelectorAll('${own?".st-message-own":".st-message:not(.st-message-own)"} .st-mobile-reaction-trigger')].at(-1);e.scrollIntoView({block:'center',inline:'nearest'});const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[p]});await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await wait("document.querySelector('.st-mobile-message-sheet[open]')");};
     for(const own of [true,false]){
       await tap(own);await fitsSheet(width,height);
       assert.ok(await evaluate("document.querySelector('.st-mobile-message-sheet .st2-tools')?.querySelectorAll('button').length===3&&[...document.querySelectorAll('.st-mobile-message-sheet button')].every(e=>{const r=e.getBoundingClientRect();return r.width>=44&&r.height>=44})"),'reaction and action sheet targets are at least 44px');
       assert.ok(await evaluate(`(()=>{const d=document.querySelector('.st-mobile-message-sheet[open]');return d.textContent.includes('Ответить в ветке')&&d.textContent.includes('Удалить сообщение')===${own}&&d.textContent.includes('Пожаловаться на сообщение')===${!own}&&d.querySelectorAll('.st-mobile-sheet-rows>button').length===${own?2:3}})()`),'own/other action permissions');
       await capture((own?'message-actions-own-':'message-actions-other-')+suffix);await closeSheet();
     }
     await tap(false);
     const backdrop=await evaluate("(()=>{const r=document.querySelector('.st-mobile-message-sheet[open]').getBoundingClientRect();return {x:10,y:Math.max(1,r.top-10)}})()");
     await cdp('Input.dispatchMouseEvent',{type:'mousePressed',x:backdrop.x,y:backdrop.y,button:'left',clickCount:1});await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',x:backdrop.x,y:backdrop.y,button:'left',clickCount:1});
     await wait("!document.querySelector('.st-mobile-message-sheet[open]')");
     assert.ok(await evaluate("Boolean(document.querySelector('.st2-reaction-row .st2-reaction')&&document.querySelector('.st2-reaction-row .st2-replies'))"),'counts remain visible');
     await viewportFits('message sheet closed '+suffix);
     await positionFits(width,height,'viewport-position-'+suffix);
     await click('.st-mobile-v2-more');await wait("document.querySelector('.st-mobile-sheet[open] .st-mobile-sheet-rows')");await fitsSheet(width,height);await capture('viewport-menu-'+suffix);await closeSheet();await viewportFits('closed '+suffix);
   }
   await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:720,deviceScaleFactor:1,mobile:true});
   await cdp('Page.navigate',{url:base+'&positionFixture=1'});
   await wait("document.querySelector('.st-chat .st2-position .st2-board')");
   const positionCardVisible=async(scrollerSelector, messageSelector, {expectedWidth, preferredReplyBoardWidth, minWidth=0, shortViewport=false, requireActions=false, requireBody=false}={})=>{
     await settle();
     const bounds=await evaluate(`(()=>{
       const scroller=document.querySelector(${JSON.stringify(scrollerSelector)});
       const message=scroller.querySelector(${JSON.stringify(messageSelector)});
       const rect=element=>element.getBoundingClientRect();
       const viewport=rect(scroller), card=message.querySelector('.st2-position');
       const board=rect(card.querySelector('.st2-board'));
       const text=[...message.querySelectorAll('.st-message-heading,.st-mobile-message-line,.st2-thread-author,:scope>strong,:scope>time,:scope>p')];
       const labels=[...card.querySelectorAll('.st2-file,.st2-rank')];
       const status=rect(card.querySelector('.st2-position-status small'));
       const buttons=[...card.querySelectorAll('.st2-card-actions button')];
       const [reply, analysis]=buttons.map(rect);
       const inViewport=box=>box.top>=viewport.top-1&&box.bottom<=viewport.bottom+1;
       const body=message.querySelector(':scope > p');
       const counter=message.querySelector('.st2-replies');
       const counterBox=counter?.getBoundingClientRect();
       const footer=counter?.closest('.st2-reaction-row')?.getBoundingClientRect();
       const boardBudget=footer ? scroller.clientHeight-(footer.bottom-rect(message).top-board.height) : null;
       return {boardWidth:board.width,boardVisible:inViewport(board)&&labels.every(label=>inViewport(rect(label))),
         bodyVisible:!!body&&inViewport(rect(body))&&rect(body).bottom<=board.top+1,
         textVisible:text.length>0&&text.every(node=>inViewport(rect(node))),captionVisible:inViewport(status),
         counterVisible:!!counterBox&&inViewport(counterBox)&&counter.contains(document.elementFromPoint(counterBox.x+counterBox.width/2,counterBox.y+counterBox.height/2)),boardBudget,
         actionsVisible:inViewport(reply)&&inViewport(analysis)&&buttons.every(button=>{
           const box=rect(button);
           return box.height>=44&&button.scrollWidth<=button.clientWidth&&button.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
         }),actionsSideBySide:Math.abs(reply.top-analysis.top)<=1&&reply.right<=analysis.left,
         viewportHeight:viewport.height,messageTop:rect(message).top,
         cardTop:rect(card).top,cardBottom:rect(card).bottom,viewportTop:viewport.top,viewportBottom:viewport.bottom};
     })()`);
     assert.ok(bounds.boardVisible&&bounds.actionsSideBySide&&
       (!requireActions||bounds.captionVisible&&bounds.actionsVisible)&&
       (!requireBody||bounds.bodyVisible)&&bounds.boardWidth>=minWidth-1&&
       (shortViewport||bounds.textVisible&&bounds.captionVisible&&bounds.actionsVisible)&&
       (expectedWidth===undefined||Math.abs(bounds.boardWidth-expectedWidth)<=1)&&
       (preferredReplyBoardWidth===undefined||bounds.counterVisible&&bounds.boardWidth<=preferredReplyBoardWidth+1&&
         bounds.boardWidth>=Math.min(preferredReplyBoardWidth,bounds.boardBudget-10)),
       scrollerSelector+' position fits the visible area '+JSON.stringify(bounds));
   };
   const latestFeedMessage='.st-message-group:last-of-type > .st-message:last-child';
   const positionWithReplies = {preferredReplyBoardWidth:320,minWidth:200};
   await positionCardVisible('.st-messages',latestFeedMessage,positionWithReplies);
   // A scroll event can arrive before ResizeObserver while the position card is growing.
   await evaluate(`(()=>{
     const feed=document.querySelector('.st-messages');
     feed.querySelector(${JSON.stringify(latestFeedMessage)}).style.paddingTop='110px';
     feed.dispatchEvent(new Event('scroll'));
   })()`);
   await positionCardVisible('.st-messages',latestFeedMessage,{shortViewport:true,requireActions:true});
   await evaluate(`document.querySelector(${JSON.stringify(latestFeedMessage)}).style.removeProperty('padding-top')`);
   await positionCardVisible('.st-messages',latestFeedMessage,positionWithReplies);
   await capture('feed-position-390x720');
   for (const language of ['de','en','az','tr','ua','ru']) {
     await evaluate(`window.setFixtureLanguage(${JSON.stringify(language)})`);
     await positionCardVisible('.st-messages',latestFeedMessage,positionWithReplies);
   }
   // The general feed must retain its board coordinates and both actions
   // while the keyboard occupies the lower part of the screen.
   await evaluate("document.querySelector('.st-composer textarea').focus()");
   await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:420,screenWidth:390,screenHeight:844,deviceScaleFactor:1,mobile:true});
   await wait("document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard')");
   await settle();
   await positionCardVisible('.st-messages',latestFeedMessage,{shortViewport:true,requireActions:true});
   assert.ok(await evaluate("document.querySelector('.st-chat .st2-position .st2-board').getBoundingClientRect().width<320&&getComputedStyle(document.querySelector('[data-mobile-app-nav]')).display==='none'&&document.activeElement===document.querySelector('.st-composer textarea')"),'feed board shrinks while composer retains focus');
   assert.ok(await evaluate(`(()=>{
     const feed=document.querySelector('.st-messages');
     const counter=feed.querySelector('.st2-replies');
     const view=feed.getBoundingClientRect(),box=counter.getBoundingClientRect();
     return box.top>=view.top-1&&box.bottom<=view.bottom+1&&counter.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
   })()`),'feed reply counter is fully visible and tappable with the keyboard open');
   await capture('feed-position-keyboard-390x420');
   // The latest position may be above OR below the visible general feed.
   // First verify deliberate history scrolling and a one-tap jump, with
   // real pointer input so preserving a focused composer is exercised.
   const feedJump='.st-mobile-feed-position-jump';
   const jumpFeedGeometry=()=>evaluate(`(()=>{
     const feed=document.querySelector('.st-messages'),board=[...feed.querySelectorAll('.st2-position .st2-board')].at(-1);
     const rect=board.getBoundingClientRect(),top=feed.getBoundingClientRect().top+feed.clientTop;
     const bottom=Math.max(rect.bottom,...[...board.querySelectorAll('.st2-file')].map(e=>e.getBoundingClientRect().bottom));
     const h=feed.clientHeight;
     return {width:rect.width,pieces:board.innerHTML,scroll:feed.scrollTop,visible:rect.top>=top-1&&bottom<=top+h+1,
       desired:Math.max(0,Math.min(feed.scrollHeight-h,feed.scrollTop+rect.top-top-Math.max(0,(h-(bottom-rect.top))/2)))};
   })()`);
   const tapFeedJump=async()=>{
     const point=await evaluate("(()=>{const r=document.querySelector('.st-mobile-feed-position-jump').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
     await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
     await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
     await settle();
   };
   await evaluate("document.querySelector('.st-messages').scrollTop=0");
   await wait("!!document.querySelector('.st-mobile-feed-position-jump')");
   const beforeFeedJump=await jumpFeedGeometry();
   await tapFeedJump();
   const afterFeedJump=await jumpFeedGeometry();
   assert.ok(Math.abs(afterFeedJump.scroll-beforeFeedJump.desired)<=2&&afterFeedJump.visible,JSON.stringify({beforeFeedJump,afterFeedJump}));
   assert.equal(afterFeedJump.width,beforeFeedJump.width,'feed jump keeps board size');
   assert.equal(afterFeedJump.pieces,beforeFeedJump.pieces,'feed jump keeps board pieces');
   assert.ok(await evaluate("document.activeElement===document.querySelector('.st-composer textarea')&&document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard')&&!document.querySelector('.st-mobile-feed-position-jump')"),'feed jump preserves keyboard and hides once board is visible');
   // Restore ordinary following before continuing the existing tests.
   await evaluate("document.querySelector('.st-messages').scrollTop=document.querySelector('.st-messages').scrollHeight");
   await settle();
   await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:720,deviceScaleFactor:1,mobile:true});
   await wait("!document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard')");
   await evaluate("document.activeElement.blur()");
   await positionCardVisible('.st-messages',latestFeedMessage,positionWithReplies);
   const boardCoordinates=selector=>evaluate(`(()=>{
     const board=document.querySelector(${JSON.stringify(selector)});
     const labels=className=>Array.from(board.querySelectorAll(className),label=>label.textContent).join('');
     return [labels('.st2-file'),labels('.st2-rank')];
   })()`);
   const whiteCoordinates=['abcdefgh','87654321'];
   const blackCoordinates=['hgfedcba','12345678'];
   const feedBoard='.st-chat .st2-position .st2-board';
   const flipInFeed='.st-chat .st2-position .st2-flip-board';
   const dialogBoard='dialog[open] .st2-board-play';
   const flipInDialog='dialog[open] .st2-flip-board';
   for (const [width, height, expectedWidth] of [[390,844,320],[430,932,350],[360,520,290]]) {
     await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
     await settle();
     const bounds=await evaluate(`(()=>{
       const board=document.querySelector('${feedBoard}');
       const card=board.closest('.st2-position');
       const message=card.closest('.st-message');
       const line=message.querySelector('.st-mobile-message-line');
       const {width,height}=board.getBoundingClientRect();
       const cr=card.getBoundingClientRect(), mr=message.getBoundingClientRect();
       return {width,height,fits:cr.left>=mr.left&&cr.right<=mr.right+.1&&cr.top>=line.getBoundingClientRect().bottom};
     })()`);
     assert.ok(Math.abs(bounds.width-expectedWidth)<=1&&Math.abs(bounds.width-bounds.height)<=1&&bounds.fits,JSON.stringify({viewportWidth:width,expectedWidth,...bounds}));
     assert.ok(await coordinatesFit(feedBoard),'coordinates fit outside the board in the feed at '+width);
   }
   const feedBoardWidth=await evaluate("document.querySelector('.st-chat .st2-position .st2-board').getBoundingClientRect().width");
   assert.deepEqual(await boardCoordinates(feedBoard),whiteCoordinates);
   await click(flipInFeed);
   assert.deepEqual(await boardCoordinates(feedBoard),blackCoordinates);
   assert.equal(await evaluate(`document.querySelector(${JSON.stringify(feedBoard)}).getAttribute('aria-label')`),'Позиция: Ход чёрных');
   await click('.st-chat .st2-position .st2-secondary');
   await wait("document.querySelector('dialog[open] .st2-board-play')");
   assert.deepEqual(await boardCoordinates(dialogBoard),blackCoordinates,'feed reply inherits the flipped card');
   await closeSheet();
   await click(flipInFeed);
   assert.deepEqual(await boardCoordinates(feedBoard),whiteCoordinates);
   await click('.st-chat .st2-replies');
   await wait("document.querySelector('.st2-thread-root .st2-board')");
   const threadGeometry=()=>evaluate(`(()=>{
     const rect=selector=>document.querySelector(selector).getBoundingClientRect();
     const panel=rect('.st2-thread'), form=rect('.st2-thread-form');
     const viewport=rect('.st2-thread-content'), board=rect('.st2-thread-root .st2-board');
     return {panelTop:panel.top,header:rect('.st-mobile-v2-top').bottom,formBottom:form.bottom,
       nav:rect('[data-mobile-app-nav]').top,width:board.width,height:board.height,
       boardTop:board.top,boardBottom:board.bottom,viewportTop:viewport.top,
       viewportBottom:viewport.bottom,viewportHeight:viewport.height};
   })()`);
   const compactThread=await threadGeometry();
   assert.ok(compactThread.panelTop>=compactThread.header&&compactThread.formBottom<=compactThread.nav,JSON.stringify(compactThread));
   assert.ok(Math.abs(compactThread.width-compactThread.height)<=1&&compactThread.width<feedBoardWidth&&
     compactThread.height+14<=compactThread.viewportHeight,JSON.stringify(compactThread));
   await positionCardVisible('.st2-thread-content','.st2-thread-root',{shortViewport:true,requireActions:true});
   await cdp('Emulation.setDeviceMetricsOverride',{width:360,height:560,screenWidth:360,screenHeight:844,deviceScaleFactor:1,mobile:true});
   await settle();
   await evaluate("document.querySelector('.st2-thread-form textarea').focus()");
   await cdp('Emulation.setDeviceMetricsOverride',{width:360,height:420,screenWidth:360,screenHeight:844,deviceScaleFactor:1,mobile:true});
   await wait("document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard')");
   await positionCardVisible('.st2-thread-content','.st2-thread-root',{shortViewport:true,requireActions:true,requireBody:true,minWidth:160});
   await capture('thread-root-keyboard-360x420');
   // A real tap blurs the composer before delivering click to the button.
   const replyTap=await evaluate(`(()=>{
     const button=document.querySelector('.st2-thread-root .st2-card-actions .st2-secondary');
     const {x,y,width,height}=button.getBoundingClientRect();
     return {x:x+width/2,y:y+height/2};
   })()`);
   await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[replyTap]});
   await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   await wait("document.querySelector('dialog[open] .st2-board-play')");
   assert.deepEqual(await boardCoordinates(dialogBoard),whiteCoordinates);
   await closeSheet();
   await evaluate('document.activeElement.blur()');
   await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
   await wait("!document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard')");
   await settle();
   const fullThread=await threadGeometry();
   assert.ok(Math.abs(fullThread.width-320)<=1&&Math.abs(fullThread.width-fullThread.height)<=1&&
     fullThread.boardTop>=fullThread.viewportTop&&fullThread.boardBottom+14<=fullThread.viewportBottom,JSON.stringify(fullThread));
   await positionCardVisible('.st2-thread-content','.st2-thread-root',{expectedWidth:320});
   await cdp('Emulation.setDeviceMetricsOverride',{width:360,height:520,deviceScaleFactor:1,mobile:true});
   await settle();
   assert.ok(await coordinatesFit('.st2-thread-root .st2-board'),'coordinates fit outside the thread board');
   const replyField=await evaluate(`(()=>{
     const input=document.querySelector('.st2-thread-form textarea'),box=input.getBoundingClientRect();
     return {background:getComputedStyle(input).backgroundColor,height:box.height,
       exposed:document.elementFromPoint(box.left+box.width/2,box.top+box.height/2)===input,
       attrs:[input.getAttribute('autocomplete'),input.getAttribute('inputmode'),input.getAttribute('enterkeyhint'),input.maxLength]};
   })()`);
   assert.ok(replyField.background==='rgb(14, 16, 15)'&&replyField.height>=44&&replyField.exposed,JSON.stringify(replyField));
   assert.deepEqual(replyField.attrs,['off','text','send',1200]);
   await click('.st2-thread-root .st2-card-actions .st2-secondary');
   await wait("document.querySelector('dialog[open] .st2-board-play [aria-label=e7]')");
   assert.equal(await evaluate("document.querySelector('dialog[open] .st2-position-form').getAttribute('autocomplete')"),'off');
   assert.ok(await evaluate("document.querySelector('dialog[open] textarea[name=position-comment][autocomplete=off]') && !document.querySelector('dialog[open] textarea[name=position-fen]')"),'position reply offers only the comment editor');
   const replyWidth=await evaluate("document.querySelector('dialog[open] .st2-board-play').getBoundingClientRect().width");
   assert.ok(Math.abs(replyWidth-feedBoardWidth)<=1,JSON.stringify({replyWidth,feedBoardWidth}));
   assert.ok(await coordinatesFit(dialogBoard),'coordinates fit outside the reply board');
   assert.equal(await evaluate("document.querySelector('dialog[open] button[type=submit]').disabled"),true);
   const positionGeometry=()=>evaluate(`(()=>{
     const dialog=document.querySelector('dialog[open]:has(.st2-position-form)');
     const rect=element=>{
       const {x,y,width,height}=element.getBoundingClientRect();
       return {x,y,width,height};
     };
     return {dialog:rect(dialog),board:rect(dialog.querySelector('.st2-board-play')),
       send:rect(dialog.querySelector('button[type=submit]'))};
   })()`);
   const stableFirstMove=async(from,to,sendsAfterReset)=>{
     await settle();
     const before=await positionGeometry();
     const send='dialog[open] button[type=submit]';
     const reset='dialog[open] .st2-line button:last-child';
     const move=async()=>{
       await click('dialog[open] .st2-board-play [aria-label='+from+']');
       await click('dialog[open] .st2-board-play [aria-label='+to+']');
       await wait(`document.querySelector('dialog[open] .st2-board-play [aria-label=${to}] img') && !document.querySelector('${reset}').disabled`);
     };
     await move();
     await settle();
     assert.deepEqual(await positionGeometry(),before,`dialog, board and send button stay put after ${from}–${to}`);
     assert.equal(await evaluate(`document.querySelector('${send}').disabled`),false);
     await click(reset);
     await wait(`document.querySelector('dialog[open] .st2-board-play [aria-label=${from}] img') && document.querySelector('${reset}').disabled`);
     await settle();
     assert.deepEqual(await positionGeometry(),before,`dialog, board and send button stay put after resetting ${from}–${to}`);
     assert.equal(await evaluate(`document.querySelector('${send}').disabled`),!sendsAfterReset);
     await move();
   };
   assert.deepEqual(await boardCoordinates(dialogBoard),whiteCoordinates,'root reply inherits white at the bottom, even with black to move');
   const replyBeforeFlip=await positionGeometry();
   await click(flipInDialog);
   assert.deepEqual(await boardCoordinates(dialogBoard),blackCoordinates);
   assert.deepEqual(await positionGeometry(),replyBeforeFlip);
   assert.equal(await evaluate("document.querySelector('dialog[open] button[type=submit]').disabled"),true);
   await stableFirstMove('e7','e5',false);
   assert.deepEqual(await boardCoordinates(dialogBoard),blackCoordinates);
   // Regression from the owner's Android screenshots: the position editor
   // must show all 64 squares, the move controls, comment and submit together.
   await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:720,deviceScaleFactor:1,mobile:true});
   await settle();
   const normalReply=await positionGeometry();
   await evaluate("document.querySelector('dialog[open] textarea[name=position-comment]').focus()");
   for(const height of [420,300]){
     await cdp('Emulation.setDeviceMetricsOverride',{width:390,height,screenWidth:390,screenHeight:844,deviceScaleFactor:1,mobile:true});
     await wait("document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard')");
     await settle();
     const compact=await evaluate(`(()=>{
       const d=document.querySelector('dialog[open]'),view=d.querySelector('.st2-position-content'),b=d.querySelector('.st2-board-play'),field=d.querySelector('textarea[name=position-comment]'),fields=d.querySelector('.st2-position-fields');
       const r=e=>e.getBoundingClientRect(),v=r(view),f=r(fields),br=r(b);
       const inside=(e,box)=>{const a=r(e);return a.top>=box.top-1&&a.bottom<=box.bottom+1&&a.left>=box.left-1&&a.right<=box.right+1};
       const buttons=[...d.querySelectorAll('.st2-line button,button[type=submit]')];
       return {square:Math.abs(br.width-br.height)<=1&&b.querySelectorAll('button').length===64,
         board:inside(b,v)&&[...b.querySelectorAll('.st2-coordinate')].every(e=>inside(e,v)),
         controls:buttons.every(e=>r(e).height>=44&&inside(e,e.closest('.st2-line')?v:r(d))),
         comment:inside(field,f)&&inside(field,v),focus:document.activeElement===field,
         fits:r(d).bottom<=innerHeight+1&&d.scrollWidth<=d.clientWidth+1,width:br.width};
     })()`);
     assert.ok(compact.square&&compact.comment&&compact.focus&&compact.fits&&compact.width<normalReply.board.width,JSON.stringify({height,compact}));
     // Normal keyboard height must fit everything. At 300px, scrolling
     // is acceptable, but no controls or board squares may become unreachable.
     if(height===420){
       assert.ok(compact.board&&compact.controls,JSON.stringify({height,compact}));
       assert.ok(await evaluate(`(()=>{
         const d=document.querySelector('dialog[open]'),b=d.querySelector('.st2-board-play').getBoundingClientRect(),f=d.querySelector('textarea[name=position-comment]').getBoundingClientRect(),v=d.querySelector('.st2-position-content').getBoundingClientRect();
         return f.top>=b.bottom&&f.width>=v.width-4&&f.height>=60&&Math.abs((b.left+b.right-v.left-v.right)/2)<=2;
       })()`),'centered board above a full-width comment');
     }else{
       assert.ok(await evaluate(`(()=>{
         const d=document.querySelector('dialog[open]'),v=d.querySelector('.st2-position-content'),b=d.querySelector('.st2-board-play'),f=d.querySelector('textarea[name=position-comment]'),send=d.querySelector('button[type=submit]');
         v.scrollTop=0;const vr=v.getBoundingClientRect(),br=b.getBoundingClientRect();
         const boardReachable=br.top>=vr.top-1&&br.bottom<=vr.bottom+1&&[...d.querySelectorAll('.st2-line button')].every(e=>{const r=e.getBoundingClientRect();return r.height>=44&&r.top>=vr.top-1&&r.bottom<=vr.bottom+1});
         v.scrollTop=v.scrollHeight;const fr=f.getBoundingClientRect(),sr=send.getBoundingClientRect();
         return boardReachable&&fr.top>=vr.top-1&&fr.bottom<=vr.bottom+1&&sr.height>=44&&sr.bottom<=innerHeight+1;
       })()`),'short viewport permits scrolling from complete board to complete comment');
     }
     assert.deepEqual(await boardCoordinates(dialogBoard),blackCoordinates);
     await capture('position-reply-keyboard-390x'+height);
   }
   await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:720,deviceScaleFactor:1,mobile:true});
   await wait("!document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard')");
   await evaluate("document.activeElement.blur()");
   await settle();
   assert.deepEqual(await positionGeometry(),normalReply,'normal reply geometry restores after keyboard closes');
   assert.deepEqual(await boardCoordinates(dialogBoard),blackCoordinates);
   await click('dialog[open] button[type=submit]');
   await wait("window.fixturePositionWrite?.parent_id==='message-27'&&window.fixturePositionWrite?.fen?.includes(' w ')&&document.querySelector('.st2-thread-list .st2-board')&&!document.querySelector('dialog[open]')");
   await settle();
   const latestThreadReply='.st2-thread-list > li:last-child';
   await positionCardVisible('.st2-thread-content',latestThreadReply,{shortViewport:true});
   await capture('thread-position-reply');
   await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:720,deviceScaleFactor:1,mobile:true});
   await click('.st2-thread-list .st2-position .st2-flip-board');
   await click('.st2-thread-list .st2-card-actions .st2-secondary');
   assert.deepEqual(await boardCoordinates(dialogBoard),blackCoordinates,'nested reply inherits the flipped card with white to move');
   await stableFirstMove('g1','f3',false);
   await click('dialog[open] button[type=submit]');
   await wait("window.fixturePositionWrite?.fen?.includes(' b ')&&document.querySelectorAll('.st2-thread-list .st2-board').length===2&&!document.querySelector('dialog[open]')");
   await settle();
   const expectedThreadWidth=()=>evaluate("(()=>{const h=document.querySelector('.st2-thread-content').clientHeight;return Math.min(320,Math.max(200,h-146),Math.max(120,h-22))})()");
   await positionCardVisible('.st2-thread-content',latestThreadReply,{expectedWidth:await expectedThreadWidth()});
   await capture('thread-position-reply-390x720');
   // Real-device report: the author was clipped just below the thread title
   // and the old input triggered Android's credential/payment accessory.
   await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:660,deviceScaleFactor:1,mobile:true});
   await settle();
   await positionCardVisible('.st2-thread-content',latestThreadReply,{expectedWidth:await expectedThreadWidth()});
   const replyInput='.st2-thread-form textarea';
   await evaluate(`(()=>{const input=document.querySelector('${replyInput}');
     input.focus();Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input,'QA thread reply');
     input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
   assert.equal(await evaluate("document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard')"),false);
   await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:420,screenWidth:390,screenHeight:844,deviceScaleFactor:1,mobile:true});
   await wait("document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard')");
   await settle();
   await positionCardVisible('.st2-thread-content',latestThreadReply,{shortViewport:true,requireActions:true,requireBody:true,minWidth:165});
   const keyboardThread=await evaluate(`(()=>{
     const view=document.querySelector('.st2-thread-content').getBoundingClientRect();
     const last=document.querySelector('${latestThreadReply}');
     const form=document.querySelector('.st2-thread-form').getBoundingClientRect();
     const whole=e=>{const r=e.getBoundingClientRect();return r.bottom<=view.top+1||r.top>=view.bottom-1||(r.top>=view.top-1&&r.bottom<=view.bottom+1)};
     return {
       heading:[...last.querySelectorAll('.st2-thread-author,:scope>time,:scope>p')].every(whole),
       navHidden:getComputedStyle(document.querySelector('[data-mobile-app-nav]')).display==='none',
       toolbarHidden:getComputedStyle(document.querySelector('.st-mobile-v2-top')).display==='none',
       focused:document.activeElement===document.querySelector('${replyInput}'),
       draft:document.activeElement.value==='QA thread reply',
       composer:form.bottom<=(visualViewport?.height??innerHeight)+1,
     };
   })()`);
   assert.deepEqual(keyboardThread,{heading:true,navHidden:true,toolbarHidden:true,focused:true,draft:true,composer:true},
     'thread keyboard keeps a whole heading or scrolls it away, preserves the draft and keeps the composer visible');
   await capture('thread-keyboard-390x420');
   for (const width of [320,390]) {
     const setThreadHeight=height=>cdp('Emulation.setDeviceMetricsOverride',{width,height,screenWidth:width,screenHeight:844,deviceScaleFactor:1,mobile:true});
     // Set the full height at each width before simulating a keyboard.
     await setThreadHeight(660);
     await wait("!document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard')");
     await setThreadHeight(420);
     await wait("document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard')");
     for (const language of ['de','en','az','tr','ua','ru']) {
       await evaluate(`window.setFixtureLanguage(${JSON.stringify(language)})`);
       await wait(`document.documentElement.lang==='${language==='ua'?'uk':language}'`);
       await positionCardVisible('.st2-thread-content',latestThreadReply,{shortViewport:true,requireActions:true,requireBody:true,minWidth:165});
     }
   }
   await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:300,screenWidth:390,screenHeight:844,deviceScaleFactor:1,mobile:true});
   await settle();
   await positionCardVisible('.st2-thread-content',latestThreadReply,{shortViewport:true,minWidth:160});
   // At an extreme height do not require impossible simultaneous visibility.
   // Both actions must still scroll into view, retain full touch targets and
   // remain reachable above the fixed reply composer.
   assert.ok(await evaluate(`(()=>{
     const view=document.querySelector('.st2-thread-content');
     const actions=[...view.querySelectorAll('.st2-thread-list > li:last-child .st2-card-actions button')];
     view.scrollTop=view.scrollHeight;
     return actions.length===2&&actions.every(e=>{
       const b=e.getBoundingClientRect(),v=view.getBoundingClientRect();
       return b.height>=44&&b.top>=v.top-1&&b.bottom<=v.bottom+1&&e.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
     });
   })()`),'thread actions remain reachable at 300px visible height');
   await capture('thread-keyboard-390x300-actions');
   await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:660,deviceScaleFactor:1,mobile:true});
   await wait("!document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard')");
   await settle();
   await positionCardVisible('.st2-thread-content',latestThreadReply,{expectedWidth:await expectedThreadWidth()});
   assert.equal(await evaluate("document.querySelector('.st2-thread-form textarea').value"),'QA thread reply');
   assert.notEqual(await evaluate("getComputedStyle(document.querySelector('[data-mobile-app-nav]')).display"),'none');
   assert.notEqual(await evaluate("getComputedStyle(document.querySelector('.st-mobile-v2-top')).display"),'none');
   // Deliberate history reading must not be reset by a keyboard resize.
   await evaluate("document.querySelector('.st2-thread-content').scrollTop=0");
   await settle();
   await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:420,screenWidth:390,screenHeight:844,deviceScaleFactor:1,mobile:true});
   await wait("document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard')");
   await settle();
   assert.ok(await evaluate("document.querySelector('.st2-thread-content').scrollTop<=2"),'thread history is not forced to the end');
   // A fixed keyboard viewport keeps the same board width during typing and sending.
   const keyboardWidthBefore=await evaluate(`document.querySelector('${latestThreadReply} .st2-board').getBoundingClientRect().width`);
   for(const draft of ['N','QA thread reply '.repeat(12),'QA thread reply']){
     await evaluate(`(()=>{const input=document.querySelector('${replyInput}');
       Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input,${JSON.stringify(draft)});
       input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
     await settle();
     assert.equal(await evaluate(`document.querySelector('${latestThreadReply} .st2-board').getBoundingClientRect().width`),keyboardWidthBefore,'typing does not resize the board');
   }
   await evaluate("document.querySelector('.st2-thread-form textarea').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,isComposing:true}))");
   assert.equal(await evaluate("document.querySelector('.st2-thread-form textarea').value"),'QA thread reply','IME Enter must not send');
   await evaluate("document.querySelector('.st2-thread-form textarea').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))");
   await wait("window.fixturePositionWrite?.body==='QA thread reply'&&window.fixturePositionWrite?.parent_id==='message-27'&&document.querySelector('.st2-thread-list > li:last-child > p')?.textContent==='QA thread reply'");
   assert.equal(await evaluate("document.querySelector('.st2-thread-form textarea').value"),'');
   await settle();
   const singleTail=await evaluate(`(()=>{
     const view=document.querySelector('.st2-thread-content'),v=view.getBoundingClientRect();
     const card=view.querySelector('[data-st-position-before-text] .st2-position');
     const board=card.querySelector('.st2-board'),b=board.getBoundingClientRect();
     const last=view.querySelector('.st2-thread-list > li:last-child').getBoundingClientRect();
     const inView=r=>r.top>=v.top-1&&r.bottom<=v.bottom+1;
     const visible=inView(b)&&[...board.querySelectorAll('.st2-file,.st2-rank')].every(e=>inView(e.getBoundingClientRect()));
     return {width:b.width,visible,canFit:last.bottom-card.getBoundingClientRect().top<=view.clientHeight,
       latestVisible:inView(last),keyboard:document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard'),
       focused:document.activeElement===document.querySelector('.st2-thread-form textarea')};
   })()`);
   assert.equal(singleTail.width,keyboardWidthBefore,'sending the first text reply does not resize the board');
   assert.ok(singleTail.latestVisible&&singleTail.keyboard&&singleTail.focused,JSON.stringify(singleTail));
   if(singleTail.canFit){
     await positionCardVisible('.st2-thread-content','.st2-thread-list > li:nth-last-child(2)',
       {shortViewport:true,requireActions:true,minWidth:160});
   }else if(!singleTail.visible){
     await wait("!!document.querySelector('.st2-position-jump')");
   }
   await capture('thread-text-sent-keyboard-390x420');
    // A second reply may scroll the board away, but not resize it while
    // the keyboard viewport is unchanged. Closing the keyboard may refit.
    await evaluate(`(()=>{const input=document.querySelector('${replyInput}');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input,'second QA reply');
      input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await evaluate("document.querySelector('.st2-thread-form textarea').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))");
    await wait("window.fixturePositionWrite?.body==='second QA reply'&&window.fixturePositionWrite?.parent_id==='message-27'&&document.querySelector('.st2-thread-list > li:last-child > p')?.textContent==='second QA reply'");
    const positionBeforeReplies='.st2-thread-list > li:nth-last-child(3)';
    await settle();
    assert.equal(await evaluate(`document.querySelector('${positionBeforeReplies} .st2-board').getBoundingClientRect().width`),keyboardWidthBefore,'sending the second text reply does not resize the board');
    const tailGeometry=()=>evaluate(`(()=>{
      const view=document.querySelector('.st2-thread-content');
      const message=view.querySelector('${positionBeforeReplies}'),position=message.querySelector('.st2-position');
      const board=position.querySelector('.st2-board').getBoundingClientRect(),card=position.getBoundingClientRect();
      const last=view.querySelector('.st2-thread-list > li:last-child').getBoundingClientRect(),v=view.getBoundingClientRect();
      const keyboard=document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard');
      const budget=view.clientHeight-(last.bottom-card.top-board.height);
      return {keyboard,width:board.width,square:Math.abs(board.width-board.height)<=1,
        boardVisible:board.top>=v.top-1&&board.bottom<=v.bottom+1,
        latestVisible:last.top>=v.top-1&&last.bottom<=v.bottom+1,
        budget,minimum:keyboard?160:200};
    })()`);
    for(const height of [420,480,844]){
      await cdp('Emulation.setDeviceMetricsOverride',{width:390,height,screenWidth:390,screenHeight:844,deviceScaleFactor:1,mobile:true});
      await wait(height===844?"!document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard')":"document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard')");
      await settle();
      const tail=await tailGeometry();
      assert.ok(tail.square&&tail.latestVisible&&tail.width>=tail.minimum,JSON.stringify({height,tail}));
      if(!tail.keyboard||tail.budget>=tail.width){
        assert.ok(tail.boardVisible,JSON.stringify({height,tail}));
        await positionCardVisible('.st2-thread-content',positionBeforeReplies,{shortViewport:true,requireActions:true,minWidth:tail.minimum});
      }else if(!tail.boardVisible){
        await wait("!!document.querySelector('.st2-position-jump')");
      }
      await capture('thread-two-text-replies-390x'+height);
    }
    await evaluate("document.querySelector('.st2-thread-content').scrollTop=0");
    await settle();
    await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:420,screenWidth:390,screenHeight:844,deviceScaleFactor:1,mobile:true});
    await wait("document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard')");
    await settle();
    assert.ok(await evaluate("document.querySelector('.st2-thread-content').scrollTop<=2"),'text-tail fitting does not reset manually scrolled history');
   await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:720,deviceScaleFactor:1,mobile:true});
   await wait("!document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard')");
   await click('.st2-thread-head button');
   await click('.st2-position-trigger');
   assert.deepEqual(await boardCoordinates(dialogBoard),whiteCoordinates);
   const fenBeforeFlip=await evaluate("document.querySelector('dialog[open] .st2-position-fields textarea[name=position-fen]').value");
   const positionEditor=async(name)=>evaluate(`(()=>{
     const form=document.querySelector('dialog[open] .st2-position-form');
     const el=form.querySelector('textarea[name="${name}"]');
     return [form.getAttribute('autocomplete'),el.getAttribute('autocomplete'),el.getAttribute('inputmode'),el.maxLength,el.spellcheck];
   })()`);
   assert.deepEqual(await positionEditor('position-fen'),['off','off','text',100,false]);
   assert.ok(await evaluate("(()=>{const f=document.querySelector('dialog[open] textarea[name=position-fen]');return f.scrollHeight<=f.clientHeight+1&&f.getBoundingClientRect().height>=72})()"),'initial FEN wraps completely without a clipped second line');
   assert.deepEqual(await positionEditor('position-comment'),['off','off','text',1200,true]);
   // Exercise actual viewport reduction for both editors in the shared dialog.
   for(const name of ['position-fen','position-comment']){
     await evaluate(`document.querySelector('dialog[open] textarea[name="${name}"]').focus()`);
     await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:420,screenWidth:390,screenHeight:844,deviceScaleFactor:1,mobile:true});
     await wait("document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard')");
     await settle();
     assert.ok(await evaluate(`(()=>{
       const d=document.querySelector('dialog[open]'),field=document.activeElement,view=d.querySelector('.st2-position-content').getBoundingClientRect();
       const f=field.getBoundingClientRect(),b=d.querySelector('button[type=submit]').getBoundingClientRect();
       return field.name==='${name}'&&f.top>=view.top-1&&f.bottom<=view.bottom+1&&
         b.height>=44&&b.bottom<=(visualViewport?.height??innerHeight)+1&&
         getComputedStyle(document.querySelector('[data-mobile-app-nav]')).display==='none';
     })()`),'position editor visible during keyboard: '+name);
     await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:720,deviceScaleFactor:1,mobile:true});
     await wait("!document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard')");
     await evaluate("document.activeElement.blur()");
     await evaluate("document.querySelector('dialog[open] .st2-position-content').scrollTop=0");
     await settle();
   }
   assert.equal(await evaluate("document.querySelector('dialog[open] textarea[name=position-fen]').value"),fenBeforeFlip,'keyboard must not change FEN');
   await click(flipInDialog);
   assert.deepEqual(await boardCoordinates(dialogBoard),blackCoordinates);
   assert.equal(await evaluate("document.querySelector('dialog[open] .st2-position-fields textarea[name=position-fen]').value"),fenBeforeFlip);
   await stableFirstMove('e2','e4',true);
   assert.deepEqual(await boardCoordinates(dialogBoard),blackCoordinates);
   await click('dialog[open] .st2-line button:last-child');
   await click('dialog[open] button[type=submit]');
   await wait("window.fixturePositionWrite?.fen?.startsWith('rnbqkbnr/pppppppp/8/8/8/')&&!window.fixturePositionWrite?.parent_id&&!document.querySelector('dialog[open]')");
   await wait("document.querySelector('.st-message-group:last-of-type .st2-position')");
   await positionCardVisible('.st-messages',latestFeedMessage,{expectedWidth:320});
   const sentFen=await evaluate('window.fixturePositionWrite.fen');
   await click(latestFeedMessage+' .st2-card-actions .st2-bronze-outline');
   await wait("location.pathname==='/game'");
   assert.equal(await evaluate("JSON.parse(localStorage.getItem('chess_analysis_session_v1')).initialFen"),sentFen);
   // Exercise the existing handlers, not just the presence of the sheet controls.
   await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
   const selectMessage=async own=>{await evaluate(`[...document.querySelectorAll('${own?".st-message-own":".st-message:not(.st-message-own)"} .st-mobile-reaction-trigger')].at(-1).click()`);await wait("document.querySelector('.st-mobile-message-sheet[open]')");};
   const sheetAction=async label=>{await evaluate(`[...document.querySelectorAll('.st-mobile-message-sheet[open] button')].find(e=>e.textContent.trim()===${JSON.stringify(label)}).click()`);};
   for(const role of ['member','moderator']){
     await cdp('Page.navigate',{url:base.replace('role=member','role='+role)});
     await wait("document.querySelector('.st-mobile-reaction-trigger')&&document.querySelector('.st2-reaction-row')");
     await evaluate("window.setFixtureLanguage('ru')");
     await wait("document.documentElement.lang==='ru'");
     await selectMessage(false);
     assert.equal(await evaluate("document.querySelector('.st-mobile-message-sheet').textContent.includes('Удалить сообщение')"),role==='moderator','only moderators can delete another author’s text');
     await sheetAction('!!');await wait("window.fixtureReaction?.action==='insert'&&window.fixtureReaction?.message_id==='message-27'&&window.fixtureReaction?.reaction==='!!'&&!document.querySelector('.st-mobile-message-sheet[open]')");
     await wait("[...document.querySelectorAll('.st2-reaction-row button')].some(e=>e.getAttribute('aria-pressed')==='true'&&e.textContent.includes('!!'))");
     await selectMessage(false);await sheetAction('!!');await wait("window.fixtureReaction?.action==='delete'&&window.fixtureReaction?.message_id==='message-27'&&!document.querySelector('.st-mobile-message-sheet[open]')");
     await selectMessage(false);await sheetAction('Ответить в ветке');await wait("window.fixtureThreadRoot==='message-27'&&document.querySelector('.st2-thread')");
     await click('.st2-thread-head button');
     await selectMessage(false);
     await evaluate("[...document.querySelectorAll('.st-mobile-message-sheet .st-mobile-sheet-rows>button')].find(e=>!e.closest('.st-message-action-buttons')&&e.textContent!=='Ответить в ветке').click()");
     await wait("document.querySelector('.st-mobile-challenge[open] .st-mobile-opponents button[aria-pressed=true]')?.textContent==='Maksim'");await closeSheet();
     await selectMessage(false);await sheetAction('Пожаловаться на сообщение');await wait("document.querySelector('dialog.st-moderation-dialog[open] select')");
     await evaluate("const select=document.querySelector('dialog[open] select');select.value='abuse';select.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('dialog[open] button[type=submit]').click()");
     await wait("window.fixtureReport?.p_message_id==='message-27'&&window.fixtureReport?.p_reason==='abuse'&&!document.querySelector('dialog[open]')");
     if(role==='moderator'){
       await selectMessage(false);await sheetAction('Удалить сообщение');await wait("document.querySelector('dialog.st-moderation-dialog[open]')");
       await evaluate("[...document.querySelectorAll('dialog[open] button')].find(e=>e.textContent==='Удалить сообщение').click()");
       await wait("window.fixtureDelete?.p_message_id==='message-27'&&!document.querySelector('dialog[open]')");
     }else{
       await selectMessage(true);await sheetAction('Удалить сообщение');await wait("document.querySelector('dialog.st-moderation-dialog[open]')");
       await evaluate("[...document.querySelectorAll('dialog[open] button')].find(e=>e.textContent==='Удалить сообщение').click()");
       await wait("window.fixtureDelete?.p_message_id==='message-20'&&!document.querySelector('dialog[open]')");
     }
   }
   await cdp('Emulation.setDeviceMetricsOverride',{width:430,height:844,deviceScaleFactor:1,mobile:true});
   // General-chat text messages must not resize a board at a fixed
   // keyboard viewport; the return button must fit the existing toolbar.
   await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,screenWidth:390,screenHeight:844,deviceScaleFactor:1,mobile:true});
   await cdp('Page.navigate',{url:base+'&positionFixture=1'});
   await wait("document.querySelector('.st-chat .st2-position .st2-board')");
   await evaluate("document.querySelector('.st-composer textarea').focus()");
   await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:420,screenWidth:390,screenHeight:844,deviceScaleFactor:1,mobile:true});
   await wait("document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard')");
   await settle();
   const feedWidthBeforeTail=(await jumpFeedGeometry()).width;
   for(const body of ['QA feed one','QA feed two','QA feed three','QA feed four','QA feed five','QA feed six']){
     await evaluate(`(()=>{const input=document.querySelector('.st-composer textarea');
       Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input,${JSON.stringify(body)});
       input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
     await evaluate("document.querySelector('.st-composer textarea').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))");
     await wait(`window.fixturePositionWrite?.body===${JSON.stringify(body)}&&Array.from(document.querySelectorAll('.st-mobile-message-line p')).at(-1)?.textContent===${JSON.stringify(body)}`);
     await settle();
     assert.equal((await jumpFeedGeometry()).width,feedWidthBeforeTail,'short text does not shrink the feed board further');
   }
   await evaluate("document.querySelector('.st-messages').scrollTop=document.querySelector('.st-messages').scrollHeight");
   await wait("!!document.querySelector('.st-mobile-feed-position-jump')");
   for(const width of [360,390,430]){
     await cdp('Emulation.setDeviceMetricsOverride',{width,height:420,screenWidth:width,screenHeight:844,deviceScaleFactor:1,mobile:true});
     for(const lang of ['de','en','az','tr','ua','ru']){
       await evaluate(`window.setFixtureLanguage(${JSON.stringify(lang)})`);
       await settle();
       await evaluate("document.querySelector('.st-messages').scrollTop=document.querySelector('.st-messages').scrollHeight");
       await wait("!!document.querySelector('.st-mobile-feed-position-jump')");
       assert.ok(await evaluate(`(()=>{
         // One toolbar height with or without the board return; the 44px Play stays centred (8810c988), so compare centres.
         const items=[...document.querySelectorAll('.st-mobile-v2-top .st-mobile-v2-more,.st-mobile-v2-top .st-mobile-room-trigger,.st-mobile-v2-top .st-mobile-play,.st-mobile-feed-position-jump')];
         const rects=items.map(e=>e.getBoundingClientRect()).sort((a,b)=>a.left-b.left);
         return items.length===4&&rects.every((r,i)=>r.width>=44&&r.height>=44&&r.right<=innerWidth+1&&(!i||r.top>=rects[i-1].bottom-1||r.bottom<=rects[i-1].top+1||r.left>=rects[i-1].right-1));
       })()`),'feed jump toolbar fits '+width+' '+lang);
       const expectedJumpLabel={de:'Zum Brett',en:'To board',az:'Mövqeyə',tr:'Konuma dön',ua:'До позиції',ru:'К позиции'}[lang];
       assert.ok(await evaluate(`(()=>{
         const jump=document.querySelector('.st-mobile-feed-position-jump'),label=jump.querySelector('.st-mobile-feed-jump-label');
         const title=document.querySelector('.st-mobile-room-trigger strong');
         const within=(element,container)=>{
           const range=document.createRange();range.selectNodeContents(element);
           const bounds=container.getBoundingClientRect();
           return [...range.getClientRects()].every(r=>r.left>=bounds.left-1&&r.right<=bounds.right+1&&r.top>=bounds.top-1&&r.bottom<=bounds.bottom+1);
         };
         return label.textContent===${JSON.stringify(expectedJumpLabel)}&&jump.getAttribute('aria-label')===label.textContent
           &&!!jump.querySelector('.st2-mini-board')&&!!jump.querySelector('.st-mobile-feed-jump-icons svg:not(.st2-mini-board)')
           &&getComputedStyle(title).textOverflow!=='ellipsis'&&within(title,title.closest('button'))
           &&within(label,jump)&&label.getBoundingClientRect().height>0;
       })()`),'localized board return and full room title fit '+width+' '+lang);
     }
   }
   // A user focuses the composer at full height; the keyboard then shrinks only the height.
   await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,screenWidth:390,screenHeight:844,deviceScaleFactor:1,mobile:true});
   await settle();
   await evaluate("(()=>{const input=document.querySelector('.st-composer textarea');input.focus();Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(input,'Unsent QA draft');input.dispatchEvent(new Event('input',{bubbles:true}));})()");
   await settle();
   await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:420,screenWidth:390,screenHeight:844,deviceScaleFactor:1,mobile:true});
   await settle();
   await wait("!!document.querySelector('.st-mobile-feed-position-jump')");
   const tailBeforeJump=await jumpFeedGeometry();
   const playGeometry=()=>evaluate(`(()=>{const button=document.querySelector('.st-mobile-play'),r=button.getBoundingClientRect(),icon=button.querySelector('.st-mobile-play-emblem').getBoundingClientRect();return [r.left,r.top,r.width,r.height,icon.width,icon.height]})()`);
   const playBeforeJump=await playGeometry();
   await tapFeedJump();
   const tailAfterJump=await jumpFeedGeometry();
   const playAfterJump=await playGeometry();
   assert.ok(playAfterJump.every((value,i)=>Math.abs(value-playBeforeJump[i])<=1),JSON.stringify({playBeforeJump,playAfterJump}));
   assert.ok(tailAfterJump.visible&&Math.abs(tailAfterJump.scroll-tailBeforeJump.desired)<=2,'feed jump restores the position after text messages');
   assert.equal(tailAfterJump.width,tailBeforeJump.width);
   assert.equal(tailAfterJump.pieces,tailBeforeJump.pieces);
   assert.ok(await evaluate("document.activeElement===document.querySelector('.st-composer textarea')&&document.activeElement.value==='Unsent QA draft'"),'feed jump preserves the unsent draft');
   await capture('feed-return-to-position-keyboard');
   await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,screenWidth:390,screenHeight:844,deviceScaleFactor:1,mobile:true});
   await wait("!document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard')");
   await settle();
   const restoredFeedBoard=await jumpFeedGeometry();
   const playAfterKeyboard=await playGeometry();
   assert.ok([0,2,3,4,5].every(i=>Math.abs(playAfterKeyboard[i]-playBeforeJump[i])<=1),JSON.stringify({playBeforeJump,playAfterKeyboard}));
   assert.ok(restoredFeedBoard.visible&&Math.abs(restoredFeedBoard.scroll-restoredFeedBoard.desired)<=2,JSON.stringify({tailAfterJump,restoredFeedBoard}));
   assert.ok(restoredFeedBoard.width>tailAfterJump.width,'closing the keyboard restores the normal board size');
   assert.equal(restoredFeedBoard.pieces,tailAfterJump.pieces,'keyboard restoration retains the selected position');
   assert.equal(await evaluate("document.querySelector('.st-composer textarea').value"),'Unsent QA draft','keyboard restoration retains the draft');
   await capture('feed-return-to-position-keyboard-closed');
   // Small intentional scrolls in either direction must restore the jump,
   // even if the whole board is still visible after the first jump.
   for (const delta of [-24, 24]) {
     const baseline = (await jumpFeedGeometry()).scroll;
     await evaluate(`document.querySelector('.st-messages').scrollTop += ${delta}`);
     await wait("!!document.querySelector('.st-mobile-feed-position-jump')");
     const moved=await jumpFeedGeometry();
     assert.ok(moved.visible && Math.abs(moved.scroll - baseline) >= 12, JSON.stringify({delta, baseline, moved}));
     assert.equal(await evaluate("Boolean(document.querySelector('.st-mobile-feed-jump-icons .lucide-arrow-down'))"),delta<0,'arrow points toward the resting board');
     await tapFeedJump();
     await wait("!document.querySelector('.st-mobile-feed-position-jump')");
     assert.ok(Math.abs((await jumpFeedGeometry()).scroll - baseline)<=2,'repeat tap returns to the same position');
   }
   // The board-return control must not change the toolbar height, otherwise the whole feed jumps.
   {const keep=await evaluate("document.querySelector('.st-messages').scrollTop");
    const toolbar=()=>evaluate("({row:document.querySelector('[data-st-feed-toolbar]').getBoundingClientRect().height,jump:!!document.querySelector('.st-mobile-feed-position-jump'),feed:document.querySelector('.st-messages').clientHeight})");
    const withoutJump=await toolbar();
    await evaluate("document.querySelector('.st-messages').scrollTop=document.querySelector('.st-messages').scrollHeight");
    await wait("!!document.querySelector('.st-mobile-feed-position-jump')");await settle();
    const withJump=await toolbar();
    assert.ok(!withoutJump.jump&&withJump.jump&&Math.abs(withJump.row-withoutJump.row)<=0.5&&withJump.feed===withoutJump.feed,'board-return control keeps the toolbar height '+JSON.stringify({withoutJump,withJump}));
    await evaluate(`document.querySelector('.st-messages').scrollTop=${keep}`);await settle();}
   // Explicit navigation must not lock the reader to the board.
   await evaluate("document.querySelector('.st-messages').scrollTop=document.querySelector('.st-messages').scrollHeight");
   await settle();
   assert.ok(await evaluate("(()=>{const feed=document.querySelector('.st-messages');return Math.abs(feed.scrollHeight-feed.clientHeight-feed.scrollTop)<=2;})()"),'manual scrolling can reach the end of the feed');
   await cdp('Page.navigate',{url:base+'&club=44444444-4444-4444-8444-444444444444'});await wait("document.querySelector('.st-mobile-room-trigger strong')?.textContent==='Maksim'&&document.querySelector('.st-mobile-play:not(:disabled)')");
   await click('.st-mobile-play');await wait("document.querySelector('.st-mobile-challenge[open] .st-mobile-opponents button[aria-pressed=true]')?.textContent==='Maksim'");
   assert.equal(await evaluate("document.querySelector('.st-mobile-challenge-kind button:nth-of-type(2)').getAttribute('aria-pressed')"),'true');await closeSheet();
   await cdp('Page.navigate',{url:base+'&emptyOnline=1'});await wait("document.querySelector('.st-mobile-play:not(:disabled)')&&document.querySelector('.st-composer')");assert.equal(await evaluate("Boolean(document.querySelector('.st-mobile-online'))"),false,'empty online strip is hidden');
   // A full document navigation would discard the viewport and the existing feed.
   await evaluate("window.chatViewport=document.querySelector('.st-mobile-v2');window.chatFeed=document.querySelector('.st-messages');window.chatTop=window.chatFeed.scrollTop;window.chatHistory=history.length");
   await click('.st-mobile-active-general');
   await settle();
   assert.ok(await evaluate("window.chatFeed===document.querySelector('.st-messages') && window.chatFeed.scrollTop===window.chatTop && history.length===window.chatHistory"), 'reselect preserves feed, scroll and history');
   await click('.st-mobile-clubs-entry');
   await click('.st-mobile-sheet[open] .st-room-list>a');
   await wait("location.search.includes('club=22222222') && document.querySelector('.st-mobile-general-back') && document.querySelector('.st-messages')");
   assert.ok(await evaluate("window.chatViewport===document.querySelector('.st-mobile-v2') && window.chatFeed!==document.querySelector('.st-messages')"), 'room changes inside the same viewport');
   await evaluate('history.back()');
   await wait("document.querySelector('.st-mobile-active-general') && document.querySelector('.st-messages')");
   assert.ok(await evaluate("window.chatViewport===document.querySelector('.st-mobile-v2') && !new URLSearchParams(location.search).has('club')"), 'back restores general chat without reloading');
   return;
 }
 if (polish) {
   const fixtureUrl=server.resolvedUrls.local[0]+'room-fixture?club=22222222-2222-4222-8222-222222222222&polish=1';
   for (const width of [375,1366,1920]) {
     await cdp('Emulation.setDeviceMetricsOverride',{width,height:width===375?844:900,deviceScaleFactor:1,mobile:width===375});
     await cdp('Page.navigate',{url:fixtureUrl});
     await wait(width===375 ? "document.querySelector('.st-messages .st-name') && document.querySelector('.st-composer textarea')" : "document.querySelector('.st-messages .st-name') && document.querySelector('.st-challenge-icon') && document.querySelector('.st-composer input')");
     await waitForInter();
     assert.equal(await evaluate("Boolean(document.querySelector('.schach-treff>header>.st2-feedback'))"),false);
     if(width===375){
       await evaluate("document.querySelector('.st-mobile-v2-more').click()");
       await wait("document.querySelector('.st-mobile-sheet[open] .st2-feedback')");
       await evaluate("document.querySelector('.st-mobile-sheet[open] .st2-feedback').click()");
       await wait("document.querySelector('.st2-feedback-dialog[open] textarea')");
       await evaluate("document.querySelector('.st2-feedback-dialog .st2-icon-button').click()");
       await wait("!document.querySelector('.st2-feedback-dialog[open]')");
       await evaluate("document.querySelector('.st-mobile-sheet[open] .st-mobile-sheet-head>button').click()");
       await wait("!document.querySelector('.st-mobile-sheet[open]')");
     }else{
     assert.equal(await evaluate("document.querySelector('.st-menu nav').hidden"),true);
     await evaluate("document.querySelector('.st-menu>button').click()");
     await wait("!document.querySelector('.st-menu nav').hidden");
     if(width>=1024){
       assert.deepEqual(await evaluate("[...document.querySelectorAll('.st-menu nav>button:not(.st2-feedback)')].map(button=>getComputedStyle(button).color)"),Array(4).fill('rgb(211, 206, 194)'));
     }
     await evaluate("document.querySelector('.st-menu .st2-feedback').click()");
     await wait("document.querySelector('.st2-feedback-dialog[open] textarea')");
     await evaluate("document.querySelector('.st2-feedback-dialog .st2-icon-button').click()");
     await wait("!document.querySelector('.st2-feedback-dialog[open]')");
     await evaluate("document.querySelector('.st-menu>button').click()");
     }
     if (width>=1024) {
       assert.equal(await evaluate("getComputedStyle(document.querySelector('.st2-side:not(.st2-thread)>.st2-side-title')).color"),'rgb(195, 203, 210)');
       const compact=await evaluate(`(()=>{
         const header=document.querySelector('.schach-treff>header'),title=header.querySelector('h1'),nrw=header.querySelector('.st-region-entry'),menu=header.querySelector('.st-menu>button'),chat=document.querySelector('.st-chat'),style=getComputedStyle(header),r=title.getBoundingClientRect();
         return {titleWidth:r.width,titleHeight:r.height,titleText:title.textContent,nrwHidden:!!nrw&&getComputedStyle(nrw).display==='none',menuHeight:menu.getBoundingClientRect().height,headerHeight:header.getBoundingClientRect().height,margin:style.marginBottom,chatHeight:chat.getBoundingClientRect().height,chatTop:chat.getBoundingClientRect().top,chatBottom:chat.getBoundingClientRect().bottom,menuInSide:(()=>{const m=menu.getBoundingClientRect(),side=document.querySelector('.st2-side').getBoundingClientRect(),range=document.createRange();range.selectNodeContents(document.querySelector('.st2-side>.st2-side-title'));const t=range.getBoundingClientRect();return m.left>=side.left&&m.right<=side.right&&m.top>=side.top&&m.bottom<=side.bottom&&m.left>=t.right+8&&Math.abs((m.top+m.bottom)/2-(t.top+t.bottom)/2)<=6})()};
       })()`);
       assert.ok(compact.menuInSide,'overflow menu sits in the right column title row (owner 14.12.2026): '+JSON.stringify(compact));
       assert.ok(compact.titleText&&compact.titleWidth<=1&&compact.titleHeight<=1,'duplicate title is visually hidden but accessible');
       assert.ok(compact.nrwHidden,'duplicate NRW link hidden on desktop');
       assert.ok(compact.menuHeight>=44&&compact.headerHeight<=compact.menuHeight+1&&compact.margin==='0px','compact header preserves menu: '+JSON.stringify(compact));
       assert.ok(Math.abs(compact.chatHeight-(900-32))<=1&&Math.abs(compact.chatTop-16)<=1&&Math.abs(compact.chatBottom-884)<=1,'no empty strip above, equal 16px top/bottom (owner 14.12.2026): '+JSON.stringify(compact));

     }
     await evaluate("document.querySelector('.st-messages .st-name').click()");
     await wait("document.querySelector('dialog.st2-player-dialog[open] .st-player-history li')");
     assert.equal(await evaluate("document.querySelector('dialog[open]').getAttribute('aria-labelledby')"),'st-player-name');
     assert.equal(await evaluate("document.querySelector('.st-player-total strong').textContent"),'24');
     assert.deepEqual(await evaluate("[...document.querySelectorAll('.st-player-ratings dd')].map(e=>e.textContent)"),['—','—']);
     for (const lang of ['de','en','az','tr','ua','ru']) {
       await evaluate(`window.setFixtureLanguage('${lang}')`);
       await wait(`document.documentElement.lang==='${lang==='ua'?'uk':lang}'`);
       if(lang==='de'||lang==='ru'){
        const results=await evaluate("[...document.querySelectorAll('.st-player-outcome')].map(e=>[e.dataset.outcome,e.textContent])");
        const words=lang==='ru'?['Победа','Поражение','Ничья']:['Sieg','Niederlage','Remis'];
        assert.deepEqual(results,[['win',words[0]],['loss',words[1]],['draw',words[2]]]);
        assert.deepEqual(await evaluate("[...document.querySelectorAll('.st-player-score')].map(e=>e.textContent.trim())"),['· 1-0','· 1-0','· 1/2-1/2']);
        if(process.env.SECTIONS_CAPTURE){const shot=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(join(process.env.SECTIONS_CAPTURE,'player-outcomes-'+lang+'-'+width+'.png'),Buffer.from(shot.data,'base64'));}
       }
       const layout=await evaluate(`(()=>{
         const d=document.querySelector('dialog[open]'),r=d.getBoundingClientRect(),name=d.querySelector('h2');
         return {left:r.left,right:r.right,bottom:r.bottom,top:r.top,scroll:d.scrollWidth,client:d.clientWidth,
           font:getComputedStyle(name).fontFamily,size:getComputedStyle(name).fontSize,
           actions:[...d.querySelectorAll('.st-player-actions button')].map(b=>({height:b.getBoundingClientRect().height,scroll:b.scrollWidth,client:b.clientWidth}))};
       })()`);
       assert.ok(layout.left>=0 && layout.right<=width && layout.top>=0 && layout.bottom<=(width===375?844:900),JSON.stringify(layout));
       assert.ok(layout.scroll<=layout.client+1,JSON.stringify(layout));
       assert.ok(layout.font.includes('Inter') && layout.size==='22px',JSON.stringify(layout));
       assert.equal(layout.actions.length,2,'challenge and private-message actions remain available');
       assert.equal(await evaluate("document.querySelector('dialog[open] .st-player-actions a[href=\"/vorbereitung\"]') === null"),true,'opponent preparation remains hidden in Schach-Treff even when globally enabled');
       assert.ok(layout.actions.every(a=>a.height>=44 && a.scroll<=a.client+1),JSON.stringify(layout));
     }
     if(process.env.SECTIONS_CAPTURE) {
       const shot=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
       await writeFile(join(process.env.SECTIONS_CAPTURE,'schach-treff-player-polish-'+width+'.png'),Buffer.from(shot.data,'base64'));
     }
     await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
     await cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
     await wait("!document.querySelector('dialog[open]')");
     if(width>=1024) {
       await cdp('Page.navigate',{url:server.resolvedUrls.local[0]+'room-fixture?polish=1'});
       await wait("document.querySelector('.st-general-link[aria-current=page]') && document.querySelector('.st-composer')");
       assert.equal(await evaluate("getComputedStyle(document.querySelector('.st-general-link')).animationName"),'none');
       for (const lang of ['de','en','az','tr','ua','ru']) {
         await evaluate(`window.setFixtureLanguage('${lang}')`);
         await wait(`document.documentElement.lang==='${lang==='ua'?'uk':lang}'`);
         const layout=await evaluate(`(()=>{
           const chat=document.querySelector('.st-chat'),feed=chat.querySelector('.st-messages'),composer=chat.querySelector('.st-composer'),online=chat.querySelector('.st2-online'),seek=document.querySelector('.st2-rooms-seek .st2-seek-trigger'),settings=document.querySelector('.st-rooms .st2-settings-link'),motto=chat.querySelector('.st2-general-motto'),menu=document.querySelector('.st-menu>button'),nrw=document.querySelector('.st-region-entry'),title=document.querySelector('.schach-treff>header h1');
           const dimensions=el=>{const style=getComputedStyle(el),box=el.getBoundingClientRect(),text=document.createRange();text.selectNodeContents([...el.childNodes].find(node=>node.textContent.trim()));return [box.left,box.right,box.height,Math.round(text.getBoundingClientRect().left),style.fontSize,style.padding];};
           const general=document.querySelector('.st-rooms .st-general-link');
           return {general:dimensions(general),seek:dimensions(seek),onlineHidden:!!online&&getComputedStyle(online).display==='none',nrwHidden:!!nrw&&getComputedStyle(nrw).display==='none',titleHidden:title.getBoundingClientRect().width<=1,seekVisible:!!seek&&seek.getBoundingClientRect().width>0,seekUnique:document.querySelectorAll('.st2-seek-trigger').length===1,seekBelowSettings:!!settings&&!!seek&&seek.getBoundingClientRect().top>=settings.getBoundingClientRect().bottom,seekNearComposer:!!seek&&Math.abs(seek.getBoundingClientRect().bottom-composer.getBoundingClientRect().bottom)<=20,mottoCentered:getComputedStyle(motto).textAlign==='center'&&Math.abs((motto.getBoundingClientRect().left+motto.getBoundingClientRect().right-chat.getBoundingClientRect().left-chat.getBoundingClientRect().right)/2)<=2,menuVisible:menu.getBoundingClientRect().height>=44,feedHeight:feed.clientHeight,chatHeight:chat.getBoundingClientRect().height,composerBottom:composer.getBoundingClientRect().bottom,chatBottom:chat.getBoundingClientRect().bottom,docWidth:document.documentElement.scrollWidth};
         })()`);
         assert.deepEqual(layout.general,layout.seek,'General chat matches Seek size, font size and padding: '+lang);
         assert.ok(layout.onlineHidden&&layout.nrwHidden&&layout.titleHidden&&layout.seekVisible&&layout.seekUnique&&layout.seekBelowSettings&&layout.seekNearComposer&&layout.mottoCentered&&layout.menuVisible,'desktop controls '+lang+' '+JSON.stringify(layout));
         assert.ok(layout.feedHeight>0&&Math.abs(layout.chatHeight-(900-32))<=1&&layout.composerBottom<=layout.chatBottom+1&&layout.chatBottom<=901&&layout.docWidth<=width+1,'chat fits '+lang+' '+JSON.stringify(layout));
       }
       if(process.env.SECTIONS_CAPTURE && width===1366){
         const shot=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
         await writeFile(join(process.env.SECTIONS_CAPTURE,'Schach-Treff-rooms-1366.png'),Buffer.from(shot.data,'base64'));
       }
       await evaluate("document.querySelector('.st2-rooms-seek .st2-seek-trigger').click()");
       await wait("document.querySelector('.st2-rooms-seek .st2-seek-popover')");
       const popupFits=await evaluate(`(()=>{const p=document.querySelector('.st2-rooms-seek .st2-seek-popover').getBoundingClientRect(),r=document.querySelector('.st-rooms').getBoundingClientRect();return p.left>=r.left&&p.right<=r.right&&p.top>=r.top&&p.bottom<=r.bottom})()`);
       assert.ok(popupFits,'Seek popover fits in room column');
       await evaluate("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
       await wait("!document.querySelector('.st2-rooms-seek .st2-seek-popover')");
       if(process.env.SECTIONS_CAPTURE) {
         const shot=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
         await writeFile(join(process.env.SECTIONS_CAPTURE,'schach-treff-compact-general-'+width+'.png'),Buffer.from(shot.data,'base64'));

       }
     }
   }
   return;
 }
 if (moderation) {
   const root = server.resolvedUrls.local[0];
   const room = '22222222-2222-4222-8222-222222222222';
   const url = root + 'chat?club=' + room;
   const capture = async (name, width) => {
     if (!process.env.SECTIONS_CAPTURE || width === 1280) return;
     await evaluate('document.fonts.ready.then(()=>true)');
     const image = await cdp('Page.captureScreenshot', {format:'png',captureBeyondViewport:false});
     await writeFile(join(process.env.SECTIONS_CAPTURE, 'schach-treff-' + name + '-' + width + '.png'), Buffer.from(image.data,'base64'));
   };
   const clickText = async (scope, label) => {
     await wait(`[...document.querySelectorAll(${JSON.stringify(scope)})].some(el=>el.textContent===${JSON.stringify(label)})`);
     await evaluate(`[...document.querySelectorAll(${JSON.stringify(scope)})].find(el=>el.textContent===${JSON.stringify(label)}).click()`);
   };
   const fits = async (selector, width) => {
     const layout = await evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});const r=el.getBoundingClientRect();return {left:r.left,right:r.right,width:r.width,client:el.clientWidth,scroll:el.scrollWidth,page:document.documentElement.scrollWidth}})()`);
     assert.ok(layout.width > 0 && layout.left >= -1 && layout.right <= width + 1
       && layout.scroll <= layout.client + 1 && layout.page <= width + 1, JSON.stringify(layout));
   };
   for (const width of [1280, 1920, 375]) {
     await cdp('Emulation.setDeviceMetricsOverride',{width,height:width===375?844:1080,deviceScaleFactor:1,mobile:width===375});
     await cdp('Page.navigate',{url});
     await wait("document.querySelector('.st-room-list .st-unread-badge') && document.querySelector('.st-chat-header .st-pin-menu button')");
     await waitForInter();
     await evaluate("window.fixtureKeepBadges=true");
     await wait(`document.documentElement.hasAttribute('data-schach-treff-unread') && [...document.querySelectorAll('.site-nav-link[href="/chat"] > div:first-child')].some(el => el.offsetWidth > 0 && getComputedStyle(el,'::after').content !== 'none' && (matchMedia('(max-width: 767px)').matches ? getComputedStyle(el,'::after').backgroundImage === 'linear-gradient(135deg, rgb(91, 123, 234), rgb(157, 124, 240))' : getComputedStyle(el,'::after').backgroundColor === 'rgb(241, 187, 107)'))`);
     await wait("document.querySelector('.st-unread-badge[aria-label=\"Непрочитанные сообщения 4\"]')");
     if(width===375) await evaluate("document.querySelector('.st-mobile-directory>summary').click()");
     await fits('.st-room-list a',width);
     if(width===375) assert.ok(await evaluate("document.querySelector('.st-unread-badge').getBoundingClientRect().height<=24"));
     await capture('badges',width);
     if(width===375) await evaluate("document.querySelector('.st-mobile-directory>summary').click()");
     await wait("window.fixtureMarked?.p_club_id === '" + room + "'");
     await evaluate("document.querySelector('.st-pin-menu button').click()");
     await fits('.st-pin-actions',width);
     await clickText('.st-pin-actions button','Жалобы');
     await wait("document.querySelector('dialog.st-moderation-dialog[open] li')?.textContent.includes('Скрыто от участников')");
     await fits('dialog.st-moderation-dialog[open]',width);
     await capture('reports',width);
     await clickText('dialog[open] button','Восстановить сообщение');
     await wait("window.fixtureRestore && document.querySelector('dialog[open]').textContent.includes('Нет открытых жалоб.')");
     await clickText('dialog[open] button','Закрыть');

     await evaluate("Array.from(document.querySelectorAll('.st-message:not(.st-message-own) summary')).at(-1).click()");
     await clickText('.st-message-actions[open] button','Пожаловаться на сообщение');
     await wait("document.querySelector('dialog.st-moderation-dialog[open] select')");
     await fits('dialog.st-moderation-dialog[open]',width);
     await capture('report',width);
     await evaluate("const input = document.querySelector('dialog[open] select'); input.value='abuse';input.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('dialog[open] button[type=submit]').click()");
     await wait("window.fixtureReport?.p_reason==='abuse' && !document.querySelector('dialog[open]')");

     await evaluate("Array.from(document.querySelectorAll('.st-message-own summary')).at(-1).click()");
     await clickText('.st-message-actions[open] button','Удалить сообщение');
     await wait("document.querySelector('dialog.st-moderation-dialog[open]')");
     await fits('dialog.st-moderation-dialog[open]',width);
     await capture('delete',width);
     await clickText('dialog[open] button','Удалить сообщение');
     await wait("window.fixtureDelete?.p_message_id && document.querySelector('.st-moderation-status')?.textContent==='Сообщение удалено'");

     await evaluate("document.querySelector('.st-pin-menu button').click()");
     await clickText('.st-pin-actions button','Очистить чат');
     await wait("document.querySelector('dialog.st-moderation-dialog[open]')");
     await fits('dialog.st-moderation-dialog[open]',width);
     await capture('clear',width);
     await clickText('dialog[open] button','Очистить чат');
     await wait("window.fixtureDelete?.p_club_id === '" + room + "' && !document.querySelector('dialog[open]')");
     await evaluate(`sessionStorage.setItem('schach-treff-invite:${room}','stale');sessionStorage.setItem('schach-treff-invite:other','retain');document.querySelector('.st-pin-menu button').click()`);
     await clickText('.st-pin-actions button','Отозвать все ссылки-приглашения');
     await clickText('dialog[open] button','Отозвать все ссылки-приглашения');
     await wait("window.fixtureRevoked && !document.querySelector('dialog[open]')");
     assert.equal(await evaluate(`sessionStorage.getItem('schach-treff-invite:${room}')`),null);
     assert.equal(await evaluate("sessionStorage.getItem('schach-treff-invite:other')"),'retain');
   }
   for (const [params, allowed] of [['?role=admin',true],['?club='+room+'&role=member',false],['?club='+room+'&role=moderator',true]]) {
     await cdp('Page.navigate',{url:root+'chat'+params});
     await wait("document.querySelector('.st-composer')");
     assert.equal(await evaluate("Boolean(document.querySelector('.st-pin-menu button'))"),allowed);
     if (allowed) {
       await evaluate("document.querySelector('.st-pin-menu button').click()");
       assert.ok(await evaluate("document.querySelector('.st-pin-actions').textContent.includes('Жалобы')"));
       assert.ok(await evaluate("!document.querySelector('.st-pin-actions').textContent.includes('Очистить чат')"));
       assert.ok(await evaluate("!document.querySelector('.st-pin-actions').textContent.includes('Отозвать все ссылки-приглашения')"));
     }
   }
   return;
 }
 for(const width of [1280,1920,375]){const height=width===375?844:1080;await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width===375});await cdp('Page.navigate',{url:server.resolvedUrls.local[0]+'room-fixture'});await wait("document.querySelector('.st-room-list>a') && document.querySelector('.st-create-room') && document.querySelector('.st-composer')");await waitForInter();if(width===375){assert.equal(await evaluate("document.querySelector('.st-mobile-directory').open"),false);await evaluate("document.querySelector('.st-mobile-directory>summary').click()")}const x=await evaluate(`(()=>{const mobile=innerWidth<1024;const panel=document.querySelector(mobile?'.st-mobile-rooms':'.st-rooms');const general=panel.querySelector(mobile?'.st-mobile-general':'.st-general-link');const chat=document.querySelector('.st-chat');const heading=panel.querySelector('.st-club-heading');const button=panel.querySelector('.st-create-room');const club=panel.querySelector('.st-room-list>a');const rect=e=>{const r=e.getBoundingClientRect();return{left:r.left,right:r.right,width:r.width,scroll:e.scrollWidth,client:e.clientWidth}};return{width:document.documentElement.scrollWidth,panel:rect(panel),general:rect(general),chat:chat?rect(chat):null,club:rect(club),button:rect(button),sizes:[general,heading,button,club].map(e=>getComputedStyle(e).fontSize),weights:[general,heading,button,club].map(e=>getComputedStyle(e).fontWeight),current:general.getAttribute('aria-current'),visible:document.body.innerText}})()`);assert.ok(x.width<=width+1,JSON.stringify(x));assert.deepEqual(x.sizes,['17px','16px','16px','15px']);assert.deepEqual(x.weights,['600','600','600','400']);assert.equal(x.current,'page');assert.ok(await evaluate("!document.querySelector('.st-message-actions,.st-unread-badge,.st-moderation-dialog')"));assert.ok(x.general.left>=x.panel.left&&x.general.right<=x.panel.right,JSON.stringify(x));assert.ok(x.button.right<=x.panel.right&&x.club.right<=x.panel.right,JSON.stringify(x));if(width!==375){assert.ok(x.panel.right<=x.chat.left,JSON.stringify(x));assert.ok(await evaluate("!document.querySelector('.st-right') && Math.abs(document.querySelector('.schach-treff').getBoundingClientRect().right - document.querySelector('.st-chat').getBoundingClientRect().right - 24) <= 1"));assert.ok(!x.visible.includes('ChessAZ Deutsch'),'general chat should not show the old room title');const form=await evaluate(`(()=>{const f=document.querySelector('.st-composer');const button=f.querySelector('button');return {whiteSpace:getComputedStyle(button).whiteSpace,input:f.querySelector('input').getBoundingClientRect().width,scroll:f.scrollWidth,client:f.clientWidth}})()`);assert.equal(form.whiteSpace,'nowrap');assert.ok(form.input>0&&form.scroll<=form.client+1,JSON.stringify(form));}if(process.env.SECTIONS_CAPTURE && width===1920){let image=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(join(process.env.SECTIONS_CAPTURE,'schach-treff-desktop-general-1920.png'),Buffer.from(image.data,'base64'))}for(const lang of ['de','en','az','tr','ua','ru']){await evaluate(`window.setFixtureLanguage('${lang}')`);await wait(`document.documentElement.lang==='${lang==='ua'?'uk':lang}'`);const t=await evaluate(`(()=>{const p=document.querySelector(innerWidth<1024?'.st-mobile-rooms':'.st-rooms'),b=p.querySelector('.st-create-room'),h=p.querySelector('.st-club-heading'),g=p.querySelector(innerWidth<1024?'.st-mobile-general':'.st-general-link');let range=document.createRange();range.selectNodeContents(b);return {width:document.documentElement.scrollWidth,panel:p.getBoundingClientRect().right,button:b.getBoundingClientRect().right,scroll:b.scrollWidth,client:b.clientWidth,rects:[...range.getClientRects()].map(r=>({top:r.top,left:r.left,right:r.right})),text:b.textContent,lines:range.getClientRects().length,sizes:[g,h,b].map(e=>getComputedStyle(e).fontSize)}})()`);assert.ok(t.width<=width+1&&t.button<=t.panel,lang+' '+JSON.stringify(t));assert.deepEqual(t.sizes,['17px','16px','16px']);if(width>=1280&&['de','ru'].includes(lang)){assert.equal(t.lines,1,lang+' button wraps '+JSON.stringify(t));assert.ok(t.scroll<=t.client,lang+' button overflows '+JSON.stringify(t))}}}
 const roomFixture=server.resolvedUrls.local[0]+'room-fixture?club=22222222-2222-4222-8222-222222222222';
 for (const width of [1280,1920,375]) {
   await cdp('Emulation.setDeviceMetricsOverride',{width,height:width===375?844:1080,deviceScaleFactor:1,mobile:width===375});
   await cdp('Page.navigate',{url:roomFixture});
   await wait("document.querySelector('.st-chat-header h2')?.textContent === 'Schachverein' && document.querySelector('.st-challenge-icon')");
   assert.equal(await evaluate("document.querySelectorAll('article.st-message').length"), 28);
   assert.equal(await evaluate(`(()=>{
     const groups=[...document.querySelectorAll('.st-message-group')];
     const one=groups.find(g=>g.querySelectorAll('.st-message').length>=3);
     if(!one) return false;
     const items=[...one.querySelectorAll('.st-message')].map(e=>e.getBoundingClientRect());
     const gaps=items.slice(1).map((rect,i)=>rect.top-items[i].bottom);
     const own=document.querySelector('.st-message-group-own');
     const ownBackground=getComputedStyle(own).backgroundColor;
     const childBackground=getComputedStyle(own.querySelector('article')).backgroundColor;
     const between=groups[1].getBoundingClientRect().top-groups[0].getBoundingClientRect().bottom;
     return gaps.length>=2 && gaps.every(n=>Math.abs(n-6)<1) && Math.abs(between-14)<1
       && ownBackground !== 'rgba(0, 0, 0, 0)' && childBackground === 'rgba(0, 0, 0, 0)';
   })()`),true,'group spacing / unified background geometry');
   if(width===375) assert.equal(await evaluate(`(()=>{
     const h=document.querySelector('.st-chat-header'),back=h.querySelector('.st-back-general'),
       pin=h.querySelector('.st-pin-menu'),room=h.querySelector('h2'),invite=h.querySelector('.st-invite-trigger'),
       f=document.querySelector('.st-composer'),input=f.querySelector('input'),challenge=f.querySelector('.st-composer-challenge');
     const r=e=>e.getBoundingClientRect();
     return room.textContent.trim()==='Schachverein' && room.scrollWidth<=room.clientWidth+1
       && Math.abs(r(back).top-r(pin).top)<1 && Math.abs((r(room).top+r(room).bottom-r(invite).top-r(invite).bottom)/2)<1
       && parseFloat(getComputedStyle(room).fontSize)===18
       && r(input).width/r(f).width>=0.55 && r(challenge).width===44
       && Boolean(challenge.querySelector('svg'))
       && challenge.getAttribute('aria-label')===challenge.textContent.trim()
       && document.documentElement.scrollWidth<=innerWidth+1;
   })()`),true,'mobile header and composer layout');
   assert.ok(await evaluate("document.querySelectorAll('article.st-message .st-challenge-icon').length >= 10"));
   assert.equal(await evaluate("document.querySelectorAll('article.st-message-own .st-challenge-icon, article.st-message .st-composer-challenge').length"), 0);
   assert.ok(await evaluate("Array.from(document.querySelectorAll('.st-challenge-icon')).every(b=>b.parentElement.classList.contains('st-message-heading') && b.getAttribute('aria-label') && b.querySelector('svg') && b.offsetWidth===32)"));
   assert.equal(await evaluate("document.querySelector('.st-composer .st-send').disabled"), true);
   assert.ok(await evaluate("document.querySelector('.st-messages').scrollTop > 0"));
   assert.equal(await evaluate("getComputedStyle(document.querySelector('.st-challenge-icon')).opacity"), width===375?'1':'0');
   await evaluate("Array.from(document.querySelectorAll('.st-challenge-icon')).at(-1).focus({preventScroll:true})");
   await wait("document.hasFocus() && document.activeElement.matches('.st-challenge-icon:focus') && getComputedStyle(document.activeElement).opacity === '1'");
   assert.equal(await evaluate("document.querySelector('.st-invite-dialog,.st-invite-fields')"), null);
   assert.equal(await evaluate("window.fixtureInvites || 0"), 0);
   await evaluate("window.sessionStorage.removeItem('schach-treff-invite:22222222-2222-4222-8222-222222222222')");
   assert.equal(await evaluate("document.querySelectorAll('.st-messages article.st-message')[21].querySelector('.st-message-heading') !== null"), true);
   assert.equal(await evaluate("document.querySelectorAll('.st-messages article.st-message')[22].querySelector('.st-message-heading')"), null);
   assert.equal(await evaluate("document.querySelectorAll('.st-messages article.st-message')[23].querySelector('.st-message-heading')"), null);
   assert.ok(await evaluate("document.querySelectorAll('.st-messages article.st-message')[22].getAttribute('title')"));
   assert.equal(await evaluate("document.querySelectorAll('.st-messages article.st-message')[24].querySelector('.st-message-heading') !== null"), true);
   assert.equal(await evaluate("document.querySelectorAll('.st-messages article.st-message')[25].querySelector('.st-message-heading') !== null"), true);
   assert.equal(await evaluate("document.querySelectorAll('.st-messages article.st-message')[26].querySelector('.st-challenge-card') !== null"), true);
   assert.equal(await evaluate("document.querySelectorAll('.st-messages article.st-message')[26].querySelector('.st-message-heading') !== null"), true);
   assert.equal(await evaluate("document.querySelectorAll('.st-messages article.st-message')[27].querySelector('.st-message-heading') !== null"), true);
   await evaluate("document.querySelectorAll('.st-messages article.st-message')[21].querySelector('.st-name').click()");
   await wait("document.querySelector('.st-close')?.closest('dialog')?.open === true");
   assert.ok(await evaluate("document.querySelector('.st-close').closest('dialog').textContent.includes('Maksim')"));
   assert.ok(await evaluate("Array.from(document.querySelector('.st-close').closest('dialog').querySelectorAll('button')).some(button=>button.textContent.trim() && !button.classList.contains('st-close'))"));
   await evaluate("document.querySelector('.st-close').click()");
   const collapsed = await evaluate("document.querySelector('.st-pin-text').getBoundingClientRect().height");
   assert.ok(collapsed < 24);
   await evaluate("document.querySelector('.st-pin').click()");
   assert.ok(await evaluate("document.querySelector('.st-pin-text').getBoundingClientRect().height") > collapsed);
   assert.equal(await evaluate("getComputedStyle(document.querySelector('.st-pin-text')).webkitLineClamp"), '4');
   await evaluate("document.querySelector('.st-pin').click()");
   await evaluate("document.querySelector('.st-pin-menu > button').click()");
   assert.equal(await evaluate("document.querySelectorAll('.st-pin-actions button').length"),1);
   await evaluate("document.querySelector('.st-pin-menu > button').click()");
   await evaluate(`Object.defineProperty(navigator,'clipboard',{configurable:true,value:{async writeText(value){window.copiedInvite=value;window.copyCalls=(window.copyCalls||0)+1;}}});`);
   if(process.env.SECTIONS_CAPTURE && width!==1280) {
     await evaluate("document.querySelector('.st-chat-header').scrollIntoView()");
     const image=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
     await writeFile(join(process.env.SECTIONS_CAPTURE,width===375?'schach-treff-mobile-header-before-375.png':'schach-treff-desktop-header-before-1920.png'),Buffer.from(image.data,'base64'));
   }
   await evaluate("document.querySelector('.st-invite-trigger').click()");
   await wait("document.querySelector('.st-invite-trigger').textContent.includes('✓')");
   if(width===375) assert.ok(await evaluate(`(()=>{
     const h=document.querySelector('.st-chat-header'),back=h.querySelector('.st-back-general'),
      pin=h.querySelector('.st-pin-menu'),invite=h.querySelector('.st-invite-trigger'),
      room=h.querySelector('h2'),r=e=>e.getBoundingClientRect();
     return Math.abs(r(back).top-r(pin).top)<1 && Math.abs((r(room).top+r(room).bottom-r(invite).top-r(invite).bottom)/2)<1
      && invite.offsetWidth===44 && getComputedStyle(invite.querySelector('.st-invite-label')).position==='absolute'
      && invite.querySelector('svg.lucide-check') && document.documentElement.scrollWidth<=innerWidth+1;
   })()`),true,'mobile copied state / menu row');
   assert.equal(await evaluate("window.fixtureInvites"), 1);
   assert.equal(await evaluate("window.copyCalls"), 1);
   assert.equal(await evaluate("document.querySelector('.st-invite-popover,.st-invite-dialog,.st-invite-fields')"),null);
   assert.ok(await evaluate("window.copiedInvite.endsWith('/schach-treff/einladung/'+'a'.repeat(32))"));
   if(process.env.SECTIONS_CAPTURE && width!==1280) {
     const image=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
     await writeFile(join(process.env.SECTIONS_CAPTURE,width===375?'schach-treff-mobile-header-copied-375.png':'schach-treff-desktop-header-copied-1920.png'),Buffer.from(image.data,'base64'));
   }
   await evaluate("document.querySelector('.st-invite-trigger').click()");
   await wait("window.copyCalls === 2");
   assert.equal(await evaluate("window.fixtureInvites"),1);
   await wait("!document.querySelector('.st-invite-trigger').textContent.includes('✓')");
   assert.equal(await evaluate("document.querySelector('.st-invite-trigger').textContent.trim()"),'Ссылка-приглашение');
   await evaluate(`Object.defineProperty(navigator,'clipboard',{configurable:true,value:{async writeText(){throw Error('denied')}}});
     document.querySelector('.st-invite-trigger').click();`);
   await wait("document.querySelector('.st-invite-popover input[readonly]')");
   assert.equal(await evaluate("document.querySelector('.st-invite-popover input').value"),await evaluate("window.copiedInvite"));
   await evaluate("document.querySelector('.st-invite-popover button').click()");
   assert.equal(await evaluate("document.querySelector('.st-invite-popover')"),null);
   assert.equal(await evaluate("window.fixtureInvites"),1);
   if(width===1280) {
     await evaluate("window.sessionStorage.removeItem('schach-treff-invite:22222222-2222-4222-8222-222222222222')");
     await cdp('Page.navigate',{url:roomFixture});
     await wait("document.querySelector('.st-invite-trigger')");
     await evaluate("window.fixtureInviteLimit=true;document.querySelector('.st-invite-trigger').click()");
     await wait("document.querySelector('.st-invite-note')");
     assert.ok(await evaluate("document.querySelector('.st-invite-note').textContent.includes('10 действующих ссылок')"));
     assert.equal(await evaluate("document.querySelector('.st-invite-dialog,.st-invite-popover')"),null);
     await wait("!document.querySelector('.st-invite-note')");
   }
   for(const lang of ['de','en','az','tr','ua','ru']) {
     await evaluate(`window.setFixtureLanguage('${lang}')`);
     await wait(`document.documentElement.lang==='${lang==='ua'?'uk':lang}'`);
     assert.ok(await evaluate(`(()=>{
       const form=document.querySelector('.st-composer'), header=document.querySelector('.st-chat-header');
       const [challenge,send]=form.querySelectorAll('button');
       const input=form.querySelector('input'), style=getComputedStyle(input);
       const canvas=document.createElement('canvas').getContext('2d');
       canvas.font=style.font;
       const placeholderFits=innerWidth>=1024 || canvas.measureText(input.placeholder).width<=input.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)+1;
       return document.documentElement.scrollWidth<=innerWidth+1 && header.scrollWidth<=header.clientWidth+1 &&
         form.scrollWidth<=form.clientWidth+1 && form.querySelector('input').offsetWidth>35 &&
         placeholderFits && [challenge,send].every(b=>getComputedStyle(b).whiteSpace==='nowrap') &&
         challenge.offsetTop===send.offsetTop;
     })()`), 'header and composer fit at '+width+' in '+lang);
   }
   if(process.env.SECTIONS_CAPTURE && width!==1280) {
     await evaluate("document.activeElement?.blur(); document.querySelector('.st-messages').scrollTop = document.querySelector('.st-messages').scrollHeight");
     if(width===375) await evaluate("document.querySelector('.st-chat').scrollIntoView({block:'end'})");
     else await wait("Array.from(document.querySelectorAll('.st-challenge-icon')).every(button=>getComputedStyle(button).opacity==='0')");
     if(width===1920) await evaluate("document.querySelectorAll('.st-messages article.st-message')[21].scrollIntoView({block:'center'})");
     const image=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
     await writeFile(join(process.env.SECTIONS_CAPTURE,width===375?'schach-treff-mobile-club-375.png':'schach-treff-desktop-club-1920.png'),Buffer.from(image.data,'base64'));
     if(width===375) {
       await evaluate("document.querySelector('.st-composer').scrollIntoView({block:'center'})");
       const composer=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
       await writeFile(join(process.env.SECTIONS_CAPTURE,'schach-treff-mobile-composer-375.png'),Buffer.from(composer.data,'base64'));
     }
   }
   if(width===375 || width===1920) {
     await cdp('Page.navigate',{url:roomFixture+'&duplicate=1'});
     await wait("document.querySelectorAll('.st-room-list>a').length===2 && document.querySelector('.st-chat-header h2')?.textContent.includes('#222222')");
     assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.st-room-list>a')).map(a=>a.textContent)"),
       ['Schachverein · #222222','Schachverein · #333333']);
     assert.equal(await evaluate("document.querySelector('.st-chat-header h2')?.textContent"),'Schachverein · #222222');
     assert.equal(await evaluate("document.querySelector('.st-room-list>a').getAttribute('href')"),'/chat?club=22222222-2222-4222-8222-222222222222');
     assert.equal(await evaluate("document.querySelectorAll('.st-room-list>a')[1].getAttribute('href')"),'/chat?club=33333333-3333-4333-8333-333333333333');
     assert.ok(await evaluate("document.documentElement.scrollWidth<=innerWidth+1"),'duplicate room names must not overflow at '+width);
   }
   if(width===1280) {
     const isAtBottom = "(() => {const e=document.querySelector('.st-messages');return e.scrollHeight-e.clientHeight-e.scrollTop<=2;})()";
     const setFeedPosition = (position) => evaluate(`new Promise(resolve=>{
       const feed=document.querySelector('.st-messages');
       feed.scrollTop=${position};feed.dispatchEvent(new Event('scroll'));
       requestAnimationFrame(()=>resolve());
     })`);
     const sendMessage = async (body) => {
       await evaluate(`(()=>{
         const form=document.querySelector('.st-composer'), input=form.querySelector('input');
         Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(body)});
         input.dispatchEvent(new Event('input',{bubbles:true}));
       })()`);
       await wait("!document.querySelector('.st-send').disabled");
       await evaluate("document.querySelector('.st-composer').requestSubmit()");
       await wait(`Array.from(document.querySelectorAll('.st-messages article.st-message')).at(-1)?.querySelector('p')?.textContent === ${JSON.stringify(body)}`);
     };
     await setFeedPosition("feed.scrollHeight");
     await sendMessage('followed message');
     assert.equal(await evaluate(isAtBottom),true);
     await setFeedPosition("0");
     await sendMessage('unfollowed message');
     assert.equal(await evaluate("document.querySelector('.st-messages').scrollTop"),0);
     for(const role of ['moderator','member']) {
       await cdp('Page.navigate',{url:roomFixture+'&role='+role});
       await wait("document.querySelector('.st-chat-header h2')?.textContent === 'Schachverein'");
       assert.equal(await evaluate("Boolean(document.querySelector('.st-pin-menu, .st-invite-trigger'))"), role==='moderator');
     }
   }
 }

  // Validate invite route on both desktop and 375 px with an isolated fake RPC.
  const inviteToken='a'.repeat(32),root=server.resolvedUrls.local[0],roomId='22222222-2222-4222-8222-222222222222';
  for(const width of [1920,375]){
    await cdp('Emulation.setDeviceMetricsOverride',{width,height:width===375?844:1080,deviceScaleFactor:1,mobile:width===375});
    const reset=async()=>{
      await cdp('Page.navigate',{url:root+'room-fixture'});
      await wait("document.querySelector('.st-composer')");
      await evaluate("sessionStorage.removeItem('fixtureJoinCalls');sessionStorage.removeItem('fixtureInviteToken');sessionStorage.removeItem('fixtureJoinedRoom')");
    };
    await reset();
    await cdp('Page.navigate',{url:root+'schach-treff/einladung/'+inviteToken});
    await wait("location.pathname==='/chat' && new URLSearchParams(location.search).get('club')==='22222222-2222-4222-8222-222222222222' && document.querySelector('.st-chat-header h2')?.textContent==='Schachverein'");
    assert.equal(await evaluate("sessionStorage.getItem('fixtureJoinCalls')"),'1','join called once at '+width);
    assert.equal(await evaluate("sessionStorage.getItem('fixtureInviteToken')"),inviteToken);
    assert.equal(await evaluate("sessionStorage.getItem('fixtureJoinedRoom')"),roomId);
    assert.ok(await evaluate("document.querySelector('.st-composer input') && document.documentElement.scrollWidth<=innerWidth+1"),'invited room opened at '+width);

    await reset();
    await cdp('Page.navigate',{url:root+'schach-treff/einladung/'+inviteToken+'?scenario=slow'});
    await wait("location.pathname.startsWith('/schach-treff/einladung/') && sessionStorage.getItem('fixtureJoinCalls')==='1'");
    assert.equal(await evaluate("Boolean(document.querySelector('h1')) || document.querySelector('[role=status]')?.getBoundingClientRect().width>2"),false,'invite waiting screen must not flash visible text at '+width);
    await wait("location.pathname==='/chat' && new URLSearchParams(location.search).get('club')==='22222222-2222-4222-8222-222222222222' && document.querySelector('.st-chat-header h2')?.textContent==='Schachverein'");
    assert.equal(await evaluate("sessionStorage.getItem('fixtureJoinCalls')"),'1','delayed join still calls RPC once');

    await reset();
    await cdp('Page.navigate',{url:root+'schach-treff/einladung/invalid-token'});
    await wait("document.querySelector('[role=alert]')?.textContent==='Недействительная ссылка-приглашение.'");
    assert.equal(await evaluate("sessionStorage.getItem('fixtureJoinCalls')"),null);
    await evaluate("window.setFixtureLanguage('en')");
    await wait("document.querySelector('[role=alert]')?.textContent==='Invalid invitation link.'");

    await reset();
    await cdp('Page.navigate',{url:root+'schach-treff/einladung/'+inviteToken+'?scenario=expired'});
    await wait("document.querySelector('[role=alert]')?.textContent==='Срок действия приглашения истёк.'");
    assert.equal(await evaluate("sessionStorage.getItem('fixtureJoinCalls')"),'1');
    await evaluate("window.setFixtureLanguage('de')");
    await wait("document.querySelector('[role=alert]')?.textContent==='Dieser Einladungslink ist abgelaufen.'");

    for(const scenario of ['unexpected','badroom','rejected']){
      await reset();
      await cdp('Page.navigate',{url:root+'schach-treff/einladung/'+inviteToken+'?scenario='+scenario});
      await wait("document.querySelector('[role=alert]')?.textContent==='Не удалось загрузить или сохранить данные. Повторите попытку.'");
      assert.equal(await evaluate("sessionStorage.getItem('fixtureJoinCalls')"),'1',scenario);
      assert.ok(await evaluate("location.pathname.startsWith('/schach-treff/einladung/')"));
    }
    await reset();
    await cdp('Page.navigate',{url:root+'schach-treff/einladung/'+inviteToken+'?guest=1'});
    await wait("Boolean(document.querySelector('a[href]'))");
    assert.equal(await evaluate("sessionStorage.getItem('fixtureJoinCalls')"),null);
    assert.equal(await evaluate("new URL(document.querySelector('a[href]').href).searchParams.get('returnTo')"),'/schach-treff/einladung/'+inviteToken);
    await evaluate("window.setFixtureLanguage('en')");
    await wait("document.querySelector('a[href]')?.textContent==='Sign in'");
  }

 }finally{try{ws?.close()}catch{}chrome?.kill('SIGKILL');for(const p of pending.values())clearTimeout(p.timer);await server.close();if(profile)await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100})}
}
