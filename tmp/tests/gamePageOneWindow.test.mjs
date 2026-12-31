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
  browser = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'], /* real scrollbars, as on a computer */ executablePath, args: ['--no-sandbox', '--disable-gpu'], timeout: 12_000 });
}, { timeout: 180_000 });
after(async () => {
  await browser?.close();
  await server?.close();
  if (outDir) await rm(outDir, { recursive: true, force: true });
});

async function openGame({ width, height, color = 'w', sans = ['e4', 'c5', 'Nf3', 'd6'], language = 'ru', branches = [], outcome, clock = {} }) {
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
    playerIds: { w: profiles[0].id, b: profiles[1].id }, whiteTime: 178, blackTime: 177, status: 'active', ...clock };
  let send;
  await page.addInitScript(({ user, language, branches }) => {
    localStorage.setItem('app-language', language);
    localStorage.setItem('chess_confirmMobileMoves', 'false');
    localStorage.setItem('chess_sound', 'Muted / Off');
    if (branches.length) localStorage.setItem('chessaz.multiverse.branches.v1', JSON.stringify(branches));
    localStorage.setItem('sb-fixture-auth-token', JSON.stringify({ access_token: 'mv', refresh_token: 'mv', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: user.id, user_metadata: { username: user.username } } }));
    // Counts engine searches, so a mode change cannot silently repeat a finished one.
    window.__searches = []; window.__done = 0;
    const NativeWorker = Worker;
    window.Worker = class extends NativeWorker { constructor(...args) { super(...args); this.addEventListener('message', e => { if (typeof e.data === 'string' && e.data.startsWith('bestmove')) window.__done++; }); } };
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
        moves: rect(document.querySelector('[data-live-moves]')) ?? rect(document.querySelector('[data-live-score-sheet]')),
        settings: rect(document.querySelector('aside a[href="/settings"]')),
        languages: rect(document.querySelector('aside [role=group]')),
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

// CI runs the tightest, the usual and the largest window; GAME_PAGE_ALL=1 runs the owner's whole list.
const all = process.env.GAME_PAGE_ALL === '1';
const phones = [[360, 640], [390, 711], [430, 932], ...(all ? [[360, 800], [390, 844], [412, 750], [412, 915]] : [])];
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

test('the line of moves answers the wheel, a drag and a click, and follows the arrows', { timeout: 90_000 }, async () => {
  const shuffle = ['Nf3', 'Nf6', 'Ng1', 'Ng8'];
  const f = await openGame({ width: 1536, height: 742, sans: Array.from({ length: 41 }, (_, i) => shuffle[i % 4]) });
  try {
    await f.finish();
    const strip = f.page.locator('[data-live-moves]'), left = () => strip.evaluate(el => el.scrollLeft);
    const end = await left(); assert.ok(end > 500, `The strip starts at the last move ${end}`);
    const box = await strip.boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2;
    await f.page.mouse.move(x, y); await f.page.mouse.wheel(0, -300);
    await f.page.waitForFunction(from => document.querySelector('[data-live-moves]').scrollLeft < from - 200, end);
    assert.ok(await strip.evaluate(el => el.offsetHeight - el.clientHeight) >= 6, 'The slider is visible');
    const wheeled = await left(), shown = await strip.locator('[data-current]').innerText();
    await f.page.mouse.down(); await f.page.mouse.move(x + 150, y, { steps: 5 }); await f.page.mouse.up();
    assert.ok(Math.abs(await left() - (wheeled - 150)) <= 2, 'The strip follows the drag');
    assert.equal(await strip.locator('[data-current]').innerText(), shown, 'A drag chooses no move');
    const target = await strip.evaluate(el => { const box = el.getBoundingClientRect(); return [...el.querySelectorAll('.live-move')].findIndex(move => move.getBoundingClientRect().left > box.left + 100); });
    await strip.locator('.live-move').nth(target).click();
    assert.equal(await strip.locator('.live-move').nth(target).getAttribute('data-current'), '');
    const whole = () => strip.evaluate(el => { const box = el.getBoundingClientRect(), move = el.querySelector('[data-current]').getBoundingClientRect(); return move.left >= box.left - 1 && move.right <= box.right + 1; });
    for (let i = 0; i < target; i += 1) await f.page.locator('[data-live-game-navigation] button').nth(1).click();
    assert.equal((await strip.locator('[data-current]').innerText()).replace(/\s+/g, ' '), '1. Nf3');
    assert.ok(await whole(), 'The arrows keep the shown move in view');
    await f.page.locator('[data-live-game-navigation] button').nth(3).click();
    assert.ok(await whole());
    assert.deepEqual(f.errors, []);
  } finally { await f.page.context().close(); }
});

test('no piece in an engine line is cut at the top or bottom, after a game and in Analysis', { timeout: 120_000 }, async () => {
  const cut = page => page.evaluate(() => [...document.querySelectorAll('.analysis-engine-moves')].flatMap(row => {
    const box = row.getBoundingClientRect(), bottom = box.top + row.clientTop + row.clientHeight;
    return [...row.querySelectorAll('.san-piece')].map(piece => piece.getBoundingClientRect()).filter(piece => piece.top < box.top - .5 || piece.bottom > bottom + .5).map(piece => [piece.top - box.top, piece.bottom - bottom]);
  }));
  for (const [width, height] of [[1536, 742], [1366, 641], [820, 1180], [390, 718]]) {
    const f = await openGame({ width, height, sans: ['e4', 'e6', 'd4', 'd5', 'e5', 'c5', 'f4', 'Nc6', 'Nf3'] });
    try {
      await f.finish();
      const ready = () => f.page.waitForFunction(() => document.querySelectorAll('.analysis-engine-moves .san-piece').length > 3);
      await ready();
      assert.deepEqual(await cut(f.page), [], `${width}x${height} after the game`);
      if (width < 1024) continue;
      await f.page.goto(`${base}game`, { waitUntil: 'domcontentloaded' });
      await ready();
      assert.deepEqual(await cut(f.page), [], `${width}x${height} Analysis`);
    } finally { await f.page.context().close(); }
  }
});

test('phone: the finished game shows both players, the board, the whole result and its buttons above the menu; so does the computer row in Analysis', { timeout: 150_000 }, async () => {
  for (const [width, height] of [[378, 695], [390, 718], [360, 640], [390, 664], [412, 750], [430, 932]]) for (const color of ['w', 'b']) {
    const f = await openGame({ width, height, color });
    try {
      await f.finish(); await f.page.waitForTimeout(200);
      const seen = await f.page.evaluate(() => {
        const box = selector => document.querySelector(selector).getBoundingClientRect();
        return { top: box('[data-live-game-player=opponent]').top, text: box('.live-result-text').bottom, buttons: box('.live-result-actions').bottom, dock: innerHeight - 72, board: box('.live-game-chessboard > .aspect-square').width };
      });
      assert.ok(seen.top >= 8 && seen.text <= seen.dock && seen.buttons <= seen.dock, `${width}x${height}: ${JSON.stringify(seen)}`);
      if (color === 'b') await f.shot('finished');
      await f.act(f.page.locator('.live-result-open-analysis'));
      const launcher = f.page.locator('.computer-v2-launcher'); await launcher.waitFor();
      const row = await launcher.boundingBox(), dock = await f.page.locator('[data-mobile-app-nav]').boundingBox();
      assert.ok(row.y + row.height <= dock.y - 7, `${width}x${height} Analysis: the computer row ${row.y + row.height} is clear of the menu ${dock.y}`);
      if (color === 'b') await f.shot('analysis');
    } finally { await f.page.context().close(); }
  }
});

test('phone: the game buttons look like the ones on the Analysis page and leave the board its size', { timeout: 90_000 }, async () => {
  const look = selector => page => page.locator(selector).evaluate(tray => {
    const pick = (element, names) => Object.fromEntries(names.map(name => [name, getComputedStyle(element)[name]]));
    const button = state => pick(tray.querySelector(`button:${state}`), ['backgroundImage', 'backgroundColor', 'borderTopColor', 'borderTopLeftRadius', 'color', 'opacity']);
    return { tray: pick(tray, ['backgroundColor', 'borderTopColor', 'borderTopLeftRadius']), enabled: button('enabled'), disabled: button('disabled') };
  });
  for (const [width, height, button] of [[378, 695, 52], [390, 664, 48], [360, 640, 44], [320, 568, 44]]) {
    const f = await openGame({ width, height });
    try {
      const seen = await f.page.evaluate(() => {
        const box = selector => document.querySelector(selector).getBoundingClientRect();
        return { board: box('.live-game-chessboard > .aspect-square').width, top: box('[data-live-game-player=opponent]').top, tray: box('.live-action-bar').bottom,
          buttons: [...document.querySelectorAll('.live-action-bar button')].map(el => [el.offsetWidth, el.offsetHeight]) };
      });
      assert.equal(seen.buttons.length, 6);
      assert.ok(seen.buttons.every(([w, h]) => w >= 44 && h === button), `${width}x${height}: ${JSON.stringify(seen)}`);
      assert.ok(seen.top >= 0 && seen.tray <= height && seen.board >= width - 20, `${width}x${height}: ${JSON.stringify(seen)}`);
      if (width !== 378) continue;
      const game = await look('.live-action-bar')(f.page);
      await f.finish();
      await f.act(f.page.locator('.live-result-open-analysis'));
      await f.page.locator('[data-mobile-move-navigation] button:enabled').first().waitFor();
      assert.deepEqual(game, await look('[data-mobile-move-navigation]')(f.page));
    } finally { await f.page.context().close(); }
  }
});

const desktops = [[1280, 720], [1366, 641], [1536, 742], [1920, 1080], ...(all ? [[1366, 768], [1440, 900], [1536, 864], [2560, 1440]] : [])];
const places = new Map();
async function analysisPlace(width, height) {
  const key = `${width}x${height}`;
  if (!places.has(key)) {
    const f = await openGame({ width, height });
    try {
      await f.page.goto(`${base}game`, { waitUntil: 'domcontentloaded' });
      await f.page.locator('.desktop-analysis-panel').waitFor();
      await f.page.locator('[data-square="h1"]').first().waitFor();
      places.set(key, await f.page.evaluate(() => {
        const a8 = document.querySelector('[data-square="a8"]').getBoundingClientRect(), h1 = document.querySelector('[data-square="h1"]').getBoundingClientRect();
        const panel = document.querySelector('.desktop-analysis-panel').getBoundingClientRect();
        return { board: { x: a8.x, y: a8.y, right: h1.right, bottom: h1.bottom }, panel: { x: panel.x, right: panel.right } };
      }));
    } finally { await f.page.context().close(); }
  }
  return places.get(key);
}
test('desktop: menu, board and panel fit one window in every mode', { timeout: 400_000 }, async t => {
  for (const [width, height] of desktops) for (const color of all || height === 641 ? ['w', 'b'] : ['w']) await t.test(`${width}x${height} ${color}`, async () => {
    const f = await openGame({ width, height, color });
    try {
      let first;
      const fits = async label => {
        await f.page.mouse.move(1, 1);
        const seen = await f.measure();
        if (color === 'w') await f.shot(label);
        assert.ok(seen.overflow.document <= 0 && seen.overflow.route <= 0, `${label}: no page scroll ${JSON.stringify(seen.overflow)}`);
        assert.ok(Math.abs(seen.board.width - seen.board.height) <= 1, 'square board');
        // Owner, 27.12.2026: the board and the panel stand exactly where the Analysis page has them.
        const place = await analysisPlace(width, height);
        for (const key of ['x', 'y', 'right', 'bottom']) assert.ok(Math.abs(seen.board[key] - place.board[key]) <= 1, `${label}: board ${key} ${seen.board[key]} / ${place.board[key]}`);
        for (const key of ['x', 'right']) assert.ok(Math.abs(seen.self[key] - place.panel[key]) <= 1, `${label}: panel ${key} ${seen.self[key]} / ${place.panel[key]}`);
        assert.ok(seen.settings && seen.settings.bottom <= height, `${label}: settings in the menu ${JSON.stringify(seen.settings)}`);
        for (const [i, item] of seen.menu.entries()) assert.ok(item.y >= 0 && item.bottom <= seen.languages.y && (!i || item.y >= seen.menu[i - 1].bottom), `${label}: menu item ${i}`);
        assert.ok(seen.board.y >= 0 && seen.board.bottom <= height && seen.self.bottom <= height, `${label}: board and own panel`);
        assert.ok(Math.abs(seen.opponent.y - seen.board.y) <= 1 && Math.abs(seen.self.bottom - seen.board.bottom) <= 1, `${label}: panels at the edges of the board ${seen.opponent.y} ${seen.self.bottom} ${JSON.stringify(seen.board)}`);
        const titles = await f.page.evaluate(() => [...document.querySelectorAll('.live-page .computer-v2-title, .live-page .live-player-name')].filter(el => el.clientWidth && el.scrollWidth > el.clientWidth).map(el => el.textContent));
        assert.deepEqual(titles, [], `${label}: titles are not cut`);
        const gap = seen.moves.y - seen.opponent.bottom;
        assert.ok(gap >= 8 && gap <= 16, `${label}: gap above the moves ${gap}`);
        const cut = await f.page.evaluate(() => [...document.querySelectorAll('.live-page > *')].filter(el => el.getClientRects().length && !el.matches('dialog,.live-game-board-row,[data-live-moves]') && (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)).map(el => `${el.className} ${el.scrollWidth}x${el.scrollHeight} in ${el.clientWidth}x${el.clientHeight}`));
        assert.deepEqual(cut, [], `${label}: nothing needs scrolling`);
        if (first) for (const key of ['board', 'opponent', 'self']) sameBox(first[key], seen[key], `${label} ${key}`); else first = seen;
        return seen;
      };
      await fits('live');
      await f.finish();
      const tabs = f.page.locator('.live-analysis-tabs');
      await tabs.getByRole('button', { name: 'Анализ', exact: true }).click();
      await fits('analysis');
      assert.equal(await f.panel.isVisible(), false, 'One mode at a time');
      await tabs.getByRole('button', { name: 'Ходы', exact: true }).click();
      await fits('history');
      await tabs.getByRole('button', { name: 'Анализ', exact: true }).click();
      await f.result.getByRole('button', { name: play, exact: true }).click();
      await fits('chosen');
      assert.equal(await f.result.isVisible(), false, 'One mode at a time');
      await f.panel.locator('.computer-v2-icon').click();
      await f.result.waitFor(); await fits('returned');
      await f.result.getByRole('button', { name: play, exact: true }).click();
      await f.panel.getByRole('button', { name: color === 'w' ? 'Чёрными' : 'Белыми', exact: true }).click();
      await f.panel.getByRole('button', { name: start, exact: true }).click();
      await f.stage('during');
      const names = await f.page.locator('[data-live-game-player] .live-player-name').allInnerTexts();
      assert.deepEqual(names, ['Компьютер', 'Вы']);
      assert.deepEqual(await f.page.locator('[data-live-game-player]').evaluateAll(all => all.map(el => el.dataset.side)), color === 'w' ? ['w', 'b'] : ['b', 'w']);
      assert.equal(await f.page.locator('.live-player-clock').count(), 0, 'No clock of the finished game');
      await fits('playing');
      await f.page.waitForFunction(() => document.querySelector('.computer-v2-status[data-player-turn]'), null, { timeout: 30_000 });
      await fits('moved');
      await f.panel.locator('.computer-v2-icon').click();
      await f.result.waitFor(); await fits('back');
      assert.deepEqual(await f.page.locator('[data-live-game-player] .live-player-name').allInnerTexts(), color === 'w' ? ['QA Black', 'QA White'] : ['QA White', 'QA Black']);
      assert.deepEqual(f.errors, []);
    } finally { await f.page.context().close(); }
  });
});

test('desktop: a long game and many saved variations scroll only inside their own lists', { timeout: 120_000 }, async () => {
  const shuffle = ['Nf3', 'Nf6', 'Ng1', 'Ng8'];
  const sans = Array.from({ length: 121 }, (_, i) => shuffle[i % 4]);
  const branches = ['e4', 'd4', 'c4', 'g3', 'b3', 'f4', 'a3', 'h3', 'e3', 'd3'].map((san, i) => {
    const game = new Chess(); const rootFen = game.fen(); game.move(san);
    return { id: `b${i}`, label: `Вариант ${i + 1}`, rootFen, moves: [san], positions: [rootFen, game.fen()], createdAt: i };
  });
  const f = await openGame({ width: 1366, height: 641, sans, branches });
  try {
    await f.finish({ reason: 'draw_agreement', endedBy: 'w' });
    assert.equal(await f.page.locator('.live-result-score').innerText(), '½ : ½');
    const own = () => f.page.evaluate(() => { const route = document.querySelector('[data-route-scroll]'); return [document.documentElement.scrollHeight - innerHeight, route.scrollHeight - route.clientHeight]; });
    await f.page.locator('.live-analysis-tabs').getByRole('button', { name: 'Ходы', exact: true }).click();
    assert.deepEqual(await own(), [0, 0]);
    const list = f.page.locator('.live-postgame-moves');
    assert.ok(await list.evaluate(el => el.scrollHeight > el.clientHeight + 200), 'The moves scroll in their list');
    // Any position can be chosen, and the choice survives a visit to the computer game.
    await list.getByRole('button').nth(20).click();
    const chosen = await f.page.locator('[data-live-moves] [data-current]').innerText();
    await f.result.getByRole('button', { name: play, exact: true }).click();
    await f.shot('many-variations');
    assert.deepEqual(await own(), [0, 0]);
    const saved = f.page.getByTestId('multiverse-variations');
    assert.ok(await saved.locator('li').count() >= 10);
    assert.ok(await saved.evaluate(el => el.scrollHeight > el.clientHeight && el.clientHeight >= 60), 'The variations scroll in their list');
    assert.ok(await f.panel.getByRole('button', { name: start, exact: true }).isVisible());
    await f.panel.locator('.computer-v2-icon').click();
    assert.equal(await f.page.locator('[data-live-moves] [data-current]').innerText(), chosen);
    assert.ok(await list.isVisible(), 'The same tab is open again');
    assert.deepEqual(f.errors, []);
  } finally { await f.page.context().close(); }
});

test('desktop: the score sheet fills the panel during the game, follows the last move and is gone afterwards', { timeout: 90_000 }, async () => {
  const shuffle = ['Nf3', 'Nf6', 'Ng1', 'Ng8'];
  for (const [width, height] of [[1536, 742], [1366, 641]]) {
    const f = await openGame({ width, height, sans: Array.from({ length: 81 }, (_, i) => shuffle[i % 4]) });
    try {
      const sheet = f.page.locator('[data-live-score-sheet]'), list = sheet.locator('ol');
      assert.equal(await list.locator('li').count(), 41);
      assert.equal((await list.locator('li').nth(1).innerText()).replace(/\s+/g, ' '), '2. Ng1 Ng8');
      const seen = () => f.page.evaluate(() => {
        const box = selector => document.querySelector(selector).getBoundingClientRect();
        const list = box('[data-live-score-sheet] ol'), move = box('[data-live-score-sheet] [aria-current]');
        return { above: box('[data-live-score-sheet]').top - box('[data-live-game-player=opponent]').bottom, below: box('.live-action-bar').top - box('[data-live-score-sheet]').bottom,
          whole: move.top >= list.top - 1 && move.bottom <= list.bottom + 1, scroll: document.querySelector('[data-route-scroll]').scrollHeight - innerHeight };
      });
      let now = await seen();
      assert.ok(now.above >= 8 && now.above <= 16 && now.below >= 4 && now.below <= 14 && now.whole && now.scroll <= 0, JSON.stringify(now));
      const before = await f.measure();
      await f.page.locator('[data-live-game-navigation] button').first().click();
      await f.page.locator('[data-live-game-navigation] button').nth(2).click();
      assert.equal(await sheet.locator('[aria-current]').innerText(), 'Nf3');
      now = await seen(); assert.ok(now.whole, 'The shown move is in view');
      await f.shot('sheet');
      await list.evaluate(el => { el.scrollTop = el.scrollHeight; });
      await list.getByRole('button').last().click();
      assert.equal(await sheet.locator('[aria-current]').count(), 1);
      sameBox(before.board, (await f.measure()).board, 'board');
      assert.equal(f.commands.filter(([name]) => name === 'make_move').length, 0);
      await f.finish();
      assert.equal(await sheet.count(), 0);
      assert.deepEqual(f.errors, []);
    } finally { await f.page.context().close(); }
  }
  const phone = await openGame({ width: 390, height: 711 });
  try { assert.equal(await phone.page.locator('[data-live-score-sheet]').isVisible(), false); } finally { await phone.page.context().close(); }
});

test('desktop: switching modes again and again repeats no finished search', { timeout: 120_000 }, async () => {
  const f = await openGame({ width: 1440, height: 900, outcome: { reason: 'timeout', endedBy: 'w' } });
  try {
    await f.finish();
    assert.equal(await f.page.locator('.live-result-score').innerText(), '0 : 1');
    await f.page.locator('.live-analysis-tabs').getByRole('button', { name: 'Анализ', exact: true }).click();
    await f.page.waitForFunction(() => window.__searches.length > 0);
    // The status word changes only when the search is over; wait for a quiet engine.
    await f.page.waitForFunction(() => window.__done > 0, null, { timeout: 90_000 });
    const lines = await f.page.locator('.analysis-engine-variations').innerText();
    const before = await f.page.evaluate(() => window.__searches.length);
    for (let i = 0; i < 4; i++) {
      await f.result.getByRole('button', { name: play, exact: true }).click();
      await f.panel.locator('.computer-v2-icon').click();
    }
    await f.result.getByRole('button', { name: play, exact: true }).click();
    await f.panel.getByRole('button', { name: start, exact: true }).click();
    await f.stage('during');
    const playing = await f.page.evaluate(() => window.__searches.length);
    await f.panel.locator('.computer-v2-icon').click();
    await f.result.waitFor();
    await f.page.waitForTimeout(400);
    assert.ok(playing - before <= 1, 'Opening the block starts no analysis');
    assert.equal(await f.page.evaluate(() => window.__searches.length), playing, 'The finished analysis is shown again, not repeated');
    assert.equal(await f.page.locator('.analysis-engine-variations').innerText(), lines);
    assert.deepEqual(f.errors, []);
  } finally { await f.page.context().close(); }
});

test('desktop: every language fits, and a very small window keeps everything reachable', { timeout: 180_000 }, async () => {
  const names = { en: ['Computer', 'You'], de: ['Computer', 'Du'], ru: ['Компьютер', 'Вы'], az: ['Kompüter', 'Siz'], tr: ['Bilgisayar', 'Sen'], ua: ['Комп’ютер', 'Ви'] };
  for (const [language, expected] of Object.entries(names)) {
    const f = await openGame({ width: 1280, height: 720, language });
    try {
      await f.finish();
      await f.result.locator('.live-result-actions button').nth(1).click();
      await f.shot(`language-${language}`);
      const cut = () => f.page.evaluate(() => {
        const route = document.querySelector('[data-route-scroll]');
        const panel = document.querySelector('.live-postgame-practice');
        return { route: route.scrollHeight - route.clientHeight, panel: panel.scrollHeight - panel.clientHeight,
          text: [...document.querySelectorAll('.live-page button, .live-page h2, .live-player-name')].filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 1).map(el => el.textContent) };
      });
      assert.deepEqual(await cut(), { route: 0, panel: 0, text: [] }, `${language}: settings`);
      await f.panel.locator('.computer-v2-primary').click();
      await f.stage('during');
      assert.deepEqual(await f.page.locator('.live-player-name').allInnerTexts(), expected);
      assert.deepEqual(await cut(), { route: 0, panel: 0, text: [] }, `${language}: game`);
      assert.deepEqual(f.errors, []);
    } finally { await f.page.context().close(); }
  }
  for (const [width, height] of [[1024, 768], [1024, 420], [1280, 360]]) {
    const f = await openGame({ width, height });
    try {
      await f.finish();
      const reach = async locator => { await locator.scrollIntoViewIfNeeded(); const box = await locator.boundingBox(); assert.ok(box.y >= -1 && box.y + Math.min(box.height, 40) <= height + 1, `${width}x${height}: ${JSON.stringify(box)}`); };
      await reach(f.page.locator('.analysis-engine-line').last());
      await reach(f.page.locator('[data-live-game-player=self]'));
      await reach(f.page.locator('aside a[href="/settings"]'));
      await reach(f.page.locator('aside nav a').last());
      await f.result.getByRole('button', { name: play, exact: true }).click();
      await reach(f.panel.getByRole('button', { name: start, exact: true }));
      await reach(f.page.getByTestId('multiverse-variations'));
    } finally { await f.page.context().close(); }
  }
});

test('desktop: mate, draw and time results fit with the panel in place', { timeout: 60_000 }, async () => {
  for (const [sans, outcome, score] of [
    [['f3', 'e5', 'g4', 'Qh4#'], { reason: 'checkmate', winnerColor: 'b' }, '0 : 1'],
    [['e4', 'e5'], { reason: 'draw_agreement', endedBy: 'w' }, '½ : ½'],
    [['e4', 'e5'], { reason: 'timeout', endedBy: 'b' }, '1 : 0'],
  ]) {
    const f = await openGame({ width: 1280, height: 720, sans, outcome });
    try {
      await f.finish();
      const seen = await f.measure();
      assert.equal(await f.page.locator('.live-result-score').innerText(), score);
      assert.ok(seen.overflow.route <= 0 && seen.overflow.document <= 0);
      sameBox({ ...seen.self, y: seen.self.bottom }, { ...seen.self, y: seen.board.bottom }, outcome.reason);
      await f.shot(`end-${outcome.reason}`);
    } finally { await f.page.context().close(); }
  }
});

test('player panels: the side keeps its colour in both orientations, the light one is calm and readable', { timeout: 60_000 }, async () => {
  const luminance = rgb => { const [r, g, b] = rgb.match(/[\d.]+/g).map(Number).map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  for (const [width, height, limit] of [[1366, 768, .3], [390, 844, .36]]) for (const color of ['w', 'b']) {
    const f = await openGame({ width, height, color });
    try {
      const rows = await f.page.locator('[data-live-game-player]').evaluateAll(all => all.map(el => ({ side: el.dataset.side, height: el.offsetHeight, width: el.offsetWidth,
        background: getComputedStyle(el).backgroundColor, texts: [...el.querySelectorAll('.live-player-name,.live-player-rating')].map(text => getComputedStyle(text).color) })));
      assert.deepEqual(rows.map(row => row.side), color === 'w' ? ['b', 'w'] : ['w', 'b']);
      assert.ok(rows[0].height === rows[1].height && rows[0].width === rows[1].width, 'Equal panels');
      if (width >= 1024) assert.ok(rows[0].height >= 54 && rows[0].height <= 60, 'A little larger again on desktop (27.12.2026)');
      for (const row of rows) {
        const back = luminance(row.background);
        assert.ok(row.side === 'w' ? back > .2 && back < limit : back < .02, `${row.side}: ${back}`);
        for (const text of row.texts) { const ink = luminance(text); assert.ok((Math.max(back, ink) + .05) / (Math.min(back, ink) + .05) >= 4.5, `${row.side} ${text} on ${row.background}`); }
      }
    } finally { await f.page.context().close(); }
  }
});

test('desktop frames stand out about a tenth more, phone frames stay as they were', { timeout: 60_000 }, async () => {
  const contrast = ([r, g, b, a], back) => { const lum = c => { const [x, y, z] = c.map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * x + .7152 * y + .0722 * z; };
    return (lum([r, g, b].map((v, i) => v * a + back[i] * (1 - a))) + .05) / (lum(back) + .05); };
  for (const [width, height] of [[1366, 768], [390, 844]]) {
    const f = await openGame({ width, height });
    try {
      await f.finish();
      const read = selector => f.page.locator(selector).first().evaluate(el => { const c = getComputedStyle(el); return { color: c.borderTopColor.match(/[\d.]+/g).map(Number), width: c.borderTopWidth }; });
      const tab = await read('.live-analysis-tabs button');
      await f.act(f.result.getByRole('button', { name: play, exact: true }));
      const quiet = await read('.computer-v2-strength button[aria-pressed=false]');
      for (const [frame, old, back] of [[tab, [255, 255, 255, .10], [26, 26, 26]], [quiet, [214, 222, 231, .22], [35, 37, 40]]]) {
        const gain = contrast(frame.color, back) / contrast(old, back);
        assert.equal(frame.width, '1px');
        assert.ok(width < 768 ? Math.abs(gain - 1) < .005 : gain > 1.05 && gain < 1.16, `${width}: ${gain}`);
      }
    } finally { await f.page.context().close(); }
  }
});

test('phone: the start button of the computer game is whole in every language, and so is the result', { timeout: 180_000 }, async () => {
  const sans = ['e4', 'c5', 'Nf3', 'd6', 'Nc3', 'e6', 'd4', 'cxd4', 'Nxd4'];
  for (const [width, height, language] of [[393, 717, 'az'], [390, 711, 'az'], [393, 725, 'az'], [368, 676, 'ru'], [393, 717, 'de']]) {
    const f = await openGame({ width, height, language, sans, outcome: { reason: 'timeout', endedBy: 'b' } });
    try {
      const label = `${width}x${height} ${language}`;
      await f.finish();
      const ended = await f.measure(), result = await f.result.boundingBox();
      assert.ok(ended.opponent.y >= 0 && result.y + result.height <= ended.dock.y, `${label}: result`);
      const buttons = await f.result.getByRole('button').evaluateAll(all => all.map(el => ({ text: el.textContent, whole: el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight })));
      assert.ok(buttons.length === 3 && buttons.every(button => button.whole), `${label}: ${JSON.stringify(buttons)}`);
      await f.act(f.result.getByRole('button').nth(1));
      await f.panel.waitFor();
      const seen = await f.page.evaluate(() => {
        const block = document.querySelector('.live-postgame-practice');
        return { hidden: block.scrollHeight - block.clientHeight, end: block.getBoundingClientRect().bottom,
          button: document.querySelector('.live-postgame-practice .computer-v2-primary').getBoundingClientRect().bottom,
          legends: [...block.querySelectorAll('legend')].map(el => el.getClientRects().length), names: [...block.querySelectorAll('fieldset')].map(el => el.getAttribute('aria-label')) };
      });
      assert.ok(seen.hidden <= 0 && seen.button <= seen.end, `${label}: ${JSON.stringify(seen)}`);
      assert.ok(seen.legends.every(n => n === 0) && seen.names.every(Boolean), `${label}: ${JSON.stringify(seen)}`);
      await f.shot(`computer-${language}`);
      assert.deepEqual(f.errors, []);
    } finally { await f.page.context().close(); }
  }
});

test('a game without a first move: the time left for it, then cancelled without a score', { timeout: 90_000 }, async () => {
  for (const [width, height, color, language, waiting, title] of [[1366, 641, 'w', 'ru', /^Сделайте первый ход: \d+ с$/, 'Партия отменена'], [368, 676, 'b', 'ru', /^Ждём первый ход: \d+ с$/, 'Партия отменена'], [393, 717, 'w', 'az', /^İlk gedişinizi edin: \d+ san$/, 'Partiya ləğv edildi']]) {
    const f = await openGame({ width, height, color, language, sans: [], clock: { whiteTimeMs: 180_000, blackTimeMs: 180_000, clockDelayMs: 30_000 } });
    try {
      const place = f.phone ? f.page.locator('[data-live-moves]') : f.page.locator('.live-score-sheet-empty');
      await place.waitFor();
      assert.match((await place.innerText()).trim(), waiting);
      assert.ok(await place.evaluate(el => el.scrollWidth <= el.clientWidth + 1), `${language}: the text is whole`);
      assert.deepEqual(await f.page.locator('.live-player-clock').allInnerTexts(), ['3:00', '3:00']);
      await f.shot('first-move');
      await f.finish({ reason: 'aborted', result: null, winnerColor: null, endedBy: null });
      assert.equal(await f.result.locator('h2').innerText(), title);
      assert.equal(await f.result.locator('.live-result-score').count(), 0);
      assert.equal(await f.result.locator('.live-result-text p').count(), 1);
      if (f.phone) { const box = await f.result.boundingBox(); assert.ok(box.y + box.height <= (await f.measure()).dock.y); }
      await f.shot('cancelled');
      assert.deepEqual(f.errors, []);
    } finally { await f.page.context().close(); }
  }
});

test('desktop Analysis: every tab name and the score stay inside their frames in six languages', { timeout: 200_000 }, async () => {
  for (const language of ['de', 'en', 'az', 'tr', 'ua', 'ru']) {
    const f = await openGame({ width: 1440, height: 800, language });
    try {
      await f.page.goto(`${base}game`, { waitUntil: 'domcontentloaded' });
      await f.page.locator('.desktop-analysis-workspace-tabs button').first().waitFor();
      await f.page.evaluate(() => document.fonts.ready);
      for (const width of [1024, 1280, 1366, 1440, 1920]) {
        await f.page.setViewportSize({ width, height: 800 });
        await f.page.waitForTimeout(1200); // the score keeps its one-second transition
        const outside = await f.page.evaluate(() => [...document.querySelectorAll('.desktop-analysis-workspace-tabs button, [data-evaluation-score]')].filter(el => el.getClientRects().length).flatMap(el => {
          const range = document.createRange(); range.selectNodeContents(el);
          const text = range.getBoundingClientRect(), frame = (el.matches('button') ? el : el.closest('.desktop-analysis-evaluation')).getBoundingClientRect();
          return text.left < frame.left || text.right > frame.right ? [`${el.textContent} ${text.width.toFixed(1)} in ${frame.width.toFixed(1)}`] : [];
        }));
        assert.deepEqual(outside, [], `${language} ${width}px`);
        const rail = await f.page.evaluate(() => {
          const box = el => el.getBoundingClientRect();
          const aside = document.querySelector('#root aside[data-site-sidebar]'), frame = box(aside);
          const brand = aside.querySelector('[aria-label="Chessaz.de"]');
          const visible = el => box(el).width > 0 && box(el).height > 0;
          const fits = el => box(el).left >= frame.left && box(el).right <= frame.right;
          const flags = aside.querySelector('[role="img"][aria-label="Germany • Azerbaijan"]');
          const labels = [...aside.querySelectorAll('a.site-nav-link .site-nav-label')].filter(visible).map(label => {
            const range = document.createRange(); range.selectNodeContents(label);
            const text = range.getBoundingClientRect(), row = box(label.closest('a.site-nav-link'));
            return {text:label.textContent, fits:text.left >= row.left && text.right <= row.right - 10};
          });
          return {width:frame.width, brandFits:[...brand.children].filter(visible).every(fits), flagsVisible:visible(flags), flagsFit:!visible(flags)||fits(flags), labels};
        });
        assert.equal(rail.width, width >= 1280 ? 224 : 5 * await f.page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize)));
        assert.ok(rail.brandFits && rail.flagsFit && rail.flagsVisible === (width >= 1280), JSON.stringify(rail));
        assert.ok(width >= 1280 ? rail.labels.length > 0 && rail.labels.every(l => l.fits) : rail.labels.length === 0, JSON.stringify(rail));
        const opening = await f.page.evaluate(() => {
          const tabs = [...document.querySelectorAll('.desktop-analysis-workspace-tabs > button')];
          const entry = document.querySelector('.desktop-analysis-tree-entry > button');
          const map = tabs[1], games = tabs[2];
          const rect = el => el.getBoundingClientRect();
          const name = document.querySelector('.desktop-analysis-stockfish .analysis-stockfish-name');
          const indicator = document.querySelector('.desktop-analysis-stockfish .analysis-engine-indicator');
          const text = entry.querySelector('span');
          return {
            tabs: tabs.map(tab => tab.dataset.analysisTab),
            leftError: Math.abs(rect(entry).left - rect(map).left),
            rightError: Math.abs(rect(entry).right - rect(games).right),
            dockError: Math.abs(rect(entry).top - rect(map.parentElement).bottom),
            sameMetal: getComputedStyle(entry).backgroundImage === getComputedStyle(map).backgroundImage,
            textFits: rect(text).left >= rect(entry).left && rect(text).right <= rect(entry).right,
            engineGap: rect(name).left - rect(indicator).right,
            engineSeparate: rect(name).top > rect(entry).bottom
          };
        });
        assert.deepEqual(opening.tabs, ['analysis','map','games','multiverse']);
        assert.ok(opening.leftError <= 1 && opening.rightError <= 1 && opening.dockError <= 2, JSON.stringify(opening));
        assert.ok(opening.sameMetal && opening.textFits && opening.engineSeparate, JSON.stringify(opening));
        assert.ok(opening.engineGap >= 0 && opening.engineGap <= 3, JSON.stringify(opening));
      }
      if (language === 'ru') {
        const tree = f.page.locator('.desktop-analysis-tree-entry > button');
        await tree.click();
        await f.page.locator('#analysis-opening-tree').waitFor();
        await f.page.locator('[data-analysis-tab="analysis"]').click();
        await f.page.locator('.desktop-analysis-stockfish .analysis-stockfish-name').waitFor();
        assert.equal(await tree.getAttribute('aria-expanded'), 'false');
        await f.page.locator('[data-analysis-tab="multiverse"]').click();
        await f.page.getByTestId('multiverse-play').waitFor();
        await f.page.locator('[data-analysis-tab="analysis"]').click();
        await f.page.locator('.desktop-analysis-stockfish .analysis-stockfish-name').waitFor();
        await f.page.setViewportSize({width:390,height:844});
        await tree.waitFor({state:'detached'});
      }
    } finally { await f.page.context().close(); }
  }
});
