// Owner, 27.12.2026: moves are written with piece figurines everywhere, on the computer and on the phone.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

let server, Notation;
before(async () => {
  server = await createServer({ root: fileURLToPath(new URL('../', import.meta.url)), logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false } });
  Notation = (await server.ssrLoadModule('/src/components/Notation.tsx')).default;
});
after(() => server?.close());

const html = (text, side) => renderToStaticMarkup(createElement(Notation, { text, side }));
const letters = markup => markup.replace(/<[^>]+>/g, '');
const pieces = markup => [...markup.matchAll(/data-side="(\w)" data-piece="(\w)"/g)].map(match => match[1] + match[2]);

test('every piece move gets the figurine of the side that moves, and the text stays plain notation', () => {
  for (const [text, side, expected] of [
    ['1. e4 e5 2. Nf3 Nc6 3. Bb5 Nf6 4. O-O Nxe4', 'w', ['wN', 'bN', 'wB', 'bN', 'bN']],
    ['7... Nd4 8. Nxd4 exd4 9. Nb5', 'w', ['bN', 'wN', 'wN']],
    ['12… Rfe8+ 13. Q1d2#', 'w', ['bR', 'wQ']],
    ['41. e8=Q+ Kg7 42. gxh8=N', 'w', ['wQ', 'bK', 'wN']],
    ['Nc6', 'b', ['bN']], ['3…', 'w', []], ['', 'w', []],
  ]) {
    const markup = html(text, side);
    assert.equal(letters(markup), text);
    assert.deepEqual(pieces(markup), expected, text);
  }
});

test('words in a comment stay words', () => {
  const comment = 'Bauer auf e4, Na gut. Nach Nf3 Kaffee? Rb Qd';
  assert.equal(letters(html(comment)), comment);
  assert.equal(pieces(html(comment)).length, 1);
});
