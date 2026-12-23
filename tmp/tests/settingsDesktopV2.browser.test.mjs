import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { chromium } from '../../server/node_modules/playwright/index.mjs';

const entry = '/__settings_v2_fixture.tsx';
const preload = '\0settings-v2-preload';
// Same bundled Inter weights as src/main.tsx, so label widths match the real site.
const source = `
import '@fontsource/inter/400.css'; import '@fontsource/inter/500.css'; import '@fontsource/inter/600.css'; import '@fontsource/inter/700.css';
import '/src/index.css';
import React from 'react'; import { createRoot } from 'react-dom/client';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { ThemeProvider } from '/src/context/ThemeContext.tsx';
import { LanguageProvider } from '/src/context/LanguageContext.tsx';
import Layout from '/src/components/Layout.tsx';
import Settings from '/src/screens/SettingsScreen.tsx';
createRoot(document.getElementById('root')).render(<ThemeProvider><LanguageProvider><MemoryRouter initialEntries={['/settings']}><Routes><Route element={<Layout/>}><Route path='/settings' element={<Settings/>}/></Route></Routes></MemoryRouter></LanguageProvider></ThemeProvider>);
`;
const plugin = {
  name: 'settings-v2-fixture', enforce: 'pre',
  transform(code, id) {
    if (id.endsWith('/screens/SettingsScreen.tsx') || id.endsWith('/components/Layout.tsx')) {
      return code.replace('import.meta.env.VITE_SURFACES_D', "'true'")
        .replace('import.meta.env.VITE_SETTINGS_DESKTOP_V2', "(new URLSearchParams(location.search).get('v2') ?? '')");
    }
  },
  resolveId(id) { if (id === entry) return entry; if (/\/routeLoaders(\.ts)?$/.test(id)) return preload; },
  load(id) { if (id === entry) return source; if (id === preload) return 'export const prefetchRoute=()=>{};export const scheduleNavigationPreload=()=>()=>{};'; },
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (req.url?.split('?')[0] !== '/settings-v2-fixture') return next();
      res.setHeader('content-type', 'text/html');
      res.end(await server.transformIndexHtml(req.url, `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0"><div id="root"></div><script type="module" src="${entry}"></script></body></html>`));
    });
  },
};

test('desktop Settings v2: playable preview, tabs and saved choices; off by default and never on mobile', { timeout: 90000 }, async () => {
  const executablePath = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
  assert.ok(executablePath, 'Chromium required');
  const server = await createServer({ configFile: false, plugins: [plugin, react()], server: { host: '127.0.0.1', port: 0, hmr: false }, cacheDir: 'node_modules/.vite-settings-v2-test', optimizeDeps: { include: ['react', 'react-dom/client', 'react-router-dom', 'chess.js', 'lucide-react'], noDiscovery: true } });
  let browser;
  try {
    await server.listen();
    const base = server.resolvedUrls.local[0];
    browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    const open = async (width, height, v2 = 'true') => {
      const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', serviceWorkers: 'block' });
      await context.addInitScript(() => { if (!localStorage.getItem('app-language')) localStorage.setItem('app-language', 'ru'); });
      await context.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
      const page = await context.newPage();
      await page.goto(base + 'settings-v2-fixture?v2=' + v2);
      return page;
    };
    const stored = (page, key) => page.evaluate(name => localStorage.getItem(name), key);

    let page = await open(1440, 900, '');
    await page.locator('.settings-desktop-master-detail').waitFor();
    assert.equal(await page.locator('.settings-v2').count(), 0);
    await page.context().close();
    page = await open(390, 844);
    await page.locator('.settings-hub-link').first().waitFor();
    assert.equal(await page.locator('.settings-v2').count(), 0);
    await page.context().close();

    for (const [width, height] of [[1024, 700], [1280, 600], [1366, 650], [1920, 950], [1536, 730]]) {
      page = await open(width, height);
      await page.locator('.settings-v2').waitFor();
      await page.evaluate(() => document.fonts.ready);
      assert.ok(await page.evaluate(() => [...document.fonts].some(font => font.family.includes('Inter') && font.weight === '600' && font.status === 'loaded')), 'bundled Inter is loaded');
      const box = await page.evaluate(() => {
        const rect = selector => document.querySelector(selector).getBoundingClientRect();
        const field = rect('.settings-v2-board .aspect-square.border'), panel = rect('.settings-v2-panel'), arrows = rect('.settings-v2-arrows');
        return { top: panel.top - field.top, bottom: panel.bottom - arrows.bottom, gap: panel.left - field.right, field: field.width, right: panel.right, low: panel.bottom, high: field.top, overflow: document.documentElement.scrollWidth - innerWidth };
      });
      const label = `${width}x${height} ${JSON.stringify(box)}`;
      assert.ok(Math.abs(box.top) <= 1.5 && Math.abs(box.bottom) <= 1.5, 'panel spans board and arrows: ' + label);
      assert.ok(box.gap >= 12 && box.right <= width && box.high >= 0 && box.low <= height && box.overflow <= 0, 'fits the window: ' + label);
      assert.ok(box.field <= 524.5, 'smaller than Home: ' + label);
      const labels = await page.locator('.is-color > span:last-of-type').evaluateAll(nodes => nodes.map(el => ({ name: el.textContent, size: getComputedStyle(el).fontSize, clipped: el.scrollWidth > el.clientWidth, lines: el.getClientRects().length })));
      if (width >= 1280) assert.deepEqual(labels.filter(item => item.clipped || item.lines !== 1), [], 'board names stay whole on one line: ' + label);
      if (width >= 1440) assert.ok(labels.every(item => item.size === '13px'), label);
      if (width !== 1536) await page.context().close(); // the last window stays open for the interaction checks
    }

    // Both piece colours stay readable (WCAG 3:1 for graphics) on every stop of the preview background.
    const luminance = rgb => rgb.map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
    const contrast = (a, b) => { const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y); return (high + .05) / (low + .05); };
    const stops = (await page.locator('.settings-v2-piece-row').first().evaluate(el => getComputedStyle(el).backgroundImage)).match(/rgb\([^)]+\)/g).map(value => value.match(/\d+/g).map(Number));
    for (const stop of stops) assert.ok(contrast(stop, [31, 26, 23]) >= 3.2 && contrast(stop, [255, 255, 255]) >= 4.5, 'piece contrast on ' + stop);

    const look = locator => locator.evaluate(el => { const s = getComputedStyle(el); return [s.backgroundColor, s.borderTopColor, s.boxShadow]; });
    const idle = page.locator('.is-color[aria-pressed=false]').first(), selected = page.locator('.is-color[aria-pressed=true]');
    const idleLook = await look(idle), selectedLook = await look(selected);
    await idle.hover(); await page.waitForTimeout(300);
    const hoverLook = await look(idle);
    assert.ok(hoverLook.every((value, i) => value !== idleLook[i] && value !== selectedLook[i]), 'hover differs from idle and selected ' + JSON.stringify({ idleLook, hoverLook, selectedLook }));
    await selected.hover(); await page.waitForTimeout(300);
    assert.deepEqual((await look(selected)).slice(1), selectedLook.slice(1), 'selected ring survives hover');
    await page.mouse.move(0, 0);

    assert.equal(await stored(page, 'chess_boardTheme'), 'Classic Wood', 'Classic Wood is the initial board');
    const square = name => page.locator(`.settings-v2-board [data-square="${name}"]:not([data-piece-square])`);
    const piece = name => page.locator(`.settings-v2-board [data-piece-square="${name}"]`);
    const previous = page.getByRole('button', { name: 'Назад', exact: true }), next = page.getByRole('button', { name: 'Вперёд', exact: true });
    assert.ok(await previous.isDisabled() && await next.isDisabled());
    for (const [from, to] of [['e2', 'e4'], ['e7', 'e5']]) { await square(from).click(); await square(to).click(); await piece(to).waitFor(); }
    await previous.click(); await piece('e7').waitFor();
    await previous.click(); await piece('e2').waitFor();
    assert.ok(await previous.isDisabled());
    await next.click(); await next.click(); await piece('e5').waitFor();
    assert.ok(await next.isDisabled());

    await page.getByRole('button', { name: 'Blue Slate' }).click();
    await page.getByRole('button', { name: 'Merida Classic' }).click();
    await page.waitForFunction(() => localStorage.getItem('chess_boardTheme') === 'Blue / Slate' && localStorage.getItem('chess_pieceTheme') === 'tournament');
    assert.ok(await piece('e5').isVisible(), 'changing the look keeps the position');
    assert.equal(await previous.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(71, 85, 105)', 'arrows follow the board colour');
    await page.getByRole('button', { name: 'Classical Pro' }).click();
    await page.waitForFunction(() => localStorage.getItem('chess_boardTheme') === 'Classic Green');

    await page.getByRole('tab', { name: 'Доска и фигуры' }).press('ArrowRight');
    assert.equal(await page.getByRole('tab', { name: 'Звук' }).getAttribute('aria-selected'), 'true');
    assert.equal(await page.getByRole('button', { name: 'Мягкий', exact: true }).getAttribute('aria-pressed'), 'true', 'Soft is the initial sound');
    for (const [name, id] of [['Мягкий плотный', 'Soft Full'], ['Мягкий глубокий', 'Soft Deep'], ['Мягкий плавный', 'Soft Smooth']]) {
      await page.getByRole('button', { name, exact: true }).click();
      assert.equal(await stored(page, 'chess_sound'), id);
    }
    await page.getByRole('button', { name: 'Дерево', exact: true }).click();
    assert.equal(await stored(page, 'chess_sound'), 'Wood');
    await page.getByRole('tab', { name: 'Язык' }).click();
    await page.locator('.settings-v2-panel').getByRole('button', { name: 'Deutsch' }).click();
    await page.getByRole('tab', { name: 'Sprache' }).waitFor();
    assert.equal(await stored(page, 'app-language'), 'de');

    await page.locator('.settings-v2-reset').click();
    await page.waitForFunction(() => localStorage.getItem('chess_boardTheme') === 'Classic Wood' && localStorage.getItem('chess_pieceTheme') === 'neo' && localStorage.getItem('chess_sound') === 'Soft');
    assert.equal(await stored(page, 'app-language'), 'de', 'reset keeps the language');
  } finally {
    await browser?.close();
    await server.close();
  }
});
