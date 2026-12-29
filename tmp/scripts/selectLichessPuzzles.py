#!/usr/bin/env python3
"""Offline deterministic sampling of Lichess's CC0 puzzle export.

Run: python3 tmp/scripts/selectLichessPuzzles.py path/to/lichess_db_puzzle.csv.zst /tmp/puzzle-candidates.json
Requires the zstd CLI; nothing is downloaded or used at runtime.
"""
import csv
import hashlib
import heapq
import io
import json
import subprocess
import sys
from pathlib import Path

SOURCE, OUTPUT = map(Path, sys.argv[1:])
THEMES = {
    "mixed": None,
    "fork": {"fork"},
    "pin": {"pin"},
    "openLines": {"discoveredAttack", "discoveredCheck"},
    "defender": {"capturingDefender"},
    "kingAttack": {"exposedKing", "kingsideAttack", "queensideAttack"},
    "mate1": {"mateIn1"},
    "mate2": {"mateIn2"},
    "mate3": {"mateIn3"},
    "endgame": {"endgame"},
}
LIMIT = 240  # reserve candidates; the legal-line validator retains 180 per bucket
heaps = {}
n = 0
with subprocess.Popen(["zstd", "-dc", str(SOURCE)], stdout=subprocess.PIPE) as proc:
    rows = csv.DictReader(io.TextIOWrapper(proc.stdout, encoding="utf-8"))
    required = {"PuzzleId", "FEN", "Moves", "Rating", "RatingDeviation", "Popularity", "NbPlays", "Themes"}
    if not required.issubset(rows.fieldnames or []):
        raise ValueError("Unexpected Lichess export header")
    for row in rows:
        n += 1
        rating, deviation, popularity, plays = (int(row[k]) for k in ("Rating", "RatingDeviation", "Popularity", "NbPlays"))
        if popularity < 75 or plays < 30 or deviation > 110 or rating < 600:
            continue
        level = "beginner" if rating < 1300 else "medium" if rating < 1900 else "professional"
        tags = set(row["Themes"].split())
        matches = [name for name, tagset in THEMES.items() if tagset is None or tagset & tags]
        # Independent stable hash per bucket avoids an ID-order bias.
        for name in matches:
            bucket = f"{level}/{name}"
            priority = int.from_bytes(hashlib.blake2b((bucket + ":" + row["PuzzleId"]).encode(), digest_size=8).digest(), "big")
            h = heaps.setdefault(bucket, [])
            if len(h) < LIMIT or priority < -h[0][0]:
                item = [-priority, row["PuzzleId"], [row["PuzzleId"], row["FEN"], row["Moves"], rating, deviation, popularity, plays, row["Themes"]]]
                if len(h) < LIMIT:
                    heapq.heappush(h, item)
                else:
                    heapq.heapreplace(h, item)
    if proc.wait() != 0:
        raise RuntimeError("Incomplete or corrupt zstd source")
out = {bucket: [item[2] for item in sorted(values, reverse=True)] for bucket, values in sorted(heaps.items())}
sha = hashlib.sha256()
with SOURCE.open("rb") as f:
    for chunk in iter(lambda: f.read(1024 * 1024), b""):
        sha.update(chunk)
OUTPUT.write_text(json.dumps({"sourceSha256": sha.hexdigest(), "sourceRows": n, "buckets": out}, separators=(",", ":")), encoding="utf-8")
print("Read", n, "source rows; candidates per bucket:", {k: len(v) for k, v in out.items()}, flush=True)
