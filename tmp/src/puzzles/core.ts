import { Chess, type Square } from 'chess.js';

export const LEVELS = ['beginner', 'medium', 'professional'] as const;
export type Level = typeof LEVELS[number];
export const THEMES = ['mixed', 'fork', 'pin', 'openLines', 'defender', 'kingAttack', 'mate1', 'mate2', 'mate3', 'endgame'] as const;
export type Theme = typeof THEMES[number];
export const SERIES_LENGTH = 20;
export type PuzzleRecord = [fen: string, moves: string, rating: number, deviation: number, popularity: number, plays: number, tags: string];
export type PuzzlePool = { rows: Record<string, PuzzleRecord>; byTheme: Record<Theme, string[]> };
export type Puzzle = { id: string; fen: string; line: string[]; rating: number; themes: string[] };
export type Selection = { level: Level; theme: Theme };
export type SavedSeries = Selection & { ids: string[] };
export type Phase = 'active' | 'reply' | 'solved' | 'revealed';
export type Attempt = { puzzle: Puzzle; played: string[]; phase: Phase; feedback: 'none' | 'wrong' | 'correct'; hint: boolean; review: number };
export type Outcome = 'solved' | 'revealed';

export function decodePuzzle(id: string, row: PuzzleRecord): Puzzle {
  return { id, fen: row[0], line: row[1].split(' '), rating: row[2], themes: row[6].split(' ') };
}

export function applyUci(board: Chess, uci: string) {
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) throw new Error('Invalid UCI');
  return board.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), ...(uci.length === 5 ? { promotion: uci[4] } : {}) });
}

export function gameAt(puzzle: Puzzle, moves: readonly string[], cursor = moves.length) {
  const board = new Chess(puzzle.fen);
  // Lichess FEN is before the opponent's setup move, not the student's turn.
  applyUci(board, puzzle.line[0]);
  for (const move of moves.slice(0, cursor)) applyUci(board, move);
  return board;
}

export function newAttempt(puzzle: Puzzle): Attempt {
  return { puzzle, played: [], phase: 'active', feedback: 'none', hint: false, review: 0 };
}

export function attemptMove(attempt: Attempt, from: string, to: string, promotion?: string): { attempt: Attempt; accepted: boolean } {
  if (attempt.phase !== 'active') return { attempt, accepted: false };
  const board = gameAt(attempt.puzzle, attempt.played);
  let move;
  try { move = board.move({ from, to, ...(promotion ? { promotion } : {}) }); }
  catch { return { attempt: { ...attempt, feedback: 'wrong', hint: false }, accepted: false }; }
  const uci = move.from + move.to + (move.promotion ?? '');
  const expected = attempt.puzzle.line[attempt.played.length + 1];
  // The official Lichess contract allows every legal mating move in mate-in-one.
  // Never guess or accept a non-mating alternate in any other theme.
  const alternateMate = attempt.played.length === 0 && attempt.puzzle.themes.includes('mateIn1') && board.isCheckmate();
  if (uci !== expected && !alternateMate) return { attempt: { ...attempt, feedback: 'wrong', hint: false }, accepted: false };
  const played = [...attempt.played, uci];
  const solved = alternateMate || played.length === attempt.puzzle.line.length - 1;
  return { accepted: true, attempt: { ...attempt, played, phase: solved ? 'solved' : 'reply', feedback: 'correct', hint: false, review: played.length } };
}

export function opponentReply(attempt: Attempt): Attempt {
  if (attempt.phase !== 'reply') return attempt;
  const uci = attempt.puzzle.line[attempt.played.length + 1];
  const board = gameAt(attempt.puzzle, attempt.played);
  applyUci(board, uci);
  const played = [...attempt.played, uci];
  return { ...attempt, played, phase: 'active', feedback: 'correct', hint: false, review: played.length };
}

export function reveal(attempt: Attempt): Attempt {
  if (attempt.phase !== 'active') return attempt;
  const played = attempt.puzzle.line.slice(1);
  return { ...attempt, phase: 'revealed', played, review: played.length, feedback: 'none', hint: false };
}

export function terminal(attempt: Attempt | null): attempt is Attempt & { phase: 'solved' | 'revealed' } {
  return attempt?.phase === 'solved' || attempt?.phase === 'revealed';
}

export function reviewAt(attempt: Attempt, cursor: number): Attempt {
  if (!terminal(attempt)) return attempt;
  return { ...attempt, review: Math.max(0, Math.min(attempt.played.length, Math.trunc(cursor))) };
}

export function hintSquare(attempt: Attempt): Square[] {
  return attempt.phase === 'active' && attempt.hint
    ? [attempt.puzzle.line[attempt.played.length + 1].slice(0, 2) as Square]
    : [];
}

export function pickSeries(ids: readonly string[], exclude: readonly string[] = [], random = Math.random): string[] {
  const distinct = [...new Set(ids)];
  const previous = new Set(exclude);
  const fresh = distinct.filter(id => !previous.has(id));
  // Every offered bucket is validated to contain at least three complete series.
  const pool = fresh.length >= SERIES_LENGTH ? fresh : distinct;
  if (pool.length < SERIES_LENGTH) throw new Error('Not enough puzzles');
  for (let i = 0; i < SERIES_LENGTH; i++) {
    const j = i + Math.floor(random() * (pool.length - i));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, SERIES_LENGTH);
}

export function validSeries(value: unknown): value is SavedSeries {
  if (!value || typeof value !== 'object') return false;
  const x = value as SavedSeries;
  return LEVELS.includes(x.level) && THEMES.includes(x.theme) && Array.isArray(x.ids) &&
    x.ids.length === SERIES_LENGTH && new Set(x.ids).size === SERIES_LENGTH &&
    x.ids.every(id => typeof id === 'string' && /^[a-zA-Z0-9]{5}$/.test(id));
}

export function berlinDay(now = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
