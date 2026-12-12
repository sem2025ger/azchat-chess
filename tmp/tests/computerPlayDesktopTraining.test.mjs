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
const copy = computerPlayCopy.ru;
const legacy = multiverseCopy.ru;
const captures = process.env.COMPUTER_PLAY_DESKTOP_CAPTURE
  || (process.env.SECTIONS_CAPTURE && join(process.env.SECTIONS_CAPTURE, 'computer-play-desktop'));

async function capture(page, name) {
  if (!captures) return;
  await mkdir(captures, {recursive:true});
  await page.screenshot({path:join(captures,`${name}.png`),animations:'disabled'});
}

async function serve(outDir, enabled) {
  await build({root,logLevel:'error',define:{
    'import.meta.env.VITE_CHESSAZ_MULTIVERSE':'"true"',
    'import.meta.env.VITE_COMPUTER_PLAY_V2':JSON.stringify(String(enabled)),
    'import.meta.env.VITE_MAINTENANCE_MODE':'"false"',
    'import.meta.env.VITE_SERVER_URL':'"http://127.0.0.1:6129"',
    'import.meta.env.VITE_SUPABASE_URL':'"https://fixture.supabase.co"',
    'import.meta.env.VITE_SUPABASE_ANON_KEY':'"local-fixture"',
  },build:{outDir}});
  return preview({root,build:{outDir},preview:{host:'127.0.0.1',port:0}});
}

async function openAnalysis(browser, server, size, mobile = false, language = 'ru', fen) {
  const page = await browser.newPage({viewport:size,deviceScaleFactor:1,isMobile:mobile,
    hasTouch:mobile,serviceWorkers:'block',reducedMotion:'reduce'});
  page.setDefaultTimeout(9_000);
  const base = server.resolvedUrls.local[0];
  await page.addInitScript(lang => {
    localStorage.setItem('app-language',lang);
    localStorage.setItem('chess_confirmMobileMoves','false');
    localStorage.setItem('chess_sound','Muted / Off');
  }, language);
  await page.route('**/*',route => route.request().url().startsWith(base) ? route.continue() : route.abort());
  await page.routeWebSocket('**/*',ws => ws.close());
  await page.goto(base+'game'+(fen ? '?' + new URLSearchParams({fen}) : ''));
  return page;
}

const chip = locator => locator.evaluate(icon => {
  const box = icon.getBoundingClientRect();
  return {
    shape: icon.innerHTML,
    width: box.width,
    height: box.height,
    decorative: icon.parentElement.getAttribute('aria-hidden'),
  };
});

async function assertTitleParity(browser, server) {
  for (const language of ['ru', 'az', 'de', 'en']) {
    const mobile = await openAnalysis(browser,server,{width:390,height:844},true,language);
    let launcherTitle, launcherChip;
    try {
      const launcher = mobile.locator('[data-computer-v2-launcher]');
      await launcher.waitFor();
      launcherTitle = await launcher.locator('#mobile-practice-launcher-title').innerText();
      launcherChip = await chip(launcher.locator('.computer-v2-launcher-tile svg'));
      assert.equal(launcherTitle,computerPlayCopy[language].launcher);
    } finally { await mobile.close(); }

    const desktop = await openAnalysis(browser,server,{width:1440,height:900},false,language);
    try {
      await desktop.locator('.desktop-analysis-workspace-tabs').getByRole('button',
        {name:multiverseCopy[language].tab,exact:true}).click();
      const heading = desktop.getByTestId('multiverse-play').getByRole('heading');
      await heading.waitFor();
      assert.equal((await heading.innerText()).trim(),launcherTitle,`${language}: desktop matches mobile launcher`);
      assert.deepEqual(await chip(heading.locator('.computer-v2-launcher-tile svg')),launcherChip,
        `${language}: desktop uses the same decorative Cpu chip`);
    } finally { await desktop.close(); }
  }
}

const typography = panel => panel.evaluate(node => ['.computer-v2-title',
  '.computer-v2-strength button b','.computer-v2-strength button > span']
  .map(sel => parseFloat(getComputedStyle(node.querySelector(sel)).fontSize)));

async function assertLayout(panel, size, phase) {
  const metrics = await panel.evaluate(node => {
    const rect = element => element.getBoundingClientRect().toJSON();
    const board = document.querySelector('.desktop-analysis-board-frame');
    const scroll = document.querySelector('[data-route-scroll]');
    const column = node.closest('.desktop-analysis-panel');
    const container = node.parentElement.parentElement;
    return {
      board:rect(board), card:rect(node), column:rect(column), container:rect(container),
      rootOverflow:document.documentElement.scrollWidth - document.documentElement.clientWidth,
      routeOverflow:scroll.scrollWidth - scroll.clientWidth,
      panelOverflow:container.scrollWidth - container.clientWidth,
    };
  });
  assert.ok(metrics.rootOverflow <= 1 && metrics.routeOverflow <= 1 && metrics.panelOverflow <= 1,
    `${size.width} ${phase}: no horizontal overflow ${JSON.stringify(metrics)}`);
  assert.ok(metrics.board.right <= metrics.card.left + 1 && metrics.card.left >= metrics.column.left - 1
    && metrics.card.right <= metrics.column.right + 1 && metrics.card.right <= size.width + 1
    && metrics.card.width >= metrics.container.width - 22,
  `${size.width} ${phase}: board remains left of its full-width training card ${JSON.stringify(metrics)}`);
}

test('desktop Analysis Training reuses the full mobile practice card and real Stockfish when v2 is on', {timeout:140_000}, async () => {
  const baseDir = await mkdtemp(join(tmpdir(),'computer-play-desktop-'));
  const executablePath = process.env.CHROME_BIN || ['/usr/bin/google-chrome','/usr/bin/chromium'].find(existsSync);
  const browser = await chromium.launch({executablePath,args:['--no-sandbox','--disable-gpu']});
  let on, off;
  try {
    on = await serve(join(baseDir,'on'), true);
    await assertTitleParity(browser,on);
    const mobile = await openAnalysis(browser,on,{width:390,height:844},true);
    let mobileFonts;
    try {
      await mobile.getByRole('button',{name:copy.launcher,exact:true}).tap();
      const card = mobile.getByTestId('multiverse-play');
      await card.waitFor();
      mobileFonts = await typography(card);
      await capture(mobile,'training-mobile-ru-390x844');
    } finally { await mobile.close(); }

    for (const [width,height] of [[1440,900],[1280,800],[1024,768]]) {
      const size = {width,height};
      const page = await openAnalysis(browser,on,size);
      try {
        const errors = [];
        page.on('pageerror',error => errors.push(error.message));
        const panel = page.getByTestId('multiverse-play');
        const board = page.locator('.desktop-analysis-main-board');
        const engine = page.locator('.desktop-analysis-stockfish > .analysis-engine-content');
        await engine.waitFor();
        const analysisSurface = await engine.evaluate(node => getComputedStyle(node).backgroundImage);
        const analysisAction = await page.locator('.desktop-analysis-save-button').evaluate(node => getComputedStyle(node).backgroundImage);
        if (width===1440) await capture(page,'analysis-style-reference-ru-1440x900');
        await page.locator('.desktop-analysis-workspace-tabs').getByRole('button',{name:legacy.tab,exact:true}).click();
        await panel.waitFor();
        assert.equal(await panel.getAttribute('data-computer-v2'),'before');
        assert.equal(await panel.evaluate(node => getComputedStyle(node).backgroundImage),analysisSurface,
          'Training uses the same surface as the Analysis engine');
        assert.equal(await panel.locator('.computer-v2-split button[aria-pressed="false"]').first()
          .evaluate(node => getComputedStyle(node).backgroundImage),analysisAction,
          'Training keeps the Analysis action-button finish');
        assert.match(await panel.evaluate(node => getComputedStyle(node).fontFamily),/^Inter/);

        assert.equal(await panel.locator('select').count(),0,'old colour and depth selects are absent');
        assert.equal(await panel.getByRole('button',{name:legacy.start,exact:true}).count(),0,'old start is absent');
        const levels = panel.locator('.computer-v2-strength button');
        assert.deepEqual(await levels.locator('b').allTextContents(),['1400','1700','2000','2400']);
        assert.equal(await levels.last().innerText(),copy.max);
        assert.equal(await levels.count(),5);
        assert.ok((await typography(panel)).every((value,i)=>value >= mobileFonts[i]),'desktop title and levels are at least as large as mobile');
        await assertLayout(panel,size,'before');
        if (width===1440) await capture(page,'training-desktop-before-ru-1440x900');

        await panel.getByRole('button',{name:copy.asBlack,exact:true}).click();
        assert.equal(await panel.getByRole('button',{name:copy.asBlack,exact:true}).getAttribute('aria-pressed'),'true');
        await panel.getByRole('button',{name:copy.asWhite,exact:true}).click();
        const start = panel.getByRole('button',{name:copy.start,exact:true});
        await start.click();
        await panel.locator('[data-player-turn="true"]').waitFor();
        assert.equal(await panel.getAttribute('data-computer-v2'),'during');
        assert.equal(await start.count(),0,'start cannot be pressed again once play begins');
        async function play(from,to,plies) {
          for (const square of [from,to]) {
            const cell = board.locator(`[data-square="${square}"]:not([data-piece-square])`).first();
            const rect = await cell.boundingBox();
            assert.ok(rect, `board square ${square} is laid out`);
            // At 1024px a draggable piece may be the actual hit target above its square.
            await page.mouse.click(rect.x + rect.width / 2,rect.y + rect.height / 2);
          }
          await page.waitForFunction(count => document.querySelectorAll('.computer-v2-san').length === count,plies);
          await panel.locator('[data-player-turn="true"]').waitFor();
        }
        await play('g1','f3',2);
        await panel.getByRole('button',{name:copy.takeback,exact:true}).click();
        await panel.locator('[data-player-turn="true"]').waitFor();
        assert.equal(await panel.locator('.computer-v2-san').count(),0);
        await play('g1','f3',2);
        const turn = panel.locator('.computer-v2-numbered-turn').first();
        assert.equal(await turn.locator('.computer-v2-san').count(),2);
        assert.equal(await turn.locator('.computer-v2-san').first().getAttribute('aria-label'),'1. Nf3');
        const white = turn.locator('.computer-v2-light-figurine');
        assert.equal(await white.evaluate(el => el.getBoundingClientRect().width),23);
        assert.match(await white.evaluate(el => getComputedStyle(el).maskImage),/pieces\/classic\/bN\.svg/);
        assert.equal(await white.evaluate(el => getComputedStyle(el).backgroundColor),'rgb(242, 243, 237)');
        assert.equal(await turn.locator('.computer-v2-san').evaluateAll(nodes =>
          nodes[0].getBoundingClientRect().top === nodes[1].getBoundingClientRect().top),true,
        'white and black parts of a numbered turn never wrap apart');
        await assertLayout(panel,size,'during');
        if (width===1440) await capture(page,'training-desktop-during-ru-1440x900');
        await panel.getByRole('button',{name:copy.finish,exact:true}).click();
        const result = panel.locator('dl');
        await result.waitFor({timeout:25_000});
        const data = await result.locator('dd').allTextContents();
        assert.equal(data.length,2);
        assert.ok(data.every(value=>/^(?:100,0|\d{1,2},\d)%$/.test(value)),JSON.stringify(data));
        assert.deepEqual(await result.locator('dt').allTextContents(),[copy.accuracy,copy.computer]);
        assert.equal(await panel.getByText('Ходов взято назад: 1',{exact:true}).count(),1);
        await assertLayout(panel,size,'result');
        if (width===1440) await capture(page,'training-desktop-result-ru-1440x900');
        assert.deepEqual(errors,[]);
      } finally { await page.close(); }
    }

    const blackStart = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 29';
    const blackPage = await openAnalysis(browser,on,{width:1440,height:900},false,'ru',blackStart);
    try {
      await blackPage.locator('.desktop-analysis-workspace-tabs').getByRole('button',
        {name:legacy.tab,exact:true}).click();
      const panel = blackPage.getByTestId('multiverse-play');
      await panel.getByRole('button',{name:copy.asBlack,exact:true}).click();
      await panel.getByRole('button',{name:copy.start,exact:true}).click();
      await panel.locator('[data-player-turn="true"]').waitFor();
      for (const square of ['b8','c6']) {
        const rect = await blackPage.locator(
          `.desktop-analysis-main-board [data-square="${square}"]:not([data-piece-square])`).first().boundingBox();
        assert.ok(rect);
        await blackPage.mouse.click(rect.x + rect.width / 2,rect.y + rect.height / 2);
      }
      const turns = panel.locator('.computer-v2-numbered-turn');
      await turns.nth(1).waitFor();
      assert.equal(await turns.first().locator('.computer-v2-san').getAttribute('aria-label'),'29… Nc6');
      assert.match(await turns.nth(1).locator('.computer-v2-san').first().getAttribute('aria-label'),/^30\. /);
      const black = turns.first().locator('img[data-san-piece="b"]');
      const geometry = await black.evaluate(img => {
        const box = img.getBoundingClientRect();
        const token = img.closest('.computer-v2-san').getBoundingClientRect();
        return [box.width,box.height,box.top >= token.top && box.bottom <= token.bottom,getComputedStyle(img).filter];
      });
      assert.deepEqual(geometry.slice(0,3),[23,23,true]);
      assert.match(geometry[3],/drop-shadow/);
      await panel.getByRole('button',{name:legacy.save,exact:true}).click();
      const saved = blackPage.getByTestId('multiverse-variations').locator('.computer-v2-variation-preview');
      await saved.waitFor();
      assert.match(await saved.innerText(),/Вариант 1 · 29….*30\./s);
      assert.match(await saved.getAttribute('title'),/^29…Nc6 30\. /);
      assert.equal(await saved.locator('img[data-san-piece="b"]').first()
        .evaluate(img=>img.getBoundingClientRect().width),23);
      await assertLayout(panel,{width:1440,height:900},'numbered saved variation');
      await capture(blackPage,'training-numbered-black-start-ru-1440x900');
    } finally { await blackPage.close(); }

    off = await serve(join(baseDir,'off'), false);
    const page = await openAnalysis(browser,off,{width:1440,height:900});
    try {
      await page.locator('.desktop-analysis-workspace-tabs').getByRole('button',{name:legacy.tab,exact:true}).click();
      const panel = page.getByTestId('multiverse-play');
      await panel.waitFor();
      assert.equal(await panel.getAttribute('data-computer-v2'),null);
      assert.equal(await panel.locator('select').count(),2);
      assert.deepEqual(await panel.locator('select').last().locator('option').allTextContents(),['4','8','12','16','20']);
      assert.equal(await panel.getByRole('button',{name:legacy.start,exact:true}).count(),1);
    } finally { await page.close(); }
  } finally {
    await browser.close();
    await on?.close();
    await off?.close();
    await rm(baseDir,{recursive:true,force:true});
  }
});
