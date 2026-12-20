import { Chess } from 'chess.js';
export type Step = { uci: string; san: string; t_ms: number };
export type Review = {
  start_fen: string;
  moves: Step[];
  duration_ms: number;
  mime: string;
  audio_path: string;
};
export const opus = 'audio/webm;codecs=opus';
export function timeline({ start_fen, moves, duration_ms, mime }: Review) {
  if (
    ![opus, 'audio/mp4'].includes(mime) ||
    !Number.isInteger(duration_ms) ||
    duration_ms < 1 ||
    duration_ms > 90000 ||
    !Array.isArray(moves) ||
    moves.length > 120
  )
    throw Error('review');
  const game = new Chess(start_fen);
  const frames = [start_fen];
  let last = -1;
  for (const { uci, san, t_ms } of moves) {
    if (!Number.isInteger(t_ms) || t_ms <= last || t_ms > duration_ms) throw Error('timestamp');
    const m = game.move(uci);
    if (m.lan !== uci || m.san !== san) throw Error('move');
    frames.push(game.fen());
    last = t_ms;
  }
  return { pgn: game.pgn(), frames };
}
export function plyAt(moves: Step[], ms: number) {
  const i = moves.findIndex((m) => m.t_ms > ms);
  return i < 0 ? moves.length : i;
}
export const clock = (ms: number) =>
  Math.floor(ms / 60000) + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0');
