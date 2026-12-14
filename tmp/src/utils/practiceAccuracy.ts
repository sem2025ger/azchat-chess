import type { MultiverseScore, MultiverseScores } from './multiverseEvaluation.ts';

export type PracticeColor = 'w' | 'b';

export interface PracticeHistory {
  readonly moves: readonly string[];
  /** Starting position followed by the position after each move. */
  readonly positions: readonly string[];
}

export interface PracticeAnalysisSummary {
  playerAccuracy: number | null;
  computerAccuracy: number | null;
  playerScoredMoves: number;
  computerScoredMoves: number;
  playerMoves: number;
  computerMoves: number;
}

/** White-perspective centipawns. Match-ending mates and exact mates use the same saturation. */
export function practiceScoreCentipawns(score: MultiverseScore): number {
  if (score.terminal === 'draw') return 0;
  if (score.mate !== undefined && score.mate !== 0) return Math.sign(score.mate) * 10000;
  if (score.terminal === 'checkmate' || score.mate === 0) return Math.sign(score.evaluation) * 10000;
  return score.evaluation * 100;
}

export function practiceWinPercent(centipawns: number): number {
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * centipawns)) - 1);
}

/** Per-move accuracy compares both positions from the actual mover's perspective. */
export function practiceMoveAccuracy(before: MultiverseScore, after: MultiverseScore, mover: PracticeColor): number {
  const sign = mover === 'w' ? 1 : -1;
  const beforeWin = practiceWinPercent(sign * practiceScoreCentipawns(before));
  const afterWin = practiceWinPercent(sign * practiceScoreCentipawns(after));
  return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * (beforeWin - afterWin)) - 3.1669));
}

/** Summarize only scored move pairs; do not report an incomplete side's accuracy as final. */
export function summarizePracticeAnalysis(history: PracticeHistory, scores: MultiverseScores, playerColor: PracticeColor): PracticeAnalysisSummary {
  const moveCount = history.moves.length;
  const whiteWin = Array.from({ length: moveCount + 1 }, (_, i) => {
    const score = scores[history.positions[i]];
    return score ? practiceWinPercent(practiceScoreCentipawns(score)) : NaN;
  });
  const windowSize = Math.max(2, Math.min(8, Math.floor(whiteWin.length / 10)));
  const emptyTally = () => ({ total: 0, scored: 0, weightedSum: 0, weights: 0, reciprocalSum: 0 });
  const byColor = { w: emptyTally(), b: emptyTally() };

  for (let i = 0; i < moveCount; i++) {
    const beforeFen = history.positions[i];
    const afterFen = history.positions[i + 1];
    const [, mover] = beforeFen?.split(' ') ?? [];
    if (mover !== 'w' && mover !== 'b') continue;
    const tally = byColor[mover];
    tally.total++;
    const before = scores[beforeFen];
    const after = scores[afterFen];
    if (!before || !after) continue;
    const accuracy = practiceMoveAccuracy(before, after, mover);
    if (!Number.isFinite(accuracy)) continue;
    // The first window is repeated windowSize - 2 times before sliding.
    const start = Math.max(0, i - (windowSize - 2));
    const window = whiteWin.slice(start, start + windowSize);
    const mean = window.reduce((sum, win) => sum + win, 0) / windowSize;
    const deviation = Math.sqrt(window.reduce((sum, win) => sum + (win - mean) ** 2, 0) / windowSize);
    // A missing neighboring position can affect a window without invalidating this move pair.
    const weight = Number.isFinite(deviation) ? Math.max(0.5, Math.min(12, deviation)) : 0.5;
    tally.scored++;
    tally.weightedSum += accuracy * weight;
    tally.weights += weight;
    tally.reciprocalSum += 1 / Math.max(1, accuracy);
  }
  const player = byColor[playerColor];
  const computer = byColor[playerColor === 'w' ? 'b' : 'w'];
  const finalAccuracy = ({ total, scored, weightedSum, weights, reciprocalSum }: typeof player): number | null => {
    if (total === 0 || scored !== total) return null;
    const weightedMean = weightedSum / weights;
    const harmonicMean = scored / reciprocalSum;
    return Math.round(((weightedMean + harmonicMean) / 2) * 10) / 10;
  };
  return {
    playerAccuracy: finalAccuracy(player),
    computerAccuracy: finalAccuracy(computer),
    playerScoredMoves: player.scored,
    computerScoredMoves: computer.scored,
    playerMoves: player.total,
    computerMoves: computer.total,
  };
}
