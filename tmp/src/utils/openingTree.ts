import { Chess } from "chess.js";
import { analysisFromPgn } from "./analysisWorkspace.ts";
import type {
  PositionGame,
  PositionSearchResult,
} from "../services/positions.ts";

export const openingKey = (fen: string) => fen.split(" ", 4).join(" ");

export type OpeningTreeSelection = {
  source: "broadcast" | "archive";
  scope: "all" | "nrw";
  archiveSort: "newest" | "strongest";
  broadcastRating: number;
  broadcastSort: "newest" | "strongest";
};

export type OpeningTreeReturnSnapshot = {
  moves: string[];
  start: string;
  view: number;
  title: string;
  players?: { white: string; black: string; timeControl?: string };
  selection?: OpeningTreeSelection;
};

// Each example captures the CURRENT analysis line and viewed ply, independently
// of the earlier undo-branch snapshot. Copy mutable values before loading a game.
export function captureOpeningTreeReturn(snapshot: OpeningTreeReturnSnapshot): OpeningTreeReturnSnapshot {
  return {
    ...snapshot,
    moves: [...snapshot.moves],
    players: snapshot.players && { ...snapshot.players },
    selection: snapshot.selection && { ...snapshot.selection },
  };
}

// Navigate this existing analysis line only. The endpoint is represented by -1;
// index 0 is its actual initial position, including a custom starting FEN.
export function stepOpeningTreeView(
  viewMoveIndex: number,
  moveCount: number,
  action: "first" | "back" | "forward",
) {
  const ply = viewMoveIndex === -1 ? moveCount : viewMoveIndex;
  if (!Number.isInteger(moveCount) || moveCount < 0 ||
      !Number.isInteger(ply) || ply < 0 || ply > moveCount) return viewMoveIndex;
  const next = action === "first" ? 0
    : action === "back" ? Math.max(0, ply - 1)
    : Math.min(moveCount, ply + 1);
  if (next === ply) return viewMoveIndex;
  return next === moveCount ? -1 : next;
}

export function openingMove(fen: string, san: string) {
  const move = new Chess(fen).move(san, { strict: true });
  return [move.from, move.to, move.promotion] as const;
}

export function openingGame(
  fen: string,
  game: Pick<PositionGame, "pgn" | "ply">,
) {
  const parsed = analysisFromPgn(game.pgn);
  const position = parsed.positionHistory[game.ply];
  if (
    !Number.isInteger(game.ply) ||
    !position ||
    openingKey(position) !== openingKey(fen)
  )
    throw Error("position mismatch");
  return { ...parsed, viewMoveIndex: game.ply };
}

export function whiteDrawBlack(
  row: PositionSearchResult["nextMoves"][number],
  perspective: PositionSearchResult["perspective"],
) {
  if (perspective === "player") return [];
  const { winPct, drawPct, lossPct } = row;
  return perspective === "black"
    ? [lossPct, drawPct, winPct]
    : [winPct, drawPct, lossPct];
}

// Prioritize familiar first moves without implying database frequencies.
const preferred = ["e4", "d4", "Nf3", "c4", "c5", "e5", "e6", "c6", "d5", "Nf6", "Nc6"];
export function bookMoves(fen: string, names: Record<string, string>) {
  const rank = (san: string) => {
    const index = preferred.indexOf(san);
    return index < 0 ? preferred.length : index;
  };
  return new Chess(fen).moves({ verbose: true })
    .filter(move => names[openingKey(move.after)])
    .sort((a, b) => rank(a.san) - rank(b.san));
}
