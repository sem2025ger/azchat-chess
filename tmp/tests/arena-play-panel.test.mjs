import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';

test('desktop calm card shows localized time, five quick presets and opt-in readiness', async () => {
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: key => key === 'app-language' ? 'ru' : null } });
  const server = await createServer({ optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false }, appType: 'custom' });
  try {
    const { default: Panel } = await server.ssrLoadModule('/src/components/ArenaPlayPanel.tsx');
    const { LanguageProvider } = await server.ssrLoadModule('/src/context/LanguageContext.tsx');
    const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(LanguageProvider, null,
      createElement(Panel, { timeControl: '3 min.', onTimeChange() {}, onStart() {}, onFriend() {} }))));
    assert.match(html, /aria-expanded="false" aria-controls="arena-time-options"/);
    assert.match(html, /id="arena-time-options"[^>]+data-expanded="false" inert=""/);
    assert.doesNotMatch(html, /<dialog\b|Ещё/);
    assert.ok(html.includes('class="arena-time-value">3 мин.</span>'));
    assert.ok(html.includes('<small>(Блиц)</small>'));
    const quickSection = html.match(/<div class="arena-quick-times"[^>]*>(.*?)<\/div>/)?.[1] ?? '';
    const quick = [...quickSection.matchAll(/<button[^>]*aria-pressed="(true|false)"[^>]*>([^<]*)<\/button>/g)];
    assert.deepEqual(quick.map(m => m[2]), ['1 мин.', '3 мин.', '3 + 2', '5 мин.', '10 мин.']);
    assert.deepEqual(quick.filter(m => m[1] === 'true').map(m => m[2]), ['3 мин.']);
    assert.doesNotMatch(html, /\||турниры/i);
    assert.match(html, /class="arena-start-game"[^>]*><span>Начать игру<\/span>/);
    assert.doesNotMatch(html, /НАЧАТЬ ИГРУ/);
    assert.match(html, /role="switch" aria-checked="false"[^>]*disabled=""/);
    assert.match(html, /Готов к вызовам/);
    assert.match(html, /Выбрать соперника/);
    assert.equal((html.match(/Играть с другом/g) || []).length, 1);
  } finally {
    await server.close();
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage);
    else delete globalThis.localStorage;
  }
});

test('mobile arena has four popular times, More and compact actions without native lists or desktop lobby controls', async () => {
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: key => key === 'app-language' ? 'ru' : null } });
  const server = await createServer({ optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false }, appType: 'custom' });
  try {
    const { default: Panel } = await server.ssrLoadModule('/src/components/MobileArenaPlayPanel.tsx');
    const { LanguageProvider } = await server.ssrLoadModule('/src/context/LanguageContext.tsx');
    for (const timeControl of ['3 min.', '1 | 1', '15 | 10']) {
      const html = renderToStaticMarkup(createElement(LanguageProvider, null,
        createElement(Panel, { timeControl, onTimeChange() {}, onStart() {}, onFriend() {} })));
      assert.equal((html.match(/<select |<option /g) || []).length, 0);
      const popular = [...html.matchAll(/<button\b[^>]*aria-pressed="(true|false)"[^>]*>([^<]*)<\/button>/g)];
      assert.deepEqual(popular.map(m => m[2]), ['1 мин.', '3 мин.', '5 мин.', '10 мин.']);
      assert.deepEqual(popular.filter(m => m[1] === 'true').map(m => m[2]), timeControl === '3 min.' ? ['3 мин.'] : []);
      const more = html.match(/<button\b[^>]*class="mobile-arena-more(?: is-custom)?"[^>]*>[\s\S]*?<\/button>/)?.[0] ?? '';
      assert.match(more, /aria-haspopup="dialog"/);
      assert.match(more, /aria-expanded="false"/);
      assert.ok(more.includes('<span>' + (timeControl === '3 min.' ? 'Ещё' : timeControl.replace(' | ', ' + ')) + '</span>'));
      assert.equal(more.includes('data-selected="true"'), timeControl !== '3 min.');
      assert.equal(more.includes('class="mobile-arena-more is-custom"'), timeControl !== '3 min.');
      assert.equal((html.match(/<button /g) || []).length, 7);
      assert.match(html, /НАЧАТЬ ИГРУ/);
      assert.match(html, /Играть с другом/);
      assert.doesNotMatch(html, /Турниры · скоро/);
      assert.doesNotMatch(html, /role="switch"|Выбрать соперника|arena-quick-times|overflow-y/);
    }
  } finally {
    await server.close();
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage);
    else delete globalThis.localStorage;
  }
});
