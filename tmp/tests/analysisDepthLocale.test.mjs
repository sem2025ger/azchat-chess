import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from '../../server/node_modules/playwright/index.mjs';
import { build, preview } from 'vite';
import { translations } from '../src/translations.ts';

const viewport = { width: 1440, height: 900 };
const labels = { en: 'Depth', ru: 'Глубина', az: 'Dərinlik', de: 'Tiefe', tr: 'Derinlik', ua: 'Глибина' };

test('desktop Analysis starts at depth 24 and keeps depth labels accessible without showing them', { timeout: 60_000 }, async () => {
  assert.deepEqual(translations['game.analysis.depth'], labels);
  const root = resolve(import.meta.dirname, '..');
  const outDir = await mkdtemp(join(tmpdir(), 'chessaz-depth-locale-'));
  const captures = process.env.ANALYSIS_DEPTH_CAPTURE
    || (process.env.SECTIONS_CAPTURE && join(process.env.SECTIONS_CAPTURE, 'analysis-depth'));
  const executablePath = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
  let browser, server;
  try {
    await build({ root, logLevel: 'error', define: {
      'import.meta.env.VITE_MAINTENANCE_MODE': '"false"',
      'import.meta.env.VITE_SERVER_URL': '"http://127.0.0.1:6129"',
      'import.meta.env.VITE_SUPABASE_URL': '"https://fixture.supabase.co"',
      'import.meta.env.VITE_SUPABASE_ANON_KEY': '"local-fixture"',
    }, build: { outDir } });
    server = await preview({ root, build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
    const base = server.resolvedUrls.local[0];
    browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--disable-gpu'] });
    for (const language of ['ru', 'az', 'de', 'en']) {
      const page = await browser.newPage({ viewport, serviceWorkers: 'block', reducedMotion: 'reduce' });
      try {
        await page.addInitScript(lang => {
          localStorage.setItem('app-language', lang);
          // Keep the text test deterministic while exercising the real route and analysis component.
          window.Worker = class {
            onmessage;
            postMessage(command) {
              queueMicrotask(() => {
                const emit = data => this.onmessage?.({ data });
                if (command === 'uci') emit('uciok');
                else if (command === 'isready') emit('readyok');
                else if (command === 'stop') emit('bestmove (none)');
                else if (command === 'go depth 24' || command === 'go depth 30') {
                  const value = Number(command.split(' ').pop());
                  emit(`info depth ${value} multipv 1 score cp 27 pv e2e4 e7e5 g1f3`);
                  emit(`info depth ${value} multipv 2 score cp 21 pv d2d4 d7d5 c2c4`);
                  emit(`info depth ${value} multipv 3 score cp 18 pv g1f3 d7d5 d2d4`);
                  emit('bestmove e2e4');
                }
              });
            }
            terminate() {}
          };
        }, language);
        await page.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
        await page.routeWebSocket('**/*', ws => ws.close());
        await page.goto(base + 'game', { waitUntil: 'domcontentloaded' });
        const depth = page.locator('.desktop-analysis-panel .analysis-stockfish-depth');
        await depth.waitFor({ timeout: 10_000 });
        assert.equal((await depth.textContent()).trim(), labels[language] + ' 24', language);
        assert.deepEqual(await depth.locator('span').evaluate(el => [getComputedStyle(el).position, getComputedStyle(el).width]), ['absolute', '1px']);
        const deeper = page.locator('.desktop-analysis-panel .analysis-depth-action');
        assert.equal((await deeper.textContent()).trim(), '');
        assert.ok(await deeper.getAttribute('aria-label'));
        assert.equal(await deeper.locator('svg').isVisible(), true);
        if (captures && language === 'ru') {
          await mkdir(captures, { recursive: true });
          await page.evaluate(() => document.fonts.ready);
          await page.screenshot({ path: join(captures, 'analysis-depth-ru-1440x900.png'), animations: 'disabled' });
        }
        if (language === 'ru') {
          await deeper.click();
          await page.waitForFunction(() => document.querySelector('.desktop-analysis-panel .analysis-stockfish-depth')?.textContent?.trim().endsWith('30'));
        }
      } finally { await page.close(); }
    }
  } finally {
    await browser?.close();
    await server?.close();
    await rm(outDir, { recursive: true, force: true });
  }
});
