import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, mkdirSync } from 'node:fs';
import { chromium } from '../../server/node_modules/playwright/index.mjs';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { sectionsFixturePlugin } from './sectionsFixtures.mjs';

test('desktop calm card: quick clock, localized groups, readiness and opponent toggle; mobile presentation is separate', { timeout: 150000 }, async () => {
  const executablePath = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
  assert.ok(executablePath, 'A Chromium binary is required');
  const fixture = sectionsFixturePlugin({ play: true, language: 'ru' });
  const loadFixture = fixture.load;
  fixture.load = function(id) {
    const source = loadFixture.call(this, id);
    if (id !== '/__sections_fixture.tsx') return source;
    return source.replace("import Play from", "import Game from'/src/screens/GameScreen.tsx';import Play from")
      .replace("<Route path='/play' element={<Play/>}/>", "<Route path='/play' element={<Play/>}/><Route path='/game' element={<Game mode='review'/>}/>");
  };
  const server = await createServer({
    root: process.cwd(), configFile: false,
    optimizeDeps: { include: ['react', 'react-dom/client', 'react-router-dom', 'chess.js', 'lucide-react'], noDiscovery: true },
    plugins: [fixture, react()],
    server: { host: '127.0.0.1', port: 0, hmr: false },
  });
  let browser;
  try {
    await server.listen();
    const origin = server.resolvedUrls.local[0];
    browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
    for (const [width, height] of [[1366, 900], [1280, 800], [1024, 768], [375, 844]]) {
      const isMobile = width < 768;
      const page = await browser.newPage({ viewport: { width, height }, isMobile, hasTouch: isMobile, reducedMotion: 'reduce' });
      try {
        await page.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
        await page.routeWebSocket('**/*', route => route.close());
        await page.goto(origin + 'sections-fixture', { waitUntil: 'commit' });
        await page.waitForFunction(() => typeof window.fixtureNavigate === 'function', null, { timeout: 90000 });
        await page.evaluate(() => window.fixtureNavigate('/play'));
        const capture = async key => {
          if (!process.env.PLAY_RC_CAPTURE) return;
          const directory = process.env.PLAY_RC_CAPTURE;
          mkdirSync(directory, { recursive: true });
          await page.screenshot({path: directory + '/' + key + '.png', animations: 'disabled'});
        };
        if (isMobile) {
          const mobile = page.locator('.mobile-arena-panel');
          await mobile.waitFor();
          assert.deepEqual(await mobile.locator('.mobile-arena-times button[aria-pressed]').allTextContents(), ['1 мин.', '3 мин.', '5 мин.', '10 мин.']);
          assert.equal(await page.getByText('Готов к вызовам', { exact: true }).count(), 0);
          assert.equal(await page.locator('.arena-quick-times').count(), 0);
          await capture('Play-mobile-375');
          continue;
        }
        const panel = page.locator('.arena-play-panel');
        await panel.waitFor();
        if (width === 1366) await capture('Play-closed-1366');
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
        const dialog = panel.locator('.arena-time-disclosure[data-expanded=true]');
        await dialog.waitFor();
        assert.equal(await page.locator('dialog[open]').count(), 0);
        const triggerRect = await selector.boundingBox();
        const optionRect = await dialog.boundingBox();
        assert.ok(optionRect.y >= triggerRect.y + triggerRect.height - 1);
        assert.equal(await dialog.evaluate(el => getComputedStyle(el).transitionDuration), '0s');
        if (width === 1366) await capture('Play-open-1366');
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
        await panel.locator('.arena-start-game').click();
        const search = page.locator('.chessaz-search-mobile');
        await search.waitFor();
        const searchBounds = await search.boundingBox();
        const boardBounds = await page.locator('.play-lobby-board').boundingBox();
        assert.ok(Math.abs(searchBounds.width - boardBounds.width) <= 1, JSON.stringify({searchBounds,boardBounds}));
        await search.locator('.chessaz-search-mobile__cancel').click();
        await search.waitFor({state:'detached'});
        {
          const metrics = el => {
            const css = getComputedStyle(el), r = el.getBoundingClientRect();
            const field = el.querySelector('.aspect-square.border');
            return { width: r.width, height: r.height, border: css.borderWidth, radius: css.borderRadius, shadow: css.boxShadow, field: field?.getBoundingClientRect().width };
          };
          const play = await page.locator('.play-lobby-board').evaluate(metrics);
          await page.evaluate(() => window.fixtureNavigate('/game'));
          const analysis = page.locator('.desktop-analysis-board-frame');
          await analysis.waitFor();
          const review = await analysis.evaluate(metrics);
          for (const key of ['border','radius','shadow']) assert.equal(play[key], review[key], key);
          for (const key of ['width','height','field']) assert.ok(Math.abs(play[key]-review[key]) <= 1, JSON.stringify({key,play,review}));
          if (width === 1366) await capture('Analysis-board-1366');
        }
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser?.close();
    await server.close();
  }
});
