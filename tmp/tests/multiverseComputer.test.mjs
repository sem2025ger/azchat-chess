import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { Chess } from 'chess.js';
import { MultiverseComputerSession } from '../src/utils/multiverseComputer.ts';
import { StockfishEngine } from '../src/utils/StockfishEngine.ts';

const standardFen = new Chess().fen();
const asset = '/stockfish-19-lite-single.js';
const min = 1320;
const max = 3190;

function harness(t) {
  const previous = globalThis.Worker;
  const workers = [];
  const sessions = [];
  class WorkerStub {
    commands = [];
    closed = false;
    constructor(url) { this.url = url; workers.push(this); }
    postMessage(command) { this.commands.push(command); }
    emit(data) { this.onmessage?.({ data }); }
    terminate() { this.closed = true; }
    ready({ elo = true, limiter = true, range = { min, max } } = {}) {
      if (elo) this.emit(`option name UCI_Elo type spin default ${range.min} min ${range.min} max ${range.max}`);
      if (limiter) this.emit('option name UCI_LimitStrength type check default false');
      this.emit('uciok');
      this.emit('readyok');
    }
  }
  globalThis.Worker = WorkerStub;
  t.after(() => {
    sessions.forEach(session => session.stop());
    if (previous === undefined) delete globalThis.Worker;
    else globalThis.Worker = previous;
  });
  function start(elo, { human = 'w', fen = standardFen, depth = 11, legacyTiming } = {}) {
    const ratings = [], states = [], branches = [];
    let failures = 0;
    const session = new MultiverseComputerSession(fen, human, depth, branch => branches.push(branch),
      () => failures++, elo === undefined ? undefined : {
        elo, legacyTiming, onRating: (elo, range) => ratings.push({ elo, ...range }), onThinking: value => states.push(value),
      });
    sessions.push(session);
    return { session, ratings, states, branches, failures: () => failures };
  }
  return { workers, start };
}

test('legacy practice and ordinary analysis never negotiate rated mode; the separate practice worker does', t => {
  const { workers, start } = harness(t);
  const analysis = new StockfishEngine();
  t.after(() => analysis.destroy());
  workers[0].ready();
  analysis.analyze(standardFen, 18, 3);

  const legacy = start(undefined);
  workers[1].ready();
  assert.equal(legacy.session.move('e2e4'), true);
  assert.deepEqual(workers[0].commands, [
    'uci', 'setoption name MultiPV value 3', 'isready', `position fen ${standardFen}`, 'go depth 18',
  ]);
  assert.equal(workers[1].commands.at(-1), 'go depth 11');
  assert.equal(workers[1].commands.some(command => command.includes('UCI_Elo') || command.includes('LimitStrength')), false);
  assert.equal(legacy.session.canTakeback(), false);

  const rated = start(1700);
  assert.deepEqual(workers[2].commands, ['uci']);
  assert.equal(workers.every(worker => worker.url === asset), true);
  assert.equal(rated.session.isComputerThinking(), true);
  assert.equal(rated.session.move('e2e4'), false);
  workers[2].ready();
  assert.equal(rated.session.move('e2e4'), true);
  assert.deepEqual(rated.states, [true, false, true]);
  assert.deepEqual(workers[2].commands.slice(1, 5), [
    'setoption name MultiPV value 1', 'setoption name UCI_LimitStrength value true', 'setoption name UCI_Elo value 1700', 'isready',
  ]);
  assert.equal(workers[2].commands.at(-1), 'go movetime 1000');
});

test('each rated preset uses the reported Elo range, with both-end clamping, and Maximum turns UCI limiting off', t => {
  const { workers, start } = harness(t);
  for (const [level, effective] of [[1400, 1450], [1700, 1700], [2000, 2000], [2400, 2300], ['max', 'max']]) {
    const { session, ratings } = start(level);
    const worker = workers.at(-1);
    const range = { min: 1450, max: 2300 };
    worker.ready({ range });
    assert.deepEqual(ratings, [{ ...range, elo: effective }]);
    assert.deepEqual(session.getRating(), { ...range, elo: effective });
    assert.equal(session.move('e2e4'), true);
    assert.ok(worker.commands.includes(`setoption name UCI_LimitStrength value ${level !== 'max'}`));
    assert.equal(worker.commands.find(command => command.includes('UCI_Elo')),
      level === 'max' ? undefined : `setoption name UCI_Elo value ${effective}`);
    assert.equal(worker.commands.at(-1), level === 'max' ? 'go movetime 1500' : 'go movetime 1000');
  }
});

test('each new rated game sends its full option sequence and does not search until readyok', t => {
  const { workers, start } = harness(t);
  for (const [level, budget] of [[1400,1000],[1700,1000],[2000,1000],[2400,1000],['max',1500]]) {
    const { session } = start(level, { human: 'b' });
    const worker = workers.at(-1);
    const setup = [
      'uci', 'setoption name MultiPV value 1', `setoption name UCI_LimitStrength value ${level !== 'max'}`,
      ...(level === 'max' ? [] : [`setoption name UCI_Elo value ${level}`]), 'isready',
    ];
    worker.emit('option name UCI_LimitStrength type check default false');
    worker.emit('option name UCI_Elo type spin default 1320 min 1320 max 3190');
    worker.emit('uciok');
    assert.deepEqual(worker.commands,setup);
    assert.equal(session.isComputerThinking(),true);
    worker.emit('readyok');
    assert.deepEqual(worker.commands,[...setup,`position fen ${standardFen}`,`go movetime ${budget}`]);
    session.stop();
  }
});

test('changing level mid-session renegotiates before the next search and ignores the former reply', t => {
  const { workers, start } = harness(t);
  const { session } = start(1400);
  const first = workers[0];
  first.ready();
  assert.ok(session.move('e2e4'));
  const currentFen = session.getBranch().positions.at(-1);
  session.setLevel(2400);
  const second = workers[1];
  assert.ok(first.closed);
  assert.deepEqual(second.commands,['uci']);
  first.emit('bestmove e7e5');
  assert.deepEqual(session.getBranch().moves,['e4']);
  second.ready();
  assert.deepEqual(second.commands,[
    'uci', 'setoption name MultiPV value 1', 'setoption name UCI_LimitStrength value true',
    'setoption name UCI_Elo value 2400', 'isready', `position fen ${currentFen}`, 'go movetime 1000',
  ]);
  second.emit('bestmove c7c5');
  assert.deepEqual(session.getBranch().moves,['e4','c5']);
});

test('practice from a finished online game retains its existing timing', t => {
  const { workers, start } = harness(t);
  for (const [level, go] of [[1400,'go movetime 800'],['max','go depth 16']]) {
    const { session } = start(level,{ human:'b', legacyTiming:true });
    workers.at(-1).ready();
    assert.equal(workers.at(-1).commands.at(-1),go);
    session.stop();
  }
});

test('a practice worker missing either required UCI option refuses instead of finding a fake rated move', t => {
  const { workers, start } = harness(t);
  for (const [preset, capabilities] of [[1400, { elo: false }], [1700, { limiter: false }], ['max', { limiter: false }]]) {
    const { session, ratings, states, failures } = start(preset, { human: 'b' });
    const worker = workers.at(-1);
    worker.ready(capabilities);
    assert.equal(failures(), 1);
    assert.deepEqual(ratings, []);
    assert.deepEqual(states, [true, false]);
    assert.equal(session.getRating(), null);
    assert.deepEqual(worker.commands, ['uci']);
    assert.equal(session.move('e7e5'), false);
  }
});

test('takeback is locked during startup and search; a stale reply cannot land even after replay of the same FEN', t => {
  const { workers, start } = harness(t);
  const { session, states, branches } = start(2000);
  const previous = workers[0];
  assert.equal(session.canTakeback(), false);
  assert.equal(session.takeback(), false);
  previous.ready();
  assert.equal(session.move('e2e4'), true);
  assert.equal(session.canTakeback(), false);
  assert.equal(session.takeback(), false);
  previous.emit('bestmove e7e5');
  assert.deepEqual(session.getBranch().moves, ['e4', 'e5']);
  assert.equal(session.canTakeback(), true);
  assert.equal(session.takeback(), true);
  assert.equal(previous.closed, true);
  assert.equal(workers.length, 2);
  assert.deepEqual(session.getBranch().moves, []);
  assert.equal(session.getBranch().positions.at(-1), standardFen);
  assert.equal(session.canTakeback(), false);
  const current = workers.at(-1);
  current.ready();
  assert.equal(session.move('e2e4'), true);
  previous.emit('bestmove e7e5');
  assert.deepEqual(session.getBranch().moves, ['e4'], 'the new search for identical FEN ignores the old worker');
  current.emit('bestmove c7c5');
  assert.deepEqual(session.getBranch().moves, ['e4', 'c5']);
  assert.deepEqual(branches.at(-1).moves, ['e4', 'c5']);
  assert.deepEqual(states, [true, false, true, false, true, false, true, false]);
});

test('black takeback preserves an opening computer move; a human checkmate or failed reply rewinds only the human move', t => {
  const { workers, start } = harness(t);
  const black = start(2400, { human: 'b' });
  workers.at(-1).ready();
  workers.at(-1).emit('bestmove e2e4');
  assert.equal(black.session.canTakeback(), false);
  assert.ok(black.session.move('e7e5'));
  workers.at(-1).emit('bestmove g1f3');
  assert.ok(black.session.takeback());
  assert.deepEqual(black.session.getBranch().moves, ['e4']);
  assert.equal(new Chess(black.session.getBranch().positions.at(-1)).turn(), 'b');

  const mate = start(1400, { fen: '7k/5Q2/6K1/8/8/8/8/8 w - - 0 1' });
  workers.at(-1).ready();
  assert.equal(mate.session.move('f7g7'), true);
  assert.deepEqual(mate.session.getBranch().moves, ['Qg7#']);
  assert.equal(mate.session.isComputerThinking(), false);
  assert.ok(mate.session.takeback());
  assert.deepEqual(mate.session.getBranch().moves, []);

  const brokenReply = start(1700);
  workers.at(-1).ready();
  assert.equal(brokenReply.session.move('e2e4'), true);
  workers.at(-1).emit('bestmove (none)');
  assert.equal(brokenReply.failures(), 1);
  assert.deepEqual(brokenReply.session.getBranch().moves, ['e4']);
  assert.ok(brokenReply.session.takeback());
  assert.deepEqual(brokenReply.session.getBranch().moves, []);
});

test('redo restores the original human and engine plies in order without searching, for repeated undo and redo', t => {
  const { workers, start } = harness(t);
  const { session, branches } = start(2000);
  assert.equal(session.canRedo(), false);
  assert.equal(session.redo(), false);
  workers.at(-1).ready();
  assert.ok(session.move('e2e4'));
  workers.at(-1).emit('bestmove e7e5');
  const firstTurn = session.getBranch();
  assert.ok(session.move('g1f3'));
  workers.at(-1).emit('bestmove b8c6');
  const secondTurn = session.getBranch();

  assert.ok(session.takeback());
  assert.equal(session.canRedo(), false, 'worker initialization still locks controls');
  workers.at(-1).ready();
  assert.ok(session.takeback());
  workers.at(-1).ready();
  assert.deepEqual(session.getBranch().moves, []);
  const readyWorker = workers.at(-1);
  const beforeRedo = [...readyWorker.commands];
  assert.ok(session.canRedo());
  assert.ok(session.redo());
  assert.deepEqual(session.getBranch(), firstTurn);
  assert.ok(session.redo());
  assert.deepEqual(session.getBranch(), secondTurn);
  assert.deepEqual(branches.at(-1), secondTurn);
  assert.equal(session.canRedo(), false);
  assert.equal(session.redo(), false);
  assert.deepEqual(readyWorker.commands, beforeRedo, 'redo does not search for a different engine reply');
  assert.equal(workers.at(-1), readyWorker);
  assert.equal(session.isComputerThinking(), false);
});

test('only a legal manual move from the rewound position discards redo, even when it recreates the same FEN', t => {
  const { workers, start } = harness(t);
  const { session } = start(1700);
  const old = workers.at(-1);
  old.ready();
  assert.ok(session.move('e2e4'));
  old.emit('bestmove e7e5');
  assert.ok(session.takeback());
  const current = workers.at(-1);
  current.ready();
  assert.equal(session.move('e2e5'), false);
  assert.equal(session.canRedo(), true);
  assert.ok(session.move('e2e4'));
  old.emit('bestmove e7e5');
  assert.deepEqual(session.getBranch().moves, ['e4']);
  current.emit('bestmove c7c5');
  assert.equal(session.canRedo(), false);
  assert.equal(session.redo(), false);
  assert.deepEqual(session.getBranch().moves, ['e4', 'c5']);
  assert.ok(session.takeback());
  workers.at(-1).ready();
  assert.ok(session.canRedo());
  session.stop();
  assert.equal(session.canRedo(), false);
  assert.equal(session.redo(), false);
  assert.equal(start(1700).session.canRedo(), false);
});

test('redo of a terminal or failed one-ply turn restores that ply without a CPU search', t => {
  const { workers, start } = harness(t);
  const mate = start(1400, { fen: '7k/5Q2/6K1/8/8/8/8/8 w - - 0 1' });
  workers.at(-1).ready();
  assert.ok(mate.session.move('f7g7'));
  assert.ok(mate.session.takeback());
  workers.at(-1).ready();
  assert.ok(mate.session.redo());
  assert.deepEqual(mate.session.getBranch().moves, ['Qg7#']);
  assert.ok(new Chess(mate.session.getBranch().positions.at(-1)).isCheckmate());
  assert.equal(workers.at(-1).commands.some(command => command.startsWith('go ')), false);

  const failed = start(2400);
  workers.at(-1).ready();
  assert.ok(failed.session.move('e2e4'));
  workers.at(-1).emit('bestmove (none)');
  assert.ok(failed.session.takeback());
  workers.at(-1).ready();
  assert.ok(failed.session.redo());
  assert.deepEqual(failed.session.getBranch().moves, ['e4']);
  assert.equal(failed.failures(), 2, 'an unanswered failure is not replaced with a new search');
  assert.equal(failed.session.isComputerThinking(), false);
  assert.equal(workers.at(-1).commands.some(command => command.startsWith('go ')), false);
});

test('the bundled real Stockfish 19 negotiates all five settings and returns legal moves locally', { timeout: 45_000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'chessaz-practice-engine-'));
  const cli = join(dir, 'stockfish.cjs');
  await Promise.all([
    copyFile(new URL('../public/stockfish-19-lite-single.js', import.meta.url), cli),
    copyFile(new URL('../public/stockfish-19-lite-single.wasm', import.meta.url), join(dir, 'stockfish.wasm')),
  ]);

  const previous = globalThis.Worker;
  const workers = [];
  class LocalUciWorker {
    commands = [];
    diagnostics = '';
    closed = false;
    constructor(url) {
      assert.equal(url, asset);
      this.child = spawn(process.execPath, [cli], { stdio: ['pipe', 'pipe', 'pipe'] });
      this.exit = new Promise(resolve => this.child.once('close', resolve));
      this.child.stderr.on('data', chunk => { this.diagnostics = (this.diagnostics + chunk.toString()).slice(-1024); });
      this.child.stdin.on('error', error => { if (!this.closed) this.onerror?.(error); });
      this.child.on('error', error => { if (!this.closed) this.onerror?.(error); });
      this.child.on('exit', code => { if (!this.closed) this.onerror?.(new Error(`Local UCI exited: ${code}`)); });
      createInterface({ input: this.child.stdout }).on('line', data => this.onmessage?.({ data }));
      workers.push(this);
    }
    postMessage(command) {
      this.commands.push(command);
      if (command.startsWith('go ')) this.searchStarted = performance.now();
      this.child.stdin.write(command + '\n');
    }
    terminate() { this.closed = true; this.child.kill(); }
  }
  globalThis.Worker = LocalUciWorker;
  const active = [];
  t.after(async () => {
    active.forEach(session => session.stop());
    if (previous === undefined) delete globalThis.Worker;
    else globalThis.Worker = previous;
    await Promise.all(workers.map(worker => worker.exit));
    await rm(dir, { recursive: true, force: true });
  });
  for (const elo of [1400, 1700, 2000, 2400, 'max']) {
    const received = await new Promise((resolve, reject) => {
      const session = new MultiverseComputerSession(standardFen, 'b', 11, resolve, () => {
        reject(new Error(`Real engine rejected ${elo}: ${workers.at(-1)?.diagnostics || 'no diagnostic'}`));
      }, { elo });
      active.push(session);
    });
    const session = active.at(-1);
    const worker = workers.at(-1);
    assert.deepEqual(session.getRating(), { elo, min, max });
    assert.equal(received.moves.length, 1);
    assert.equal(new Chess(received.positions.at(-1)).turn(), 'b');
    assert.ok(worker.commands.includes(`setoption name UCI_LimitStrength value ${elo !== 'max'}`));
    assert.equal(worker.commands.find(command => command.includes('UCI_Elo')),
      elo === 'max' ? undefined : `setoption name UCI_Elo value ${elo}`);
    assert.equal(worker.commands.at(-1), elo === 'max' ? 'go movetime 1500' : 'go movetime 1000');
    const elapsed = performance.now() - worker.searchStarted;
    const budget = elo === 'max' ? 1500 : 1000;
    assert.ok(elapsed <= budget + 1000,`Stockfish ${elo} returned its legal move after ${Math.round(elapsed)}ms`);
    session.stop();
  }
});
