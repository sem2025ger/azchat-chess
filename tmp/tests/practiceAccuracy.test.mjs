import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { MultiverseEvaluator } from '../src/utils/multiverseEvaluation.ts';
import {
  practiceMoveAccuracy,
  practiceScoreCentipawns,
  practiceWinPercent,
  summarizePracticeAnalysis,
} from '../src/utils/practiceAccuracy.ts';

const cp = (value, bestMove) => ({ evaluation: value / 100, depth: 10, ...(bestMove ? { bestMove } : {}) });
const equalFloat = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} != ${expected}`);

test('practice move accuracy follows the specified formula from either mover side', () => {
  equalFloat(practiceWinPercent(100), 59.10258971916128);
  equalFloat(practiceWinPercent(-100), 40.89741028083872);
  equalFloat(practiceMoveAccuracy(cp(100), cp(0), 'w'), 66.24236357345744);
  equalFloat(practiceMoveAccuracy(cp(-100), cp(0), 'b'), 66.24236357345744);
  equalFloat(practiceMoveAccuracy(cp(0), cp(0), 'b'), 99.9999);
  assert.equal(practiceMoveAccuracy(cp(-200), cp(200), 'w'), 100);
  assert.equal(practiceMoveAccuracy(cp(10000), cp(-10000), 'w'), 0);
});

test('practice scores map mate and terminal outcomes to the intended centipawn scale', () => {
  assert.equal(practiceScoreCentipawns({ ...cp(600), mate: 5 }), 10000);
  assert.equal(practiceScoreCentipawns({ ...cp(600), mate: -7 }), -10000);
  assert.equal(practiceScoreCentipawns({ ...cp(-10000), terminal: 'checkmate' }), -10000);
  assert.equal(practiceScoreCentipawns({ ...cp(10000), mate: 0 }), 10000);
  assert.equal(practiceScoreCentipawns({ ...cp(150), terminal: 'draw' }), 0);
  equalFloat(practiceMoveAccuracy({ ...cp(-400), mate: -9 }, cp(0), 'b'), 8.530271914344398);
});

function line(...moves) {
  const chess = new Chess();
  const positions = [chess.fen()];
  for (const move of moves) { chess.move(move); positions.push(chess.fen()); }
  return { moves, positions };
}

test('accuracy means are per side; biggest loss may be the computer move', () => {
  const history = line('e4', 'e5', 'Nf3', 'Nc6');
  const [a, b, c, d, e] = history.positions;
  const scores = { [a]: cp(100), [b]: cp(0, 'c7c5'), [c]: cp(250), [d]: cp(75), [e]: cp(50) };
  const summary = summarizePracticeAnalysis(history, scores, 'w');
  assert.equal(summary.playerAccuracy, 58.8);
  assert.equal(summary.computerAccuracy, 68.6);
  assert.equal(summary.playerScoredMoves, 2);
  assert.equal(summary.computerScoredMoves, 2);
  assert.deepEqual(summary.critical, {
    ply: 2, san: 'e5', mover: 'b', moveNumber: 1, loss: 2.5,
    beforeFen: b, afterFen: c, before: scores[b], after: scores[c], bestMove: 'c7c5', bestSan: 'c5',
  });
  const playingBlack = summarizePracticeAnalysis(history, scores, 'b');
  assert.equal(playingBlack.playerAccuracy, summary.computerAccuracy);
  assert.equal(playingBlack.computerAccuracy, summary.playerAccuracy);
  assert.deepEqual(playingBlack.critical, summary.critical);
});

test('missing scores and subthreshold moves are not reported as full accuracy or mistakes', () => {
  const history = line('e4', 'e5');
  const [a, b, c] = history.positions;
  const partial = summarizePracticeAnalysis(history, { [a]: cp(0), [b]: cp(10) }, 'w');
  assert.equal(partial.playerAccuracy, 100);
  assert.equal(partial.computerAccuracy, null);
  assert.equal(partial.computerMoves, 1);
  assert.equal(partial.computerScoredMoves, 0);
  assert.equal(partial.critical, null);
  assert.equal(summarizePracticeAnalysis(history, { [a]: cp(0), [b]: cp(0), [c]: cp(99) }, 'w').critical, null);
  assert.equal(summarizePracticeAnalysis(history, { [a]: cp(0), [b]: cp(0), [c]: cp(100) }, 'w').critical.loss, 1);
  assert.equal(summarizePracticeAnalysis(history, { [a]: cp(0), [b]: cp(0, 'a1a8'), [c]: cp(101) }, 'w').critical.bestSan, null);
  assert.equal(summarizePracticeAnalysis(line(), {}, 'w').playerAccuracy, null);
});

test('evaluation callers only receive final best move when they opt in', () => {
  const original = globalThis.Worker;
  let worker;
  class WorkerStub {
    constructor() { worker = this; }
    postMessage() {}
    terminate() {}
    emit(data) { this.onmessage({ data }); }
  }
  globalThis.Worker = WorkerStub;
  try {
    for (const includeBestMove of [false, true]) {
      const received = [];
      const evaluator = new MultiverseEvaluator(10, (fen, score) => received.push({ fen, score }),
        () => assert.fail('unexpected engine error'), undefined, { includeBestMove });
      const fen = new Chess().fen();
      evaluator.enqueue([fen]);
      worker.emit('uciok');
      worker.emit('readyok');
      worker.emit('info depth 10 multipv 1 score cp 35 pv d2d4 d7d5');
      assert.deepEqual(received, []);
      worker.emit('bestmove e2e4');
      assert.equal(received[0].fen, fen);
      assert.equal(received[0].score.evaluation, 0.35);
      assert.equal(Object.hasOwn(received[0].score, 'bestMove'), includeBestMove);
      if (includeBestMove) assert.equal(received[0].score.bestMove, 'e2e4');
      evaluator.destroy();
    }
  } finally {
    if (original === undefined) delete globalThis.Worker;
    else globalThis.Worker = original;
  }
});
