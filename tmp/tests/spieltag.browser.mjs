// Real Chromium with synthetic auth/data only. Exercises production Spieltag
// components, request payloads, captain/member UI and identity-change cleanup.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';import {join} from 'node:path';
import {createServer} from 'vite';import react from '@vitejs/plugin-react';
import {checkOnlineTeamTournaments} from './teamTournamentsOnline.browser.mjs';
import {checkTournamentAuth} from './teamTournamentsAuth.browser.mjs';
import {checkIndividualTournament} from './individualTournament.browser.mjs';
import {checkIndividualLaunchLayout} from './individualLaunchLayout.browser.mjs';
// SpielerScreen cannot be mounted without its own auth fixture: validate its existing copy map here.
const playerCopySource=await readFile(new URL('../src/screens/SpielerScreen.tsx',import.meta.url),'utf8');
const playerCopyLine=playerCopySource.split('\n').find(line=>line.startsWith('const playerUiCopy: '));
assert.ok(playerCopyLine,'Spieler map must be present');
const playerCopy=JSON.parse(playerCopyLine.slice(playerCopyLine.indexOf('= ')+2,-1));
const playerNoticeKey="Eine Anfrage bestätigt keine Identität. Deine Vereinsangabe wird erst nach bestätigter Zuordnung sichtbar. Bis zu drei Ausblendungen wirken sofort bis zur Prüfung. Weitere Anfragen werden zuerst geprüft. Dein bestätigtes eigenes Profil kannst du immer sofort ausblenden.";
for(const lang of ['de','en','az','tr','ua','ru']){
 const value=playerCopy[playerNoticeKey]?.[lang];
 assert.ok(value,'player identity safety copy: '+lang);
 assert.equal(value.includes('Eine Anfrage bestätigt keine Identität'),lang==='de','player identity warning locale: '+lang);
 assert.ok(value.length>95,'safety explanation must remain explicit: '+lang);
}
// Read the same existing dictionaries; assert the rendered text in Chromium below.
const {default:ts}=await import('typescript');
async function copyMap(path,name){
 const source=await readFile(new URL(path,import.meta.url),'utf8'),ast=ts.createSourceFile(path,source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 let expression;const visit=node=>{if(ts.isVariableDeclaration(node)&&node.name.getText(ast)===name)expression=node.initializer.getText(ast);ts.forEachChild(node,visit);};visit(ast);
 assert.ok(expression,name);return Function('return ('+expression+')')();
}
const fixedCopy={...await copyMap('../src/i18n/sectionCopy.ts','sectionCopy'),...await copyMap('../src/i18n/regionalCopy.ts','regionalCopy'),...await copyMap('../src/screens/SpieltagScreen.tsx','matchdayText')};
const fixture=String.raw`
import '/src/index.css';import {ThemeProvider} from '/src/context/ThemeContext.tsx';import React from 'react';import{createRoot}from'react-dom/client';import {LanguageProvider,useLanguage} from '/src/context/LanguageContext.tsx';localStorage.setItem('app-language','de');import Screen from '/src/screens/SpieltagScreen.tsx';import{BrowserRouter,Routes,Route,useNavigate}from'react-router-dom';import Preparation from '/src/screens/VorbereitungScreen.tsx';import Spieler from '/src/screens/SpielerScreen.tsx';import{loadAnalysisSession}from'/src/utils/analysisSession.ts';

window.fixtureSession={access_token:'captain-test-only'};window.fixtureCalls=[];
const team='11111111-1111-4111-8111-111111111111',match='22222222-2222-4222-8222-222222222222';
let matches=[],boards=[];const native=window.fetch;
window.fetch=async(url,options={})=>{
 if(!String(url).startsWith('https://spieltag-fixture.invalid/'))return native(url,options);
 const path=new URL(url).pathname;window.fixtureCalls.push({path,method:options.method,body:options.body});
 const token=options.headers.Authorization,body=options.body?JSON.parse(options.body):{};let data;
 if(path==='/api/spieltag/teams')data={teams:token.includes('outsider')?[]:[{id:team,club_id:team,name:'1. Mannschaft',role:token.includes('captain')?'captain':'member'}]};
 else if(path==='/api/spieltag/clubs')data={clubs:[{id:team,name:'Fixture Verein',slug:'fixture'}]};
 else if(path==='/api/spieler/13404431'){
  if(window.delayCard)await new Promise(resolve=>window.releaseCard=resolve);
  data={player:{fide_id:13404431,name:'Fixture FIDE Player',surname:'Fixture',federation:'GER',title:'FM',fide_rating:2100,club:null,source_date:'2026-10-25',source_url:'https://ratings.fide.com/profile/13404431'}};
 }
 else if(path.endsWith('/boards/1/lichess')){boards=boards.map(b=>({...b,opponent_lichess_username:body.username}));data={boards};}
 else if(path==='/api/vorbereitung/player')data={fideId:'13404431',rejected:0,candidates:[],games:['1. Nf3 d5 2. g3 Nf6 3. Bg2 e6 1-0','1. g3 d5 2. Nf3 Nf6 3. Bg2 e6 1-0'].map((moves,i)=>({id:'broadcast-'+i,source:'lichess-broadcast',link_basis:i?'name':'fide_id',pgn:'[Event "Broadcast fixture"]\n[White "Fixture, Player"]\n[Black "Guest, Player"]\n[Result "1-0"]\n\n'+moves,white:'Fixture, Player',black:'Guest, Player',result:'1-0',date:'2026.09.25',color:'white',speed:'classical',timeControl:'5400+30',opening:'Reti Opening',eco:'A05',createdAt:2}))};
 else if(path.startsWith('/api/vorbereitung/'))data={nickname:'target_user',rejected:0,games:[{id:'prep-one',lichessId:'abcdefgh',pgn:'[Event \"Fixture\"]\n[Result \"1-0\"]\n\n1. e4 c5 2. Nf3 d6 1-0',white:'target_user',black:'guest',result:'1-0',date:'2026.10.25',color:'white',speed:'blitz',timeControl:'300+0',opening:'Sicilian Defense: Najdorf Variation',eco:'B90',createdAt:2}]};
 else if(path.endsWith('/boards/1')){if(options.method==='DELETE'){boards=[];data={deleted:true};}else{boards=[{...(boards[0]||{}),...body,match_id:match,board_number:1}];data={boards};}}
 else if(path.endsWith('/boards'))data={boards};
 else if(options.method==='POST'||options.method==='PATCH'){matches=[{...body,id:match,team_id:team}];data={matches};}
 else data={matches};
 return new Response(JSON.stringify(data),{status:options.method==='POST'?201:200,headers:{'content-type':'application/json'}});
};
function Shell(){window.fixtureNavigate=useNavigate();return <Routes><Route path='/' element={<Screen/>}/><Route path='/vorbereitung' element={<Preparation/>}/><Route path='/spieler' element={<Spieler/>}/><Route path='/game' element={<p id='analysis-landed'>Analyse</p>}/></Routes>;}function LocaleControls(){const {setLanguage}=useLanguage();return <nav data-test-languages>{['en','de','az','tr','ua','ru'].map(lang=><button key={lang} data-test-locale={lang} onClick={()=>setLanguage(lang)}>{lang}</button>)}</nav>;}function App(){return <BrowserRouter basename="/spieltag-fixture"><LocaleControls/><Shell/></BrowserRouter>;}window.fixtureAnalysis=()=>loadAnalysisSession()?.moveHistory;window.fixtureAnalysisPly=()=>loadAnalysisSession()?.viewMoveIndex;window.changeSession=value=>{window.fixtureSession=value?{access_token:value}:null;window.dispatchEvent(new Event('fixture-auth'));};
createRoot(document.getElementById('root')).render(<ThemeProvider><LanguageProvider><App/></LanguageProvider></ThemeProvider>);

`;
const plugin={name:'spieltag-browser-fixtures',enforce:'pre',
 resolveId(id,importer){if(id==='/__spieltag_fixture.tsx')return id;if(id==='../context/AuthContext'&&(importer?.endsWith('/screens/SpieltagScreen.tsx')||importer?.endsWith('/screens/VorbereitungScreen.tsx')||importer?.endsWith('/screens/SpielerScreen.tsx')))return '\0spieltag-fixture-auth';},
 load(id){if(id==='/__spieltag_fixture.tsx')return fixture;if(id==='\0spieltag-fixture-auth')return `import{useSyncExternalStore}from'react';const subscribe=cb=>{window.addEventListener('fixture-auth',cb);return()=>window.removeEventListener('fixture-auth',cb);};const snapshot=()=>window.fixtureSession;export function useAuth(){return{session:useSyncExternalStore(subscribe,snapshot,snapshot)};}`;},
 configureServer(server){server.middlewares.use(async(req,res,next)=>{if(req.url!=='/spieltag-fixture')return next();res.setHeader('content-type','text/html');res.end(await server.transformIndexHtml('/spieltag-fixture','<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#202020"><div id="root"></div><script type="module" src="/__spieltag_fixture.tsx"></script></body></html>'));});},
};
const server=await createServer({configFile:false,plugins:[plugin,react()],server:{host:'127.0.0.1',port:0},define:{
 'import.meta.env.VITE_SERVER_URL':JSON.stringify('https://spieltag-fixture.invalid'),
 'import.meta.env.VITE_VORBEREITUNG_ENABLED':JSON.stringify('true'),'import.meta.env.VITE_SPIELTAG_ENABLED':JSON.stringify('true'),'import.meta.env.VITE_SPIELER_V1_ENABLED':JSON.stringify('true'),
}});
let chrome,ws,profile;const deadline=setTimeout(()=>{chrome?.kill('SIGKILL');console.error('Spieltag browser deadline exceeded');process.exit(1);},120000);
try{
 await server.listen();const base=server.resolvedUrls.local[0];
 const binary=process.env.CHROME_BIN||['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);assert.ok(binary,'Chromium required');
 profile=await mkdtemp(join(tmpdir(),'chessaz-spieltag-'));
 chrome=spawn(binary,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-first-run','--remote-allow-origins=*','--remote-debugging-port=0','--user-data-dir='+profile,...JSON.parse(process.env.CHROME_ARGS||'[]'),'about:blank'],{stdio:['ignore','ignore','pipe']});
 let stderr='';chrome.stderr.on('data',c=>{stderr=(stderr+c).slice(-4000);});
 const pause=()=>new Promise(r=>setTimeout(r,50));let port;
 for(let i=0;i<600;i++){if(chrome.exitCode!==null)throw Error(stderr);try{port=Number((await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]);if(port)break;}catch{}await pause();}assert.ok(port,stderr);
 const targets=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
 await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true});});
 let id=0;const pending=new Map(),exceptions=[];
 ws.addEventListener('message',({data})=>{const m=JSON.parse(data);if(m.method==='Runtime.exceptionThrown')exceptions.push(m.params.exceptionDetails.text);const p=pending.get(m.id);if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}});
 const cdp=(method,params={})=>new Promise((resolve,reject)=>{const request=++id,timer=setTimeout(()=>{pending.delete(request);reject(Error('CDP timeout '+method));},15000);pending.set(request,{resolve,reject,timer});ws.send(JSON.stringify({id:request,method,params}));});
 const evaluate=async expression=>{const r=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
 const wait=async expression=>{for(let i=0;i<200;i++){if(await evaluate("Boolean(document.body && ("+expression+"))"))return;await pause();}throw Error('UI wait failed: '+expression+'\n'+await evaluate('document.body.innerText'));};
 const click=label=>evaluate(`(()=>{const el=[...document.querySelectorAll('button,a')].find(b=>b.textContent.trim()===${JSON.stringify(label)}||b.getAttribute('aria-label')===${JSON.stringify(label)});if(!el)throw Error('Button missing');for(let d=el.closest('details');d;d=d.parentElement?.closest('details'))if(!d.open)d.querySelector(':scope > summary').click();el.click();})()`);
 const fill=(label,value)=>evaluate(`(()=>{const l=[...document.querySelectorAll('label')].find(l=>l.textContent.startsWith(${JSON.stringify(label)}));const el=l?.control||l?.querySelector('input,textarea,select');if(!el)throw Error('Input missing');for(let d=el.closest('details');d;d=d.parentElement?.closest('details'))if(!d.open)d.querySelector(':scope > summary').click();const proto=el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:el instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
 const checkLocales=async(selector,keys)=>{
  for(const locale of ['en','az','tr','ua','ru','de']){
   await evaluate("document.querySelector('[data-test-locale="+locale+" ]').click()");
   for(const key of keys){
    const expected=fixedCopy[key][locale];
    await wait("[...document.querySelectorAll("+JSON.stringify(selector)+")].some(el=>el.textContent.includes("+JSON.stringify(expected)+"))");
    assert.equal(await evaluate("[...document.querySelectorAll("+JSON.stringify(selector)+")].some(el=>el.textContent.includes("+JSON.stringify(key)+"))"),locale==='de',key+': '+locale);
   }
  }
 };
 await cdp('Runtime.enable');await cdp('Page.enable');await cdp('Page.navigate',{url:base+'spieltag-fixture'});
 await wait(`document.body.innerText.includes('Spieltermin eintragen')`);
 await checkLocales('.spieltag-role',['Du pflegst diese Mannschaft als Kapitänin oder Kapitän.']);
 await click('Spieltermin eintragen');await fill('Runde','Runde 1');
 for (const [locale, expected] of [['en','Add match date'],['az','Oyun tarixi əlavə et'],['tr','Maç tarihi ekle'],['ua','Додати дату матчу'],['ru','Добавить дату матча']]) {
   await evaluate("document.querySelector('[data-test-locale="+locale+"]').click()");
   await wait("document.body.innerText.includes("+JSON.stringify(expected)+")");
   assert.equal(await evaluate("document.querySelector('.spieltag-form input').value"),'Runde 1','switching '+locale+' preserves unsaved form');
   assert.equal(await evaluate("localStorage.getItem('app-language')"),locale,'selected language persists');
 }
 await evaluate("document.querySelector('[data-test-locale=de]').click()");
 await wait("document.body.innerText.includes('Spieltermin eintragen')");await fill('Gegnerische Mannschaft','Gastmannschaft');await fill('Datum und Uhrzeit','2026-11-08T11:00');await fill('Spielort','Bochum');await click('Termin speichern');
 await wait(`document.querySelector('[role="tablist"]')`);assert.equal(await evaluate(`JSON.parse(window.fixtureCalls.find(c=>c.method==='POST').body).starts_at`),'2026-11-08T10:00:00.000Z');
 await click('Brett hinzufügen');await fill('Eigene Spielerin','Home player');await fill('Gegnerin / Gegner','Guest player');await fill('Gegnerische FIDE-ID','13404431');await click('Brett speichern');await wait(`document.body.innerText.includes('Home player')`);
 // Cancel each translated delete confirmation; retain the same board and fixture.
 await evaluate('window.originalConfirm=window.confirm;window.confirm=text=>{window.confirmText=text;return false;}');
 for(const locale of ['en','az','tr','ua','ru','de']){
  await evaluate("document.querySelector('[data-test-locale="+locale+"]').click()");
  await wait("document.querySelector('.spieltag-role')?.textContent==="+JSON.stringify(fixedCopy['Du pflegst diese Mannschaft als Kapitänin oder Kapitän.'][locale]));
  await click(fixedCopy['Brett entfernen'][locale]);
  assert.equal(await evaluate('window.confirmText'),fixedCopy['Brett {number} aus dieser Aufstellung entfernen?'][locale].replace('{number}','1'));
 }
 await evaluate('window.confirm=window.originalConfirm');
 await click('Gegner');await wait(`document.body.innerText.includes('Guest player')`);await click('Spielerkarte · 13404431');await wait(`document.body.innerText.includes('Fixture FIDE Player')`);
 // Check team privacy notice (expanded Info) and player-card accessibility label in real Chromium.
 await evaluate("document.querySelector('.spieltag-controls details.section-info').open=true");
 const teamCopy={"de":"Nur bestätigte Mannschaftsmitglieder können diese Vorbereitung lesen. Die Mannschaftsleitung pflegt Termine, Aufstellung und Ergebnisse. Keine Übertragung in Online-Partien, Ratings oder Ligatabellen.","en":"Only confirmed team members can view this preparation. Team management maintains match dates, lineups and results. Nothing is transferred to online games, ratings or league tables.","az":"Bu hazırlıq məlumatlarını yalnız təsdiqlənmiş komanda üzvləri görə bilər. Komanda rəhbərliyi görüş tarixlərini, heyəti və nəticələri idarə edir. Məlumatlar onlayn partiyalara, reytinqlərə və liqa cədvəllərinə ötürülmür.","tr":"Bu hazırlığı yalnızca onaylanmış takım üyeleri görebilir. Takım yönetimi maç tarihlerini, kadroyu ve sonuçları düzenler. Veriler çevrimiçi oyunlara, reytinglere veya lig tablolarına aktarılmaz.","ua":"Цю підготовку можуть переглядати лише підтверджені члени команди. Керівництво команди веде календар матчів, склад і результати. Дані не передаються до онлайн-партій, рейтингів або таблиць ліг.","ru":"Эту подготовку могут просматривать только подтверждённые участники команды. Руководство команды ведёт расписание матчей, состав и результаты. Данные не передаются в онлайн-партии, рейтинги или таблицы лиг."};
 const playerCardCopy={"de":"Spielerkarte","en":"Player card","az":"Oyunçu kartı","tr":"Oyuncu kartı","ua":"Картка гравця","ru":"Карточка игрока"};
 for(const locale of ['en','az','tr','ua','ru','de']){
  await evaluate("document.querySelector('[data-test-locale="+locale+"]').click()");
  await wait("document.querySelector('.spieltag-controls details.section-info p')?.innerText==="+JSON.stringify(teamCopy[locale]));
  assert.equal(await evaluate("document.body.innerText.includes('Nur bestätigte Mannschaftsmitglieder')"),locale==='de','team privacy notice: '+locale);
  assert.equal(await evaluate("document.querySelector('aside.spieltag-card').getAttribute('aria-label')"),playerCardCopy[locale],'player-card label: '+locale);
  assert.equal(await evaluate("document.querySelector('aside.spieltag-card').getAttribute('aria-label')==='Spielerkarte'"),locale==='de','German aria-label only for de: '+locale);
 }
 await click('Karte schließen');await fill('Lichess-Benutzername des Gegners','target_user');await click('Lichess-Zuordnung speichern');await wait(`document.body.innerText.includes('Lichess-Konto: target_user (nicht verifiziert)')`);
 await click('Nach der Runde');await fill('Ergebnis','1/2-1/2');await wait(`window.fixtureCalls.some(c=>c.body&&JSON.parse(c.body).result==='1/2-1/2')`);await fill('Kurze Notizen','Gut gespielt!');await click('Notizen speichern');await wait(`window.fixtureCalls.some(c=>c.body&&JSON.parse(c.body).notes==='Gut gespielt!')`);
 // Primary source: a private opponent FIDE link loads named archives automatically.
 await click('Gegner');await click('Vorbereitung');await wait(`document.body.innerText.includes('2 importierte Partien')`);
 assert.equal(await evaluate(`window.fixtureCalls.filter(c=>c.path==='/api/vorbereitung/player').length`),1);
 await wait(`document.body.innerText.includes('Namenszuordnung (nicht verifiziert)')`);
 // The fixture searches by FIDE ID, so the name-only summary cannot be reached here.
 // Unit-check the existing six-language map and the restored tr() call.
 const regionalSource=await readFile(new URL('../src/i18n/regionalCopy.ts',import.meta.url),'utf8');
 const nameKey='Namenszuordnung (nicht verifiziert)';
 const begin=regionalSource.indexOf('  '+JSON.stringify(nameKey)+': {');
 assert.ok(begin>=0,'existing regional copy key');
 const finish=regionalSource.indexOf('\n  },',begin);
 assert.ok(finish>begin,'regional copy entry terminator');
 const nameEntry=JSON.parse('{'+regionalSource.slice(begin,finish+4).trim().replace(/,$/,'')+'}')[nameKey];
 const expectedNameCopy={"de":"Namenszuordnung (nicht verifiziert)","en":"Name match (unverified)","az":"Ad uyğunluğu (təsdiqlənməyib)","tr":"İsim eşleşmesi (doğrulanmadı)","ua":"Збіг імені (не підтверджено)","ru":"Совпадение имени (не подтверждено)"};
 for(const locale of ['de','en','az','tr','ua','ru']){
  assert.equal(nameEntry[locale],expectedNameCopy[locale],'name association safety copy: '+locale);
  assert.equal(nameEntry[locale].includes('Namenszuordnung (nicht verifiziert)'),locale==='de','no German name-match label outside de: '+locale);
 }
 const namedPreparationSource=await readFile(new URL('../src/components/spieler/NamedPreparation.tsx',import.meta.url),'utf8');
 assert.ok(namedPreparationSource.includes(":' · '+tr('Namenszuordnung (nicht verifiziert)')"),'name-only summary uses tr()');

 await checkLocales('.vorbereitung-colors h2',['Mit Weiß','Mit Schwarz']);
 await checkLocales('.vorbereitung-games',['Weiß','Zuordnung über FIDE-ID','Namenszuordnung (nicht verifiziert)']);
 await fill('Farbe','black');await wait(`document.body.innerText.includes('Keine Partien für diese Filter')`);await checkLocales('.preparation-results-panel [role=status]',['Keine Partien für diese Filter']);await fill('Farbe','all');
 await fill('Eröffnung oder Variante','A05');await wait(`document.body.innerText.includes('2 passende Partien')`);await fill('Eröffnung oder Variante','Najdorf');await wait(`document.body.innerText.includes('Keine Partien in dieser Variante')`);await checkLocales('.preparation-results-panel [role=status]',['Keine Partien in dieser Variante']);await fill('Eröffnung oder Variante','');
 await fill('Züge (SAN','1.Sf3 d5 2.g3 Sf6');await click('Züge suchen');await wait(`document.body.innerText.includes('2 Partien erreichten diese Stellung')&&[...document.querySelectorAll('button')].some(b=>b.textContent==='Bg2')`);
 await click('Bg2');await wait(`document.querySelector('[aria-label="g2 wB"]')`);await wait(`document.body.innerText.includes('2 Partien erreichten diese Stellung')`);
 await click('Stellung aufstellen');await fill('FEN','8/8/8/8/8/8/8/8 w - - 0 1');await click('Stellung suchen');await wait(`document.body.innerText.includes('Ungültige Stellung')`);
 await fill('FEN','rnbqkb1r/ppp1pppp/5n2/3p4/8/5NP1/PPPPPP1P/RNBQKB1R w KQkq - 0 3');await click('Stellung suchen');await wait(`!document.body.innerText.includes('Ungültige Stellung')&&document.body.innerText.includes('2 Partien erreichten diese Stellung')`);
 // Palette and touch-sized board buttons support free setup and ordinary moves.
 await click('Brett leeren');await evaluate(`document.querySelector('[aria-label="wK"]').click()`);await evaluate(`document.querySelector('[aria-label^="e1 "]').click()`);await evaluate(`document.querySelector('[aria-label="bK"]').click()`);await evaluate(`document.querySelector('[aria-label^="e8 "]').click()`);await click('Stellung suchen');await wait(`document.body.innerText.includes('0 Partien erreichten diese Stellung')`);
 await click('Grundstellung');await click('Züge spielen');await evaluate(`document.querySelector('[aria-label^="g1 "]').click()`);await evaluate(`document.querySelector('[aria-label^="f3 "]').click()`);await wait(`document.querySelector('[aria-label="f3 wN"]')`);
 await click('Stellung aufstellen');await fill('FEN','4k3/P7/8/8/8/8/8/4K3 w - - 0 1');await click('Stellung suchen');await click('Züge spielen');await evaluate(`document.querySelector('[aria-label^="a7 "]').click()`);await evaluate(`document.querySelector('[aria-label^="a8 "]').click()`);await click('Springer');await wait(`document.querySelector('[aria-label="a8 wN"]')`);await click('Grundstellung');

 await fill('Züge (SAN','1.Sf3 d5 2.g3 Sf6');await click('Züge suchen');await wait(`document.body.innerText.includes('2 Partien erreichten diese Stellung')`);
 for(const width of [390,1280]){await cdp('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width===390});await pause();assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'));}
 await click('In ChessAZ analysieren');await wait(`document.getElementById('analysis-landed')`);assert.equal(await evaluate('window.fixtureAnalysisPly()'),4);assert.equal((await evaluate('window.fixtureAnalysis()')).length,6);
 await evaluate(`window.fixtureNavigate('/')`);await wait(`document.querySelector('[role="tablist"]')`);await click('Gegner');await click('Lichess-Konto vorbereiten');
 const username=".vorbereitung-secondary form input";
 await wait(`document.querySelector('${username}')?.value==='target_user'`);
 await click('Partien laden');await wait(`document.querySelector('.vorbereitung-secondary')?.innerText.includes('Najdorf')`);
 await checkLocales('.vorbereitung-secondary .vorbereitung-colors h2',['Mit Weiß','Mit Schwarz']);
 const checkIsolation=async source=>{
  const assertEmpty=async stage=>{
   await wait(`document.querySelector('.vorbereitung-page.section-page .vorbereitung-secondary form input')`);
   const state=await evaluate(`(()=>{
    const page=document.querySelector('.vorbereitung-page.section-page');
    return {inputs:[...page.querySelectorAll('input')].map(el=>el.value),
      games:!!page.querySelector('.vorbereitung-games,.vorbereitung-colors,.preparation-results-panel'),
      old:/Najdorf|target_user|Guest player|13404431|2 importierte Partien/.test(page.textContent)};
   })()`);
   assert.deepEqual(state,{inputs:['','',''],games:false,old:false},source+' '+stage+' '+JSON.stringify(state));
  };
  await evaluate("window.oldPreparation=document.querySelector('.vorbereitung-page.section-page');window.changeSession('member-test-only')");
  await wait(`!window.oldPreparation.isConnected&&!document.querySelector('.vorbereitung-games')`);
  await assertEmpty('session change');
  await evaluate("window.fixtureNavigate('/game')");await wait(`document.getElementById('analysis-landed')`);
  await evaluate('history.back()');await assertEmpty('browser Back');
  await evaluate("window.changeSession('captain-test-only')");await pause();
  console.log('PASS isolation',source);
 };
 await checkIsolation('Lichess');
 await evaluate("window.fixtureNavigate('/')");await wait(`document.querySelector('[role="tablist"]')`);
 await click('Gegner');await click('Vorbereitung');await wait(`document.body.innerText.includes('2 importierte Partien')`);
 assert.deepEqual(await evaluate(`[...document.querySelectorAll('.named-preparation form input')].map(el=>el.value)`),['Guest player','13404431','']);
 await checkIsolation('player name and FIDE ID');
 await evaluate("document.querySelector('.vorbereitung-secondary-source summary').click()");
 await fill('Lichess-Benutzername','target_user');await click('Partien laden');await wait(`document.querySelector('.vorbereitung-secondary')?.innerText.includes('Najdorf')`);
 // Scope secondary filters so their values cannot leak into the primary search.
 const fillSecondary=(value)=>evaluate(`(()=>{const el=document.querySelector('.vorbereitung-secondary input[placeholder="Najdorf oder B90"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}));})()`);
 await fillSecondary('Najdorf');await wait(`document.querySelector('.vorbereitung-secondary').innerText.includes('1 passende Partien')`);await fillSecondary('B90');await wait(`document.querySelector('.vorbereitung-secondary').innerText.includes('1 passende Partien')`);
 await fillSecondary('B99');await wait(`document.querySelector('.vorbereitung-secondary').innerText.includes('Keine Partien in dieser Variante')`);await fillSecondary('B90');await click('In ChessAZ analysieren');await wait(`document.getElementById('analysis-landed')`);assert.deepEqual(await evaluate('window.fixtureAnalysis()'),['e4','c5','Nf3','d6']);
 await evaluate(`window.fixtureNavigate('/')`);await wait(`document.querySelector('[role="tablist"]')`);
 // Same components at both viewport sizes: no horizontal overflow.
 for(const width of [390,1280]){await cdp('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width===390});await pause();assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'));}
 await click('Nach der Runde');await fill('Ergebnis','');await wait(`window.fixtureCalls.some(c=>c.body&&JSON.parse(c.body).result===null)`);
 // Team permissions can render before the match and its tabs finish loading.
 const memberRoundReady = `document.querySelector('.spieltag-role')?.textContent.includes('Nur für bestätigte Mannschaftsmitglieder')
  && document.getElementById('spieltag-tab-round')`;
 await evaluate(`window.changeSession('member-test-only')`);
 await wait(memberRoundReady);
 await click('Nach der Runde');await checkLocales('.spieltag-boards span',['Noch offen']);
 await evaluate(`window.changeSession('captain-test-only')`);await wait(`document.querySelector('[role="tablist"]')`);await click('Nach der Runde');await fill('Ergebnis','not_played');await wait(`window.fixtureCalls.some(c=>c.body&&JSON.parse(c.body).result==='not_played')`);
 await evaluate(`window.changeSession('member-test-only')`);
 await wait(memberRoundReady);
 await click('Nach der Runde');await wait(`document.body.innerText.includes('Gut gespielt!')`);await checkLocales('.spieltag-role',['Nur für bestätigte Mannschaftsmitglieder.']);await checkLocales('.spieltag-boards span',['Nicht gespielt']);assert.equal(await evaluate('document.querySelectorAll(".spieltag-form").length'),0);assert.equal(await evaluate(`document.body.innerText.includes('Brett hinzufügen')`),false);
 await evaluate(`window.changeSession('captain-test-only')`);await wait(`document.querySelector('[role="tablist"]')`);await click('Gegner');await evaluate('window.delayCard=true');await click('Spielerkarte · 13404431');await wait('typeof window.releaseCard==="function"');await evaluate(`window.changeSession('outsider-test-only');window.releaseCard()`);await wait(`document.body.innerText.includes('noch keiner Mannschaft zugeordnet')`);assert.equal(await evaluate(`document.body.innerText.includes('Guest player')||document.body.innerText.includes('Fixture FIDE Player')`),false);
 await evaluate('window.changeSession(null)');await wait(`document.body.innerText.includes('Bitte zuerst anmelden')`);assert.equal(exceptions.length,0,exceptions.join('\n'));
 console.log('PASS Spieltag/Vorbereitung browser: captain schedule/lineup/opponents/card/results/notes, primary FIDE/name fallback, German moves/transpositions, next moves, FEN/setup/palette/illegal position, matched-ply analysis, secondary nickname/name/ECO/empty, member read-only, 390/1280 widths, identity changes and stale-card cleanup');
 await checkTournamentAuth({cdp,evaluate,wait,click});
 assert.equal(exceptions.length,0,exceptions.join('\n'));
 console.log('PASS tournament invite browser: password sign-in, signup confirmation, email-link sign-in, invitation redemption and foreign return rejection');
 await checkOnlineTeamTournaments({cdp,evaluate,wait,click});
 assert.equal(exceptions.length,0,exceptions.join('\n'));
 console.log('PASS Bochum Cup browser: online card, banner and staff states in six locales at 390/1366px, ready and game routing, both flag paths, 390px by six languages and 15 themes, dated and undated schedule/my-board, roster revision and idempotent manual/AI create');
 await checkIndividualTournament({cdp,evaluate,wait,click});
 assert.equal(exceptions.length,0,exceptions.join('\n'));
 console.log('PASS individual tournament browser: six locales, mobile/desktop, standings, colors, organizer-only result entry and final score');
 await checkIndividualLaunchLayout({cdp,evaluate,wait});
 assert.equal(exceptions.length,0,exceptions.join('\n'));
 console.log('PASS Spieltag launch: six locales, guest/member, measured viewport geometry and mobile switch');

}finally{
 try{ws?.close();}catch{}chrome?.kill('SIGKILL');await server.close();if(profile)await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100});clearTimeout(deadline);
}
