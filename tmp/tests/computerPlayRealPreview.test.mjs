import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from '../../server/node_modules/playwright/index.mjs';
import { build, preview } from 'vite';
import { computerPlayCopy, multiverseCopy } from '../src/utils/multiverseCopy.ts';

const root = resolve(import.meta.dirname, '..');
const captures = process.env.COMPUTER_PLAY_REAL_CAPTURE
  || (process.env.SECTIONS_CAPTURE && join(process.env.SECTIONS_CAPTURE, 'computer-play-real'));

async function hardwareIndependentCapture(page, panel, size, phase) {
  if (!captures) return;
  await mkdir(captures, { recursive:true });
  await panel.scrollIntoViewIfNeeded();
  await page.screenshot({path:join(captures,`${phase}-${size.width}x${size.height}.png`),animations:'disabled'});
}

async function checkShortPhone(page, size, phase, controls) {
  if (size.width !== 390) return;
  await page.setViewportSize({ width: 390, height: 640 });
  try {
    await page.locator('[data-route-scroll]').evaluate(route => { route.scrollTop = 0; });
    for (const control of controls) {
      const bottomClearance = await control.evaluate(element => {
        const bounds = element.getBoundingClientRect();
        const dock = document.querySelector('[data-mobile-app-nav]').getBoundingClientRect();
        return dock.top - bounds.bottom;
      });
      assert.ok(bottomClearance >= 11.9, `${phase}: clearance ${bottomClearance}px without scrolling`);
    }
    if (captures) {
      await mkdir(captures, { recursive: true });
      await page.screenshot({path:join(captures,`${phase}-390x640.png`),animations:'disabled'});
    }
  } finally { await page.setViewportSize(size); }
}

test('real Stockfish 19 in mobile /game: actual play and localized evaluated results at both phone sizes', {timeout: 110_000}, async () => {
  const outDir = await mkdtemp(join(tmpdir(),'computer-play-real-preview-'));
  const executablePath = process.env.CHROME_BIN || ['/usr/bin/google-chrome','/usr/bin/chromium'].find(existsSync);
  const chrome = await chromium.launch({executablePath,args:['--no-sandbox','--disable-gpu']});
  let server;
  try {
    await build({root,logLevel:'error',define:{
      'import.meta.env.VITE_CHESSAZ_MULTIVERSE':'"true"',
      'import.meta.env.VITE_COMPUTER_PLAY_V2':'"true"',
      'import.meta.env.VITE_MAINTENANCE_MODE':'"false"',
      'import.meta.env.VITE_SERVER_URL':'"http://127.0.0.1:6129"',
      'import.meta.env.VITE_SUPABASE_URL':'"https://fixture.supabase.co"',
      'import.meta.env.VITE_SUPABASE_ANON_KEY':'"local-fixture"',
    },build:{outDir}});
    server = await preview({root,build:{outDir},preview:{host:'127.0.0.1',port:0}});
    const base=server.resolvedUrls.local[0];
    const copy=computerPlayCopy.ru;
    for (const size of [{width:360,height:800},{width:390,height:844}]) {
      const context=await chrome.newContext({viewport:size,deviceScaleFactor:1,isMobile:true,hasTouch:true,serviceWorkers:'block',reducedMotion:'reduce'});
      try {
        const page=await context.newPage();
        page.setDefaultTimeout(7500);
        const errors=[], workers=[];
        let wasmResponses = 0;
        page.on('pageerror',err=>errors.push(err.message));
        page.on('worker',worker=>workers.push(worker.url()));
        page.on('response',resp=>{
          if (resp.url().endsWith('/stockfish-19-lite-single.wasm') && resp.ok()) wasmResponses++;
        });
        await page.addInitScript(()=> {
          localStorage.setItem('app-language','ru');
          localStorage.setItem('chess_confirmMobileMoves','false');
          localStorage.setItem('chess_sound','Muted / Off');
        });
        await page.route('**/*',route=>route.request().url().startsWith(base) ? route.continue() : route.abort());
        await page.routeWebSocket('**/*',ws=>ws.close());
        await page.goto(base+'game');
        const panel = page.getByTestId('multiverse-play');
        const launcher = page.getByRole('button', {name:copy.launcher,exact:true});
        await launcher.waitFor();
        await checkShortPhone(page, size, 'entry', [launcher, page.locator('[data-mobile-move-navigation]')]);
        await hardwareIndependentCapture(page,launcher,size,'entry');
        await launcher.tap();
        const start = panel.getByRole('button',{name:copy.start,exact:true});
        await start.waitFor();
        await hardwareIndependentCapture(page,panel,size,'before');

        // Start from the scrolled setup, like a phone user. Do not repair scroll
        // or touch the board through Playwright before observing the transition.
        await page.setViewportSize({width:size.width,height:640});
        await start.scrollIntoViewIfNeeded();
        const route = page.locator('[data-route-scroll]');
        assert.ok(await route.evaluate(el=>el.scrollTop) > 0, 'setup requires scrolling on a short phone');
        await start.tap();
        await panel.getByRole('status').getByText(/Ваш ход/).waitFor();
        const board=page.locator('.desktop-analysis-main-board');
        const placement = await board.evaluate(el=>{
          const box=el.getBoundingClientRect();
          const scroller=el.closest('[data-route-scroll]');
          const dock=document.querySelector('[data-mobile-app-nav]').getBoundingClientRect();
          return {top:box.top, bottom:box.bottom, viewportTop:scroller.getBoundingClientRect().top, dockTop:dock.top, scroll:scroller.scrollTop};
        });
        assert.ok(placement.top>=placement.viewportTop-1 && placement.bottom<=placement.dockTop,
          `board must be fully visible immediately after start: ${JSON.stringify(placement)}`);
        assert.equal(placement.scroll,0);
        if(captures) await page.screenshot({path:join(captures,`first-move-${size.width}x640.png`),animations:'disabled'});
        await page.setViewportSize(size);
        async function play(from,to,plies) {
          for(const square of [from,to]) await board.locator(`[data-square="${square}"]:not([data-piece-square])`).first().tap();
          await page.waitForFunction(n=>document.querySelectorAll('.computer-v2-san').length===n,plies);
          await panel.getByRole('status').getByText(/Ваш ход/).waitFor();
        }
        await play('g1','f3',2);
        // An early black reply cannot prevent the starting e-pawn's double-step.
        await play('e2','e4',4);
        const takingBack = panel.getByRole('button',{name:/Взять ход назад/});
        if(size.width===390){
          await takingBack.tap();
          await panel.getByRole('status').getByText(/Ваш ход/).waitFor();
          await play('e2','e4',4);
        }
        const moveStrip = panel.getByTestId('multiverse-moves');
        assert.match((await moveStrip.innerText()).replace(/\s+/g,' '),/1\. .*f3 .*2\. .*e4/);
        assert.equal(await panel.getByText('Ваша точность',{exact:true}).count(),0,'no accuracy during play');
        await checkShortPhone(page, size, 'during', [panel.locator('.computer-v2-actions'), panel.locator('.computer-v2-finish')]);
        await hardwareIndependentCapture(page,panel,size,'during');
        const workerCountBeforeFinish=workers.length;
        await panel.getByRole('button',{name:/Завершить и оценить/}).tap();
        const accuracy = panel.locator('dl');
        await accuracy.waitFor({timeout:50_000});
        const data = await accuracy.locator('dd').allTextContents();
        assert.equal(data.length,2);
        assert.ok(data.every(value=>/^(?:100,0|\d{1,2},\d)%$/.test(value)),JSON.stringify(data));
        assert.deepEqual(await accuracy.locator('dt').allTextContents(),['Ваша точность','Компьютер']);
        assert.equal(await panel.getByText('Ходов взято назад: 1',{exact:true}).count(),size.width===390?1:0);
        assert.doesNotMatch(await panel.innerText(),/Момент истины|Лучший ход|Подсказка|Сохранить вариант/);
        assert.ok(workers.length > workerCountBeforeFinish,'postgame evaluation uses a separate real worker');
        assert.ok(workers.every(url=>url.endsWith('stockfish-19-lite-single.js')));
        assert.ok(wasmResponses>=2,'actual bundled WebAssembly was requested');
        assert.deepEqual(errors,[]);
        await hardwareIndependentCapture(page,panel,size,'result');
        console.log(`Real Stockfish 19 ${size.width}×${size.height} result: ${data.join(' / ')}`);
      } finally { await context.close(); }
    }
  } finally { await chrome.close(); await server?.close(); await rm(outDir,{recursive:true,force:true}); }
});
