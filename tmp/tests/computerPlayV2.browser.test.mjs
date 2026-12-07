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
for (const [ply, move] of ['d2d4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6', 'b5c6'].entries()) {
  fixtureSearches[chess.fen()] = {
    reply: move,
    // Side-to-move UCI centipawns. The only material swing is e4 at ply 1.
    cp: ply === 0 ? 0 : (ply % 2 ? 260 : -260),
  };
  if (ply === 6) break;
  const uci = ply === 0 ? 'e2e4' : move;
  chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4) });
}

const otherLine = new Chess();
otherLine.move('d4');
fixtureSearches[otherLine.fen()] = { reply: 'd7d5', cp: 0 };

async function startFixture(browser, base, size, language, { steady = false } = {}) {
  const page = await browser.newPage({ viewport: size, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  await page.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
  await page.routeWebSocket('**/*', route => route.close());
  await page.addInitScript(({ language, fixtureSearches, steady }) => {
    localStorage.setItem('app-language', language);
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
          setTimeout(() => {
            this.emit(`info depth 12 multipv 1 score cp ${steady ? 0 : cp} pv ${reply}`);
            this.emit(`bestmove ${reply}`);
          }, command.startsWith('go movetime') ? 140 : 0);
        }
      }
      terminate() {}
    };
  }, { language, fixtureSearches, steady });
  await page.goto(base + 'game', { waitUntil: 'domcontentloaded' });
  page.setDefaultTimeout(9_000);
  return page;
}

async function assertGeometry(page, panel) {
  await panel.waitFor();
  const geometry = await panel.evaluate(el => {
    const title = el.querySelector('h2');
    const text = document.createRange();
    text.selectNodeContents(title);
    return {
      viewport: window.innerWidth,
      page: document.documentElement.scrollWidth,
      panel: el.clientWidth,
      scroll: el.scrollWidth,
      title: [...text.getClientRects()].length,
      buttons: [...el.querySelectorAll('button')].map(button => {
        const { width, height } = button.getBoundingClientRect();
        return [width, height];
      }),
    };
  });
  assert.ok(geometry.page <= geometry.viewport + 1, JSON.stringify(geometry));
  assert.ok(geometry.scroll <= geometry.panel + 1, JSON.stringify(geometry));
  assert.equal(geometry.title, 1, 'title occupies just one line');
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

test('Play vs computer V2 mobile layout and behavior; legacy form unchanged without its flag', { timeout: 240_000 }, async () => {
  const outDir = await mkdtemp(join(tmpdir(), 'chessaz-computer-v2-'));
  const captures = process.env.COMPUTER_PLAY_CAPTURE || (process.env.SECTIONS_CAPTURE && join(process.env.SECTIONS_CAPTURE, 'computer-play'));
  if (captures) await mkdir(captures, { recursive: true });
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
          const page = await startFixture(browser, base, size, 'ru', { steady: size.width === 390 });
          try {
            const panel = page.getByTestId('multiverse-play');
            await panel.waitFor();
            if (!enabled) {
              assert.equal(await panel.getAttribute('data-computer-v2'), null);
              assert.equal(await panel.locator('select').count(), 2);
              await panel.getByRole('button', { name: multiverseCopy.ru.start, exact: true }).tap();
              assert.equal((await panel.getByTestId('multiverse-moves').innerText()).trim(), '—');
              assert.ok(await panel.getByRole('button', { name: multiverseCopy.ru.retry, exact: true }).isVisible());
              assert.equal(await page.evaluate(() => window.__computerWorkers.flat().some(cmd => cmd.includes('UCI_Elo'))), false);
              continue;
            }

            const copy = computerPlayCopy.ru;
            const sizeName = `${size.width}x${size.height}`;
            assert.equal(await panel.getAttribute('data-computer-v2'), 'before');
            assert.equal(await panel.locator('select').count(), 0);
            assert.equal(await panel.getByRole('button', { name: /1700/ }).getAttribute('aria-pressed'), 'true');
            await assertGeometry(page, panel);
            if (captures) await panel.screenshot({ path: join(captures, `before-${sizeName}.png`) });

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
            await assertGeometry(page, panel);
            if (captures) await page.screenshot({ path: join(captures, `during-${sizeName}.png`), fullPage: true });
            const save = panel.getByRole('button', { name: multiverseCopy.ru.save, exact: true });
            await save.tap();
            assert.ok(await save.isDisabled());
            await panel.getByText(copy.alreadySaved, { exact: true }).waitFor();
            assert.equal(await page.getByTestId('multiverse-variations').locator('li').count(), size.width === 360 ? 2 : 1);
            assert.equal(await page.evaluate(() => localStorage.getItem('chessaz.computerPlay.strength.v1')), '1400');
            await panel.getByRole('button', { name: copy.analyze, exact: true }).tap();
            await panel.getByText(copy.takebackCount.replace('{count}', size.width === 360 ? '2' : '1'), { exact: true }).waitFor();
            if (size.width === 390) {
              await panel.getByText(multiverseCopy.ru.noMistake, { exact: true }).waitFor();
              await assertGeometry(page, panel);
              if (captures) await panel.screenshot({ path: join(captures, `truth-no-mistake-${sizeName}.png`) });
              assert.equal(await panel.getByRole('button', { name: copy.replay }).count(), 0);
            } else {
              assert.equal(await page.locator('[data-plan-highlight]').count(), 2);
              await panel.getByText('1. e4?', { exact: true }).waitFor();
              await panel.getByText('d4', { exact: true }).waitFor();
              assert.equal(await page.locator('.desktop-analysis-main-board [data-piece-square="e2"]').count(), 1);
              await assertGeometry(page, panel);
              if (captures) {
                await page.screenshot({ path: join(captures, `truth-${sizeName}.png`), fullPage: true });
                await panel.screenshot({ path: join(captures, `truth-card-${sizeName}.png`) });
              }
              await panel.getByRole('button', { name: copy.replay, exact: true }).tap();
              await strip.getByText(copy.firstMove, { exact: true }).waitFor();
              assert.equal(await page.locator('.desktop-analysis-main-board [data-piece-square="e2"]').count(), 1);
              await page.waitForFunction(() => window.__computerWorkers.at(-1).includes('setoption name UCI_Elo value 1500'));
            }
            const workers = await page.evaluate(() => window.__computerWorkers);
            assert.ok(workers.some(commands => commands.includes('go movetime 800')));
            assert.ok(workers.filter(commands => commands.some(cmd => cmd.includes('UCI_Elo'))).every(commands => commands.includes('setoption name UCI_Elo value 1500')));
            assert.ok(workers.filter(commands => commands.some(cmd => cmd.startsWith('go depth'))).every(commands => commands.every(cmd => !cmd.includes('UCI_LimitStrength'))));
          } finally {
            await page.close();
          }
        }
        if (enabled) {
          for (const language of ['en', 'de', 'az', 'tr', 'ua']) {
            const page = await startFixture(browser, base, { width: 360, height: 800 }, language);
            try {
              const panel = page.getByTestId('multiverse-play');
              await panel.getByRole('button', { name: computerPlayCopy[language].start, exact: true }).waitFor();
              await assertGeometry(page, panel);
            } finally { await page.close(); }
          }
        }
      } finally { await server.close(); }
    }
  } finally { await browser.close(); await rm(outDir, { recursive: true, force: true }); }
});
