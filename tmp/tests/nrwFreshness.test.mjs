import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { chromium } from '../../server/node_modules/playwright/index.mjs';
import { sectionsFixturePlugin } from './sectionsFixtures.mjs';

const origin = 'https://sections-fixture.invalid';
const nrw = '/api/clubs-nrw/news';
const germany = '/api/clubs-nrw/germany-news';
const initial = '2026-12-24T11:00:00.000Z';
const publication = '2026-12-24T10:30:00.000Z';
const headline = '.nrw-news-feed .nrw-v3-news-title';
const status = '.nrw-v3-news-freshness time';

async function fixture() {
 const plugin = sectionsFixturePlugin();
 const load = plugin.load;
 plugin.load = id => {
  const code = load(id);
  if (id !== '/__sections_fixture.tsx') return code;
  return code.replace('<LanguageProvider><MemoryRouter>', '<LanguageProvider><MemoryRouter initialEntries={["/region/nrw"]}>')
   .replace('const native=window.fetch;', `const native=window.fetch;
    const gate=new Promise(resolve=>{window.fixtureReleaseNews=resolve;});
    window.fixtureRequests=[];
    window.fixtureMode=sessionStorage.getItem('fixture-news-mode')||'old';`)
   .replace("else if(path==='/api/clubs-nrw/news')data={items:[]};", `else if(path==='/api/clubs-nrw/news'||path==='/api/clubs-nrw/germany-news'){
    const german=path.endsWith('germany-news');
    window.fixtureRequests.push({path, mode:new URL(url).searchParams.get('refresh'), cache:options.cache||null});
    let mode=german?'germany':window.fixtureMode;
    if(mode==='held'){await gate;mode='pending';}
    if(mode==='error')return new Response(null,{status:503});
    const pending=mode==='pending';
    const title=pending||mode==='old'?'Old fixture':mode==='germany'?'Germany fixture':mode;
    data={
     updatedAt:pending||mode==='old'?${JSON.stringify(initial)}:new Date().toISOString(),
     sourcesOk:1,refreshPending:pending,refreshFailed:false,
     items:[{
      title, url:german?'https://www.schachbund.de/fixture':'https://schach-nrw.de/'+encodeURIComponent(title),
      source:german?'Deutscher Schachbund':'Schachbund Nordrhein-Westfalen',
      shortName:german?'DSB':'Schachbund NRW',region:german?'de':'nrw',category:german?'deutschland':'landesverband',
      publishedAt:mode==='old'||pending?${JSON.stringify(publication)}:new Date().toISOString(),
     }],
    };
   }`);
 };
 return createServer({
  configFile:false,plugins:[plugin,react()],server:{host:'127.0.0.1',port:0,hmr:false},
  cacheDir:'node_modules/.vite-nrw-freshness-test',
  optimizeDeps:{include:['react','react-dom/client','react-router-dom','chess.js','lucide-react','debug'],noDiscovery:true},
  define:{
   'import.meta.env.VITE_SERVER_URL':JSON.stringify(origin),
   'import.meta.env.VITE_NRW_GERMANY_FEED_ENABLED':JSON.stringify('true'),
   'import.meta.env.VITE_NRW_LAYOUT_V3':JSON.stringify('true'),
  },
 });
}

test('desktop opens cached public NRW headlines immediately; background response retries, 15-minute polling and failures are explicit', {timeout:90000}, async()=>{
 const executablePath=process.env.CHROME_BIN||['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);
 assert.ok(executablePath,'Chromium required');
 const browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});
 const server=await fixture();
 const context=await browser.newContext({viewport:{width:1440,height:950}});
 try {
  await server.listen();
  const base=server.resolvedUrls.local[0];
  const url=base+'sections-fixture';
  await context.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());
  const page=await context.newPage();
  await page.clock.install({time:new Date(initial)});
  const show=title=>page.locator(headline,{hasText:title}).waitFor();
  const requests=()=>page.evaluate(()=>window.fixtureRequests);
  const checkDate=()=>page.locator(status).getAttribute('datetime');
  await page.goto(url);
  await show('Old fixture');
  assert.equal(await checkDate(),initial);
  assert.deepEqual(await requests(),[{path:nrw,mode:'background',cache:'no-store'}]);

  await page.evaluate(()=>sessionStorage.setItem('fixture-news-mode','held'));
  await page.reload();
  // The network response is deliberately blocked: this must be the saved
  // public headline, not a result of a second completed request.
  try {
   await show('Old fixture');
   assert.match(await page.locator(status).innerText(),/Nachrichten werden aktualisiert/);
   assert.equal(await checkDate(),initial);
   assert.equal(await page.locator('.nrw-v3-news-meta time').getAttribute('datetime'),publication);
   assert.deepEqual(await requests(),[{path:nrw,mode:'background',cache:'no-store'}]);
  } finally { await page.evaluate(()=>window.fixtureReleaseNews()); }
  await page.waitForFunction(()=>window.fixtureRequests?.length===1 && document.querySelector('.nrw-v3-news-freshness').innerText.includes('aktualisiert'));
  await page.evaluate(()=>{window.fixtureMode='New fixture';});
  await page.clock.fastForward(5001);
  await show('New fixture');
  const refreshed=await checkDate();
  assert.ok(Date.parse(refreshed)>Date.parse(initial));
  assert.equal((await requests()).length,2);

  // No focus event or manual reload: advance the actual scheduled timer.
  await page.evaluate(()=>{window.fixtureMode='Automatic fixture';});
  await page.clock.fastForward(15*60_000+100);
  await show('Automatic fixture');
  const automatic=await checkDate();
  assert.ok(Date.parse(automatic)>Date.parse(refreshed));
  assert.equal((await requests()).length,3);

  await page.evaluate(()=>{window.fixtureMode='error';});
  await page.clock.fastForward(15*60_000+100);
  await page.waitForFunction(()=>document.querySelector('.nrw-v3-news-freshness time')?.innerText.includes('konnten nicht aktualisiert'));
  await show('Automatic fixture');
  assert.equal(await checkDate(),automatic);
  await page.evaluate(()=>{window.fixtureMode='Recovered fixture';});
  await page.clock.fastForward(60_100);
  await show('Recovered fixture');
  assert.equal((await requests()).length,5);
  assert.ok((await requests()).every(r=>r.path===nrw));

  // A hidden tab does not generate background requests. On return a due
  // check runs immediately, even if its one-shot timer fired while hidden.
  await page.evaluate(()=>{
   window.fixtureMode='Visible again fixture';
   window.fixtureHidden=true;
   Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>window.fixtureHidden?'hidden':'visible'});
   document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.clock.fastForward(15*60_000+100);
  assert.equal((await requests()).length,5);
  await page.evaluate(()=>{
   window.fixtureHidden=false;
   document.dispatchEvent(new Event('visibilitychange'));
  });
  await show('Visible again fixture');
  assert.equal((await requests()).length,6);

  // Germany is still fetched only on explicit tab selection.
  await page.getByRole('button',{name:'Deutschland',exact:true}).click();
  await show('Germany fixture');
  assert.equal((await requests()).at(-1).path,germany);
  await page.getByRole('button',{name:'NRW',exact:true}).click();
  await show('Visible again fixture');

  // Expired browser cache cannot masquerade as fresh.
  await page.evaluate(({origin})=>{
   const key='chessaz-public-news-v1:'+origin+':nrw';
   const old=JSON.parse(sessionStorage.getItem(key));
   old.updatedAt='2020-01-01T00:00:00Z';
   sessionStorage.setItem(key,JSON.stringify(old));
   sessionStorage.setItem('fixture-news-mode','held');
  },{origin});
  await page.reload();
  try {
   await page.locator('.nrw-v3-today-skeleton').first().waitFor();
   assert.equal(await page.locator(headline).count(),0);
   assert.equal(await page.locator(status).count(),0);
  } finally { await page.evaluate(()=>window.fixtureReleaseNews()); }
 } finally { await context.close();await browser.close();await server.close(); }
});

test('phone: a news page left open is fresh again when the reader comes back the next day', {timeout:60000}, async()=>{
 const executablePath=process.env.CHROME_BIN||['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);
 const browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});
 const server=await fixture();
 const context=await browser.newContext({viewport:{width:390,height:718},isMobile:true,hasTouch:true});
 try {
  await server.listen();
  const base=server.resolvedUrls.local[0];
  await context.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());
  const page=await context.newPage();
  await page.clock.install({time:new Date(initial)});
  await page.goto(base+'sections-fixture');
  await page.locator(headline,{hasText:'Old fixture'}).waitFor();
  const back=()=>page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await back();
  assert.equal(await page.evaluate(()=>window.fixtureRequests.length),1,'no second request within 15 minutes');
  await page.evaluate(()=>{window.fixtureMode='Next day fixture';});
  await page.clock.fastForward(24*60*60_000);
  assert.equal(await page.evaluate(()=>window.fixtureRequests.length),1,'no polling on a phone');
  await back();
  await page.locator(headline,{hasText:'Next day fixture'}).waitFor();
  assert.equal(await page.evaluate(()=>window.fixtureRequests.length),2);
 } finally { await context.close();await browser.close();await server.close(); }
});
