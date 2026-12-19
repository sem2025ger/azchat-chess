import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, realpathSync } from 'node:fs';
import { chromium, webkit } from '../../server/node_modules/playwright/index.mjs';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { sectionsFixturePlugin } from './sectionsFixtures.mjs';

test('Play isolates viewport gestures and keeps board input and route changes working', {timeout:90000}, async () => {
  const fixture = sectionsFixturePlugin({play:true});
  const load = fixture.load;
  fixture.load = function(id) {
    const source = load.call(this,id);
    if (id === '/__sections_fixture.tsx') return source.replace('screens/PlayScreen','screens/PlayRoute');
    if (id !== '\0sections-play-socket') return source;
    return 'window.joins=[];' + source.replace('emit(){return socket;}',
      "connected:true,emit(name,data){if(name==='join_queue')window.joins.push(data);return socket;}");
  };
  const server = await createServer({root:process.cwd(),cacheDir:'node_modules/.vite-mobile-play',configFile:false,define:{'import.meta.env.VITE_SUPABASE_URL':JSON.stringify('https://fixture.invalid')},plugins:[fixture,react()],
    optimizeDeps:{include:['react','react-dom/client','react-router-dom','chess.js','lucide-react'],noDiscovery:true},
    server:{host:'127.0.0.1',port:0,hmr:false,fs:{allow:[process.cwd(),realpathSync('node_modules')]}}});
  let browser;
  try {
    await server.listen();
    const origin=server.resolvedUrls.local[0];
    const executablePath=process.env.CHROME_BIN || ['/usr/bin/google-chrome','/usr/bin/chromium'].find(existsSync);
    browser=process.env.PLAY_WEBKIT ? await webkit.launch() : await chromium.launch({executablePath,args:['--no-sandbox']});
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    await page.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
    await page.goto(origin+'sections-fixture');
    await page.waitForFunction(()=>window.fixtureNavigate!==undefined);
    await page.evaluate(()=>window.fixtureNavigate('/play'));
    const grid=page.locator('[data-play-grid]').first();
    await page.locator('.play-lobby-screen').waitFor();
    await grid.waitFor();
    const locked=async()=>{
      assert.deepEqual(await page.evaluate(()=>[getComputedStyle(document.body).position,
        getComputedStyle(document.querySelector('[data-route-scroll]')).overflowY,scrollY]),['fixed','hidden',0]);
    };
    await locked();
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.evaluate(()=>{
      window.pieceMoves=[];
      const animate=Element.prototype.animate;
      Element.prototype.animate=function(frames,options){
        if(this.dataset.pieceSquare) window.pieceMoves.push([this.dataset.pieceSquare,frames[0].transform,options.duration]);
        return animate.call(this,frames,options);
      };
    });
    await grid.locator('[data-square=e2]').first().tap();
    await grid.locator('[data-square=e4]').first().tap();
    await grid.locator('[data-piece-square=e4]').waitFor({timeout:3000});
    assert.deepEqual(await page.evaluate(()=>window.pieceMoves),[['e4','translate3d(0%, 200%, 0)',100]]);
    if (!process.env.PLAY_WEBKIT) {
      const session=await page.context().newCDPSession(page);
      const box=await grid.boundingBox();
      const x=box.x+box.width*4.5/8;
      for (const [type,row] of [['touchStart',1.5],['touchMove',2.5],['touchMove',3.3],['touchEnd',0]]) {
        await session.send('Input.dispatchTouchEvent',{type,touchPoints:row?[{x,y:box.y+box.height*row/8}]:[]});
      }
      await grid.locator('[data-piece-square=e5]').waitFor({timeout:3000});
      assert.deepEqual(await page.evaluate(()=>window.pieceMoves.at(-1).filter((_,i)=>i!==1)),['e5',55]);
      assert.ok(Math.abs((await grid.boundingBox()).y-box.y)<1);
    }
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.locator('.mobile-arena-times button').first().click();
    await page.locator('.mobile-arena-start').click();
    await page.waitForFunction(()=>window.joins.length===1);
    assert.equal(await page.evaluate(()=>window.joins[0].timeControl),'1+0');
    await page.evaluate(()=>window.fixtureSocketEvent('disconnect'));
    await page.evaluate(()=>window.fixtureSocketEvent('connect'));
    await page.waitForFunction(()=>window.joins.length===2);
    assert.equal(await page.evaluate(()=>!!window.joins[0].searchId && window.joins[0].searchId===window.joins[1].searchId),true);
    await page.evaluate(()=>window.fixtureSocketEvent('match_found',{roomId:'phone',color:'w'}));
    await page.locator('.play-lobby-screen').waitFor({state:'detached'});
    await grid.waitFor();
    await locked();
    const live=page.locator('.live-page[data-live-active]');
    await live.waitFor();
    const piece=live.locator('[data-piece-square]').first();
    const geometry=await live.evaluate(el=>{
      const s=getComputedStyle(el);
      return [parseFloat(s.paddingTop),parseFloat(s.rowGap),CSS.supports('-webkit-touch-callout','none')];
    });
    assert.deepEqual(geometry.slice(0,2),geometry[2]?[14,8]:[6,10]);
    assert.equal(await piece.evaluate(el=>getComputedStyle(el).transitionDuration),'0s');
    await page.emulateMedia({reducedMotion:'no-preference'});
    assert.equal(await piece.evaluate(el=>getComputedStyle(el).transitionDuration),'0.1s');
    const before=await grid.boundingBox();
    await page.evaluate(()=>window.scrollBy(0,120));
    await locked();
    assert.ok(Math.abs((await grid.boundingBox()).y-before.y)<1);
    await page.evaluate(()=>window.fixtureSocketEvent('game_over',{roomId:'phone',reason:'timeout',winner:'w'}));
    await page.locator('[data-live-result]').waitFor({timeout:5000});
    assert.equal(await page.locator('[data-route-scroll]').evaluate(el=>getComputedStyle(el).overflowY),'auto');
    assert.equal(await page.evaluate(()=>window.scrollY),0);
    assert.deepEqual(errors,[]);
    await page.evaluate(()=>window.fixtureNavigate('/spieler'));
    await page.waitForFunction(()=>!document.querySelector('[data-mobile-play]'));
    assert.notEqual(await page.evaluate(()=>getComputedStyle(document.body).position),'fixed');
  } finally { await browser?.close(); await server.close(); }
});
