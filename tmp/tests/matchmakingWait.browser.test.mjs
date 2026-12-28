import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, realpathSync } from 'node:fs';
import { chromium } from '../../server/node_modules/playwright/index.mjs';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { sectionsFixturePlugin } from './sectionsFixtures.mjs';

test('a long wait suggests a different clock without leaving the queue on phone or desktop', { timeout: 90000 }, async () => {
  const executablePath = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
  assert.ok(executablePath, 'A Chromium binary is required');
  const fixture = sectionsFixturePlugin({ play: true, language: 'ru' });
  const load = fixture.load;
  fixture.load = function(id) {
    const source = load.call(this, id);
    if (id !== '\0sections-play-socket') return source;
    return 'window.matchmakingEmits=[];' + source.replace(
      'emit(){return socket;}',
      "emit(name){if (name === 'join_queue' || name === 'cancel_matchmaking') window.matchmakingEmits.push(name);return socket;}",
    );
  };
  const server = await createServer({
    root: process.cwd(), configFile: false, plugins: [fixture, react()],
    optimizeDeps: { include: ['react', 'react-dom/client', 'react-router-dom', 'chess.js', 'lucide-react'], noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, hmr: false, fs: { allow: [process.cwd(), realpathSync('node_modules')] } },
  });
  let browser;
  try {
    await server.listen();
    const origin = server.resolvedUrls.local[0];
    browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
    for (const [width, height] of [[320, 568], [390, 844], [1366, 900]]) {
      const isMobile = width < 768;
      const page = await browser.newPage({ viewport: { width, height }, isMobile, hasTouch: isMobile, reducedMotion: 'reduce' });
      try {
        await page.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
        await page.routeWebSocket('**/*', route => route.close());
        await page.goto(origin + 'sections-fixture');
        await page.waitForFunction(() => typeof window.fixtureNavigate === 'function');
        await page.evaluate(() => window.fixtureNavigate('/play'));
        await page.clock.install();
        const start = page.locator(isMobile ? '.mobile-arena-start' : '.arena-start-game');
        await start.click();
        const search = page.locator('.chessaz-search-mobile');
        const status = search.getByRole('status');
        const clock = search.locator('.chessaz-search-mobile__elapsed');
        const cancel = search.getByRole('button', { name: 'Отмена' });
        await search.waitFor();
        assert.equal(await search.getByRole('heading').textContent(), 'Ищем соперника…');
        await page.clock.runFor(12000);
        assert.equal(await clock.textContent(), '0:12');
        assert.equal(await status.textContent(), '');
        assert.doesNotMatch(await search.innerText(), /10\s*сек/);
        await page.clock.runFor(18000);
        assert.equal(await clock.textContent(), '0:30');
        assert.match(await status.textContent(), /другой контроль времени/);
        // The request is repeated every 5 seconds: the server may have dropped the first one without an answer.
        const asked = await page.evaluate(() => window.matchmakingEmits);
        assert.ok(asked.length >= 5 && asked.length <= 7 && asked.every(name => name === 'join_queue'), JSON.stringify(asked));
        const panel = search.locator('.chessaz-search-mobile__panel');
        const dimensions = await panel.evaluate(el => [el.scrollWidth, el.clientWidth, el.scrollHeight, el.clientHeight]);
        assert.ok(dimensions[0] <= dimensions[1] + 1 && dimensions[2] <= dimensions[3] + 1, JSON.stringify({ width, height, dimensions }));
        await cancel.click();
        await search.waitFor({ state: 'detached' });
        await page.clock.runFor(12000);
        assert.deepEqual(await page.evaluate(() => window.matchmakingEmits), [...asked, 'cancel_matchmaking'], 'Nothing is asked after Cancel');
        await start.click();
        assert.equal(await clock.textContent(), '0:00');
        assert.equal(await status.textContent(), '');
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser?.close();
    await server.close();
  }
});
