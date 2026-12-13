import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import {
  practiceMoveAccuracy,
  practiceScoreCentipawns,
  practiceWinPercent,
  summarizePracticeAnalysis,
} from '../src/utils/practiceAccuracy.ts';

const cp = (value) => ({ evaluation: value / 100, depth: 10 });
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

test('accuracy means are per side and switch with the selected player color', () => {
  const history = line('e4', 'e5', 'Nf3', 'Nc6');
  const [a, b, c, d, e] = history.positions;
  const scores = { [a]: cp(100), [b]: cp(0), [c]: cp(250), [d]: cp(75), [e]: cp(50) };
  const summary = summarizePracticeAnalysis(history, scores, 'w');
  assert.equal(summary.playerAccuracy, 57.4);
  assert.equal(summary.computerAccuracy, 48.8);
  assert.equal(summary.playerScoredMoves, 2);
  assert.equal(summary.computerScoredMoves, 2);
  const playingBlack = summarizePracticeAnalysis(history, scores, 'b');
  assert.equal(playingBlack.playerAccuracy, summary.computerAccuracy);
  assert.equal(playingBlack.computerAccuracy, summary.playerAccuracy);
});

test('missing scores are not reported as full accuracy', () => {
  const history = line('e4', 'e5');
  const [a, b] = history.positions;
  const partial = summarizePracticeAnalysis(history, { [a]: cp(0), [b]: cp(10) }, 'w');
  assert.equal(partial.playerAccuracy, 100);
  assert.equal(partial.computerAccuracy, null);
  assert.equal(partial.computerMoves, 1);
  assert.equal(partial.computerScoredMoves, 0);
  assert.equal(summarizePracticeAnalysis(line(), {}, 'w').playerAccuracy, null);
});

function syntheticLine(values) {
  const positions = values.map((_, ply) =>
    `rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR ${ply % 2 ? 'b' : 'w'} KQkq - 0 ${Math.floor(ply / 2) + 1}`);
  const scores = Object.fromEntries(positions.map((fen, i) => [fen, cp(values[i])]));
  return { history: { moves: positions.slice(1).map(() => 'synthetic'), positions }, scores };
}

for (const [name, values, white, black] of [
  ['all_equal', Array(13).fill(30), 100, 100],
  ['owner_game', [30, 30, 30, 30, 30, -300, -300, -600, -600, -600, -600, -1500, -1500], 52.2, 100],
  ['one_blunder', [...Array(11).fill(20), ...Array(10).fill(-1000)], 41.5, 100],
  ['three_position_windows', [40, -180, ...Array(27).fill(90), -450, -230], 61.8, 69.9],
]) {
  test(`practice aggregation reference: ${name}`, () => {
    const { history, scores } = syntheticLine(values);
    const result = summarizePracticeAnalysis(history, scores, 'w');
    console.log(`Accuracy ${name}: White=${result.playerAccuracy}, Black=${result.computerAccuracy}`);
    if (name === 'owner_game') assert.ok(result.playerAccuracy <= 55, `White: ${result.playerAccuracy} > 55`);
    for (const [actual, expected] of [[result.playerAccuracy, white], [result.computerAccuracy, black]]) {
      assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= 0.1 + Number.EPSILON * 100,
        `${actual} is not within 0.1 of ${expected}`);
    }
  });
}
