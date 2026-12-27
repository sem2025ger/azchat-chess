import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Chess } from 'chess.js';
import { chromium } from '../../server/node_modules/playwright/index.mjs';
import { build, preview } from 'vite';
import { computerPlayCopy, multiverseCopy } from '../src/utils/multiverseCopy.ts';

const root = resolve(import.meta.dirname, '..');
const chess = new Chess();
const fixtureSearches = {};
for (const [ply, move] of ['d2d4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6', 'b5a4', 'g8f6', 'e1g1', 'f8e7', 'f1e1', 'b7b5', 'a4b3', 'd7d6', 'c2c3', 'e8g8', 'h2h3', 'c6b8', 'd2d4', 'b8d7', 'c3c4', 'c8b7', 'b1c3'].entries()) {
  fixtureSearches[chess.fen()] = {
    reply: move,
    // Neutral fixture scores test the UI, not engine accuracy or move quality.
    cp: 0,
  };
  if (ply === 22) break;
  const uci = ply === 0 ? 'e2e4' : move;
  chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4) });
}

const otherLine = new Chess();
otherLine.move('d4');
fixtureSearches[otherLine.fen()] = { reply: 'd7d5', cp: 0 };

async function startFixture(browser, base, size, language, { evaluationFails = false, isMobile = true, reducedMotion = 'reduce', searches = fixtureSearches } = {}) {
  const page = await browser.newPage({ viewport: size, isMobile, hasTouch: isMobile, reducedMotion });
  await page.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
  await page.routeWebSocket('**/*', route => route.close());
  await page.addInitScript(({ language, fixtureSearches, evaluationFails }) => {
    if (!localStorage.getItem('app-language')) localStorage.setItem('app-language', language);
    localStorage.setItem('chess_confirmMobileMoves', 'false');
    localStorage.setItem('chess_sound', 'Muted / Off');
    window.__computerWorkers = [];
    // The real route, React board, session and UCI parser run. Only the worker replies are synthetic to control evals.
    window.Worker = class {
      constructor() { this.commands = []; window.__computerWorkers.push(this.commands); }
      emit(data) { queueMicrotask(() => this.onmessage?.({ data })); }
      postMessage(command) {
        this.commands.push(command);
        if (command === 'uci') {
          this.emit('option name UCI_LimitStrength type check default false');
          this.emit('option name UCI_Elo type spin default 1800 min 1500 max 3190');
          this.emit('uciok');
        } else if (command === 'isready') this.emit('readyok');
        else if (command.startsWith('position fen ')) this.fen = command.slice(13);
        else if (command === 'stop') this.emit('bestmove (none)');
        else if (command.startsWith('go ')) {
          const { reply, cp } = fixtureSearches[this.fen] ?? { reply: 'a2a3', cp: 0 };
          if (window.__holdPracticeReply && command.startsWith('go movetime')) return;
          setTimeout(() => {
            const startPv = 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7';
            const pv = !command.startsWith('go movetime') && this.fen?.includes(' w KQkq - 0 1') ? startPv : reply;
            this.emit(`info depth 12 multipv 1 score cp ${cp} pv ${pv}`);
            this.emit(`bestmove ${evaluationFails && !command.startsWith('go movetime') ? '(none)' : reply}`);
          }, command.startsWith('go movetime') ? 140 : 170);
        }
      }
      terminate() {}
    };
  }, { language, fixtureSearches: searches, evaluationFails });
  await page.goto(base + 'game', { waitUntil: 'domcontentloaded' });
  page.setDefaultTimeout(9_000);
  return page;
}

async function openMobilePractice(page, language) {
  const panel = page.getByTestId('multiverse-play');
  const launcher = page.getByRole('button', { name: computerPlayCopy[language].launcher, exact: true });
  const board = page.locator('.desktop-analysis-board-frame');
  await launcher.waitFor();
  await board.waitFor();
  await launcher.scrollIntoViewIfNeeded();
  const bounds = await launcher.evaluate(button => {
    const rect = button.getBoundingClientRect();
    const dock = document.querySelector('[data-mobile-app-nav]').getBoundingClientRect();
    const nav = document.querySelector('[data-mobile-move-navigation]').getBoundingClientRect();
    return { top: rect.top, bottom: rect.bottom, height: rect.height, dock: dock.top,
      navGap: rect.top - nav.bottom, left: rect.left - nav.left, right: rect.right - nav.right };
  });
  assert.ok(bounds.top >= 0 && bounds.bottom <= bounds.dock + 1, JSON.stringify(bounds));
  assert.ok(bounds.height === 48 && Math.abs(bounds.navGap - 8) < .1 &&
    Math.abs(bounds.left) < .1 && Math.abs(bounds.right) < .1, JSON.stringify(bounds));
  assert.equal(await launcher.getAttribute('aria-expanded'), 'false');
  assert.equal(await panel.isVisible(), false, 'no clipped duplicate launcher/config card');
  const moveNavigation = page.locator('[data-mobile-move-navigation]');
  const initialScroll = await page.locator('[data-route-scroll]').evaluate(el => el.scrollTop);
  await assertAboveMobileDock(moveNavigation);
  await page.locator('[data-route-scroll]').evaluate((el, top) => { el.scrollTop = top; }, initialScroll);
  const oldWidth = (await board.boundingBox()).width;
  await launcher.tap();
  await panel.waitFor();
  assert.equal(await launcher.getAttribute('aria-expanded'), 'true');
  assert.equal(await panel.getAttribute('data-computer-v2'), 'before', 'opening the options does not start a new game');
  assert.equal(await page.locator('#mobile-computer-practice').evaluate(el => el === document.activeElement), true);
  assert.ok(Math.abs((await board.boundingBox()).width - oldWidth) < 1, 'opening does not shrink the board');
  return panel;
}

async function assertAboveMobileDock(control, { withoutScroll = false } = {}) {
  const box = await control.evaluate((element, withoutScroll) => {
    const route = document.querySelector('[data-route-scroll]');
    if (withoutScroll) route.scrollTop = 0;
    else element.scrollIntoView({ block: 'end', behavior: 'instant' });
    const target = element.getBoundingClientRect();
    const dock = document.querySelector('[data-mobile-app-nav]').getBoundingClientRect();
    const hit = document.elementFromPoint(target.left + target.width / 2, target.bottom - 2);
    return { top: target.top, dockGap: dock.top - target.bottom, receivesPointer: element.contains(hit) };
  }, withoutScroll);
  assert.ok(box.top >= 0 && box.dockGap >= 11.9 && box.receivesPointer, JSON.stringify(box));
}

async function assertGeometry(panel, hasTitle = true) {
  await panel.waitFor();
  const geometry = await panel.evaluate(el => {
    const title = el.querySelector('h2');
    const text = document.createRange();
    if (title) text.selectNodeContents(title);
    return {
      viewport: window.innerWidth,
      page: document.documentElement.scrollWidth,
      panel: el.clientWidth,
      scroll: el.scrollWidth,
      title: title ? [...text.getClientRects()].length : 0,
      sameRow: new Set([...el.querySelectorAll('.computer-v2-actions button')].map(button => button.getBoundingClientRect().top)).size <= 1,
      buttons: [...el.querySelectorAll('button')].map(button => {
        const { width, height } = button.getBoundingClientRect();
        return [width, height];
      }),
    };
  });
  assert.ok(geometry.page <= geometry.viewport + 1, JSON.stringify(geometry));
  assert.ok(geometry.scroll <= geometry.panel + 1, JSON.stringify(geometry));
  assert.equal(geometry.title, hasTitle ? 1 : 0, 'practice heading has the expected visible line count');
  assert.ok(geometry.sameRow, 'practice controls remain on one row');
  for (const [width, height] of geometry.buttons) {
    assert.ok(width >= 43.9 && height >= 43.9, `button: ${width}×${height}`);
  }
}

async function play(page, from, to) {
  for (const sq of [from, to]) {
    const target = page.locator(`.desktop-analysis-main-board [data-square="${sq}"]:not([data-piece-square])`);
    await target.tap();
  }
}

async function checkFinishLabel(finish, copy) {
  assert.equal(await finish.innerText(), copy.finishShort);
  assert.equal(await finish.getAttribute('title'), copy.finish);
  assert.ok(await finish.evaluate(button => {
    const label = button.querySelector('.computer-v2-mobile-action');
    const range = document.createRange();
    range.selectNodeContents(label);
    const style = getComputedStyle(button);
    const available = button.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    return range.getClientRects().length === 1 && range.getBoundingClientRect().width <= available + 1;
  }), 'the short label is one line and fits its button');
}

async function checkFigurinePair(white, black, { size, baseline, filter, piece, blackPiece = piece }) {
  await white.waitFor();
  await black.waitFor();
  const metrics = element => {
    const {width,height} = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return {
      width, height, align: style.verticalAlign, mask: style.maskImage, image: style.backgroundImage, filter: style.filter,
      color: style.backgroundColor, src: element.getAttribute('src'),
      ariaHidden: element.getAttribute('aria-hidden'), htmlTag: element.tagName,
    };
  };
  const w = await white.evaluate(metrics);
  const b = await black.evaluate(metrics);
  assert.deepEqual([w.width,w.height,w.align], [b.width,b.height,b.align]);
  if (size) assert.deepEqual([b.width,b.height], [size,size]);
  if (baseline) assert.equal(b.align, baseline);
  else assert.ok(parseFloat(b.align) < 0);
  // Normalize optional zero-length blur in drop-shadow across Chromium versions.
  const baselineFilter = await black.evaluate((element, css) => {
    const probe = element.parentElement.appendChild(document.createElement('span'));
    probe.style.filter = css;
    const value = getComputedStyle(probe).filter;
    probe.remove();
    return value;
  }, filter);
  assert.equal(b.filter, baselineFilter);
  assert.equal(b.src, `/pieces/classic/b${blackPiece}.svg`);
  assert.equal(b.mask, 'none');
  assert.equal(b.htmlTag, 'IMG');
  assert.equal(w.htmlTag, 'SPAN');
  assert.equal(w.filter, 'none');
  // Owner, 27.12.2026: the white figurine has the form of the board piece, with its inner lines.
  assert.equal(w.mask, 'none');
  assert.ok(w.image.includes(`/pieces/notation/w${piece}.svg`), JSON.stringify(w));
  assert.equal(w.ariaHidden, 'true');
  assert.equal(b.ariaHidden, 'true');
}

async function checkMobileVariations(browser, base) {
  const page = await startFixture(browser, base, { width: 360, height: 640 }, 'en');
  const storageKey = 'chessaz.multiverse.branches.v1';
  const stored = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), storageKey);
  const label = (language, n) => `${multiverseCopy[language].branch} ${n}`;
  const panel = page.getByTestId('multiverse-play');
  const variations = page.getByTestId('multiverse-variations');
  async function language(code) {
    await page.evaluate(code => localStorage.setItem('app-language', code), code);
    await page.reload();
    await page.addStyleTag({ content: '#mobile-computer-practice button { font-family: system-ui, sans-serif !important; }' });
  }
  async function start(code) {
    const pv = page.locator('[data-mobile-engine-line] p').first();
    await checkFigurinePair(pv.locator('.computer-v2-light-figurine').first(),
      pv.locator('img[src$="/bN.svg"]').first(), { size: 21, baseline: '-3px', piece: 'N',
        filter: 'drop-shadow(rgb(211, 221, 204) 0px 0px 1px) drop-shadow(rgb(211, 221, 204) 0px 0px 1px)' });
    assert.match(await pv.getAttribute('aria-label'), /2\. Nf3 Nc6 3\. Bb5/);
    await openMobilePractice(page, code);
    await panel.getByRole('button', { name: computerPlayCopy[code].start, exact: true }).tap();
  }
  async function save(code) {
    await panel.getByRole('button', { name: multiverseCopy[code].save, exact: true }).tap();
    await panel.getByText(multiverseCopy[code].saved, {exact:true}).waitFor();
  }
  try {
    await start('en');
    const line = [
      ['e2','e4'], ['g1','f3'], ['f1','b5'], ['b5','a4'], ['e1','g1'],
      ['f1','e1'], ['a4','b3'], ['c2','c3'], ['h2','h3'], ['d2','d4'],
    ];
    async function playLine(length) {
      for (const [index,[from,to]] of line.slice(0,length).entries()) {
        await play(page, from, to);
        await page.waitForFunction(n => document.querySelectorAll('.computer-v2-san').length === n, (index + 1) * 2);
      }
    }
    await playLine(10);
    await save('en');
    const old = (await stored())[0];
    assert.equal(old.label, 'Variation 1');
    await language('ru');
    await start('ru');
    const firstPreview = variations.locator('.computer-v2-variation-preview').first();
    assert.match(await firstPreview.innerText(), /^Вариант 1 · 1\. e4/);
    assert.deepEqual(await firstPreview.locator('.computer-v2-preview-san').evaluateAll(nodes =>
      nodes.map(node => node.getAttribute('aria-label'))), ['1. e4', 'e5', '2. Nf3', 'Nc6', '3. Bb5', 'a6']);
    assert.match(await firstPreview.getAttribute('title'), /^1\. e4 e5 2\. Nf3 Nc6 3\. Bb5 a6 .*10\. d4 Nbd7$/);
    assert.doesNotMatch(await variations.innerText(), /полуход/);
    assert.ok(await variations.getByText(multiverseCopy.ru.compareHint, { exact: true }).isVisible());
    assert.deepEqual(await stored(), [old]);
    assert.ok(await panel.getByText(computerPlayCopy.ru.firstMove, { exact: true }).isVisible());
    await play(page, 'd2', 'd4');
    await page.waitForFunction(() => document.querySelectorAll('.computer-v2-san').length === 2);
    assert.equal(await panel.getByText(computerPlayCopy.ru.firstMove, { exact: true }).isVisible(), false);
    await save('ru');
    const mixed = await stored();
    assert.deepEqual(mixed.map(x => x.label), ['Variation 1', 'Вариант 2']);
    for (const code of ['ru', 'de']) {
      if (code === 'de') {
        await language(code);
        await start(code);
        await play(page, 'd2', 'd4');
        await page.waitForFunction(() => document.querySelectorAll('.computer-v2-san').length === 2);
      } else {
        await page.addStyleTag({ content: '#mobile-computer-practice button { font-family: system-ui, sans-serif !important; }' });
      }
      const copy = multiverseCopy[code];
      const compareText = code === 'ru' ? '2 варианта из одной позиции' : '2 Varianten aus derselben Stellung';
      assert.ok(await variations.getByText(compareText, {exact:true}).isVisible());
      assert.doesNotMatch(await variations.innerText(), /полуход|Halbzüge/);
      assert.deepEqual((await variations.locator('li > span:first-child').allInnerTexts()).map(s => s.split(' ·')[0]), [label(code,1),label(code,2)]);
      assert.equal(await variations.getByText(copy.compareHint, { exact: true }).isVisible(), false);
      for (const row of await variations.locator('li').all()) {
        const remove = row.getByRole('button', { name: copy.delete, exact: true });
        assert.equal(await remove.getAttribute('title'), copy.delete);
        assert.equal(await remove.innerText(), '');
        assert.ok(await remove.locator('svg').isVisible());
        const buttons = await row.getByRole('button').evaluateAll(nodes => nodes.map(node => {
          const box = node.getBoundingClientRect();
          const style = getComputedStyle(node);
          return {top:box.top,height:box.height,width:box.width,right:box.right,
            usableRight:node.closest('li').getBoundingClientRect().right,
            font:style.fontSize,padding:style.paddingInline,text:node.innerText};
        }));
        assert.equal(buttons.length,4);
        assert.ok(buttons.every(x=>x.top===buttons[0].top && x.right<=x.usableRight),JSON.stringify({code,buttons}));
        assert.deepEqual([buttons[3].width,buttons[3].height],[44,44]);
        console.log('Mobile variation actions',code,JSON.stringify(buttons));
      }
      if (process.env.SECTIONS_CAPTURE) {
        const output = join(process.env.SECTIONS_CAPTURE, 'computer-play-real');
        await mkdir(output, {recursive:true});
        for (const height of (code === 'ru' ? [720,740] : [740])) {
          await page.setViewportSize({width:393,height});
          await variations.scrollIntoViewIfNeeded();
          await page.screenshot({path:join(output,`practice-variations-${code}-393x${height}.png`),animations:'disabled'});
        }
        await page.setViewportSize({width:360,height:640});
      }
    }
    for (const code of ['ru', 'de']) {
      await language(code);
      await start(code);
      await playLine(10);
      const ribbon = panel.getByTestId('multiverse-moves');
      const bishop = await ribbon.locator('[aria-label="Be7"]').getAttribute('aria-label');
      assert.equal(bishop, 'Be7');
      await checkFigurinePair(ribbon.locator('[aria-label="3. Bb5"] .computer-v2-light-figurine'),
        ribbon.locator('[aria-label="Be7"] img[data-san-piece="b"]'), { piece:'B',
          filter:'drop-shadow(rgb(240, 243, 246) 0.37px 0px) drop-shadow(rgb(240, 243, 246) -0.37px 0px) drop-shadow(rgb(240, 243, 246) 0px 0.37px) drop-shadow(rgb(240, 243, 246) 0px -0.37px)' });
      const scrolling = await ribbon.evaluate(el => {
        const px = el.scrollHeight - el.clientHeight;
        el.scrollTop = 0;
        const start = el.scrollTop;
        el.scrollTop = px;
        return [getComputedStyle(el).scrollbarWidth, getComputedStyle(el, '::-webkit-scrollbar').display, start, el.scrollTop];
      });
      assert.deepEqual(scrolling.slice(0,3), ['none','none',0]);
      assert.ok(scrolling[3] > 0, JSON.stringify(scrolling));
      if (process.env.SECTIONS_CAPTURE && code === 'ru') {
        const output = join(process.env.SECTIONS_CAPTURE, 'computer-play-real');
        for (const height of [720,740]) {
          await page.setViewportSize({width:393,height});
          await panel.scrollIntoViewIfNeeded();
          // Keep the first exchange of knights and both bishops in the visible ribbon.
          await ribbon.evaluate(el => {
            const line = el.querySelector('[aria-label="2. Nf3"]').getBoundingClientRect();
            el.scrollTop += line.top - el.getBoundingClientRect().top;
          });
          await page.screenshot({path:join(output,`practice-moves-ru-393x${height}.png`),animations:'disabled'});
        }
        await page.setViewportSize({width:360,height:640});
      }
    }
    assert.deepEqual(await stored(), mixed);
    // Add three distinct, legal variations from the same root for the Russian plural form.
    const extra = ['c4','Nf3','g3'].map((san,index) => {
      const game = new Chess(old.rootFen);
      game.move(san);
      return {id:`extra-${index}`, label:`Old label ${index}`, rootFen:old.rootFen, positions:[old.rootFen,game.fen()], moves:[san]};
    });
    await page.evaluate(({key, entries}) => localStorage.setItem(key, JSON.stringify(entries)), {key:storageKey, entries:[...mixed,...extra]});
    await language('ru');
    await openMobilePractice(page, 'ru');
    assert.ok(await variations.getByText('5 вариантов из одной позиции',{exact:true}).isVisible());
    // Different roots do not offer Compare, but must not bring back the one-variation hint.
    const differentRoots = [{...old, rootFen:old.positions[1], positions:old.positions.slice(1), moves:old.moves.slice(1)}, mixed[1]];
    await page.evaluate(({key, entries}) => localStorage.setItem(key, JSON.stringify(entries)), {key:storageKey, entries:differentRoots});
    await language('ru');
    await openMobilePractice(page, 'ru');
    assert.equal(await variations.locator('li').count(), 2);
    assert.equal(await variations.getByTestId('multiverse-compare').count(), 0);
    assert.match(await variations.locator('.computer-v2-variation-preview').first().getAttribute('title'), /^1…e5 2\. Nf3/);
    assert.equal(await variations.getByText(multiverseCopy.ru.compareHint, { exact:true }).isVisible(), false);
    await panel.getByRole('button',{name:computerPlayCopy.ru.asBlack,exact:true}).tap();
    await page.evaluate(() => { window.__holdPracticeReply = true; });
    await panel.getByRole('button',{name:computerPlayCopy.ru.start,exact:true}).tap();
    await panel.getByRole('status').getByText(computerPlayCopy.ru.thinkingShort,{exact:true}).waitFor();
    assert.equal(await panel.locator('.computer-v2-san').count(),0);
    assert.equal(await panel.getByText(computerPlayCopy.ru.firstMove, { exact:true }).isVisible(),false);
  } finally { await page.close(); }
}

test('Play vs computer V2 mobile layout and behavior; legacy form unchanged without its flag', { timeout: 240_000 }, async () => {
  const outDir = await mkdtemp(join(tmpdir(), 'chessaz-computer-v2-'));
  const executablePath = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
  const browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--disable-gpu'], timeout: 12_000 });
  try {
    for (const enabled of [false, true]) {
      const dir = join(outDir, String(enabled));
      await build({ root, logLevel: 'error', define: {
        'import.meta.env.VITE_CHESSAZ_MULTIVERSE': JSON.stringify('true'),
        'import.meta.env.VITE_COMPUTER_PLAY_V2': JSON.stringify(String(enabled)),
        'import.meta.env.VITE_SERVER_URL': JSON.stringify('http://127.0.0.1:6129'),
        'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://fixture.supabase.co'),
        'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('fixture'),
      }, build: { outDir: dir } });
      const server = await preview({ root, build: { outDir: dir }, preview: { host: '127.0.0.1', port: 0 } });
      const base = server.resolvedUrls.local[0];
      try {
        for (const size of [{ width: 360, height: 800 }, { width: 390, height: 844 }]) {
          const page = await startFixture(browser, base, size, 'ru');
          try {
            const panel = page.getByTestId('multiverse-play');
            if (!enabled) {
              await panel.waitFor();
              assert.equal(await page.locator('[data-computer-v2-launcher]').count(), 0);
              assert.equal(await page.locator('[data-mobile-engine-line]').count(), 2);
              assert.equal(await panel.getAttribute('data-computer-v2'), null);
              assert.equal(await panel.locator('select').count(), 2);
              await panel.getByRole('button', { name: multiverseCopy.ru.start, exact: true }).tap();
              assert.equal((await panel.getByTestId('multiverse-moves').innerText()).trim(), '—');
              assert.ok(await panel.getByRole('button', { name: multiverseCopy.ru.retry, exact: true }).isVisible());
              assert.equal(await page.evaluate(() => window.__computerWorkers.flat().some(cmd => cmd.includes('UCI_Elo'))), false);
              continue;
            }

            const copy = computerPlayCopy.ru;
            if (size.width === 390) {
              await page.setViewportSize({ width: 390, height: 640 });
              await page.locator('[data-mobile-move-navigation]').waitFor();
              await assertAboveMobileDock(page.locator('[data-mobile-move-navigation]'), { withoutScroll: true });
              await page.setViewportSize(size);
            }
            await openMobilePractice(page, 'ru');
            assert.equal(await panel.getAttribute('data-computer-v2'), 'before');
            assert.equal(await panel.locator('select').count(), 0);
            assert.equal(await panel.getByRole('button', { name: /1700/ }).getAttribute('aria-pressed'), 'true');
            await assertGeometry(panel, false);

            await panel.getByRole('button', { name: /1400/ }).tap();
            await panel.getByRole('button', { name: copy.start, exact: true }).tap();
            const strip = panel.getByTestId('multiverse-moves');
            await strip.getByText(copy.firstMove, { exact: true }).waitFor();
            assert.ok(await panel.getByRole('button', { name: copy.takeback, exact: true }).isDisabled());
            assert.equal(await panel.getByRole('button', { name: copy.restart, exact: true }).count(), 0);
            assert.equal(await panel.getByRole('button', { name: multiverseCopy.ru.retry, exact: true }).count(), 0);
            await panel.getByRole('status').getByText(/Ваш ход/).waitFor();
            await panel.getByText('≈1500 Elo', { exact: true }).waitFor();
            await play(page, 'e2', 'e4');
            await page.waitForFunction(() => document.querySelectorAll('.computer-v2-san').length === 2);
            await panel.getByRole('button', { name: copy.takeback, exact: true }).tap();
            await strip.getByText(copy.firstMove, { exact: true }).waitFor();
            await panel.getByRole('status').getByText(/Ваш ход/).waitFor();
            const redo = panel.getByRole('button', {name: copy.redo, exact: true});
            const searches = () => page.evaluate(() => window.__computerWorkers.flat().filter(x => x === 'go movetime 1000').length);
            const searched = await searches();
            await redo.tap();
            await page.waitForFunction(() => document.querySelectorAll('.computer-v2-san').length === 2);
            assert.deepEqual(await strip.locator('.computer-v2-san').evaluateAll(nodes =>
              nodes.map(node => node.getAttribute('aria-label'))), ['1. e4', 'e5']);
            assert.equal(await searches(), searched, 'redo restores exact response without searching');
            assert.ok(await redo.isDisabled());
            await panel.getByRole('button', { name: copy.takeback, exact: true }).tap();
            await strip.getByText(copy.firstMove, { exact: true }).waitFor();
            await panel.getByRole('status').getByText(/Ваш ход/).waitFor();
            if (size.width === 360) {
              await play(page, 'd2', 'd4');
              await page.waitForFunction(() => document.querySelectorAll('.computer-v2-san').length === 2);
              await panel.getByRole('button', { name: multiverseCopy.ru.save, exact: true }).tap();
              assert.equal(await page.getByTestId('multiverse-variations').locator('li').count(), 1);
              await panel.getByRole('button', { name: copy.takeback, exact: true }).tap();
              await strip.getByText(copy.firstMove, { exact: true }).waitFor();
              await panel.getByRole('status').getByText(/Ваш ход/).waitFor();
            }
            for (const [from, to, plies] of [['e2','e4',2], ['g1','f3',4], ['f1','b5',6]]) {
              await play(page, from, to);
              await page.waitForFunction(n => document.querySelectorAll('.computer-v2-san').length === n, plies);
            }
            await assertGeometry(panel);
            const moves = strip.locator('.computer-v2-san');
            assert.deepEqual(await moves.evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label'))), ['1. e4', 'e5', '2. Nf3', 'Nc6', '3. Bb5', 'a6']);
            assert.equal(await moves.locator('img[data-san-piece="w"]').count(), 2);
            assert.equal(await moves.locator('img[data-san-piece="b"]').count(), 1);
            assert.equal(await panel.locator('.computer-v2-split dd').count(), 0, 'no pre-finish accuracy');
            const actions = panel.locator('.computer-v2-actions button');
            assert.deepEqual(await actions.allInnerTexts(), ['Назад', 'Вперёд', 'Заново', 'Сохранить']);
            const save = panel.getByRole('button', { name: multiverseCopy.ru.save, exact: true });
            await save.tap();
            assert.ok(await save.isDisabled());
            await panel.getByText(multiverseCopy.ru.saved, { exact: true }).waitFor();
            assert.equal(await panel.getByText(copy.alreadySaved, { exact: true }).count(), 0);
            const variationCount = size.width === 360 ? 2 : 1;
            assert.equal(await page.getByTestId('multiverse-variations').locator('li').count(), variationCount);
            assert.equal(await page.evaluate(() => localStorage.getItem('chessaz.computerPlay.strength.v1')), '1400');
            const finish = panel.getByRole('button', { name: copy.finish, exact: true });
            await checkFinishLabel(finish, copy);
            await assertAboveMobileDock(finish);
            if (size.width === 390) {
              await page.setViewportSize({ width: 390, height: 640 });
              await page.addStyleTag({content:'#mobile-computer-practice .computer-v2-finish {font-family: system-ui, sans-serif !important;}'});
              await checkFinishLabel(finish, copy);
              await assertAboveMobileDock(finish, { withoutScroll: true });
              await assertAboveMobileDock(panel.locator('.computer-v2-actions'), { withoutScroll: true });
              await page.setViewportSize(size);
            }
            await finish.tap();
            await panel.getByText(multiverseCopy.ru.evaluating, { exact: true }).waitFor();
            assert.equal(await panel.locator('dd').count(), 0, 'loading shows no number');
            await panel.getByText(copy.takebackCount.replace('{count}', size.width === 360 ? '3' : '2'), { exact: true }).waitFor();
            await assertGeometry(panel, false);
            assert.deepEqual(await panel.locator('dt').allTextContents(), [copy.accuracy, copy.computer]);
            for (const percent of await panel.locator('dd').allTextContents()) assert.match(percent, /^\d{1,3},\d%$/);
            // Owner 12.12.2026: the result card shows the game moves and two next steps instead of empty space.
            assert.deepEqual(await panel.locator('.computer-v2-result-actions button').allTextContents(), [copy.newGame, copy.openInAnalysis]);
            // Owner 13.12.2026: the back arrow is inside the card, top-right, not on its own row above it.
            const back = panel.locator('.computer-v2-result-top > nav').getByRole('button', { name: multiverseCopy.ru.stop, exact: true });
            const [backBox, cardBox] = [await back.boundingBox(), await panel.boundingBox()];
            assert.ok(backBox.y > cardBox.y && backBox.x + backBox.width < cardBox.x + cardBox.width, JSON.stringify({backBox, cardBox}));
            assert.equal(await panel.locator('button').count(), 3);
            assert.equal(await panel.getByTestId('multiverse-result-moves').count(), 1);
            for (const action of await panel.locator('.computer-v2-result-actions button').all()) assert.ok((await action.boundingBox()).height >= 44);
            await assertAboveMobileDock(panel.locator('.computer-v2-result-actions'), { withoutScroll: true });
            await page.setViewportSize({ width: size.width, height: 717 }); // Android Chrome on the owner's phone
            await assertAboveMobileDock(panel.locator('.computer-v2-result-actions'), { withoutScroll: true });
            await page.setViewportSize(size);
            assert.equal(await panel.locator('svg').count(), await panel.locator('.computer-v2-result-nav svg').count(), 'result card has no graph, only the back arrow');
            assert.equal(await panel.locator('.computer-v2-result-nav svg').count(), 1);
            assert.equal(await page.getByTestId('multiverse-variations').count(), 0);
            await page.getByRole('navigation', { name: multiverseCopy.ru.stop, exact: true })
              .getByRole('button', { name: multiverseCopy.ru.stop, exact: true }).tap();

            await openMobilePractice(page, 'ru');
            await panel.getByRole('button', { name: copy.start, exact: true }).tap();
            await panel.getByRole('status').getByText(/Ваш ход/).waitFor();
            for (const [from, to, plies] of [['e2','e4',2], ['g1','f3',4], ['f1','b5',6]]) {
              await play(page, from, to);
              await page.waitForFunction(n => document.querySelectorAll('.computer-v2-san').length === n, plies);
            }
            await save.tap();
            assert.ok(await save.isDisabled());
            await panel.getByText(copy.alreadySaved, { exact: true }).waitFor();
            assert.equal(await panel.getByText(multiverseCopy.ru.saved, { exact: true }).count(), 0);
            assert.equal(await page.getByTestId('multiverse-variations').locator('li').count(), variationCount);
            await panel.getByText(copy.alreadySaved, { exact: true }).waitFor({ state: 'hidden', timeout: 4200 });
            if (size.width === 360) {
              const line = [['b5','a4',8], ['e1','g1',10], ['f1','e1',12], ['a4','b3',14],
                ['c2','c3',16], ['h2','h3',18], ['d2','d4',20], ['c3','c4',22]];
              const actionsTop = () => panel.evaluate(el =>
                el.querySelector('.computer-v2-actions').getBoundingClientRect().top - el.getBoundingClientRect().top);
              const initialControlY = await actionsTop();
              for (const [from,to,plies] of line) {
                await play(page,from,to);
                await page.waitForFunction(n => document.querySelectorAll('.computer-v2-san').length === n, plies);
              }
              const ribbon = await strip.evaluate(el => ({
                scrollHeight:el.scrollHeight, height:el.clientHeight,
                gap:el.scrollHeight - el.clientHeight - el.scrollTop,
              }));
              assert.ok(ribbon.scrollHeight > ribbon.height && ribbon.gap <= 1, JSON.stringify(ribbon));
              assert.ok(Math.abs(await actionsTop() - initialControlY) < 1, 'controls do not move as rows overflow');
              await strip.evaluate(el => { el.scrollTop = 0; });
              assert.equal(await strip.evaluate(el=>el.scrollTop), 0, 'older turns remain browsable');
            }
            const workers = await page.evaluate(() => window.__computerWorkers);
            assert.ok(workers.some(commands => commands.includes('go movetime 1000')));
            assert.ok(workers.filter(commands => commands.some(cmd => cmd.includes('UCI_Elo'))).every(commands => commands.includes('setoption name UCI_Elo value 1500')));
            assert.ok(workers.filter(commands => commands.some(cmd => cmd.startsWith('go depth'))).every(commands => commands.every(cmd => !cmd.includes('UCI_LimitStrength'))));
          } finally {
            await page.close();
          }
        }
        if (enabled) {
          await checkMobileVariations(browser, base);
          const narrow = await startFixture(browser, base, { width: 320, height: 600 }, 'ru');
          try {
            await narrow.addStyleTag({ content: 'html { font-size: 125% !important; }' });
            await openMobilePractice(narrow, 'ru');
          } finally { await narrow.close(); }
          for (const [language, evaluationFails] of [['en',false], ['de',false], ['az',false], ['tr',false], ['ua',false], ['ua',true]]) {
            const page = await startFixture(browser, base, { width: 360, height: 640 }, language, { evaluationFails });
            try {
              const panel = page.getByTestId('multiverse-play');
              const copy = computerPlayCopy[language];
              const mw = multiverseCopy[language];
              await page.locator('[data-mobile-move-navigation]').waitFor();
              await assertAboveMobileDock(page.locator('[data-mobile-move-navigation]'), { withoutScroll: true });
              await openMobilePractice(page, language);
              await panel.getByRole('button', { name: copy.start, exact: true }).waitFor();
              await assertGeometry(panel, false);
              await panel.getByRole('button', { name: copy.start, exact: true }).tap();
              await panel.getByRole('status').getByText(new RegExp(mw.yourMove)).waitFor();
              await play(page, 'e2', 'e4');
              await page.waitForFunction(() => document.querySelectorAll('.computer-v2-san').length === 2);
              await assertGeometry(panel);
              if (language === 'de') {
                const cdp = await page.context().newCDPSession(page);
                await cdp.send('DOM.enable');
                await cdp.send('CSS.enable');
                const {root} = await cdp.send('DOM.getDocument');
                const {nodeId} = await cdp.send('DOM.querySelector', {nodeId:root.nodeId,selector:'#mobile-computer-practice .computer-v2-title'});
                const platformFonts = () => cdp.send('CSS.getPlatformFontsForNode', {nodeId});
                await page.evaluate(() => document.fonts.ready);
                console.log('Practice heading DE 360×640 native fonts:', JSON.stringify(await platformFonts()));
                await page.addStyleTag({content:'#root #mobile-computer-practice .computer-v2-title {font-family: system-ui, sans-serif !important;}'});
                await assertGeometry(panel);
                const fallback = await platformFonts();
                assert.ok(fallback.fonts.length && fallback.fonts.every(font => !font.isCustomFont), JSON.stringify(fallback));
                console.log('Practice heading DE 360×640 forced fallback fonts:', JSON.stringify(fallback));
                if (process.env.SECTIONS_CAPTURE) {
                  const output = join(process.env.SECTIONS_CAPTURE,'computer-play-real');
                  await mkdir(output,{recursive:true});
                  await panel.screenshot({path:join(output,'practice-heading-actions-de-360x640.png'),animations:'disabled'});
                }
                await cdp.detach();
              }
              assert.deepEqual(await panel.locator('.computer-v2-actions button').allInnerTexts(), [copy.backShort, copy.redoShort, copy.restartShort, copy.saveShort]);
              const finish = panel.getByRole('button', { name: copy.finish, exact: true });
              await page.addStyleTag({content:'#mobile-computer-practice .computer-v2-finish {font-family: system-ui, sans-serif !important;}'});
              await checkFinishLabel(finish, copy);
              await assertAboveMobileDock(finish, { withoutScroll: true });
              await assertAboveMobileDock(panel.locator('.computer-v2-actions'), { withoutScroll: true });
              await finish.tap();
              if (evaluationFails) {
                await panel.getByRole('alert').getByText(copy.accuracyUnavailable).waitFor();
                assert.equal(await panel.locator('dd').count(), 0);
              } else {
                await panel.getByText(copy.accuracy, { exact: true }).waitFor();
                for (const percent of await panel.locator('dd').allTextContents()) {
                  assert.match(percent, language === 'en' ? /^\d{1,3}\.\d%$/ : /^\d{1,3},\d%$/, language);
                }
                assert.equal(await panel.getByText(copy.takebackCount.replace('{count}', '0'), { exact: true }).count(), 0);
              }
              await assertGeometry(panel, false);
            } finally { await page.close(); }
          }
        }
      } finally { await server.close(); }
    }
  } finally { await browser.close(); await rm(outDir, { recursive: true, force: true }); }
});

test('mobile 390x717: real touch scroll chains from practice ribbons; the Analysis board keeps its width', { timeout: 65_000 }, async () => {
  const outDir = await mkdtemp(join(tmpdir(), 'chessaz-practice-scroll-'));
  const executablePath = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
  const browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--disable-gpu'], timeout: 12_000 });
  let server;
  try {
    await build({ root, logLevel: 'error', define: {
      'import.meta.env.VITE_CHESSAZ_MULTIVERSE': JSON.stringify('true'),
      'import.meta.env.VITE_COMPUTER_PLAY_V2': JSON.stringify('true'),
      'import.meta.env.VITE_SERVER_URL': JSON.stringify('http://127.0.0.1:6129'),
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://fixture.supabase.co'),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('fixture'),
    }, build: { outDir } });
    server = await preview({ root, build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
    const base = server.resolvedUrls.local[0];
    const page = await startFixture(browser, base, { width: 390, height: 717 }, 'ru');
    const cdp = await page.context().newCDPSession(page);
    const route = page.locator('[data-analysis-route] [data-route-scroll]');
    const board = page.locator('.desktop-analysis-board-frame');
    const pos = () => route.evaluate(el => ({ top: el.scrollTop, max: el.scrollHeight - el.clientHeight }));
    const setTop = top => route.evaluate((el, y) => { el.scrollTop = y; }, top);
    async function swipe(target, direction) {
      const centre = await target.evaluate(el => {
        const rect = el.getBoundingClientRect();
        const x = Math.round(rect.left + rect.width / 2);
        const y = Math.round(rect.top + rect.height / 2);
        return { x, y, hit: el.contains(document.elementFromPoint(x, y)) };
      });
      assert.ok(centre.hit, 'Swipe must hit target center: ' + JSON.stringify(centre));
      let { x, y } = centre;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{x, y}] });
      for (let i = 0; i < 12; i++) {
        y += direction * 20;
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{x, y}] });
        await page.waitForTimeout(16);
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForFunction(() => new Promise(resolve => {
        const el = document.querySelector('[data-analysis-route] [data-route-scroll]');
        const y = el.scrollTop;
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(el.scrollTop === y)));
      }));
    }
    const panel = await openMobilePractice(page, 'ru');
    const copy = computerPlayCopy.ru;
    await panel.getByRole('button', { name: copy.start, exact: true }).tap();
    const ribbon = panel.getByTestId('multiverse-moves');
    for (const [i,[from,to]] of [['e2','e4'],['g1','f3'],['f1','b5'],['b5','a4'],['e1','g1'],['f1','e1'],['a4','b3'],['c2','c3'],['h2','h3'],['d2','d4']].entries()) {
      await play(page,from,to);
      await page.waitForFunction(n => document.querySelectorAll('.computer-v2-san').length === n, (i+1)*2);
    }
    const activeWidth = (await board.boundingBox()).width;
    const max = (await pos()).max;
    assert.ok(max >= 20, 'Route must really overflow: ' + max);
    assert.ok(await ribbon.evaluate(el => el.scrollHeight > el.clientHeight), 'Ribbon must really overflow');

    const variations = page.getByTestId('multiverse-variations');
    await setTop(max);
    await swipe(variations, 1);
    const control = await pos();
    assert.ok(max - control.top >= 20, 'Control swipe from variations must work: ' + JSON.stringify({max, ...control}));

    const upwardFromBottom = async strip => {
      await setTop(0);
      assert.equal((await pos()).top, 0);
      await strip.evaluate(el => { el.scrollTop = el.scrollHeight; });
      await swipe(strip, -1);
      return (await pos()).top;
    };
    const up = await upwardFromBottom(ribbon);
    await setTop(max);
    await ribbon.evaluate(el => { el.scrollTop = el.scrollHeight; });
    const historyBottom = await ribbon.evaluate(el => el.scrollTop);
    await swipe(ribbon, 1);
    const firstDown = await pos();
    const historyAfter = await ribbon.evaluate(el => el.scrollTop);
    assert.ok(historyAfter < historyBottom, 'Earlier turns must still be reachable by touch');
    if (firstDown.top > 0) await swipe(ribbon, 1);
    const down = await pos();
    const mobileScrollbar = await route.evaluate(el => getComputedStyle(el).scrollbarWidth);

    await panel.getByRole('button', { name: copy.finish, exact: true }).tap();
    const result = panel.getByTestId('multiverse-result-moves');
    await result.waitFor();
    const resultWidth = (await board.boundingBox()).width;
    const resultScrolls = (await pos()).max >= 20 && await result.evaluate(el => el.scrollHeight > el.clientHeight);
    const resultCheck = resultScrolls
      ? await upwardFromBottom(result)
      : await result.evaluate(el => getComputedStyle(el).overscrollBehaviorY);

    const desktop = await browser.newPage({ viewport: { width:1280, height:900 } });
    await desktop.route('**/*', req => req.request().url().startsWith(base) ? req.continue() : req.abort());
    await desktop.routeWebSocket('**/*', ws => ws.close());
    await desktop.goto(base + 'game', { waitUntil: 'domcontentloaded' });
    const desktopScrollbar = await desktop.locator('[data-analysis-route] [data-route-scroll]').evaluate(el => getComputedStyle(el).scrollbarWidth);
    const measurements = {control: max - control.top, up, firstDown: firstDown.top, down:down.top,
      mobileScrollbar, desktopScrollbar, activeWidth, resultWidth, resultScrolls, resultCheck};
    console.log('Practice touch 390x717:', JSON.stringify(measurements));
    assert.ok(up >= 20 && down.top === 0, 'Practice ribbon trapped route scroll: ' + JSON.stringify(measurements));
    if (resultScrolls) assert.ok(resultCheck >= 20, 'Result ribbon trapped route scroll: ' + JSON.stringify(measurements));
    else assert.equal(resultCheck, 'auto', 'Result ribbon must allow scroll chaining');
    assert.equal(mobileScrollbar, 'none');
    assert.notEqual(desktopScrollbar, 'none');
    assert.ok(Math.abs(activeWidth - resultWidth) < 1, 'Board width jump: ' + JSON.stringify(measurements));
  } finally {
    await browser.close();
    await server?.close();
    await rm(outDir, { recursive: true, force: true });
  }
});

async function withMobilePracticeResult(run) {
  const outDir = await mkdtemp(join(tmpdir(), 'chessaz-practice-result-'));
  const executablePath = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
  let browser, server;
  try {
    await build({ root, logLevel: 'error', define: {
      'import.meta.env.VITE_CHESSAZ_MULTIVERSE': JSON.stringify('true'),
      'import.meta.env.VITE_COMPUTER_PLAY_V2': JSON.stringify('true'),
      'import.meta.env.VITE_SERVER_URL': JSON.stringify('http://127.0.0.1:6129'),
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://fixture.supabase.co'),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('fixture'),
    }, build: { outDir } });
    server = await preview({ root, build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
    browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--disable-gpu'], timeout: 12_000 });
    const page = await startFixture(browser, server.resolvedUrls.local[0], { width: 390, height: 717 }, 'ru');
    await run(page, await openMobilePractice(page, 'ru'), computerPlayCopy.ru);
  } finally {
    await browser?.close();
    await server?.close();
    await rm(outDir, { recursive: true, force: true });
  }
}

test('mobile 390x717: finished practice reveals the last move without moving the route', { timeout: 65_000 }, async () => {
  await withMobilePracticeResult(async (page, panel, copy) => {
    await panel.getByRole('button', { name: copy.start, exact: true }).tap();
    const line = [['e2','e4'],['g1','f3'],['f1','b5'],['b5','a4'],['e1','g1'],['f1','e1'],['a4','b3'],['c2','c3'],['h2','h3'],['d2','d4']];
    for (const [i, [from, to]] of line.entries()) {
      await play(page, from, to);
      await page.waitForFunction(count => document.querySelectorAll('[data-testid="multiverse-moves"] .computer-v2-san').length === count, (i + 1) * 2);
    }
    const route = page.locator('[data-analysis-route] [data-route-scroll]');
    const before = await route.evaluate(el => { el.scrollTop = 0; return el.scrollTop; });
    // Dispatch the same button event without Playwright scrolling or focusing the button.
    await panel.getByRole('button', { name: copy.finish, exact: true }).dispatchEvent('click');
    const ribbon = panel.getByTestId('multiverse-result-moves');
    await ribbon.waitFor();
    const result = await ribbon.evaluate(el => {
      const strip = el.getBoundingClientRect();
      const last = el.querySelector('.computer-v2-numbered-turn:last-child .computer-v2-san:last-child');
      const chip = last.getBoundingClientRect();
      const top = strip.top + el.clientTop;
      const left = strip.left + el.clientLeft;
      return {
        label: last.getAttribute('aria-label'), top: el.scrollTop, height: el.clientHeight, total: el.scrollHeight,
        visible: chip.top >= top - 1 && chip.bottom <= top + el.clientHeight + 1
          && chip.left >= left - 1 && chip.right <= left + el.clientWidth + 1,
      };
    });
    const after = await route.evaluate(el => el.scrollTop);
    console.log('Practice result ribbon:', JSON.stringify({ ...result, routeBefore: before, routeAfter: after }));
    assert.equal(result.label, 'Nbd7');
    assert.ok(result.total > result.height, 'the result ribbon must really overflow');
    assert.equal(after, before, 'finishing must not scroll the Analysis route');
    assert.ok(result.top + result.height >= result.total - 1, 'result must open at the end of the move history');
    assert.equal(result.visible, true, 'the final move chip must be fully visible inside the ribbon');
  });
});

test('mobile 390x717: Open in analysis keeps Black at the bottom and Flip still works', { timeout: 65_000 }, async () => {
  await withMobilePracticeResult(async (page, panel, copy) => {
    await panel.getByRole('button', { name: copy.asBlack, exact: true }).tap();
    await panel.getByRole('button', { name: copy.start, exact: true }).tap();
    const moves = page.getByTestId('multiverse-moves').locator('.computer-v2-san');
    await moves.first().waitFor();
    await play(page, 'd7', 'd5');
    await moves.nth(1).waitFor();
    const firstSquare = () => page.locator('.desktop-analysis-main-board [data-square]:not([data-piece-square])').first().getAttribute('data-square');
    assert.equal(await firstSquare(), 'h1', 'practice is played as Black');
    await panel.getByRole('button', { name: copy.finish, exact: true }).tap();
    await panel.getByRole('button', { name: copy.openInAnalysis, exact: true }).tap();
    const orientation = await firstSquare();
    console.log('Practice to Analysis first square:', orientation);
    assert.equal(orientation, 'h1', 'Analysis must open with Black at the bottom');
    await page.locator('[data-mobile-board-flip]').tap();
    assert.equal(await firstSquare(), 'a8', 'Flip must put White at the bottom');
  });
});

async function withOrientationFixture(run) {
  const outDir = await mkdtemp(join(tmpdir(), 'chessaz-orientation-'));
  const executablePath = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
  let browser, server;
  try {
    await build({ root, logLevel: 'error', define: {
      'import.meta.env.VITE_CHESSAZ_MULTIVERSE': JSON.stringify('true'),
      'import.meta.env.VITE_COMPUTER_PLAY_V2': JSON.stringify('true'),
      'import.meta.env.VITE_SERVER_URL': JSON.stringify('http://127.0.0.1:6129'),
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://fixture.supabase.co'),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('fixture'),
    }, build: { outDir } });
    server = await preview({ root, build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
    browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--disable-gpu'], timeout: 12_000 });
    await run(({ isMobile = true, reducedMotion = 'reduce' } = {}) =>
      startFixture(browser, server.resolvedUrls.local[0], isMobile ? { width: 390, height: 717 } : { width: 1280, height: 900 }, 'ru', { isMobile, reducedMotion }));
  } finally {
    await browser?.close();
    await server?.close();
    await rm(outDir, { recursive: true, force: true });
  }
}

const analysisBoard = '.desktop-analysis-main-board';
const firstAnalysisSquare = page => page.locator(analysisBoard + ' [data-square]:not([data-piece-square])').first().getAttribute('data-square');
const sideControl = (panel, side) => panel.getByRole('button', { name: computerPlayCopy.ru[side], exact: true });
const evaluationBar = page => page.locator('.desktop-analysis-evaluation > div');

test('orientation: mobile practice side previews immediately and survives closing or starting', { timeout: 65_000 }, async () => {
  await withOrientationFixture(async open => {
    const page = await open();
    const panel = await openMobilePractice(page, 'ru');
    const launcher = page.getByRole('button', { name: computerPlayCopy.ru.launcher, exact: true });
    await sideControl(panel, 'asBlack').tap();
    assert.equal(await firstAnalysisSquare(page), 'h1', 'Black before start');
    await sideControl(panel, 'asWhite').tap();
    assert.equal(await firstAnalysisSquare(page), 'a8', 'White before start');
    await sideControl(panel, 'asBlack').tap();
    await launcher.tap();
    assert.equal(await launcher.getAttribute('aria-expanded'), 'false');
    assert.equal(await firstAnalysisSquare(page), 'h1', 'Closing setup keeps the chosen orientation');
    await page.locator('[data-mobile-board-flip]').tap();
    assert.equal(await firstAnalysisSquare(page), 'a8', 'Flip still toggles independently of practice side');
    await launcher.tap();
    await sideControl(panel, 'asBlack').tap();
    await sideControl(panel, 'start').tap();
    await panel.getByTestId('multiverse-moves').waitFor();
    assert.equal(await firstAnalysisSquare(page), 'h1', 'Practice keeps the chosen side');
  });
});

test('orientation: desktop Training immediately flips the board and evaluation bar', { timeout: 65_000 }, async () => {
  await withOrientationFixture(async open => {
    const page = await open({ isMobile: false });
    await page.locator('.desktop-analysis-workspace-tabs').getByRole('button', { name: multiverseCopy.ru.tab, exact: true }).click();
    const panel = page.getByTestId('multiverse-play').filter({ visible: true });
    await sideControl(panel, 'asBlack').click();
    assert.deepEqual({
      square: await firstAnalysisSquare(page),
      direction: await evaluationBar(page).evaluate(el => getComputedStyle(el).flexDirection),
    }, { square: 'h1', direction: 'column' });
  });
});

async function flipFrame(page, control) {
  return control.evaluate((button, selector) => {
    const board = document.querySelector(selector);
    const route = document.querySelector('[data-analysis-route] [data-route-scroll]');
    const measure = () => ({ width: board.getBoundingClientRect().width, route: route.scrollTop, page: window.scrollY });
    const before = measure();
    for (const piece of board.querySelectorAll('[data-piece-square]')) void getComputedStyle(piece).left;
    return new Promise(resolve => {
      requestAnimationFrame(() => {
        const pieces = [...board.querySelectorAll('[data-piece-square]')];
        const maxError = Math.max(...pieces.map(piece => {
          const style = getComputedStyle(piece);
          return Math.max(
            Math.abs(parseFloat(style.left) - parseFloat(piece.style.left) * piece.offsetParent.clientWidth / 100),
            Math.abs(parseFloat(style.top) - parseFloat(piece.style.top) * piece.offsetParent.clientHeight / 100),
          );
        }));
        const fade = board.getAnimations().find(animation => animation.effect.getKeyframes().some(frame => Number(frame.opacity) === 0.4));
        const latest = window.__qaBoardFade;
        window.__qaBoardFade = fade;
        resolve({
          firstSquare: board.querySelector('[data-square]:not([data-piece-square])').dataset.square,
          count: pieces.length, maxError, before, after: measure(),
          fade: fade?.effect.getTiming().duration ?? 0, freshFade: Boolean(fade && fade !== latest),
        });
      });
      button.click();
    });
  }, analysisBoard);
}

function assertSnapped(frame, firstSquare) {
  assert.equal(frame.firstSquare, firstSquare);
  assert.equal(frame.count, 32);
  assert.ok(frame.maxError <= 0.6, 'every piece must be at its final pixel position: ' + JSON.stringify(frame));
  assert.deepEqual(frame.after, frame.before, 'flip does not change board width or page scroll');
}

async function playTwoAnalysisMoves(page) {
  await page.locator(analysisBoard + ' [data-square="e2"]:not([data-piece-square])').waitFor();
  await play(page, 'e2', 'e4');
  await play(page, 'e7', 'e5');
  await page.locator(analysisBoard + ' [data-piece-square="e5"]').waitFor();
}

test('orientation: mobile flip snaps pieces, fades once and retains ordinary move timing', { timeout: 65_000 }, async () => {
  await withOrientationFixture(async open => {
    const page = await open({ reducedMotion: 'no-preference' });
    await playTwoAnalysisMoves(page);
    const frame = await flipFrame(page, page.locator('[data-mobile-board-flip]'));
    console.log('Orientation mobile flip:', JSON.stringify(frame));
    assertSnapped(frame, 'h1');
    assert.ok(frame.freshFade && frame.fade >= 140 && frame.fade <= 180, 'one short board fade');
    const duration = await page.evaluate(async () => {
      const fade = window.__qaBoardFade;
      const remaining = await Promise.race([
        fade.finished.then(() => fade.currentTime),
        new Promise(resolve => setTimeout(() => resolve(Infinity), 250)),
      ]);
      return remaining;
    });
    assert.ok(duration >= 140 && duration <= 250, 'fade completes within 250ms');
    await play(page, 'g1', 'f3');
    const moved = page.locator(analysisBoard + ' [data-piece-square="f3"]');
    assert.deepEqual(await moved.evaluate(piece => {
      const style = getComputedStyle(piece);
      return [style.transitionProperty, style.transitionDuration];
    }), ['all', '0.15s']);
  });
});

test('orientation: reduced motion snaps pieces with no board fade', { timeout: 65_000 }, async () => {
  await withOrientationFixture(async open => {
    const page = await open();
    await playTwoAnalysisMoves(page);
    const frame = await flipFrame(page, page.locator('[data-mobile-board-flip]'));
    console.log('Orientation reduced motion:', JSON.stringify(frame));
    assertSnapped(frame, 'h1');
    assert.equal(frame.fade, 0);
  });
});

test('orientation: three rapid flips each restart the fade and finish on the correct squares', { timeout: 65_000 }, async () => {
  await withOrientationFixture(async open => {
    const page = await open({ reducedMotion: 'no-preference' });
    await playTwoAnalysisMoves(page);
    const button = page.locator('[data-mobile-board-flip]');
    const frames = [];
    for (let n = 0; n < 3; n++) frames.push(await flipFrame(page, button));
    console.log('Orientation rapid flips:', JSON.stringify(frames));
    for (const [i, frame] of frames.entries()) {
      assertSnapped(frame, i === 1 ? 'a8' : 'h1');
      assert.ok(frame.freshFade, 'every flip restarts the board fade');
    }
  });
});

test('orientation: choosing Black in practice setup snaps pieces in the first frame', { timeout: 65_000 }, async () => {
  await withOrientationFixture(async open => {
    const page = await open({ reducedMotion: 'no-preference' });
    const panel = await openMobilePractice(page, 'ru');
    const frame = await flipFrame(page, sideControl(panel, 'asBlack'));
    console.log('Orientation side choice:', JSON.stringify(frame));
    assertSnapped(frame, 'h1');
    assert.ok(frame.freshFade);
  });
});

test('orientation: desktop flip snaps the evaluation fill and label in the first frame', { timeout: 65_000 }, async () => {
  await withOrientationFixture(async open => {
    const page = await open({ isMobile: false, reducedMotion: 'no-preference' });
    await evaluationBar(page).waitFor();
    const frame = await page.locator('[data-desktop-board-flip]').evaluate(button => {
      const bar = document.querySelector('.desktop-analysis-evaluation > div');
      const [fill, label] = bar.children;
      const measure = () => {
        const box = bar.getBoundingClientRect();
        const fillBox = fill.getBoundingClientRect();
        const labelBox = label.getBoundingClientRect();
        return {
          direction: getComputedStyle(bar).flexDirection,
          fillTop: fillBox.top - box.top, fillBottom: box.bottom - fillBox.bottom,
          labelTop: labelBox.top - box.top, labelBottom: box.bottom - labelBox.bottom,
          transitions: [getComputedStyle(fill).transitionProperty, getComputedStyle(label).transitionProperty],
        };
      };
      const before = measure();
      return new Promise(resolve => {
        requestAnimationFrame(() => resolve({ before, after: measure() }));
        button.click();
      });
    });
    console.log('Orientation desktop eval:', JSON.stringify(frame));
    assert.equal(frame.before.direction, 'column-reverse');
    assert.equal(frame.after.direction, 'column');
    assert.ok(Math.abs(frame.before.fillBottom - frame.after.fillTop) <= 1);
    assert.ok(Math.abs(frame.before.labelTop - frame.after.labelBottom) <= 1);
    assert.deepEqual(frame.after.transitions, ['none', 'none'], 'neither element may interpolate on the flip frame');
    await page.waitForFunction(() => [...document.querySelector('.desktop-analysis-evaluation > div').children]
      .slice(0, 2).every(el => {
        const style = getComputedStyle(el);
        return style.transitionProperty === 'all' && style.transitionDuration === '1s';
      }));
  });
});

const drillLine = ['e2e4','e7e5','g1f3','b8c6','f3e5','c6e5','f1c4','e5c4','d1g4','c4e5','d2d4','e5g4'];
const drillEvals = [31,28,34,28,21,-348,-319,-915,-859,-949,-957,-1278,-1313];
function drillSearches(flat = false) {
  const chess = new Chess();
  const searches = {};
  const move = (position, uci) => position.move({ from: uci.slice(0, 2), to: uci.slice(2, 4) });
  for (let i = 0; i <= drillLine.length; i++) {
    const reply = i === 4 ? 'f1b5' : i === 6 ? 'd2d4' : drillLine[i] ?? 'c1g5';
    searches[chess.fen()] = { reply, cp: flat ? 0 : drillEvals[i] * (i % 2 ? -1 : 1) };
    if (i === 4) {
      for (const [candidate, candidateReply, cp] of [['a2a3', 'g8f6', 330], ['h2h3', '(none)', 0]]) {
        const alternative = new Chess(chess.fen());
        move(alternative, candidate);
        searches[alternative.fen()] = { reply: candidateReply, cp };
      }
    }
    if (drillLine[i]) move(chess, drillLine[i]);
  }
  return searches;
}

async function withDrillPreview(enabled, run) {
  const outDir = await mkdtemp(join(tmpdir(), 'chessaz-drill-browser-'));
  const executablePath = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
  let browser, server;
  try {
    await build({ root, logLevel: 'error', define: {
      'import.meta.env.VITE_CHESSAZ_MULTIVERSE': JSON.stringify('true'),
      'import.meta.env.VITE_COMPUTER_PLAY_V2': JSON.stringify(String(enabled)),
      'import.meta.env.VITE_SERVER_URL': JSON.stringify('http://127.0.0.1:6129'),
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://fixture.supabase.co'),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('fixture'),
    }, build: { outDir } });
    server = await preview({ root, build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
    browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--disable-gpu'], timeout: 12_000 });
    await run((size, options) => startFixture(browser, server.resolvedUrls.local[0], size, 'ru', options));
  } finally {
    await browser?.close();
    await server?.close();
    await rm(outDir, { recursive: true, force: true });
  }
}

async function drillBoardMove(page, uci, mobile) {
  for (const square of [uci.slice(0, 2), uci.slice(2, 4)]) {
    const tile = page.locator(`${analysisBoard} [data-square="${square}"]:not([data-piece-square])`);
    if (mobile) await tile.tap();
    else await tile.click();
  }
}

async function finishDrillFixture(page, mobile) {
  const panel = mobile ? await openMobilePractice(page, 'ru') : page.getByTestId('multiverse-play').filter({ visible: true });
  if (!mobile) await page.locator('.desktop-analysis-workspace-tabs')
    .getByRole('button', { name: multiverseCopy.ru.tab, exact: true }).click();
  await panel.getByRole('button', { name: computerPlayCopy.ru.start, exact: true }).click();
  const ribbon = panel.getByTestId('multiverse-moves');
  for (let i = 0; i < drillLine.length; i += 2) {
    await drillBoardMove(page, drillLine[i], mobile);
    await ribbon.locator('.computer-v2-san').nth(i + 1).waitFor();
  }
  await panel.getByRole('button', { name: computerPlayCopy.ru.finish, exact: true }).click();
  await panel.getByTestId('multiverse-result-moves').waitFor();
  return panel;
}

test('drill: reveal, skip, summary and unchanged result on mobile and desktop', { timeout: 70_000 }, async () => {
  await withDrillPreview(true, async open => {
    for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
      const mobile = viewport.width < 768;
      const page = await open(viewport, { isMobile: mobile, searches: drillSearches() });
      try {
        const panel = await finishDrillFixture(page, mobile);
        const accuracy = await panel.locator('dd').allTextContents();
        const resultMoves = await panel.getByTestId('multiverse-result-moves').innerText();
        const board = page.locator(analysisBoard);
        assert.deepEqual(accuracy, ['46,8%', '97,3%'], 'same exact result as the old build on these evaluations');
        await panel.getByRole('button', { name: 'Разобрать ошибки (2)', exact: true }).click();
        await panel.getByRole('heading', { name: 'Ошибка 1 из 2' }).waitFor();
        await panel.getByRole('button', { name: 'К результату', exact: true }).click();
        assert.deepEqual(await panel.locator('dd').allTextContents(), accuracy, 'the back arrow restores the result');
        await panel.getByRole('button', { name: 'Разобрать ошибки (2)', exact: true }).click();
        await panel.getByRole('heading', { name: 'Ошибка 1 из 2' }).waitFor();
        assert.equal(await firstAnalysisSquare(page), 'a8');
        assert.equal(await board.locator('[data-piece-square="f3"]').count(), 1);
        assert.equal(await panel.locator('[aria-label="3. Nxe5"] img').count(), 1);
        const geometry = await panel.evaluate(el => ({
          card: el.clientWidth, content: el.scrollWidth,
          page: document.documentElement.scrollWidth, viewport: innerWidth,
          width: el.getBoundingClientRect().width, parent: el.parentElement.clientWidth,
          height: el.getBoundingClientRect().height, parentHeight: el.parentElement.clientHeight,
        }));
        assert.ok(geometry.card + 1 >= geometry.content && geometry.viewport + 1 >= geometry.page
          && geometry.parent + 1 >= geometry.width && geometry.parentHeight + 1 >= geometry.height, JSON.stringify(geometry));
        await panel.getByRole('button', { name: 'Показать ход', exact: true }).click();
        await board.locator('[data-piece-square="b5"]').waitFor();
        for (const square of ['f1', 'b5']) await board.locator(`[data-square="${square}"] [data-plan-highlight]`).waitFor();
        await panel.getByRole('button', { name: 'Дальше', exact: true }).click();
        await panel.getByRole('heading', { name: 'Ошибка 2 из 2' }).waitFor();
        assert.equal(await board.locator('[data-piece-square="e5"]').count(), 1);
        assert.equal(await board.locator('[data-plan-highlight]').count(), 0);
        await panel.getByRole('button', { name: 'Пропустить', exact: true }).click();
        await panel.getByRole('heading', { name: 'Разбор окончен: найдено 0 из 2' }).waitFor();
        await panel.getByRole('button', { name: 'К результату', exact: true }).click();
        assert.deepEqual(await panel.locator('dd').allTextContents(), accuracy);
        assert.equal(await panel.getByTestId('multiverse-result-moves').innerText(), resultMoves);
        assert.equal(await board.locator('[data-piece-square="g4"]').count(), 1);
        console.log('Practice drill', viewport, 'restored accuracy:', accuracy.join(' / '));
      } finally { await page.close(); }
    }
  });
});

test('drill: wrong move, engine refusal, and instant best move are distinct', { timeout: 55_000 }, async () => {
  await withDrillPreview(true, async open => {
    const page = await open({ width: 390, height: 844 }, { searches: drillSearches() });
    const panel = await finishDrillFixture(page, true);
    await panel.getByRole('button', { name: 'Разобрать ошибки (2)', exact: true }).click();
    await drillBoardMove(page, 'a2a3', true);
    await panel.getByText('Проверяем…', { exact: true }).waitFor();
    await panel.getByText('Не лучший ход — попробуйте ещё', { exact: true }).waitFor();
    await drillBoardMove(page, 'h2h3', true);
    await panel.getByRole('alert').getByText(/Не удалось проверить ход/).waitFor();
    assert.ok(await panel.getByRole('button', { name: 'Показать ход', exact: true }).isEnabled());
    assert.ok(await panel.getByRole('button', { name: 'Пропустить', exact: true }).isEnabled());
    const workers = await page.evaluate(() => window.__computerWorkers.length);
    await drillBoardMove(page, 'f1b5', true);
    await panel.getByText('Хороший ход!', { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.__computerWorkers.length), workers, 'exact move does not start a search');
    await panel.getByRole('button', { name: 'Дальше', exact: true }).click();
    await panel.getByRole('button', { name: 'Пропустить', exact: true }).click();
    await panel.getByRole('heading', { name: 'Разбор окончен: найдено 1 из 2' }).waitFor();
  });
});

test('drill: no action in a clean practice result', { timeout: 50_000 }, async () => {
  await withDrillPreview(true, async open => {
    const page = await open({ width: 390, height: 844 }, { searches: drillSearches(true) });
    const panel = await finishDrillFixture(page, true);
    assert.deepEqual(await panel.locator('dd').allTextContents(), ['100,0%', '100,0%']);
    assert.equal(await panel.getByRole('button', { name: /Разобрать ошибки/ }).count(), 0);
  });
});

test('drill: Practice V2 flag off keeps the legacy practice UI', { timeout: 40_000 }, async () => {
  await withDrillPreview(false, async open => {
    const page = await open({ width: 390, height: 844 }, { searches: drillSearches() });
    const panel = page.getByTestId('multiverse-play');
    await panel.getByRole('button', { name: multiverseCopy.ru.start, exact: true }).click();
    await drillBoardMove(page, 'e2e4', true);
    await panel.getByTestId('multiverse-moves').getByText(/e4 e5/).waitFor();
    assert.equal(await panel.getByRole('button', { name: /Разобрать ошибки/ }).count(), 0);
  });
});
