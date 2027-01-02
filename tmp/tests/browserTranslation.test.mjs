import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Two phones, 02.01.2027: Chrome translated a live game on its own. Files a–h became Cyrillic,
// "Dein Gegner hat auf Zeit verloren" became "Dein Gegner шляпа auf Zeit verloren".
test('automatic browser translation is switched off for the whole page', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const root = html.match(/<html\b[^>]*>/)?.[0] ?? '';
  assert.match(root, /\stranslate="no"/);
  const head = html.slice(html.indexOf('<head>'), html.indexOf('</head>'));
  assert.match(head, /<meta name="google" content="notranslate" \/>/);
});
