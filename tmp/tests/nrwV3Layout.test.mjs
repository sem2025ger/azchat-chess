import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { chromium } from '../../server/node_modules/playwright/index.mjs';
import { sectionsFixturePlugin } from './sectionsFixtures.mjs';

const localeCopy = {
 de: { germany:'Deutschland', groups:['Heute','Diese Woche','Früher'], all:'Alle Quellen (21)', empty:'Keine Websites gefunden' },
 ru: { germany:'Германия', groups:['Сегодня','На этой неделе','Ранее'], all:'Все источники (21)', empty:'Сайты не найдены' },
};
const normalized = value => value.replace(/\s+/g,' ').trim();
const luminance = ([r,g,b]) => [r,g,b].map(n=>n/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4)
 .reduce((sum,n,i)=>sum+n*[.2126,.7152,.0722][i],0);

async function fixture(flag) {
 const plugin=sectionsFixturePlugin();
 const load=plugin.load;
 plugin.load=id=>{
  const code=load(id);
  if(id!=='/__sections_fixture.tsx')return code;
  return code.replace('import{LanguageProvider}', 'import{LanguageProvider,useLanguage}')
   .replace('<LanguageProvider><MemoryRouter>', '<LanguageProvider><Locale/><MemoryRouter initialEntries={["/region/nrw"]}>')
   .replace("else if(path==='/api/clubs-nrw/news')data={items:[]};", `else if(path==='/api/clubs-nrw/news'||path==='/api/clubs-nrw/germany-news'){
    const germany=path.endsWith('germany-news');
    const base=Date.now();
    const updatedAt=new Date(base).toISOString();
    const make=(i,days,bochum=false)=>({
     title:(germany?'Germany ':'NRW ')+i,url:'https://example.test/fixture-'+i,
     source:germany?'DSB':bochum?'Bochum':'NRW',shortName:germany?'DSB':bochum?'Bochum':'NRW',
     region:germany?'de':bochum?'bochum':'nrw',category:germany?'deutschland':'region',
     publishedAt:new Date(base-days*86400000).toISOString(),
    });
    data={updatedAt,sourcesOk:1,items:germany?[make(0,0),make(1,2),make(2,12)]:[
     make(0,0),make(1,2,true),make(2,3,true),make(3,4,true),...Array.from({length:6},(_,i)=>make(i+4,i+12))
    ]};
   }`)+'\nfunction Locale(){window.fixtureLanguage=useLanguage().setLanguage;return null;}';
 };
 return createServer({
  configFile:false,plugins:[plugin,react()],server:{host:'127.0.0.1',port:0,hmr:false},
  optimizeDeps:{include:['react','react-dom/client','react-router-dom','chess.js','lucide-react'],noDiscovery:true},
  define:{
   'import.meta.env.VITE_SERVER_URL':JSON.stringify('https://sections-fixture.invalid'),
   'import.meta.env.VITE_NRW_GERMANY_FEED_ENABLED':JSON.stringify('true'),
   'import.meta.env.VITE_NRW_LAYOUT_V3':JSON.stringify(flag ? 'true' : ''),
  },
 });
}

test('NRW v3 is opt-in and its responsive directory, news groups and palette are accessible', {timeout:120000}, async()=>{
 const executablePath=process.env.CHROME_BIN||['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);
 assert.ok(executablePath,'Chromium required');
 const browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});
 const capture=process.env.NRW_V3_CAPTURE;
 if(capture)await mkdir(capture,{recursive:true});
 try {
  for(const flag of [false,true]){
   const server=await fixture(flag);
   const context=await browser.newContext();
   try{
    await server.listen();
    const url=server.resolvedUrls.local[0]+'sections-fixture';
    await context.route('**/*',route=>route.request().url().startsWith(server.resolvedUrls.local[0])?route.continue():route.abort());
    const page=await context.newPage();
    await page.goto(url);
    const root=page.locator('.nrw-overview');
    await root.locator('.nrw-news-feed .nrw-news-row').first().waitFor();
    assert.equal(await root.getAttribute('data-layout'), flag?'v3':null);
    if(!flag){
     assert.equal(await root.locator('.nrw-v3-source-chip,.nrw-v3-news-group').count(),0);
     assert.equal(await root.locator('#nrw-main-sources .nrw-news-source-link').count(),4);
     continue;
    }
    const sourceSection=root.locator('#nrw-main-sources');
    const input=sourceSection.getByRole('searchbox');
    const chips=sourceSection.locator('.nrw-v3-source-chip:visible');
    const badge=root.locator('.nrw-bochum-badge');
    const groups=root.locator('.nrw-v3-news-group-title');
    for(const width of [1440,390])for(const locale of ['de','ru']){
     const copy=localeCopy[locale];
     const tag=locale+'-'+width;
     await page.setViewportSize({width,height:900});
     await page.evaluate(lang=>window.fixtureLanguage(lang),locale);
     const toggle=sourceSection.getByRole('button',{name:copy.all,exact:true});
     await toggle.waitFor();
     assert.deepEqual((await chips.allTextContents()).map(normalized),[
      'Schachbund NRW','Schachjugend NRW','Schulschach NRW','DSB · Landesmeldungen',
      'Schach-Bundesliga','ChessBase','Perlen vom Bodensee','Schachbezirk Bochum',
     ]);
     assert.equal(await root.locator('.nrw-bochum .nrw-news-row').count(),3);
     assert.deepEqual((await groups.allTextContents()).map(normalized),copy.groups);
     const geom=await sourceSection.evaluate(el=>{
      const list=el.querySelector('.nrw-v3-sources-grid');
      const controls=el.querySelector('.nrw-v3-sources-controls').getBoundingClientRect();
      const anchors=[...list.querySelectorAll('a')];
      return {
       rows:new Set(anchors.map(a=>Math.round(a.getBoundingClientRect().top))).size,
       minHeight:Math.min(...anchors.map(a=>a.getBoundingClientRect().height)),
       overlap:controls.bottom>list.getBoundingClientRect().top+1,
       links:anchors.every(a=>a.protocol==='https:'&&a.target==='_blank'&&a.rel==='noopener noreferrer'),
       overflows:el.scrollWidth>el.clientWidth+1,
      };
     });
     assert.equal(geom.rows,width===1440?2:4);
     assert.ok(geom.minHeight>=44&&geom.links&&!geom.overlap&&!geom.overflows,JSON.stringify(geom));
     const shot=async(name,el=sourceSection)=>{if(capture)await el.screenshot({path:join(capture,tag+'-'+name+'.png'),animations:'disabled'});};
     await shot('sources-collapsed');
     await toggle.click();
     assert.equal(await chips.count(),21);
     await shot('sources-expanded');
     await input.fill('gerthe');
     assert.deepEqual((await chips.allTextContents()).map(normalized),['SC Gerthe 46 – Werne']);
     await shot('search-gerthe');
     for(const query of ['munster','MÜNSTER']){
      await input.fill(query);
      assert.deepEqual((await chips.allTextContents()).map(normalized),['Münsterland']);
     }
     await input.fill('no-matching-fixture');
     assert.equal(await chips.count(),0);
     await sourceSection.getByRole('status').getByText(copy.empty).waitFor();
     await shot('search-empty');
     await input.press('Escape');
     assert.equal(await input.inputValue(),'');
     assert.equal(await chips.count(),21);
     await sourceSection.getByRole('button').click();
     await input.fill('gerthe');
     assert.equal(await chips.count(),1);
     assert.equal(await sourceSection.getByRole('button').getAttribute('aria-expanded'),'true');
     await input.press('Escape');
     assert.equal(await chips.count(),8);

     await root.getByRole('button',{name:copy.germany,exact:true}).click();
     await root.locator('#nrw-germany-sources').waitFor();
     await groups.last().waitFor();
     assert.deepEqual((await groups.allTextContents()).map(normalized),copy.groups);
     const sourceLayout=await root.locator('#nrw-germany-sources').evaluate(el=>{
      const rect=el.getBoundingClientRect();
      return {height:rect.height,lineHeight:getComputedStyle(el).lineHeight,width:rect.width,scrollWidth:el.scrollWidth,oneLine:rect.height<=parseFloat(getComputedStyle(el).lineHeight)+2,
       links:[...el.querySelectorAll('a')].every(a=>{
        const text=document.createRange();text.selectNode(a.firstChild);
        const t=text.getBoundingClientRect(), icon=a.querySelector('svg').getBoundingClientRect();
        return t.top<icon.bottom&&icon.top<t.bottom&&icon.left>=t.right-1;
       })};
     });
     assert.ok(sourceLayout.oneLine&&sourceLayout.links,tag+' '+JSON.stringify(sourceLayout));
     await shot('germany-news',root.locator('.nrw-news-feed'));
     await root.getByRole('button',{name:'NRW',exact:true}).click();
    }
    const palette=await root.evaluate(el=>{
     const h1=getComputedStyle(el.querySelector('h1'));
     const headings=['.nrw-news-heading h2 span','#nrw-sources-title','.nrw-bochum h2']
      .map(sel=>getComputedStyle(el.querySelector(sel)).backgroundImage);
     const badge=el.querySelector('.nrw-bochum-badge'), b=getComputedStyle(badge), icon=badge.querySelector('svg');
     const scroll=el.scrollWidth>el.clientWidth+1;
     return {title:[h1.color,h1.backgroundImage],headings,badge:[b.minHeight,b.fontSize,b.animationDuration,b.animationDirection,b.animationIterationCount,b.color,b.backgroundImage,icon.getBoundingClientRect().width],links:[...el.querySelectorAll('a')].map(a=>getComputedStyle(a).color),scroll};
    });
    assert.deepEqual(palette.title,['rgb(242, 238, 227)','none']);
    assert.ok(palette.headings.every(bg=>bg.includes('linear-gradient')));
    assert.deepEqual(palette.badge.slice(0,6),['48px','15px','14s','alternate','infinite','rgb(243, 244, 246)']);
    assert.equal(palette.badge[7],17);
    assert.ok(palette.links.length>8);
    assert.ok(palette.links.every(color=>['rgb(201, 205, 211)','rgb(238, 240, 243)'].includes(color)),JSON.stringify([...new Set(palette.links)]));
    assert.ok(!palette.scroll);
    const fills=[...palette.badge[6].split('), linear-gradient')[0].matchAll(/rgb\((\d+), (\d+), (\d+)\)/g)].map(m=>m.slice(1).map(Number));
    assert.deepEqual(fills,[[33,30,27],[42,38,34],[55,49,43],[74,66,58],[55,49,43],[42,38,34],[33,30,27]]);
    for(const fill of fills)assert.ok((luminance([243,244,246])+.05)/(luminance(fill)+.05)>=4.5);
    if(capture)await badge.screenshot({path:join(capture,'badge-closeup.png'),animations:'disabled'});
    await page.emulateMedia({reducedMotion:'reduce'});
    assert.equal(await badge.evaluate(el=>getComputedStyle(el).animationName),'none');
    await page.emulateMedia({reducedMotion:'no-preference',forcedColors:'active'});
    assert.equal(await badge.evaluate(el=>getComputedStyle(el).animationName),'none');
    assert.equal(await root.locator('.nrw-news-heading h2 span').evaluate(el=>getComputedStyle(el).backgroundImage),'none');
   }finally{await context.close();await server.close();}
  }
 }finally{await browser.close();}
});
