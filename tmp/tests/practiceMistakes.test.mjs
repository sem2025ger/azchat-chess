import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { classifyPracticeMove, findPracticeMistakes, judgePracticeAttempt } from '../src/utils/practiceMistakes.ts';

const cp = value => ({ evaluation: value / 100, depth: 12 });
const line = ['e4', 'e5', 'Nf3', 'Nc6', 'Nxe5', 'Nxe5', 'Bc4', 'Nxc4', 'Qg4', 'Ne5', 'd4', 'Nxg4'];
const lichess = [20, 20, 20, 20, 20, -230, -240, -530, -540, -600, -550, -1120, -1080];
const depth12 = [31, 28, 34, 28, 21, -348, -319, -915, -859, -949, -957, -1278, -1313];

function fixture(values) {
  const chess = new Chess();
  const positions = [chess.fen()];
  const alternatives = [];
  for (const san of line) {
    const alternative = chess.moves({ verbose: true }).find(move => move.san !== san);
    alternatives.push(alternative.from + alternative.to + (alternative.promotion ?? ''));
    chess.move(san);
    positions.push(chess.fen());
  }
  return {
    history: { moves: line, positions },
    scores: Object.fromEntries(positions.map((fen, i) => [fen, { ...cp(values[i]), bestMove: alternatives[i] }])),
  };
}

for (const [label, values, expected] of [
  ['Lichess evaluations', lichess, [[5, 3, 'Nxe5', 'blunder'], [7, 4, 'Bc4', 'blunder'], [11, 6, 'd4', 'mistake']]],
  ['ChessAZ depth-12 evaluations', depth12, [[5, 3, 'Nxe5', 'blunder'], [7, 4, 'Bc4', 'blunder']]],
]) {
  test(label + ': only the expected White mistakes', t => {
    const { history, scores } = fixture(values);
    const mistakes = findPracticeMistakes(history, scores, 'w');
    const actual = mistakes.map(({ ply, moveNumber, playedSan, severity }) => [ply, moveNumber, playedSan, severity]);
    t.diagnostic(label + ': ' + JSON.stringify(actual));
    assert.deepEqual(actual, expected);
    for (const mistake of mistakes) {
      assert.equal(mistake.fenBefore, history.positions[mistake.ply - 1]);
      assert.equal(mistake.bestMove, scores[mistake.fenBefore].bestMove);
    }
    assert.deepEqual(findPracticeMistakes(history, scores, 'b'), []);
  });
}

test('drill skips missing scores, missing bestMove, and the played best move', () => {
  const { history, scores } = fixture(depth12);
  delete scores[history.positions[4]].bestMove;
  scores[history.positions[6]].bestMove = 'f1c4';
  assert.deepEqual(findPracticeMistakes(history, scores, 'w'), []);
  const fresh = fixture(depth12);
  delete fresh.scores[fresh.history.positions[5]];
  assert.deepEqual(findPracticeMistakes(fresh.history, fresh.scores, 'w').map(m => m.ply), [7]);
});

test('drill judgement accepts the exact move, mates, and 4.9 but not 5.0 Win% loss', () => {
  const scoreAtWin = win => cp(Math.log(win / (100 - win)) / 0.00368208);
  assert.equal(judgePracticeAttempt(cp(0), cp(-1500), 'w', 'e2e4', 'e2e4'), 'correct');
  assert.equal(judgePracticeAttempt(cp(0), { ...cp(10000), terminal: 'checkmate' }, 'w', 'f1a6', 'e2e4'), 'correct');
  assert.equal(judgePracticeAttempt(cp(0), { ...cp(-10000), terminal: 'checkmate' }, 'b', 'f8a3', 'e7e5'), 'correct');
  assert.equal(judgePracticeAttempt(cp(0), scoreAtWin(45.1), 'w', 'd2d4', 'e2e4'), 'correct');
  assert.equal(judgePracticeAttempt(cp(0), scoreAtWin(45), 'w', 'd2d4', 'e2e4'), 'wrong');
  assert.equal(classifyPracticeMove(cp(0), scoreAtWin(45), 'w'), 'inaccuracy');
});
