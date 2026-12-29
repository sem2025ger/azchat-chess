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

// Drive the actual state machine to the requested solver turn, not a mocked board.
function atSolverTurn(puzzle, index) {
  let state=newAttempt(puzzle);
  for(let i=1;i<index;i+=2){
    const uci=puzzle.line[i];
    const result=attemptMove(state,uci.slice(0,2),uci.slice(2,4),uci[4]);
    assert.ok(result.accepted,puzzle.id+' canonical move '+uci);
    assert.equal(result.attempt.phase,'reply');
    state=opponentReply(result.attempt);
  }
  assert.equal(state.phase,'active');
  return state;
}
function assertMate(state, uci) {
  const {puzzle,played}=state;
  const before=gameAt(puzzle,played);
  const expected=applyUci(before,uci);
  assert.match(expected.san,/#$/);
  const result=attemptMove(state,uci.slice(0,2),uci.slice(2,4),uci[4]);
  assert.ok(result.accepted,puzzle.id+' must accept '+uci+' at ply '+(played.length+1));
  assert.equal(result.attempt.phase,'solved');
  assert.equal(result.attempt.feedback,'correct');
  assert.deepEqual(result.attempt.played,[...played,uci]);
  assert.equal(result.attempt.review,played.length+1);
  assert.equal(opponentReply(result.attempt),result.attempt,'no opponent reply after mate');
  assert.equal(gameAt(puzzle,result.attempt.played).fen(),before.fen());
  assert.ok(gameAt(puzzle,result.attempt.played).isCheckmate());
  assert.equal(reviewAt(result.attempt,0).review,0);
  assert.equal(reviewAt(result.attempt,999).review,played.length+1);
  assert.equal(attemptMove(result.attempt,uci.slice(0,2),uci.slice(2,4),uci[4]).accepted,false);
}
test('83oXW: Rf8# and the canonical Qf6# both solve the same mate-in-two',()=>{
  const puzzle=decodePuzzle('83oXW',pools.beginner.rows['83oXW']);
  const state=atSolverTurn(puzzle,3);
  assert.deepEqual(state.played,['c1c8','g8f7']);
  for(const [uci,san] of [['c8f8','Rf8#'],['g5f6','Qf6#']]){
    assert.equal(applyUci(gameAt(puzzle,state.played),uci).san,san);
    assertMate(state,uci);
  }
});
test('OOaP9: alternative final mate in a real mate-in-three',()=>{
  const puzzle=decodePuzzle('OOaP9',pools.beginner.rows['OOaP9']);
  assert.ok(puzzle.themes.includes('mateIn3'));
  assert.notEqual(puzzle.line[5],'h6g7');
  assertMate(atSolverTurn(puzzle,5),'h6g7');
});
test('mate acceptance is independent of mateIn tags; a legal non-mating alternative remains wrong',()=>{
  // Synthetic legal continuation derived from a verified position: no catalog
  // edits. Deliberately omit mateIn tags and extend the line with Rd8 b6 Rf8#,
  // so an immediate Rf8# also proves an early mate suppresses a pending reply.
  const source=decodePuzzle('83oXW',pools.beginner.rows['83oXW']);
  const puzzle={...source,id:'untagged-fixture',themes:['endgame','short'],line:[...source.line.slice(0,3),'c8d8','b7b6','d8f8']};
  assert.ok(!puzzle.themes.some(tag=>tag.startsWith('mateIn')));
  assert.ok(gameAt(puzzle,puzzle.line.slice(1)).isCheckmate());
  const state=atSolverTurn(puzzle,3);
  assert.ok(state.played.length+1<puzzle.line.length-1);
  assertMate(state,'c8f8');
  const board=gameAt(puzzle,state.played);
  const wrong=board.moves({verbose:true}).find(m=>m.lan!==puzzle.line[3]&&!m.san.endsWith('#'));
  assert.ok(wrong);
  const missed=attemptMove(state,wrong.from,wrong.to,wrong.promotion);
  assert.equal(missed.accepted,false);
  assert.equal(missed.attempt.phase,'active');
  assert.equal(missed.attempt.feedback,'wrong');
  assert.deepEqual(missed.attempt.played,state.played);
});
test('whole catalog: every legal checkmate at every stored solver turn solves immediately',t=>{
  let turns=0,mates=0,alternates=0;
  const oldDefect={beginner:0,medium:0,professional:0};
  for(const level of LEVELS)for(const [id,row] of Object.entries(pools[level].rows)){
    const puzzle=decodePuzzle(id,row);
    let state=newAttempt(puzzle),affected=false;
    for(let i=1;i<puzzle.line.length;i+=2){
      ++turns;
      assert.equal(state.phase,'active');
      const board=gameAt(puzzle,state.played);
      const legalMates=board.moves({verbose:true}).filter(m=>m.san.endsWith('#'));
      for(const move of legalMates){
        ++mates;
        if(move.lan!==puzzle.line[i]){
          ++alternates;
          if(i!==1||!puzzle.themes.includes('mateIn1'))affected=true;
        }
        assertMate(state,move.lan);
      }
      const uci=puzzle.line[i];
      const result=attemptMove(state,uci.slice(0,2),uci.slice(2,4),uci[4]);
      assert.ok(result.accepted,id+' canonical '+uci);
      state=result.attempt;
      if(i<puzzle.line.length-1)state=opponentReply(state);
    }
    assert.equal(state.phase,'solved');
    if(affected)oldDefect[level]++;
  }
  assert.equal(turns,12954);
  assert.equal(mates,2446);
  assert.equal(alternates,176);
  assert.deepEqual(oldDefect,{beginner:49,medium:52,professional:19});
  t.diagnostic(`5400 puzzles; ${turns} solver turns; ${mates} legal mates; ${alternates} noncanonical mating moves; 120 previously affected puzzles`);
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
