import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Chess, DEFAULT_POSITION } from "chess.js";
import {
  openingKey,
  bookMoves,
  openingMove,
  openingGame,
  captureOpeningTreeReturn,
  stepOpeningTreeView,
  whiteDrawBlack,
} from "../src/utils/openingTree.ts";
import { analysisFromMoves, playAnalysisMoveAtView } from "../src/utils/analysisWorkspace.ts";
import { createPositionSearchApi } from "../src/services/positions.ts";

test("moves from a historical position use the same review branch as the board", () => {
  const game = new Chess();
  game.move("e4");
  const fen = game.fen();
  game.move("e5");
  const branch = playAnalysisMoveAtView(
    ["e4", "e5"],
    [DEFAULT_POSITION, fen, game.fen()],
    1,
    ...openingMove(fen, "c5"),
  );
  assert.deepEqual(branch.analysis.moveHistory, ["e4", "c5"]);
  assert.throws(() => openingMove(fen, "e4"));
});
test("PGN must match the requested position and exact ply", () => {
  const game = new Chess();
  game.move("e4");
  const record = { pgn: "1. e4 e5 2. Nf3 Nc6 *", ply: 1 };
  assert.equal(openingGame(game.fen(), record).viewMoveIndex, 1);
  for (const ply of [-1, 0, 2, 6])
    assert.throws(() => openingGame(game.fen(), { ...record, ply }));
  assert.throws(() => openingGame(game.fen(), { ...record, pgn: "bad" }));
});
test("black to move keeps white at the left of the result bar", () => {
  const row = { winPct: 43, drawPct: 30, lossPct: 27 };
  assert.deepEqual(whiteDrawBlack(row, "black"), [27, 30, 43]);
  assert.deepEqual(whiteDrawBlack(row, "white"), [43, 30, 27]);
});
test("Spanish opening matches the board including castling rights", () => {
  const book = JSON.parse(
    readFileSync(
      new URL("../src/components/analysis/openingIndex.json", import.meta.url),
    ),
  );
  const game = new Chess();
  for (const move of "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7".split(" "))
    game.move(move);
  const key = openingKey(game.fen());
  assert.match(book[key], /^C8[0-9] .*Ruy Lopez/);
  assert.notEqual(key, openingKey(game.fen().replace(" kq ", " - ")));
});
test("position API forwards cancellation and respects the selected scope", async () => {
  const signal = new AbortController().signal;
  const api = createPositionSearchApi("https://example.test", (url, opts) => {
    assert.equal(url.searchParams.get("scope"), "nrw");
    assert.equal(url.searchParams.get("fen"), DEFAULT_POSITION);
    assert.equal(opts.signal, signal);
    return Response.json({ games: [], nextMoves: [], total: 0 });
  });
  assert.equal(
    (
      await api.search(
        { fen: DEFAULT_POSITION, scope: "nrw", side: "any", fideId: "" },
        "test",
        signal,
      )
    ).total,
    0,
  );
});

test("offline tree follows legal continuations and stops outside the book", () => {
  const book = JSON.parse(readFileSync(
    new URL("../src/components/analysis/openingIndex.json", import.meta.url),
  ));
  const game = new Chess();
  for (const san of ["e4", "c5", "Nf3", "d6", "d4"]) {
    const next = bookMoves(game.fen(), book).find(move => move.san === san);
    assert.ok(next, san);
    game.move(next);
    assert.equal(game.fen(), next.after);
  }
  assert.deepEqual(bookMoves(game.fen(), {}), []);
});

test("tree navigation moves within the existing line and never invents a continuation", () => {
  assert.equal(stepOpeningTreeView(-1, 0, "back"), -1);
  assert.equal(stepOpeningTreeView(-1, 0, "forward"), -1);
  assert.equal(stepOpeningTreeView(-1, 0, "first"), -1);
  assert.equal(stepOpeningTreeView(-1, 4, "forward"), -1);
  assert.equal(stepOpeningTreeView(-1, 4, "back"), 3);
  assert.equal(stepOpeningTreeView(3, 4, "forward"), -1);
  assert.equal(stepOpeningTreeView(1, 4, "first"), 0);
  assert.equal(stepOpeningTreeView(-1, 4, "first"), 0);
  assert.equal(stepOpeningTreeView(0, 4, "back"), 0);
  assert.equal(stepOpeningTreeView(0, 4, "forward"), 1);
});

test("tree first goes to custom analysis FEN and forward uses only the new branch", () => {
  const root = new Chess();
  root.move("e4");
  const fen = root.fen();
  const c5 = playAnalysisMoveAtView([], [fen], -1, ...openingMove(fen, "c5")).analysis;
  const branch = playAnalysisMoveAtView(c5.moveHistory, c5.positionHistory, 0, ...openingMove(fen, "e5")).analysis;
  const first = stepOpeningTreeView(-1, branch.moveHistory.length, "first");
  const end = stepOpeningTreeView(first, branch.moveHistory.length, "forward");
  assert.equal(first, 0);
  assert.equal(branch.positionHistory[first], fen);
  assert.equal(end, -1);
  assert.deepEqual(branch.moveHistory, ["e5"]);
  assert.notEqual(branch.game.fen(), c5.game.fen());
  assert.equal(stepOpeningTreeView(end, branch.moveHistory.length, "forward"), -1);
});


test("opening tree has no conditional debut title or verbose archive header that shifts the controls", () => {
  const source = readFileSync(new URL("../src/components/analysis/OpeningTree.tsx", import.meta.url), "utf8");
  const corpus = readFileSync(new URL("../src/components/analysis/BroadcastTree.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../src/components/analysis/openingTree.css", import.meta.url), "utf8");
  const game = readFileSync(new URL("../src/screens/GameScreen.tsx", import.meta.url), "utf8");
  assert.match(source, /<div className="az-opening">\s*<div className="az-filter az-history-row">/);
  assert.doesNotMatch(source, /<h3>\{title\}<\/h3>/);
  assert.doesNotMatch(corpus, /className="az-corpus-meta"/);
  assert.match(corpus, /<footer className="az-source"><a title=/);
  assert.match(css, /\.az-opening button:not\(:disabled\):active\s*\{\s*border-color:#b8b2a1;/);
  assert.match(css, /\.az-opening \.az-engine-label \{ font-size: 17px; line-height: 18px; \}/);
  assert.match(css, /#analysis-opening-tree\s*\{[^}]*scrollbar-gutter:\s*stable;[^}]*overflow-anchor:\s*none;/);
  assert.match(game, /\{!showTree && treeRestoreButton\}[\s\S]*?<OpeningTree[\s\S]*?\{showTree && treeRestoreButton\}/);
});


test("example return uses the current Spanish position and preserves the exact filters, not an earlier branch", () => {
  const moves = ["e4", "e5", "Nf3", "Nc6", "Bb5"];
  const selection = {source:"broadcast",scope:"all",archiveSort:"newest",broadcastRating:2500,broadcastSort:"strongest"};
  const earlier = captureOpeningTreeReturn({moves:["e4"],start:DEFAULT_POSITION,view:-1,title:""});
  const current = captureOpeningTreeReturn({moves,start:DEFAULT_POSITION,view:-1,title:"",selection});
  const viewedGame = openingGame(analysisFromMoves(current.moves,current.start).game.fen(),{pgn:"1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *",ply:5});
  assert.equal(viewedGame.viewMoveIndex,5);
  moves.push("a6"); selection.broadcastRating=2700;
  assert.deepEqual(current.moves,["e4","e5","Nf3","Nc6","Bb5"]);
  assert.equal(current.selection.broadcastRating,2500);
  assert.equal(current.selection.broadcastSort,"strongest");
  assert.notEqual(analysisFromMoves(earlier.moves,earlier.start).game.fen(),analysisFromMoves(current.moves,current.start).game.fen());
  const source = readFileSync(new URL("../src/screens/GameScreen.tsx", import.meta.url), "utf8");
  assert.match(source,/onGame=\{\(parsed, record, selection\) => \{\s*const restore = treeSnapshot\(selection\)/);
  assert.match(source,/setTreeInitialSelection\(treeReturn.selection\)/);
  assert.match(source,/viewMoveIndex !== -1 && viewMoveIndex < moveHistory.length\) setTreeReturn\(treeReturn \|\| treeSnapshot\(\)\)/);
  assert.match(source,/treeRestoreButton = treeReturn && <button type="button" className="w-full min-h-12/);
  assert.match(source,/<ChevronLeft size=\{24\} aria-hidden="true" className="shrink-0" \/>/);
});

test("example return preserves a custom root and a historical view without truncating forward history", () => {
  const root = new Chess(); root.move("e4");
  const snapshot = captureOpeningTreeReturn({moves:["c5","Nf3","d6"],start:root.fen(),view:1,title:"Example",players:{white:"White",black:"Black"}});
  const restored = analysisFromMoves(snapshot.moves,snapshot.start);
  assert.equal(restored.positionHistory[snapshot.view],new Chess(root.fen()).move("c5").after);
  assert.equal(stepOpeningTreeView(snapshot.view,snapshot.moves.length,"forward"),2);
  assert.equal(snapshot.players.white,"White");
});
