import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { chromium } from '../../server/node_modules/playwright/index.mjs';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { sectionsFixturePlugin } from './sectionsFixtures.mjs';

test('desktop calm card: quick clock, localized groups, readiness and opponent toggle; mobile presentation is separate', { timeout: 150000 }, async () => {
  const executablePath = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
  assert.ok(executablePath, 'A Chromium binary is required');
  const server = await createServer({
    root: process.cwd(), configFile: false,
    optimizeDeps: { include: ['react', 'react-dom/client', 'react-router-dom', 'chess.js', 'lucide-react'], noDiscovery: true },
    plugins: [sectionsFixturePlugin({ play: true, language: 'ru' }), react()],
    server: { host: '127.0.0.1', port: 0, hmr: false },
  });
  let browser;
  try {
    await server.listen();
    const origin = server.resolvedUrls.local[0];
    browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
    for (const [width, height] of [[1280, 800], [1024, 768], [390, 844]]) {
      const isMobile = width < 768;
      const page = await browser.newPage({ viewport: { width, height }, isMobile, hasTouch: isMobile, reducedMotion: 'reduce' });
      try {
        await page.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
        await page.routeWebSocket('**/*', route => route.close());
        await page.goto(origin + 'sections-fixture', { waitUntil: 'commit' });
        await page.waitForFunction(() => typeof window.fixtureNavigate === 'function', null, { timeout: 90000 });
        await page.evaluate(() => window.fixtureNavigate('/play'));
        if (isMobile) {
          const mobile = page.locator('.mobile-arena-panel');
          await mobile.waitFor();
          assert.deepEqual(await mobile.locator('.mobile-arena-times button[aria-pressed]').allTextContents(), ['1 мин.', '3 мин.', '5 мин.', '10 мин.']);
          assert.equal(await page.getByText('Готов к вызовам', { exact: true }).count(), 0);
          assert.equal(await page.locator('.arena-quick-times').count(), 0);
          continue;
        }
        const panel = page.locator('.arena-play-panel');
        await panel.waitFor();
        const selector = panel.locator('.arena-selected-time');
        const quick = panel.locator('.arena-quick-times button');
        assert.equal(await quick.count(), 5);
        assert.equal(await selector.innerText(), '3 мин. (Блиц)');
        assert.equal(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
        assert.deepEqual(await quick.allTextContents(), ['1 мин.', '3 мин.', '3 + 2', '5 мин.', '10 мин.']);
        await quick.filter({ hasText: '3 + 2' }).click();
        assert.equal(await quick.filter({ hasText: '3 + 2' }).getAttribute('aria-pressed'), 'true');
        assert.equal(await selector.innerText(), '3 + 2 (Блиц)');
        const readiness = panel.getByRole('switch', { name: 'Готов к вызовам' });
        assert.equal(await readiness.getAttribute('aria-checked'), 'false');
        await readiness.click();
        assert.equal(await readiness.getAttribute('aria-checked'), 'true');
        await readiness.click();
        assert.equal(await readiness.getAttribute('aria-checked'), 'false');
        await selector.click();
        const dialog = page.locator('.arena-time-dialog[open]');
        await dialog.waitFor();
        assert.deepEqual(await dialog.locator('.arena-time-group h3').allTextContents(), ['Пуля', 'Блиц', 'Рапид']);
        assert.equal(await dialog.getByRole('button', { name: '15 + 10', exact: true }).isVisible(), true);
        assert.equal(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
        await dialog.getByRole('button', { name: '15 + 10', exact: true }).click();
        assert.equal(await selector.innerText(), '15 + 10 (Рапид)');
        await selector.click();
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'detached' });
        assert.equal(await selector.getAttribute('aria-expanded'), 'false');
        assert.equal(await selector.evaluate(el => el === document.activeElement), true);
        const opponents = panel.getByRole('button', { name: 'Выбрать соперника' });
        await opponents.click();
        await panel.locator('#chessaz-ready-opponents').waitFor();
        assert.equal(await opponents.getAttribute('aria-expanded'), 'true');
        await opponents.click();
        await panel.locator('#chessaz-ready-opponents').waitFor({ state: 'detached' });
        assert.equal(await opponents.getAttribute('aria-expanded'), 'false');
        assert.equal(await panel.locator('.arena-start-game').evaluate(el => getComputedStyle(el).animationName), 'none');
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser?.close();
    await server.close();
  }
});
