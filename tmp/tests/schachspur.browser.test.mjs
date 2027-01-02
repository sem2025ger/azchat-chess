import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { chromium } from '../../server/node_modules/playwright/index.mjs';
import { makePlugin } from './schachTreffLayout.browser.mjs';

const fixture=`
import '/src/index.css';
import React from 'react';import{createRoot}from'react-dom/client';
import{BrowserRouter,Routes,Route}from'react-router-dom';
import{LanguageProvider}from'/src/context/LanguageContext.tsx';
import{ThemeProvider}from'/src/context/ThemeContext.tsx';
import Chat from'/src/screens/SchachTreffDesktop.tsx';
import World from'/src/screens/WorldChatScreen.tsx';
import Profile from'/src/screens/ProfileScreen.tsx';
import{ClubUnreadProvider}from'/src/components/schachTreff/unread.tsx';
localStorage.setItem('app-language',new URLSearchParams(location.search).get('lang')||'de');
createRoot(document.getElementById('root')).render(<LanguageProvider><ThemeProvider><ClubUnreadProvider userId="11111111-1111-4111-8111-111111111111"><BrowserRouter><Routes><Route path="/chat" element={<Chat/>}/><Route path="/world-chat" element={<World/>}/><Route path="/profile" element={<Profile/>}/><Route path="/game" element={<div data-analysis-route>Analysis target</div>}/></Routes></BrowserRouter></ClubUnreadProvider></ThemeProvider></LanguageProvider>);
`;
const mock=`
    if(name.startsWith('schachspur_')){
      window.archiveCalls=(window.archiveCalls||0)+1;
      const scenario=new URLSearchParams(location.search).get('state')||'ok';
      const state=scenario==='hidden'||scenario==='unavailable'?scenario:'ok';
      const rows=Array.from({length:payload.p_before?3:25},(_,i)=>({id:'match-'+(payload.p_before?25+i:i),
        completed_at:new Date(Date.UTC(2026,11,28,12,30-i)).toISOString(),opponent:'Maksim',color:i%2?'w':'b',result:i%2?'1-0':'1/2-1/2',time_control:'3+2'}));
      let data;
      if(name==='schachspur_summary')data={state,name:payload.p_user===uid?'Sofia':'Maksim',visible_only:payload.p_user!==uid,total:28,wins:14,draws:14,losses:0,today:3,opponents:[{id:guest,name:'Maksim',games:3}]};
      if(name==='schachspur_list')data={state,rows:scenario==='empty'?[]:rows,has_more:!payload.p_before};
      if(name==='schachspur_game')data={match_id:payload.p_match,white_id:uid,black_id:guest,white_name:'Sofia',black_name:'Maksim',result:'1-0',time_control:'3+2',pgn:scenario==='nomoves'?null:'1. e4 e5 2. Nf3 Nc6',initial_fen:'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'};
      const error=scenario==='error'&&!window.archiveRetried?{message:'Fixture error'}:null;
      return {abortSignal(){return Promise.resolve({data,error})}};
    }
`;
function plugin(baseline=false){
  const p=makePlugin(null),load=p.load;
  const originalPaths=['screens/SchachTreffDesktop.tsx','screens/ProfileScreen.tsx','components/profile/MobilePlayerPassport.tsx','components/schachTreff/PlayerSummary.tsx','components/schachTreff/v2/Stage2.tsx'];
  const original=baseline?new Map(originalPaths.map(path=>[path,execFileSync('git',['show','6ed24c2a:tmp/src/'+path],{encoding:'utf8'})])):new Map();

  return {...p,load(id){
    for(const [path,source] of original)if(id.endsWith('/src/'+path))return source;
    if(id==='/__room_fixture.tsx')return fixture;
    if(id==='\0room-auth')return `const user={id:'11111111-1111-4111-8111-111111111111',user_metadata:{username:'Sofia'}},profile={username:'Sofia',role:'player',countryCode:'DE'},session={access_token:'fixture'};export function AuthProvider({children}){return children}export function useAuth(){return {user,profile,session,isLoading:false,signOut:async()=>{}}}`;
    const value=load(id);
    return id==='\0room-db'?value.replace("    if(name==='club_player_summary')",mock+"    if(name==='club_player_summary')").replace('limit(){return q},','limit(){return q},or(){return q},'):value;
  },configureServer(server){
    server.middlewares.use(async(req,res,next)=>{
      if(!/^\/(chat|world-chat|profile)(?:\?|$)/.test(req.url))return next();
      res.setHeader('content-type','text/html');
      res.end(await server.transformIndexHtml('/room-fixture','<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0"><div id="root"></div><script type="module" src="/__room_fixture.tsx"></script></body></html>'));
    });
  }};
}
const langs={de:['Meine Partien','Nächste Seite','Zur Liste','Vollbild'],en:['My games','Next page','Back to list','Full screen'],az:['Oyunlarım','Növbəti səhifə','Siyahıya qayıt','Tam ekran'],tr:['Oyunlarım','Sonraki sayfa','Listeye dön','Tam ekran'],ua:['Мої партії','Наступна сторінка','До списку','На весь екран'],ru:['Мои партии','Следующая страница','К списку','На весь экран']};
const historyTitles={de:'Schachhistorie',en:'Chess history',az:'Şahmat tarixçəsi',tr:'Satranç geçmişi',ua:'Шахова історія',ru:'Шахматная история'};
async function serverFor(flag,baseline=false){
  const server=await createServer({configFile:false,plugins:[plugin(baseline),react()],server:{host:'127.0.0.1',port:0,hmr:false,fs:{strict:false}},
    cacheDir:'node_modules/.vite-schachspur-'+flag+(baseline?'-baseline':''),optimizeDeps:{noDiscovery:true,include:['react','react-dom/client','react-router-dom','lucide-react','chess.js']},
    define:Object.fromEntries(Object.entries({VITE_SCHACHSPUR:flag,VITE_SCHACH_TREFF_V2:'true',VITE_WORLD_CHAT_ENABLED:'true',VITE_PROFILE_V2:'true',VITE_SERVER_URL:'http://127.0.0.1:9'}).map(([k,v])=>['import.meta.env.'+k,JSON.stringify(v)]))});
  await server.listen();return server;
}

test('Schachspur desktop entry, same history, replay, focus and flag isolation', { timeout:180000 },async t=>{
  const executablePath=process.env.CHROME_BIN||['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);
  assert.ok(executablePath,'Chromium required');
  const on=await serverFor('true'),off=await serverFor('false'),baseline=await serverFor('false',true);
  const browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage',...JSON.parse(process.env.CHROME_ARGS||'[]')]});
  t.after(async()=>{await browser.close();await on.close();await off.close();await baseline.close();});
  const context=await browser.newContext({viewport:{width:1440,height:900}});
  await context.route(/^https?:\/\/(?!127\.0\.0\.1:|localhost:)/,route=>route.abort());
  const page=await context.newPage();const errors=[],requests=[];page.on('pageerror',e=>errors.push(String(e)));page.on('request',req=>requests.push(req.url()));
  const capture=async name=>{if(process.env.SCHACHSPUR_CAPTURE){await mkdir(process.env.SCHACHSPUR_CAPTURE,{recursive:true});await page.screenshot({path:join(process.env.SCHACHSPUR_CAPTURE,name+'.png')});}};
  const open=async(server,path,lang,width,state='ok')=>{requests.length=0;await page.setViewportSize({width,height:900});await page.goto(server.resolvedUrls.local[0]+path+'?lang='+lang+'&state='+state+'&role=member');};
  const member=()=>page.locator('.st2-member-name').filter({hasText:'Maksim'}).first();
  const history=()=>page.locator('[data-schachspur-history]');
  for(const width of [1024,1366,1440])for(const [lang,labels] of Object.entries(langs)){
    await t.test(`desktop ${width} ${lang}: Schach-Treff and World Chat same archive, own profile`,async()=>{
      for(const path of ['chat','world-chat']){
        await open(on,path,lang,width);await member().waitFor();await member().click();
        await history().locator('tbody tr').first().waitFor();
        assert.equal(await history().locator('tbody tr').count(),25);
        assert.equal(await history().locator('.schachspur-header h2').textContent(),historyTitles[lang]);
        assert.equal(await history().locator('.schachspur-stats dd').first().textContent(),'28');
        assert.equal(await page.locator('.st-player-actions button').count()>0,true);
        const box=await history().boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width);
        if(width===1366&&lang==='de'){
          const dialog=page.locator('dialog.schachspur-dialog[open]').first();
          const toggle=history().locator('.schachspur-window-toggle');
          const start=await dialog.boundingBox();
          await toggle.click();assert.equal(await toggle.getAttribute('aria-pressed'),'true');
          assert.ok((await dialog.boundingBox()).width>start.width+100);
          await toggle.click();assert.equal(await toggle.getAttribute('aria-pressed'),'false');
          assert.equal((await dialog.boundingBox()).width,start.width);
          for(const height of [650,768,900]){
            await page.setViewportSize({width,height});
            const sizes=await dialog.evaluate(d=>{const box=d.getBoundingClientRect(),scroll=d.querySelector('.schachspur-table-scroll'),nav=d.querySelector('.schachspur-pages'),actions=d.querySelector('.st-player-actions');return {overflow:d.scrollHeight-d.clientHeight,scrolls:scroll.scrollHeight>scroll.clientHeight,navFits:nav.getBoundingClientRect().bottom<=box.bottom,actionsFit:!actions||actions.getBoundingClientRect().bottom<=box.bottom};});
            assert.ok(sizes.overflow<=1&&sizes.scrolls&&sizes.navFits&&sizes.actionsFit,JSON.stringify(sizes));
          }
        }
        await page.getByRole('button',{name:labels[1]}).click();await history().locator('[data-match="match-25"]').waitFor();
        assert.equal(await history().locator('tbody tr').count(),3);
        await history().locator('[data-match="match-25"]').click();
        const viewer=page.locator('dialog.st2-viewer[open]');await viewer.locator('.st2-board').waitFor();
        assert.equal(await viewer.locator('.st2-board>span').count(),64);
        await viewer.locator('.st2-viewer-nav button').first().click();
        assert.ok(await viewer.locator('.st2-viewer-nav button').first().isDisabled());
        await viewer.getByRole('button',{name:labels[3]}).click();assert.ok(await viewer.evaluate(el=>el.classList.contains('schachspur-game-full')));
        if(width===1440&&lang==='de'&&path==='chat')await capture('full-screen');
        await viewer.getByRole('button',{name:labels[2]}).click();await viewer.waitFor({state:'detached'});
        assert.equal(await history().locator('tbody tr').count(),3);
        await page.waitForFunction(()=>document.activeElement?.getAttribute('data-match')==='match-25');
        await page.keyboard.press('Escape');await history().waitFor({state:'detached'});
        await page.waitForFunction(()=>document.activeElement?.classList.contains('st2-member-name'));
      }
      await open(on,'profile',lang,width);
      await page.getByRole('button',{name:labels[0],exact:true}).click();await history().locator('tbody tr').first().waitFor();
      if(width===1440&&lang==='de'){const toggle=history().locator('.schachspur-window-toggle');await toggle.click();assert.equal(await toggle.getAttribute('aria-pressed'),'true');await toggle.click();assert.equal(await toggle.getAttribute('aria-pressed'),'false');await capture('window');await history().locator('[data-match="match-0"]').click();await page.locator('dialog.st2-viewer[open] .st2-board').waitFor();await capture('game');}
      await page.keyboard.press('Escape');
    });
  }
  await t.test('hidden, unavailable, empty, retry and analysis handoff',async()=>{
    for(const state of ['hidden','unavailable','empty','error']){
      await open(on,'chat','en',1440,state);await member().click();
      if(state==='hidden'||state==='unavailable'){
        await history().locator('[data-state="'+state+'"]').waitFor();
        assert.equal(await history().locator('.schachspur-stats').count(),0);
        await capture(state);
      }else if(state==='error'){
        await history().getByRole('alert').waitFor();await page.evaluate(()=>window.archiveRetried=true);
        await history().getByRole('button',{name:'Retry'}).click();await history().locator('tbody tr').first().waitFor();
      }else await history().getByText('No games yet',{exact:true}).waitFor();
    }
    await open(on,'chat','en',1440,'nomoves');await member().click();await history().locator('[data-match="match-0"]').click();
    const emptyViewer=page.locator('dialog.st2-viewer[open]');await emptyViewer.locator('.st2-board').waitFor();
    assert.equal(await emptyViewer.locator('.st2-board>span').count(),64);
    assert.ok(await emptyViewer.locator('.st2-viewer-nav button').last().isDisabled());
    await emptyViewer.getByRole('button',{name:'Back to list'}).click();
    await open(on,'chat','en',1440);await member().click();await history().locator('[data-match="match-0"]').click();
    const viewer=page.locator('dialog.st2-viewer[open]');await viewer.locator('.st2-viewer-nav button').first().click();await viewer.locator('.st2-viewer-nav button').nth(2).click();
    await viewer.getByRole('button',{name:'Open in Analysis'}).click();
    await page.locator('[data-analysis-route]').waitFor();
    const session=await page.evaluate(()=>JSON.parse(localStorage.getItem('chess_analysis_session_v1')));
    assert.equal(session.viewMoveIndex,1);assert.deepEqual(session.moves,['e4','e5','Nf3','Nc6']);
  });
  await t.test('flag off and phone do not render history or invoke new RPCs',async()=>{
    await open(baseline,'chat','en',1440);await member().click();await page.locator('.st-player-total').waitFor();
    const legacyDialog=await page.locator('dialog[open]').evaluate(el=>el.outerHTML);
    await open(off,'chat','en',1440);await member().click();await page.locator('.st-player-total').waitFor();
    assert.equal(await history().count(),0);assert.equal(await page.evaluate(()=>window.archiveCalls??0),0);
    assert.ok(!requests.some(url=>url.includes('/schachspur/History.tsx')),'flag-off chat must not load the archive module');
    assert.equal(await page.locator('dialog[open]').evaluate(el=>el.outerHTML),legacyDialog);
    await open(baseline,'profile','en',1440);await page.locator('[data-profile-v2]').waitFor();
    const legacyProfile=await page.locator('[data-profile-v2]').evaluate(el=>el.outerHTML);
    await open(off,'profile','en',1440);await page.locator('[data-profile-v2]').waitFor();assert.equal(await page.getByRole('button',{name:'My games',exact:true}).count(),0);
    assert.equal(await page.locator('[data-profile-v2]').evaluate(el=>el.outerHTML),legacyProfile);
    assert.ok(!requests.some(url=>url.includes('/schachspur/History.tsx')),'flag-off profile must not load the archive module');
    await open(on,'profile','en',390);await page.locator('[data-profile-v2]').waitFor();assert.equal(await page.getByRole('button',{name:'My games',exact:true}).count(),0);
  });
  assert.deepEqual(errors,[]);
});
