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
    for (const [width, height] of [[1366, 900], [1440, 900], [1920, 1080], [1280, 800], [1024, 768], [375, 844]]) {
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
          assert.equal(await page.locator('[data-play-move-navigation]').count(), 0);
          await capture('Play-mobile-375');
          continue;
        }
        const panel = page.locator('.arena-play-panel');
        await panel.waitFor();
        if (width === 1366 || width === 1920) await capture('Play-start-' + width);
        const assertCardFits = async () => {
          if (width < 1366) return;
          const fits = await panel.evaluate(el => {
            const route = el.closest('[data-route-scroll]');
            const page = el.closest('.play-lobby-screen');
            const r = el.getBoundingClientRect();
            const check = node => !node || node.scrollHeight - node.clientHeight <= 1;
            return { card: r.top >= 0 && r.bottom <= innerHeight, page: check(page), route: check(route) };
          });
          assert.deepEqual(fits, {card:true,page:true,route:true});
        };
        await assertCardFits();
        const navigation = page.locator('[data-play-move-navigation]');
        const previous = navigation.getByRole('button', {name:'Назад'});
        const nextMove = navigation.getByRole('button', {name:'Вперёд'});
        assert.ok(await previous.isDisabled() && await nextMove.isDisabled());
        const controls = await navigation.boundingBox();
        // Coordinates sit inside the edge squares: ranks on the a-file, letters on the first rank.
        assert.equal(await page.locator('.play-lobby-board [data-coordinate-axis]').count(), 0);
        const labels = await page.locator('.play-lobby-board [data-live-coordinate]').evaluateAll(nodes => nodes.map(node => {
          const label = node.getBoundingClientRect(), square = node.parentElement.getBoundingClientRect();
          return { text: node.textContent, square: node.parentElement.dataset.square, shown: label.width > 0,
            inside: label.left >= square.left && label.right <= square.right && label.top >= square.top && label.bottom <= square.bottom };
        }));
        assert.equal(labels.map(label => label.text).join(''), '87654321abcdefgh');
        assert.ok(labels.every(label => label.shown && label.inside && label.square.includes(label.text)), JSON.stringify(labels));
        // One Home-style bar as wide as the playing field, right under the board.
        const fieldBox = await page.locator('.play-lobby-board .aspect-square.border').boundingBox();
        assert.ok(Math.abs(controls.width - fieldBox.width) <= 1 && Math.abs(controls.x - fieldBox.x) <= 1, JSON.stringify({controls,fieldBox}));
        const barGap = controls.y - fieldBox.y - fieldBox.height;
        assert.ok(barGap >= 6 && barGap <= 12, 'move bar gap ' + barGap);
        const prevRect = await previous.boundingBox();
        const nextRect = await nextMove.boundingBox();
        assert.ok(Math.abs(prevRect.width - nextRect.width) <= 1 && Math.abs(nextRect.x - prevRect.x - prevRect.width) <= 1);
        for (const [button, label] of [[previous, 'Назад'], [nextMove, 'Вперёд']]) {
          assert.equal((await button.innerText()).trim(), label);
          assert.equal((await button.boundingBox()).height, 46);
          assert.equal(await button.evaluate(el => getComputedStyle(el).opacity), '0.7');
          assert.equal(await button.locator('svg').getAttribute('stroke-width'), '2.5');
        }
        if (width >= 1280) {
          // The closed card starts just inside rank 6.
          const inset = (await panel.boundingBox()).y - fieldBox.y - fieldBox.height / 4;
          assert.ok(inset >= 3 && inset <= 9, 'card starts ' + inset + ' px inside rank 6');
        }
        console.log('PLAY_MOVE_BUTTONS', width, height, controls.width, controls.height, barGap);
        if (width === 1366 || width === 1920) {
          const board = page.locator('.play-lobby-board');
          const square = name => board.locator('[data-square="' + name + '"]:not([data-piece-square])');
          const piece = name => board.locator('[data-piece-square="' + name + '"]');
          await square('e2').click();
          await square('e4').click();
          await piece('e4').waitFor();
          await square('e7').click();
          await square('e5').click();
          await piece('e5').waitFor();
          assert.ok(await previous.isEnabled() && await nextMove.isDisabled());
          await page.keyboard.press('ArrowLeft');
          await piece('e7').waitFor();
          assert.ok(await previous.isEnabled() && await nextMove.isEnabled());
          await page.emulateMedia({reducedMotion:'no-preference'});
          await previous.hover();
          assert.equal(await previous.evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(255, 255, 255, 0.06)');
          await capture('Play-after-two-moves-hover-' + width);
          await page.emulateMedia({reducedMotion:'reduce'});
          await previous.click();
          await piece('e2').waitFor();
          assert.ok(await previous.isDisabled() && await nextMove.isEnabled());
          await nextMove.click();
          await piece('e4').waitFor();
          await page.keyboard.press('ArrowRight');
          await piece('e5').waitFor();
          assert.ok(await nextMove.isDisabled());
          await page.evaluate(() => {
            const field = document.createElement('input');
            field.id = 'round3-keyboard-fixture';
            document.body.append(field);
            field.focus();
          });
          await page.keyboard.press('ArrowLeft');
          assert.ok(await piece('e5').isVisible());
          await page.evaluate(() => document.getElementById('round3-keyboard-fixture').remove());
          await square('g1').click();
          await square('f3').click();
          await piece('f3').waitFor();
          assert.ok(await nextMove.isDisabled());
        }
        const selector = panel.locator('.arena-selected-time');
        const quick = panel.locator('.arena-quick-times button');
        assert.equal(await quick.count(), 5);
        assert.equal(await selector.innerText(), '3 мин. (Блиц)');
        assert.equal(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
        assert.deepEqual(await quick.allTextContents(), ['1 мин.', '3 мин.', '3 + 2', '5 мин.', '10 мин.']);
        await quick.filter({ hasText: '3 + 2' }).click();
        assert.equal(await quick.filter({ hasText: '3 + 2' }).getAttribute('aria-pressed'), 'true');
        assert.equal(await selector.innerText(), '3 + 2 (Блиц)');
        // The chosen time is marked by a thin smoky frame, not bright gold.
        assert.deepEqual(await quick.filter({ hasText: '3 + 2' }).evaluate(el => {
          const css = getComputedStyle(el);
          return [css.borderTopWidth, css.boxShadow];
        }), ['1px', 'none']);
        await page.mouse.move(0, 0);
        assert.equal(await quick.filter({ hasText: '3 + 2' }).evaluate(el => getComputedStyle(el).borderTopColor), 'rgb(168, 161, 148)');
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
        await assertCardFits();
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
        if (width === 1366) {
          // The time list opens and closes gradually, and the card stays centred on the board all the way.
          await page.emulateMedia({ reducedMotion: 'no-preference' });
          const samples = () => panel.evaluate(el => new Promise(done => {
            const list = [], start = performance.now();
            const step = now => {
              const r = el.getBoundingClientRect();
              list.push([r.height, (r.top + r.bottom) / 2]);
              if (now - start < 900) requestAnimationFrame(step); else done(list);
            };
            el.querySelector('.arena-selected-time').click();
            requestAnimationFrame(step);
          }));
          for (const direction of [1, -1]) {
            const list = await samples();
            const first = list[0][0], last = list.at(-1)[0];
            assert.ok((last - first) * direction > 150, 'height ' + first + ' -> ' + last);
            assert.ok(list.filter(([h]) => (h - first) * direction > 10 && (last - h) * direction > 10).length >= 4, JSON.stringify(list));
            assert.ok(list.every(([h], i) => !i || (h - list[i - 1][0]) * direction >= -0.5), 'the height never jumps back');
            assert.ok(list.every(([, centre]) => Math.abs(centre - list[0][1]) <= 1), 'the card stays centred');
          }
          await page.emulateMedia({ reducedMotion: 'reduce' });
        }
        const opponents = panel.getByRole('button', { name: 'Выбрать соперника' });
        await opponents.click();
        await panel.locator('#chessaz-ready-opponents').waitFor();
        assert.equal(await opponents.getAttribute('aria-expanded'), 'true');
        await opponents.click();
        await panel.locator('#chessaz-ready-opponents').waitFor({ state: 'detached' });
        assert.equal(await opponents.getAttribute('aria-expanded'), 'false');
        assert.equal(await panel.locator('.arena-start-game').evaluate(el => getComputedStyle(el).animationName), 'none');
        if (width === 1366) await page.keyboard.press('ArrowLeft');
        await panel.locator('.arena-start-game').click();
        const search = page.locator('.chessaz-search-mobile');
        await search.waitFor();
        assert.ok(await previous.isDisabled() && await nextMove.isDisabled());
        if (width === 1366) assert.ok(await page.locator('.play-lobby-board [data-piece-square="f3"]').isVisible());
        if (width === 1366) await capture('Play-search-1366');
        assert.equal(await navigation.evaluate(el => getComputedStyle(el).opacity), '0');
        const searchBounds = await search.boundingBox();
        const boardBounds = await page.locator('.play-lobby-board').boundingBox();
        assert.ok(Math.abs(searchBounds.width - boardBounds.width) <= 1, JSON.stringify({searchBounds,boardBounds}));
        await search.locator('.chessaz-search-mobile__cancel').click();
        await search.waitFor({state:'detached'});
        assert.equal(await navigation.evaluate(el => getComputedStyle(el).opacity), '1');
        {
          const metrics = el => {
            const css = getComputedStyle(el), r = el.getBoundingClientRect();
            const field = el.querySelector('.aspect-square.border');
            const rect = selector => el.querySelector(selector)?.getBoundingClientRect();
            const tile = rect('[data-square="a8"]:not([data-piece-square])');
            const bottom = rect('[data-square="h1"]:not([data-piece-square])');
            return { width: r.width, height: r.height, border: css.borderWidth, radius: css.borderRadius, shadow: css.boxShadow,
              field: field?.getBoundingClientRect().width, tile: tile?.width, diagonalX: bottom && tile ? bottom.x - tile.x : undefined,
              diagonalY: bottom && tile ? bottom.y - tile.y : undefined };
          };
          const play = await page.locator('.play-lobby-board').evaluate(metrics);
          await page.evaluate(() => window.fixtureNavigate('/game'));
          const analysis = page.locator('.desktop-analysis-board-frame');
          await analysis.waitFor();
          const review = await analysis.evaluate(metrics);
          for (const key of ['border','radius','shadow']) assert.equal(play[key], review[key], key);
          for (const key of ['width','height','field','tile','diagonalX','diagonalY']) assert.ok(Math.abs(play[key]-review[key]) <= 4, JSON.stringify({key,play,review}));
          console.log('PLAY_ANALYSIS_PARITY', width, height, JSON.stringify({play,review}));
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
