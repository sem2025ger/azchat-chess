import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { chromium } from '../../server/node_modules/playwright/index.mjs';
import { sectionsFixturePlugin } from './sectionsFixtures.mjs';

const nrwSources = [
 ['Schachbund Nordrhein-Westfalen', 'Schachbund NRW', 'NRW'],
 ['Schachbezirk Bochum', 'Schachbezirk Bochum', 'BO'],
 ['Schachjugend NRW', 'Schachjugend NRW', 'SJ'],
 ['Schulschach NRW', 'Schulschach NRW', 'SCH'],
 ['Schachverband Münsterland', 'SV Münsterland', 'MS'],
 ['Schachverband Ruhrgebiet', 'SV Ruhrgebiet', 'RU'],
 ['Niederrheinischer Schachverband 1901', 'NSV Niederrhein', 'NR'],
 ['Schachverband Ostwestfalen-Lippe', 'SV Ostwestfalen-Lippe', 'OWL'],
 ['Schachverband Südwestfalen', 'SV Südwestfalen', 'SW'],
 ['Schachverband Mittelrhein', 'SV Mittelrhein', 'MR'],
 ['Bochumer Schachverein 02', 'Bochumer SV 02', 'BSV'],
 ['Other Chess News', 'Other Chess News', 'OCN'],
];
const germanySources = [
 ['Deutscher Schachbund', 'DSB', 'DSB'],
 ['Perlen vom Bodensee', 'Perlen vom Bodensee', 'PB'],
];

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
     source:(germany?${JSON.stringify(germanySources)}:${JSON.stringify(nrwSources)})[i]?.[0]??'Other Chess News',
     shortName:(germany?${JSON.stringify(germanySources)}:${JSON.stringify(nrwSources)})[i]?.[1]??'OCN',
     region:germany?'de':bochum?'bochum':'nrw',category:germany?'deutschland':'region',
     publishedAt:new Date(base-days*86400000).toISOString(),
    });
    data={updatedAt,sourcesOk:1,items:germany?[make(0,0),make(1,2)]:mode==='fallback'?[make(0,0)]:[
     make(1,0,true),make(0,2),...Array.from({length:10},(_,i)=>make(i+2,i+3,i===8))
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
  assert.equal(await root.locator('.nrw-v3-news-title').first().textContent(),'NRW 1');
  const styles=locator=>locator.evaluate(el=>{
   const style=getComputedStyle(el);
   return {font:style.fontFamily,size:style.fontSize,weight:style.fontWeight,clip:style.backgroundClip,gradient:style.backgroundImage};
  });
  const stripStyle=await styles(strip.locator('h2'));
  const newsStyle=await styles(root.locator('.nrw-news-heading h2'));
  const newsGradient=await styles(root.locator('.nrw-news-heading h2 span'));
  assert.match(stripStyle.font,/Bodoni Moda/);
  assert.deepEqual([stripStyle.font,stripStyle.size,stripStyle.weight],[newsStyle.font,newsStyle.size,newsStyle.weight]);
  assert.equal(stripStyle.clip,'text');
  assert.match(stripStyle.gradient,/rgb\(195, 200, 207\)/);
  assert.equal(stripStyle.gradient,newsGradient.gradient);
  const subtitle=root.locator('.nrw-header p');
  assert.deepEqual(await subtitle.evaluate(el=>{
   const css=getComputedStyle(el),line=getComputedStyle(el,'::before');
   return [css.fontStyle,css.fontSize,css.letterSpacing,css.color,line.width,line.height,line.backgroundColor];
  }),['italic','17px','0.34px','rgb(221, 212, 195)','28px','1px','rgb(143, 136, 122)']);
  assert.deepEqual(await cards.locator('a').evaluateAll(a=>a.map(x=>[x.href,x.target])),[
   ['https://example.test/fixture-0','_blank'],['https://www.schachbundesliga.de/','_blank'],
   ['https://example.test/fixture-1','_blank'],['https://www.schachbund.de/index.php/turnierdatenbank-nordrhein-westfalen.html','_blank'],
  ]);
  assert.deepEqual(await requests(),[nrw]);
  assert.deepEqual(await layout(),[4]);
  for(const card of await cards.all()){
   const [target,href,cursor]=await card.evaluate(el=>{
    const box=el.getBoundingClientRect();
    const link=el.querySelector('a');
    const hit=document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)?.closest('a');
    return [hit?.href,link.href,getComputedStyle(link,'::after').cursor];
   });
   assert.equal(target,href);
   assert.equal(cursor,'pointer');
  }

  assert.deepEqual(await cards.locator('.nrw-v3-today-tag').evaluateAll(els=>els.map(el=>getComputedStyle(el).color)),
   ['rgb(226, 171, 123)','rgb(221, 195, 144)','rgb(168, 188, 216)','rgb(164, 203, 185)']);
  assert.deepEqual(await root.locator('.nrw-v3-news-row').first().evaluate(el=>[
   getComputedStyle(el.querySelector('.nrw-v3-news-title')).fontSize,
   getComputedStyle(el.querySelector('.nrw-v3-news-meta')).fontSize,
  ]),['16px','13px']);

  const hoverStyle=locator=>locator.evaluate(el=>{
   const style=getComputedStyle(el);
   return [style.transform,style.boxShadow];
  });
  const targets=[
   ...await cards.all(),
   ...(await root.locator('.nrw-v3-news-group').all()).map(group=>group.locator('.nrw-v3-news-row').first()),
   ...await root.locator('.nrw-grid>.nrw-card').all(),
  ];
  for(const card of targets){
   assert.equal((await hoverStyle(card))[0],'none');
   await card.hover();
   await page.waitForFunction(el=>getComputedStyle(el).transform==='matrix(1, 0, 0, 1, 0, -2)',await card.elementHandle());
   assert.match((await hoverStyle(card))[1],/rgba?\(217, 199, 163(, 1)?\).*inset/);
  }
  await page.emulateMedia({reducedMotion:'reduce'});
  await cards.first().hover();
  const [transform,outline]=await hoverStyle(cards.first());
  assert.equal(transform,'none');
  assert.match(outline,/rgba?\(217, 199, 163(, 1)?\).*inset/);
  await page.mouse.move(0,0);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.setViewportSize({width:1024,height:950});
  assert.deepEqual(await layout(),[2,2]);
  const feed=root.locator('.nrw-news-feed'), heading=feed.locator('.nrw-news-heading');
  const tabs=heading.locator('.nrw-v3-news-tabs');
  assert.deepEqual(await tabs.locator('button').evaluateAll(buttons=>buttons.map(el=>[
   getComputedStyle(el).minHeight,getComputedStyle(el).fontSize,
  ])),[['36px','13px'],['36px','13px']]);
  const tabColors=button=>button.evaluate(el=>{
   const style=getComputedStyle(el);
   return [style.backgroundColor,style.borderTopColor];
  });
  assert.deepEqual(await tabColors(tabs.getByRole('button',{name:'NRW',exact:true})),['rgb(41, 56, 50)','rgb(130, 125, 103)']);
  assert.deepEqual(await tabColors(tabs.getByRole('button',{name:'Deutschland',exact:true})),['rgb(33, 31, 27)','rgb(101, 91, 71)']);
  assert.equal(await heading.getByRole('heading',{name:'Nachrichten',exact:true}).count(),1);
  assert.ok(await heading.evaluate(el=>{
   const h=el.querySelector('h2').getBoundingClientRect(),t=el.querySelector('.nrw-v3-news-tabs').getBoundingClientRect();
   return t.left>=h.right&&h.top<t.bottom&&t.top<h.bottom;
  }));
  assert.equal(await feed.locator('.nrw-news-featured').count(),0);
  assert.ok(await feed.locator('.nrw-v3-news-initials').evaluateAll(els=>els.length>0&&els.every(e=>
   /^\p{Lu}{2,3}$/u.test(e.textContent)&&e.getBoundingClientRect().width===36&&e.getBoundingClientRect().height===36)));
  const expectedBadges=new Map([...nrwSources,...germanySources].map(([name,,badge])=>[name,badge]));
  assert.equal(new Set(expectedBadges.values()).size,expectedBadges.size);
  const checkBadges=async sources=>{
   const rows=await feed.locator('.nrw-v3-news-row').evaluateAll(els=>els.map(el=>[
    el.querySelector('.nrw-v3-news-meta').firstChild.textContent.trim(),el.querySelector('.nrw-v3-news-initials').textContent,
   ]));
   assert.equal(rows.length,sources.length);
   for(const [name,badge] of rows)assert.equal(badge,expectedBadges.get(name),name);
   assert.deepEqual(rows.map(([name])=>name).sort(),sources.map(([name])=>name).sort());
  };
  const expand=feed.locator('.nrw-news-controls button[aria-expanded]');
  await expand.click();
  await checkBadges(nrwSources);
  await expand.click();
  assert.equal(await root.locator('.nrw-card .nrw-card-icon').count(),0);
  assert.ok(await root.locator('.nrw-card .nrw-official-links a').evaluateAll(els=>els.length>0&&els.every(e=>
   getComputedStyle(e).display==='inline'&&getComputedStyle(e).borderTopWidth==='0px'&&e.querySelector('svg[aria-hidden=true]'))));
  assert.equal(await root.locator('.nrw-v3-sources-subtitle').innerText(),'Alle Seiten an einem Ort: Verbände, Medien, Bochumer Vereine');
  assert.equal(await root.locator('.nrw-v3-sources-label').textContent(),'Wichtigste');
  assert.equal(await root.locator('.nrw-v3-sources-search svg[aria-hidden=true]').count(),1);
  await page.setViewportSize({width:390,height:900});
  assert.deepEqual(await layout(),[1,1,1,1]);
  const copy={
   de:['Deutschland','Wichtigste','Turniere, Mannschaften, Vereine und News an einem Ort'],
   en:['Germany','Key sources','Tournaments, teams, clubs and news in one place'],
   az:['Almaniya','Əsas','Turnirlər, komandalar, klublar və xəbərlər bir yerdə'],
   tr:['Almanya','Başlıcalar','Turnuvalar, takımlar, kulüpler ve haberler bir arada'],
   ua:['Німеччина','Головні','Турніри, команди, клуби та новини в одному місці'],
   ru:['Германия','Главные','Турниры, команды, клубы и новости в одном месте'],
  };
  for(const [code,[label,keySources,subheading]] of Object.entries(copy)){
   await page.evaluate(locale=>window.fixtureLanguage(locale),code);
   const button=tabs.getByRole('button',{name:label,exact:true});
   await button.waitFor();
   assert.equal(await button.getAttribute('aria-label'),null);
   assert.equal(await button.textContent(),label);
   assert.equal(await tabs.locator('.nrw-v3-germany-mark').count(),1);
   const mark=button.locator('.nrw-v3-germany-mark');
   assert.equal(await mark.getAttribute('aria-hidden'),'true');
   assert.equal(await tabs.getByRole('button',{name:'NRW',exact:true}).locator('.nrw-v3-germany-mark').count(),0);
   assert.equal(await root.locator('.nrw-v3-sources-label').textContent(),keySources);
   assert.notEqual(keySources,await root.locator('#nrw-sources-title').textContent());
   assert.equal(await subtitle.textContent(),subheading);
   assert.doesNotMatch(await root.innerText(),/Boxum/i);
   await clean(code);
  }
  const mark=tabs.locator('.nrw-v3-germany-mark');
  assert.deepEqual(await mark.evaluate(el=>[el.offsetWidth,el.offsetHeight]),[14,10]);
  await page.emulateMedia({forcedColors:'active'});
  assert.equal(await mark.isVisible(),false);
  assert.equal(await tabs.getByRole('button',{name:'Германия',exact:true}).count(),1);
  await page.emulateMedia({forcedColors:'none'});
  assert.deepEqual(await requests(),[nrw]);
  await tabs.getByRole('button',{name:'Германия',exact:true}).click();
  await feed.getByText('Germany 0',{exact:true}).waitFor();
  assert.deepEqual(await tabColors(tabs.getByRole('button',{name:'Германия',exact:true})),['rgb(41, 37, 30)','rgb(182, 161, 122)']);
  await checkBadges(germanySources);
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
