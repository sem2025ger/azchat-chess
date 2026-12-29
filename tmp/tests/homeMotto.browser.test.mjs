import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { chromium } from '../../server/node_modules/playwright/index.mjs';

// The real style sheet with the same markup as HomeScreen; time is set by hand, so nothing depends on speed.
const block = readFileSync(new URL('../src/screens/HomeMotto.css', import.meta.url), 'utf8');
const part = (word, diamond) => `<span class="home-unified-slogan-part">${diamond ? '<span class="home-unified-slogan-diamond" style="display:inline-block;width:6px;height:6px;transform:rotate(45deg)"></span>' : ''}<span class="home-unified-slogan-word">${word}</span></span>`;
const html = `<style>${block}</style><div class="home-unified-card"><span class="home-unified-slogan" style="display:flex">${part('Play')}${part('Learn', true)}${part('Win', true)}</span></div>`;

test('Home motto: word by word, dissolve, page turn in order, then still', async t => {
  const executablePath = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
  assert.ok(executablePath, 'Chromium required');
  const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', ...JSON.parse(process.env.CHROME_ARGS || '[]')] });
  t.after(() => browser.close());
  const load = async options => { const page = await (await browser.newContext({ viewport: { width: 1536, height: 737 }, reducedMotion: 'no-preference', ...options })).newPage(); await page.setContent(html); return page; };
  // Reading order: Play, diamond, Learn, diamond, Win.
  const at = (page, ms) => page.evaluate(time => {
    for (const a of document.getAnimations()) { a.pause(); a.currentTime = time; }
    return [...document.querySelectorAll('.home-unified-slogan-word,.home-unified-slogan-diamond')].map(e => Number(getComputedStyle(e).opacity));
  }, ms);
  const page = await load();
  assert.deepEqual(await at(page, 0), [0, 0, 0, 0, 0], 'the line starts empty');
  for (const ms of [900, 1500, 4900, 5150]) {
    const seen = await at(page, ms);
    for (let i = 1; i < seen.length; i++) assert.ok(seen[i - 1] >= seen[i] - .01, ms + ' ms: in reading order ' + seen);
    assert.ok(seen[0] > seen[4], ms + ' ms: the last word follows the first ' + seen);
  }
  assert.deepEqual(await at(page, 3000), [1, 1, 1, 1, 1], 'complete the first time');
  assert.deepEqual(await at(page, 4400), [0, 0, 0, 0, 0], 'dissolved');
  assert.deepEqual(await at(page, 6000), [1, 1, 1, 1, 1], 'complete the second time');
  const end = await page.evaluate(() => ({ longest: Math.max(...document.getAnimations().map(a => a.effect.getComputedTiming().endTime)), loops: document.getAnimations().some(a => a.effect.getComputedTiming().iterations !== 1) }));
  assert.ok(end.longest <= 6000 && !end.loops, 'ends and never repeats ' + JSON.stringify(end));

  const calm = await load({ reducedMotion: 'reduce' });
  assert.equal(await calm.evaluate(() => document.getAnimations().length), 0, 'no movement when the visitor asked for none');
  const phone = await load({ viewport: { width: 390, height: 844 } });
  assert.equal(await phone.evaluate(() => document.getAnimations().length), 0, 'phone unchanged');
});
