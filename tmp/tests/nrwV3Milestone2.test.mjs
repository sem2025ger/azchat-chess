import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { chromium } from '../../server/node_modules/playwright/index.mjs';
import { sectionsFixturePlugin } from './sectionsFixtures.mjs';

async function fixture(flag) {
 const plugin=sectionsFixturePlugin();
 const load=plugin.load;
 plugin.load=id=>{
  const code=load(id);
  if(id!=='/__sections_fixture.tsx')return code;
  return code.replace('import{LanguageProvider}', 'import{LanguageProvider,useLanguage}')
   .replace('<LanguageProvider><MemoryRouter>', '<LanguageProvider><Locale/><MemoryRouter initialEntries={["/region/nrw"]}>')
   .replace('const native=window.fetch;', `const native=window.fetch;
    const mode=sessionStorage.getItem('fixture-news');
    const newsGate=new Promise(resolve=>{window.fixtureReleaseNews=resolve;});
    window.fixtureNewsRequests=[];`)
   .replace("else if(path==='/api/clubs-nrw/news')data={items:[]};", `else if(path==='/api/clubs-nrw/news'||path==='/api/clubs-nrw/germany-news'){
    window.fixtureNewsRequests.push(path);
    const germany=path.endsWith('germany-news');
    if(!germany&&mode==='error'){await newsGate;return new Response(null,{status:503});}
    const base=Date.now();
    const updatedAt=new Date(base).toISOString();
    const make=(i,days,bochum=false)=>({
     title:(germany?'Germany ':'NRW ')+i,url:'https://example.test/fixture-'+i,
     source:germany?'DSB':bochum?'Bochum':'NRW',shortName:germany?'DSB':bochum?'Bochum':'NRW',
     region:germany?'de':bochum?'bochum':'nrw',category:germany?'deutschland':'region',
     publishedAt:new Date(base-days*86400000).toISOString(),
    });
    data={updatedAt,sourcesOk:1,items:germany?[make(0,0),make(1,2),make(2,12)]:mode==='fallback'?[make(0,0)]:[
     make(0,0),make(1,2,true),make(2,3,true),make(3,4,true),...Array.from({length:6},(_,i)=>make(i+4,i+12))
    ]};
   }`)+'\nfunction Locale(){window.fixtureLanguage=useLanguage().setLanguage;return null;}';
 };
 return createServer({
  configFile:false,plugins:[plugin,react()],server:{host:'127.0.0.1',port:0,hmr:false},
  cacheDir:'node_modules/.vite-nrw-m2-test',
  optimizeDeps:{include:['react','react-dom/client','react-router-dom','chess.js','lucide-react','debug'],noDiscovery:true},
  define:{
   'import.meta.env.VITE_SERVER_URL':JSON.stringify('https://sections-fixture.invalid'),
   'import.meta.env.VITE_NRW_GERMANY_FEED_ENABLED':JSON.stringify('true'),
   'import.meta.env.VITE_NRW_LAYOUT_V3':JSON.stringify(flag ? 'true' : ''),
  },
 });
}

test('NRW v3 milestone 2 uses the existing feed and adapts the landing page', {timeout:120000}, async()=>{
 const executablePath=process.env.CHROME_BIN||['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);
 assert.ok(executablePath,'Chromium required');
 const browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});
 const server=await fixture(true);
 const context=await browser.newContext({viewport:{width:1440,height:950}});
 try{
  await server.listen();
  const base=server.resolvedUrls.local[0];
  await context.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());
  const page=await context.newPage();
  const url=base+'sections-fixture';
  const root=page.locator('.nrw-overview[data-layout=v3]');
  const strip=root.locator('.nrw-v3-today');
  const cards=strip.locator('.nrw-v3-today-card');
  const titles=()=>cards.locator('.nrw-v3-today-title').allTextContents();
  const requests=()=>page.evaluate(()=>window.fixtureNewsRequests);
  const nrw='/api/clubs-nrw/news', germany='/api/clubs-nrw/germany-news';
  const layout=()=>cards.evaluateAll(els=>{
   const counts=new Map();
   for(const el of els){const y=Math.round(el.getBoundingClientRect().top);counts.set(y,(counts.get(y)||0)+1);}
   return [...counts.values()];
  });
  const clean=async locale=>{
   assert.doesNotMatch(await root.innerText(),/\[[A-ZА-Я ]+\]/u);
   assert.ok(await root.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1),locale+' must not overflow');
  };
  await page.goto(url);
  await strip.getByText('NRW 0',{exact:true}).waitFor();
  assert.deepEqual(await titles(),['NRW 0','Schach-Bundesliga','NRW 1','NRW-Turnierkalender']);
  assert.deepEqual(await cards.locator('a').evaluateAll(a=>a.map(x=>[x.href,x.target])),[
   ['https://example.test/fixture-0','_blank'],['https://www.schachbundesliga.de/','_blank'],
   ['https://example.test/fixture-1','_blank'],['https://www.schachbund.de/index.php/turnierdatenbank-nordrhein-westfalen.html','_blank'],
  ]);
  assert.deepEqual(await requests(),[nrw]);
  assert.deepEqual(await layout(),[4]);
  await page.setViewportSize({width:1024,height:950});
  assert.deepEqual(await layout(),[2,2]);
  const feed=root.locator('.nrw-news-feed'), heading=feed.locator('.nrw-news-heading');
  const tabs=heading.locator('.nrw-v3-news-tabs');
  assert.equal(await heading.getByRole('heading',{name:'Nachrichten',exact:true}).count(),1);
  assert.ok(await heading.evaluate(el=>{
   const h=el.querySelector('h2').getBoundingClientRect(),t=el.querySelector('.nrw-v3-news-tabs').getBoundingClientRect();
   return t.left>=h.right&&h.top<t.bottom&&t.top<h.bottom;
  }));
  assert.equal(await feed.locator('.nrw-news-featured').count(),0);
  assert.ok(await feed.locator('.nrw-v3-news-initials').evaluateAll(els=>els.length>0&&els.every(e=>
   /^\p{Lu}{2,3}$/u.test(e.textContent)&&e.getBoundingClientRect().width===36&&e.getBoundingClientRect().height===36)));
  assert.equal(await root.locator('.nrw-card .nrw-card-icon').count(),0);
  assert.ok(await root.locator('.nrw-card .nrw-official-links a').evaluateAll(els=>els.length>0&&els.every(e=>
   getComputedStyle(e).display==='inline'&&getComputedStyle(e).borderTopWidth==='0px'&&e.querySelector('svg[aria-hidden=true]'))));
  assert.equal(await root.locator('.nrw-v3-sources-subtitle').innerText(),'Alle Seiten an einem Ort: Verbände, Medien, Bochumer Vereine');
  assert.equal(await root.locator('.nrw-v3-sources-label').textContent(),'Wichtigste');
  assert.equal(await root.locator('.nrw-v3-sources-search svg[aria-hidden=true]').count(),1);
  await page.setViewportSize({width:390,height:900});
  assert.deepEqual(await layout(),[1,1,1,1]);
  for(const [code,label] of Object.entries({de:'Deutschland',en:'Germany',az:'Almaniya',tr:'Almanya',ua:'Німеччина',ru:'Германия'})){
   await page.evaluate(locale=>window.fixtureLanguage(locale),code);
   await tabs.getByRole('button',{name:label,exact:true}).waitFor();
   await clean(code);
  }
  assert.deepEqual(await requests(),[nrw]);
  await tabs.getByRole('button',{name:'Германия',exact:true}).click();
  await feed.getByText('Germany 0',{exact:true}).waitFor();
  assert.equal(await feed.locator('.nrw-news-featured').count(),0);
  assert.deepEqual(await requests(),[nrw,germany]);
  assert.equal((await titles())[0],'NRW 0');
  await clean('ru Germany');

  await page.evaluate(()=>sessionStorage.setItem('fixture-news','fallback'));
  await page.reload();
  await strip.getByText('NRW 0',{exact:true}).waitFor();
  assert.equal((await titles())[2],'Schachbezirk Bochum');
  assert.equal(await cards.nth(2).locator('a').getAttribute('href'),'https://sbboblog.wordpress.com/die-vereine/');
  assert.deepEqual(await requests(),[nrw]);

  await page.evaluate(()=>sessionStorage.setItem('fixture-news','error'));
  await page.reload();
  await strip.locator('.nrw-v3-today-skeleton').first().waitFor();
  await page.evaluate(()=>window.fixtureLanguage('de'));
  await page.evaluate(()=>window.fixtureReleaseNews());
  const unavailable=strip.getByText('Nachrichten gerade nicht verfügbar',{exact:true});
  await unavailable.first().waitFor();
  assert.equal(await unavailable.count(),2);
  assert.equal(await cards.locator('a').count(),2);
  assert.deepEqual(await requests(),[nrw]);
  await clean('error');
 }finally{await context.close();await browser.close();await server.close();}
});
