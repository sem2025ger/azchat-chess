import { Chess } from 'chess.js';
import type { MultiverseScore, MultiverseScores } from './multiverseEvaluation.ts';
import { practiceScoreCentipawns, practiceWinPercent, type PracticeColor, type PracticeHistory } from './practiceAccuracy.ts';

export type PracticeMistakeSeverity = 'blunder' | 'mistake' | 'inaccuracy';

export interface PracticeMistake {
  ply: number; // 1-based within this practice line
  moveNumber: number;
  fenBefore: string;
  playedSan: string;
  severity: Exclude<PracticeMistakeSeverity, 'inaccuracy'>;
  bestMove: string;
}

function winDrop(before: MultiverseScore, after: MultiverseScore, mover: PracticeColor): number {
  const sign = mover === 'w' ? 1 : -1;
  return practiceWinPercent(sign * practiceScoreCentipawns(before))
    - practiceWinPercent(sign * practiceScoreCentipawns(after));
}

export function classifyPracticeMove(before: MultiverseScore, after: MultiverseScore, mover: PracticeColor): PracticeMistakeSeverity | null {
  const drop = winDrop(before, after, mover);
  if (drop >= 15) return 'blunder';
  if (drop >= 10) return 'mistake';
  if (drop >= 5) return 'inaccuracy';
  return null;
}

export function findPracticeMistakes(history: PracticeHistory, scores: MultiverseScores, playerColor: PracticeColor): PracticeMistake[] {
  const mistakes: PracticeMistake[] = [];
  history.moves.forEach((playedSan, i) => {
    const fenBefore = history.positions[i];
    const [, mover, , , , fullmove] = fenBefore?.split(' ') ?? [];
    if (mover !== playerColor) return;
    const before = scores[fenBefore];
    const after = scores[history.positions[i + 1]];
    if (!before?.bestMove || !after) return;
    const severity = classifyPracticeMove(before, after, mover);
    if (severity !== 'mistake' && severity !== 'blunder') return;
    try {
      const played = new Chess(fenBefore).move(playedSan);
      if (played.from + played.to + (played.promotion ?? '') === before.bestMove) return;
    } catch { return; }
    mistakes.push({ ply: i + 1, moveNumber: Number(fullmove) || 1, fenBefore, playedSan, severity, bestMove: before.bestMove });
  });
  return mistakes;
}

export function judgePracticeAttempt(
  before: MultiverseScore, afterCandidate: MultiverseScore, mover: PracticeColor, candidateUci: string, bestMove: string,
): 'correct' | 'wrong' {
  if (candidateUci === bestMove) return 'correct';
  if (afterCandidate.terminal === 'checkmate' && (mover === 'w' ? afterCandidate.evaluation > 0 : afterCandidate.evaluation < 0)) return 'correct';
  return winDrop(before, afterCandidate, mover) < 5 ? 'correct' : 'wrong';
}
