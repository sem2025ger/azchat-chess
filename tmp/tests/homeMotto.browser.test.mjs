import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { chromium } from '../../server/node_modules/playwright/index.mjs';

// Real stylesheet and the HomeScreen word/letter markup. Set time directly.
const block = readFileSync(new URL('../src/screens/HomeMotto.css', import.meta.url), 'utf8');
const part = (word, offset, diamond) => `<span class="home-unified-slogan-part" style="display:inline-flex;align-items:center;gap:9px">${diamond ? `<span class="home-unified-slogan-diamond" style="display:inline-block;width:6px;height:6px;transform:rotate(45deg);--motto-letter:${offset-1}"></span>` : ''}<span class="home-motto-word-slot"><span class="home-unified-slogan-word">${word}</span><span class="home-motto-letters" aria-hidden="true">${Array.from(word).map((letter,i)=>`<span class="home-motto-letter" style="--motto-letter:${offset+i}">${letter}</span>`).join('')}</span></span></span>`;
const words = ['Play','Learn','Win'];
const html = `<style>${block}</style><div class="home-unified-card"><span class="home-unified-slogan" style="display:flex;gap:9px">${words.map((word,i)=>part(word,words.slice(0,i).reduce((n,w)=>n+Array.from(w).length+1,0),i>0)).join('')}</span></div>`;

test('Home motto: words, dissolve, letter-by-letter with diamonds, then still and no layout shift', async t => {
  const executablePath = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
  assert.ok(executablePath, 'Chromium required');
  const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', ...JSON.parse(process.env.CHROME_ARGS || '[]')] });
  t.after(() => browser.close());
  const load = async options => { const page = await (await browser.newContext({ viewport: { width: 1536, height: 737 }, reducedMotion: 'no-preference', ...options })).newPage(); await page.setContent(html); return page; };
  const at = (page, ms) => page.evaluate(time => {
    for (const a of document.getAnimations()) { a.pause(); a.currentTime = time; }
    const opacity = e => Number(getComputedStyle(e).opacity);
    return { words:[...document.querySelectorAll('.home-unified-slogan-word,.home-unified-slogan-diamond')].map(opacity),
      letters:[...document.querySelectorAll('.home-motto-letter,.home-unified-slogan-diamond')].map(e=>opacity(e)*(e.parentElement.classList.contains('home-motto-letters')?opacity(e.parentElement):1)),
      boxes:[...document.querySelectorAll('.home-unified-slogan-part,.home-unified-slogan-word')].map(e=>{ const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height]; }) };
  }, ms);
  const page = await load();
  const start = await at(page, 0); assert.deepEqual(start.words, [0,0,0,0,0]);
  for(const ms of [900,1500]){const {words:seen,boxes}=await at(page,ms);for(let i=1;i<seen.length;i++)assert.ok(seen[i-1]>=seen[i]-.01);assert.ok(seen[0]>seen[4]);assert.deepEqual(boxes,start.boxes);}
  assert.deepEqual((await at(page,3000)).words,[1,1,1,1,1]);
  assert.deepEqual((await at(page,4400)).words,[0,0,0,0,0]);
  for(const ms of [4650,4900,5100,5250]){const {letters,boxes}=await at(page,ms);for(let i=1;i<letters.length;i++)assert.ok(letters[i-1]>=letters[i]-.01,ms+' '+letters); assert.ok(letters[0]>letters.at(-1));assert.deepEqual(boxes,start.boxes);}
  assert.ok((await at(page,6000)).letters.every(x=>x===1),'all letters and both diamonds have appeared');
  const end=await at(page,6900);assert.deepEqual(end.words,[1,1,1,1,1]);assert.deepEqual(end.boxes,start.boxes);assert.equal(end.letters.filter((_,i)=>![4,10].includes(i)).every(x=>x===0),true,'original word replaces decorative letters');
  assert.equal(await page.locator('.home-motto-letters:not([aria-hidden="true"])').count(),0);
  const duration=await page.evaluate(()=>({longest:Math.max(...document.getAnimations().map(a=>a.effect.getComputedTiming().endTime)),loops:document.getAnimations().some(a=>a.effect.getComputedTiming().iterations!==1)}));assert.ok(duration.longest<=6800&&!duration.loops);
  for(const options of [{reducedMotion:'reduce'},{viewport:{width:390,height:844}}]){const still=await load(options);assert.equal(await still.evaluate(()=>document.getAnimations().length),0);assert.equal(await still.locator('.home-motto-letters').first().evaluate(e=>getComputedStyle(e).display),'none');}
});
