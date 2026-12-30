import { Chess } from "chess.js";
import { analysisFromPgn } from "./analysisWorkspace.ts";
import type {
  PositionGame,
  PositionSearchResult,
} from "../services/positions.ts";

export const openingKey = (fen: string) => fen.split(" ", 4).join(" ");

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
