import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Chess } from 'chess.js';
import { chromium } from '../../server/node_modules/playwright/index.mjs';
import { build, preview } from 'vite';

// Synthetic auth and Socket.IO only; the genuine Stockfish worker plays the training moves.
// Nothing reaches a real account, database or game server.
const root = resolve(import.meta.dirname, '..');
const profiles = [{ id: '11111111-1111-4111-8111-111111111111', username: 'QA White' }, { id: '22222222-2222-4222-8222-222222222222', username: 'QA Black' }];

test('MULTIVERSE after a finished online game: open analysis, play Stockfish from the final position, return unchanged', { timeout: 180_000 }, async () => {
  const outDir = await mkdtemp(join(tmpdir(), 'chessaz-multiverse-postgame-'));
  let server, browser;
  try {
    await build({ root, logLevel: 'error', define: {
      'import.meta.env.VITE_SERVER_URL': JSON.stringify('http://127.0.0.1:6129'),
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://fixture.supabase.co'),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('layout-fixture'),
      'import.meta.env.VITE_CHESSAZ_MULTIVERSE': JSON.stringify('true'),
    }, build: { outDir } });
    server = await preview({ root, build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
    const base = server.resolvedUrls.local[0];
    const executablePath = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
    browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--disable-gpu'], timeout: 12_000 });

    for (const [width, height] of [[1440, 900], [390, 844]]) {
      const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce', ...(width < 768 ? { isMobile: true, hasTouch: true } : {}) });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      const game = new Chess();
      for (const san of ['e4', 'c5', 'Nf3', 'd6']) game.move(san);
      const snapshot = { roomId: 'mv-postgame', color: 'w', fen: game.fen(), history: game.history(), initialFen: new Chess().fen(), playerIds: { w: profiles[0].id, b: profiles[1].id }, whiteTime: 178, blackTime: 177, status: 'active' };
      const commands = [];
      let send;
      await page.addInitScript(({ profiles }) => {
        localStorage.setItem('app-language', 'ru');
        localStorage.setItem('chess_confirmMobileMoves', 'false');
        localStorage.setItem('chess_sound', 'Muted / Off');
        localStorage.setItem('sb-fixture-auth-token', JSON.stringify({ access_token: 'mv', refresh_token: 'mv', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: profiles[0].id, user_metadata: { username: 'QA White' } } }));
      }, { profiles });
      await page.routeWebSocket(/127\.0\.0\.1:6129\/socket\.io\//, ws => {
        send = (name, data) => ws.send('42' + JSON.stringify([name, data]));
        ws.onMessage(message => {
          if (message.startsWith('40')) ws.send('40' + JSON.stringify({ sid: 'mv-postgame' }));
          if (message.startsWith('42')) {
            const [name, data] = JSON.parse(message.slice(2));
            commands.push([name, data]);
            if (name === 'reconnect_game') send('reconnect_success', snapshot);
          }
        });
        ws.send('0' + JSON.stringify({ sid: 'mv-engine', upgrades: [], pingInterval: 25000, pingTimeout: 20000, maxPayload: 1000000 }));
      });
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.hostname === 'fixture.supabase.co') return route.fulfill({ json: url.searchParams.get('id')?.startsWith('eq.') ? profiles[0] : profiles, headers: { 'access-control-allow-origin': '*' } });
        return url.origin === new URL(base).origin ? route.continue() : route.abort();
      });
      page.setDefaultTimeout(10_000);
      try {
        await page.goto(base + 'play?roomId=mv-postgame&color=w', { waitUntil: 'domcontentloaded' });
        await page.getByText('QA Black', { exact: true }).first().waitFor();
        assert.equal(await page.locator('[data-testid=multiverse-play]').count(), 0, `${width}: no training during a live game`);

        snapshot.status = 'ended'; snapshot.outcome = { reason: 'resignation', endedBy: 'b' };
        send('game_over', { roomId: snapshot.roomId, ...snapshot.outcome });
        const result = page.locator('[data-live-result]');
        await result.waitFor();
        assert.equal(await page.getByRole('dialog').count(), 0, 'Result does not cover the board');
        assert.equal(await page.locator('[data-testid=multiverse-play]').count(), 0, `${width}: no training before analysis is opened`);
        await result.getByRole('button', { name: 'Анализ', exact: true }).click();
        assert.ok(await result.isVisible(), 'The match result remains available during analysis');

        const panel = page.locator('[data-testid=multiverse-play]');
        await panel.waitFor();
        assert.equal(await panel.count(), 1, `${width}: exactly one training panel`);
        assert.equal(await page.locator('[data-testid=multiverse-variations]').count(), 1);
        const boardBox = await page.locator('.live-game-chessboard').boundingBox();
        const panelBox = await panel.boundingBox();
        if (width >= 1024) {
          assert.ok(panelBox.x >= boardBox.x + boardBox.width, 'Desktop: panel in the right-hand analysis column');
        } else {
          assert.ok(panelBox.y >= boardBox.y + boardBox.height, `Mobile: training panel below the board (${panelBox.y} vs ${boardBox.y + boardBox.height})`);
        }
        assert.equal(await page.locator('[data-piece-square="f3"]').count(), 1, 'Final position shown');
        // Owner, 26.12.2026: after the game the page scrolls from any place, the board included.
        const scrolled = () => page.evaluate(() => Math.max(window.scrollY, document.querySelector('[data-route-scroll]').scrollTop));
        const toTop = () => page.evaluate(() => { window.scrollTo(0, 0); document.querySelector('[data-route-scroll]').scrollTop = 0; });
        const range = Math.round(await page.evaluate(() => { const route = document.querySelector('[data-route-scroll]');
          return Math.max(document.documentElement.scrollHeight - window.innerHeight, route.scrollHeight - route.clientHeight); }));
        assert.ok(range > 10, `${width}: the finished game is longer than the window`);
        for (const square of ['e5', 'd4', 'e4', 'd2']) {
          await toTop();
          const box = await page.locator(`[data-square="${square}"]`).first().boundingBox();
          const x = box.x + box.width / 2, y = box.y + box.height / 2;
          if (width >= 768) {
            await page.mouse.move(x, y);
            await page.mouse.wheel(0, 150);
          } else {
            const cdp = await page.context().newCDPSession(page);
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
            for (let i = 1; i <= 10; i++) {
              await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - i * 15 }] });
              await page.waitForTimeout(16);
            }
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          }
          await page.waitForTimeout(400);
          assert.ok(await scrolled() >= Math.min(40, range), `${width}: scrolling from ${square} moves the page (${await scrolled()} of ${range})`);
        }
        assert.equal(await page.locator('[data-piece-square="d2"]').count(), 1, 'A swipe never moves a piece');
        await toTop();
        const movesBefore = commands.filter(([name]) => name === 'make_move').length;
        const commandsBefore = commands.length;

        await panel.locator('select').nth(1).selectOption('4');
        await panel.getByRole('button', { name: 'Играть отсюда', exact: true }).click();
        await page.waitForFunction(() => document.querySelector('[data-testid=multiverse-play] [role=status]')?.textContent.trim() === 'Ваш ход');
        const click = async square => {
          const cell = page.locator(`[data-square="${square}"]`).first();
          await cell.scrollIntoViewIfNeeded();
          const box = await cell.boundingBox();
          await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        };
        await click('b1'); await click('c3');
        await page.waitForFunction(() => document.querySelector('[data-testid=multiverse-moves]')?.textContent.trim().split(' ').length === 2, null, { timeout: 30_000 });
        const line = (await page.locator('[data-testid=multiverse-moves]').innerText()).trim();
        assert.match(line, /^Nc3 \S+$/, `${width}: human move plus real Stockfish reply (${line})`);
        if (process.env.MULTIVERSE_QA_SCREENSHOT_DIR) await page.screenshot({ path: join(process.env.MULTIVERSE_QA_SCREENSHOT_DIR, `postgame-training-${width}.png`) });
        await panel.getByRole('button', { name: 'Сохранить вариант', exact: true }).click();
        await page.locator('[data-testid=multiverse-variations] li').first().waitFor();

        await panel.getByRole('button', { name: 'Вернуться к анализу', exact: true }).click();
        await panel.getByRole('button', { name: 'Играть отсюда', exact: true }).waitFor();
        assert.equal(await page.locator('[data-piece-square="c3"]').count(), 0, 'Finished game restored (no training knight on c3)');
        assert.equal(await page.locator('[data-piece-square="f3"]').count(), 1, 'Finished game restored at the final position');
        assert.equal(commands.filter(([name]) => name === 'make_move').length, movesBefore, 'Training sends no live moves');
        assert.equal(commands.length, commandsBefore, `Training emits no socket events: ${JSON.stringify(commands.slice(commandsBefore))}`);
        assert.ok(page.url().includes('roomId=mv-postgame'));
        const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('chessaz.multiverse.branches.v1') || '[]'));
        assert.equal(stored.length, 1);
        assert.equal(stored[0].rootFen, game.fen(), 'Saved variation starts from the final game position');

        // Open hands the variation to the Analysis route; the finished game is never overwritten.
        await page.locator('[data-testid=multiverse-variations] li').first().getByRole('button', { name: 'Открыть', exact: true }).click();
        await page.waitForURL(url => new URL(url).pathname === '/game');
        const session = await page.evaluate(() => JSON.parse(localStorage.getItem('chess_analysis_session_v1') || 'null'));
        assert.deepEqual(session.moves.slice(0, 1), ['Nc3']);
        assert.equal(session.initialFen, game.fen());
        assert.deepEqual(errors, []);
        console.log(`PASS postgame MULTIVERSE ${width}x${height}: ${line}`);
      } finally { await page.close(); }
    }
  } finally {
    await browser?.close();
    await new Promise(done => server ? server.httpServer.close(done) : done());
    await rm(outDir, { recursive: true, force: true });
  }
});

// Owner, 26.12.2026: the block stands under the finished game at once, and the result leads to it.
test('current practice block: visible right after the game, reached from the result, pieces free without an extra button', { timeout: 180_000 }, async () => {
  const outDir = await mkdtemp(join(tmpdir(), 'chessaz-practice-postgame-'));
  let server, browser;
  try {
    await build({ root, logLevel: 'error', define: {
      'import.meta.env.VITE_SERVER_URL': JSON.stringify('http://127.0.0.1:6129'),
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://fixture.supabase.co'),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('layout-fixture'),
      'import.meta.env.VITE_CHESSAZ_MULTIVERSE': JSON.stringify('true'),
      'import.meta.env.VITE_COMPUTER_PLAY_V2': JSON.stringify('true'),
    }, build: { outDir } });
    server = await preview({ root, build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
    const base = server.resolvedUrls.local[0];
    const executablePath = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
    browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--disable-gpu'], timeout: 12_000 });
    for (const [width, height] of [[1440, 900], [1366, 641], [390, 711], [360, 640]]) {
      const phone = width < 768;
      const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce', deviceScaleFactor: process.env.MULTIVERSE_QA_SCREENSHOT_DIR ? 3 : 1, ...(phone ? { isMobile: true, hasTouch: true } : {}) });
      const errors = [], commands = [];
      page.on('pageerror', error => errors.push(error.message));
      const game = new Chess();
      for (const san of ['e4', 'c5', 'Nf3', 'd6']) game.move(san);
      const snapshot = { roomId: 'mv-postgame', color: 'w', fen: game.fen(), history: game.history(), initialFen: new Chess().fen(), playerIds: { w: profiles[0].id, b: profiles[1].id }, whiteTime: 178, blackTime: 177, status: 'active' };
      let send;
      await page.addInitScript(({ profiles }) => {
        localStorage.setItem('app-language', 'ru');
        localStorage.setItem('chess_confirmMobileMoves', 'false');
        localStorage.setItem('chess_sound', 'Muted / Off');
        localStorage.setItem('sb-fixture-auth-token', JSON.stringify({ access_token: 'mv', refresh_token: 'mv', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: profiles[0].id, user_metadata: { username: profiles[0].username } } }));
      }, { profiles });
      await page.routeWebSocket(/127\.0\.0\.1:6129\/socket\.io\//, ws => {
        send = (name, data) => ws.send('42' + JSON.stringify([name, data]));
        ws.onMessage(message => {
          if (message.startsWith('40')) ws.send('40' + JSON.stringify({ sid: 'mv-postgame' }));
          if (message.startsWith('42')) {
            const [name, data] = JSON.parse(message.slice(2));
            commands.push([name, data]);
            if (name === 'reconnect_game') send('reconnect_success', snapshot);
          }
        });
        ws.send('0' + JSON.stringify({ sid: 'mv-engine', upgrades: [], pingInterval: 25000, pingTimeout: 20000, maxPayload: 1000000 }));
      });
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.hostname === 'fixture.supabase.co') return route.fulfill({ json: url.searchParams.get('id')?.startsWith('eq.') ? profiles[0] : profiles, headers: { 'access-control-allow-origin': '*' } });
        return url.origin === new URL(base).origin ? route.continue() : route.abort();
      });
      page.setDefaultTimeout(10_000);
      const act = locator => phone ? locator.tap() : locator.click();
      await page.goto(base + 'play?roomId=mv-postgame&color=w', { waitUntil: 'domcontentloaded' });
      await page.getByText('QA Black', { exact: true }).first().waitFor();
      const panel = page.getByTestId('multiverse-play');
      assert.equal(await panel.count(), 0, `${width}: no computer block during a live game`);
      snapshot.status = 'ended'; snapshot.outcome = { reason: 'resignation', endedBy: 'b' };
      send('game_over', { roomId: snapshot.roomId, ...snapshot.outcome });
      const result = page.locator('[data-live-result]');
      await result.waitFor();
      // Owner, 26.12.2026 (one window): the desktop panel shows one mode at a time, so the block opens from the result.
      if (phone) await panel.waitFor();
      else assert.equal(await panel.isVisible(), false, `${width}: the analysis has the panel until the computer game is chosen`);
      assert.deepEqual(await result.getByRole('button').allInnerTexts(), phone ? ['Новая партия', 'Играть с компьютером', 'Анализ'] : ['Новая партия', 'Играть с компьютером'], `${width}: result buttons`);
      if (process.env.MULTIVERSE_QA_SCREENSHOT_DIR) await page.screenshot({ path: join(process.env.MULTIVERSE_QA_SCREENSHOT_DIR, `finished-${width}.png`) });
      if (process.env.MULTIVERSE_QA_SCREENSHOT_DIR) for (const side of ['opponent', 'self']) await page.locator(`[data-live-game-player=${side}]`).screenshot({ path: join(process.env.MULTIVERSE_QA_SCREENSHOT_DIR, `card-${side}-${width}.png`) });

      assert.equal(await result.locator('.live-result-score').innerText(), '1 : 0', `${width}: Black resigned, so the score is 1:0`);
      assert.equal(await result.locator('.live-result-text p').innerText(), 'Победа белых');
      assert.ok(await result.locator('.live-result-score').evaluate(el => parseFloat(getComputedStyle(el).fontSize)) >= 24, 'The score is easy to notice');

      if (!phone) {
        // A change of the language after the game also changes the reason, not only the labels around it.
        await page.locator('button', { hasText: /^de$/i }).first().evaluate(button => button.click());
        await page.waitForFunction(() => document.querySelector('#live-result-title').textContent === 'Gegner hat aufgegeben.');
        await page.locator('button', { hasText: /^ru$/i }).first().evaluate(button => button.click());
        await page.waitForFunction(() => document.querySelector('#live-result-title').textContent === 'Соперник сдался.');
      }

      // The played moves can be copied from the Moves tab.
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      const tabs = page.locator('.live-analysis-tabs');
      assert.equal(await tabs.getByRole('button', { name: 'Копировать ходы' }).count(), 0, 'Only in the Moves tab');
      await act(tabs.getByRole('button', { name: 'Ходы', exact: true }));
      await act(tabs.getByRole('button', { name: 'Копировать ходы', exact: true }));
      await tabs.getByRole('button', { name: 'Скопировано', exact: true }).waitFor();
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '1. e4 c5 2. Nf3 d6');
      if (process.env.MULTIVERSE_QA_SCREENSHOT_DIR) await page.locator('.live-postgame-analysis').screenshot({ path: join(process.env.MULTIVERSE_QA_SCREENSHOT_DIR, `moves-${width}.png`) });
      await act(tabs.getByRole('button', { name: 'Анализ', exact: true }));

      // Pieces move at once, without opening Analysis first.
      for (const square of ['f1', 'b5']) {
        const cell = page.locator(`[data-square="${square}"]`).first();
        await cell.scrollIntoViewIfNeeded();
        const box = await cell.boundingBox();
        const x = box.x + box.width / 2, y = box.y + box.height / 2;
        await (phone ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
      }
      await page.locator('[data-piece-square="b5"]').waitFor();

      await act(result.getByRole('button', { name: 'Играть с компьютером', exact: true }));
      assert.equal(await page.locator('.live-postgame-practice .computer-v2[data-computer-v2]').evaluate(el => getComputedStyle(el).borderTopColor), 'rgb(107, 137, 160)', `${width}: the chosen block has the steel frame`);
      const start = panel.getByRole('button', { name: 'Начать игру', exact: true });
      await page.waitForFunction(() => {
        const button = [...document.querySelectorAll('[data-testid=multiverse-play] button')].find(el => el.textContent.trim() === 'Начать игру');
        const box = button?.getBoundingClientRect(), dock = document.querySelector('[data-mobile-app-nav]')?.getBoundingClientRect();
        return box && box.top >= 0 && box.bottom <= (dock?.height ? dock.top : window.innerHeight);
      });
      if (process.env.MULTIVERSE_QA_SCREENSHOT_DIR) await page.screenshot({ path: join(process.env.MULTIVERSE_QA_SCREENSHOT_DIR, `practice-${width}.png`) });
      const outside = await panel.evaluate(el => { const edge = el.getBoundingClientRect();
        return [...el.querySelectorAll('button')].filter(button => { const box = button.getBoundingClientRect(); return box.width && (box.left < edge.left - 1 || box.right > edge.right + 1); }).map(button => button.textContent); });
      assert.deepEqual(outside, [], `${width}: every button stays inside the card`);
      await act(start);
      await page.waitForFunction(() => document.querySelector('[data-testid=multiverse-play]')?.dataset.computerV2 === 'during');
      // Owner, 26.12.2026: after "Start" the whole board is on screen, with the state of the game next to it.
      await page.waitForTimeout(300);
      const seen = await page.evaluate(() => {
        const box = selector => { const { top, bottom } = document.querySelector(selector).getBoundingClientRect(); return { top, bottom }; };
        const dock = document.querySelector('[data-mobile-app-nav]')?.getBoundingClientRect();
        return { board: box('.live-game-chessboard'), status: box('[data-testid=multiverse-play] .computer-v2-status'), end: dock?.height ? dock.top : window.innerHeight };
      });
      if (process.env.MULTIVERSE_QA_SCREENSHOT_DIR) await page.screenshot({ path: join(process.env.MULTIVERSE_QA_SCREENSHOT_DIR, `playing-${width}.png`) });
      assert.ok(seen.board.top >= 0 && seen.board.bottom <= seen.end, `${width}: whole board after the start ${JSON.stringify(seen)}`);
      assert.ok(seen.status.top >= 0 && seen.status.bottom <= seen.end || width < 390, `${width}: whose move it is stays in view ${JSON.stringify(seen)}`);
      // Owner, 28.12.2026: on a phone "Analysis" opens this game on the Analysis page, at its last position.
      if (phone) for (const color of ['w', 'b']) {
        Object.assign(snapshot, { color, playerIds: color === 'w' ? { w: profiles[0].id, b: profiles[1].id } : { w: profiles[1].id, b: profiles[0].id } });
        await page.goto(base + `play?roomId=mv-postgame&color=${color}`, { waitUntil: 'domcontentloaded' });
        const open = result.getByRole('button', { name: 'Анализ', exact: true });
        await open.waitFor();
        const fits = await result.locator('.live-result-actions button').evaluateAll(buttons => buttons.every(button => {
          const box = button.getBoundingClientRect(), dock = document.querySelector('[data-mobile-app-nav]').getBoundingClientRect();
          return button.scrollWidth <= button.clientWidth && box.height <= 48 && box.bottom <= dock.top;
        }));
        assert.ok(fits, `${width}: all three buttons are whole and above the menu`);
        if (process.env.MULTIVERSE_QA_SCREENSHOT_DIR) await page.screenshot({ path: join(process.env.MULTIVERSE_QA_SCREENSHOT_DIR, `result-${color}-${width}.png`) });
        await open.tap();
        await page.waitForURL(url => new URL(url).pathname === '/game');
        for (const square of ['f3', 'd6']) await page.locator(`[data-piece-square="${square}"]`).first().waitFor();
        const session = await page.evaluate(() => JSON.parse(localStorage.getItem('chess_analysis_session_v1')));
        assert.deepEqual(session.moves, ['e4', 'c5', 'Nf3', 'd6']);
        // The page may still replace the board while it opens, so both squares are read in one step.
        await page.waitForFunction(white => {
          const [a1, a8] = ['a1', 'a8'].map(square => document.querySelector(`[data-square="${square}"]`)?.getBoundingClientRect());
          return a1?.height && a8?.height && (a1.y > a8.y) === white;
        }, color === 'w');
        if (process.env.MULTIVERSE_QA_SCREENSHOT_DIR) await page.screenshot({ path: join(process.env.MULTIVERSE_QA_SCREENSHOT_DIR, `opened-${color}-${width}.png`) });
      }
      assert.equal(commands.filter(([name]) => name === 'make_move').length, 0, 'Nothing is sent to the finished game');
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally {
    await browser?.close();
    await server?.close();
    await rm(outDir, { recursive: true, force: true });
  }
});
