import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from '../../server/node_modules/playwright/index.mjs';
import { createServer } from 'vite';

test('phone editor exposes the palette, touch scroll and piece placement together', {timeout: 95000}, async () => {
  const hosted = process.env.EDITOR_TEST_URL;
  const server = hosted ? null : await createServer({ logLevel:'error', server:{host:'127.0.0.1',port:0}, define:{
    'import.meta.env.VITE_MAINTENANCE_MODE':'"false"',
    'import.meta.env.VITE_SUPABASE_URL':'"https://fixture.invalid"',
    'import.meta.env.VITE_SUPABASE_ANON_KEY':'"local-editor-fixture"',
    'import.meta.env.VITE_SERVER_URL':'"http://127.0.0.1:6129"'
  }});
  await server?.listen();
  const base=hosted || server.resolvedUrls.local[0];
  const browser = await chromium.launch({executablePath:process.env.CHROME_BIN || ['/usr/bin/google-chrome','/usr/bin/chromium'].find(existsSync),args:['--no-sandbox','--disable-gpu'], ...(hosted && process.env.HTTPS_PROXY ? {proxy:{server:process.env.HTTPS_PROXY}} : {})});
  try{
    for(const [width,height] of [[320,568],[360,640],[390,844],[412,915]]){
      const page = await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,reducedMotion:'reduce',ignoreHTTPSErrors:!!hosted});
      try {
        await page.route('**/*',r=>r.request().url().startsWith(base) ? r.continue() : r.abort());
        await page.addInitScript(()=>localStorage.setItem('app-language','ru'));
        await page.goto(base+'game');
        await page.locator('.mobile-analysis-more').tap();
        await page.locator('[data-mobile-tool=position]').tap();
        const white = page.locator('[data-mobile-editor-palette=white]');
        const black = page.locator('[data-mobile-editor-palette=black]');
        const board = page.locator('[data-main-position-editor]');
        const scroll = page.locator('[data-mobile-editor-scroll]');
        await board.waitFor();
        const [above,b,below,v]=await Promise.all([black.boundingBox(),board.boundingBox(),white.boundingBox(),scroll.boundingBox()]);
        assert.ok(above.y>=v.y && above.y+above.height<=b.y && b.y+b.height<=below.y && below.y+below.height<=v.y+v.height+1,
          JSON.stringify({width,height,above,b,below,v}));
        assert.equal(await black.getByRole('button').count(),7);
        assert.equal(await white.getByRole('button').count(),7);
        assert.match(await black.locator('img').last().evaluate(e=>getComputedStyle(e).filter), /drop-shadow/);
        const status=page.locator('#analysis-position-validation');
        assert.match(await status.textContent(), /Текущий анализ сохранится/);
        assert.equal(await status.evaluate(e=>Math.round(e.getBoundingClientRect().height)),1);
        const square = n => board.locator(`[data-editor-index="${n}"]`);
        const apply=page.getByRole('button',{name:'Анализировать позицию',exact:true});
        assert.equal(await apply.isEnabled(),true);
        await square(4).tap();
        assert.equal(await apply.isDisabled(),true);
        assert.equal(await status.evaluate(e=>Math.round(e.getBoundingClientRect().height)),1);
        await black.getByRole('button').first().tap();
        await square(4).tap();
        assert.equal(await apply.isEnabled(),true);
        await white.getByRole('button').nth(1).tap(); // white queen
        await square(27).tap();
        assert.match(await square(27).getAttribute('aria-label'), /бел.*ферз/i);
        await black.getByRole('button').nth(4).tap(); // black knight
        await square(29).tap();
        assert.match(await square(29).getAttribute('aria-label'), /ч[её]рн.*кон/i);
        await square(29).tap();
        assert.equal(await square(29).locator('img').count(),0);
        assert.equal(await scroll.evaluate(e=>e.scrollTop),0,'changing pieces never scrolls the panel');
        const cdp=await page.context().newCDPSession(page);
        const center=async el=>{const r=await el.boundingBox();return {x:r.x+r.width/2,y:r.y+r.height/2}};
        const gesture=async (from,to)=>{
          await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[from]});
          for(let i=1;i<=8;i++) await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:from.x+(to.x-from.x)*i/8,y:from.y+(to.y-from.y)*i/8}]});
          await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        };
        await gesture(await center(square(27)),await center(square(35)));
        assert.match(await square(35).getAttribute('aria-label'), /бел.*ферз/i);
        assert.equal(await square(27).locator('img').count(),0);
        const blank=await center(square(36));
        await gesture(blank,{x:blank.x,y:blank.y-125});
        await page.waitForFunction(()=>document.querySelector('[data-mobile-editor-scroll]').scrollTop>45);
        assert.equal(await square(36).locator('img').count(),0,'scrolling did not edit the empty square');
        await page.locator('[data-scroll-to-board]').tap();
        await page.waitForFunction(()=>document.querySelector('[data-mobile-editor-scroll]').scrollTop===0);
        const undo = page.locator('[data-mobile-editor-action=undo]');
        const start = page.locator('[data-mobile-editor-action=start]');
        const clear = black.locator('[data-mobile-editor-action=clear]');
        await clear.tap();
        assert.equal(await board.locator('[data-editor-index] img').count(),0);
        await undo.tap();
        assert.match(await square(35).getAttribute('aria-label'), /бел.*ферз/i);
        await start.tap();
        assert.equal(await board.locator('[data-editor-index] img').count(),32);
        assert.equal(await apply.isEnabled(),true);
        if(process.env.EDITOR_CAPTURE && width===390) await page.screenshot({path:process.env.EDITOR_CAPTURE});
        console.log('PASS',width,height);
      } finally { await page.close(); }
    }
  } finally { await browser.close(); await server?.close(); }
});
