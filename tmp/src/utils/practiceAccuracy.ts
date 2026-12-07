import { Chess } from 'chess.js';
import {
  findMultiverseCriticalMove,
  type MultiverseCriticalMove,
  type MultiverseScore,
  type MultiverseScores,
} from './multiverseEvaluation.ts';

export type PracticeColor = 'w' | 'b';

export interface PracticeHistory {
  readonly moves: readonly string[];
  /** Starting position followed by the position after each move. */
  readonly positions: readonly string[];
}

export interface PracticeCriticalMove extends MultiverseCriticalMove {
  beforeFen: string;
  afterFen: string;
  before: MultiverseScore;
  after: MultiverseScore;
  bestMove: string | null;
  bestSan: string | null;
}

export interface PracticeAnalysisSummary {
  playerAccuracy: number | null;
  computerAccuracy: number | null;
  playerScoredMoves: number;
  computerScoredMoves: number;
  playerMoves: number;
  computerMoves: number;
  critical: PracticeCriticalMove | null;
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

function legalBestMove(fen: string, uci?: string): { bestMove: string | null; bestSan: string | null } {
  if (!uci || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) return { bestMove: null, bestSan: null };
  try {
    const move = new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return { bestMove: uci, bestSan: move.san };
  } catch {
    return { bestMove: null, bestSan: null };
  }
}

/** Summarize only scored move pairs; do not report an incomplete side's accuracy as final. */
export function summarizePracticeAnalysis(history: PracticeHistory, scores: MultiverseScores, playerColor: PracticeColor): PracticeAnalysisSummary {
  const byColor = { w: { total: 0, scored: 0, sum: 0 }, b: { total: 0, scored: 0, sum: 0 } };
  for (let i = 0; i < history.moves.length; i++) {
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
    tally.scored++;
    tally.sum += accuracy;
  }
  const player = byColor[playerColor];
  const computer = byColor[playerColor === 'w' ? 'b' : 'w'];
  const finalAccuracy = ({ total, scored, sum }: typeof player): number | null =>
    total > 0 && scored === total ? Math.round((sum / scored) * 10) / 10 : null;
  const worst = history.positions.length === history.moves.length + 1
    ? findMultiverseCriticalMove(history, scores)
    : null;
  let critical: PracticeCriticalMove | null = null;
  if (worst && Number.isFinite(worst.loss)) {
    const beforeFen = history.positions[worst.ply - 1];
    const afterFen = history.positions[worst.ply];
    const before = scores[beforeFen];
    const after = scores[afterFen];
    critical = { ...worst, beforeFen, afterFen, before, after, ...legalBestMove(beforeFen, before.bestMove) };
  }
  return {
    playerAccuracy: finalAccuracy(player),
    computerAccuracy: finalAccuracy(computer),
    playerScoredMoves: player.scored,
    computerScoredMoves: computer.scored,
    playerMoves: player.total,
    computerMoves: computer.total,
    critical,
  };
}
