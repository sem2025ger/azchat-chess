import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from '../../server/node_modules/playwright/index.mjs';
import { Chess } from 'chess.js';
import { build, preview } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const roomId = 'live-move-guard-fixture';
const profiles = [
  { id: '11111111-1111-4111-8111-111111111111', username: 'QA White' },
  { id: '22222222-2222-4222-8222-222222222222', username: 'QA Black' },
];
const playerIds = { w: profiles[0].id, b: profiles[1].id };
const fixtureOrigin = 'https://live-move-fixture.supabase.co';
const socketOrigin = 'http://127.0.0.1:6129';

async function poll(check, description, timeout = 8_000) {
  const end = Date.now() + timeout;
  do {
    if (await check()) return;
    await delay(25);
  } while (Date.now() < end);
  throw new Error(description);
}

// The two tabs play a shared room with independent browser contexts/auth stores.
// Only Engine.IO, auth and the authoritative server are faked; the actual
// React board, pointer handling, Socket.IO client/reconnection and app state run.
async function roomFixture(browser, base) {
  const chess = new Chess(), sockets = new Map(), emitted = [], accepted = [], errors = [];
  const controls = { w: { offline: false, hold: false, recoveries: 0 }, b: { offline: false, hold: false, recoveries: 0 } };
  const clients = [];
  const snapshot = color => ({
    roomId, color, playerIds, status: 'active', fen: chess.fen(), history: chess.history(),
    initialFen: new Chess().fen(), whiteTime: 270, blackTime: 260,
  });
  const send = (color, name, data = snapshot(color)) => sockets.get(color)?.send('42' + JSON.stringify([name, data]));

  async function addPlayer(color, profile) {
    const context = await browser.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block', reducedMotion: 'reduce' });
    clients.push(context);
    const page = await context.newPage();
    page.setDefaultTimeout(8_000);
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(({ profile }) => {
      localStorage.setItem('app-language', 'en');
      localStorage.setItem('chess_confirmMobileMoves', 'false');
      localStorage.setItem('sb-live-move-fixture-auth-token', JSON.stringify({
        access_token: `test-${profile.id}`, refresh_token: 'fixture-only',
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: profile.id, user_metadata: { username: profile.username } },
      }));
    }, { profile });
    await page.routeWebSocket('**/*', ws => ws.close({ code: 1008 }));
    await page.routeWebSocket(/127\.0\.0\.1:6129\/socket\.io\//, ws => {
      const control = controls[color];
      const greet = () => {
        sockets.set(color, ws);
        ws.send('0' + JSON.stringify({ sid: `fixture-engine-${color}`, upgrades: [], pingInterval: 25000, pingTimeout: 20000, maxPayload: 1000000 }));
      };
      ws.onClose(() => {
        if (sockets.get(color) === ws) sockets.delete(color);
        if (control.greet === greet) delete control.greet;
      });
      ws.onMessage(frame => {
        if (typeof frame !== 'string') return;
        if (frame.startsWith('40')) {
          ws.send('40' + JSON.stringify({ sid: `fixture-player-${color}` }));
          return;
        }
        if (!frame.startsWith('42')) return;
        const [event, data] = JSON.parse(frame.slice(2));
        if (event === 'reconnect_game') {
          control.recoveries++;
          if (!control.hold) send(color, 'reconnect_success');
        } else if (event === 'make_move') {
          emitted.push({ color, ...data });
          try {
            assert.equal(data.roomId, roomId);
            assert.equal(chess.turn(), color, 'synthetic authoritative turn');
            const move = chess.move(data.move);
            accepted.push(move.san);
            for (const recipient of ['w', 'b']) send(recipient, 'update_board');
          } catch (error) {
            errors.push(error.message);
            send(color, 'move_rejected', { roomId, reason: 'illegal_move', ...snapshot(color) });
          }
        }
      });
      // A retry can open a WebSocket at any point in the simulated outage.
      // Delay its Engine.IO greeting rather than repeatedly failing handshakes
      // and letting Socket.IO's randomized backoff control the test.
      if (control.offline) control.greet = greet;
      else greet();
    });
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === fixtureOrigin) {
        const id = url.searchParams.get('id')?.match(/^eq\.(.+)$/)?.[1];
        return route.fulfill({ json: id ? profiles.find(p => p.id === id) ?? null : profiles,
          headers: { 'access-control-allow-origin': '*' } });
      }
      return url.origin === new URL(base).origin ? route.continue() : route.abort();
    });
    await page.goto(`${base}play?roomId=${roomId}&color=${color}`, { waitUntil: 'domcontentloaded' });
    const opponent = profiles.find(p => p !== profile);
    await page.getByText(opponent.username, { exact: true }).first().waitFor();
    await poll(() => controls[color].recoveries > 0, 'initial socket snapshot was not requested');
    return page;
  }
  try {
    const [white, black] = await Promise.all([addPlayer('w', profiles[0]), addPlayer('b', profiles[1])]);
    return { white, black, controls, sockets, send, accepted, emitted, errors, close: () => Promise.all(clients.map(context => context.close())) };
  } catch (error) {
    await Promise.all(clients.map(context => context.close()));
    throw error;
  }
}

const board = page => page.locator('.live-game-chessboard');
const tile = (page, square) => board(page).locator(`[data-square="${square}"]:not([data-piece-square])`);
const piece = (page, square) => board(page).locator(`[data-piece-square="${square}"]`);
const reason = (page, code) => page.locator(`[role="status"][data-live-move-guard="${code}"]`);
const legalDot = (page, square) => tile(page, square).locator(':scope > div.z-20');
const selected = (page, square) => tile(page, square).locator(':scope > div.border-2');
const tap = async (page, square) => {
  // Tap the real touch coordinates rather than dispatching a synthetic click.
  const rect = await tile(page, square).boundingBox();
  assert.ok(rect, `board tile ${square} is unavailable`);
  await page.touchscreen.tap(rect.x + rect.width / 2, rect.y + rect.height / 2);
};
const move = async (page, from, to) => { await tap(page, from); await tap(page, to); };
const position = page => board(page).locator('[data-piece-square]').evaluateAll(nodes =>
  nodes.map(node => [node.dataset.pieceSquare, node.querySelector('img')?.getAttribute('alt')]).sort());

async function runCase(browser, base, on) {
  const room = await roomFixture(browser, base);
  const { white, black, controls, sockets, send, accepted, emitted, errors } = room;
  const counts = (n, diagnostic) => {
    assert.equal(emitted.length, n, diagnostic);
    assert.equal(accepted.length, n, 'authority must accept exactly the emitted legal moves');
  };
  try {
    await tap(white, 'e2');
    await selected(white, 'e2').waitFor();
    await legalDot(white, 'e4').waitFor();
    await tap(white, 'e4');
    await piece(black, 'e4').waitFor(); // Must arrive via shared socket snapshot.
    await piece(white, 'e4').waitFor();
    counts(1, 'one legal White tap sequence emits exactly once');
    assert.equal(await selected(white, 'e2').count(), 0);
    assert.equal(await legalDot(white, 'e4').count(), 0);

    const afterE4 = await position(white);
    await move(white, 'g1', 'f3');
    if (on) await reason(white, 'not_your_turn').waitFor();
    assert.deepEqual(await position(white), afterE4);
    counts(1, 'White cannot send another move on Black’s turn');

    await move(black, 'e7', 'e5');
    await piece(white, 'e5').waitFor();
    counts(2, 'one legal Black tap sequence emits exactly once');
    assert.deepEqual(await position(white), await position(black));

    const recoveriesBefore = controls.w.recoveries;
    await tap(white, 'g1');
    await selected(white, 'g1').waitFor();
    controls.w.offline = true;
    controls.w.hold = true;
    await sockets.get('w').close({ code: 1001 });
    await delay(1000);
    await tap(white, 'f3');
    if (on) {
      await reason(white, 'offline').waitFor();
      await selected(white, 'g1').waitFor();
      await legalDot(white, 'f3').waitFor();
    } else {
      assert.equal(await selected(white, 'g1').count(), 0, 'flag OFF clears the interrupted selection');
      assert.equal(await legalDot(white, 'f3').count(), 0, 'flag OFF clears the interrupted hint');
      assert.equal(await white.locator('[data-live-move-guard]').count(), 0, 'flag OFF shows no guard notice');
    }
    counts(2, 'destination tapped offline cannot emit');
    assert.equal(await piece(white, 'f3').count(), 0);
    assert.equal(await piece(white, 'g1').count(), 1);
    controls.w.offline = false;
    controls.w.greet?.();
    delete controls.w.greet;
    await poll(() => controls.w.recoveries > recoveriesBefore, 'socket did not reconnect');
    if (on) {
      await tap(white, 'f3');
      await reason(white, 'syncing').waitFor();
      await selected(white, 'g1').waitFor();
      await legalDot(white, 'f3').waitFor();
    } else await move(white, 'g1', 'f3');
    counts(2, 'transport connected without authoritative recovery cannot emit');
    send('w', 'reconnect_success');
    // Wait for React to consume the authoritative snapshot before checking
    // that no move sent while disconnected has been replayed automatically.
    await white.waitForFunction(() => !document.querySelector('[data-live-move-guard]'));
    counts(2, 'recovery does not buffer or replay the selected move');
    assert.equal(await piece(white, 'f3').count(), 0);
    if (await selected(white, 'g1').count()) await tap(white, 'g1');

    const beforeHistory = await position(white);
    await move(white, 'g1', 'g3');
    // A locally invalid square is still handled by the board (not dispatched
    // to the final validator); the guard preserves the existing UX here.
    assert.equal(await selected(white, 'g1').count(), 0);
    assert.equal(await legalDot(white, 'f3').count(), 0);
    counts(2, 'illegal destination cannot emit');
    assert.deepEqual(await position(white), beforeHistory);

    await white.getByRole('button', { name: 'First position', exact: true }).tap();
    await piece(white, 'e2').waitFor();
    await tap(white, 'g1');
    if (on) {
      await selected(white, 'g1').waitFor();
      await legalDot(white, 'f3').waitFor();
      assert.equal(await legalDot(white, 'e2').count(), 0, 'e2 is occupied in the historical position');
    }
    await tap(white, 'f3');
    if (on) {
      await reason(white, 'viewing_history').waitFor();
      await piece(white, 'e4').waitFor();
      await selected(white, 'g1').waitFor();
      await legalDot(white, 'f3').waitFor();
      await legalDot(white, 'e2').waitFor(); // Recomputed from live, not copied from history.
    } else {
      await white.locator('[data-live-game-navigation]').getByRole('button', { name: 'Final position', exact: true }).first().tap();
      await tap(white, 'g1');
    }
    counts(2, 'a legal-looking history gesture never emits into the live game');
    await piece(white, 'e4').waitFor();
    assert.deepEqual(await position(white), beforeHistory);

    await selected(white, 'g1').waitFor();
    await legalDot(white, 'f3').waitFor();
    await tap(white, 'f3');
    await tap(white, 'f3'); // Deliberate duplicate target gesture.
    await piece(black, 'f3').waitFor();
    counts(3, 'fresh legal retry emits exactly once');
    assert.deepEqual(accepted, ['e4', 'e5', 'Nf3']);
    assert.deepEqual(await position(white), await position(black));

    // Reproduce the reported f3 → d4 taps against a confirmed legal position.
    await move(black, 'b8', 'c6');
    await piece(white, 'c6').waitFor();
    await tap(white, 'f3');
    await selected(white, 'f3').waitFor();
    await legalDot(white, 'd4').waitFor();
    await tap(white, 'd4');
    await piece(black, 'd4').waitFor();
    counts(5, 'f3 → d4 sends exactly one legal move');
    assert.deepEqual(accepted, ['e4', 'e5', 'Nf3', 'Nc6', 'Nd4']);
    assert.deepEqual(await position(white), await position(black));

    if (!on) assert.equal(await white.locator('[data-live-move-guard]').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await room.close(); }
}

test('live move guard preserves normal play and blocks stale Pixel 7 tap gestures', { timeout: 180_000 }, async () => {
  const executablePath = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
  const browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--disable-gpu'], timeout: 12_000 });
  try {
    for (const on of [false, true]) {
      const outDir = await mkdtemp(join(tmpdir(), 'chessaz-live-guard-'));
      let server;
      try {
        await build({ root, logLevel: 'error', define: {
          'import.meta.env.VITE_LIVE_MOVE_GUARD': JSON.stringify(String(on)),
          'import.meta.env.VITE_MAINTENANCE_MODE': JSON.stringify('false'),
          'import.meta.env.VITE_SERVER_URL': JSON.stringify(socketOrigin),
          'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(fixtureOrigin),
          'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('fixture-only'),
        }, build: { outDir } });
        server = await preview({ root, build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
        await runCase(browser, server.resolvedUrls.local[0], on);
        console.log(`PASS Pixel 7 ×2 flag ${on ? 'ON' : 'OFF'}: legal play, offline/sync/replay, fresh retry without duplicate`);
      } finally {
        await server?.close();
        await rm(outDir, { recursive: true, force: true });
      }
    }
  } finally { await browser.close(); }
});
