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
const germanyTabs={de:'Deutschland',en:'Germany',az:'Almaniya',tr:'Almanya',ua:'Німеччина',ru:'Германия'};
async function assertGermanySources(root,tag){
 const sources=root.locator('#nrw-germany-sources');
 await sources.waitFor();
 const layout=await sources.evaluate(el=>{
  const card=el.closest('.nrw-news-feed').getBoundingClientRect();
  const links=[...el.querySelectorAll('a')].map(a=>{
   const range=document.createRange();range.selectNode(a.firstChild);
   const t=range.getBoundingClientRect(),icon=a.querySelector('svg').getBoundingClientRect();
   return {sameLine:range.getClientRects().length===1&&Math.abs(t.top-icon.top)<=2&&icon.left>=t.right-1,
    inside:t.left>=card.left&&icon.right<=card.right&&t.top>=card.top&&icon.bottom<=card.bottom};
  });
  const rect=el.getBoundingClientRect();
  return {width:el.clientWidth,scrollWidth:el.scrollWidth,inside:rect.left>=card.left&&rect.right<=card.right,links};
 });
 assert.ok(layout.scrollWidth<=layout.width&&layout.inside,tag+' '+JSON.stringify(layout));
 assert.deepEqual(layout.links,[{sameLine:true,inside:true},{sameLine:true,inside:true}],tag);
}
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
     assert.equal(await root.locator('#nrw-main-sources:not(.nrw-v3-sources)').count(),1);
     assert.equal(await page.locator('[class]').evaluateAll(els=>els.some(el=>Array.from(el.classList).some(c=>c.startsWith('nrw-v3-')))),false);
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
     // Nobody should take the page for the site of a federation.
     const note=root.locator('.nrw-news-disclosure');
     assert.match(await note.innerText(),locale==='de'?/chessaz\.de ist ein unabhängiges Projekt und keine offizielle Website der Schachverbände/:/chessaz\.de — независимый проект, а не официальный сайт шахматных союзов/);
     assert.equal(await note.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
     await shot('disclosure',note);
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
     await page.evaluate(()=>document.fonts.ready);
     await assertGermanySources(root,tag);
     await shot('germany-news',root.locator('.nrw-news-feed'));
     await root.getByRole('button',{name:'NRW',exact:true}).click();
    }
    for(const locale of ['en','az','tr','ua']){
     await page.evaluate(lang=>window.fixtureLanguage(lang),locale);
     await root.getByRole('button',{name:germanyTabs[locale],exact:true}).click();
     await page.evaluate(()=>document.fonts.ready);
     await assertGermanySources(root,locale+'-390');
     await root.getByRole('button',{name:'NRW',exact:true}).click();
    }
    const palette=await root.evaluate(el=>{
     const h1=getComputedStyle(el.querySelector('h1'));
     const headings=['.nrw-news-heading h2 span','#nrw-sources-title','.nrw-bochum h2']
      .map(sel=>getComputedStyle(el.querySelector(sel)).backgroundImage);
     const headingClips=[...el.querySelectorAll('.nrw-news-heading h2 span,.nrw-sources-heading h2,#nrw-sources-title,.nrw-card-head h2,.nrw-bochum h2')]
      .map(heading=>{const style=getComputedStyle(heading);return [heading.textContent,style.backgroundClip==='text'||style.webkitBackgroundClip==='text'];});
     const bochumWord=el.querySelector('.nrw-bochum h2 .nrw-bochum-word');
     const surfaces=[el,...['.nrw-news-feed','.nrw-bochum','.nrw-v3-sources','.nrw-grid>.nrw-card'].map(sel=>el.querySelector(sel))]
      .map(node=>{const style=getComputedStyle(node);return [style.backgroundColor,style.backgroundImage];});
     const chipBorder=getComputedStyle(el.querySelector('.nrw-v3-source-chip')).borderTopColor;
     const badge=el.querySelector('.nrw-bochum-badge'), b=getComputedStyle(badge), icon=badge.querySelector('svg');
     const scroll=el.scrollWidth>el.clientWidth+1;
     return {title:[h1.color,h1.backgroundImage],headings,headingClips,surfaces,chipBorder,wordVisible:Boolean(bochumWord?.getBoundingClientRect().width)&&getComputedStyle(bochumWord).visibility==='visible',badge:[b.minHeight,b.fontSize,b.animationDuration,b.animationDirection,b.animationIterationCount,b.color,b.backgroundImage,icon.getBoundingClientRect().width,b.boxShadow],links:[...el.querySelectorAll('a')].map(a=>getComputedStyle(a).color),scroll};
    });
    assert.deepEqual(palette.title,['rgb(228, 226, 221)','none']);
    for(const steel of palette.headings.slice(0,2)){
     assert.match(steel,/linear-gradient.*rgb\(191, 195, 200\)/);
     assert.doesNotMatch(steel,/rgb\(228, 221, 206\)/);
    }
    assert.match(palette.headings[2],/linear-gradient.*rgb\(228, 221, 206\).*rgb\(195, 189, 176\).*rgb\(221, 214, 200\)/);
    assert.doesNotMatch(palette.headings[2],/rgb\(191, 195, 200\)/);
    for(const [heading,clipped] of palette.headingClips)assert.ok(clipped,heading+' must clip its gradient to text');
    assert.ok(palette.wordVisible);
    assert.deepEqual(palette.surfaces,[
     'rgb(22, 22, 23)','rgb(28, 28, 30)','rgb(28, 28, 30)','rgb(26, 26, 28)','rgb(30, 30, 32)',
    ].map(color=>[color,'none']));
    assert.equal(palette.chipBorder,'rgb(48, 48, 51)');
    assert.deepEqual(palette.badge.slice(0,6),['42px','14px','9s','alternate','infinite','rgb(228, 226, 221)']);
    assert.equal(palette.badge[7],16);
    assert.ok(palette.links.length>8);
    assert.ok(palette.links.every(color=>['rgb(201, 205, 211)','rgb(238, 240, 243)'].includes(color)),JSON.stringify([...new Set(palette.links)]));
    assert.ok(!palette.scroll);
    const fills=[...palette.badge[6].split('), linear-gradient')[0].matchAll(/rgb\((\d+), (\d+), (\d+)\)/g)].map(m=>m.slice(1).map(Number));
    assert.deepEqual(fills,[[23,24,26],[30,32,34],[48,54,54],[76,86,82],[48,54,54],[30,32,34],[23,24,26]]);
    const borders=[...palette.badge[6].split('), linear-gradient')[1].matchAll(/rgb\((\d+), (\d+), (\d+)\)/g)].map(m=>m.slice(1).map(Number));
    assert.deepEqual(borders,[[68,72,74],[169,177,172],[68,72,74]]);
    assert.match(palette.badge[8],/rgba\(255, 255, 255, 0\.05[0-9]*\) 0px 1px 0px 0px inset/);
    assert.match(palette.badge[8],/rgba\(0, 0, 0, 0\.25[0-9]*\) 0px -2px 0px 0px inset/);
    assert.match(palette.badge[8],/rgba\(0, 0, 0, 0\.8\) 0px 10px 24px -12px/);
    assert.match(palette.badge[8],/rgba\(201, 205, 211, 0\.15\) 0px 0px 18px -12px/);
    for(const fill of fills)assert.ok((luminance([228,226,221])+.05)/(luminance(fill)+.05)>=4.5);
    const positions=await badge.evaluate(el=>{
     const animate=el.getAnimations().find(a=>a.animationName==='nrw-v3-city-sheen');
     animate.pause();
     const stops=[0,4500,9000].map(t=>{
      animate.currentTime=t;
      return parseFloat(getComputedStyle(el).backgroundPosition);
     });
     animate.play();
     return stops;
    });
    assert.ok(positions[0]<positions[1]&&positions[1]<positions[2]&&positions[2]-positions[0]>=70);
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
