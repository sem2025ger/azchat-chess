import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {chromium} from '../../server/node_modules/playwright/index.mjs';

const entry='/__settings_surface_fixture.tsx';
const source=`
import '/src/index.css';
import React from 'react';import{createRoot}from'react-dom/client';
import{MemoryRouter,Routes,Route}from'react-router-dom';
import{ThemeProvider,useThemeContext}from'/src/context/ThemeContext.tsx';
import{LanguageProvider}from'/src/context/LanguageContext.tsx';
import Layout from'/src/components/Layout.tsx';
import Settings from'/src/screens/SettingsScreen.tsx';
globalThis.__surfaceFixture=new URLSearchParams(location.search).get('d')==='on'?'true':'';
localStorage.setItem('app-language','ru');
function ThemeProbe(){globalThis.__savedBackground=useThemeContext().background;return null;}
createRoot(document.getElementById('root')).render(<ThemeProvider><ThemeProbe/><LanguageProvider><MemoryRouter initialEntries={['/settings']}><Routes><Route element={<Layout/>}><Route path='/settings' element={<Settings/>}/></Route></Routes></MemoryRouter></LanguageProvider></ThemeProvider>);
`;
const plugin={name:'settings-surface-fixture',enforce:'pre',transform(code,id){if(id.endsWith('/screens/SettingsScreen.tsx')||id.endsWith('/components/Layout.tsx'))return code.replace('import.meta.env.VITE_SURFACES_D','globalThis.__surfaceFixture');},
 resolveId(id){if(id===entry)return entry;if(id.endsWith('/routeLoaders')||id.endsWith('/routeLoaders.ts'))return '\0settings-surface-preload';},
 load(id){if(id===entry)return source;if(id==='\0settings-surface-preload')return 'export const prefetchRoute=()=>{};export const scheduleNavigationPreload=()=>()=>{};';},
 configureServer(server){server.middlewares.use(async(req,res,next)=>{if(req.url?.split('?')[0]!=='/settings-surface-fixture')return next();res.setHeader('content-type','text/html');res.end(await server.transformIndexHtml(req.url,'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0"><div id="root"></div><script type="module" src="'+entry+'"></script></body></html>'));});}
};
const rgb=value=>value.match(/[\d.]+/g).slice(0,3).map(Number);
const luminance=value=>rgb(value).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);
const contrast=(a,b)=>{const [lo,hi]=[luminance(a),luminance(b)].sort((x,y)=>x-y);return (hi+.05)/(lo+.05);};

test('Settings variant D is desktop-only and preserves the board, swatches and mobile presentation',{timeout:90000},async()=>{
 const binary=process.env.CHROME_BIN||['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);assert.ok(binary,'Chromium required');
 const server=await createServer({configFile:false,plugins:[plugin,react()],server:{host:'127.0.0.1',port:0,hmr:false},cacheDir:'node_modules/.vite-settings-d-test',optimizeDeps:{include:['react','react-dom/client','react-router-dom','chess.js','lucide-react'],noDiscovery:true}});
 const browser=await chromium.launch({executablePath:binary,args:['--no-sandbox','--disable-dev-shm-usage']});
 let context;
 try{
  await server.listen();const base=server.resolvedUrls.local[0];
  const setup=async(width,height,saved)=>{context=await browser.newContext({viewport:{width,height},reducedMotion:'reduce',serviceWorkers:'block'});if(saved)await context.addInitScript(value=>localStorage.setItem('chess_background',value),saved);await context.route('**/*',r=>r.request().url().startsWith(base)?r.continue():r.abort());return context.newPage();};
  let page=await setup(1440,900);
  const open=async d=>{await page.goto(base+'settings-surface-fixture?d='+d,{waitUntil:'domcontentloaded'});const root=page.locator('.settings-fixed-workspace');await root.locator('.settings-hub-link').first().waitFor();await page.evaluate(()=>document.fonts.ready);return root;};
  const geometry=root=>root.evaluate(el=>[...el.querySelectorAll('.settings-desktop-list,.settings-desktop-detail,.settings-desktop-board-preview,.settings-board-swatch span,.settings-hub-link,.settings-choices button')].map(e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return [e.className,r.x,r.y,r.width,r.height,...(e.parentElement.classList.contains('settings-board-swatch')?[s.backgroundColor]:[])];}));
  const themeRow=root=>root.locator('[data-settings-link=background]');
  const savedTheme=()=>page.evaluate(()=>[localStorage.getItem('chess_background'),globalThis.__savedBackground]);
  const layoutStyle=()=>page.locator('#root > div').evaluate(e=>{const s=getComputedStyle(e);return [s.backgroundColor,s.backgroundImage];});
  const expectSaved=async name=>{
   await page.waitForFunction(value=>localStorage.getItem('chess_background')===value&&globalThis.__savedBackground===value,name);
   assert.deepEqual(await savedTheme(),[name,name]);
  };
  const expectedSoftGraphite=['rgb(29, 29, 26)','none'];
  const expectFixed=async(root,saved)=>{
   assert.equal(await themeRow(root).count(),0);
   assert.equal(await root.getAttribute('data-settings-mobile'),'dark');
   assert.equal(await root.getAttribute('data-premium-theme'),'Soft Graphite');
   assert.match(await root.getAttribute('style'),/linear-gradient\(145deg, rgb\(29, 29, 26\), rgb\(29, 29, 26\)\)/);
   assert.deepEqual(await layoutStyle(),expectedSoftGraphite);
   assert.equal(await page.locator('#root > div').evaluate(e=>e.classList.contains('text-black')),false);
   await expectSaved(saved);
  };
  let root=await open('off');assert.equal(await root.getAttribute('data-surface'),null);
  assert.equal(await themeRow(root).count(),1);
  // Compare exact geometry after removing just the intentionally absent row from the baseline DOM.
  await themeRow(root).evaluate(e=>e.remove());const off=await geometry(root);
  root=await open('on');assert.equal(await root.getAttribute('data-surface'),'d');
  assert.equal(await root.evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(22, 22, 23)');
  assert.equal(await root.evaluate(e=>getComputedStyle(e).backgroundImage),'none');
  const panels=await root.locator('.settings-desktop-list,.settings-desktop-detail').evaluateAll(nodes=>nodes.map(e=>{const s=getComputedStyle(e);return [s.backgroundColor,s.backgroundImage];}));assert.deepEqual(panels,Array(2).fill(['rgb(28, 28, 30)','none']));
  assert.deepEqual(await root.locator('.settings-mobile-card').evaluateAll(nodes=>nodes.map(e=>getComputedStyle(e).backgroundColor)),['rgb(30, 30, 32)','rgb(30, 30, 32)']);
  assert.deepEqual(await geometry(root),off);
  const selected=root.locator('.settings-hub-link[aria-current=true]');assert.equal(await selected.evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(38, 38, 42)');
  const row=await selected.locator('.settings-row-label').evaluate(e=>getComputedStyle(e).color);assert.ok(contrast(row,'rgb(38, 38, 42)')>=4.5);
  const heading=root.locator('.settings-mobile-section-heading').first();assert.match(await heading.evaluate(e=>getComputedStyle(e).backgroundImage),/rgb\(226, 227, 227\).*rgb\(191, 195, 200\).*rgb\(205, 190, 159\)/);
  assert.deepEqual(await root.locator('.settings-desktop-list [data-settings-link]').evaluateAll(nodes=>nodes.map(e=>e.dataset.settingsLink)),['board','pieces','presets','sound','time','language']);
  for(const key of ['board','pieces','presets','sound','time','language']){
   await root.locator('[data-settings-link='+key+']').evaluate(e=>e.click());
   await root.locator('[data-settings-link='+key+'][aria-current=true]').waitFor();
   const detail=root.locator('.settings-desktop-detail');
   assert.equal(await detail.evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(28, 28, 30)');
   for(const option of await detail.locator('button[aria-pressed]').all()){
    const style=await option.evaluate(e=>{const s=getComputedStyle(e);return[s.backgroundColor,s.backgroundImage,s.color,e.getAttribute('aria-pressed')];});
    if(style[3]==='true')assert.equal(style[0],'rgb(38, 38, 42)');
    else assert.match(style[1],/rgb\(35, 35, 37\).*rgb\(31, 31, 33\)/);
    assert.ok(contrast(style[2],style[3]==='true'?'rgb(38, 38, 42)':'rgb(35, 35, 37)')>=4.5);
   }
  }
  await context.close();page=await setup(390,844);
  const mobile=async d=>{const root=await open(d);assert.equal(await root.getAttribute('data-surface'),null);return root.evaluate(el=>[...el.querySelectorAll('h2,button,span,.settings-mobile-card')].map(e=>{const s=getComputedStyle(e),r=e.getBoundingClientRect();return [e.textContent,r.width,r.height,s.color,s.backgroundColor,s.backgroundImage,s.borderColor,s.boxShadow];}));};
  assert.deepEqual(await mobile('on'),await mobile('off'));

  // A, B and D: both old saved themes survive the locked desktop; the flag-off theme still works.
  await context.close();page=await setup(1440,900,'Royal Blue');
  root=await open('off');
  assert.equal(await themeRow(root).count(),1);
  assert.match((await layoutStyle())[1],/rgb\(30, 58, 138\)/);
  const royalBlue=await layoutStyle();
  await expectSaved('Royal Blue');
  root=await open('on');
  await expectFixed(root,'Royal Blue');

  // E: same document and context at both sizes, including the tablet row.
  await page.evaluate(()=>globalThis.__resizeMarker='same-document');
  await page.setViewportSize({width:900,height:900});
  await themeRow(root).waitFor();
  assert.equal(await root.getAttribute('data-surface'),null);
  assert.deepEqual(await layoutStyle(),royalBlue);
  await expectSaved('Royal Blue');
  await page.setViewportSize({width:1440,height:900});
  await page.locator('[data-settings-desktop-shared][data-surface=d]').waitFor();
  await expectFixed(root,'Royal Blue');
  assert.equal(await page.evaluate(()=>globalThis.__resizeMarker),'same-document');

  // F: a preset updates both board and pieces, not the saved theme; Reset still resets all settings.
  await root.locator('[data-settings-link=presets]').click();
  await root.getByRole('button',{name:/Classical Pro/i}).click();
  await page.waitForFunction(()=>localStorage.getItem('chess_boardTheme')==='Classic Green'&&localStorage.getItem('chess_pieceTheme')==='tournament');
  await expectFixed(root,'Royal Blue');
  await root.locator('.settings-restore-defaults').click();
  await page.waitForFunction(()=>localStorage.getItem('chess_boardTheme')==='Classic Wood'&&localStorage.getItem('chess_pieceTheme')==='neo');
  await expectFixed(root,'Soft Graphite');

  await context.close();page=await setup(1440,900,'Champagne Light');
  root=await open('off');
  assert.equal(await root.getAttribute('data-settings-mobile'),'light');
  assert.match((await layoutStyle())[1],/rgb\(242, 239, 233\)/);
  root=await open('on');
  await expectFixed(root,'Champagne Light');

  // C: phone can still choose and persist a different background.
  await context.close();page=await setup(390,844,'Royal Blue');
  root=await open('on');
  assert.equal(await themeRow(root).count(),1);
  assert.deepEqual(await layoutStyle(),royalBlue);
  await expectSaved('Royal Blue');
  await themeRow(root).click();
  await root.getByRole('button',{name:'Emerald Night',exact:true}).click();
  await expectSaved('Emerald Night');
  assert.match((await layoutStyle())[1],/rgb\(6, 78, 59\)/);
  assert.equal(await root.getByRole('button',{name:'Emerald Night',exact:true}).getAttribute('aria-pressed'),'true');
 }finally{await context?.close();await browser.close();await server.close();}
});
