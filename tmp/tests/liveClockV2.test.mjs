import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
  let legacy = { white: 600, black: 600 };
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
    setGame(next) { game = next; }, setGameOverMessage(value) { ended = value !== null; },
    setTimeLeft(value) { legacy = typeof value === 'function' ? value(legacy) : value; },
  });
  const legacyTimer = source.text.match(/\/\/ Authoritative server clock countdown\s*(useEffect\([\s\S]*?\}, \[isLiveMultiplayer, liveClockV2, game\]\);)/)?.[1];
  assert.ok(legacyTimer);
  const functions = ['remainingLiveClock', 'formatLiveClock', 'useLiveClock', 'onStart', 'onUpdate', 'onGameOver', 'onReconnectSuccess'];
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

test('flag OFF: preserves rounded seconds, interval decrement and result behavior', () => {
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
  assert.deepEqual(f.legacy(), { white: 59, black: 54 });
  assert.deepEqual(f.metrics(), { installs: 0, clears: 0, frames: 0, legacy: 0 });
});
