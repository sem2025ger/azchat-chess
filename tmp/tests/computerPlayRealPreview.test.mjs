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

// Frame widths recorded against baseline commit 59ab939 in Chromium.
const analysisViewports = [
  { width: 360, height: 640, boardWidth: 334 },
  { width: 390, height: 844, boardWidth: 390 },
  { width: 393, height: 700, boardWidth: 393 },
  { width: 393, height: 720, boardWidth: 393 },
  { width: 393, height: 740, boardWidth: 393 },
  { width: 412, height: 730, boardWidth: 412 },
  { width: 412, height: 780, boardWidth: 412 },
  { width: 412, height: 915, boardWidth: 412 },
];

async function checkLauncherLabels(chrome, base) {
  for (const [language, copy] of Object.entries(computerPlayCopy)) {
    const context = await chrome.newContext({viewport:{width:360,height:640}, isMobile:true,
      hasTouch:true, deviceScaleFactor:1, serviceWorkers:'block', reducedMotion:'reduce'});
    try {
      const page = await context.newPage();
      await page.addInitScript(lang => localStorage.setItem('app-language',lang),language);
      await page.route('**/*',route=>route.request().url().startsWith(base) ? route.continue() : route.abort());
      await page.routeWebSocket('**/*',ws=>ws.close());
      await page.goto(base+'game');
      const launcher = page.getByRole('button',{name:copy.launcher,exact:true});
      const title = launcher.locator('#mobile-practice-launcher-title');
      await title.waitFor();
      await page.evaluate(()=>document.fonts.ready);
      const measure = () => title.evaluate(el => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const box = range.getBoundingClientRect();
        const style = getComputedStyle(el);
        const fragments = [...range.getClientRects()];
        return {
          lineBoxes:new Set(fragments.map(rect=>Math.round(rect.top))).size,
          height:el.getBoundingClientRect().height, lineHeight:parseFloat(style.lineHeight),
          guard:[style.whiteSpace,style.overflowX,style.textOverflow],
          textWidth:box.width, scrollWidth:el.scrollWidth, clientWidth:el.clientWidth,
        };
      });
      for (const {width,height} of analysisViewports) {
        await page.setViewportSize({width,height});
        const m = await measure();
        assert.equal(m.lineBoxes,1,JSON.stringify({language,width,height,...m}));
        assert.ok(m.height <= m.lineHeight + 1,JSON.stringify({language,width,height,...m}));
        assert.deepEqual(m.guard,['nowrap','hidden','ellipsis']);
      }
      if (['ru','de','en'].includes(language)) {
        await page.setViewportSize({width:360,height:640});
        await page.addStyleTag({content:'#mobile-practice-launcher-title {font-family: system-ui, sans-serif !important;}'});
        const m = await measure();
        const cdp = await context.newCDPSession(page);
        await cdp.send('DOM.enable');
        await cdp.send('CSS.enable');
        const {root} = await cdp.send('DOM.getDocument');
        const {nodeId} = await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#mobile-practice-launcher-title'});
        const {fonts} = await cdp.send('CSS.getPlatformFontsForNode',{nodeId});
        await cdp.detach();
        console.log(`Practice launcher fallback ${language} 360×640: ${JSON.stringify({...m,fonts})}`);
        assert.ok(fonts.length > 0 && fonts.every(font=>!font.isCustomFont),JSON.stringify(fonts));
        assert.equal(m.lineBoxes,1,JSON.stringify(m));
        assert.ok(m.scrollWidth <= m.clientWidth + 1,`launcher title clipped: ${JSON.stringify({language,...m})}`);
      }
    } finally { await context.close(); }
  }
}

async function checkAnalysisLayout(chrome, base) {
  for (const { width, height, boardWidth } of analysisViewports) {
    for (const language of ['ru', 'de']) {
      const viewport = { width, height };
      const context = await chrome.newContext({viewport, isMobile:true, hasTouch:true, deviceScaleFactor:1, serviceWorkers:'block', reducedMotion:'reduce'});
      try {
        const page = await context.newPage();
        await page.addInitScript(lang => {
          localStorage.setItem('app-language', lang);
          localStorage.setItem('chess_analysis_session_v1', JSON.stringify({
            version: 1, moves: ['e4','e6','d4'], viewMoveIndex: 2,
          }));
        }, language);
        await page.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
        await page.routeWebSocket('**/*', ws => ws.close());
        await page.goto(base + 'game');
        const launcher = page.getByRole('button', {name:computerPlayCopy[language].launcher, exact:true});
        await launcher.waitFor();
        await page.evaluate(() => document.fonts.ready);
        await page.waitForFunction(() => {
          const scores = [...document.querySelectorAll('[data-mobile-engine-line] .mobile-analysis-score')];
          return scores.length === 2 && scores.every(el => /[0-9]/.test(el.textContent));
        });
        const metrics = await launcher.evaluate(button => {
          const box = el => el.getBoundingClientRect();
          const title = button.querySelector('#mobile-practice-launcher-title');
          const tile = button.querySelector('.computer-v2-launcher-tile');
          const nav = document.querySelector('[data-mobile-move-navigation]');
          const navButtons = [...nav.querySelectorAll('button')];
          const navStyle = getComputedStyle(nav);
          const board = document.querySelector('.desktop-analysis-board-frame');
          const details = document.querySelector('.mobile-analysis-details');
          const header = document.querySelector('[data-mobile-analysis-header]');
          const lines = [...details.querySelectorAll('[data-mobile-engine-line]')];
          const dock = box(document.querySelector('[data-mobile-app-nav]')).top;
          const row = lines[0];
          const lineText = getComputedStyle(row.querySelector('p'));
          const score = row.querySelector('.mobile-analysis-score');
          const badge = getComputedStyle(score);
          const titleStyle = getComputedStyle(title);
          const oneLine = el => {
            const range = document.createRange();
            range.selectNodeContents(el);
            const fragments = [...range.getClientRects()];
            const lineHeight = parseFloat(getComputedStyle(el).lineHeight);
            return fragments.length > 0 && box(el).height <= lineHeight + 1 &&
              fragments.every(rect => Math.abs(rect.top - fragments[0].top) < 1);
          };
          let next = details.nextElementSibling;
          while (next && getComputedStyle(next).display === 'none') next = next.nextElementSibling;
          return {
            width: box(board).width, rowHeight: box(button).height, titleBottom: box(title).bottom,
            rowBottom: box(button).bottom, dock, margin: box(button).top - box(nav).bottom,
            navTopGap: box(nav).top - box(board).bottom,
            navHeight: box(nav).height, navWidth: box(nav).width, navLeft: box(nav).left,
            navPadding: navStyle.padding, navGap: navStyle.gap,
            navHeights: navButtons.map(el => box(el).height),
            navIcons: navButtons.map(el => box(el.querySelector('svg')).width),
            lines: lines.length, lineHeights: lines.map(el=>box(el).height),
            allLinesAboveBoard: lines.every(el => box(el).bottom <= box(board).top + 1 && box(el).bottom <= box(details).bottom),
            boardDirectlyAfterDetails: next?.classList.contains('desktop-analysis-board-column'),
            gap: box(board).top - box(details).bottom,
            launcherDirectlyAfterNav: nav.nextElementSibling === button,
            // A single visual line can legitimately overflow on a wider platform font:
            // launcher truncation is explicitly allowed, but wrapping or clipping without ellipsis is not.
            oneLine: oneLine(title), launcherEllipsis: [titleStyle.whiteSpace, titleStyle.overflowX, titleStyle.textOverflow],
            launcherTextWidth: title.scrollWidth, launcherInnerWidth: title.clientWidth, titleFont: titleStyle.fontSize, titleWeight: Number(titleStyle.fontWeight),
            tileWidth: box(tile).width, tileHeight: box(tile).height, tileIconWidth: box(tile.querySelector('svg')).width,
            hasSubtitle: !!button.querySelector('#mobile-practice-launcher-subtitle') || button.hasAttribute('aria-describedby'),
            initialScroll: button.closest('[data-route-scroll]').scrollTop,
            routeOverflow: button.closest('[data-route-scroll]').scrollHeight - button.closest('[data-route-scroll]').clientHeight,
            headerHeight:box(header).height, headerTopPadding:getComputedStyle(header).paddingTop,
            lineFonts: lines.map(el => getComputedStyle(el.querySelector('p')).fontSize), lineStyle: lineText.fontStyle, mask: lineText.maskImage,
            lineWrap: lineText.whiteSpace, badgeHeight: box(score).height, badgeWidth: box(score).width,
            badgeFont: badge.fontSize, badgeShadow: badge.boxShadow, badgeImage: badge.backgroundImage,
          };
        });
        assert.equal(metrics.initialScroll, 0);
        assert.equal(metrics.width, boardWidth);
        assert.equal(metrics.lines, 2);
        const short = height <= 740;
        const compactGap = height >= 680 && short;
        assert.deepEqual(metrics.lineHeights, Array(2).fill(compactGap ? 40 : short ? 42 : 44));
        assert.deepEqual(metrics.lineFonts, Array(2).fill('19px'));
        assert.equal(metrics.lineStyle, 'normal');
        assert.equal(metrics.lineWrap, 'nowrap');
        assert.match(metrics.mask, /linear-gradient.+24px/);
        assert.equal(metrics.badgeHeight, 30);
        assert.ok(metrics.badgeWidth >= 64);
        assert.equal(metrics.badgeFont, '16px');
        assert.equal(metrics.badgeShadow, 'none');
        assert.equal(metrics.badgeImage, 'none');
        assert.equal(metrics.gap, 6);
        // Owner QA 12.12: visible gap under the browser bar from 680px viewport height (Android Chrome 390x717).
        const roomy = height >= 680;
        assert.equal(metrics.headerHeight, compactGap ? 48 : roomy ? 52 : 40);
        assert.equal(metrics.headerTopPadding, compactGap ? '8px' : roomy ? '12px' : '0px');
        assert.ok(metrics.allLinesAboveBoard && metrics.boardDirectlyAfterDetails && metrics.launcherDirectlyAfterNav, JSON.stringify(metrics));
        assert.equal(metrics.rowHeight, 48);
        assert.equal(metrics.margin, 8);
        // Navigation geometry measured on 44e514a. Its absolute Y follows the board.
        assert.equal(metrics.navTopGap, short ? 4 : 14);
        assert.equal(metrics.navHeight, 52);
        assert.equal(metrics.navWidth, width - 16);
        assert.equal(metrics.navLeft, 8);
        assert.equal(metrics.navPadding, '3px');
        assert.equal(metrics.navGap, '6px');
        assert.deepEqual(metrics.navHeights, Array(5).fill(44));
        assert.deepEqual(metrics.navIcons, Array(5).fill(28));
        assert.equal(metrics.oneLine, true, JSON.stringify(metrics));
        assert.deepEqual(metrics.launcherEllipsis, ['nowrap', 'hidden', 'ellipsis']);
        assert.equal(metrics.hasSubtitle, false);
        assert.equal(metrics.titleFont, '16px');
        assert.ok(metrics.titleWeight >= 700);
        assert.deepEqual([metrics.tileWidth, metrics.tileHeight, metrics.tileIconWidth], [30, 30, 17]);
        const scrollAllowed = width === 360 || (width === 393 && height === 700) || (width === 412 && height === 730);
        if (!scrollAllowed) assert.ok(metrics.rowBottom <= metrics.dock, JSON.stringify(metrics));
        // Owner QA 13.12: when everything fits, the page must not have a few pixels of scroll that feel stuck.
        if (!scrollAllowed) assert.equal(metrics.routeOverflow, 0, JSON.stringify({ width, height, routeOverflow: metrics.routeOverflow }));
        const shortfall = Math.max(0, metrics.rowBottom - metrics.dock);
        if (scrollAllowed) assert.ok(shortfall <= 16, JSON.stringify({ width, height, shortfall }));
        console.log(`Practice launcher geometry ${language} ${width}×${height}: board ${metrics.width}px; launcher ${metrics.rowBottom}px; dock ${metrics.dock}px; shortfall ${shortfall}px`);
        console.log(`Practice entry ${language} ${width}×${height}: ${JSON.stringify(metrics)}`);
        if (captures) {
          await mkdir(captures,{recursive:true});
          await page.screenshot({path:join(captures,`analysis-top-${language}-${width}x${height}.png`),animations:'disabled'});
        }
        const scrollable = await page.locator('[data-mobile-engine-line] p').first().evaluate(line => {
          // A deterministic long PV, independent of how quickly Stockfish finds a particular line.
          const pv = document.createTextNode(' 2. Nf3 Nc6 3. Bb5 a6 '.repeat(20));
          line.append(pv);
          line.scrollLeft = 100;
          const style = getComputedStyle(line);
          const result = [style.scrollbarWidth, getComputedStyle(line, '::-webkit-scrollbar').display, line.scrollLeft];
          pv.remove();
          return result;
        });
        assert.deepEqual(scrollable.slice(0, 2), ['none', 'none']);
        assert.ok(scrollable[2] > 0, 'long engine variation still scrolls');
        await launcher.scrollIntoViewIfNeeded();
        const touch = await launcher.evaluate(button=>{
          const rect=button.getBoundingClientRect();
          const route=button.closest('[data-route-scroll]');
          const dock=document.querySelector('[data-mobile-app-nav]').getBoundingClientRect().top;
          return {scroll:route.scrollTop, fullyVisible:rect.top>=0 && rect.bottom<=dock,
            receivesTap:button.contains(document.elementFromPoint(rect.left+rect.width/2,rect.bottom-2))};
        });
        assert.ok(touch.fullyVisible && touch.receivesTap,JSON.stringify(touch));
        if (shortfall > 0) assert.ok(touch.scroll >= shortfall && touch.scroll < 65,JSON.stringify(touch));
        console.log(`Practice entry scroll ${language} ${width}×${height}: ${touch.scroll}px`);
        if (captures) await launcher.screenshot({path:join(captures,`practice-row-${language}-${width}x${height}.png`),animations:'disabled'});
        // At the intermediate fixture position all five controls must receive a tap.
        for (const button of await page.locator('[data-mobile-move-navigation] button').all()) {
          await button.tap({trial:true, timeout:5000});
        }
        await launcher.tap();
        await page.getByRole('button',{name:computerPlayCopy[language].start,exact:true}).waitFor();
        const setup = page.locator('#mobile-computer-practice');
        assert.equal(await setup.evaluate(el => el === document.activeElement), true);
        assert.equal(await launcher.getAttribute('aria-expanded'),'true');
        assert.equal(await page.locator('.computer-v2-setup-close').count(),0);
        const card = setup.getByTestId('multiverse-play');
        assert.equal(await card.locator('h2').isVisible(),false);
        assert.ok(await card.getByText(computerPlayCopy[language].fromPosition.replace('{move}','1…e6'),{exact:true}).isVisible());
        const joined = await launcher.evaluate(button => {
          const card = document.querySelector('#mobile-computer-practice .computer-v2');
          return {
            gap: card.getBoundingClientRect().top - button.getBoundingClientRect().bottom,
            rowRadius: getComputedStyle(button).borderBottomRightRadius,
            cardRadius: getComputedStyle(card).borderTopRightRadius,
            sameBorder: getComputedStyle(button).borderLeftColor === getComputedStyle(card).borderLeftColor,
          };
        });
        assert.deepEqual(joined,{gap:0,rowRadius:'0px',cardRadius:'0px',sameBorder:true});
        if (width === 390 || width === 393) await hardwareIndependentCapture(page,setup,viewport,`setup-from-row-${language}`);
        await launcher.tap();
        assert.equal(await launcher.getAttribute('aria-expanded'),'false');
        assert.equal(await launcher.evaluate(el=>el === document.activeElement), true);
        assert.equal(await setup.isVisible(), false);
        await page.locator('[data-mobile-move-navigation]').getByRole('button',{name:'Next move',exact:true}).tap();
        await launcher.tap();
        assert.ok(await card.getByText(computerPlayCopy[language].fromPosition.replace('{move}','2. d4'),{exact:true}).isVisible());
        await card.getByRole('button', {name: computerPlayCopy[language].start, exact: true}).tap();
        await card.getByRole('status').waitFor();
        await page.waitForFunction(() => document.querySelector('[data-route-scroll]').scrollTop === 0);
        const practice = await card.evaluate(panel => {
          const board = document.querySelector('.desktop-analysis-board-frame').getBoundingClientRect();
          const route = document.querySelector('[data-route-scroll]');
          const viewport = route.getBoundingClientRect();
          const dock = document.querySelector('[data-mobile-app-nav]').getBoundingClientRect();
          const title = panel.querySelector('h2');
          const range = document.createRange();
          range.selectNodeContents(title);
          const actions = [...panel.querySelectorAll('.computer-v2-actions button')];
          return {
            width: board.width, boardTop: board.top, boardBottom: board.bottom, dockTop: dock.top,
            topGap: board.top - viewport.top, cardGap: panel.getBoundingClientRect().top - board.bottom,
            scroll: route.scrollTop, heading: title.innerText, titleLines: range.getClientRects().length,
            pair: actions.slice(0,2).map(button => ({
              text:button.innerText.trim(), height:button.getBoundingClientRect().height,
              font:getComputedStyle(button).fontSize,
              icons:[...button.querySelectorAll('svg')].filter(el=>el.getBoundingClientRect().width>0).length,
            })),
          };
        });
        assert.equal(practice.width, boardWidth);
        assert.equal(practice.scroll, 0);
        assert.ok(practice.topGap >= 8 && practice.cardGap >= 8 && practice.boardBottom <= practice.dockTop, JSON.stringify(practice));
        assert.equal(practice.heading, computerPlayCopy[language].title);
        assert.equal(practice.titleLines, 1);
        assert.deepEqual(practice.pair.map(x=>x.text), [computerPlayCopy[language].backShort, computerPlayCopy[language].redoShort]);
        assert.equal(practice.pair[0].height, practice.pair[1].height);
        assert.equal(practice.pair[0].font, practice.pair[1].font);
        assert.deepEqual(practice.pair.map(x=>x.icons), [1,1]);
        console.log(`Practice board ${language} ${width}×${height}: ${JSON.stringify(practice)}`);
        if (width === 393 && captures) {
          await page.screenshot({path:join(captures,`practice-start-${language}-393x${height}.png`),animations:'disabled'});
        }
      } finally { await context.close(); }
    }
  }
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

test('real Stockfish 19 in mobile /game: actual play and localized evaluated results at both phone sizes', {timeout: 140_000}, async () => {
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
    await checkLauncherLabels(chrome,base);
    await checkAnalysisLayout(chrome,base);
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
        await checkShortPhone(page, size, 'entry', [page.locator('[data-mobile-move-navigation]')]);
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
