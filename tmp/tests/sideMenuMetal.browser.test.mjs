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
    assert.equal(new Set(seen.map(item => item.metal)).size, 1); assert.ok(!seen[0].metal.includes('rgb(8, 9, 11)'), 'no sharp black band'); assert.match(seen[0].metal, /128deg, rgb\(33, 28, 24\).*rgb\(28, 25, 23\).*rgb\(20, 20, 22\).*rgb\(24, 22, 20\)/);
    assert.equal(looks('true').size, 1, 'every open section looks the same'); assert.equal(looks('false').size, 1);
    const [open, closed] = ['true', 'false'].map(value => seen.find(item => item.open === value));
    assert.match(open.edge, /rgb\(192, 170, 134\)/, 'active dark-champagne border'); assert.match(closed.edge, /rgb\(55, 54, 50\)/, 'inactive subdued rim'); assert.match(open.glow, /rgba\(194, 171, 135, 0\.32\)/, 'only active has a restrained warm halo'); assert.equal(closed.glow, 'none', 'inactive rail rows stay flush, with no raised shadow'); assert.notEqual(open.edge, closed.edge); assert.notEqual(open.glow, closed.glow); assert.notEqual(open.color, closed.color); await page.close();
  }
});

test('desktop side menu: selected edge and halo cross-fade without movement, respecting reduced motion', { timeout: 60000 }, async t => {
  const executablePath = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync); assert.ok(executablePath, 'Chromium required');
  const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', ...JSON.parse(process.env.CHROME_ARGS || '[]')] }); t.after(() => browser.close());
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion });
    await page.setContent(`<style>${css}</style><div id="root"><aside><nav><a href="#" class="site-nav-link sidebar-item sidebar-item-active theme-premium">Home</a><a href="#" class="site-nav-link sidebar-item theme-emerald">Analysis</a></nav></aside></div>`);
    const result = await page.evaluate(async () => {
      const links = [...document.querySelectorAll('a')];
      const snapshot = () => links.map(el => {
        const own = getComputedStyle(el), pseudo = getComputedStyle(el, '::before'), rect = el.getBoundingClientRect();
        return { edge: pseudo.backgroundImage, halo: own.boxShadow, metal: own.backgroundImage, transform: own.transform, rect: [rect.x, rect.y, rect.width, rect.height], duration: pseudo.transitionDuration };
      });
      const before = snapshot();
      links[0].classList.remove('sidebar-item-active');
      links[1].classList.add('sidebar-item-active');
      snapshot(); // flush the style change to instantiate CSS transitions
      const animations = document.getAnimations().filter(a => a instanceof CSSTransition);
      for (const animation of animations) { animation.pause(); animation.currentTime = 90; }
      const mid = snapshot();
      for (const animation of animations) animation.finish();
      const after = snapshot();
      return { before, mid, after, properties: animations.map(a => a.transitionProperty) };
    });
    const { before, mid, after, properties } = result;
    assert.equal(after[0].edge, before[1].edge);
    assert.equal(after[1].edge, before[0].edge);
    assert.equal(after[0].halo, before[1].halo);
    assert.equal(after[1].halo, before[0].halo);
    for (let i = 0; i < 2; i++) {
      for (const current of [mid, after]) {
        assert.equal(current[i].metal, before[i].metal);
        assert.equal(current[i].transform, 'none');
        assert.deepEqual(current[i].rect, before[i].rect);
      }
    }
    if (reducedMotion === 'reduce') {
      assert.equal(properties.length, 0);
      assert.deepEqual(mid, after);
      assert.equal(after[0].duration, '0s');
    } else {
      assert.ok(properties.includes('--desktop-nav-rim-top') && properties.includes('--desktop-nav-rim-bottom') && properties.includes('box-shadow'));
      for (let i = 0; i < 2; i++) {
        assert.notEqual(mid[i].edge, before[i].edge);
        assert.notEqual(mid[i].edge, after[i].edge);
        assert.notEqual(mid[i].halo, before[i].halo);
        assert.notEqual(mid[i].halo, after[i].halo);
      }
    }

    // Actual pointer press: a restrained surface response only; no row displacement.
    const button = page.locator('a').nth(1);
    const pressedSnapshot = () => button.evaluate(el => {
      const own = getComputedStyle(el), r = el.getBoundingClientRect();
      return { top: own.getPropertyValue('--desktop-nav-surface-top').trim(), metal: own.backgroundImage, transform: own.transform, rect: [r.x, r.y, r.width, r.height] };
    });
    const pos = await button.boundingBox();
    assert.ok(pos && pos.width && pos.height);
    await page.mouse.move(pos.x + pos.width / 2, pos.y + pos.height / 2);
    const resting = await pressedSnapshot();
    await page.mouse.down();
    await page.waitForFunction(() => getComputedStyle(document.querySelectorAll('a')[1]).getPropertyValue('--desktop-nav-surface-top').trim() === 'rgb(40, 34, 30)');
    const pressed = await pressedSnapshot();
    assert.notEqual(pressed.metal, resting.metal);
    assert.deepEqual(pressed.rect, resting.rect);
    assert.equal(pressed.transform, 'none');
    await page.mouse.up();
    await page.waitForFunction(() => getComputedStyle(document.querySelectorAll('a')[1]).getPropertyValue('--desktop-nav-surface-top').trim() === 'rgb(33, 28, 24)');
    assert.deepEqual(await pressedSnapshot(), resting);

    // Uniform, gently fading press pulse: no directional highlight, no movement.
    const pulse = () => button.evaluate(el => {
      const s = getComputedStyle(el, '::after');
      return { position: s.backgroundPosition, image: s.backgroundImage, color: s.backgroundColor, opacity: Number(s.opacity), display: s.display, pointer: s.pointerEvents };
    });
    await page.waitForFunction(() => Number(getComputedStyle(document.querySelectorAll('a')[1], '::after').opacity) === 0 || getComputedStyle(document.querySelectorAll('a')[1], '::after').display === 'none');
    const idle = await pulse();
    await page.mouse.down();
    if (reducedMotion !== 'reduce') {
      await page.waitForFunction(() => Number(getComputedStyle(document.querySelectorAll('a')[1], '::after').opacity) === 1);
      const full = await pulse();
      assert.equal(full.image, 'none');
      assert.equal(full.color, 'rgba(209, 181, 146, 0.1)');
      assert.equal(full.position, idle.position);
      assert.equal(full.pointer, 'none');
    } else assert.equal((await pulse()).display, 'none');
    await page.mouse.up();
    if (reducedMotion !== 'reduce') {
      await page.waitForFunction(() => {
        const s = getComputedStyle(document.querySelectorAll('a')[1], '::after');
        return Number(s.opacity) > 0 && Number(s.opacity) < 1;
      });
      const fade = await pulse();
      assert.equal(fade.position, idle.position);
      assert.equal(fade.image, 'none');
      await page.waitForFunction(() => Number(getComputedStyle(document.querySelectorAll('a')[1], '::after').opacity) === 0);
      assert.deepEqual(await pulse(), idle);
      // A quick actual click still produces a detectable uniform response.
      await page.mouse.down();
      await page.waitForTimeout(35);
      const quick = await pulse();
      assert.ok(quick.opacity > 0 && quick.opacity <= 1);
      await page.mouse.up();
      await page.waitForFunction(() => Number(getComputedStyle(document.querySelectorAll('a')[1], '::after').opacity) === 0);
    }
    assert.deepEqual(await button.boundingBox(), pos);
    await page.close();
  }
});
