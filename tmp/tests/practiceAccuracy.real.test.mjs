/** Run after npm run build: node --test tests/practiceAccuracy.real.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { Chess } from 'chess.js';
import { MultiverseEvaluator } from '../src/utils/multiverseEvaluation.ts';
import { practiceMoveAccuracy, practiceScoreCentipawns, summarizePracticeAnalysis } from '../src/utils/practiceAccuracy.ts';

const stem = 'stockfish-19-lite-single';
const expected = {
  js: 'ccb130d7ff29408531c47d859a49f91d59d4f482d05a53eb1a3231a4f624c91a',
  wasm: 'ee4f115bdb2d32cadf96cada104a05b5ec257d7ad6f57582190b49bc71f096de',
};
const DEPTH = 12;

function buildLine(moves, start) {
  const chess = new Chess(start);
  const positions = [chess.fen()];
  for (const move of moves) {
    chess.move(move);
    positions.push(chess.fen());
  }
  return { moves, positions };
}

async function analyze(history, signal) {
  const scores = {};
  let evaluator;
  try {
    await new Promise((resolve, reject) => {
      evaluator = new MultiverseEvaluator(DEPTH, (fen, score) => { scores[fen] = score; },
        () => reject(new Error('Stockfish analysis failed')), resolve);
      if (signal.aborted) { reject(signal.reason); return; }
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      evaluator.enqueue(history.positions);
    });
  } finally {
    evaluator?.destroy();
  }
  return history.positions.map(fen => {
    assert.ok(scores[fen], 'no final score for ' + fen);
    assert.ok(scores[fen].terminal || scores[fen].depth === DEPTH, 'wrong final search depth for ' + fen);
    return scores[fen];
  });
}

/** Use the exact deployed JS/WASM, sending UCI output through the real production evaluator. */
test('pinned Stockfish depth-12 produces sensible practice accuracy', { timeout: 45_000 }, async t => {
  const folder = await mkdtemp(join(tmpdir(), 'chessaz-practice-engine-'));
  t.after(() => rm(folder, { force: true, recursive: true }));
  const cli = join(folder, stem + '.cjs');
  for (const [ext, hash] of Object.entries(expected)) {
    const source = new URL(`../public/${stem}.${ext}`, import.meta.url);
    assert.equal(createHash('sha256').update(await readFile(source)).digest('hex'), hash);
    await copyFile(source, ext === 'js' ? cli : join(folder, stem + '.wasm'));
  }

  const original = globalThis.Worker;
  globalThis.Worker = class {
    constructor(url) {
      assert.equal(url, `/${stem}.js`);
      this.child = spawn(process.execPath, [cli], { stdio: ['pipe', 'pipe', 'pipe'] });
      this.lines = createInterface({ input: this.child.stdout });
      this.lines.on('line', data => this.onmessage?.({ data }));
      let stderr = '';
      this.child.stderr.on('data', data => { stderr = (stderr + data).slice(-4096); });
      this.child.on('error', error => this.onerror?.(error));
      this.child.stdin.on('error', error => { if (!this.closed) this.onerror?.(error); });
      this.child.on('exit', code => {
        if (!this.closed) this.onerror?.(new Error(`Stockfish exited ${code}: ${stderr}`));
      });
    }
    postMessage(command) { this.child.stdin.write(command + '\n'); }
    terminate() {
      this.closed = true;
      this.lines.close();
      this.child.kill();
    }
  };
  t.after(() => { if (original === undefined) delete globalThis.Worker; else globalThis.Worker = original; });

  await t.test('both sides of the Spanish opening score at least 80% per move', async t => {
    const opening = buildLine(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6']);
    const scores = await analyze(opening, t.signal);
    const lookup = Object.fromEntries(opening.positions.map((fen, i) => [fen, scores[i]]));
    const details = opening.moves.map((san, i) => ({
      san,
      mover: opening.positions[i].split(' ')[1],
      before: practiceScoreCentipawns(scores[i]),
      after: practiceScoreCentipawns(scores[i + 1]),
      accuracy: practiceMoveAccuracy(scores[i], scores[i + 1], opening.positions[i].split(' ')[1]),
    }));
    const whiteHuman = summarizePracticeAnalysis(opening, lookup, 'w');
    const blackHuman = summarizePracticeAnalysis(opening, lookup, 'b');
    t.diagnostic(JSON.stringify({ depth: DEPTH, moves: details, whiteHuman, blackHuman }));
    for (const move of details) assert.ok(move.accuracy >= 80, `${move.san}: ${move.accuracy.toFixed(2)}%`);
    assert.ok(whiteHuman.playerAccuracy >= 80 && blackHuman.playerAccuracy >= 80);
    assert.equal(whiteHuman.playerAccuracy, blackHuman.computerAccuracy);
    assert.equal(blackHuman.playerAccuracy, whiteHuman.computerAccuracy);
  });

  await t.test('white and black versions of a real queen hang both lose substantial accuracy', async t => {
    const white = buildLine(['Qa1', 'Rxa1+'], 'r5k1/8/8/8/8/8/8/1Q4K1 w - - 0 1');
    const black = buildLine(['Qa8', 'Rxa8+'], '1q4k1/8/8/8/8/8/8/R5K1 b - - 0 1');
    const whiteScores = await analyze(white, t.signal);
    const blackScores = await analyze(black, t.signal);
    const whiteResult = summarizePracticeAnalysis(
      white, Object.fromEntries(white.positions.map((fen, i) => [fen, whiteScores[i]])), 'w');
    const blackResult = summarizePracticeAnalysis(
      black, Object.fromEntries(black.positions.map((fen, i) => [fen, blackScores[i]])), 'b');
    const whiteAccuracy = whiteResult.playerAccuracy;
    const blackAccuracy = blackResult.playerAccuracy;
    t.diagnostic(JSON.stringify({
      depth: DEPTH,
      white: { cp: whiteScores.map(practiceScoreCentipawns), summary: whiteResult },
      black: { cp: blackScores.map(practiceScoreCentipawns), summary: blackResult },
    }));
    assert.ok(Number.isFinite(whiteAccuracy) && whiteAccuracy < 30, `White queen hang: ${whiteAccuracy}%`);
    assert.ok(Number.isFinite(blackAccuracy) && blackAccuracy < 30, `Black queen hang: ${blackAccuracy}%`);
    assert.ok(whiteResult.computerAccuracy >= 80 && blackResult.computerAccuracy >= 80);
    assert.ok(Math.abs(whiteAccuracy - blackAccuracy) <= 5, 'mirrored positions differ by more than five percentage points');
  });
});
