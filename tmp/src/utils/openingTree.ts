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
