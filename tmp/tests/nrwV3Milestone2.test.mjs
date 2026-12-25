import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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
     region:germany?'de':bochum?'bochum':'nrw',category:germany?'deutschland':i===2?'jugend_schule':i===0?'landesverband':'region',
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
  assert.match(stripStyle.gradient,/rgb\(191, 195, 200\)/);
  assert.equal(stripStyle.gradient,newsGradient.gradient);
  const subtitle=root.locator('.nrw-header p');
  assert.deepEqual(await subtitle.evaluate(el=>{
   const css=getComputedStyle(el),line=getComputedStyle(el,'::before');
   return [css.fontStyle,css.fontSize,css.letterSpacing,css.color,line.width,line.height,line.backgroundColor];
  }),['italic','17px','0.34px','rgb(202, 202, 205)','28px','1px','rgb(136, 136, 141)']);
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
   ['rgb(170, 186, 178)','rgb(193, 183, 163)','rgb(176, 183, 192)','rgb(188, 183, 175)']);
  assert.ok(await cards.evaluateAll(els=>els.every(card=>{
   const tag=card.querySelector('.nrw-v3-today-tag'),style=getComputedStyle(tag);
   return style.borderTopWidth==='1px'&&style.borderRadius==='7px'&&style.fontSize==='12px'
    &&tag.getBoundingClientRect().right<card.getBoundingClientRect().right;
  })),'each card label sits in its own thin frame');
  assert.deepEqual(await root.locator('.nrw-v3-news-row').first().evaluate(el=>[
   getComputedStyle(el.querySelector('.nrw-v3-news-title')).fontSize,
   getComputedStyle(el.querySelector('.nrw-v3-news-meta')).fontSize,
  ]),['16px','13px']);

  const accents={nrw:'79, 185, 138',bundesliga:'210, 169, 60',bochum:'110, 155, 209',calendar:'214, 194, 158'};
  const cardPalette=await cards.evaluateAll(els=>els.map(card=>{
   const style=getComputedStyle(card);
   const title=getComputedStyle(card.querySelector('.nrw-v3-today-title'));
   return {kind:card.dataset.kind,border:style.borderTopColor,sides:[style.borderLeftColor,style.borderRightColor,style.borderBottomColor],width:style.borderTopWidth,image:style.backgroundImage,
    title:[title.fontSize,title.fontWeight,title.lineHeight,title.color],
    tag:getComputedStyle(card.querySelector('.nrw-v3-today-tag')).color,
    secondary:getComputedStyle(card.querySelector('.nrw-v3-today-meta')).color};
  }));
  assert.deepEqual(cardPalette.map(card=>card.kind),Object.keys(accents));
  for(const card of cardPalette){
   assert.equal(card.border,'rgba('+accents[card.kind]+', 0.32)');
   assert.deepEqual(card.sides,Array(3).fill('rgba(190, 196, 202, 0.24)'));
   assert.equal(card.width,'2px');
   assert.ok(card.image.includes('rgba('+accents[card.kind]+', 0.05)'));
   assert.match(card.image,/linear-gradient.*rgb\(35, 35, 37\).*rgb\(31, 31, 33\)/);
   assert.deepEqual(card.title,['17px','600','22.95px','rgb(228, 226, 221)']);
  }
  assert.equal(await root.evaluate(el=>getComputedStyle(el).webkitFontSmoothing),'antialiased');

  const colors={
   nrw:['rgb(31, 39, 36)','rgb(159, 189, 174)','rgb(95, 154, 128)'],
   youth:['rgb(30, 38, 39)','rgb(156, 189, 192)','rgb(90, 154, 159)'],
   bochum:['rgb(33, 37, 43)','rgb(169, 181, 196)','rgb(122, 146, 176)'],
   germany:['rgb(42, 38, 32)','rgb(198, 179, 142)','rgb(170, 146, 96)'],
  };
  const luminance=color=>{
   const channels=color.match(/\d+/g).slice(0,3).map(Number).map(value=>{
    const v=value/255;
    return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
   });
   return .2126*channels[0]+.7152*channels[1]+.0722*channels[2];
  };
  const contrast=(a,b)=>{
   const [low,high]=[luminance(a),luminance(b)].sort((x,y)=>x-y);
   return (high+.05)/(low+.05);
  };
  // Use the brightest possible composited top corner for a conservative contrast check.
  for(const card of cardPalette){
   const corner='rgb('+accents[card.kind].split(', ').map((c,i)=>Math.ceil(Number(c)*.05+[35,35,37][i]*.95)).join(', ')+')';
   for(const color of [card.title[3],card.tag,card.secondary])assert.ok(contrast(color,corner)>=4.5,card.kind+' '+color);
  }
  for(const color of ['rgb(226, 227, 227)','rgb(191, 195, 200)','rgb(205, 190, 159)']){
   assert.ok(contrast(color,'rgb(28, 28, 30)')>=4.5);
  }
  const readRows=()=>root.locator('.nrw-v3-news-row').evaluateAll(rows=>rows.map(row=>{
   const badge=getComputedStyle(row.querySelector('.nrw-v3-news-initials'));
   const dot=row.querySelector('.nrw-v3-news-dot');
   const dotStyle=getComputedStyle(dot);
   const meta=getComputedStyle(row.querySelector('.nrw-v3-news-meta'));
   const title=getComputedStyle(row.querySelector('.nrw-v3-news-title'));
   return {tone:row.dataset.tone,colors:[badge.backgroundColor,badge.color,dotStyle.backgroundColor],badgeWeight:badge.fontWeight,
    size:[dotStyle.width,dotStyle.height],today:dot.classList.contains('nrw-v3-news-dot--today'),
    animation:dotStyle.animationName,duration:dotStyle.animationDuration,iterations:dotStyle.animationIterationCount,
    aria:dot.getAttribute('aria-hidden'),time:row.querySelector('time')?.dateTime,
    meta:meta.color,title:title.color,typography:[title.fontWeight,title.lineHeight,title.letterSpacing],card:getComputedStyle(row).backgroundColor};
  }));
  const berlinDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Berlin'});
  const checkPalette=async expected=>{
   const rows=await readRows();
   assert.deepEqual([...new Set(rows.map(row=>row.tone))].sort(),expected);
   for(const row of rows){
    assert.deepEqual(row.colors,colors[row.tone]);
    assert.equal(row.badgeWeight,'650');
    assert.deepEqual(row.size,['7px','7px']);
    assert.equal(row.aria,'true');
    assert.equal(row.today,berlinDate.format(new Date(row.time))===berlinDate.format(new Date()));
    assert.equal(row.animation,row.today?'nrw-v3-news-pulse':'none');
    if(row.today)assert.deepEqual([row.duration,row.iterations],['2.4s','infinite']);
    assert.ok(contrast(row.colors[0],row.colors[1])>=4.5);
    assert.ok(contrast(row.meta,'rgb(28, 28, 30)')>=4.5);
    assert.ok(contrast(row.title,row.card)>=4.5);
    assert.deepEqual(row.typography,['500','23.2px','0.08px']);
   }
   assert.equal(rows.filter(row=>row.today).length,1);
  };
  await checkPalette(['bochum','nrw','youth']);
  for(const media of [{reducedMotion:'reduce'},{forcedColors:'active'}]){
   await page.emulateMedia(media);
   assert.ok((await readRows()).every(row=>row.animation==='none'));
   if(media.forcedColors)assert.ok(await cards.evaluateAll(els=>els.every(el=>getComputedStyle(el).backgroundImage==='none')));
   await page.emulateMedia({reducedMotion:'no-preference',forcedColors:'none'});
  }
  const css=await readFile(new URL('../src/screens/RegionOverview.css',import.meta.url),'utf8');
  assert.doesNotMatch(css.slice(css.indexOf('/* NRW landing v3.')),/#(?:4A4438|33302A|1F1D19|2A2722|121519|181C21|16201D|2C333B)\b/i);
  assert.equal(await root.locator('.nrw-v3-live-dot').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(95, 196, 155)');

  const firstRow=root.locator('.nrw-v3-news-row').first();
  await firstRow.hover();
  const hoverTitle=await firstRow.locator('.nrw-v3-news-title').evaluate(el=>getComputedStyle(el).color);
  assert.equal(hoverTitle,'rgb(227, 213, 186)');
  assert.ok(contrast(hoverTitle,'rgb(34, 40, 48)')>=4.5);
  await page.mouse.move(0,0);
  await page.waitForFunction(el=>getComputedStyle(el).transform==='none',await firstRow.elementHandle());

  const hoverStyle=locator=>locator.evaluate(el=>{
   const style=getComputedStyle(el);
   return [style.transform,style.boxShadow];
  });
  const targets=[
   ...await cards.all(),
   ...(await root.locator('.nrw-v3-news-group').all()).map(group=>group.locator('.nrw-v3-news-row').first()),
   ...await root.locator('.nrw-bochum .nrw-news-row').all(),
   ...await root.locator('.nrw-grid>.nrw-card').all(),
  ];
  assert.ok(await root.locator('.nrw-bochum .nrw-news-row').count()>0);
  for(const card of targets){
   assert.equal((await hoverStyle(card))[0],'none');
   await card.hover();
   await page.waitForFunction(el=>getComputedStyle(el).transform==='matrix(1, 0, 0, 1, 0, -2)',await card.elementHandle());
   assert.match((await hoverStyle(card))[1],/rgba\(214, 194, 158, 0\.78\).*inset/);
  }
  // Today cards: only the top edge turns gold on hover, the other sides stay silver.
  await cards.first().hover();
  assert.deepEqual(await cards.first().evaluate(el=>{
   const style=getComputedStyle(el);
   return [style.borderTopColor,style.borderLeftColor,style.borderRightColor,style.borderBottomColor];
  }),['rgba(214, 194, 158, 0.78)',...Array(3).fill('rgba(196, 202, 208, 0.5)')]);
  await page.emulateMedia({reducedMotion:'reduce'});
  await cards.first().hover();
  const [transform,outline]=await hoverStyle(cards.first());
  assert.equal(transform,'none');
  assert.match(outline,/rgba\(214, 194, 158, 0\.78\).*inset/);
  await page.mouse.move(0,0);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.setViewportSize({width:1024,height:950});
  assert.deepEqual(await layout(),[2,2]);
  const feed=root.locator('.nrw-news-feed'), heading=feed.locator('.nrw-news-heading');
  const tabs=root.locator('.nrw-v3-news-tabs');
  assert.equal(await tabs.count(),1);
  assert.deepEqual(await tabs.locator('button').evaluateAll(buttons=>buttons.map(el=>[
   getComputedStyle(el).minHeight,getComputedStyle(el).fontSize,
  ])),[['46px','17px'],['46px','17px']]);
  const tabColors=button=>button.evaluate(el=>{
   const style=getComputedStyle(el);
   return [style.backgroundColor,style.borderTopColor];
  });
  assert.deepEqual(await tabColors(tabs.getByRole('button',{name:'NRW',exact:true})),['rgb(41, 56, 50)','rgb(130, 125, 103)']);
  assert.deepEqual(await tabColors(tabs.getByRole('button',{name:'Deutschland',exact:true})),['rgb(30, 30, 32)','rgb(101, 91, 71)']);
  // Desktop: the switch sits beside the page title, above the today cards, and the news heading names the region.
  assert.equal(await heading.getByRole('heading',{name:'Nachrichten · NRW',exact:true}).count(),1);
  assert.equal(await heading.locator('.nrw-v3-news-tabs').count(),0);
  for(const width of [1024,1366])for(const code of ['de','en','az','tr','ua','ru']){
   await page.setViewportSize({width,height:950});
   await page.evaluate(locale=>window.fixtureLanguage(locale),code);
   await page.waitForFunction(c=>document.querySelector('.nrw-overview').lang===(c==='ua'?'uk':c),code);
   assert.ok(await root.evaluate(el=>{
    const box=selector=>el.querySelector(selector).getBoundingClientRect();
    const title=box('.nrw-header h1'),tabs=box('.nrw-header>.nrw-v3-header-tabs'),today=box('.nrw-v3-today');
    return tabs.left>=title.right&&title.top<tabs.bottom&&tabs.top<title.bottom&&tabs.bottom<=today.top
     &&Math.abs(tabs.right-today.right)<=1&&el.scrollWidth<=el.clientWidth;
   }),code+' '+width);
  }
  await page.setViewportSize({width:1024,height:950});
  await page.evaluate(()=>window.fixtureLanguage('de'));
  await heading.getByRole('heading',{name:'Nachrichten · NRW',exact:true}).waitFor();
  assert.equal(await feed.locator('.nrw-news-featured').count(),0);
  assert.ok(await feed.locator('.nrw-v3-news-initials').evaluateAll(els=>els.length>0&&els.every(e=>
   /^\p{Lu}{2,3}$/u.test(e.textContent)&&e.getBoundingClientRect().width===36&&e.getBoundingClientRect().height===36)));
  const expectedBadges=new Map([...nrwSources,...germanySources].map(([name,,badge])=>[name,badge]));
  assert.equal(new Set(expectedBadges.values()).size,expectedBadges.size);
  const checkBadges=async sources=>{
   const rows=await feed.locator('.nrw-v3-news-row').evaluateAll(els=>els.map(el=>[
    el.querySelector('.nrw-v3-news-meta').textContent.split(' · ')[0].trim(),el.querySelector('.nrw-v3-news-initials').textContent,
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
  assert.equal(await heading.locator('.nrw-v3-news-tabs').count(),1);
  assert.equal(await root.locator('.nrw-v3-header-tabs').count(),0);
  assert.equal(await heading.getByRole('heading',{name:'Nachrichten',exact:true}).count(),1);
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
  await checkPalette(['germany']);
  assert.deepEqual(await tabColors(tabs.getByRole('button',{name:'Германия',exact:true})),['rgb(34, 40, 48)','rgb(182, 161, 122)']);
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
