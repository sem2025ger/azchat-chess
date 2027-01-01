import { Chess } from 'chess.js';
import type { PositionGame } from '../services/positions.ts';

export type CorpusGame = [
  sourceUrl: string, white: string, black: string, whiteRating: number,
  blackRating: number, date: string, event: string, result: '1-0' | '1/2-1/2' | '0-1',
  san: string, positions: string, whiteFideId: string, blackFideId: string
];
export type CorpusManifest = {
  version: 1; sources: string[]; license: string; minRating: number; maxPlies: number;
  count: number; sourceRecords: number; indexedPositions: number; excludedNoMoves: number; excludedWithoutFideIds: number; requiresFideIds: true;
  files: { name: string; sha256: string; count: number }[];
};
export type Corpus = { manifest: CorpusManifest; games: CorpusGame[] };
type Outcome = [number, number, number];
export type TreeMove = { san: string; count: number; outcomes: Outcome; share: number; score: number };
export type CorpusMatch = { game: CorpusGame; ply: number };

const posKey = (fen: string) => new Chess(fen).fen().split(' ', 4).join(' ');
export function queryCorpus(corpus: Corpus, fen: string, minimum: number, sort: 'newest' | 'strongest') {
  const marker = '|' + posKey(fen) + '|';
  const matches: CorpusMatch[] = [];
  const moves = new Map<string, Outcome>();
  const totalOutcomes: Outcome = [0, 0, 0];
  let continuations = 0;
  const white = fen.split(' ')[1] === 'w';
  for (const game of corpus.games) {
    if (Math.min(game[3], game[4]) < minimum) continue;
    const at = game[9].indexOf(marker);
    if (at < 0) continue;
    // The earliest occurrence is used, so a repetition never counts a game twice.
    const ply = game[9].slice(0, at).split('|').length - 1;
    matches.push({ game, ply });
    const result = game[7] === '1-0' ? 0 : game[7] === '1/2-1/2' ? 1 : 2;
    totalOutcomes[result]++;
    const move = ply < corpus.manifest.maxPlies ? game[8].split(' ')[ply] : undefined;
    if (!move) continue;
    const counts: Outcome = moves.get(move) ?? [0, 0, 0];
    counts[result]++;
    moves.set(move, counts);
    continuations++;
  }
  const rows = [...moves].map(([san, outcomes]) => {
    const count = outcomes.reduce((a, b) => a + b, 0);
    return { san, count, outcomes, share: 100 * count / continuations,
      score: 100 * (outcomes[white ? 0 : 2] + outcomes[1] / 2) / count };
  }).sort((a,b) => b.count - a.count || a.san.localeCompare(b.san));
  matches.sort((a,b) => sort === 'strongest'
    ? b.game[3] + b.game[4] - a.game[3] - a.game[4] || b.game[5].localeCompare(a.game[5])
    : b.game[5].localeCompare(a.game[5]) || a.game[0].localeCompare(b.game[0]));
  return { rows, matches, outcomes: totalOutcomes, continuations };
}
export function practicalAlternative(rows: TreeMove[]) {
  // A descriptive statistic, not an engine recommendation. Sample floor avoids tiny outliers.
  const popular = rows[0];
  if (!popular || popular.count < 20) return null;
  const best = rows.filter(r => r.count >= 20).sort((a,b) => b.score - a.score || b.count - a.count)[0];
  return best && best.san !== popular.san && best.score >= popular.score + 5 ? { popular, best } : null;
}
export function asPositionGame({ game, ply }: CorpusMatch, fen: string): PositionGame {
  const [sourceUrl, white, black, whiteRating, blackRating, date, event, result, moves] = game;
  const pgn = moves.split(' ').map((san,i) => i % 2 === 0 ? (i / 2 + 1) + '. ' + san : san).join(' ') + ' ' + result;
  const perspective = fen.split(' ')[1] === 'w' ? 'white' : 'black';
  return { id: sourceUrl, pgn, white, black, whiteRating, blackRating, date, event, result, ply,
    perspective, outcome: result === '1/2-1/2' ? 'draw' : (result === '1-0') === (perspective === 'white') ? 'win' : 'loss',
    whiteFideId: game[10], blackFideId: game[11], source: 'Lichess Broadcast', sourceUrl,
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/' };
}

let cached: Promise<Corpus> | undefined;
async function decodeShard(response: Response) {
  if (!response.ok) throw Error('corpus shard unavailable');
  const bytes = new Uint8Array(await response.arrayBuffer());
  const raw = bytes[0] === 31 && bytes[1] === 139
    ? await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
    : new TextDecoder().decode(bytes);
  const rows: unknown = JSON.parse(raw);
  if (!Array.isArray(rows) || rows.some(row => !Array.isArray(row) || row.length !== 12 ||
    typeof row[0] !== 'string' || !/^https:\/\/lichess\.org\/broadcast\/[^\s]+$/.test(row[0]) || !/^[1-9]\d{3,}$/.test(row[10]) || !/^[1-9]\d{3,}$/.test(row[11]) || typeof row[8] !== 'string' || typeof row[9] !== 'string' ||
    !['1-0','1/2-1/2','0-1'].includes(row[7]) || !Number.isInteger(row[3]) || !Number.isInteger(row[4])))
    throw Error('invalid corpus shard');
  return rows as CorpusGame[];
}
export function loadOpeningCorpus(base = '/opening-tree/', fetchImpl: typeof fetch = fetch): Promise<Corpus> {
  if (fetchImpl !== fetch || base !== '/opening-tree/') return readCorpus(base, fetchImpl);
  if (!cached) cached = readCorpus(base, fetchImpl).catch(error => { cached = undefined; throw error; });
  return cached;
}
async function readCorpus(base: string, fetchImpl: typeof fetch): Promise<Corpus> {
  const response = await fetchImpl(base + 'manifest.json');
  if (!response.ok) throw Error('corpus manifest unavailable');
  const manifest: CorpusManifest = await response.json();
  if (manifest.version !== 1 || manifest.requiresFideIds !== true || manifest.minRating !== 2400 || manifest.maxPlies !== 40 ||
      !Number.isInteger(manifest.count) || manifest.count < 1 || manifest.count > 30000 ||
      !Array.isArray(manifest.files) || manifest.files.length > 70 ||
      manifest.files.some(f => !/^corpus-\d{2}\.json\.gz$/.test(f.name) || !Number.isInteger(f.count) || f.count < 1))
    throw Error('invalid corpus manifest');
  const parts = await Promise.all(manifest.files.map(async f => {
    const games = await decodeShard(await fetchImpl(base + f.name));
    if (games.length !== f.count) throw Error('incomplete corpus');
    return games;
  }));
  const games = parts.flat();
  if (games.length !== manifest.count || new Set(games.map(g => g[0])).size !== games.length)
    throw Error('incomplete or duplicate corpus');
  return { manifest, games };
}
