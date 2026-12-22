import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {chromium} from '../../server/node_modules/playwright/index.mjs';
import {tournamentCopy} from '../src/components/teamTournaments/copy.ts';

const entry='/__spieltag_surface_fixture.tsx';
const origin='https://spieltag-surface-fixture.invalid';
const fixture=`
import '/src/index.css';
import React from 'react'; import {createRoot} from 'react-dom/client';
import {MemoryRouter,Routes,Route} from 'react-router-dom';
import {flushSync} from 'react-dom';
import {LanguageProvider,useLanguage} from '/src/context/LanguageContext.tsx';
import {ThemeProvider} from '/src/context/ThemeContext.tsx';
import Layout from '/src/components/Layout.tsx';
import Screen from '/src/screens/SpieltagScreen.tsx';
globalThis.__surfaceFixture=new URLSearchParams(location.search).get('d')==='on'?'true':'';
localStorage.setItem('app-language','ru');
const native=window.fetch;
window.fetch=async(input,options)=>{
 const url=new URL(String(input),location.href);
 if(url.origin==='https://spieltag-surface-fixture.invalid' && url.pathname==='/api/individual-tournaments')return Response.json([]);
 if(url.origin==='https://spieltag-surface-fixture.invalid' && url.pathname==='/api/ai-organizer/plan' && url.searchParams.get('kind')==='individual')return Response.json({draft:{name:'Fixture Cup',start_time:'2030-01-01T12:00',max_players:16},missing:[],question:null,assistant_text:'Fixture draft.',ready:true});
 if(url.origin===location.origin)return native(input,options);
 throw new Error('Unexpected external request in Spieltag surface fixture');
};
function Controls(){const {setLanguage}=useLanguage();window.fixtureLocale=lang=>flushSync(()=>setLanguage(lang));return <Routes><Route element={<Layout/>}><Route path='/spieltag' element={<Screen/>}/></Route></Routes>;}
createRoot(document.getElementById('root')).render(<ThemeProvider><LanguageProvider><MemoryRouter initialEntries={['/spieltag']}><Controls/></MemoryRouter></LanguageProvider></ThemeProvider>);
`;
const plugin={name:'spieltag-surface-fixture',enforce:'pre',
 transform(code,id){if(id.endsWith('/screens/SpieltagScreen.tsx'))return code.replace('import.meta.env.VITE_SURFACES_D','globalThis.__surfaceFixture');},
 resolveId(id){if(id===entry)return entry;if(id.endsWith('/context/AuthContext')||id.endsWith('/context/AuthContext.tsx'))return '\0surface-auth';if(id.endsWith('/supabase')||id.endsWith('/supabase.ts'))return '\0surface-supabase';if(id.endsWith('/routeLoaders')||id.endsWith('/routeLoaders.ts'))return '\0surface-preload';},
 load(id){if(id===entry)return fixture;if(id==='\0surface-auth')return `const user={id:'11111111-1111-4111-8111-111111111111',is_anonymous:false};const session={access_token:'fixture-only',user}; export function useAuth(){return {session,user,isLoading:false};}`;if(id==='\0surface-supabase')return `export const supabase={from(){const q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,abortSignal:async()=>({data:[],error:null})};return q;}};`;if(id==='\0surface-preload')return `export const prefetchRoute=()=>{};export const scheduleNavigationPreload=()=>()=>{};`;},
 configureServer(server){server.middlewares.use(async(req,res,next)=>{if(req.url?.split('?')[0]!=='/spieltag-surface-fixture')return next();res.setHeader('content-type','text/html');res.end(await server.transformIndexHtml(req.url,'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="'+entry+'"></script></body></html>'));});}
};
const flags=Object.fromEntries(Object.entries({VITE_SPIELTAG_LAUNCH_PREVIEW:'true',VITE_INDIVIDUAL_TOURNAMENTS_LIVE_ENABLED:'true',VITE_SPIELTAG_ENABLED:'true',VITE_AI_ORGANIZER_ENABLED:'true',VITE_SERVER_URL:origin}).map(([k,v])=>['import.meta.env.'+k,JSON.stringify(v)]));
function rgb(value){return value.match(/[\d.]+/g).slice(0,3).map(Number);}
function luminance(value){const a=rgb(value).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;});return .2126*a[0]+.7152*a[1]+.0722*a[2];}
function contrast(a,b){const [lo,hi]=[luminance(a),luminance(b)].sort((x,y)=>x-y);return (hi+.05)/(lo+.05);}
function composite(color,alpha,bg){return 'rgb('+rgb(color).map((v,i)=>Math.round(v*alpha+rgb(bg)[i]*(1-alpha))).join(', ')+')';}

test('Spieltag neutral desktop surface is opt-in with accessible localized Neo, and mobile retains existing visuals',{timeout:90000},async()=>{
 const binary=process.env.CHROME_BIN||['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);assert.ok(binary,'Chromium required');
 const browser=await chromium.launch({executablePath:binary,args:['--no-sandbox','--disable-dev-shm-usage']});
 const server=await createServer({configFile:false,envDir:false,cacheDir:'node_modules/.vite-spieltag-surface-d-test',plugins:[plugin,react()],server:{host:'127.0.0.1',port:0,hmr:false},define:flags,optimizeDeps:{include:['react','react-dom/client','react-router-dom','chess.js','lucide-react'],noDiscovery:true}});
 const context=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
 try{
  await server.listen();const base=server.resolvedUrls.local[0];await context.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());
  const page=await context.newPage();page.on('pageerror',e=>console.log('fixture error',e.message));
  const open=async d=>{await page.goto(base+'spieltag-surface-fixture?d='+d,{waitUntil:'domcontentloaded'});const root=page.locator('.spieltag-launch');await page.locator('.team-create-manual-form').waitFor();await page.locator('.ai-organizer-badge').waitFor({state:'attached'});await page.evaluate(()=>document.fonts.ready);return root;};
  let root=await open('off');assert.equal(await root.getAttribute('data-surface'),null);
  root=await open('on');assert.equal(await root.getAttribute('data-surface'),'d');
  for(const lang of ['de','en','az','tr','ua','ru']){
   await page.evaluate(lang=>window.fixtureLocale(lang),lang);
   const heading=root.locator('.spieltag-launch-heading h1');
   assert.equal(await heading.textContent(),tournamentCopy(lang)('individualIntro'));
   assert.equal(await heading.locator('.spieltag-neo-accent').count(),1);
   assert.equal(await heading.locator('.spieltag-neo-accent').textContent(),'Neo');
   const data=await heading.evaluate(el=>{const h=getComputedStyle(el),n=getComputedStyle(el.querySelector('.spieltag-neo-accent'));return {hColor:h.color,hBackground:h.backgroundImage,hFamily:h.fontFamily,ratio:parseFloat(n.fontSize)/parseFloat(h.fontSize),nFamily:n.fontFamily,nWeight:n.fontWeight,nStyle:n.fontStyle,nClip:n.backgroundClip,nGradient:n.backgroundImage,nSpacing:parseFloat(n.letterSpacing)/parseFloat(n.fontSize)};});
   assert.equal(data.hColor,'rgb(228, 226, 221)');assert.equal(data.hBackground,'none');assert.match(data.hFamily,/Bodoni Moda/);
   assert.ok(Math.abs(data.ratio-.92)<.001);assert.match(data.nFamily,/Inter/);assert.equal(data.nStyle,'normal');assert.equal(data.nWeight,'600');assert.equal(data.nClip,'text');assert.ok(Math.abs(data.nSpacing-.01)<.0001);
   assert.match(data.nGradient,/rgb\(142, 164, 236\).*rgb\(169, 155, 234\).*rgb\(194, 169, 240\).*rgb\(148, 170, 238\)/);
  }
  const m=await root.evaluate(el=>{const q=s=>el.querySelector(s),c=s=>getComputedStyle(q(s));const bg=s=>[c(s).backgroundColor,c(s).backgroundImage],pair=s=>[c(s).color,c(s).backgroundColor,c(s).borderTopColor];const badge=q('.ai-organizer-badge'),brand=c('.ai-organizer-brand h3');return{pageBg:getComputedStyle(el).backgroundColor,routeBg:getComputedStyle(el.closest('[data-route-scroll]')).backgroundColor,blocks:['.team-create-manual','.team-create-ai','.ai-organizer','.individual-event-list'].map(bg),manualTop:[c('.team-create-manual').borderTopWidth,c('.team-create-manual').borderTopColor],label:c('.team-create-manual-form label').color,input:pair('.team-create-manual-form input'),save:pair('.team-create-manual-form .team-create-primary'),publish:pair('.team-create-manual-form button[value=publish]'),badge:[badge.getBoundingClientRect().height,c('.ai-organizer-badge').fontSize,c('.ai-organizer-badge').fontWeight,c('.ai-organizer-badge').paddingInlineStart,c('.ai-organizer-badge').borderRadius,c('.ai-organizer-badge').backgroundImage,brand.gap],example:[c('.ai-organizer-example').borderTopStyle,c('.ai-organizer-example').borderTopColor,c('.ai-organizer-example').backgroundImage,c('.ai-organizer-example span').color]};});
  assert.equal(m.pageBg,'rgb(22, 22, 23)');assert.equal(m.routeBg,'rgb(22, 22, 23)');assert.deepEqual(m.blocks,Array(4).fill(['rgb(28, 28, 30)','none']));
  assert.deepEqual(m.manualTop,['2px','rgba(198, 179, 142, 0.32)']);assert.equal(m.label,'rgb(136, 136, 141)');assert.deepEqual(m.input,['rgb(202, 202, 205)','rgb(22, 22, 23)','rgb(48, 48, 51)']);
  assert.deepEqual(m.save,['rgb(235, 227, 210)','rgba(198, 179, 142, 0.16)','rgba(198, 179, 142, 0.5)']);assert.deepEqual(m.publish,['rgb(202, 202, 205)','rgba(0, 0, 0, 0)','rgb(58, 58, 62)']);
  assert.deepEqual(m.badge.slice(0,5),[36,'18px','700','13px','9px']);assert.equal(m.badge[6],'6px');assert.match(m.badge[5],/rgb\(142, 164, 236\).*rgb\(44, 50, 64\)/);
  assert.deepEqual(m.example.slice(0,2),['dashed','rgba(200, 200, 206, 0.18)']);assert.match(m.example[2],/rgb\(35, 35, 37\).*rgb\(31, 31, 33\)/);
  for(const [ink,bg] of [[m.label,m.blocks[0][0]],[m.input[0],m.input[1]],[m.save[0],composite(m.save[1],.16,m.blocks[0][0])],[m.publish[0],m.blocks[0][0]],[m.example[3],'rgb(35, 35, 37)']])assert.ok(contrast(ink,bg)>=4.5,ink+' against '+bg);
  for(const ink of ['rgb(142, 164, 236)','rgb(169, 155, 234)','rgb(194, 169, 240)','rgb(148, 170, 238)'])assert.ok(contrast(ink,'rgb(44, 50, 64)')>=4.5);
  await page.setViewportSize({width:390,height:844});
  const mobile=async d=>{const root=await open(d);return root.evaluate(el=>[el,...el.querySelectorAll('*')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0;}).map(e=>{const s=getComputedStyle(e),r=e.getBoundingClientRect();return [e.tagName,r.x,r.y,r.width,r.height,s.color,s.backgroundColor,s.backgroundImage,s.borderTopColor,s.fontSize,s.fontWeight,s.lineHeight,s.marginTop,s.paddingTop];}));};
  assert.deepEqual(await mobile('on'),await mobile('off'));
  await page.setViewportSize({width:1440,height:900});
  root=await open('on');
  await root.locator('.ai-organizer-example').evaluate(el=>el.click());
  const submit=root.locator('.ai-organizer-composer button[type=submit]');
  await submit.evaluate(el=>el.click());
  const status=root.locator('.ai-organizer-draft > .ai-organizer-status');await status.waitFor();
  const chip=await status.evaluate(el=>[getComputedStyle(el).backgroundColor,getComputedStyle(el).color]);
  assert.deepEqual(chip,['rgb(42, 38, 32)','rgb(198, 179, 142)']);assert.ok(contrast(chip[0],chip[1])>=4.5);
 }finally{await context.close();await browser.close();await server.close();}
});
