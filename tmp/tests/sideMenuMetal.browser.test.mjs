import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { chromium } from '../../server/node_modules/playwright/index.mjs';

const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8').replace(/@import[^;]+;|@tailwind[^;]+;/g, '');
const themes = ['premium', 'emerald', 'gold', 'violet', 'blue'];

// The real stylesheet on the menu's real class names.
test('desktop side menu: one metal for every section, only the open one has a lit edge', { timeout: 60000 }, async t => {
  const executablePath = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync); assert.ok(executablePath, 'Chromium required');
  const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', ...JSON.parse(process.env.CHROME_ARGS || '[]')] }); t.after(() => browser.close());
  for (const width of [1024, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    await page.setContent(`<style>${css}</style><div id="root"><aside><nav>${themes.map(theme => ['', 'sidebar-item-active '].map(active =>
      `<a href="#" data-open="${Boolean(active)}" class="site-nav-link sidebar-item ${active}theme-${theme}">x</a>`).join('')).join('')}</nav></aside></div>`);
    const seen = await page.evaluate(() => [...document.querySelectorAll('a')].map(link => { const own = getComputedStyle(link), edge = getComputedStyle(link, '::before');
      return { open: link.dataset.open, metal: own.backgroundImage, color: own.color, glow: own.boxShadow, edge: edge.backgroundImage + edge.backgroundColor }; }));
    const looks = open => new Set(seen.filter(item => item.open === open).map(({ metal, color, glow, edge }) => JSON.stringify([metal, color, glow, edge])));
    assert.equal(new Set(seen.map(item => item.metal)).size, 1); assert.ok(!seen[0].metal.includes('rgb(8, 9, 11)'), 'no sharp black band'); assert.match(seen[0].metal, /rgb\(46, 36, 30\).*rgb\(35, 29, 27\).*rgb\(20, 20, 22\).*rgb\(25, 24, 23\)/);
    assert.equal(looks('true').size, 1, 'every open section looks the same'); assert.equal(looks('false').size, 1);
    const [open, closed] = ['true', 'false'].map(value => seen.find(item => item.open === value));
    assert.match(open.edge, /rgb\(180, 155, 119\)/, 'active dark-champagne border'); assert.match(closed.edge, /rgb\(55, 54, 50\)/, 'inactive subdued rim'); assert.match(open.glow, /rgba\(182, 154, 113, 0\.25\)/, 'only active has a restrained warm halo'); assert.equal(closed.glow, 'none', 'inactive rail rows stay flush, with no raised shadow'); assert.notEqual(open.edge, closed.edge); assert.notEqual(open.glow, closed.glow); assert.notEqual(open.color, closed.color); await page.close();
  }
});
