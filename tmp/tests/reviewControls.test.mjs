import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

test('real review controls show exactly three lines and retain separate scores', async () => {
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => 'ru' } });
  const server = await createServer({ optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false }, appType: 'custom' });
  try {
    const { default: AnalysisPanel } = await server.ssrLoadModule('/src/components/AnalysisPanel.tsx');
    const { LanguageProvider } = await server.ssrLoadModule('/src/context/LanguageContext.tsx');
    const lines = Array.from({ length: 3 }, (_, n) => ({ evaluation: (n + 1) / 10, depth: 18, moves: ['e4', 'e5'] }));
    const render = () => renderToStaticMarkup(createElement(LanguageProvider, null,
      createElement(AnalysisPanel, { score: 0.1, depth: 18, lines, reviewLayout: true })));
    const three = render();
    assert.equal((three.match(/class="analysis-engine-line /g) || []).length, 3);
    assert.equal((three.match(/aria-label="Линий анализа:/g) || []).length, 0);
    for (let n = 1; n <= 3; n++) assert.ok(three.includes(`+0.${n}0`));
    // Owner request 25.12.2026: the engine row shows only the name, without depth or a depth button.
    assert.match(three, />Stockfish 19<\/span><\/div>/);
    assert.doesNotMatch(three, /analysis-stockfish-depth|analysis-depth-action/);
  } finally {
    await server.close();
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage); else delete globalThis.localStorage;
  }
});

test('postgame analysis reserves three keyboard-readable PV slots while loading and changing line lengths', async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable:true, value:{getItem:()=>'ru'} });
  const server = await createServer({ optimizeDeps:{noDiscovery:true,include:[]}, server:{middlewareMode:true,hmr:false}, appType:'custom' });
  try {
    const {default:AnalysisPanel} = await server.ssrLoadModule('/src/components/AnalysisPanel.tsx');
    const {LanguageProvider} = await server.ssrLoadModule('/src/context/LanguageContext.tsx');
    for (const lines of [undefined, [], [{evaluation:0.2,depth:8,moves:['1.','e4']}], Array.from({length:4},(_,index)=>({evaluation:index ? -0.3 : 0.2,depth:24,moves:Array(40).fill('Nf3')}))]) {
      const html = renderToStaticMarkup(createElement(LanguageProvider,null,createElement(AnalysisPanel,{score:0,depth:0,loading:true,stableLines:true,lines})));
      assert.equal((html.match(/data-engine-slot=/g)||[]).length,3);
      assert.equal((html.match(/tabindex="0"/g)||[]).length,3);
    }
  } finally {
    await server.close();
    if (original) Object.defineProperty(globalThis,'localStorage',original); else delete globalThis.localStorage;
  }
});
