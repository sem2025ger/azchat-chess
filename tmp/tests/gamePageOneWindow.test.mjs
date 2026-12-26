// Owner brief, 26.12.2026: after a game the phone keeps the board and the computer block still,
// and the desktop shows the menu, the board and the whole right panel in one window.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { Chess } from 'chess.js';
import { chromium } from '../../server/node_modules/playwright/index.mjs';
import { build, preview } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const profiles = [
  { id: '11111111-1111-4111-8111-111111111111', username: 'QA White', country_code: 'AZ' },
  { id: '22222222-2222-4222-8222-222222222222', username: 'QA Black', country_code: 'DE' },
];
const shots = process.env.GAME_PAGE_SHOTS;
let outDir, server, browser, base;

before(async () => {
  if (shots) await mkdir(shots, { recursive: true });
  outDir = await mkdtemp(join(tmpdir(), 'chessaz-one-window-'));
  const flag = value => JSON.stringify(value);
  await build({ root, logLevel: 'error', define: {
    'import.meta.env.VITE_SERVER_URL': flag('http://127.0.0.1:6131'),
    'import.meta.env.VITE_SUPABASE_URL': flag('https://fixture.supabase.co'),
    'import.meta.env.VITE_SUPABASE_ANON_KEY': flag('layout-fixture'),
    // The longest left menu and every part of the finished game that ships.
    ...Object.fromEntries(['CHESSAZ_MULTIVERSE', 'COMPUTER_PLAY_V2', 'LIVE_CLOCK_V2', 'LIVE_MOVE_GUARD', 'CLUBS_NRW_ENABLED', 'SPIELTAG_ENABLED', 'WORLD_CHAT_ENABLED']
      .map(name => [`import.meta.env.VITE_${name}`, flag('true')])),
  }, build: { outDir } });
  server = await preview({ root, build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
  base = server.resolvedUrls.local[0];
  const executablePath = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
  browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--disable-gpu'], timeout: 12_000 });
}, { timeout: 180_000 });
after(async () => {
  await browser?.close();
  await server?.close();
  if (outDir) await rm(outDir, { recursive: true, force: true });
});

async function openGame({ width, height, color = 'w', sans = ['e4', 'c5', 'Nf3', 'd6'], language = 'ru', branches = [], outcome }) {
  const phone = width < 768;
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', ...(phone ? { isMobile: true, hasTouch: true } : {}) });
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  const errors = [], commands = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error' && !/Failed to load resource|ERR_FAILED|WebSocket/.test(message.text())) errors.push(message.text()); });
  const game = new Chess();
  for (const san of sans) game.move(san);
  const me = color === 'w' ? 0 : 1;
  const snapshot = { roomId: 'one-window', color, fen: game.fen(), history: game.history(), initialFen: new Chess().fen(),
    playerIds: { w: profiles[0].id, b: profiles[1].id }, whiteTime: 178, blackTime: 177, status: 'active' };
  let send;
  await page.addInitScript(({ user, language, branches }) => {
    localStorage.setItem('app-language', language);
    localStorage.setItem('chess_confirmMobileMoves', 'false');
    localStorage.setItem('chess_sound', 'Muted / Off');
    if (branches.length) localStorage.setItem('chessaz.multiverse.branches.v1', JSON.stringify(branches));
    localStorage.setItem('sb-fixture-auth-token', JSON.stringify({ access_token: 'mv', refresh_token: 'mv', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: user.id, user_metadata: { username: user.username } } }));
    // Counts engine searches, so a mode change cannot silently repeat a finished one.
    window.__searches = [];
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message, ...rest) {
      if (typeof message === 'string' && message.startsWith('go')) window.__searches.push(message);
      return post.call(this, message, ...rest);
    };
  }, { user: profiles[me], language, branches });
  await page.routeWebSocket(/127\.0\.0\.1:6131\/socket\.io\//, ws => {
    send = (name, data) => ws.send('42' + JSON.stringify([name, data]));
    ws.onMessage(message => {
      if (message.startsWith('40')) ws.send('40' + JSON.stringify({ sid: 'one-window' }));
      if (!message.startsWith('42')) return;
      const [name, data] = JSON.parse(message.slice(2));
      commands.push([name, data]);
      if (name === 'reconnect_game') send('reconnect_success', snapshot);
    });
    ws.send('0' + JSON.stringify({ sid: 'one-window-engine', upgrades: [], pingInterval: 25000, pingTimeout: 20000, maxPayload: 1000000 }));
  });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'fixture.supabase.co') {
      const id = url.searchParams.get('id');
      return route.fulfill({ json: id?.startsWith('eq.') ? profiles.find(p => id.endsWith(p.id)) ?? profiles[0] : profiles, headers: { 'access-control-allow-origin': '*' } });
    }
    return url.origin === new URL(base).origin ? route.continue() : route.abort();
  });
  await page.goto(`${base}play?roomId=one-window&color=${color}`, { waitUntil: 'domcontentloaded' });
  await page.getByText(profiles[1 - me].username, { exact: true }).first().waitFor();
  const act = locator => phone ? locator.tap() : locator.click();
  const cell = async square => {
    const box = await page.locator(`[data-square="${square}"]`).first().boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await (phone ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  };
  const panel = page.getByTestId('multiverse-play');
  const f = { page, phone, errors, commands, snapshot, act, cell, panel,
    result: page.locator('[data-live-result]'),
    shot: name => shots && page.screenshot({ path: join(shots, `${width}x${height}-${name}.png`) }),
    async finish(final = outcome ?? { reason: 'resignation', endedBy: 'b' }) {
      snapshot.status = 'ended'; snapshot.outcome = final;
      send('game_over', { roomId: snapshot.roomId, ...final });
      await f.result.waitFor();
    },
    stage: value => page.waitForFunction(value => document.querySelector('[data-testid=multiverse-play]')?.dataset.computerV2 === value, value),
    measure: () => page.evaluate(() => {
      const rect = element => { if (!element) return null; const { x, y, width, height, right, bottom } = element.getBoundingClientRect(); return width && height ? { x, y, width, height, right, bottom } : null; };
      const route = document.querySelector('[data-route-scroll]');
      return {
        board: rect(document.querySelector('.live-game-chessboard')),
        block: rect(document.querySelector('[data-testid=multiverse-play]')),
        status: rect(document.querySelector('[data-testid=multiverse-play] .computer-v2-status')),
        buttons: [...document.querySelectorAll('[data-testid=multiverse-play] button')].map(button => ({ name: button.getAttribute('aria-label') || button.textContent, ...rect(button) })).filter(box => box.width),
        opponent: rect(document.querySelector('[data-live-game-player=opponent]')),
        self: rect(document.querySelector('[data-live-game-player=self]')),
        moves: rect(document.querySelector('[data-live-moves]')),
        settings: rect(document.querySelector('aside a[href="/settings"]')),
        menu: [...document.querySelectorAll('aside nav a')].map(rect),
        dock: rect(document.querySelector('[data-mobile-app-nav]')),
        overflow: { document: document.documentElement.scrollHeight - innerHeight, route: route.scrollHeight - route.clientHeight },
        scrolled: Math.max(scrollY, route.scrollTop), innerHeight, innerWidth,
      };
    }),
  };
  return f;
}
const sameBox = (a, b, label) => { for (const key of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(a[key] - b[key]) <= .5, `${label}: ${key} ${a[key]} -> ${b[key]}`); };
const play = 'Играть с компьютером', start = 'Начать игру';

const phones = [[360, 640], [360, 800], [390, 711], [390, 844], [412, 750], [412, 915], [430, 932]];
test('phone: the board and the computer block stay still from the choice to the last move', { timeout: 300_000 }, async t => {
  for (const [width, height] of phones) await t.test(`${width}x${height}`, async () => {
    const f = await openGame({ width, height });
    try {
      await f.finish();
      await f.act(f.result.getByRole('button', { name: play, exact: true }));
      await f.page.waitForTimeout(150);
      const still = async label => {
        const seen = await f.measure();
        await f.shot(label);
        assert.ok(seen.overflow.route <= 0 && seen.overflow.document <= 0 && seen.scrolled === 0, `${label}: the page has no scroll ${JSON.stringify(seen.overflow)} at ${seen.scrolled}`);
        assert.ok(seen.board.y >= 0 && seen.board.bottom <= seen.dock.y, `${label}: whole board`);
        assert.ok(seen.block.y >= seen.board.bottom && seen.block.bottom <= seen.dock.y, `${label}: whole block above the menu ${seen.block.bottom} / ${seen.dock.y}`);
        for (const button of seen.buttons) assert.ok(button.y >= seen.block.y && button.bottom <= seen.block.bottom + .5 && button.height >= 44 && button.width >= 44, `${label}: ${button.name} ${JSON.stringify(button)}`);
        const frame = await f.page.locator('.live-postgame-practice').evaluate(el => el.scrollHeight - el.clientHeight);
        assert.ok(frame <= 0, `${label}: the block is not cut by ${frame}`);
        assert.equal(seen.opponent ?? seen.self ?? seen.moves, null, `${label}: nothing of the finished game`);
        return seen.board;
      };
      const chosen = await still('chosen');
      // Reduced only as far as the block needs.
      assert.ok(chosen.width >= Math.min(width - 16, height - 314), `board ${chosen.width}`);
      await f.act(f.panel.getByRole('button', { name: start, exact: true }));
      await f.stage('during');
      sameBox(chosen, await still('started'), 'after the start');
      await f.page.locator('.computer-v2-status[data-player-turn]').waitFor({ timeout: 30_000 });
      await f.cell('d2'); await f.cell('d4');
      await f.page.waitForFunction(() => document.querySelectorAll('[data-testid=multiverse-moves] .computer-v2-san').length >= 2 && document.querySelector('.computer-v2-status[data-player-turn]'), null, { timeout: 30_000 });
      sameBox(chosen, await still('moved'), 'after a move');
      const box = chosen, cdp = await f.page.context().newCDPSession(f.page);
      const x = box.x + box.width * .45, y = box.y + box.height * .55;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (let i = 1; i <= 8; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - i * 15 }] }); await f.page.waitForTimeout(16); }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await f.page.waitForTimeout(500);
      sameBox(chosen, await still('swiped'), 'after a swipe');
      await f.act(f.panel.getByRole('button', { name: 'Сохранить', exact: false }));
      await f.panel.locator('.computer-v2-note[role=status]').waitFor();
      sameBox(chosen, await still('saved'), 'after saving');
      // Restart, takeback and the accuracy card use the same place.
      await f.act(f.panel.locator('.computer-v2-finish'));
      await f.stage('result');
      await f.panel.locator('.computer-v2-result-actions').waitFor({ timeout: 60_000 });
      sameBox(chosen, await still('accuracy'), 'after finishing');
      await f.act(f.panel.locator('.computer-v2-result-actions button').first());
      await f.stage('during');
      sameBox(chosen, await still('restarted'), 'after a restart');
      await f.act(f.panel.locator('.computer-v2-icon'));
      await f.result.waitFor();
      assert.ok((await f.measure()).self, 'The finished game is back');
      // The way back before a game starts.
      await f.act(f.result.getByRole('button', { name: play, exact: true }));
      await f.act(f.panel.locator('.computer-v2-icon'));
      await f.result.waitFor();
      assert.ok((await f.measure()).overflow.route > 10, 'The finished game still scrolls while the block is closed');
      assert.equal(f.commands.filter(([name]) => name === 'make_move').length, 0);
      assert.deepEqual(f.errors, []);
    } finally { await f.page.context().close(); }
  });
});

test('the move list of the finished game ends where the computer game starts', { timeout: 60_000 }, async () => {
  const f = await openGame({ width: 1366, height: 768, sans: ['Nf3', 'Nc6'] });
  try {
    await f.finish();
    const strip = f.page.locator('[data-live-moves]');
    await f.cell('e2'); await f.cell('e4');
    await f.page.locator('[data-piece-square="e4"]').waitFor();
    assert.equal((await strip.innerText()).replace(/\s+/g, ' '), '1. Nf3 Nc6 2. e4');
    await f.page.locator('[data-live-game-navigation] button').nth(1).click();
    await f.act(f.result.getByRole('button', { name: play, exact: true }));
    await f.act(f.panel.getByRole('button', { name: start, exact: true }));
    await f.stage('during');
    assert.equal((await strip.innerText()).replace(/\s+/g, ' '), '1. Nf3 Nc6', 'No move tried on the analysis board');
    await f.act(f.panel.locator('.computer-v2-icon'));
    await f.page.waitForFunction(() => document.querySelectorAll('[data-live-moves] .live-move').length === 3);
    assert.equal(await strip.locator('[data-current]').innerText(), 'Nc6', 'The selected move is restored');
  } finally { await f.page.context().close(); }
});
