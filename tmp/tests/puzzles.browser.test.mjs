import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { chromium } from '../../server/node_modules/playwright/index.mjs';
import { Chess } from 'chess.js';

const entry = `
import '@fontsource/inter/400.css';import '@fontsource/inter/600.css';import '@fontsource/inter/700.css';
import '/src/index.css';import React from 'react';import{createRoot}from'react-dom/client';
import App from '/src/App.tsx';
let lang=new URLSearchParams(location.search).get('lang');
if(lang)localStorage.setItem('app-language',lang);
createRoot(document.getElementById('root')).render(<App/>);
`;
const loaders = `
import React from 'react';
const placeholder=()=>Promise.resolve({default:()=>React.createElement('main',{'data-fixture-home':''},'Fixture home')});
export const routeLoaders=Object.fromEntries(['home','play','game','chat','worldChat','profile','settings','updatePassword','regionNw','clubsNrw','spieltag','spieler','vorbereitung'].map(k=>[k,placeholder]));
export const prefetchRoute=()=>{};export const scheduleNavigationPreload=()=>()=>{};
`;
function isolatedFixture(baseline) {
  const sources = baseline ? new Map(['App.tsx','components/Layout.tsx','translations.ts'].map(p=>[p,execFileSync('git',['show','1f81003ac97b9931698f7110eb8b3b84e8f1771f:tmp/src/'+p],{encoding:'utf8'})])) : new Map();
  return {name:'puzzle-browser-fixture',enforce:'pre',resolveId(id){
    if(id==='/__puzzle_fixture.tsx')return id;
    if(/(?:^|\/)context\/AuthContext(?:\.tsx)?$/.test(id))return '\0puzzle-auth';
    if(/(?:^|\/)context\/SocketContext(?:\.tsx)?$/.test(id))return '\0puzzle-socket';
    if(/(?:^|\/)routeLoaders(?:\.ts)?$/.test(id))return '\0puzzle-loaders';
  },load(id){
    for(const [path,source] of sources)if(id.endsWith('/src/'+path))return source;
    if(id==='/__puzzle_fixture.tsx')return entry;
    if(id==='\0puzzle-auth')return 'export function AuthProvider({children}){return children}export function useAuth(){return {user:null,session:null,isLoading:false}}';
    if(id==='\0puzzle-socket')return 'export function SocketProvider({children}){return children}export function useSocket(){return {socket:null,isConnected:false}}';
    if(id==='\0puzzle-loaders')return loaders;
  },configureServer(server){
    server.middlewares.use(async(req,res,next)=>{
      if(!/^\/(?:home|puzzles|game)?(?:\?|$)/.test(req.url))return next();
      res.setHeader('content-type','text/html');
      res.end(await server.transformIndexHtml('/puzzle-fixture','<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0"><div id="root"></div><script type="module" src="/__puzzle_fixture.tsx"></script></body></html>'));
    });
  }};
}
async function serverFor(flag,baseline=false) {
  const server=await createServer({configFile:false,plugins:[isolatedFixture(baseline),react()],server:{host:'127.0.0.1',port:0,hmr:false,fs:{strict:false}},
    cacheDir:'node_modules/.vite-puzzles-'+flag+(baseline?'-baseline':''),
    optimizeDeps:{noDiscovery:true,include:['react','react-dom/client','react-router-dom','lucide-react','chess.js']},
    define:Object.fromEntries(Object.entries({VITE_PUZZLES:flag,VITE_SURFACES_D:'true',VITE_WORLD_CHAT_ENABLED:'true',VITE_CLUBS_NRW_ENABLED:'true',VITE_SPIELTAG_ENABLED:'true'}).map(([k,v])=>['import.meta.env.'+k,JSON.stringify(v)]))});
  await server.listen();return server;
}
const loadPool=level=>JSON.parse(readFileSync(new URL('../src/puzzles/data/'+level+'.json',import.meta.url),'utf8'));
const getPosition=board=>Object.fromEntries(board.board().flat().filter(Boolean).map(p=>[p.square,p.color+p.type.toUpperCase()]).sort(([a],[b])=>a.localeCompare(b)));
const uci=(board,m)=>board.move({from:m.slice(0,2),to:m.slice(2,4),...(m.length===5?{promotion:m[4]}:{})});

test('actual App route: desktop puzzles, fit, clicks, review and disabled/mobile isolation', {timeout:180000}, async t=>{
  const executablePath=process.env.CHROME_BIN||['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);
  assert.ok(executablePath,'Chromium required');
  const on=await serverFor('true'),off=await serverFor('false'),baseline=await serverFor('false',true);
  const browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage',...JSON.parse(process.env.CHROME_ARGS||'[]')]});
  t.after(async()=>{await browser.close();await on.close();await off.close();await baseline.close();});
  const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:"reduce"});
  await context.route(/^https?:\/\/(?!127\.0\.0\.1:|localhost:)/,route=>route.abort());
  const page=await context.newPage();const errors=[],requests=[];
  page.on('pageerror',e=>errors.push(String(e)));page.on('request',req=>requests.push(req.url()));
  const screen=()=>page.locator('[data-puzzles-screen]');
  const start=()=>page.locator('[data-puzzle-start]');
  const capture=async name=>{if(process.env.PUZZLES_CAPTURE){await mkdir(process.env.PUZZLES_CAPTURE,{recursive:true});await page.screenshot({path:join(process.env.PUZZLES_CAPTURE,name+'.png')});}};
  const open=async(server,path,lang,width,height)=>{
    requests.length=0;await page.setViewportSize({width,height});await page.goto(server.resolvedUrls.local[0]+path+'?lang='+lang);};
  const fit=async()=>{
    const result=await page.evaluate(()=>{
      const e=s=>document.querySelector(s),box=s=>{const r=e(s).getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height}};
      const panel=e('[data-puzzle-panel]'),route=e('[data-route-scroll]');
      return {viewport:[innerWidth,innerHeight],board:box('[data-play-grid]'),controls:box('[data-puzzle-moves]'),panel:box('[data-puzzle-panel]'),panelScroll:panel.scrollHeight-panel.clientHeight,routeScroll:route.scrollHeight-route.clientHeight,docScroll:document.documentElement.scrollWidth-innerWidth};
    });
    for(const key of ['board','controls','panel']){
      const r=result[key];assert.ok(r.x>=0&&r.y>=0&&r.right<=result.viewport[0]+1&&r.bottom<=result.viewport[1]+1,key+' clipped '+JSON.stringify(result));
    }
    assert.ok(Math.abs(result.board.width-result.board.height)<=1.5,'not square');
    assert.ok(result.panelScroll<=2&&result.routeScroll<=2&&result.docScroll<=1,'scroll needed '+JSON.stringify(result));
    return result;
  };
  for(const [width,height] of [[1024,600],[1280,650],[1366,768],[1440,900]])for(const lang of ['de','en','az','tr','ua','ru']){
    await t.test(`fit ${width}×${height} ${lang}: board, controls, full right panel`,async()=>{
      await open(on,'home',lang,width,height);await page.locator('[data-fixture-home]').waitFor();
      const links=await page.locator('aside nav a').evaluateAll(a=>a.map(x=>x.getAttribute('href')));
      assert.equal(links.indexOf('/puzzles'),links.indexOf('/game')+1);assert.equal(links.indexOf('/chat'),links.indexOf('/puzzles')+1);
      await page.locator('aside nav a[href="/puzzles"]').click();await screen().waitFor();
      assert.equal(await page.locator('[data-play-grid] > div[data-square]').count(),64);
      assert.equal(await page.locator('[data-puzzle-moves] button').count(),4);
      assert.equal(await page.locator('[data-puzzle-panel] [data-theme]').count(),10);
      await fit();
      assert.ok(!requests.some(url=>/\/data\/(beginner|medium|professional)\.json/.test(url)),'catalog must be lazy');
      if(lang==='ru'&&width===1280)await capture('1280x650-ready-ru');
      if(lang==='ru'&&width===1440)await capture('1440-ready-ru');
    });
  }
  await t.test('real moves, rejected move, hint, opponent response, navigation, finish and exact repeat',async()=>{
    await open(on,'puzzles','ru',1440,900);await screen().waitFor();
    await page.locator('[data-level="medium"]').click();await page.locator('[data-theme="fork"]').click();
    await page.evaluate(()=>{window.fixtureRandom=Math.random;Math.random=()=>0;});
    await start().click();await page.locator('[data-puzzle-id]').waitFor();await fit();
    const saved=await page.evaluate(()=>{Math.random=window.fixtureRandom;return JSON.parse(localStorage.getItem('chessaz.puzzles.v1.lastSeries'));});
    assert.equal(saved.level,'medium');assert.equal(saved.theme,'fork');assert.equal(new Set(saved.ids).size,20);
    const pool=loadPool('medium');assert.ok(saved.ids.every(id=>pool.byTheme.fork.includes(id)));
    const [fen,solution]=pool.rows[saved.ids[0]],line=solution.split(' '),game=new Chess(fen);uci(game,line[0]);
    const assertPosition=async board=>{
      const expected=JSON.stringify(getPosition(board));
      await page.waitForFunction(expected=>{
        const entries=[...document.querySelectorAll('[data-puzzle-board] [data-piece-square]')].map(e=>[e.dataset.pieceSquare,e.querySelector('img')?.alt]).sort(([a],[b])=>a.localeCompare(b));
        return JSON.stringify(Object.fromEntries(entries))===expected;
      },expected);
    };
    const clickSquare=async sq=>{
      const r=await page.locator('[data-play-grid] > div[data-square="'+sq+'"]').boundingBox();
      await page.mouse.click(r.x+r.width/2,r.y+r.height/2);
    };
    const move=async m=>{
      await clickSquare(m.slice(0,2));await clickSquare(m.slice(2,4));
      if(m.length===5){const color=game.turn();await page.locator('button').filter({has:page.locator('img[alt="'+color+m[4].toUpperCase()+'"]')}).click();}
    };
    await assertPosition(game);
    const wrong=game.moves({verbose:true}).find(m=>m.lan!==line[1]&&!m.promotion);
    assert.ok(wrong,'selected position has a wrong legal move');
    await move(wrong.lan);await page.locator('[data-tone="wrong"]').waitFor();await assertPosition(game);
    await page.locator('[data-puzzle-hint]').click();
    const hinted=page.locator('[data-square="'+line[1].slice(0,2)+'"] [data-plan-highlight]');await hinted.waitFor();
    assert.equal(await page.locator('[data-puzzle-moves] button:enabled').count(),0);
    for(let i=1;i<line.length;i+=2){
      await move(line[i]);uci(game,line[i]);if(i+1<line.length)uci(game,line[i+1]);
      await assertPosition(game);
    }
    await page.locator('[data-puzzle-next]:enabled').waitFor();
    assert.equal(await page.locator('[data-puzzle-today]').textContent(),'1');
    assert.equal(await page.locator('[data-puzzle-progress]').textContent(),'1 / 20');
    await capture('1440-solved-ru');
    const before=new Chess(fen);uci(before,line[0]);
    await page.locator('[data-puzzle-moves] button').first().click();await assertPosition(before);
    await page.locator('[data-puzzle-moves] button').last().click();await assertPosition(game);
    await page.locator('[data-puzzle-next]').click();
    for(let i=1;i<20;i++){
      await page.locator('[data-puzzle-reveal]:enabled').click();
      await page.locator('[data-puzzle-next]:enabled').click();
    }
    await page.locator('[data-puzzle-repeat]').waitFor();
    assert.equal(await page.locator('[data-puzzle-progress]').textContent(),'20 / 20');
    assert.equal(await page.locator('[data-puzzle-today]').textContent(),'1','shown solutions do not count as solved');
    await capture('1440-complete-ru');
    await page.locator('[data-puzzle-repeat]').click();await page.locator('[data-puzzle-id]').waitFor();
    const repeated=await page.evaluate(()=>JSON.parse(localStorage.getItem('chessaz.puzzles.v1.lastSeries')));
    assert.deepEqual(repeated.ids,saved.ids);
    await start().click();await page.waitForFunction(ids=>JSON.parse(localStorage.getItem('chessaz.puzzles.v1.lastSeries')).ids.every(id=>!ids.includes(id)),saved.ids);
    await open(on,'puzzles','ru',1366,650);await screen().waitFor();
    await fit();await page.locator('[data-puzzle-repeat]').waitFor();await page.locator('[data-puzzle-repeat]').click();
    await page.locator('[data-puzzle-id]').waitFor();await fit();await capture('1366x650-active-ru');
  });
  await t.test('83oXW alternative Rf8 mate solves, counts once and reviews the actual moves',async()=>{
    await open(on,'puzzles','ru',1440,900);await screen().waitFor();
    const pool=loadPool('beginner'),id='83oXW';
    assert.ok(pool.byTheme.mixed.includes(id));
    const series={level:'beginner',theme:'mixed',ids:[id,...pool.byTheme.mixed.filter(x=>x!==id).slice(0,19)]};
    await page.evaluate(series=>{
      localStorage.setItem('chessaz.puzzles.v1.lastSeries',JSON.stringify(series));
      localStorage.removeItem('chessaz.puzzles.v1.solvedToday');
    },series);
    await page.reload();await screen().waitFor();
    await page.locator('[data-puzzle-repeat]').click();
    await page.locator('[data-puzzle-id="83oXW"]').waitFor();
    const [fen,line]=pool.rows[id],moves=line.split(' '),game=new Chess(fen);
    uci(game,moves[0]);
    const positions=[getPosition(game)];
    for(const move of ['c1c8','g8f7','c8f8']){uci(game,move);positions.push(getPosition(game));}
    assert.ok(game.isCheckmate());
    const assertPosition=async index=>{
      await page.waitForFunction(expected=>{
        const entries=[...document.querySelectorAll('[data-puzzle-board] [data-piece-square]')].map(e=>[e.dataset.pieceSquare,e.querySelector('img')?.alt]).sort(([a],[b])=>a.localeCompare(b));
        return JSON.stringify(Object.fromEntries(entries))===expected;
      },JSON.stringify(positions[index]));
    };
    const clickSquare=async sq=>{
      const r=await page.locator('[data-play-grid] > div[data-square="'+sq+'"]').boundingBox();
      await page.mouse.click(r.x+r.width/2,r.y+r.height/2);
    };
    const nav=page.locator('[data-puzzle-moves] button');
    await assertPosition(0);
    await clickSquare('c1');await clickSquare('c8');await assertPosition(2);
    assert.equal(await page.locator('[data-puzzle-today]').textContent(),'0');
    await clickSquare('c8');await clickSquare('f8');
    await assertPosition(3);
    await page.locator('[data-puzzle-next]:enabled').waitFor();
    await page.getByText('Задача решена!',{exact:true}).waitFor();
    assert.equal(await page.locator('[data-puzzle-today]').textContent(),'1');
    assert.equal(await page.locator('[data-puzzle-progress]').textContent(),'1 / 20');
    assert.equal(await page.locator('[data-puzzle-reveal]').isDisabled(),true);
    // Wait beyond the 220ms opponent-reply delay, then verify the board still
    // displays the mate. Review must follow the actual rook move.
    await page.waitForTimeout(300);
    await assertPosition(3);
    await nav.nth(1).click();await assertPosition(2);
    await nav.nth(1).click();await assertPosition(1);
    await nav.nth(0).click();await assertPosition(0);
    await nav.nth(2).click();await assertPosition(1);
    await nav.nth(3).click();await assertPosition(3);
    assert.equal(await page.locator('[data-puzzle-today]').textContent(),'1');
    assert.equal(await page.locator('[data-puzzle-progress]').textContent(),'1 / 20');
    await page.locator('[data-puzzle-next]').click();
    await page.locator('[data-puzzle-id="'+series.ids[1]+'"]').waitFor();
    assert.equal(await page.locator('[data-puzzle-today]').textContent(),'1');
  });
  // Panel and board start level, the panel ends level with the move buttons, and the buttons stay off the window edge.
  const levelWithBoard=async label=>{
    const r=await fit();
    const [board,panel]=await page.evaluate(()=>['[data-puzzle-board]','[data-puzzle-panel]'].map(s=>{const b=document.querySelector(s).getBoundingClientRect();return {top:b.top,height:b.height,left:b.left,right:b.right};}));
    assert.ok(Math.abs(board.top-panel.top)<=1.5&&Math.abs(r.controls.bottom-panel.top-panel.height)<=1.5,label+' panel is not level with board and move buttons '+JSON.stringify({board,panel,controls:r.controls}));
    assert.ok(panel.left-board.right>=8&&panel.left-board.right<=20,label+' panel is too far from the board');
    assert.ok(r.controls.y-(board.top+board.height)<=10,label+' move buttons are too far from the board');
    assert.ok(r.viewport[1]-r.controls.bottom>=45,label+' move buttons are too close to the window edge');
    assert.equal(await page.locator('[data-puzzle-panel] button').evaluateAll(all=>all.every(b=>b.scrollWidth<=b.clientWidth+1)),true,label+' button text is cut');
    assert.equal(await start().count(),1,label+' one start button');
  };
  for(const [width,height] of [[1024,600],[1280,650],[1366,768],[1440,900],[1536,737]])await t.test(`panel level with the board ${width}×${height}, six languages, before, during and after a puzzle`,async()=>{
    for(const lang of ['de','en','az','tr','ua','ru']){
      const actions=page.locator('[data-puzzle-hint],[data-puzzle-reveal],[data-puzzle-next]'),turn=page.locator('[data-puzzle-turn]');
      await open(on,'puzzles',lang,width,height);await screen().waitFor();
      await page.evaluate(()=>localStorage.removeItem('chessaz.puzzles.v1.lastSeries'));await page.reload();await screen().waitFor();
      await levelWithBoard(lang+' ready');assert.equal(await actions.count(),0);assert.equal(await turn.innerText(),'');
      await start().click();await page.locator('[data-puzzle-id]').waitFor();
      await levelWithBoard(lang+' active');assert.equal(await actions.count(),3);assert.notEqual(await turn.innerText(),'');
      if(lang==='ru'&&width===1536)await capture('1536x737-active-ru');
      await page.locator('[data-puzzle-reveal]').click();
      await levelWithBoard(lang+' solution');assert.equal(await turn.innerText(),'');
      await page.reload();await page.locator('[data-puzzle-repeat]').waitFor();await levelWithBoard(lang+' repeat');
      if(lang==='ru'&&width===1536)await capture('1536x737-ready-ru');
    }
  });
  await t.test('left menu: the puzzles label is in line with its neighbour and inside its button in six languages',async()=>{
    for(const lang of ['de','en','az','tr','ua','ru']){
      await open(on,'puzzles',lang,1536,737);await screen().waitFor();
      const m=await page.evaluate(()=>{const a=document.querySelector('aside nav a[href="/puzzles"]'),b=a.getBoundingClientRect(),r=document.createRange();r.selectNodeContents(a.querySelector('.site-nav-label'));const l=r.getBoundingClientRect(),i=a.querySelector('svg').getBoundingClientRect();r.selectNodeContents(document.querySelector('aside nav a[href="/game"] .site-nav-label'));return {right:b.right-l.right,gap:l.left-i.right,shift:l.left-r.getBoundingClientRect().left};});
      assert.ok(m.gap>=8&&m.right>=16&&Math.abs(m.shift)<=1,lang+' '+JSON.stringify(m));
    }
  });
  await t.test('left menu: every entry is visible without scrolling and Settings stays off the window edge',async()=>{
    for(const [width,height] of [[1280,650],[1366,768],[1440,900],[1536,737]])for(const lang of ['de','ru']){
      await open(on,'puzzles',lang,width,height);await screen().waitFor();
      const m=await page.evaluate(()=>{const a=document.querySelector('aside'),nav=a.querySelector('nav'),box=nav.parentElement,links=[...nav.querySelectorAll('a')].map(e=>e.getBoundingClientRect());return {count:links.length,last:links.at(-1).bottom,end:box.getBoundingClientRect().bottom,scroll:box.scrollHeight-box.clientHeight,smallest:Math.min(...links.map(l=>l.height)),settings:innerHeight-a.querySelector('a[href="/settings"]').getBoundingClientRect().bottom,overflow:getComputedStyle(box).overflowY};});
      assert.ok(m.last<=m.end&&m.scroll<=1&&m.smallest>=40&&m.settings>=24&&m.overflow==='auto',width+'x'+height+lang+JSON.stringify(m));
    }
    assert.equal(await page.locator('[data-puzzle-panel] a').count(),0,'no source line in the panel');
  });
  await t.test('the lamp follows the side to move and goes out when the puzzle is solved',async()=>{
    await open(on,'puzzles','ru',1440,900);await screen().waitFor();
    const pool=loadPool('beginner'),id='83oXW';
    await page.evaluate(series=>localStorage.setItem('chessaz.puzzles.v1.lastSeries',JSON.stringify(series)),
      {level:'beginner',theme:'mixed',ids:[id,...pool.byTheme.mixed.filter(x=>x!==id).slice(0,19)]});
    await page.reload();await screen().waitFor();await page.locator('[data-puzzle-repeat]').click();
    await page.locator('[data-puzzle-id="83oXW"]').waitFor();
    const turn=page.locator('[data-puzzle-turn]');
    assert.equal(await turn.getAttribute('data-puzzle-turn'),'w');assert.equal(await turn.innerText(),'Ход белых');
    await page.evaluate(()=>{const e=document.querySelector('[data-puzzle-turn]');window.turns=[];new MutationObserver(()=>window.turns.push(e.dataset.puzzleTurn+':'+e.innerText)).observe(e,{attributes:true,attributeFilter:['data-puzzle-turn']});});
    const clickSquare=async sq=>{const r=await page.locator('[data-play-grid] > div[data-square="'+sq+'"]').boundingBox();await page.mouse.click(r.x+r.width/2,r.y+r.height/2);};
    await clickSquare('c1');await clickSquare('c8');
    await page.waitForFunction(()=>window.turns.length===2);
    assert.deepEqual(await page.evaluate(()=>window.turns),['b:Ход чёрных','w:Ход белых']);
    await clickSquare('g5');await clickSquare('f6');await page.locator('[data-puzzle-next]:enabled').waitFor();
    assert.equal(await turn.getAttribute('data-puzzle-turn'),'');assert.equal(await turn.innerText(),'');
  });
  await t.test('switch level and theme, failed local catalog retry; active board and panel fit 1024×600',async()=>{
    await open(on,'puzzles','ru',1024,600);await screen().waitFor();
    await page.locator('[data-level="professional"]').click();await page.locator('[data-theme="mate1"]').click();
    const failed='**/src/puzzles/data/professional.json';
    await page.route(failed,route=>route.abort());
    await start().click();await page.getByRole('alert').waitFor();
    await page.unroute(failed);
    await start().click();await page.locator('[data-puzzle-id]').waitFor();await fit();
    const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('chessaz.puzzles.v1.lastSeries')));
    assert.equal(saved.level,'professional');assert.equal(saved.theme,'mate1');
    assert.ok(saved.ids.every(id=>loadPool('professional').byTheme.mate1.includes(id)));
    await capture('1024x600-active-ru');
  });
  await t.test('flag disabled and mobile/tablet never render or fetch puzzle route; original navigation markup unchanged',async()=>{
    const nav=()=>page.locator('aside nav').innerHTML();
    for(const [width,height] of [[390,844],[900,700],[1440,900]]){
      await open(baseline,'home','en',width,height);await page.locator('[data-fixture-home]').waitFor();const before=await nav();
      await open(off,'home','en',width,height);await page.locator('[data-fixture-home]').waitFor();assert.equal(await nav(),before);
      await open(off,'puzzles','en',width,height);await page.waitForURL(/\/home$/);await page.locator('[data-fixture-home]').waitFor();
      assert.equal(await screen().count(),0);assert.ok(!requests.some(url=>/PuzzlesScreen|\/puzzles\/data\//.test(url)));
      if(width<1024){
        await open(on,'home','en',width,height);await page.locator('[data-fixture-home]').waitFor();assert.equal(await nav(),before);
        await open(on,'puzzles','en',width,height);await page.waitForURL(/\/home$/);await page.locator('[data-fixture-home]').waitFor();
        assert.equal(await screen().count(),0);assert.ok(!requests.some(url=>/PuzzlesScreen|\/puzzles\/data\//.test(url)));
      }
    }
  });
  assert.deepEqual(errors,[]);
});
