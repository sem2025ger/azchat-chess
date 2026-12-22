import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { chromium } from '../../server/node_modules/playwright/index.mjs';

const user='profile-surface-fixture';
const games=['1-0','1/2-1/2','0-1'].map((result,i)=>({white_id:user,black_id:'opponent',result,white_profile:{username:'Fixture Player'},black_profile:{username:'Opponent '+i},created_at:new Date(Date.UTC(2026,11,8-i,12)).toISOString(),time_control:'10+0'}));
const auth=`export function useAuth(){return {user:{id:${JSON.stringify(user)}},profile:{username:'Fixture Player',role:'player',countryCode:'DE',ratingBlitz:1200,ratingRapid:1300,ratingBullet:1100,createdAt:'2025-01-01'},session:{access_token:'fixture-only',user:{id:${JSON.stringify(user)}}},isLoading:false,signOut:async()=>{}}}`;
const db=`export const supabase={from(table){const q={select(){return q},eq(){return q},or(){return q},order(){return q},limit(){return q},maybeSingle(){return Promise.resolve({data:{rating_blitz:1200,rating_rapid:1300,rating_bullet:1100},error:null})},then(ok,err){return Promise.resolve({data:table==='matches'?${JSON.stringify(games)}:[],error:null}).then(ok,err)}};return q}}`;
const page=`import '/src/index.css';
import React from 'react';import{createRoot}from'react-dom/client';import{MemoryRouter,Routes,Route}from'react-router-dom';
import{ThemeProvider}from'/src/context/ThemeContext.tsx';import{LanguageProvider}from'/src/context/LanguageContext.tsx';import Layout from'/src/components/Layout.tsx';import Profile from'/src/screens/ProfileScreen.tsx';
localStorage.setItem('app-language','ru');globalThis.__surfaceFixture=new URLSearchParams(location.search).get('d')==='on'?'true':'';
createRoot(document.getElementById('root')).render(<ThemeProvider><LanguageProvider><MemoryRouter initialEntries={['/profile']}><Routes><Route element={<Layout/>}><Route path='/profile' element={<Profile/>}/></Route></Routes></MemoryRouter></LanguageProvider></ThemeProvider>);`;
function fixture(){return {name:'profile-surface-d-fixture',enforce:'pre',
 transform(code,id){if(id.endsWith('/screens/ProfileScreen.tsx'))return code.replace('import.meta.env.VITE_SURFACES_D','globalThis.__surfaceFixture');},
 resolveId(id){if(id==='/__profile_surface_d.tsx')return id;if(/(?:^|\/)context\/AuthContext(?:\.tsx)?$/.test(id))return '\0ps-auth';if(/(?:^|\/)services\/supabase(?:\.ts)?$/.test(id))return '\0ps-db';if(/(?:^|\/)routeLoaders(?:\.ts)?$/.test(id))return '\0ps-preload';},
 load(id){if(id==='/__profile_surface_d.tsx')return page;if(id==='\0ps-auth')return auth;if(id==='\0ps-db')return db;if(id==='\0ps-preload')return 'export const prefetchRoute=()=>{};export const scheduleNavigationPreload=()=>()=>{};';},
 configureServer(server){server.middlewares.use(async(req,res,next)=>{if(req.url?.split('?')[0]!=='/profile-surface-d')return next();res.setHeader('content-type','text/html');res.end(await server.transformIndexHtml('/profile-surface-d','<html lang="ru"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0"><div id="root"></div><script type="module" src="/__profile_surface_d.tsx"></script></body></html>'));});}
};}
const rgb=value=>value.match(/[\d.]+/g).map(Number);
const luminance=value=>value.slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);
const contrast=(text,bg)=>{const a=luminance(rgb(text)),b=luminance(Array.isArray(bg)?bg:rgb(bg));return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);};

test('Profile variant D is opt-in and desktop-only, with accessible muted accents',{timeout:120000},async()=>{
 const executablePath=process.env.CHROME_BIN||['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);assert.ok(executablePath,'Chromium required');
 const server=await createServer({configFile:false,plugins:[fixture(),react()],server:{host:'127.0.0.1',port:0,hmr:false},cacheDir:'node_modules/.vite-profile-surface-d-test',optimizeDeps:{include:['react','react-dom/client','react-router-dom','chess.js','lucide-react'],noDiscovery:true},define:{'import.meta.env.VITE_PROFILE_V2':JSON.stringify('true'),'import.meta.env.VITE_SERVER_URL':JSON.stringify('https://profile-surface-fixture.invalid')}});
 const browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});
 const context=await browser.newContext({viewport:{width:1440,height:950},reducedMotion:'reduce'});
 try{
  await server.listen();const base=server.resolvedUrls.local[0];await context.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());let p=await context.newPage();p.on('pageerror',e=>console.log('fixture error',e.message));
  const open=async d=>{await p.goto(base+'profile-surface-d?d='+d,{waitUntil:'domcontentloaded'});const root=p.locator('[data-profile-v2]');await root.locator('.passport-form > span').first().waitFor();await p.evaluate(()=>document.fonts.ready);return root;};
  const read=(root,sel,property)=>root.locator(sel).first().evaluate((el,prop)=>getComputedStyle(el)[prop],property);
  let root=await open('off');assert.equal(await root.getAttribute('data-surface'),null);assert.equal(await read(root,'.passport-identity','backgroundColor'),'rgb(20, 30, 26)');
  root=await open('on');assert.equal(await root.getAttribute('data-surface'),'d');assert.equal(await p.locator('[data-route-scroll]').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(22, 22, 23)');assert.equal(await root.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(22, 22, 23)');
  for(const name of ['identity','rating','next','performance','recent']){const sel='.passport-'+name;assert.equal(await read(root,sel,'backgroundColor'),'rgb(28, 28, 30)');assert.equal(await read(root,sel,'backgroundImage'),'none');}
  assert.equal(await read(root,'.passport-identity > .absolute','backgroundImage'),'none');assert.equal(await read(root,'.passport-identity','borderTopWidth'),'2px');assert.equal(await read(root,'.passport-identity','borderTopColor'),'rgba(79, 185, 138, 0.32)');
  const title=root.locator('.passport-heading h1');assert.equal(await title.textContent(),'Паспорт игрока');assert.match(await title.evaluate(el=>getComputedStyle(el).backgroundImage),/linear-gradient\(100deg, rgb\(230, 224, 212\).*rgb\(216, 197, 158\).*rgb\(232, 221, 199\)/);assert.equal(await title.evaluate(el=>getComputedStyle(el).backgroundClip),'text');
  const pair=async sel=>Promise.all([read(root,sel,'backgroundColor'),read(root,sel,'color')]);
  const role=await pair('.passport-role-badge');assert.deepEqual(role,['rgb(31, 39, 36)','rgb(159, 189, 174)']);assert.ok(contrast(role[1],role[0])>=4.5);
  const active=await pair('.passport-rating button[aria-pressed=true]');assert.deepEqual(active,['rgb(38, 38, 42)','rgb(228, 226, 221)']);assert.match(await read(root,'.passport-rating button[aria-pressed=true]','boxShadow'),/rgba\(79, 185, 138, 0.4\).*inset/);assert.equal(await read(root,'.passport-rating button[aria-pressed=false]','color'),'rgb(162, 162, 166)');

  await root.locator('.passport-rating button[aria-pressed=false]').first().evaluate(button=>button.click());
  await root.locator('.passport-rating button[aria-pressed=true]').evaluate(el=>{getComputedStyle(el).backgroundColor;for(const transition of el.getAnimations())transition.finish();});
  assert.equal(await read(root,'.passport-rating button[aria-pressed=true]','backgroundColor'),'rgb(38, 38, 42)');
  const play=await pair('.passport-next button');assert.deepEqual(play,['rgba(79, 185, 138, 0.14)','rgb(211, 230, 219)']);assert.equal(await read(root,'.passport-next button','borderTopColor'),'rgba(79, 185, 138, 0.45)');const ink=rgb(play[0]);assert.ok(contrast(play[1],ink.slice(0,3).map((v,i)=>v*ink[3]+[28,28,30][i]*(1-ink[3])))>=4.5);
  const labels=await root.locator('.passport-performance > .grid > div > div:first-child').evaluateAll(nodes=>nodes.map(el=>getComputedStyle(el).color));assert.deepEqual(labels,['rgb(159, 189, 174)','rgb(162, 162, 166)','rgb(201, 163, 163)']);for(const label of labels)assert.ok(contrast(label,'rgb(35, 35, 37)')>=4.5);
  assert.deepEqual(await root.locator('.passport-performance > .h-2 > div').evaluateAll(nodes=>nodes.map(el=>getComputedStyle(el).backgroundColor)),['rgb(95, 154, 128)','rgb(106, 106, 112)','rgb(154, 107, 107)']);
  const chips=await root.locator('.passport-form > span,.passport-recent [role=img][title]').evaluateAll(nodes=>nodes.map(el=>[el.textContent,getComputedStyle(el).backgroundColor,getComputedStyle(el).color]));const expected={'1':['rgb(31, 39, 36)','rgb(159, 189, 174)'],'½':['rgb(38, 38, 42)','rgb(202, 202, 205)'],'0':['rgb(42, 34, 36)','rgb(201, 163, 163)']};assert.equal(chips.length,6);for(const [score,bg,color] of chips){assert.deepEqual([bg,color],expected[score]);assert.ok(contrast(color,bg)>=4.5);}
  for(const title of await root.locator('section:not(.passport-identity) h2').evaluateAll(nodes=>nodes.map(el=>getComputedStyle(el).color)))assert.ok(contrast(title,'rgb(28, 28, 30)')>=4.5);
  await p.close();p=await context.newPage({});await p.setViewportSize({width:390,height:844});
  const mobile=async d=>{root=await open(d);assert.equal(await root.getAttribute('data-surface'),null);return root.evaluate(el=>[...el.querySelectorAll('section,header,footer,h1,h2,button,span,p')].map(e=>{const s=getComputedStyle(e),b=e.getBoundingClientRect();return [e.className,e.textContent,s.color,s.backgroundColor,s.backgroundImage,s.borderColor,s.boxShadow,s.fontFamily,s.fontSize,b.width,b.height];}));};
  assert.deepEqual(await mobile('on'),await mobile('off'),'mobile layout and computed styles unchanged with flag on');
 }finally{await context.close();await browser.close();await server.close();}
});
