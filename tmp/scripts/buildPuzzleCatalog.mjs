/** Validate the full Lichess lines (including setup ply) using the existing chess.js.
 *  Run in tmp/: node scripts/buildPuzzleCatalog.mjs /tmp/puzzle-candidates.json
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { Chess } from 'chess.js';
import { fileURLToPath } from 'node:url';
const source = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const dest = new URL('../src/puzzles/data/', import.meta.url);
mkdirSync(fileURLToPath(dest), { recursive: true });
const levels = ['beginner', 'medium', 'professional'];
const themes = ['mixed', 'fork', 'pin', 'openLines', 'defender', 'kingAttack', 'mate1', 'mate2', 'mate3', 'endgame'];
const pools = Object.fromEntries(levels.map(level => [level, { rows: {}, byTheme: {} }]));
const counts = {};
const invalid = [];
let checked = 0;
const validate = (row) => {
  const [id, fen, solution, rating, deviation, popularity, plays, tags] = row;
  const line = solution.split(' ');
  if (!id || line.length < 2 || line.length % 2 !== 0 ||
      !Number.isInteger(rating) || deviation > 110 || popularity < 75 || plays < 30) return null;
  try {
    const game = new Chess(fen);
    let initial;
    line.forEach((uci, index) => {
      if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) throw new Error('bad UCI');
      game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), ...(uci.length === 5 ? { promotion: uci[4] } : {}) });
      if (index === 0) initial = game.fen().split(' ').slice(0, 4).join(' ');
    });
    const themeTags = tags.split(' ');
    for (const n of [1, 2, 3]) if (themeTags.includes('mateIn' + n) && (!game.isCheckmate() || line.length !== n * 2)) return null;
    return initial;
  } catch { return null; }
};
for (const level of levels) {
  const pool = pools[level];
  for (const theme of themes) {
    const candidates = source.buckets[level + '/' + theme] ?? [];
    const ids = [], seenPositions = new Set();
    for (const row of candidates) {
      checked++;
      const initial = validate(row);
      if (!initial) { invalid.push(row[0]); continue; }
      if (seenPositions.has(initial)) continue;
      seenPositions.add(initial);
      const [id, fen, moves, rating, deviation, popularity, plays, tags] = row;
      pool.rows[id] = [fen, moves, rating, deviation, popularity, plays, tags];
      ids.push(id);
      if (ids.length === 180) break;
    }
    if (ids.length < 60) throw new Error('Insufficient validated puzzles: ' + level + '/' + theme + ' ' + ids.length);
    pool.byTheme[theme] = ids;
    counts[level + '/' + theme] = ids.length;
  }
  writeFileSync(new URL(level + '.json', dest), JSON.stringify(pool) + '\n');
}
const manifest = { license: 'CC0-1.0', source: 'https://database.lichess.org/#puzzles', exportUrl: 'https://database.lichess.org/lichess_db_puzzle.csv.zst', sourceSha256: source.sourceSha256, sourceRows: source.sourceRows, quality: { minPopularity: 75, minPlays: 30, maxRatingDeviation: 110 }, ranges: { beginner: [600,1299], medium: [1300,1899], professional: [1900,null] }, counts, unique: Object.fromEntries(levels.map(l => [l,Object.keys(pools[l].rows).length])), checkedCandidates: checked, invalidCandidatesExcluded: invalid.length };
writeFileSync(new URL('manifest.json', dest), JSON.stringify(manifest,null,2) + '\n');
console.log(manifest);
