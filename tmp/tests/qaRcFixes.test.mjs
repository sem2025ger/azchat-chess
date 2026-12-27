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
  assert.match(desktop, /\}><Notation text=\{shownBody \|\| \(v2\?\.fens\.has\(message\.id\) \? t\.messageActions : ''\)\} \/><\/p>/);
  assert.match(desktop, /<ChallengeMessage messageId=\{message\.id\} body=\{shownBody \?\? ''\} \/>/);
  assert.doesNotMatch(desktop, /body=\{message\.body \?\? ''\}/);
  const thread = read('../src/components/schachTreff/v2/Parts.tsx');
  assert.match(thread, /<p><Notation text=\{positionBody\(root\.body, Boolean\(rootFen\), copy2\) \?\? t\.deleted\} \/><\/p>/);
  assert.match(thread, /<p><Notation text=\{\(reply\.deleted_at \? t\.deleted : positionBody\(reply\.body, Boolean\(reply\.fen\), copy2\)\) \?\? ''\} \/><\/p>/);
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

test('mobile Analysis and computer practice keep a visible top gap on phones from 680px tall', () => {
  const css = read('../src/components/analysis/computerPlayV2.css');
  const roomy = css.slice(css.indexOf('@media (max-width: 767.98px) and (min-height: 680px) {'));
  assert.ok(roomy.startsWith('@media'), 'gap block exists (covers Android Chrome 390x717)');
  assert.match(roomy, /\[data-computer-analysis-three\] > \.mobile-analysis-header \{ padding-block-start: 12px; \}/);
  assert.match(roomy, /data-computer-v2="during"\]\) > \.desktop-analysis-board-column,/);
  assert.match(roomy, /data-computer-v2="result"\]\) > \.desktop-analysis-board-column,/);
  assert.match(roomy, /margin-block-start: 12px;/);
  const compact = css.slice(css.indexOf('@media (max-width: 767.98px) and (min-height: 680px) and (max-height: 740px) {'));
  assert.match(compact, /^@media[^{]+\{\n\s+\[data-computer-analysis-three\] > \.mobile-analysis-header \{ padding-block-start: 8px; \}/);
  assert.match(compact, /--practice-pv-height: 40px;/);
  // Both come after the compact 0px rule, so they win by source order; screens under 680px keep it.
  assert.ok(css.indexOf('padding-block-start: 0;') < css.indexOf('padding-block-start: 12px;'));
  assert.ok(css.indexOf('padding-block-start: 12px;') < css.indexOf('padding-block-start: 8px;'));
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

test('finished practice game shows its moves and the next steps instead of an empty area', async () => {
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  await withVite(async server => {
    const { default: MultiversePanel } = await server.ssrLoadModule('/src/components/analysis/MultiversePanel.tsx');
    const { multiverseCopy, computerPlayCopy } = await server.ssrLoadModule('/src/utils/multiverseCopy.ts');
    const { Chess } = await import('chess.js');
    const chess = new Chess(); const positions = [];
    for (const san of ['e4', 'c5', 'Nf3']) { positions.push(chess.fen()); chess.move(san); }
    const branch = { id: 'b', rootFen: positions[0], moves: ['e4', 'c5', 'Nf3'], positions, label: 'x' };
    const render = (language, result, onOpenInAnalysis) => renderToStaticMarkup(createElement(MultiversePanel, {
      mw: multiverseCopy[language], playable: true, computerBranch: branch, computerGame: chess, computerError: false,
      computerSide: 'w', computerDepth: 12, onSideChange() {}, onDepthChange() {}, onPlayFromHere() {}, onRetry() {}, onReturn() {},
      onSave() {}, savedBranches: [], onOpen() {}, onDelete() {}, notice: null,
      v2: { language, strength: 'max', onStrengthChange() {}, canTakeback: false, canRedo: false, onRedo() {}, takebackCount: 0,
        onTakeback() {}, alreadySaved: false, onAnalyze() {}, onOpenInAnalysis, result },
    }));
    for (const language of ['de', 'en', 'ru', 'ua', 'az', 'tr']) {
      const words = computerPlayCopy[language];
      for (const key of ['newGame', 'openInAnalysis', 'resultMoves']) assert.ok(words[key]?.trim(), `${language}.${key}`);
      const html = render(language, { state: 'ready', playerAccuracy: 92.3, computerAccuracy: 91.3 }, () => {});
      assert.match(html, new RegExp(`data-testid="multiverse-result-moves"[^>]*>|aria-label="${words.resultMoves}"`));
      assert.match(html, /class="computer-v2-numbered-turn"/);
      assert.ok(html.includes(`>${words.newGame}</button>`), `${language} new game`);
      assert.ok(html.includes(`class="computer-v2-result-primary">${words.openInAnalysis}</button>`), `${language} open in analysis`);
    }
    // While accuracy is loading nothing extra is shown; without a handler there is no dead "open" button.
    const loading = render('de', { state: 'loading' }, () => {});
    assert.doesNotMatch(loading, /computer-v2-result-actions|multiverse-result-moves/);
    assert.doesNotMatch(render('de', { state: 'error' }, undefined), /computer-v2-result-primary/);
  });
  const screen = read('../src/screens/GameScreen.tsx');
  assert.match(screen, /onOpenInAnalysis: practiceFinishedLine \? \(\) => \{\n\s+if \(compactPractice\) setPracticeSetupOpen\(false\);\n\s+openSavedBranch\(practiceFinishedLine\);/);
  const css = read('../src/components/analysis/computerPlayV2.css');
  assert.match(css, /\.computer-v2-result-actions \{\n\s+display: grid;\n\s+grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
  // Moves take only the rows they need (max two), so short games leave no gap above the buttons.
  assert.match(css, /\.computer-v2\[data-computer-v2="result"\] \.computer-v2-result-moves \{\n\s+block-size: auto;\n\s+max-block-size: calc\(2 \* var\(--computer-v2-move-row\) \+ var\(--computer-v2-move-gap\)\);/);
  assert.match(css, /\.computer-v2\[data-computer-v2="result"\] \.computer-v2-split > div \{\n\s+display: grid;/);
  assert.match(css, /\.computer-v2-result-actions button \{\n\s+min-block-size: 44px;/);
});

test('plain mobile Analysis gets no extra bottom padding, so a page that fits does not scroll a few pixels', () => {
  const css = read('../src/components/analysis/computerPlayV2.css');
  assert.match(css, /\.desktop-analysis-screen:has\(> #mobile-computer-practice \.computer-v2\[data-computer-v2="during"\]\) \{\n\s+padding-block-end: 12px !important;/);
  assert.match(css, /\[data-route-scroll\]:has\(\.desktop-analysis-screen #mobile-computer-practice \.computer-v2\[data-computer-v2="during"\]\) \{\n\s+scroll-padding-block-end: 12px;/);
  assert.doesNotMatch(css, /\.desktop-analysis-screen:has\(> #mobile-computer-practice\) \{/);
});


// Owner QA 13.12.2026 (Android, 390x717): "Ваша то…" cut short, the back arrow alone above the result card,
// "Компьютер думает…" wrapped below its dot, and "после 2...Nc6" in letters instead of figurines.
test('phone result card, status line and setup sentence (owner QA 13.12.2026)', async () => {
  await withVite(async server => {
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { default: MultiversePanel } = await server.ssrLoadModule('/src/components/analysis/MultiversePanel.tsx');
    const { multiverseCopy, computerPlayCopy } = await server.ssrLoadModule('/src/utils/multiverseCopy.ts');
    const { Chess } = await import('chess.js');
    const props = (language, extra) => ({
      mw: multiverseCopy[language], playable: true, computerError: false, computerSide: 'w', computerDepth: 12,
      onSideChange() {}, onDepthChange() {}, onPlayFromHere() {}, onRetry() {}, onReturn() {}, onSave() {}, savedBranches: [],
      onOpen() {}, onDelete() {}, notice: null, ...extra,
      v2: { language, strength: 'max', onStrengthChange() {}, canTakeback: false, canRedo: false, onRedo() {}, takebackCount: 0,
        onTakeback() {}, alreadySaved: false, onAnalyze() {}, onOpenInAnalysis() {}, ...extra.v2 },
    });
    const chess = new Chess(); const positions = [];
    for (const san of ['e4', 'c5']) { positions.push(chess.fen()); chess.move(san); }
    const branch = { id: 'b', rootFen: positions[0], moves: ['e4', 'c5'], positions, label: 'x' };
    for (const language of ['de', 'en', 'ru', 'ua', 'az', 'tr']) {
      const words = computerPlayCopy[language];
      assert.ok(words.thinkingShort?.trim() && words.thinkingShort.length < multiverseCopy[language].thinking.length, `${language}.thinkingShort`);
      // The back arrow is inside the card, next to the accuracy boxes; the action row keeps its two buttons.
      for (const result of [{ state: 'ready', playerAccuracy: 90, computerAccuracy: 95 }, { state: 'loading' }, { state: 'error' }]) {
        const html = renderToStaticMarkup(createElement(MultiversePanel, props(language, { computerBranch: branch, computerGame: chess, v2: { result } })));
        assert.ok(html.indexOf('data-computer-v2="result"') < html.indexOf('computer-v2-result-nav'), `${language} ${result.state}: arrow inside the card`);
        assert.match(html, new RegExp(`<div class="computer-v2-result-top">.*<nav class="computer-v2-result-nav" aria-label="${multiverseCopy[language].stop}">`));
        assert.doesNotMatch(html, /computer-v2-result-actions"><nav/);
      }
      // While the computer thinks, phones show the short word; wide screens keep the full phrase.
      const thinking = renderToStaticMarkup(createElement(MultiversePanel, props(language, { computerBranch: branch, computerGame: chess, v2: { thinking: true } })));
      assert.match(thinking, /data-thinking="true"/);
      {
        assert.ok(thinking.includes(`<span class="computer-v2-mobile-action">${words.thinkingShort}</span>`), `${language} short thinking`);
        assert.ok(thinking.includes(`<span class="computer-v2-legacy-action">${multiverseCopy[language].thinking}</span>`), `${language} full thinking`);
      }
      // "after 2…Nc6" uses the same figurine as the move ribbon; plain text stays for an unnumbered move.
      const setup = renderToStaticMarkup(createElement(MultiversePanel, props(language, { v2: { lastMove: '2…Nc6' } })));
      const [before, after] = words.fromPosition.split('{move}');
      assert.ok(setup.includes(`<p class="computer-v2-note">${before.replace(/'/g, '&#x27;')}<span aria-label="2…Nc6" class="computer-v2-preview-san"><b class="computer-v2-number" aria-hidden="true">2…</b>`), `${language} figurine sentence`);
      assert.ok(setup.includes('src="/pieces/classic/bN.svg"'), `${language} black knight`);
      assert.ok(setup.includes(`c6</span>${after.replace(/'/g, '&#x27;')}</p>`), `${language} sentence end`);
      const plain = renderToStaticMarkup(createElement(MultiversePanel, props(language, { v2: { lastMove: 'Nc6' } })));
      assert.ok(plain.includes(words.fromPosition.replace('{move}', 'Nc6').replace(/'/g, '&#x27;')), `${language} plain`);
    }
  });
  const css = read('../src/components/analysis/computerPlayV2.css');
  assert.match(css, /\.computer-v2-result-top \{\n\s+display: grid;\n\s+grid-template-columns: minmax\(0, 1fr\) 44px;/);
  // Two short lines per accuracy box instead of one ellipsized line.
  assert.doesNotMatch(css, /\.computer-v2-split dt \{[^}]*text-overflow: ellipsis/);
  assert.match(css, /:has\(> \.computer-v2-finish\) > \.computer-v2-status \.computer-v2-status-text \{\n\s+flex: 1 1 0;/);
  assert.match(css, /#mobile-computer-practice:has\(\.computer-v2:is\(\[data-computer-v2="during"\], \[data-computer-v2="result"\]\)\) \{\n\s+margin-block-start: 12px;/);
});

test('practice scroll chains to Analysis and its scrollbar stays hidden only below 768px', async () => {
  const { parse } = await import('postcss');
  function onlyMobile(path, selector, prop, value) {
    const matches = [];
    parse(read(path)).walkRules(rule => {
      if (!rule.selectors.includes(selector)) return;
      rule.walkDecls(prop, decl => {
        if (decl.value === value) matches.push(rule.parent);
      });
    });
    assert.equal(matches.length, 1, selector + ' ' + prop);
    assert.equal(matches[0].type, 'atrule', selector);
    assert.equal(matches[0].name, 'media', selector);
    assert.match(matches[0].params, /^\(max-width:\s*767\.98px\)$/, selector);
  }
  onlyMobile('../src/components/analysis/computerPlayV2.css', '#mobile-computer-practice .computer-v2-moves', 'overscroll-behavior-y', 'auto');
  const route = '[data-analysis-route] [data-route-scroll]';
  onlyMobile('../src/index.css', route, 'scrollbar-width', 'none');
  onlyMobile('../src/index.css', route + '::-webkit-scrollbar', 'display', 'none');
});

test('orientation: practice side updates Analysis orientation only in review mode', () => {
  const source = read('../src/screens/GameScreen.tsx');
  const handler = source.match(/const changePracticeSide = \(side: 'w' \| 'b'\) => \{([\s\S]*?)\n  \};/)?.[1];
  assert.ok(handler, 'named practice-side handler');
  assert.match(handler.trim(), /^setComputerSide\(side\);\s+if \(mode === 'review'\) \{\s+setMobileOrientation\(side\);\s+setDesktopOrientation\(side\);\s+\}$/);
  assert.match(source, /onSideChange=\{changePracticeSide\}/);
});
