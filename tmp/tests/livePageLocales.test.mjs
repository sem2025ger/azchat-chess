import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { translations } from '../src/translations.ts';

const filenames = ['screens/GameScreen.tsx', 'screens/LiveGameView.tsx', 'components/ChessBoard.tsx', 'components/GameResultDialog.tsx'];
test('live game UI keys are complete across all shipping locales', () => {
  const keys = new Set(Object.keys(translations).filter(k => /^(game\.(?:live|liveMove|result|tabs|navigation|analysis|draw|resign|connection|moveRejected)(\.|$)|profile\.unrated$)/.test(k)));
  for (const f of filenames) {
    let source;
    try { source = readFileSync(new URL('../src/'+f, import.meta.url), 'utf8'); }
    catch (error) { if (f === 'screens/LiveGameView.tsx' && error.code === 'ENOENT') continue; throw error; }
    for (const match of source.matchAll(/['"]((?:game|profile)\.[\w.]+)['"]/g)) keys.add(match[1]);
  }
  for (const key of keys) for (const lang of ['en','ru','az','de','tr','ua'])
    assert.ok(translations[key]?.[lang]?.trim(), `${key}: missing ${lang}`);
});

test('the live result mapper localizes both sides and all terminal reasons', () => {
  const source = ts.createSourceFile('GameScreen.tsx', readFileSync(new URL('../src/screens/GameScreen.tsx',import.meta.url),'utf8'), ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  let fn;
  const walk = n => { if (ts.isVariableDeclaration(n) && n.name.getText(source)==='mapGameOverReason') fn=n.initializer.getText(source); ts.forEachChild(n, walk); };
  walk(source); assert.ok(fn);
  const compiled = ts.transpileModule(`map = ${fn}`, {compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
  const cases = [
    ['checkmate','w','checkmate.win','checkmate.loss'], ['resignation','b','resignation.opponent','resignation.self'],
    ['timeout','b','timeout.opponent','timeout.self'], ['opponent_disconnected','b','opponentDisconnected','disconnected.self'],
    ['draw',null,'draw','draw'], ['draw','b','drawOnTime','drawOnTime'], ['stalemate',null,'stalemate','stalemate'], ['draw_agreement',null,'drawAgreement','drawAgreement'],
    ['game_over',null,'finished','finished'], ['aborted',null,'aborted','aborted'],
  ];
  for (const loc of ['en','ru','az','de','tr','ua']) {
    const ctx = { map: null, playerColor: 'w', useCallback: f=>f, t:k=>translations[k][loc] };
    vm.runInNewContext(compiled,ctx);
    for (const [reason,endedBy,white,black] of cases) for (const [color,key] of [['w',white],['b',black]]) {
      const result = ctx.map({reason,endedBy,winnerColor:reason==='checkmate'?'w':null},color);
      assert.equal(result,translations['game.result.'+key][loc]);
      if (loc!=='en') assert.notEqual(result,translations['game.result.'+key].en);
    }
  }
});

test('existing result data zeros the flagged clock without requiring a new socket field', () => {
  const source = ts.createSourceFile('GameScreen.tsx', readFileSync(new URL('../src/screens/GameScreen.tsx',import.meta.url),'utf8'), ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const fn=source.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='finalLiveClocks');
  assert.ok(fn);
  const dependencies = source.statements.filter(n=>ts.isFunctionDeclaration(n) && ['flaggedSide','clockMillis'].includes(n.name?.text));
  const transform=ts.transpileModule([...dependencies,fn].map(n=>n.getText(source)).join('\n'),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
  const resolve=vm.runInNewContext(transform+'\nfinalLiveClocks');
  const previous={white:1,black:22};
  const eq=(payload,expected)=>assert.deepEqual({...resolve(previous,payload)},expected);
  eq({reason:'timeout',endedBy:'w'}, {white:0,black:22});
  eq({reason:'timeout',winnerColor:'w',blackTime:1}, {white:1,black:0});
  eq({reason:'timeout',result:'0-1',whiteTimeMs:987,blackTimeMs:21100}, {white:0,black:22});
  eq({reason:'resignation',whiteTimeMs:1500,whiteTime:5,blackTime:16}, {white:2,black:16});
  eq({reason:'resignation'}, previous);
});
