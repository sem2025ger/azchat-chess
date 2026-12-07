import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { translations } from '../src/translations.ts';

const require = createRequire(import.meta.url);
const screen = ts.createSourceFile('GameScreen.tsx',
  readFileSync(new URL('../src/screens/GameScreen.tsx', import.meta.url), 'utf8'),
  ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const dialogSource = readFileSync(new URL('../src/components/GameResultDialog.tsx', import.meta.url), 'utf8');

function evaluate(code, globals) {
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, { module, exports: module.exports, ...globals });
  return module.exports;
}
function find(predicate) {
  const visit = node => predicate(node) ? node : ts.forEachChild(node, visit);
  const match = visit(screen);
  assert.ok(match, 'Expected production JSX or callback in GameScreen');
  return match.getText(screen);
}

const resultMapper = find(node => ts.isVariableDeclaration(node) && node.name.getText(screen) === 'mapGameOverReason')
  .replace(/^mapGameOverReason\s*=\s*/, '');
function translation(language) {
  return key => {
    const value = translations[key]?.[language];
    assert.ok(value, `Missing ${language} copy: ${key}`);
    return value;
  };
}

const reasons = [
  [{ reason: 'opponent_disconnected' }, 'Соперник отключился. Партия окончена.', 'Der Gegner hat die Verbindung verloren. Die Partie ist beendet.'],
  [{ reason: 'checkmate' }, 'Партия окончена: мат.', 'Partie beendet: Schachmatt.'],
  [{ reason: 'draw' }, 'Партия окончена: ничья.', 'Partie beendet: Remis.'],
  [{ reason: 'stalemate' }, 'Партия окончена: пат.', 'Partie beendet: Patt.'],
  [{ reason: 'resignation', endedBy: 'w' }, 'Вы сдались.', 'Du hast aufgegeben.'],
  [{ reason: 'resignation', endedBy: 'b' }, 'Соперник сдался.', 'Gegner hat aufgegeben.'],
  [{ reason: 'timeout', endedBy: 'w' }, 'Вы проиграли по времени.', 'Du hast auf Zeit verloren.'],
  [{ reason: 'timeout', endedBy: 'b' }, 'У соперника закончилось время. Вы победили!', 'Dein Gegner hat auf Zeit verloren. Du hast gewonnen!'],
  [{ reason: 'draw_agreement' }, 'Ничья по соглашению.', 'Remis durch Vereinbarung.'],
  [{ reason: 'game_over' }, 'Партия окончена.', 'Die Partie ist beendet.'],
  [undefined, 'Партия окончена.', 'Die Partie ist beendet.'],
];

for (const [localeIndex, locale] of ['ru', 'de'].entries()) {
  test(`live game result renders every reason in ${locale} without the old English copy`, () => {
    const t = translation(locale);
    const map = evaluate(`module.exports = ${resultMapper}`, { useCallback: f => f, playerColor: 'w', t });
    const Component = evaluate(dialogSource, { require: name =>
      name === '../context/LanguageContext' ? { useLanguage: () => ({ t }) } : require(name),
    }).default;
    const english = /You lost on time|Opponent lost on time|Game over|Opponent disconnected|You resigned|Opponent resigned|Draw by agreement|New game|Close result|>\s*(?:Analysis|Moves|Unrated|Player)\s*</i;
    for (const [data, ...expected] of reasons) {
      const markup = renderToStaticMarkup(React.createElement(Component, {
        message: map(data), onDismiss: () => {}, onNewGame: () => {},
      }));
      assert.ok(markup.includes('role="dialog"'));
      assert.ok(markup.includes(`>${expected[localeIndex]}</h2>`), `${data?.reason} (${data?.endedBy ?? '-'})`);
      assert.doesNotMatch(markup, english);
    }
  });
}

test('live player badges and mobile analysis tabs use the production translation bindings', () => {
  const localized = (key, node) => ts.isJsxExpression(node) && node.getText(screen) === `{t('${key}')}`;
  for (const key of ['game.tabs.analysis', 'game.tabs.moves', 'profile.unrated']) find(node => localized(key, node));
  find(node => ts.isJsxExpression(node) && node.getText(screen).includes("t('profile.role.player')"));
  const oldJsx = /^\s*(Analysis|Moves|Unrated|Player)\s*$/i;
  function verify(node) {
    if (ts.isJsxText(node)) assert.doesNotMatch(node.getText(screen), oldJsx);
    ts.forEachChild(node, verify);
  }
  verify(screen);

  for (const [key, values] of Object.entries(translations)) {
    if (/^(game\.(result|connection|moveRejected|liveMove)\.|profile\.role\.player$)/.test(key)) {
      for (const locale of ['en', 'de', 'ru', 'az', 'tr', 'ua']) assert.ok(values[locale], `${key} ${locale}`);
    }
  }
});
