// Owner QA of the 12.12.2026 release candidate (main 77c7eda) on an Android phone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

async function withVite(run) {
  const server = await createServer({ optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false }, appType: 'custom' });
  try { await run(server); } finally { await server.close(); }
}

test('a position sent without a comment shows the reader\'s label, not the sender\'s stored one', async () => {
  await withVite(async server => {
    const { positionBody, v2Copy2 } = await server.ssrLoadModule('/src/components/schachTreff/v2/copy2.ts');
    const languages = ['de', 'en', 'ru', 'ua', 'az', 'tr'];
    for (const sender of languages) for (const reader of languages) {
      assert.equal(positionBody(v2Copy2[sender].position, true, v2Copy2[reader]), v2Copy2[reader].position, `${sender} -> ${reader}`);
    }
    assert.equal(positionBody('Позиция', true, v2Copy2.de), 'Stellung');
    // Text the user wrote, or a plain message without a board, is never rewritten.
    assert.equal(positionBody('Позиция', false, v2Copy2.de), 'Позиция');
    assert.equal(positionBody('Wie spielt Weiß hier weiter?', true, v2Copy2.ru), 'Wie spielt Weiß hier weiter?');
    assert.equal(positionBody('1. e4 e5 2. Nf3', true, v2Copy2.ru), '1. e4 e5 2. Nf3');
    assert.equal(positionBody(null, true, v2Copy2.de), null);
    assert.equal(positionBody(undefined, true, v2Copy2.de), undefined);
  });
});

test('every Schach-Treff place that shows a position message body uses the reader-language label', () => {
  const desktop = read('../src/screens/SchachTreffDesktop.tsx');
  assert.match(desktop, /const shownBody = positionBody\(message\.body, Boolean\(v2\?\.fens\.has\(message\.id\)\), copy2\);/);
  assert.match(desktop, /aria-label=\{shownBody \|\| t\.messageActions\}/);
  assert.match(desktop, /\}>\{shownBody \|\| \(v2\?\.fens\.has\(message\.id\) \? t\.messageActions : ''\)\}<\/p>/);
  assert.match(desktop, /<ChallengeMessage messageId=\{message\.id\} body=\{shownBody \?\? ''\} \/>/);
  assert.doesNotMatch(desktop, /body=\{message\.body \?\? ''\}/);
  const thread = read('../src/components/schachTreff/v2/Parts.tsx');
  assert.match(thread, /<p>\{positionBody\(root\.body, Boolean\(rootFen\), copy2\) \?\? t\.deleted\}<\/p>/);
  assert.match(thread, /<p>\{reply\.deleted_at \? t\.deleted : positionBody\(reply\.body, Boolean\(reply\.fen\), copy2\)\}<\/p>/);
});

test('mobile challenge card: Accept / Cancel are real 44px buttons, not plain text', () => {
  const css = read('../src/screens/SchachTreffMobileRooms.css');
  const rule = css.match(/\.st-mobile-v2 \.schach-treff\.st-v2 \.st-challenge-card>button\{([^}]*)\}/);
  assert.ok(rule, 'challenge card button rule exists');
  for (const part of ['min-height:44px', 'border:1px solid #D4A373', 'border-radius:9px', 'display:inline-flex']) assert.ok(rule[1].includes(part), part);
  assert.match(css, /\.st-mobile-v2 \.schach-treff\.st-v2 \.st-challenge-card>button:focus-visible\{outline:2px solid #F0D7B4/);
  // The rule lives inside the mobile-only media block, so desktop cards are unchanged.
  const mobileBlock = css.slice(css.lastIndexOf('@media', css.indexOf('.st-challenge-card>button{')));
  assert.match(mobileBlock, /^@media ?\(max-width: ?1023(\.98)?px\)/);
});

test('mobile Analysis and computer practice keep a top gap on regular phone heights only', () => {
  const css = read('../src/components/analysis/computerPlayV2.css');
  const block = css.slice(css.indexOf('@media (max-width: 767.98px) and (min-height: 741px)'));
  assert.ok(block.startsWith('@media'), 'regular-height block exists');
  assert.match(block, /\[data-computer-analysis-three\] > \.mobile-analysis-header \{ padding-block-start: 10px; \}/);
  assert.match(block, /data-computer-v2="during"\]\) > \.desktop-analysis-board-column,/);
  assert.match(block, /data-computer-v2="result"\]\) > \.desktop-analysis-board-column,/);
  assert.match(block, /margin-block-start: 16px;/);
  // It comes after the compact rule, so it wins by source order; short screens keep the compact values.
  assert.ok(css.indexOf('padding-block-start: 0;') < css.indexOf('padding-block-start: 10px;'));
  assert.match(css, /\[data-computer-analysis-three\] > \.mobile-analysis-header \{ padding-block-start: 0; \}/);
});

test('closing the mobile ⋯ analysis menu restores the scroll position it was opened at', () => {
  const header = read('../src/components/analysis/AnalysisWorkspaceHeader.tsx');
  assert.match(header, /scrollBeforeMenu\.current = captureScroll\(\); dialogRef\.current\?\.showModal\(\);/);
  assert.match(header, /onClose=\{\(\) => \{ restoreScroll\(scrollBeforeMenu\.current\); scrollBeforeMenu\.current = null; \}\}/);
  assert.match(header, /querySelectorAll\('\[data-route-scroll\], \.desktop-analysis-screen'\)/);
  assert.match(header, /requestAnimationFrame\(apply\)/);
  // The ref is declared with the other hooks, before any early return.
  assert.ok(header.indexOf('const scrollBeforeMenu = useRef') < header.indexOf('if (mobile) return'));
});
