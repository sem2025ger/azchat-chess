import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdtemp,readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';import react from '@vitejs/plugin-react';
import {sectionsFixturePlugin} from './sectionsFixtures.mjs';

const pause=ms=>new Promise(r=>setTimeout(r,ms));

async function withSectionBrowser(capture,args=[]){
  const binary=process.env.CHROME_BIN||['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);assert.ok(binary,'Chromium is required for section layout regression');
  const profile=await mkdtemp(join(tmpdir(),'chessaz-sections-'));
  const chrome=spawn(binary,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-first-run','--remote-allow-origins=*','--remote-debugging-port=0','--user-data-dir='+profile,...JSON.parse(process.env.CHROME_ARGS||'[]'),...args,'about:blank'],{stdio:['ignore','ignore','pipe']});
  try{
   let stderr='';chrome.stderr.on('data',c=>{stderr=(stderr+c).slice(-4000);});
   let port;
   for(let i=0;i<600;i++){if(chrome.exitCode!==null)throw Error(stderr);try{port=Number((await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]);if(port)break;}catch{}await pause(50);}assert.ok(port,stderr);
   const targets=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();
   return await capture(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
  }finally{
   chrome.kill('SIGKILL');
   await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100});
  }
}

export function checkHomeLayoutPair({baselineRoot,captureRoot,homeControlsOnly=false,exactHomeBaseline=false,historicalHomeGap=true,desktopReferenceOnly=false}){
 // Share the browser and page, not the origins: each worktree still serves its own fixture.
 // Restrict screenshot paint to one sRGB software raster path for the full-frame PNG check.
 return withSectionBrowser(async browserPage=>{
  const before=await checkSectionLayouts({root:baselineRoot,captureRoot,phase:'before',verify:false,historicalHomeGap,homePolishOnly:!homeControlsOnly,homeControlsOnly,exactHomeBaseline,desktopReferenceOnly,browserPage});
  const after=await checkSectionLayouts({captureRoot,historicalHomeGap,homePolishOnly:!homeControlsOnly,homeControlsOnly,exactHomeBaseline,desktopReferenceOnly,browserPage});
  return {before,after};
 },[
  '--disable-gpu-compositing','--disable-gpu-rasterization',
  '--disable-partial-raster','--run-all-compositor-stages-before-draw','--num-raster-threads=1',
  '--disable-skia-runtime-opts','--force-color-profile=srgb','--disable-lcd-text'
 ]);
}

export async function checkSectionLayouts(options={}){
 if(!options.browserPage)return withSectionBrowser(browserPage=>checkSectionLayouts({...options,browserPage}));
 const {root=process.cwd(),captureRoot,phase='after',verify=true,playOnly=false,homePolishOnly=false,homeControlsOnly=false,exactHomeBaseline=false,browserPage}=options;
 const server=await createServer({root,configFile:false,cacheDir:join(tmpdir(),'chessaz-sections-vite-'+process.pid+'-'+phase),optimizeDeps:{include:['react','react-dom/client','react-router-dom','chess.js','lucide-react'],noDiscovery:true},plugins:[sectionsFixturePlugin({play:playOnly}),react()],server:{host:'127.0.0.1',port:0,hmr:false,fs:{strict:false}},define:Object.fromEntries([
  ['VITE_SERVER_URL','https://sections-fixture.invalid'],...['VITE_SPIELER_V1_ENABLED','VITE_CLUBS_NRW_ENABLED','VITE_SPIELTAG_ENABLED','VITE_VORBEREITUNG_ENABLED'].map(k=>[k,'true'])
 ].map(([k,v])=>['import.meta.env.'+k,JSON.stringify(v)]))});
 let ws;const pending=new Map(),exceptions=[],diagnostics=[],measurements=[];
 try{
  await server.listen();
  ws=new WebSocket(browserPage);
  await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true});});let id=0;
  ws.addEventListener('message',({data})=>{const m=JSON.parse(data);if(m.method==='Runtime.exceptionThrown')exceptions.push(m.params.exceptionDetails);if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error')diagnostics.push(m.params.args.map(a=>a.value||a.description));if(m.method==='Network.loadingFailed')diagnostics.push(m.params);const p=pending.get(m.id);if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}});
  const cdp=(method,params={})=>new Promise((resolve,reject)=>{const n=++id,timer=setTimeout(()=>{pending.delete(n);reject(Error('CDP timeout '+method));},20000);pending.set(n,{resolve,reject,timer});ws.send(JSON.stringify({id:n,method,params}));});
  const evaluate=async expression=>{const r=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
  const wait=async expression=>{for(let i=0;i<200;i++){if(await evaluate('Boolean('+expression+')'))return;await pause(50);}throw Error('UI wait: '+expression+' '+await evaluate('document.body.innerText')+' '+JSON.stringify({exceptions,diagnostics}));};
  const click=label=>evaluate(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.getClientRects().length&&b.textContent.trim()===${JSON.stringify(label)});if(!b)throw Error('Missing button '+${JSON.stringify(label)});b.click();})()`);
  const fill=(label,value)=>evaluate(`(()=>{const label=[...document.querySelectorAll('label')].find(l=>l.getClientRects().length&&l.textContent.startsWith(${JSON.stringify(label)}));const el=label?.control||label?.querySelector('input');if(!el)throw Error('Missing input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await cdp('Runtime.enable');await cdp('Page.enable');await cdp('Network.enable');
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  if(captureRoot)await mkdir(captureRoot,{recursive:true});

  // The mobile-only baselines predate PR #260's approved desktop kerning.
  // Compare REAL, unmodified screenshots. Permit differences only inside the
  // measured wordmark/king bounds and replaced desktop navigation row.
  const captureMobileMilestone=async(name,width,height)=>{
   if(!captureRoot)return;
   const key=name+'-'+width+'x'+height;
   // Apply only the pinned desktop palette to old Home fixtures. Keep the
   // candidate untouched and compare the entire board, card and controls.
   if(phase==='before'&&width>=1280&&name==='home'){
    const css=await readFile(new URL('../src/index.css',import.meta.url),'utf8');
    const palette=css.match(/@media \(min-width: 1280px\) \{\s*\/\* Same surface[^]*?\n\}/)?.[0];
    assert.ok(palette,'Desktop Home palette missing');
    assert.equal(createHash('sha256').update(palette).digest('hex'),'35d1bcea15ff43e5d9d5a94887ac33102756ecebe23c89dbceb02bc2a0e6767b');
    await evaluate(`(()=>{const s=document.createElement('style');s.textContent=${JSON.stringify(palette)};document.head.append(s)})()`);
    // Same for the pinned owner-approved desktop geometry of 25.12.2026. The three
    // card values live in HomeScreen's inline style, so they need !important here.
    // Older baselines keep their own control gap, normalized below; references compared without that step take the new one.
    const layout=css.match(/ \.home-screen-root\{height:100%[^]*?max-width:432px;min-width:0\}/)?.[0];
    assert.ok(layout,'Desktop Home layout missing');
    assert.equal(createHash('sha256').update(layout).digest('hex'),'e2127b1551c68f3bb55dfa6ac8d6e5e8463b3ef6ae8b1ac51143fff5b2301e45');
    const card='.home-screen-root .desktop-home-arena{padding:36px 28px!important;gap:26px!important}.home-screen-root .desktop-home-arena h1{font-size:clamp(2.65rem,3.4vw,3.25rem)!important}.home-screen-root .desktop-home-play{width:63%!important}';
    await evaluate(`(()=>{const s=document.createElement('style');s.textContent=${JSON.stringify((options.historicalHomeGap===false?layout:layout.replace(/^ \.home-screen-root \.home-desktop-controls\{.*\}$/m,''))+card)};document.head.append(s)})()`);
   }
   // These historical mobile milestones compare the old desktop control
   // position byte-for-byte. Normalize only the approved control gap here;
   // homeControlsOnly measures and captures the real, unmodified layout.
   const historicalDesktopHome=options.historicalHomeGap!==false&&!exactHomeBaseline&&verify&&phase==='after'&&width>=1280&&name==='home';
   if(historicalDesktopHome)await evaluate("(()=>{const s=document.createElement('style');s.id='historical-home-gap';s.textContent='.home-screen-root .home-desktop-controls{top:0!important}';document.head.append(s)})()");
   // Compare the historic Home at its approved 240px sidebar width; the new 224px
   // rail is checked separately against the real, unmodified desktop Analysis layout.
   const historicalSidebar = verify && phase==='after' && width>=1280 && name==='home';
   if(historicalSidebar)await evaluate("(()=>{const s=document.createElement('style');s.id='historical-sidebar-width';s.textContent='#root aside[data-site-sidebar] {width:240px;min-width:240px;max-width:240px;transition:none!important}';document.head.append(s)})()");
   // Text already painted before a style above moved the board can keep its old subpixel
   // glyph raster. Rebuild the route the same way in both phases, then compare every pixel.
   if(width>=1280&&name==='home')await evaluate(`(async()=>{
    const root=document.querySelector('.home-screen-root'),frames=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))),display=root.style.display;
    root.style.display='none';await frames();root.style.display=display;await frames();
    await Promise.all([...document.images].filter(img=>img.getClientRects().length).map(img=>img.decode().catch(()=>{})));await frames();
   })()`);
   let image;
   try{image=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});}
   finally{if(historicalDesktopHome)await evaluate("document.getElementById('historical-home-gap').remove()");}
   await writeFile(join(captureRoot,phase+'-'+key+'.png'),Buffer.from(image.data,'base64'));
   // Desktop search is a newly covered state with no historical screenshot.
   if(exactHomeBaseline || width<1280 || name==='play-desktop-search' || name==='home-round4'){
    if(historicalSidebar)await evaluate("document.getElementById('historical-sidebar-width').remove()");
    return;
   }
   const metrics=await evaluate(`(()=>{
    const brand=document.querySelector('aside [aria-label="Chessaz.de"]');
    const spans=[...brand.children],word=spans.find(e=>e.getClientRects().length&&e.querySelector('.sidebar-brand-silver')),king=spans.find(e=>e.querySelector('img[src="/brand/sidebar-king.svg"]'));
    const silver=word.querySelector('.sidebar-brand-silver'),de=word.querySelector('.sidebar-brand-de'),dot=silver.lastElementChild,img=king.querySelector('img'),sheen=king.querySelector('.sidebar-king-sheen');
    const box=e=>{const r=e.getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height}};
    const style=(e,keys)=>Object.fromEntries(keys.map(k=>[k,getComputedStyle(e)[k]]));
    const m=new DOMMatrix(getComputedStyle(king).transform);
    const replacement=brand.closest('aside').querySelector('nav a[href="/spieler"], nav a[href="/world-chat"]');
    const menu=[...brand.closest('aside').querySelectorAll('a.site-nav-link.sidebar-item, button.site-nav-link.sidebar-item')].filter(e=>e.getClientRects().length).map(box);
    return {menu,navSlot:replacement?box(replacement):null,word:box(word),king:box(king),text:word.textContent,visibleWords:spans.filter(e=>e.getClientRects().length&&e.querySelector('.sidebar-brand-silver')).length,dot:dot.textContent,dotRatio:parseFloat(getComputedStyle(dot).fontSize)/parseFloat(getComputedStyle(silver).fontSize),deMargin:getComputedStyle(de).marginLeft,kingX:m.m41,kingY:m.m42,kingTop:king.getBoundingClientRect().top,src:img.getAttribute('src'),styles:{word:style(word,['fontFamily','fontSize','fontWeight','letterSpacing','lineHeight']),silver:style(silver,['backgroundImage','color']),de:style(de,['backgroundImage','color','fontSize']),king:style(king,['opacity','filter']),img:style(img,['objectFit','opacity','filter','width','height']),sheen:style(sheen,['backgroundImage','backgroundSize','backgroundPosition','maskImage','opacity','animationName'])}};
   })()`);
   const geometryPath=join(captureRoot,phase+'-'+key+'-wordmark.json');
   await writeFile(geometryPath,JSON.stringify(metrics,null,2));
   if(historicalSidebar)await evaluate("document.getElementById('historical-sidebar-width').remove()");
   if(!verify||phase!=='after')return;
   const previous=JSON.parse(await readFile(join(captureRoot,'before-'+key+'-wordmark.json'),'utf8'));
   assert.ok(metrics.visibleWords===1&&metrics.text===previous.text&&metrics.text==='Chessaz.de'&&metrics.dot==='.'&&Math.abs(metrics.dotRatio-.8)<.001&&metrics.deMargin==='-1px'&&metrics.king.width===28&&metrics.king.height===56&&metrics.kingX===-5&&metrics.kingY===-6,'approved desktop wordmark geometry '+JSON.stringify(metrics));
   assert.equal(metrics.kingTop,previous.kingTop,'king vertical position changed');
   assert.equal(metrics.src,previous.src,'king artwork source changed');
   // Each fixture uses an independent ephemeral Vite port. Verify the exact
   // same-origin SVG mask when capturing, then compare its path, not the port.
   const normalizedMask=mask=>{
    const match=/^url\("http:\/\/127\.0\.0\.1:\d+\/brand\/sidebar-king\.svg"\)$/.exec(mask);
    assert.ok(match,'unexpected king mask URL '+mask);
    return '/brand/sidebar-king.svg';
   };
   const normalizedStyles=styles=>({...styles,sheen:{...styles.sheen,maskImage:normalizedMask(styles.sheen.maskImage)}});
   assert.deepEqual(normalizedStyles(metrics.styles),normalizedStyles(previous.styles),'wordmark and king styling changed outside approved spacing');
   // Play intentionally has a new calm lobby; keep its wordmark checks and Home's exact pixel check.
   if(name==='play-idle')return;
   // Allow two tightly bounded rectangles, never the whole sidebar or page.
   // Two pixels of padding cover glyph antialiasing at fractional CSS positions.
   const regions=['word','king'].map(part=>({left:Math.floor(Math.min(previous[part].left,metrics[part].left))-2,top:Math.floor(Math.min(previous[part].top,metrics[part].top))-2,right:Math.ceil(Math.max(previous[part].right,metrics[part].right))+2,bottom:Math.ceil(Math.max(previous[part].bottom,metrics[part].bottom))+2}));
   assert.ok(regions.every(r=>r.left>=0&&r.top>=0&&r.right<=240&&r.bottom<=76&&r.right>r.left&&r.bottom>r.top),'wordmark bounds escaped approved desktop header '+JSON.stringify(regions));
   // Only the owner-approved Spieler -> World Chat slot may change. The
   // rest of the rail and the Home canvas remain subject to exact comparison.
   for(const box of [previous.navSlot,metrics.navSlot].filter(Boolean)){
    const slot={left:Math.floor(box.left)-2,top:Math.floor(box.top)-2,right:Math.ceil(box.right)+2,bottom:Math.ceil(box.bottom)+2};
    assert.ok(slot.left>=0&&slot.right<=240&&slot.top>=76&&slot.bottom<height&&slot.bottom-slot.top<=72,'Navigation slot outside its allowed bounds: '+JSON.stringify(slot));
    regions.push(slot);
   }
   // The approved desktop menu finish changes paint only, never the navigation geometry.
   const unchangedMenu=m=>m.menu.filter(box=>JSON.stringify(box)!==JSON.stringify(m.navSlot));
   assert.deepEqual(unchangedMenu(metrics),unchangedMenu(previous),'Side menu button geometry changed outside the previously approved navigation slot');
   for(const box of [...previous.menu,...metrics.menu]){
    const pad=17;
    assert.ok(box.left>=0&&box.right<=240&&box.top>=76&&box.bottom<=height,'Menu button outside its allowed bounds '+JSON.stringify(box));
    regions.push({left:Math.max(0,Math.floor(box.left)-pad),top:Math.max(76,Math.floor(box.top)-pad),right:Math.min(240,Math.ceil(box.right)+pad),bottom:Math.min(height,Math.ceil(box.bottom)+pad)});
   }
   const before=await readFile(join(captureRoot,'before-'+key+'.png'),'base64');
   const diff=await evaluate(`(async()=>{
    const load=async data=>{const img=new Image();img.src='data:image/png;base64,'+data;await img.decode();const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0);return {width:c.width,height:c.height,pixels:ctx.getImageData(0,0,c.width,c.height).data};};
    const [a,b]=await Promise.all([load(${JSON.stringify(before)}),load(${JSON.stringify(image.data)})]);
    if(a.width!==b.width||a.height!==b.height)throw Error('Screenshot dimensions changed');
    const regions=${JSON.stringify(regions)};let changed=0,outside=0,firstOutside=null,lastOutside=null,maxDelta=0;
    for(let i=0;i<a.pixels.length;i+=4){if(a.pixels[i]===b.pixels[i]&&a.pixels[i+1]===b.pixels[i+1]&&a.pixels[i+2]===b.pixels[i+2]&&a.pixels[i+3]===b.pixels[i+3])continue;changed++;const p=i/4,x=p%a.width,y=Math.floor(p/a.width);if(!regions.some(r=>x>=r.left&&x<r.right&&y>=r.top&&y<r.bottom)){outside++;firstOutside??={x,y};lastOutside={x,y};for(let c=0;c<4;c++)maxDelta=Math.max(maxDelta,Math.abs(a.pixels[i+c]-b.pixels[i+c]));}}
    return {width:a.width,height:a.height,changed,outside,firstOutside,lastOutside,maxDelta};
   })()`);
   await writeFile(join(captureRoot,'after-'+key+'-wordmark-diff.json'),JSON.stringify({regions,diff},null,2));
   assert.equal(diff.outside,0,'Unapproved desktop pixel change '+key+' '+JSON.stringify({regions,diff}));
  };

  if(homeControlsOnly){
   const fixtureUrl=new URL('sections-fixture',server.resolvedUrls.local[0]).href;
   for(const [width,height]of[[1366,900],[1440,900],[1920,1080],[375,844]]){
    const mobile=width<768;
    await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
    await cdp('Page.navigate',{url:fixtureUrl});
    await wait(`location.href===${JSON.stringify(fixtureUrl)}&&document.querySelector('${mobile?'.mobile-home-board-frame':'.home-board-frame:not(.mobile-home-board-frame)'} [data-square]')`);
    await evaluate('document.fonts.ready');
    await evaluate("Promise.all([...document.images].filter(img=>img.getClientRects().length).map(img=>img.decode().catch(()=>{})))");
    await evaluate(`(()=>{const s=document.createElement('style');s.textContent='*,*::before,*::after{animation:none!important;transition:none!important}';document.head.append(s);})()`);
    if(!mobile){
     const metric=await evaluate(`(()=>{const board=document.querySelector('.home-board-frame:not(.mobile-home-board-frame)').getBoundingClientRect();const button=document.querySelector('.home-desktop-controls button').getBoundingClientRect();return {width:innerWidth,height:innerHeight,boardWidth:board.width,boardHeight:board.height,gap:button.top-board.bottom};})()`);
     measurements.push(metric);
     if(verify)assert.ok(metric.gap===-2,JSON.stringify(metric));
    }
    await pause(120);await captureMobileMilestone('home-round4',width,height);
   }
   assert.deepEqual(exceptions,[],'Home controls browser runtime errors');
   return measurements;
  }

  if(homePolishOnly){
   const capture=captureMobileMilestone;
   const fixtureUrl=new URL('sections-fixture',server.resolvedUrls.local[0]).href;
   // Do not let the baseline document satisfy the candidate's readiness check.
   await cdp('Page.navigate',{url:'about:blank'});
   await wait("location.href==='about:blank'");
   // Paint desktop before any mobile resize or animation changes the compositor history.
   for(const [width,height]of[[1440,900],[768,1024],[360,640],[430,640],[430,701],[767,844],[360,780],[375,780],[390,844],[393,700],[393,723],[412,780],[430,932],[360,580]]){
    // The second reference commit covers desktop only. Mobile and tablet use the first reference.
    if(options.desktopReferenceOnly && width<1280)continue;
    const mobile=width<768;
    await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
    await cdp('Page.navigate',{url:fixtureUrl});
    await wait(`location.href===${JSON.stringify(fixtureUrl)}&&document.querySelector('.home-screen-root .home-board [data-square]')`);
    await evaluate("import('/src/components/schachTreff/moderation.css').then(()=>true)");
    await evaluate('document.fonts.ready');
    await evaluate("Promise.all([...document.images].filter(img=>img.getClientRects().length).map(img=>img.decode().catch(()=>{})))");
    await evaluate(`(()=>{const s=document.createElement('style');s.textContent='*,*::before,*::after{animation:none!important;transition:none!important}';document.head.append(s);})()`);
    await pause(120);await capture('home',width,height);
    if(!mobile)continue;
    const metric=await evaluate(`(()=>{const root=document.querySelector('[data-mobile-home-stack]'),brand=document.querySelector('.chess-arena-reference-title'),word=brand.querySelector('.mobile-home-wordmark'),king=brand.querySelector('img'),board=root.querySelector('.home-board + nav').previousElementSibling,nav=board.nextElementSibling,dock=document.querySelector('[data-mobile-app-nav]'),ornament=document.querySelector('.mobile-home-engraving'),r=e=>e.getBoundingClientRect(),visible=!!ornament?.getClientRects().length,diamond=ornament?.querySelector('.mobile-home-engraving-diamond'),line=ornament?.querySelector('.mobile-home-engraving-line'),sheen=ornament?.querySelector('.mobile-home-engraving-sheen');return {width:innerWidth,height:innerHeight,above:r(visible?ornament:brand).top-r(root).top,boardWidth:r(board).width,boardTop:r(board).top,boardHeight:r(board).height,boardBottom:r(board).bottom,navTop:r(nav).top,navBottom:r(nav).bottom,dockTop:r(dock).top,brandBottom:r(brand).bottom,wordTop:r(word).top,kingTop:r(king).top,ornamentTop:visible?r(ornament).top:null,diamondSize:visible?(diamond.getBBox?.().width??diamond.offsetWidth):null,lineWidth:visible?r(line).width:null,leftTip:visible?r(line).left:null,rightTip:visible?r(ornament.querySelector('.mobile-home-engraving-right')||line).right:null,wordLeft:r(word.querySelector('.mobile-home-brand-name')).left,kingRight:r(brand.querySelector('.mobile-home-king')).right,lineHeight:visible?r(line).height:null,font:getComputedStyle(word).fontSize,dotFont:parseFloat(getComputedStyle(word.querySelector('.mobile-home-brand-dot')).fontSize),kingWidth:r(king).width,kingHeight:r(king).height,visible,hidden:ornament?.getAttribute('aria-hidden'),distance:visible?r(word).top-r(ornament).bottom:null,overflow:root.scrollWidth-root.clientWidth,documentWidth:document.documentElement.scrollWidth,animation:visible?getComputedStyle(line).animationName:null,diamondAnimation:visible?getComputedStyle(diamond).animationName:null,sheenAnimation:sheen?getComputedStyle(sheen).animationName:null};})()`);
    measurements.push(metric);
    if(verify){
     assert.equal(metric.visible,height>580);assert.equal(metric.hidden,'true');assert.ok(metric.overflow<=1&&metric.documentWidth<=width+1,JSON.stringify(metric));
     if(metric.visible){assert.ok(metric.distance>=14&&metric.distance<=(exactHomeBaseline?23:20),JSON.stringify(metric));assert.equal(metric.diamondSize,20);assert.ok(metric.lineWidth>0 && Math.abs(metric.leftTip-metric.wordLeft)<1 && Math.abs(metric.rightTip-metric.kingRight)<1,JSON.stringify(metric));assert.equal(metric.lineHeight,1);assert.equal(metric.animation,'none');assert.equal(metric.diamondAnimation,'none');assert.equal(metric.sheenAnimation,'none');}
    }
    await evaluate("document.documentElement.setAttribute('data-schach-treff-unread','')");
    await capture('home-unread',width,height);
    if(verify&&height>580&&width!==375){
     await evaluate("document.head.lastElementChild.remove()");
     await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
     const motion=await evaluate(`(()=>{const o=document.querySelector('.mobile-home-engraving'),a=getComputedStyle(o.querySelector('.mobile-home-engraving-line')),b=getComputedStyle(o.querySelector('.mobile-home-engraving-diamond')),c=getComputedStyle(o.querySelector('.mobile-home-engraving-sheen'));return {line:a.animationDuration,lineNames:a.animationName,delay:a.animationDelay,diamond:b.animationDuration,sheen:c.animationDuration,sheenDelay:c.animationDelay,iterations:[a.animationIterationCount,b.animationIterationCount,c.animationIterationCount]};})()`);
     assert.deepEqual(motion,{line:'4s',lineNames:'mobileHomeEngravingDrawLeft',delay:'0.6s',diamond:'0.6s',sheen:'1.2s',sheenDelay:'2s',iterations:['1','1','1']});
     await pause(4750);await capture('home-entrance-complete',width,height);
     await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
    }
   }
   assert.deepEqual(exceptions,[],'Home polish browser runtime errors');
   if(captureRoot)await writeFile(join(captureRoot,phase+'-home-measurements.json'),JSON.stringify(measurements,null,2));
   return measurements;
  }

  // A separate fixture mode keeps the existing section regression unchanged.
  if(playOnly){
   const snapshot=captureMobileMilestone;
   const settled=async()=>{
    await evaluate('document.fonts.ready');
    await evaluate("Promise.all([...document.images].filter(img=>img.getClientRects().length).map(img=>img.decode().catch(()=>{})))");
    await pause(120);
   };
   const measure=()=>evaluate(`(()=>{
    const r=s=>document.querySelector(s).getBoundingClientRect();
    const root=document.querySelector('.play-lobby-screen'),route=document.querySelector('[data-route-scroll]');
    const wrapper=document.querySelector('.play-lobby-board'),board=wrapper.getBoundingClientRect(),panel=r('.mobile-arena-panel'),nav=r('[data-mobile-app-nav]'),content=route.getBoundingClientRect(),style=getComputedStyle(root),edge=getComputedStyle(wrapper,'::after');
    const piece=wrapper.querySelector('[data-piece-square="a2"] img'),square=wrapper.querySelector('[data-square="a2"]:not([data-piece-square])');
    const available=Math.max(0,nav.top-content.top-panel.height-15-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom));
    return {above:board.top-content.top,below:nav.top-panel.bottom,gap:panel.top-board.bottom,boardWidth:board.width,boardHeight:board.height,boardTop:board.top,panelBottom:panel.bottom,navTop:nav.top,contentTop:content.top,panelHeight:panel.height,available,edge:edge.backgroundImage,edgePadding:edge.padding,edgePointer:edge.pointerEvents,pieceRatio:piece&&square?piece.getBoundingClientRect().width/square.getBoundingClientRect().width:null,scrollable:root.scrollHeight>root.clientHeight+1||route.scrollHeight>route.clientHeight+1};
   })()`);
   const boardOverlay=async selector=>{
    const rects=await evaluate(`(()=>{const b=document.querySelector('.play-lobby-board').getBoundingClientRect(),o=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return ['top','left','width','height'].map(k=>Math.abs(b[k]-o[k]));})()`);
    assert.ok(rects.every(n=>n<=1),'Overlay must stay over the board: '+JSON.stringify(rects));
   };
   for(const [width,height]of[[360,780],[390,844],[430,932],[360,640],[390,716],[768,1024],[1023,900],[1440,900]]){
    const mobile=width<768;
    await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
    await cdp('Page.navigate',{url:server.resolvedUrls.local[0]+'sections-fixture'});
    await wait('typeof window.fixtureNavigate==="function"');
    // Freeze decorative animation only in this test for reproducible pixel comparisons.
    await evaluate(`(()=>{const s=document.createElement('style');s.textContent='*,*::before,*::after{animation:none!important;transition:none!important}';document.head.append(s);})()`);
    await wait(mobile?"document.querySelector('.mobile-home-brand-domain')?.getClientRects().length":"document.querySelector('.desktop-home-arena')?.getClientRects().length");
    await settled();await snapshot('home',width,height);
    const home=mobile?await evaluate(`(()=>{const b=document.querySelector('.home-board:not(.home-board-frame)'),piece=b.querySelector('[data-piece-square="a2"] img'),square=b.querySelector('[data-square="a2"]:not([data-piece-square])');return {homeWidth:b.getBoundingClientRect().width,homeRatio:piece&&square?piece.getBoundingClientRect().width/square.getBoundingClientRect().width:null};})()`):null;
    if(verify&&mobile){
     const colors=await evaluate(`(()=>{const d=document.querySelector('.mobile-home-brand-domain'),p=d.querySelector('.mobile-home-brand-dot');return [getComputedStyle(d).color,getComputedStyle(p).color];})()`);
     assert.deepEqual(colors,['rgb(226, 191, 160)','rgb(226, 191, 160)']);
    }
    await evaluate("window.fixtureNavigate('/play')");
    await wait("document.querySelector('.play-lobby-board [data-square]') && document.querySelector("+(mobile?"'.mobile-arena-panel'":"'.arena-start-game'")+")");
    await settled();await snapshot('play-idle',width,height);
    if(!mobile){
     if(verify){
      await evaluate("document.querySelector('.arena-start-game').click()");
      await wait("document.querySelector('.chessaz-search-mobile')?.getClientRects().length");
      await evaluate("document.querySelector('.chessaz-search-mobile__emblem img').decode()");
      assert.ok(await evaluate("document.querySelector('.chessaz-search-mobile__emblem img').naturalWidth > 0"));
      await settled();await snapshot('play-desktop-search',width,height);
      await evaluate("document.querySelector('.chessaz-search-mobile__cancel').click()");
      await wait("!document.querySelector('.chessaz-search-mobile')");
     }
     continue;
    }
    const metric={...await measure(),...home};measurements.push({width,height,...metric});
    if(verify){
     assert.ok(metric.gap>=14&&metric.gap<=16,'Board/panel gap '+JSON.stringify(metric));
     assert.ok(Math.abs(metric.boardWidth-metric.boardHeight)<=1,'Square board '+JSON.stringify(metric));
     assert.ok(Math.abs(metric.above-metric.below)<=2,'Unbalanced composition '+JSON.stringify(metric));
     assert.ok(metric.above>=-1&&metric.below>=-0.01&&!metric.scrollable,'Content clipped or scrollable '+JSON.stringify(metric));
     assert.ok(metric.panelBottom<=metric.navTop,'Panel overlaps nav '+JSON.stringify(metric));
     if(height===780||height===844||height===932||metric.available>=metric.homeWidth-1)
      assert.ok(Math.abs(metric.boardWidth-metric.homeWidth)<=1,'Lobby/Home board width '+JSON.stringify(metric));
     else assert.ok(Math.abs(metric.boardWidth-Math.min(width-4,metric.available))<=1,'Overlap-safe cap '+JSON.stringify(metric));
     assert.match(metric.edge,/linear-gradient\(rgb\(176, 140, 96\), rgb\(92, 66, 40\)\)|linear-gradient\(to bottom, rgb\(176, 140, 96\), rgb\(92, 66, 40\)\)/);
     assert.equal(metric.edgePadding,'1px');assert.equal(metric.edgePointer,'none');
     assert.ok(metric.pieceRatio&&metric.homeRatio&&Math.abs(metric.pieceRatio/metric.homeRatio-1)<=.01,'Piece ratio differs from Home '+JSON.stringify(metric));
    }
    await evaluate("document.querySelector('.mobile-arena-start').click()");
    await wait("document.querySelector('.chessaz-search-mobile')?.getClientRects().length");
    await evaluate("document.querySelector('.chessaz-search-mobile__emblem img')?.decode()");
    await settled();await snapshot('play-searching',width,height);
    if(verify){
     await boardOverlay('.chessaz-search-mobile');
     const search=await measure();
     const searchColors = await evaluate(`(() => {
       const board = getComputedStyle(document.querySelector('.play-lobby-board'), '::after');
       const emblem = document.querySelector('.chessaz-search-mobile__emblem');
       const art = emblem.querySelector('img');
       const emblemBox = emblem.getBoundingClientRect();
       const panel = document.querySelector('.chessaz-search-mobile__panel');
       const panelStyle = getComputedStyle(panel);
       const wordmark = document.querySelector('.chessaz-search-mobile__eyebrow');
       const cancel = document.querySelector('.chessaz-search-mobile__cancel');
       return {
         neutralTimer: getComputedStyle(document.querySelector('.chessaz-search-mobile__clock svg')).color,
         board: board.backgroundColor, panel: panelStyle.borderTopColor, frameWidth: board.paddingTop,
         circle: getComputedStyle(emblem).borderRadius, square: Math.abs(emblemBox.width - emblemBox.height) < 1,
         loaded: art.complete && art.naturalWidth > 0, wordmark: wordmark.textContent,
         cancelFits: cancel.getBoundingClientRect().bottom <= panel.getBoundingClientRect().bottom,
         touchHeight: cancel.getBoundingClientRect().height,
       };
     })()`);
     assert.deepEqual({...searchColors, touchHeight: searchColors.touchHeight >= 44}, {
       neutralTimer:'rgb(223, 227, 232)', board:'rgba(190, 198, 208, 0.4)',
       panel:'rgba(190, 198, 208, 0.4)', frameWidth:'1px', circle:'50%', square:true,
       loaded:true, wordmark:'chessaz.de', cancelFits:true, touchHeight:true,
     });
     for(const k of ['above','below','gap','boardWidth'])assert.ok(Math.abs(search[k]-metric[k])<=1,'Search moved layout: '+k);
    }
    await evaluate("document.querySelector('.chessaz-search-mobile__cancel').click()");
    await wait("!document.querySelector('.chessaz-search-mobile')");
    if(verify)assert.equal((await measure()).edge,metric.edge,'Cancel restores the bronze lobby frame');
    if(verify&&width===390){
     await evaluate("document.querySelector('.mobile-arena-more').click()");
     await wait("document.querySelector('.mobile-time-dialog[open]')");
     await evaluate("document.querySelector('.mobile-time-close').click()");
     await wait("!document.querySelector('.mobile-time-dialog')");
     await evaluate("document.querySelector('.mobile-arena-footer button').click()");
     await wait("document.getElementById('mobile-time-invite-title')");
     const primaryStyle = () => evaluate(`(() => {
       const s = getComputedStyle(document.querySelector('.mobile-friend-primary'));
       return [s.animationName,s.backgroundImage,s.color,s.borderTopColor,s.boxShadow];
     })()`);
     const createStyle = await primaryStyle();
     await evaluate("document.querySelector('.mobile-friend-primary').click()");
     await wait("document.querySelector('.mobile-friend-primary').disabled");
     assert.deepEqual((await primaryStyle()).slice(2,4),['rgb(128, 134, 141)','rgba(255, 255, 255, 0.08)']);
     await evaluate("window.fixtureSocketEvent('private_room_created',{roomId:'qa-invitation',timeControl:'3+0'})");
     await wait("document.querySelector('.mobile-friend-sheet input[readonly]')?.value.endsWith('room=qa-invitation')");
     assert.deepEqual(await primaryStyle(),createStyle,'Copy has the same static metallic style as Create invitation');
     assert.equal(createStyle[0],'none');
     await settled();await snapshot('play-invitation-ready',width,height);
     await evaluate("document.getElementById('mobile-time-invite-title').closest('[role=dialog]').querySelector('button').click()");
     await wait("!document.getElementById('mobile-time-invite-title')");
     await evaluate("window.fixtureNavigate('/play?room=qa-private-room')");
     await wait("document.querySelector('.play-lobby-screen').innerText.includes('Joining private room...')");
     const privateOverlay=await evaluate(`(()=>{const b=document.querySelector('.play-lobby-board'),overlay=[...b.parentElement.children].find(e=>e!==b&&e.textContent.includes('Joining private room...'));if(!overlay)throw Error('Missing private overlay');overlay.setAttribute('data-fixture-private-overlay','');return true;})()`);
     assert.ok(privateOverlay);await boardOverlay('[data-fixture-private-overlay]');
     await evaluate("window.fixtureSocketEvent('join_failed',{reason:'room_not_found'})");
     await wait("document.querySelector('.play-lobby-screen').innerText.includes('Room not found or expired.')");
     assert.ok(await evaluate(`(()=>{const board=document.querySelector('.play-lobby-board'),toast=[...board.parentElement.children].find(e=>e.textContent==='Room not found or expired.');if(!toast)return false;const b=board.getBoundingClientRect(),t=toast.getBoundingClientRect();return t.top>=b.top&&t.bottom<=b.bottom&&t.left>=b.left&&t.right<=b.right;})()`),'Join error toast must stay on the board');
    }
   }
   if(verify){
    // Check the approved static circle outside of screenshot animation overrides.
    await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
    await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
    await cdp('Page.navigate',{url:server.resolvedUrls.local[0]+'sections-fixture'});
    await wait('typeof window.fixtureNavigate==="function"');
    await evaluate("window.fixtureNavigate('/play')");
    await wait("document.querySelector('.mobile-arena-start')?.getClientRects().length");
    await evaluate("document.querySelector('.mobile-arena-start').click()");
    await wait("document.querySelector('.chessaz-search-mobile')?.getClientRects().length");
    const emblemStyle = () => evaluate(`(() => {
      const emblem = document.querySelector('.chessaz-search-mobile__emblem');
      const style = getComputedStyle(emblem);
      const halo = getComputedStyle(emblem,'::after');
      return [style.animationName, style.boxShadow, halo.content, halo.animationName];
    })()`);
    assert.deepEqual(await emblemStyle(), ['none','none','none','none'], 'Search circle has no glow');
    await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
    assert.deepEqual(await emblemStyle(), ['none','none','none','none'], 'Search circle stays static');

    // Use the fixture's existing language provider. Override only its initial
    // test-local storage write, then navigate normally; no app configuration changes.
    const chipsFit=async(language)=>{
     const chips=await evaluate(`(()=>[...document.querySelectorAll('.mobile-arena-times button,.mobile-time-dialog[open] .mobile-time-options button')].map(b=>{const r=b.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(b);const s=getComputedStyle(b);return {label:b.textContent,width:r.width,height:r.height,font:parseFloat(s.fontSize),nowrap:s.whiteSpace==='nowrap',fits:[...range.getClientRects()].filter(t=>t.width>0).every(t=>t.left>=r.left-.5&&t.right<=r.right+.5)&&b.scrollWidth<=b.clientWidth+1};}))()`);
     assert.ok(chips.length>=5&&chips.every(c=>c.height>=44&&c.font>=13&&c.nowrap&&c.fits),'Time chip overflow '+language+' '+JSON.stringify(chips));
     assert.ok(Math.max(...chips.slice(0,5).map(c=>c.width))-Math.min(...chips.slice(0,5).map(c=>c.width))<=1,'Unequal time chips '+language);
    };
    for(const [language,width,height]of[['ru',360,640],['de',360,640],['en',360,640],['az',360,640],['tr',360,640],['ua',360,640],['ru',390,844]]){
     const script=await cdp('Page.addScriptToEvaluateOnNewDocument',{source:'{const set=Storage.prototype.setItem;Storage.prototype.setItem=function(key,value){return set.call(this,key,key==="app-language"?'+JSON.stringify(language)+':value);};}'});
     await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:2,mobile:true});
     await cdp('Page.navigate',{url:server.resolvedUrls.local[0]+'sections-fixture'});
     await wait('typeof window.fixtureNavigate==="function" && document.documentElement.lang==='+JSON.stringify(language==='ua'?'uk':language));
     await cdp('Page.removeScriptToEvaluateOnNewDocument',{identifier:script.identifier});
     await wait("document.querySelector('.home-board [data-square]')");await settled();
     if(language==='ru'&&width===390)await snapshot('home-ru-dpr2',width,height);
     await evaluate("window.fixtureNavigate('/play')");await wait("document.querySelector('.mobile-arena-more')");await settled();
     await chipsFit(language);
     await evaluate("document.querySelector('.mobile-arena-start').click()");
     await wait("document.querySelector('.chessaz-search-mobile')?.getClientRects().length");
     await settled();
     assert.ok(await evaluate(`(() => {
      const panel = document.querySelector('.chessaz-search-mobile__panel');
      return panel.scrollHeight <= panel.clientHeight + 1 && panel.scrollWidth <= panel.clientWidth + 1;
     })()`), 'Compact search panel overflows in ' + language);
     if(language==='ru')await snapshot('play-searching-ru-dpr2',width,height);
     await evaluate("document.querySelector('.chessaz-search-mobile__cancel').click()");
     await wait("!document.querySelector('.chessaz-search-mobile')");
     if(language==='ru')await snapshot('play-ru-default-dpr2',width,height);
     for(const index of [4,1,2,7,8]){
      await evaluate("document.querySelector('.mobile-arena-more').click()");await wait("document.querySelector('.mobile-time-dialog[open]')");await chipsFit(language);
      if(language==='ru'&&index===4)await snapshot('play-ru-more-dpr2',width,height);
      await evaluate('document.querySelectorAll(".mobile-time-options button")['+index+'].click()');await wait("!document.querySelector('.mobile-time-dialog')");await chipsFit(language);
      if(language==='ru'&&index===4)await snapshot('play-ru-3-plus-2-dpr2',width,height);
     }
    }
   }
   assert.deepEqual(exceptions,[],'Play browser runtime errors');
   if(captureRoot)await writeFile(join(captureRoot,phase+'-play-measurements.json'),JSON.stringify(measurements,null,2));
   return measurements;
  }
  for(const width of [1366,390]){
   const height=width===390?844:768;
   await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width===390});
   await cdp('Page.navigate',{url:server.resolvedUrls.local[0]+'sections-fixture'});await wait('typeof window.fixtureNavigate==="function"');
   for(const [name,path,heading]of[['Home','/',width===390&&verify?'Chessaz.de':'Chess Arena'],['Spieler','/spieler','Spieler'],['NRW','/region/nrw','Schach in Nordrhein-Westfalen'],['Spieltag','/spieltag','Spieltag'],['Vorbereitung','/vorbereitung','Vorbereitung']]){
    await evaluate('window.fixtureNavigate('+JSON.stringify(path)+')');await wait(`document.querySelector('main')?.innerText.includes(${JSON.stringify(heading)})`);
    if(name==='Spieler'){await fill('Nachname','Huseynov');await click('Suchen');await wait(`document.querySelector('.spieler-results button')`);await evaluate("document.querySelector('.spieler-results button').click()");await wait(`document.querySelector('.spieler-card')`);}
    if(name==='Spieltag')await wait(`document.querySelector('[aria-label="Mannschaftskampf"]')&&document.querySelectorAll('.spieltag-boards li').length===2`);
    if(name==='Vorbereitung'){
     if(verify)await wait("document.querySelector('.vorbereitung-page.section-page') && !document.getElementById('spieler-section-opponent')");
     await fill('Spielername','Huseynov, Sabir');
     await click('Spielerpartien laden');
     await wait(`document.body.innerText.includes('0 importierte Partien')`);
     await evaluate("document.querySelector('.preparation-position')?.closest('details')?.setAttribute('open','')");
     if(verify){
      await wait(`document.querySelector('.preparation-shared-board [data-piece-square="f1"] img')?.naturalWidth>0`);
      assert.match(await evaluate(`document.querySelector('.preparation-shared-board [data-piece-square="f1"] img').getAttribute('src')`),/\/pieces\/mobile\/neo\/wB\.svg$/);
     }
    }
    await evaluate('document.fonts.ready');await pause(120);
    const metric=await evaluate(`(()=>{const main=document.querySelector('main');const scrolling=[...main.querySelectorAll('*')].filter(e=>{const s=getComputedStyle(e);return /^(auto|scroll)$/.test(s.overflowY)&&e.clientHeight>0&&e.scrollHeight>e.clientHeight+1;});return{heading:[...main.querySelectorAll('h1')].filter(e=>e.getClientRects().length).map(e=>{const copy=e.cloneNode(true);copy.querySelectorAll('[aria-hidden="true"]').forEach(n=>n.remove());const content=copy.textContent.trim();const label=e.getAttribute('aria-label');return label&&label!==content?label+' [content: '+content+']':content}),width:innerWidth,height:innerHeight,documentWidth:document.documentElement.scrollWidth,documentHeight:document.documentElement.scrollHeight,scrollContainers:scrolling.map(e=>({tag:e.tagName,className:e.className,height:e.clientHeight,scrollHeight:e.scrollHeight})),boardBottom:document.querySelector('.home-screen-root .home-board')?.getBoundingClientRect().bottom};})()`);
    measurements.push({name,...metric});
    if(captureRoot){const image=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(join(captureRoot,phase+'-'+name.toLowerCase()+'-'+width+'.png'),Buffer.from(image.data,'base64'));await writeFile(join(captureRoot,phase+'-measurements.json'),JSON.stringify(measurements,null,2));}
    if(verify){assert.equal(metric.documentWidth<=width+1,true,name+' horizontal overflow '+JSON.stringify(metric));assert.deepEqual(metric.heading,[heading],name+' main heading');if(name!=='Home'||width===1366)assert.ok(metric.scrollContainers.length<=1,name+' nested vertical scroll '+JSON.stringify(metric));assert.ok(metric.documentHeight<=height+1,name+' body scroll competes with route '+JSON.stringify(metric));}
    if(verify&&name==='Home'&&width===390){
     const brand=await evaluate(`(()=>{const domain=document.querySelector('.mobile-home-brand-domain'),dot=domain.querySelector('.mobile-home-brand-dot');const d=getComputedStyle(domain),p=getComputedStyle(dot);return{color:d.color,dotColor:p.color,gradient:d.backgroundImage,clip:d.backgroundClip,dotFill:p.webkitTextFillColor,fill:d.webkitTextFillColor};})()`);
     assert.equal(brand.color,'rgb(226, 191, 160)');
     assert.equal(brand.dotColor,brand.color);
     assert.equal(brand.gradient,'linear-gradient(110deg, rgb(246, 226, 207), rgb(226, 191, 160) 45%, rgb(185, 140, 108))');
     assert.equal(brand.clip,'text');assert.equal(brand.dotFill,brand.fill);
    }
    if(verify&&name==='Home'&&width===1366){const bounds=await evaluate(`(()=>{const root=document.querySelector('.home-screen-root');const b=root.querySelector('.board-container');const controls=b.querySelector('.home-desktop-controls');return{root:root.getBoundingClientRect().bottom,board:b.getBoundingClientRect().bottom,controls:controls?.getBoundingClientRect().bottom,arena:root.querySelector('.desktop-home-arena').getBoundingClientRect().bottom,scroll:document.querySelector('main > div').scrollHeight,height:document.querySelector('main > div').clientHeight};})()`);assert.ok(bounds.scroll<=bounds.height+1,'Home page overflow '+JSON.stringify(bounds));assert.ok(bounds.root<=height+1&&bounds.board<=height+1&&bounds.controls<=height+1&&bounds.arena<=height+1,'Home clipped '+JSON.stringify(bounds));}
   }
  }
  if(verify){for(const [width,height]of[[1280,720],[1920,1080]]){await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await evaluate("window.fixtureNavigate('/')");await wait("document.querySelector('.home-screen-root')");await pause(100);const b=await evaluate(`(()=>{const s=document.querySelector('main > div'),board=document.querySelector('.home-screen-root .board-container'),arena=document.querySelector('.desktop-home-arena');return{page:document.documentElement.scrollHeight,height:innerHeight,scroll:s.scrollHeight,client:s.clientHeight,board:board.getBoundingClientRect().bottom,arena:arena.getBoundingClientRect().bottom,controls:document.querySelector('.home-desktop-controls').getBoundingClientRect().bottom};})()`);assert.ok(b.page<=height+1&&b.scroll<=b.client+1&&b.board<=height+1&&b.arena<=height+1&&b.controls<=height+1,'Home '+width+'x'+height+' overflow '+JSON.stringify(b));}}
  assert.deepEqual(exceptions,[],'Browser runtime errors');
  if(captureRoot)await writeFile(join(captureRoot,phase+'-measurements.json'),JSON.stringify(measurements,null,2));
  return measurements;
 }finally{try{ws?.close();}catch{}for(const p of pending.values())clearTimeout(p.timer);await server.close();}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 await checkSectionLayouts({root:process.env.SECTIONS_ROOT||process.cwd(),captureRoot:process.env.SECTIONS_CAPTURE,phase:process.env.SECTIONS_PHASE||'after',verify:process.env.SECTIONS_PHASE!=='before'});
 console.log('PASS section layout browser: headings, native scroll, 390/1366 widths and Home 1280x720/1366x768/1920x1080');
}
