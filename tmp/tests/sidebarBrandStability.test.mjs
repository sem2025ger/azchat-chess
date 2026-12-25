import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { chromium } from '../../server/node_modules/playwright/index.mjs';
import { prepareSidebarMark } from '../src/utils/prepareSidebarMark.ts';

const entry = '/__sidebar_brand_fixture.tsx';
const main = readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8');
const hasCriticalFont = main.includes("import './styles/criticalSidebarMark.css'");
const fixture = legacy => `
import React from 'react';import {createRoot} from 'react-dom/client';
import {MemoryRouter,Routes,Route} from 'react-router-dom';
import {ThemeProvider} from '/src/context/ThemeContext.tsx';
import {LanguageProvider} from '/src/context/LanguageContext.tsx';
${[300,400,500,600,700,800,900].map(weight => `import '@fontsource/inter/${weight}.css';`).join('\n')}
${!legacy && hasCriticalFont ? "import '/src/styles/criticalSidebarMark.css';import {prepareSidebarMark} from '/src/utils/prepareSidebarMark.ts';" : ''}
import '/src/index.css';
import Layout from '/src/components/Layout.tsx';
${!legacy && hasCriticalFont ? 'await prepareSidebarMark();' : ''}
createRoot(document.getElementById('root')).render(<ThemeProvider><LanguageProvider><MemoryRouter><Routes><Route element={<Layout/>}><Route index element={<p>Fixture route</p>}/></Route></Routes></MemoryRouter></LanguageProvider></ThemeProvider>);
`;
const plugin = {
  name:'sidebar-brand-stability', enforce:'pre',
  resolveId(id) { if (id.startsWith(entry)) return id; if (/(?:^|\/)routeLoaders(?:\.ts)?$/.test(id)) return '\0brand-preload'; },
  load(id) { if (id.startsWith(entry)) return fixture(id.includes('old')); if (id === '\0brand-preload') return 'export const prefetchRoute=()=>{};export const scheduleNavigationPreload=()=>()=>{};'; },
  configureServer(server) { server.middlewares.use(async(req,res,next) => {
    if (!req.url?.startsWith('/brand-fixture')) return next();
    const old = req.url.includes('old');
    res.setHeader('content-type','text/html');
    res.end(await server.transformIndexHtml(req.url,'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="'+entry+(old?'?old':'')+'"></script>'));
  }); },
};

test('sidebar wordmark and king do not jump when local Inter is delayed; settled pixels are unchanged', {timeout:30000}, async()=>{
  const executablePath=process.env.CHROME_BIN||['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);
  assert.ok(executablePath,'Chromium required');
  const server=await createServer({configFile:false,plugins:[plugin,react()],server:{host:'127.0.0.1',port:0,hmr:false},cacheDir:'node_modules/.vite-sidebar-brand-test',optimizeDeps:{include:['react','react-dom/client','react-router-dom','lucide-react'],noDiscovery:true}});
  await server.listen();const base=server.resolvedUrls.local[0];
  const browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});
  try{
    const run=async legacy=>{
      const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});
      let release;const delay=new Promise(resolve=>{release=resolve;});
      try{
        await context.route('**/*',async r=>{
          if (!r.request().url().startsWith(base)) return r.abort();
          if (/inter-latin-900-normal\.woff2?(?:\?|$)/.test(r.request().url())) await delay;
          return r.continue();
        });
        await context.addInitScript(()=>{
          window.brandShifts=[];
          new PerformanceObserver(list=>{
            for(const entry of list.getEntries())if(!entry.hadRecentInput)for(const source of entry.sources){
              const el=source.node instanceof Element?source.node:source.node?.parentElement;
              if(el?.closest('aside [aria-label="Chessaz.de"]'))window.brandShifts.push([source.previousRect.x,source.currentRect.x]);
            }
          }).observe({type:'layout-shift',buffered:true});
        });
        const page=await context.newPage();
        await page.goto(base+'brand-fixture'+(legacy?'?old':''),{waitUntil:'domcontentloaded'});
        const brand=page.locator('aside [aria-label="Chessaz.de"]');
        await brand.waitFor();
        const box=()=>brand.evaluate(el=>{
          const rect=node=>{const r=node.getBoundingClientRect();return [r.x,r.y,r.width,r.height];};
          return {word:rect([...el.children].find(node=>node.getClientRects().length&&node.querySelector('.sidebar-brand-silver'))), king:rect(el.querySelector('img[src="/brand/sidebar-king.svg"]')), domain:rect([...el.querySelectorAll('.sidebar-brand-de')].find(node=>node.getClientRects().length))};
        });
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        const initial=await box();
        release();await page.evaluate(()=>document.fonts.ready);await page.locator('img[src="/brand/sidebar-king.svg"]').evaluate(el=>el.decode());
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        const settled=await box();
        const png=await brand.screenshot({animations:'disabled'});
        const shifts=await page.evaluate(()=>window.brandShifts);
        return {initial,settled,png,shifts};
      }finally{release();await context.close();}
    };
    const before=await run(true),after=await run(false);
    assert.ok(Math.abs(before.initial.king[0]-before.settled.king[0])>=5,'legacy fixture must reproduce the delayed-font jump');
    assert.deepEqual(after.initial,after.settled,'no visible brand or king movement on cold font load');
    assert.deepEqual(after.shifts,[],'no painted wordmark layout shift');
    assert.deepEqual(after.settled,before.settled,'preserve approved Inter wordmark geometry exactly');
    assert.deepEqual(after.png,before.png,'preserve settled brand and king pixels exactly');
  }finally{await browser.close();await server.close();}
});


test('wordmark preparation does not delay a phone, handles failed font, and is bounded on desktop', async t => {
  const oldWindow=globalThis.window,oldDocument=globalThis.document;
  t.after(()=>{if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;if(oldDocument===undefined)delete globalThis.document;else globalThis.document=oldDocument;});
  let desktop=false,timeout,delay,calls=0,cleared=0;
  globalThis.window={matchMedia:q=>({matches:desktop&&q==='(min-width: 768px)'}),setTimeout:(fn,ms)=>{timeout=fn;delay=ms;return 1;},clearTimeout:id=>{assert.equal(id,1);cleared++;}};
  globalThis.document={fonts:{load:()=>{calls++;return Promise.reject(new Error('font failed'));}}};
  assert.equal(prepareSidebarMark(),null);assert.equal(calls,0);
  desktop=true;await prepareSidebarMark();assert.equal(calls,1);assert.equal(delay,100);assert.equal(cleared,1);
  document.fonts.load=()=>{throw new Error('font API failed');};await prepareSidebarMark();assert.equal(cleared,2);
  document.fonts.load=()=>new Promise(()=>{});let done=false;const pending=prepareSidebarMark().then(()=>{done=true;});
  await Promise.resolve();assert.equal(done,false);assert.equal(delay,100);timeout();await pending;assert.equal(done,true);
  document.fonts.load=async (font,text)=>{assert.match(font,/ChessAZ Sidebar Mark/);assert.equal(text,'Chessaz.de');return [];};
  await prepareSidebarMark();assert.equal(cleared,3);
});
