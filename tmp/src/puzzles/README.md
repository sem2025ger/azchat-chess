# ChessAZ puzzle trainer — stage 1

Desktop only (1024 CSS px and up), opt-in with `VITE_PUZZLES=true` (default off).
The route is separate from Home, Analysis, game state, Stockfish, sockets and the
Schachspur archive. It reuses the existing ChessBoard and chess.js without
changing either. At narrow desktop heights the board scales so the position and
four review controls fit without page scrolling. Six interface languages.

## Public offline catalog

Source: [Lichess open database, Puzzles](https://database.lichess.org/#puzzles),
released under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
The archived source was 6,217,718 CSV rows. The compressed download SHA-256,
quality criteria, rating bounds and exact per-bucket counts are pinned in
`data/manifest.json`. The catalog contains 5,400 distinct puzzles (180 per
level/topic; 30 combinations). This is a fixed curated launch catalog, not the
whole Lichess database or an adaptive rating model. Ratings are **puzzle ratings**,
not player Elo. Nothing is fetched from Lichess during training.

Filters: popularity ≥75, number of plays ≥30, rating deviation ≤110.
Initial difficulty bands: 600–1299, 1300–1899, 1900+. They are configurable in
the offline importer and are not claims about a player's formal title.
Open lines uses the discovered attack/check tags; king attack uses exposed king
or kingside/queenside attack tags. Endgame means tactical endgame positions.
Curated studies are explicitly deferred, not masqueraded as ordinary puzzles.
Mixed has its own naturally varied pool. Each bucket contains 180 validated
unique starting positions; the trainer uses a random series of 20 distinct IDs
and excludes the previous series in that same bucket when it is the last series.
Repeating a series restores precisely its recorded IDs and order.

Rebuild the catalog offline from the official compressed CSV:
1. From repository root: `python3 tmp/scripts/selectLichessPuzzles.py /path/to/lichess_db_puzzle.csv.zst /tmp/puzzle-candidates.json`
2. From `tmp/`: `node scripts/buildPuzzleCatalog.mjs /tmp/puzzle-candidates.json`
3. From `tmp/`: `node --test tests/puzzlesCore.test.mjs tests/puzzles.browser.test.mjs`

The select script uses Python standard library and local zstd CLI (no added
runtime dependencies), stable independent hash sampling per topic/level. The
build script validates **every retained UCI move**, including the initial
opponent ply and all alternating solution plies, and validates mate lengths
and checkmate. Any legal mating move solves immediately on any solver turn
and in any theme, including alternatives to the stored line. Non-mating
moves must follow the stored solution; no engine or AI is called.
The frontend uses same-origin static JSON, only for the chosen level after
Start. Failed catalog fetches can be retried. No account data, external puzzle
requests, database migrations, or paid API are necessary. Last series and
the Berlin-day distinct solved counter are local to the browser. Revealed
solutions never increase that counter. No rating, achievements, coach,
or Club Board integration in this stage.
