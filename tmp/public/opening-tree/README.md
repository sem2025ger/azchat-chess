# ChessAZ Opening Tree: Lichess Broadcast sample, 2026-10 / 2026-11
Data attribution: **Lichess Broadcast**, https://database.lichess.org/#broadcasts.
The selection and derived data files are licensed under **CC BY-SA 4.0**:
https://creativecommons.org/licenses/by-sa/4.0/. This is a separate dataset, not the application source licence.
Source exports:
- https://database.lichess.org/broadcast/lichess_db_broadcast_2026-10.pgn.zst
- https://database.lichess.org/broadcast/lichess_db_broadcast_2026-11.pgn.zst

Changes made: selected complete standard games with recorded results and both Elo ratings at least 2400 and both published numeric FIDE IDs (engine-only broadcasts excluded); omitted empty games, annotations, clock metadata, other headers. Kept full mainline SAN, original public broadcast URL, players, ratings, FIDE IDs, date, event, result; indexed exact normalized positions up to 40 plies including castling rights and legal en passant. Deduplicated by broadcast game URL. Dataset consists of 4,041 games in 9 gzip JSON shards. The source export dates are not necessarily actual game dates. Each game counts at most once at a position, using the earliest occurrence; move frequencies use continuations in this sample, not the whole Lichess database. Practical alternative compares side-to-move scores only for moves with at least 20 games, never claims an engine recommendation. Empty positions and missing continuations do not receive fabricated statistics.

Regenerate from a repository root with Python 3 and `python-chess`, `zstandard` installed:
```
python tmp/scripts/build-opening-corpus.py october.pgn.zst november.pgn.zst
```
The manifest records shard counts and SHA256 hashes. Source PGN downloads are not embedded.

SHA256 of source archives:
- October: `d9c0c78c7ed8cd200723c9972b01a1cd35fd8568dd4b6324fbcc3ee7c07374c9`
- November: `b6803dbb689344ada45fd0562a4f921a0b344596918774a1dddc09503977812d`
