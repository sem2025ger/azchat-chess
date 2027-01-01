# ChessAZ Opening Tree: Lichess Broadcast sample, full 2026

Data attribution: **Lichess Broadcast**, https://database.lichess.org/#broadcasts.
The selection and derived data files are licensed under **CC BY-SA 4.0**:
https://creativecommons.org/licenses/by-sa/4.0/. This is a separate dataset, not the application source licence.

All twelve 2026 monthly broadcast exports (January–December) were used. This is a filtered tournament sample of publicly recorded games, not every chess game worldwide or a classical-only database. The source export month may differ from the actual game date.

Changes made: selected legal standard games with recorded completed results, recorded game dates within 2026, both published numeric FIDE IDs and both Elo ratings at least 2400; omitted empty and one-ply technical games, annotations, clock metadata, and other headers. Kept full mainline SAN, original public broadcast URL, players, ratings, FIDE IDs, date, event, result; indexed normalized positions to 40 plies including castling rights and legal en passant. Deduplicated by broadcast URL and by signature (white and black FIDE IDs, date, result, full mainline SAN). The resulting dataset has **24,263 games in 54 gzip JSON shards**; 4,069 additional accepted records from the December export, including 3,989 games dated December across all exports. The eligibility filter does not distinguish time controls or assert that all short completed records were played normally.

The manifest records 407,913 parsed source records (official monthly counts sum to 407,912; the February parse counted one additional record), source archives and SHA-256, shard counts and SHA-256, counts by export month and game-date month. Among candidates with both FIDE IDs, 84 outside-year/unknown dates, 108 no-move games, 44 one-ply games and 11 signature duplicates were excluded; no invalid PGN was accepted. Each game counts at most once at a position, using the earliest occurrence; move frequencies use continuations in this sample, not the whole Lichess database. Practical alternative compares side-to-move scores only for moves with at least 20 games, never claims an engine recommendation. Empty positions and missing continuations do not receive fabricated statistics.

Regenerate from a repository root with Python 3 and `python-chess`, `zstandard` installed. Download all twelve verified source archives (official filenames or renamed to `2026-MM.pgn.zst`) into `source/`, and download the official checksum list into that same directory from https://database.lichess.org/broadcast/sha256sums.txt. Then:

```sh
python tmp/scripts/build-opening-corpus.py source/2026-*.pgn.zst
```

Source PGN downloads are not embedded. Source archives and SHA-256:
- [lichess_db_broadcast_2026-01.pgn.zst](https://database.lichess.org/broadcast/lichess_db_broadcast_2026-01.pgn.zst): `9abf10d106a8bf5ecd41359825b3bf55c2f124c8a790a380cb98844c2cca5dca`
- [lichess_db_broadcast_2026-02.pgn.zst](https://database.lichess.org/broadcast/lichess_db_broadcast_2026-02.pgn.zst): `ea977569917718b33940ba5379db2adad77d58876c29084294d357f15fe6a31b`
- [lichess_db_broadcast_2026-03.pgn.zst](https://database.lichess.org/broadcast/lichess_db_broadcast_2026-03.pgn.zst): `1a5ad83fc9f440dcdadde17b11cc81a953f4895aaf8b8588470b3078209dc7fc`
- [lichess_db_broadcast_2026-04.pgn.zst](https://database.lichess.org/broadcast/lichess_db_broadcast_2026-04.pgn.zst): `97b036f3a3639ae3be59c1508b1e18c76ac1b2e8fada4587d1b5c5a93c438d5d`
- [lichess_db_broadcast_2026-05.pgn.zst](https://database.lichess.org/broadcast/lichess_db_broadcast_2026-05.pgn.zst): `d212987f7972a70268809ff6c726acff8bf0987161aacd7647b160f8564f6a53`
- [lichess_db_broadcast_2026-06.pgn.zst](https://database.lichess.org/broadcast/lichess_db_broadcast_2026-06.pgn.zst): `65905d611c0d78d90ab57cd9edd3821f4119b46c22b5489fd7e265a74c6767b3`
- [lichess_db_broadcast_2026-07.pgn.zst](https://database.lichess.org/broadcast/lichess_db_broadcast_2026-07.pgn.zst): `714d0eb99f99fca8d791142038b6c59b5ca6a51b3339bd3891a92f4bdffcbf0c`
- [lichess_db_broadcast_2026-08.pgn.zst](https://database.lichess.org/broadcast/lichess_db_broadcast_2026-08.pgn.zst): `e227c35c3207ebade754849c1825982e2717ae82c013013d896778e27be77724`
- [lichess_db_broadcast_2026-09.pgn.zst](https://database.lichess.org/broadcast/lichess_db_broadcast_2026-09.pgn.zst): `27a39d035767a30901b89602f33f2a7b27d4ab5025842071165fa079f8fff1df`
- [lichess_db_broadcast_2026-10.pgn.zst](https://database.lichess.org/broadcast/lichess_db_broadcast_2026-10.pgn.zst): `d9c0c78c7ed8cd200723c9972b01a1cd35fd8568dd4b6324fbcc3ee7c07374c9`
- [lichess_db_broadcast_2026-11.pgn.zst](https://database.lichess.org/broadcast/lichess_db_broadcast_2026-11.pgn.zst): `b6803dbb689344ada45fd0562a4f921a0b344596918774a1dddc09503977812d`
- [lichess_db_broadcast_2026-12.pgn.zst](https://database.lichess.org/broadcast/lichess_db_broadcast_2026-12.pgn.zst): `990784db2a030f9be9ad11816a7bf02e3611320ccc02f17088b0f7b7acf177c6`
