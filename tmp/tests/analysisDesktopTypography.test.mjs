import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
const scope = css.slice(css.indexOf('/* Chess.com-inspired readable desktop analysis notation.'));

test('desktop review uses consistent regular Inter typography for score, PV and move notation', () => {
  assert.ok(scope.startsWith('/* Chess.com-inspired'));
  assert.match(scope, /@media \(min-width: 1024px\)/);
  for (const selector of ['.analysis-engine-score', '.analysis-engine-moves', '.desktop-analysis-move-table tbody']) {
    assert.ok(scope.includes(selector), selector);
  }
  assert.match(scope, /font-family: Inter, system-ui/);
  assert.match(scope, /font-weight: 500 !important/);
  assert.match(scope, /font-variant-numeric: tabular-nums/);
  assert.match(scope, /transform: none !important/);
});

test('desktop move notation uses a stable number column, table layout, and scroll gutter', () => {
  const block = css.match(/\/\* Desktop review: a stable notation grid[^]*?\n\}/)?.[0];
  assert.ok(block);
  assert.match(block, /@media \(min-width:1024px\)/);
  assert.match(block, /\.desktop-analysis-screen \.desktop-analysis-move-scroll \{scrollbar-gutter:stable;\}/);
  assert.match(block, /\.desktop-analysis-screen \.desktop-analysis-move-table \{table-layout:fixed;\}/);
  assert.match(block, /\.desktop-analysis-screen \.desktop-analysis-move-table thead th:first-child \{width:51px;\}/);
});

test('silver-champagne accent belongs only to desktop Analysis selections and bordered presses', () => {
  const block = css.match(/\/\* Desktop Analysis: one restrained silver-metal\/champagne frame[^]*?\n\}/)?.[0];
  assert.ok(block);
  assert.match(block, /@media \(min-width:1024px\)/);
  for (const selector of [
    '.desktop-analysis-workspace-tabs > button[aria-pressed="true"]',
    '.desktop-analysis-tree-entry > button[aria-expanded="true"]',
    '.computer-v2-split > button[aria-pressed="true"]',
    '.computer-v2-strength > button[aria-pressed="true"]',
    '.desktop-analysis-flip-button[aria-pressed="true"]',
  ]) assert.ok(block.includes(selector), selector);
  assert.match(block, /#root \.desktop-analysis-screen \.desktop-analysis-panel/);
  assert.match(block, /:not\(:disabled, \.az-move, \.az-opening button\):active/);
  assert.match(block, /border-color:#b8b2a1!important/);
  assert.match(block, /transform:none!important/);
  assert.doesNotMatch(block, /(?:[;{]\s*|\n\s*)(?:border-width|width|height|background(?:-color)?)\s*:/);
});
