// Real Chromium geometry and pixel-diff regression. Requires npm ci, git and Chromium.
// Owner-reviewed reference: 8a2f0f2. Mobile route content must remain pixel-identical apart from approved changes. Shared mobile navigation is tested separately.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdtemp,mkdir,readFile,writeFile,symlink,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';

const snapshot='87d40deb4dc09a4dc0816efafbd5da9e204d5d9d';
const page=[
 "import '/src/index.css';",
 "import React from 'react';import{createRoot}from'react-dom/client';",
 "import{MemoryRouter,Routes,Route,useNavigate,useLocation}from'react-router-dom';",
 "import{ThemeProvider}from'/src/context/ThemeContext.tsx';",
 "import{LanguageProvider}from'/src/context/LanguageContext.tsx';",
 "import Layout from'/src/components/Layout.tsx';",
 "import Settings from'/src/screens/SettingsScreen.tsx';",
 "import Profile from'/src/screens/ProfileScreen.tsx';",
 "localStorage.setItem('app-language','ru');",
 "function Shell(){window.qaNavigate=useNavigate();window.qaRoute=useLocation().pathname;return <Routes><Route element={<Layout/>}><Route path='/settings' element={<Settings/>}/><Route path='/profile' element={<Profile/>}/></Route></Routes>}",
 "createRoot(document.getElementById('root')).render(<ThemeProvider><LanguageProvider><MemoryRouter initialEntries={[new URLSearchParams(location.search).has('guest')?'/profile':'/settings']}><Shell/></MemoryRouter></LanguageProvider></ThemeProvider>);"
].join('\n');
function fixturePlugin(){
 return {name:'settings-profile-qa',enforce:'pre',
  transform(code,id){if(id.endsWith('/screens/ProfileScreen.tsx'))return code.replace('import.meta.env.VITE_PROFILE_V2','globalThis.__profileFixtureV2');},
  resolveId(id){
   if(id==='/__polish_qa.tsx')return id;
   if(/(?:^|\/)context\/AuthContext(?:\.tsx)?$/.test(id))return '\0qa-auth';
   if(/(?:^|\/)services\/supabase(?:\.ts)?$/.test(id))return '\0qa-db';
   if(/(?:^|\/)routeLoaders(?:\.ts)?$/.test(id))return '\0qa-preload';
  },
  load(id){
   if(id==='/__polish_qa.tsx')return page;
   if(id==='\0qa-auth')return "export function useAuth(){if(new URLSearchParams(location.search).has('guest'))return{user:null,profile:null,session:null,isLoading:false,signOut:async()=>{}};return{user:{id:'11111111-1111-4111-8111-111111111111',user_metadata:{username:'QA Player'}},profile:{username:'QA Player',ratingBlitz:1200,ratingRapid:1300,ratingBullet:1100,createdAt:'2025-01-01'},session:{access_token:'fixture-only'},isLoading:false,signOut:async()=>{}}}";
   if(id==='\0qa-db')return "export const supabase={from(){const q={select(){return q},or(){return q},eq(){return q},order(){return q},limit(){return q},maybeSingle(){return Promise.resolve({data:null,error:null})},then(ok,err){return Promise.resolve({data:[],error:null}).then(ok,err)}};return q}}";
   if(id==='\0qa-preload')return 'export const prefetchRoute=()=>{};export const scheduleNavigationPreload=()=>()=>{};';
  },
  configureServer(server){server.middlewares.use(async(req,res,next)=>{
   if(req.url?.split('?')[0]!=='/polish-qa')return next();
   res.setHeader('content-type','text/html');
   res.end(await server.transformIndexHtml('/polish-qa','<html lang="ru"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0"><div id="root"></div><script type="module" src="/__polish_qa.tsx"></script></body></html>'));
  });}
 };
}
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const dimensions=[[1366,900],[1366,768],[1440,900],[1920,1080],[1920,880]];
test('Settings/Profile browser geometry and strict mobile Profile and Settings shell',{timeout:420000},async t=>{
 let oldDir,chromeDir,chrome,ws,server;const pending=new Map();
 try{
  assert.ok(existsSync(resolve('node_modules')),'npm ci required');
  oldDir=await mkdtemp(join(tmpdir(),'chessaz-polish-before-'));
  execFileSync('bash',['-c','git archive '+snapshot+' tmp | tar -xf - -C '+JSON.stringify(oldDir)],{cwd:resolve('..'),timeout:40000});
  // Owner 28.12.2026: the closing motto line is gone from the profile; the rest of the snapshot stays the reference.
  const oldPassport=join(oldDir,'tmp/src/components/profile/MobilePlayerPassport.tsx'),oldSource=await readFile(oldPassport,'utf8');
  const withoutMotto=oldSource.replace(/\n *<footer [^\n]*tagline[^\n]*<\/footer>/,'');
  assert.notEqual(withoutMotto,oldSource);await writeFile(oldPassport,withoutMotto);
  const oldRoot=join(oldDir,'tmp');
  await symlink(resolve('node_modules'),join(oldRoot,'node_modules'),'dir');
  const binary=process.env.CHROME_BIN||['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);
  assert.ok(binary,'Chromium is required');
  chromeDir=await mkdtemp(join(tmpdir(),'chessaz-polish-chrome-'));
  chrome=spawn(binary,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-first-run','--disable-background-networking','--remote-allow-origins=*','--remote-debugging-port=0','--user-data-dir='+chromeDir,'about:blank'],{stdio:['ignore','ignore','pipe']});
  let errorLog='';chrome.stderr.on('data',v=>errorLog=(errorLog+v).slice(-5000));
  let port;
  for(let i=0;i<600;i++){if(chrome.exitCode!==null)throw Error(errorLog);try{port=Number((await readFile(join(chromeDir,'DevToolsActivePort'),'utf8')).split('\n')[0]);if(port)break}catch{}await pause(50)}
  assert.ok(port,errorLog);
  const target=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();
  ws=new WebSocket(target.find(x=>x.type==='page').webSocketDebuggerUrl);
  await new Promise((ok,bad)=>{ws.addEventListener('open',ok,{once:true});ws.addEventListener('error',bad,{once:true})});
  let serial=0;
  ws.addEventListener('message',({data})=>{const msg=JSON.parse(data),job=pending.get(msg.id);if(!job)return;pending.delete(msg.id);clearTimeout(job.timer);msg.error?job.reject(Error(JSON.stringify(msg.error))):job.resolve(msg.result)});
  const cdp=(method,params={})=>new Promise((resolve,reject)=>{const id=++serial,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP '+method+' timeout'))},60000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}))});
  const evaluate=async expression=>{const result=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw Error(JSON.stringify(result.exceptionDetails));return result.result.value};
  const wait=async expression=>{for(let i=0;i<200;i++){if(await evaluate('Boolean('+expression+')'))return;await pause(50)}throw Error('UI timeout '+expression+' '+String(await evaluate('document.body.innerText')).slice(0,500))};
  await cdp('Runtime.enable');await cdp('Page.enable');
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:"localStorage.setItem('app-language','ru');document.addEventListener('DOMContentLoaded',()=>{const s=document.createElement('style');s.textContent='*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}';document.head.appendChild(s)});"});
  const capture=process.env.SECTIONS_CAPTURE;if(capture)await mkdir(capture,{recursive:true});
  const results={before:{},after:{}};let baselineProfileMobile;
  let baselineNavHeight;
  const captureRoute = async (phase, artifactName) => {
   const measure=()=>evaluate("(()=>{const nav=document.querySelector('[data-mobile-app-nav]'),main=nav.nextElementSibling,route=main.querySelector('[data-route-scroll]'),n=nav.getBoundingClientRect(),r=route.getBoundingClientRect();return {height:n.height,top:n.top,bottom:n.bottom,routeBottom:r.bottom,padding:parseFloat(getComputedStyle(main).paddingBottom),viewport:innerHeight,rootFont:parseFloat(getComputedStyle(document.documentElement).fontSize)}})()");
   const actual=await measure();
   const near=(a,b)=>Math.abs(a-b)<=.1;
   // Independently verify the live route boundary; the approved shared bar now uses 74px.
   assert.ok(near(actual.height,phase==='before'?4.5*actual.rootFont:74)&&near(actual.bottom,actual.viewport)&&near(actual.routeBottom,actual.top)&&near(actual.padding,actual.height),'live mobile route/nav geometry '+JSON.stringify(actual));
   if(phase==='before')baselineNavHeight=actual.height;
   assert.ok(Number.isFinite(baselineNavHeight));
   const screenshot=async top=>(await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false,clip:{x:0,y:0,width:390,height:Math.floor(top),scale:1}})).data;
   if(phase==='before')return screenshot(actual.top);
   if(capture)await writeFile(join(capture,'after-'+artifactName+'-actual.png'),Buffer.from(await screenshot(actual.top),'base64'));
   // Restore ONLY the former bar height and matching main padding for the strict
   // Settings/Profile content comparison. No route styles or pixels are masked.
   const original=await evaluate(`(()=>{const nav=document.querySelector('[data-mobile-app-nav]'),main=nav.nextElementSibling,original=[nav.getAttribute('style'),main.getAttribute('style')];nav.style.height='${baselineNavHeight}px';main.style.paddingBottom='${baselineNavHeight}px';return original;})()`);
   try{
    await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
    const normalized=await measure();
    assert.ok(near(normalized.height,baselineNavHeight)&&near(normalized.routeBottom,normalized.top)&&near(normalized.padding,baselineNavHeight),'normalized route/nav geometry '+JSON.stringify(normalized));
    return await screenshot(normalized.top);
   }finally{
    await evaluate(`(()=>{const nav=document.querySelector('[data-mobile-app-nav]'),elements=[nav,nav.nextElementSibling];${JSON.stringify(original)}.forEach((style,i)=>style===null?elements[i].removeAttribute('style'):elements[i].setAttribute('style',style));})()`);
   }
  };
  for(const phase of ['before','after']){
   const root=phase==='before'?oldRoot:process.cwd();
   server=await createServer({root,configFile:false,cacheDir:join(tmpdir(),'chessaz-polish-cache-'+process.pid+phase),optimizeDeps:{include:['react','react-dom/client','react-router-dom','chess.js','lucide-react'],noDiscovery:true},plugins:[fixturePlugin(),react()],server:{host:'127.0.0.1',port:0,hmr:false,fs:{strict:false}},define:{'import.meta.env.VITE_SERVER_URL':JSON.stringify('https://fixture.invalid')}});
   await server.listen();
   const url=server.resolvedUrls.local[0]+'polish-qa';
   for(const [width,height] of (phase==='before'?[[1366,768],[1920,880],[390,844]]:[...dimensions,[390,844]])){
    // Unmount the previous React screen before Chrome changes the viewport.
    // Profile can keep the renderer busy when resized directly.
    await cdp('Page.navigate',{url:'about:blank'});
    await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<1024});
    await cdp('Page.navigate',{url});
    await wait("typeof window.qaNavigate==='function'&&!!document.querySelector('.settings-fixed-workspace')");
    await evaluate('document.fonts.ready');await pause(150);
    if (width>=1024 && phase==='before') {
     const geom=await evaluate("(()=>{const r=s=>document.querySelector(s).getBoundingClientRect();const a=r('.settings-fixed-workspace'),b=r('#settings-section-board'),mid=r('.settings-options-column > div:nth-child(2)'),last=r('#settings-section-background'),p=r('.settings-preview-column'),left=r('.settings-options-column'),pieces=r('#settings-section-pieces'),sound=r('#settings-section-sound'),board=r('#settings-preview-board'),stage=r('.settings-preview-stage');const gap=id=>{const s=document.querySelector('#settings-section-'+id+' section');return s.getBoundingClientRect().bottom-s.querySelector('.grid').getBoundingClientRect().bottom};return{top:b.top-a.top,bottom:a.bottom-last.bottom,gap1:mid.top-b.bottom,gap2:last.top-mid.bottom,previewTop:p.top-b.top,previewBottom:p.bottom-last.bottom,previewHeight:p.height,leftHeight:left.height,boardCardHeight:b.height,middleHeight:mid.height,backgroundHeight:last.height,piecesHeight:pieces.height,soundHeight:sound.height,configuredGap:parseFloat(getComputedStyle(document.querySelector('.settings-desktop-grid')).getPropertyValue('--settings-card-gap')),boardHeight:board.height,boardWidth:board.width,boardWithinStage:board.top>=stage.top-2&&board.bottom<=stage.bottom+2,boardGap:gap('board'),piecesGap:gap('pieces'),soundGap:gap('sound'),documentOverflow:document.documentElement.scrollHeight-innerHeight}})()");
     results[phase]['settings-'+width+'x'+height]=geom;
    }
    if (width>=1024 && phase==='after') {
     const hub = await evaluate(`(() => {
       const root=document.querySelector('[data-settings-desktop-shared]');
       const card=root?.querySelector('.settings-mobile-view');
       const a=root?.getBoundingClientRect(), b=card?.getBoundingClientRect();
       return {width:b?.width, center:a&&b&&Math.abs((a.left+a.right)-(b.left+b.right))/2,
         links:[...card?.querySelectorAll('[data-settings-link]')??[]].map(e=>e.dataset.settingsLink),
         oldGrid:!!document.querySelector('.settings-desktop-grid')};
     })()`);
     assert.ok(hub.width<=1100 && hub.center<=1);
     assert.deepEqual(hub.links,['board','pieces','background','presets','sound','time','language']);
     assert.equal(hub.oldGrid,false);
     assert.equal(await evaluate("document.querySelector('.settings-desktop-list').getBoundingClientRect().width"),340);
     assert.equal(await evaluate("document.querySelector('[aria-current=true][data-settings-link]')?.dataset.settingsLink"),'board');
     assert.equal(await evaluate("!!document.querySelector('.settings-desktop-detail .settings-spoke-back')"),false,'desktop board appearance has no back arrow');
     assert.equal(await evaluate("document.querySelectorAll('.settings-desktop-detail .settings-choices button[aria-pressed]').length>1"),true);
     if (width>=1366 && height>=900) {
      assert.equal(await evaluate(`(() => {
       const preview=document.querySelector('.settings-desktop-board-preview').getBoundingClientRect();
       const detail=document.querySelector('.settings-desktop-detail').getBoundingClientRect();
       return preview.top>=detail.top && preview.bottom<=detail.bottom && preview.right<=detail.right;
      })()`),true);
     }
     const urlBefore = await evaluate("window.qaRoute");
     assert.equal(urlBefore,'/settings');
     const captureDesktop = async view => {
      if (!capture) return;
      await pause(250);
      const data = (await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false})).data;
      await writeFile(join(capture,`settings-${view}-${width}x${height}.png`),Buffer.from(data,'base64'));
     };
     await captureDesktop('board');
     await evaluate("document.querySelector('[data-settings-link=language]').click()");
     await wait("!!document.querySelector('[data-settings-link=language][aria-current=true]')");
     assert.equal(await evaluate("window.qaRoute"),urlBefore);
     assert.equal(await evaluate("!!document.querySelector('.settings-desktop-detail .settings-choices button[aria-pressed=true]')"),true);
     await captureDesktop('language');
     await evaluate("document.querySelector('.settings-spoke-back').focus()");
     await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
     assert.equal(await evaluate("document.activeElement?.getAttribute('data-settings-link')"),'language');
     await evaluate("document.querySelector('.settings-spoke-back').click()");
     assert.equal(await evaluate("document.activeElement?.getAttribute('data-settings-link')"),'language');
    }
    if(width===1366||width===1920&&height===880||width===390){
     // The owner approved a redesign of mobile Settings content, not the
     // shared shell. Keep its exact dock/content boundary check above Profile's
     // strict pixel comparison. The new mobileSettingsPremium test owns the
     // contents, geometry, interactions and accessibility of the Settings hub.
     if(width===390&&phase==='after'){
      assert.equal(await evaluate("!!document.querySelector('[data-settings-mobile] .settings-hub')"),true);
      assert.equal(await evaluate("!!document.querySelector('.settings-command-center')"),false);
     }
     const image=width===390?await captureRoute(phase,'settings-390x844'):(await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false})).data;
     if(capture)await writeFile(join(capture,phase+'-settings-'+width+'x'+height+'.png'),Buffer.from(image,'base64'));
    }
    if(width>=1024||width===390){
     await evaluate("window.qaNavigate('/profile')");
     await wait("!!document.querySelector('.passport-rating')");
     await evaluate('document.fonts.ready');await pause(100);
     const profile=await evaluate("(()=>{const p=document.querySelector('.desktop-player-passport')||document.querySelector('.passport-identity').parentElement;const main=document.querySelector('main');return{signature:!!document.querySelector('.passport-signature'),copy:/ШАХМАТНЫЙ ПОЧЕРК|CHESS SIGNATURE/.test(document.body.innerText),scroll:main.scrollHeight-main.clientHeight,bottom:p.getBoundingClientRect().bottom,bottomFree:innerHeight-p.getBoundingClientRect().bottom,identityHeight:document.querySelector('.passport-identity').getBoundingClientRect().height,ratingHeight:document.querySelector('.passport-rating').getBoundingClientRect().height,nextHeight:document.querySelector('.passport-next').getBoundingClientRect().height,performanceHeight:document.querySelector('.passport-performance').getBoundingClientRect().height,rowGap1:document.querySelector('.passport-next').getBoundingClientRect().top-document.querySelector('.passport-identity').getBoundingClientRect().bottom,rowGap2:document.querySelector('.passport-achievements').getBoundingClientRect().top-document.querySelector('.passport-next').getBoundingClientRect().bottom,identityBlank:Math.max(0,document.querySelector('.passport-identity').getBoundingClientRect().bottom-document.querySelector('.passport-identity > .relative + div').getBoundingClientRect().bottom),sections:[...p.querySelectorAll(':scope > section')].map(s=>s.className.match(/passport-[a-z]+/)?.[0])}})()");
     results[phase]['profile-'+width+'x'+height]=profile;
     if(phase==='after'){
      assert.equal(profile.signature,false,'signature mounted at '+width);
      assert.equal(profile.copy,false,'signature shown at '+width);
      if(width>=1024){assert.ok(profile.scroll<=1,'Profile scrolled '+JSON.stringify(profile));assert.ok(profile.bottom<=height,'Profile clipped '+JSON.stringify(profile));assert.ok(profile.bottomFree>=16&&profile.bottomFree<=40,'Profile bottom margin '+JSON.stringify(profile));assert.ok(Math.abs(profile.identityHeight-profile.ratingHeight)<=2&&Math.abs(profile.nextHeight-profile.performanceHeight)<=2,'Profile paired heights '+JSON.stringify(profile));assert.ok(profile.rowGap1>=0&&profile.rowGap1<=16&&profile.rowGap2>=0&&profile.rowGap2<=16,'Profile rows gaps '+JSON.stringify(profile));}
     }
     if(width===390){
      // The owner approved a language selector in the passport header only.
      // Keep the former full-page pixel gate for every other profile element.
      if(phase==='after'){
       await wait("!!document.querySelector('.passport-language-control select')");
       if(capture) await captureRoute(phase,'profile-language-390');
       await evaluate("document.querySelector('.passport-language-control').style.display='none'");
      }
      let image;
      try{image=await captureRoute(phase,'profile-390');}
      finally{if(phase==='after')await evaluate("document.querySelector('.passport-language-control').style.removeProperty('display')");}
      if(phase==='before') baselineProfileMobile=image;
      else assert.equal(image,baselineProfileMobile,'mobile Profile differs outside the approved language selector');
      if(capture) await writeFile(join(capture,phase+'-profile-390.png'),Buffer.from(image,'base64'));
     }
     if((width===1366||width===1920&&height===880)&&capture){
      const image=(await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false})).data;
      await writeFile(join(capture,phase+'-profile-'+width+'x'+height+'.png'),Buffer.from(image,'base64'));
     }
    }
   }
   if (phase === 'after') await t.test('desktop sidebar language and shared Settings language spoke stay reachable', async () => {
    const visible = element => element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible';
    const visibleGroups = `[...document.querySelectorAll('aside [role=group][aria-label]')].filter(${visible})`;
    const visibleSettingsLinks = `[...document.querySelectorAll('.settings-mobile-view button')].filter(button => (${visible})(button) && button.textContent.includes('Изменить язык'))`;
    for (const width of [320, 390, 768, 1023, 1024, 1279, 1280, 1920]) {
     await cdp('Page.navigate', { url: 'about:blank' });
     await cdp('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 768 });
     await cdp('Page.navigate', { url });
     await wait("document.documentElement?.lang === 'ru' && !!document.querySelector('.settings-fixed-workspace')");
     assert.equal(await evaluate("!!document.querySelector('.settings-command-center')"), width >= 768 && width < 1024, 'command center mount at ' + width + 'px');
     assert.equal(await evaluate(`(${visibleGroups}).length + (${visibleSettingsLinks}).length`), width>=1024?2:1, `${width}px`);
     if (width < 1024) continue;
     const controls = await evaluate(`(${visibleGroups})[0] && [...(${visibleGroups})[0].querySelectorAll('button')].map(button => {
      const rect = button.getBoundingClientRect();
      const center = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return { name: button.getAttribute('aria-label'), pressed: button.getAttribute('aria-pressed'),
        reachable: button.tabIndex === 0 && button.contains(center) };
     })`);
     assert.deepEqual(controls.map(button => button.name), ['English', 'Deutsch', 'Azərbaycan', 'Türkçe', 'Українська', 'Русский']);
     assert.ok(controls.every(button => button.reachable), `language buttons at ${width}px`);
     assert.deepEqual(controls.map(button => button.pressed), ['false', 'false', 'false', 'false', 'false', 'true']);
     await evaluate(`(${visibleGroups})[0].querySelector('button[aria-label="English"]').click()`);
     await wait("document.documentElement.lang === 'en'");
     assert.equal(await evaluate(`(${visibleGroups})[0].querySelector('[aria-pressed=true]').getAttribute('aria-label')`), 'English');
    }
   });
   if(phase==='after') await t.test('mobile passport language selector is reachable, localized and persisted; desktop unchanged',async()=>{
    for(const width of [320,360,390,430,768,1024,1440]){
     await cdp('Page.navigate',{url:'about:blank'});
     await cdp('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<768});
     await cdp('Page.navigate',{url});
     await wait("document.documentElement?.lang==='ru'&&typeof window.qaNavigate==='function'");
     await evaluate("window.qaNavigate('/profile')");
     // Tablet uses the legacy profile; desktop and mobile use PlayerPassport.
     await wait(width>=768&&width<1024?"!!document.querySelector('main .panel-glow-cycle')":"!!document.querySelector('.passport-rating')");
     if(width>=768){
      assert.equal(await evaluate("!!document.querySelector('.passport-language-control')"),false,'desktop/tablet unchanged at '+width);
      continue;
     }
     await wait("!!document.querySelector('.passport-language-control select')");
     const options=await evaluate("Array.from(document.querySelector('.passport-language-control select').options,o=>[o.value,o.textContent])");
     assert.deepEqual(options,[['en','English'],['de','Deutsch'],['az','Azərbaycan'],['tr','Türkçe'],['ua','Українська'],['ru','Русский']]);
     for(const lang of ['ru','de','en','az','tr','ua']){
      await evaluate(`(()=>{const select=document.querySelector('.passport-language-control select');select.value=${JSON.stringify(lang)};select.dispatchEvent(new Event('change',{bubbles:true}));})()`);
      await wait(`document.documentElement.lang===${JSON.stringify(lang==='ua'?'uk':lang)}`);
      const state=await evaluate(`(()=>{
       const control=document.querySelector('.passport-language-control'),select=control.querySelector('select'),header=control.closest('header'),menu=header.querySelector('button[aria-haspopup="menu"]');
       const a=select.getBoundingClientRect(),b=menu.getBoundingClientRect(),h=header.getBoundingClientRect();
       return {value:select.value,saved:localStorage.getItem('app-language'),code:control.querySelector('span').textContent,
        label:select.getAttribute('aria-label'),fits:a.left>=h.left&&b.right<=h.right+1&&a.right<=b.left&&Math.abs(a.top+a.height/2-b.top-b.height/2)<=2,
        reachable:a.width>=44&&a.height>=42&&select.contains(document.elementFromPoint(a.left+a.width/2,a.top+a.height/2)),overflow:header.scrollWidth-header.clientWidth};
      })()`);
      assert.equal(state.value,lang);assert.equal(state.saved,lang);assert.equal(state.code,lang.toUpperCase());
      assert.ok(state.label&&state.label!=='settings.changeLanguage'&&state.fits&&state.reachable&&state.overflow<=1,JSON.stringify({width,lang,state}));
     }
    }
   });
   if(phase==='after') await t.test('login and signup use credential-specific native fields',async()=>{
    for(const width of [390,1440]){
     await cdp('Page.navigate',{url:'about:blank'});
     await cdp('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<768});
     await cdp('Page.navigate',{url:url+'?guest=1'});
     await wait("!!document.querySelector('#auth-email')&&!!document.querySelector('#auth-password')");
     const fields=()=>evaluate(`['auth-email','auth-password'].map(id=>{
       const e=document.getElementById(id);
       return [e.tagName,e.type,e.autocomplete,e.name,e.labels.length,e.required];
     })`);
     assert.deepEqual(await fields(),[['INPUT','email','username','email',1,true],['INPUT','password','current-password','password',1,true]]);
     await evaluate("document.querySelector('#auth-email').form.parentElement.querySelectorAll('button[type=button]')[1].click()");
     await wait("!!document.querySelector('#auth-display-name')");
     assert.deepEqual(await fields(),[['INPUT','email','email','email',1,true],['INPUT','password','new-password','password',1,true]]);
     assert.equal(await evaluate("document.querySelector('#auth-display-name').autocomplete"),'nickname');
    }
   });
   if(phase==='after') await t.test('flagged Passport uses desktop columns but keeps the shared v2 content',async()=>{
    for (const [width,height] of [[1024,900],[1279,900],[1366,900],[1440,900],[1920,1080],[1366,600]]) {
     await cdp('Page.navigate',{url:'about:blank'});
     await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
     await cdp('Page.navigate',{url});
     await wait("typeof window.qaNavigate==='function'");
     await evaluate("globalThis.__profileFixtureV2='true'; window.qaNavigate('/profile')");
     await wait("!!document.querySelector('.passport-desktop-column[data-profile-v2] .passport-recent')");
     const profile=await evaluate(`(() => {
      const card=document.querySelector('.passport-desktop-column');
      const scroll=card.closest('[data-route-scroll]');
      const left=card.querySelector('.passport-desktop-overview'), right=card.querySelector('.passport-desktop-results');
      const box=el=>el.getBoundingClientRect();
      const r=box(card), p=box(scroll), l=box(left), rr=box(right);
      const header=card.querySelector('header'), title=header.querySelector('.passport-heading h1');
      const menu=header.querySelector('button[aria-haspopup=menu]');
      const sidebar=document.querySelector('aside a[href="/profile"]');
      const cards=el=>[...el.querySelectorAll(':scope > section')]
        .map(s=>s.className.match(/passport-[a-z]+/)[0]);
      return {width:r.width,center:Math.abs((r.left+r.right)-(p.left+p.right))/2,
        overflow:Math.max(scroll.scrollWidth-scroll.clientWidth,card.scrollWidth-card.clientWidth),
        sidebar:!!sidebar?.getClientRects().length,language:!!card.querySelector('.passport-language-control'),
        title:title?.textContent,menuOnRight:box(menu).left>box(title).right && box(menu).right>=r.right-8,
        left:cards(left),right:cards(right),sameRow:Math.abs(l.top-rr.top)<1,
        leftWidth:l.width,stacked:rr.top>=l.bottom && Math.abs(l.left-rr.left)<1,
        sticky:getComputedStyle(left).position,top:getComputedStyle(left).top,
        plot:box(card.querySelector('.passport-next button')).width,
        footer:!!card.querySelector('footer')};
     })()`);
     assert.ok(profile.center<=6 && profile.overflow<=0,JSON.stringify(profile));
     assert.deepEqual([profile.sidebar,profile.language,profile.title,profile.menuOnRight],[true,false,'Паспорт игрока',true]);
     assert.deepEqual(profile.left,['passport-identity','passport-rating','passport-next']);
     assert.deepEqual(profile.right,['passport-performance','passport-recent']);
     if (width>=1280) {
      assert.ok(profile.width<=1180 && profile.sameRow &&
        profile.leftWidth>=380 && profile.leftWidth<=420,JSON.stringify(profile));
      assert.equal(profile.sticky,height>=640?'sticky':'static');
      if(height>=640) assert.equal(profile.top,'24px');
     } else {
      assert.ok(profile.width<=880 && profile.stacked,JSON.stringify(profile));
      assert.equal(profile.sticky,'static');
     }
     assert.ok(profile.plot<=320);
     assert.equal(profile.footer,false);
    }
   });
   await server.close();server=null;
  }
  if(capture)await writeFile(join(capture,'settings-profile-polish-metrics.json'),JSON.stringify(results,null,2));
  console.log('SETTINGS_PROFILE_QA_MEASUREMENTS '+JSON.stringify(results));
 }finally{
  try{ws?.close()}catch{}chrome?.kill('SIGKILL');for(const p of pending.values())clearTimeout(p.timer);
  if(server)await server.close();
  if(chromeDir)await rm(chromeDir,{recursive:true,force:true,maxRetries:5,retryDelay:100});
  if(oldDir)await rm(oldDir,{recursive:true,force:true,maxRetries:5,retryDelay:100});
 }
});
