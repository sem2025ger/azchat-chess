import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../server/node_modules/playwright/index.mjs';
import { build, preview } from 'vite';
import { verifyActiveClockMilliseconds, verifyGameResult, verifyLivePlayerRows } from './gameResult.browser.mjs';
import vm from 'node:vm';
import ts from 'typescript';
import { Chess } from 'chess.js';
import { decodeLiveSnapshot } from '../src/utils/liveGameRecovery.ts';

const source = ts.createSourceFile('GameScreen.tsx', readFileSync(new URL('../src/screens/GameScreen.tsx', import.meta.url), 'utf8'),
  ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
function extract(name) {
  let found;
  function walk(node) {
    if (ts.isFunctionDeclaration(node) && node.name?.getText(source) === name) found = node.getText(source);
    if (ts.isVariableDeclaration(node) && node.name.getText(source) === name) found = 'const ' + node.getText(source);
    ts.forEachChild(node, walk);
  }
  walk(source);
  assert.ok(found, name);
  return found;
}

function clockFixture(flag) {
  let now = 0, id = 0, cursor = 0, game = new Chess(), ended = false, installs = 0, clears = 0, ms1000 = [];
  const hooks = [], frames = new Map(), visibility = new Map(), pending = [];
  let legacy = { white: 600, black: 600 }, atResult = null;
  const same = (a, b) => a && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const noop = () => {};
  const context = vm.createContext({
    performance: { now: () => now },
    window: {
      requestAnimationFrame(fn) { frames.set(++id, fn); return id; },
      cancelAnimationFrame(key) { frames.delete(key); },
    },
    document: {
      addEventListener(name, fn) { visibility.set(name, fn); installs++; },
      removeEventListener(name, fn) { assert.equal(visibility.get(name), fn); visibility.delete(name); clears++; },
    },
    useRef(initial) { return hooks[cursor++] ??= { current: initial }; },
    useState(initial) {
      const state = hooks[cursor++] ??= { value: initial };
      return [state.value, value => { state.value = typeof value === 'function' ? value(state.value) : value; }];
    },
    useCallback(fn, deps) {
      const idx = cursor++;
      if (!same(hooks[idx]?.deps, deps)) hooks[idx] = { fn, deps };
      return hooks[idx].fn;
    },
    useEffect(effect, deps) {
      const idx = cursor++;
      if (!same(hooks[idx]?.deps, deps)) pending.push(() => {
        hooks[idx]?.cleanup?.();
        hooks[idx] = { deps, cleanup: effect() };
      });
    },
    setInterval(fn, ms) { assert.equal(ms, 1000); ms1000.push(fn); return fn; },
    clearInterval(fn) { ms1000 = ms1000.filter(item => item !== fn); },
    roomId: 'clock-qa', liveClockV2: flag, isCurrentRoomEvent: () => true,
    locallyPlayedFenRef: { current: null }, lastConfirmedFenRef: { current: null },
    soundThemeRef: { current: 'Muted / Off' }, confirmedEndedRoomRef: { current: null },
    timeoutManagerRef: { current: { clear: noop } },
    playerColorRef: { current: 'w' },
    mapGameOverReasonRef: { current: data => data?.reason ?? 'game_over' },
    decodeLiveSnapshot, playChessSound: noop, setMoveRejectMessage: noop, setPositionHistory: noop,
    setViewMoveIndex: noop, setMoveHistory: noop, setDrawOfferBy: noop, setGameActionMessage: noop,
    setDisconnectNotice: noop, setActiveTab: noop, readPlayerIds: noop, setSyncedRoom: noop,
    setGame(next) { game = next; }, setFinalResult() {}, setGameOverMessage(value) { ended = value !== null; if (ended) atResult = flag ? { ...hooks[1].value } : { ...legacy }; },
    setTimeLeft(value) { legacy = typeof value === 'function' ? value(legacy) : value; },
  });
  const legacyTimer = source.text.match(/\/\/ Authoritative server clock countdown\s*(useEffect\([\s\S]*?\}, \[isLiveMultiplayer, liveClockV2, game, roomId\]\);)/)?.[1];
  assert.ok(legacyTimer);
  const functions = ['finalLiveClocks', 'clockMillis', 'flaggedSide', 'remainingLiveClock', 'formatLiveClock', 'firstMoveSeconds', 'useLiveClock', 'onStart', 'onUpdate', 'applyFinalClocks', 'onGameOver', 'onReconnectSuccess'];
  const js = ts.transpileModule(functions.map(extract).join('\n') + '\n' +
    'const render = (game, isLiveMultiplayer) => {const result = useLiveClock(liveClockV2, isLiveMultiplayer, roomId); ' +
    'receiveClock = result.receive; ' + legacyTimer + 'return result.display;};', {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  context.receiveClock = noop;
  const compiled = new vm.Script(js);
  compiled.runInContext(context);
  const render = vm.runInContext('render', context);
  const call = (name, data) => vm.runInContext(name, context)(data);
  function paint() {
    cursor = 0;
    const value = render(game, !ended);
    for (const effect of pending.splice(0)) effect();
    return value;
  }
  function frame(at) {
    now = at;
    for (const [key, fn] of [...frames]) { frames.delete(key); fn(at); }
    return paint();
  }
  paint();
  return {
    paint, frame, call,
    advanceWithoutPaint(time) { now = time; },
    foreground() { visibility.get('visibilitychange')?.(); return paint(); },
    atResult: () => atResult,
    legacy: () => ({ ...legacy }),
    legacyTick: () => { for (const tick of ms1000) tick(); },
    metrics: () => ({ installs, clears, frames: frames.size, legacy: ms1000.length }),
  };
}

const startFen = new Chess().fen();
const snapshot = (chess, extra) => ({
  roomId: 'clock-qa', fen: chess.fen(), history: chess.history(), initialFen: startFen,
  status: 'active', ...extra,
});
const asMs = text => {
  const [m, s] = text.split(':').map(Number);
  return Math.round((m * 60 + s) * 1000);
};

test('flag ON: live GameScreen clock stays within 150 ms over 20 board updates; one animation loop', () => {
  const f = clockFixture(true), chess = new Chess(), reference = { white: 9400, black: 9600 };
  f.call('onStart', { whiteTime: 10, blackTime: 10, whiteTimeMs: reference.white, blackTimeMs: reference.black });
  const initialLoop = f.metrics();
  let largestError = 0;
  // Real chess positions prevent repeated identity or same-side updates concealing timer restarts.
  for (let i = 1; i <= 20; i++) {
    reference[chess.turn() === 'w' ? 'white' : 'black'] -= 300;
    chess.move(chess.moves()[0]);
    const plyAt = i * 300;
    f.advanceWithoutPaint(plyAt);
    f.call('onUpdate', snapshot(chess, {
      whiteTime: Math.ceil(reference.white / 1000), blackTime: Math.ceil(reference.black / 1000),
      whiteTimeMs: reference.white, blackTimeMs: reference.black,
    }));
    f.paint();
    for (let elapsed = 16; elapsed < 300; elapsed += 16) {
      const time = f.frame(plyAt + elapsed);
      const active = chess.turn() === 'w' ? 'white' : 'black';
      const other = active === 'white' ? 'black' : 'white';
      largestError = Math.max(largestError, Math.abs(reference[active] - elapsed - asMs(time[active])),
        Math.abs(reference[other] - asMs(time[other])));
    }
    assert.deepEqual(f.metrics(), initialLoop, 'board updates must not replace the clock loop');
  }
  assert.equal(initialLoop.installs, 1);
  assert.equal(initialLoop.legacy, 0);
  assert.ok(largestError < 150, `max display error ${largestError} ms`);
});

test('flag ON: foreground immediately catches up; timeout stops both clocks and zeros the loser', () => {
  const f = clockFixture(true), chess = new Chess();
  chess.move('e4');
  f.call('onReconnectSuccess', snapshot(chess, { whiteTime: 56, blackTime: 9, whiteTimeMs: 55_901, blackTimeMs: 8_700 }));
  assert.equal(f.paint().white, '0:55', 'whole seconds above 10 floor, not ceil');
  assert.equal(f.paint().black, '0:08.7');
  f.advanceWithoutPaint(3160);
  assert.equal(f.paint().black, '0:08.7', 'frames held in background');
  assert.equal(f.foreground().black, '0:05.5', 'visibility event corrects the display before the next frame');
  f.call('onGameOver', { reason: 'timeout', endedBy: 'b', whiteTimeMs: 55_901, blackTimeMs: 2_000 });
  assert.equal(f.paint().black, '0:00');
  assert.equal(f.frame(61_000).white, '0:55');
  assert.deepEqual(f.metrics(), { installs: 1, clears: 1, frames: 0, legacy: 0 });
});

test('flag ON: legacy seconds fallback, including saved games and terminal snapshot without a notification', () => {
  const f = clockFixture(true), chess = new Chess();
  f.call('onReconnectSuccess', snapshot(chess, { whiteTime: 60, blackTime: 55 }));
  assert.equal(f.frame(1500).white, '0:58');
  f.call('onReconnectSuccess', snapshot(chess, { status: 'ended', outcome: { reason: 'resignation', endedBy: 'w' }, whiteTime: 0, blackTime: 0 }));
  assert.equal(f.paint().white, '0:00');
  f.call('onGameOver', { reason: 'resignation', endedBy: 'w' });
  assert.equal(f.frame(99_000).black, '0:00');
  assert.equal(f.metrics().frames, 0);
  const live = clockFixture(true);
  live.call('onUpdate', snapshot(chess, { status: 'ended', outcome: { reason: 'timeout', endedBy: 'w' },
    whiteTimeMs: 372, blackTimeMs: 3121 }));
  assert.equal(live.paint().white, '0:00');
  assert.equal(live.frame(99_000).black, '0:03.1');
});

test('flag OFF: preserves live legacy countdown but applies final clock values', () => {
  const f = clockFixture(false), chess = new Chess();
  f.call('onStart', { whiteTime: 60, blackTime: 55, whiteTimeMs: 59_356, blackTimeMs: 54_987 });
  assert.deepEqual(f.legacy(), { white: 60, black: 55 });
  f.legacyTick();
  assert.deepEqual(f.legacy(), { white: 59, black: 55 });
  chess.move('e4');
  f.call('onUpdate', snapshot(chess, { whiteTime: 59, blackTime: 55, whiteTimeMs: 58_871, blackTimeMs: 54_500 }));
  f.paint();
  f.legacyTick();
  assert.deepEqual(f.legacy(), { white: 59, black: 54 });
  f.call('onGameOver', { reason: 'timeout', endedBy: 'b', whiteTimeMs: 58_871, blackTimeMs: 0 });
  assert.equal(f.paint(), null);
  assert.deepEqual(f.legacy(), { white: 59, black: 0 });
  assert.deepEqual(f.metrics(), { installs: 0, clears: 0, frames: 0, legacy: 0 });
});

for (const flag of [false, true]) {
  for (const event of ['onGameOver', 'onUpdate', 'onReconnectSuccess']) {
    test(`flag ${flag}: ${event} applies exact white 0:00 before requesting a timeout dialog`, () => {
      const f = clockFixture(flag), chess = new Chess();
      f.call('onStart', { whiteTime: 2, blackTime: 28, whiteTimeMs: 2000, blackTimeMs: 27501 });
      const outcome = { reason: 'timeout', winnerColor: 'b' };
      const clocks = { whiteTimeMs: 0, whiteTime: 2, blackTime: 28 };
      f.call(event, event === 'onGameOver'
        ? { ...outcome, ...clocks }
        : snapshot(chess, { status: 'ended', outcome, ...clocks }));
      assert.equal(f.atResult().white, flag ? '0:00' : 0);
      assert.equal(f.atResult().black, flag ? '0:28' : 28);
      f.legacyTick(); // An already-scheduled legacy tick must not overwrite final values.
      assert.equal(flag ? f.frame(2100).white : f.legacy().white, flag ? '0:00' : 0);
      f.call('onGameOver', outcome); // Old reason-only notifications leave the other clock unchanged.
      assert.equal(flag ? f.paint().black : f.legacy().black, flag ? '0:28' : 28);
    });
  }
}

function launchClockBrowser() {
  const executablePath = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
  return chromium.launch({executablePath, args:['--no-sandbox','--disable-gpu']});
}

async function withClockPreview(clockV2, verify) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const outDir = await mkdtemp(join(tmpdir(), 'chessaz-timeout-'));
  let server;
  try {
    await build({root, logLevel:'error', define:{
      'import.meta.env.VITE_LIVE_CLOCK_V2': JSON.stringify(String(clockV2)),
      'import.meta.env.VITE_MAINTENANCE_MODE': JSON.stringify('false'),
      'import.meta.env.VITE_SERVER_URL': JSON.stringify('http://127.0.0.1:6129'),
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://fixture.supabase.co'),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('fixture-only'),
    }, build:{outDir}});
    server = await preview({root, build:{outDir}, preview:{host:'127.0.0.1', port:0}});
    await verify(server.resolvedUrls.local[0]);
  } finally {
    await server?.close();
    await rm(outDir, {recursive:true, force:true});
  }
}

test('mobile timeout paints 0:00 with the result on both clock modes; 3 widths × 6 locales', {timeout: 180_000}, async () => {
  const browser = await launchClockBrowser();
  try {
    for (const clockV2 of [false, true]) {
      await withClockPreview(clockV2, base => verifyGameResult(browser, base, {timeoutMatrix:true, clockV2}));
    }
  } finally { await browser.close(); }
});

test('flag ON: active LiveGameView renders server milliseconds for both player colors at 390x844', {timeout: 90_000}, async () => {
  const browser = await launchClockBrowser();
  try {
    await withClockPreview(true, async base => {
      await verifyActiveClockMilliseconds(browser, base);
      await verifyLivePlayerRows(browser, base);
    });
  } finally { await browser.close(); }
});

test('flag ON: before the first move the clock stands for the time the server gives, then runs', () => {
  const f = clockFixture(true), chess = new Chess();
  f.call('onStart', { whiteTime: 60, blackTime: 60, whiteTimeMs: 60_000, blackTimeMs: 60_000, clockDelayMs: 30_000 });
  assert.equal(f.frame(100).firstMove, 30);
  assert.equal(f.frame(29_900).white, '1:00');
  assert.equal(f.frame(29_900).firstMove, 1);
  // On a tournament board White's own time runs then.
  assert.equal(f.frame(35_100).white, '0:54');
  assert.equal(f.frame(35_100).firstMove, null);
  const quick = clockFixture(true);
  quick.call('onStart', { whiteTimeMs: 60_000, blackTimeMs: 60_000, clockDelayMs: 30_000 });
  quick.advanceWithoutPaint(10_000);
  chess.move('e4');
  quick.call('onUpdate', snapshot(chess, { whiteTimeMs: 60_000, blackTimeMs: 60_000 }));
  const after = quick.frame(12_100);
  assert.equal(after.white, '1:00', 'The first move costs no time');
  assert.equal(after.black, '0:57', 'Black runs from the first move');
  assert.equal(after.firstMove, null);
});
