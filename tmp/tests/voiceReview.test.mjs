import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_POSITION, Chess } from 'chess.js';
import { timeline, plyAt, opus } from '../src/components/schachTreff/v2/voice/timeline.ts';
const moves = [
  { uci: 'e2e4', san: 'e4', t_ms: 1000 },
  { uci: 'e7e5', san: 'e5', t_ms: 2000 },
];
const review = { moves, mime: opus, start_fen: DEFAULT_POSITION, duration_ms: 2000 };
test('seek forward/backward at exact move boundaries', () => {
  const { frames } = timeline(review);
  const game = new Chess();
  const expected = [game.fen(), game.move('e4').after, game.move('e5').after];
  for (const [ms, i] of [
    [0, 0],
    [999, 0],
    [1000, 1],
    [2000, 2],
    [1999, 1],
    [0, 0],
  ])
    assert.equal(frames[plyAt(moves, ms)], expected[i]);
});
test('validate payload and custom starting position', () => {
  const start_fen = new Chess().move('e4').after;
  assert.equal(
    timeline({ ...review, start_fen, moves: moves.slice(1) }).frames[1],
    timeline(review).frames[2],
  );
  for (const change of [
    { duration_ms: 90001 },
    { duration_ms: 1999 },
    { start_fen: 'bad' },
    { mime: 'audio/mpeg' },
    { moves: moves.slice(1) },
    { moves: [moves[0], { ...moves[1], t_ms: 1000 }] },
    { moves: [{ ...moves[0], san: 'e5' }] },
  ])
    assert.throws(() => timeline({ ...review, ...change }));
});
