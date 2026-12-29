import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Chess } from 'chess.js';
import { LEVELS, THEMES, SERIES_LENGTH, decodePuzzle, gameAt, newAttempt, attemptMove, opponentReply, reveal, reviewAt, hintSquare, terminal, pickSeries, validSeries, berlinDay, applyUci } from '../src/puzzles/core.ts';
import { puzzleCopy } from '../src/puzzles/copy.ts';

const pool = level => JSON.parse(readFileSync(new URL('../src/puzzles/data/'+level+'.json',import.meta.url), 'utf8'));
const pools = Object.fromEntries(LEVELS.map(level=>[level,pool(level)]));
const tagsByTheme = { mixed:[], fork:['fork'], pin:['pin'], openLines:['discoveredAttack','discoveredCheck'], defender:['capturingDefender'], kingAttack:['exposedKing','kingsideAttack','queensideAttack'], mate1:['mateIn1'], mate2:['mateIn2'], mate3:['mateIn3'], endgame:['endgame'] };
const all = LEVELS.flatMap(level=>Object.entries(pools[level].rows).map(([id,row])=>decodePuzzle(id,row)));

test('official CC0 data has 5400 distinct validated puzzles and 180 real choices in every level and theme', () => {
  const manifest=JSON.parse(readFileSync(new URL('../src/puzzles/data/manifest.json',import.meta.url),'utf8'));
  assert.equal(manifest.license,'CC0-1.0');
  assert.equal(all.length,5400);
  assert.equal(new Set(all.map(p=>p.id)).size,5400);
  for(const level of LEVELS){
    const p=pools[level];
    for(const theme of THEMES){
      assert.equal(p.byTheme[theme].length,180);
      assert.equal(new Set(p.byTheme[theme]).size,180);
      const positions=new Set();
      for(const id of p.byTheme[theme]){
        const row=p.rows[id];const puzzle=decodePuzzle(id,row);
        assert.ok(row[3]<=110&&row[4]>=75&&row[5]>=30);
        assert.ok(level==='beginner'?puzzle.rating>=600&&puzzle.rating<1300:level==='medium'?puzzle.rating>=1300&&puzzle.rating<1900:puzzle.rating>=1900);
        assert.ok(!tagsByTheme[theme].length||tagsByTheme[theme].some(tag=>puzzle.themes.includes(tag)));
        assert.ok(puzzle.line.length>=2&&puzzle.line.length%2===0);
        const initial=gameAt(puzzle,[]);
        assert.notEqual(new Chess(puzzle.fen).turn(),initial.turn());
        const startFen=initial.fen().split(' ').slice(0,4).join(' ');
        assert.ok(!positions.has(startFen));positions.add(startFen);
        const end=gameAt(puzzle,puzzle.line.slice(1));
        for(const n of [1,2,3]) if(puzzle.themes.includes('mateIn'+n))assert.ok(end.isCheckmate()&&puzzle.line.length===2*n);
      }
    }
  }
});

test('twenty unique puzzles, new series excludes previous, repeat preserves ordered ids',()=>{
  for(const level of LEVELS)for(const theme of THEMES){
    const ids=pools[level].byTheme[theme];const first=pickSeries(ids,[],()=>0);
    const second=pickSeries(ids,first,()=>0);
    assert.equal(first.length,SERIES_LENGTH);assert.equal(new Set(first).size,SERIES_LENGTH);
    assert.equal(second.filter(id=>first.includes(id)).length,0);
    const saved={level,theme,ids:first};
    assert.ok(validSeries(saved));assert.deepEqual(JSON.parse(JSON.stringify(saved)).ids,first);
    assert.ok(!validSeries({...saved, ids:Array(SERIES_LENGTH).fill(first[0])}));
  }
});

test('wrong legal move leaves position intact; correct multi-ply line plays opponent reply and locks review until solved',()=>{
  const puzzle=all.find(p=>p.line.length>=6&&gameAt(p,[]).moves({verbose:true}).some(m=>m.lan!==p.line[1]));
  let state=newAttempt(puzzle);const board=gameAt(puzzle,[]);const wrong=board.moves({verbose:true}).find(m=>m.lan!==puzzle.line[1]&&!puzzle.themes.includes('mateIn1'));
  const missed=attemptMove(state,wrong.from,wrong.to,wrong.promotion);
  assert.equal(missed.accepted,false);assert.equal(missed.attempt.feedback,'wrong');assert.deepEqual(missed.attempt.played,[]);
  assert.equal(gameAt(puzzle,missed.attempt.played).fen(),board.fen());
  assert.equal(reviewAt(state,1),state);
  const hinted={...state,hint:true};assert.deepEqual(hintSquare(hinted),[puzzle.line[1].slice(0,2)]);
  for(let i=1;i<puzzle.line.length;i+=2){
    let uci=puzzle.line[i];const result=attemptMove(state,uci.slice(0,2),uci.slice(2,4),uci[4]);assert.ok(result.accepted);state=result.attempt;
    if(i<puzzle.line.length-1){
      assert.equal(state.phase,'reply');assert.equal(attemptMove(state,'a1','a2').accepted,false);
      state=opponentReply(state);assert.equal(state.phase,'active');
      assert.equal(state.played.at(-1),puzzle.line[i+1]);
      assert.equal(gameAt(puzzle,state.played).turn(),board.turn());
    }
  }
  assert.equal(state.phase,'solved');assert.ok(terminal(state));
  assert.equal(reviewAt(state,-10).review,0);assert.equal(reviewAt(state,999).review,state.played.length);
  assert.equal(gameAt(puzzle,state.played,0).fen(),board.fen());
  assert.equal(attemptMove(state,'a1','a2').accepted,false);
});

test('reveal provides whole canonical solution without marking solved',()=>{
  const p=all.find(p=>p.line.length>=6);
  let s=newAttempt(p);s=reveal(s);
  assert.equal(s.phase,'revealed');assert.deepEqual(s.played,p.line.slice(1));assert.equal(s.review,s.played.length);
  assert.equal(gameAt(p,s.played).fen(),gameAt(p,p.line.slice(1)).fen());
  assert.equal(reveal(s),s);
});

test('any alternate legal mate-in-one wins, but other moves never do',()=>{
  let found;
  for(const p of all.filter(p=>p.themes.includes('mateIn1'))){
    const b=gameAt(p,[]);
    const alternate=b.moves({verbose:true}).find(m=>m.lan!==p.line[1]&&m.san.endsWith('#'));
    if(alternate){found={p,alternate};break;}
  }
  assert.ok(found,'catalog includes alternate-mate example');
  const {p,alternate}=found;
  const s=attemptMove(newAttempt(p),alternate.from,alternate.to,alternate.promotion);
  assert.equal(s.attempt.phase,'solved');assert.equal(s.accepted,true);
  assert.ok(gameAt(p,s.attempt.played).isCheckmate());assert.equal(s.attempt.played[0],alternate.lan);
});

test('white and black, underpromotion and castling are validated using the existing chess library',()=>{
  const found={w:false,b:false,promotion:false,castle:false};
  for(const p of all){
    const b=gameAt(p,[]);found[b.turn()]=true;
    for(const uci of p.line.slice(1)){
      const m=applyUci(b,uci);
      if(m.promotion&&m.promotion!=='q')found.promotion=true;
      if(m.isKingsideCastle()||m.isQueensideCastle())found.castle=true;
    }
    if(Object.values(found).every(Boolean))break;
  }
  assert.deepEqual(found,{w:true,b:true,promotion:true,castle:true});
});

test('all six languages have all nonempty copy; Berlin date changes at midnight and DST',()=>{
  const languages=['de','en','az','tr','ua','ru'];
  for(const language of languages){
    const copy=puzzleCopy(language);
    assert.equal(Object.keys(copy).length,Object.keys(puzzleCopy('en')).length);
    assert.ok(Object.values(copy).every(x=>typeof x==='string'&&x.length>0),language);
  }
  assert.equal(berlinDay(new Date('2026-12-28T22:59:59Z')),'2026-12-28');
  assert.equal(berlinDay(new Date('2026-12-28T23:00:00Z')),'2026-12-29');
  assert.equal(berlinDay(new Date('2026-03-29T22:00:00Z')),'2026-03-30');
  assert.equal(berlinDay(new Date('2026-10-25T23:00:00Z')),'2026-10-26');
});
