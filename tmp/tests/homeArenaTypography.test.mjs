import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {mkdtemp, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {chromium} from '../../server/node_modules/playwright/index.mjs';
import {sectionsFixturePlugin} from './sectionsFixtures.mjs';

// Synthetic fixture only: never request Google Fonts, Supabase or the live site.
// A delayed local imitation of the old stylesheet exposes a regression if the
// Arena starts depending on an external, swapping font again.
const fontDirectory = new URL('../node_modules/@fontsource/cormorant-garamond/', import.meta.url);
const delayedStylesheet = readFileSync(new URL('700-italic.css', fontDirectory), 'utf8')
  .replace(/url\(\.\/files\/([^)]*)\)/g, (_, file) =>
    `url(data:font/${file.endsWith('.woff2') ? 'woff2' : 'woff'};base64,${readFileSync(new URL(`files/${file}`, fontDirectory)).toString('base64')})`);
const texts = {
  de: ['Spielen', 'Lernen', 'Siegen'], en: ['Play', 'Learn', 'Win'],
  ru: ['Играй', 'Учись', 'Побеждай'], ua: ['Грай', 'Навчайся', 'Перемагай'],
  az: ['Oyna', 'Öyrən', 'Qalib gəl'], tr: ['Oyna', 'Öğren', 'Kazan'],
};

function firstPaintSampler() {
  const measure = () => {
    const slogan = document.querySelector('.home-unified-slogan');
    const arena = document.querySelector('.desktop-home-arena');
    if (!arena || !slogan?.getClientRects().length) return null;
    const title = arena.querySelector('h1:not(.chess-arena-reference-title)');
    const words = [...slogan.querySelectorAll('.home-unified-slogan-word')];
    const rect = element => {
      const range = document.createRange(); range.selectNodeContents(element);
      const r = range.getBoundingClientRect(); return [r.x, r.y, r.width, r.height];
    };
    const style = getComputedStyle(slogan);
    return {
      geometry: [rect(title), ...words.map(rect)],
      text: words.map(el => el.textContent),
      family: style.fontFamily, weight: style.fontWeight, style: style.fontStyle,
      fontLoaded: words.every(el => document.fonts.check(`italic 700 ${style.fontSize} "Cormorant Garamond"`, el.textContent)),
      faces: [...document.fonts].filter(font => font.family === 'Cormorant Garamond' && font.style === 'italic' && font.weight === '700').map(font => font.status),
    };
  };
  window.arenaRead = measure;
  window.arenaInitial = null;
  window.arenaFrames = [];
  const sample = () => {
    if (measure()) {
      // A render has committed; take the next frame, without waiting for font readiness.
      requestAnimationFrame(function capture() {
        const frame = measure();
        if (!frame) return;
        if (!window.arenaInitial) window.arenaInitial = frame;
        window.arenaFrames.push(frame.geometry);
        if (window.arenaFrames.length < 180) requestAnimationFrame(capture);
      });
    } else requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
}

test('cold desktop Arena uses the real local italic font without a visible late typography shift in all six languages', {timeout: 120000}, async () => {
  const binary = process.env.CHROME_BIN || ['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);
  assert.ok(binary, 'Chromium required');
  const plugin = sectionsFixturePlugin();
  const load = plugin.load.bind(plugin);
  plugin.load = id => {
    const result = load(id);
    return id === '/__sections_fixture.tsx'
      ? result.replace("setItem('app-language',\"de\")", "setItem('app-language',location.hash.slice(1)||'de')")
      : result;
  };
  const cacheDir = await mkdtemp(join(tmpdir(), 'chessaz-home-arena-vite-'));
  const server = await createServer({configFile:false,envDir:false,cacheDir,plugins:[plugin,react()],
    server:{host:'127.0.0.1',port:0,hmr:false},
    optimizeDeps:{include:['react','react-dom/client','react-router-dom','chess.js','lucide-react'],noDiscovery:true},
    define:{'import.meta.env.VITE_HOME_UNIFIED_CARD':JSON.stringify('true'),'import.meta.env.VITE_TEAM_TOURNAMENTS_ENABLED':JSON.stringify('false'),'import.meta.env.VITE_SERVER_URL':JSON.stringify('https://sections-fixture.invalid')}});
  let browser;
  try {
    await server.listen();
    const base = `http://127.0.0.1:${server.httpServer.address().port}/sections-fixture`;
    browser = await chromium.launch({executablePath:binary,args:['--no-sandbox','--disable-dev-shm-usage']});
    for (const [lang, words] of Object.entries(texts)) {
      const context = await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'no-preference'});
      try {
        const googleRequests = [];
        await context.route('**/*', async route => {
          const url = new URL(route.request().url());
          if (url.hostname === '127.0.0.1' || url.protocol === 'data:') return route.continue();
          if (url.hostname === 'fonts.googleapis.com') {
            googleRequests.push(url.href);
            await new Promise(resolve => setTimeout(resolve, 750));
            return route.fulfill({contentType:'text/css',body:delayedStylesheet});
          }
          return route.abort();
        });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
        await page.addInitScript(firstPaintSampler);
        await page.goto(`${base}#${lang}`, {waitUntil:'domcontentloaded'});
        try { await page.waitForFunction(() => window.arenaInitial !== null, undefined, {timeout:15000}); }
        catch (error) { throw new Error(`${lang} Arena never painted: ${JSON.stringify({errors, body:await page.locator('body').innerText()})}`, {cause:error}); }
        const first = await page.evaluate(() => window.arenaInitial);
        await page.waitForTimeout(1000);
        const stable = await page.evaluate(() => window.arenaRead());
        assert.deepEqual(stable.text, words, lang);
        assert.equal(first.family, '"Cormorant Garamond", Georgia, serif', lang);
        assert.equal(first.weight, '700', lang);
        assert.equal(first.style, 'italic', lang);
        assert.ok(first.fontLoaded && first.faces.includes('loaded'), `${lang} first painted italic face: ${JSON.stringify({first,stable,googleRequests:googleRequests.length})}`);
        assert.ok(stable.fontLoaded, lang);
        const frames = await page.evaluate(() => window.arenaFrames);
        assert.ok(frames.length > 1, `${lang} frame samples`);
        for (const geometry of [...frames,stable.geometry]) {
          for (let i=0;i<first.geometry.length;i++) {
            for (let j=0;j<4;j++) assert.ok(Math.abs(first.geometry[i][j]-geometry[i][j])<=0.25, `${lang} Arena geometry ${JSON.stringify({first:first.geometry,frame:geometry})}`);
          }
        }
        // Unlike a computed font-family string, DevTools reports the face that drew each glyph.
        const cdp = await context.newCDPSession(page);
        await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
        const {root} = await cdp.send('DOM.getDocument');
        const {nodeIds} = await cdp.send('DOM.querySelectorAll',{nodeId:root.nodeId,selector:'.home-unified-slogan-word'});
        for (const nodeId of nodeIds) {
          const {fonts} = await cdp.send('CSS.getPlatformFontsForNode',{nodeId});
          assert.ok(fonts.length && fonts.every(font => font.isCustomFont && font.familyName.startsWith('Cormorant Garamond')), `${lang} ${JSON.stringify(fonts)}`);
        }
        await cdp.detach();
        assert.equal(googleRequests.length, 0, `${lang} must not fetch typography from Google`);
      } finally { await context.close(); }
    }
    const mobile = await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
    try {
      await mobile.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
      const page = await mobile.newPage();
      await page.goto(`${base}#ru`, {waitUntil:'domcontentloaded'});
      await page.locator('.mobile-home-brand-name').waitFor({state:'visible'});
      await page.evaluate(() => document.fonts.ready);
      const state = await page.evaluate(() => ({
        hidden: !document.querySelector('.home-unified-slogan').getClientRects().length,
        title: document.querySelector('.mobile-home-wordmark').innerText,
        family: getComputedStyle(document.querySelector('.chess-arena-reference-title')).fontFamily,
        faces: [...document.fonts].filter(font => font.family === 'Cormorant Garamond' && font.style === 'italic' && font.weight === '700').map(font => font.status),
      }));
      assert.deepEqual(state,{hidden:true,title:'Chessaz.de',family:'"Bodoni Moda", Georgia, serif',faces:['unloaded','unloaded','unloaded']});
    } finally { await mobile.close(); }
  } finally { await browser?.close(); await server.close(); await rm(cacheDir,{recursive:true,force:true}); }
});
