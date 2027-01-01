import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { Chess, DEFAULT_POSITION } from 'chess.js';
import { loadOpeningCorpus, queryCorpus, practicalAlternative, asPositionGame } from '../src/utils/openingCorpus.ts';
import { openingGame } from '../src/utils/openingTree.ts';
const base=new URL('../public/opening-tree/',import.meta.url);
const manifest=JSON.parse(readFileSync(new URL('manifest.json',base)));
const corpus = await loadOpeningCorpus('https://example.test/data/', async url=>{
  const file=new URL(url).pathname.split('/').at(-1);
  return new Response(readFileSync(new URL(file,base)));
});
test('all licensed shards match manifest, contain unique eligible games and 24,263 real records',()=>{
  assert.equal(corpus.games.length,24263);
  assert.equal(manifest.count,24263);
  assert.equal(manifest.license,'https://creativecommons.org/licenses/by-sa/4.0/');
  for (const f of manifest.files) {
    const raw=readFileSync(new URL(f.name,base));
    assert.equal(createHash('sha256').update(raw).digest('hex'),f.sha256);
    assert.equal(JSON.parse(gunzipSync(raw)).length,f.count);
  }
  assert.deepEqual(Object.keys(manifest.months), Array.from({length:12},(_,i)=>'2026-'+String(i+1).padStart(2,'0')));
  assert.equal(Object.values(manifest.months).reduce((a,b)=>a+b,0),manifest.count);
  assert.equal(manifest.sources.length,12);
  assert.equal(manifest.sourceRecords,407913);
  assert.equal(manifest.months['2026-12'],4069);
  assert.equal(manifest.gamesByDateMonth['2026-12'],3989);
  assert.equal(manifest.sourceSha256['https://database.lichess.org/broadcast/lichess_db_broadcast_2026-12.pgn.zst'],'990784db2a030f9be9ad11816a7bf02e3611320ccc02f17088b0f7b7acf177c6');
  assert.equal(manifest.excludedInvalid,0);
  for (const url of manifest.sources) {
    assert.match(url,/^https:\/\/database\.lichess\.org\/broadcast\/lichess_db_broadcast_2026-\d{2}\.pgn\.zst$/);
    assert.match(manifest.sourceSha256[url],/^[a-f0-9]{64}$/);
  }
  assert.equal(new Set(corpus.games.map(g=>[g[10],g[11],g[5],g[7],g[8]].join('|'))).size,manifest.count);
  const months={};
  for (const g of corpus.games) {
    assert.match(g[5],/^2026\.\d{2}\.\d{2}$/);
    assert.ok(g[8].split(' ').length>=2,'technical one-ply game excluded');
    const month=g[5].slice(0,7).replace('.','-');
    months[month]=(months[month]||0)+1;
  }
  assert.deepEqual(months,manifest.gamesByDateMonth);
  assert.deepEqual(Object.keys(months).sort(),Array.from({length:12},(_,i)=>'2026-'+String(i+1).padStart(2,'0')));
  assert.equal(new Set(corpus.games.map(g=>g[0])).size,24263);
  for (const g of corpus.games) {
    assert.ok(g[3]>=2400&&g[4]>=2400);
    assert.match(g[0],/^https:\/\/lichess\.org\/broadcast\//);
    assert.match(g[10],/^[1-9]\d{3,}$/);assert.match(g[11],/^[1-9]\d{3,}$/);
    assert.ok(['1-0','1/2-1/2','0-1'].includes(g[7]));
  }
});
test('root and e4 statistics exactly reconcile with actual game records',()=>{
  for (const rating of [2400,2500,2600,2700]) {
    const root=queryCorpus(corpus,DEFAULT_POSITION,rating,'newest');
    assert.equal(root.matches.length,corpus.games.filter(g=>Math.min(g[3],g[4])>=rating).length);
    assert.equal(root.rows.reduce((n,r)=>n+r.count,0),root.continuations);
    for(const row of root.rows) {
      assert.equal(row.count,root.matches.filter(m=>m.game[8].split(' ')[0]===row.san).length);
      assert.equal(row.outcomes.reduce((a,b)=>a+b),row.count);
      assert.doesNotThrow(()=>new Chess().move(row.san,{strict:true}));
    }
  }
  const game=new Chess();game.move('e4');
  const next=queryCorpus(corpus,game.fen(),2400,'strongest');
  assert.ok(next.rows.length>5);
  for(const row of next.rows) {
    assert.doesNotThrow(()=>new Chess(game.fen()).move(row.san,{strict:true}));
    assert.equal(row.score,100*(row.outcomes[2]+row.outcomes[1]/2)/row.count);
  }
  for(const match of next.matches.slice(0,20)) {
    const g=asPositionGame(match,game.fen());
    assert.equal(openingGame(game.fen(),g).viewMoveIndex,match.ply);
  }
});
test('different order of moves reaches the same index and unknown positions do not invent statistics',()=>{
  const a=new Chess(),b=new Chess();
  for(const san of ['d4','Nf6','c4','e6'])a.move(san);
  for(const san of ['c4','e6','d4','Nf6'])b.move(san);
  const x=queryCorpus(corpus,a.fen(),2400,'newest'),y=queryCorpus(corpus,b.fen(),2400,'newest');
  assert.ok(x.matches.length>10);
  assert.deepEqual(x.rows,y.rows);
  const empty=queryCorpus(corpus,'8/8/8/8/8/8/4k3/6K1 w - - 0 1',2400,'newest');
  assert.equal(empty.matches.length,0); assert.deepEqual(empty.rows,[]);
});
test('practical alternative abstains from tiny samples and uses side-to-move score',()=>{
  const row=(san,count,score)=>({san,count,score,outcomes:[count,0,0],share:0});
  assert.equal(practicalAlternative([row('e4',100,55),row('d4',19,99)]),null);
  const compare=practicalAlternative([row('e4',100,55),row('d4',30,65)]);
  assert.equal(compare.best.san,'d4'); assert.equal(compare.popular.san,'e4');
  assert.equal(practicalAlternative([row('e4',100,55),row('d4',30,58)]),null);
});
test('loader rejects a corrupt or incomplete shard instead of showing invented totals',async()=>{
  await assert.rejects(loadOpeningCorpus('https://example.test/data/',async url=>{
    return url.endsWith('manifest.json')?Response.json(manifest):new Response('[]');
  }));
});
test('desktop-only entry is restricted to review, never live games',()=>{
  const source=readFileSync(new URL('../src/screens/GameScreen.tsx',import.meta.url),'utf8');
  assert.match(source,/const canExplore = isWideDesktop && mode === 'review' && !isLiveMultiplayer/);
  assert.doesNotMatch(source,/canExplore && !isDesktop/);
});
