import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { chromium } from '../../server/node_modules/playwright/index.mjs';

const operator = { VITE_LEGAL_NAME: 'Maria Muster', VITE_LEGAL_STREET: 'Musterstraße 1', VITE_LEGAL_CITY: '44787 Bochum', VITE_LEGAL_EMAIL: 'kontakt@muster.test' };
const fixture = () => ({ name: 'legal-fixture', enforce: 'pre', resolveId(id) {
  if (id === '/__legal_fixture.tsx') return id;
  if (/(?:^|\/)context\/AuthContext(?:\.tsx)?$/.test(id)) return '\0legal-auth';
  if (/(?:^|\/)context\/SocketContext(?:\.tsx)?$/.test(id)) return '\0legal-socket';
}, load(id) {
  if (id === '/__legal_fixture.tsx') return `import '@fontsource/inter/400.css';import '@fontsource/inter/600.css';import '@fontsource/inter/700.css';import '/src/index.css';import React from 'react';import{createRoot}from'react-dom/client';import App from '/src/App.tsx';
const lang=new URLSearchParams(location.search).get('lang');if(lang)localStorage.setItem('app-language',lang);createRoot(document.getElementById('root')).render(<App/>);`;
  if (id === '\0legal-auth') return `import{useState}from'react';let update;const player={session:{access_token:'token-1'},user:{id:'u1',email:'anna@example.test'},profile:{username:'AnnaMuster'},isLoading:false},guest={user:null,session:null,profile:null,isLoading:false};
export function AuthProvider({children}){return children}export function useAuth(){const [value,set]=useState(new URLSearchParams(location.search).has('player')?player:guest);update=set;return {...value,signOut:async()=>{window.signedOut=true;update(guest)}}}`;
  if (id === '\0legal-socket') return 'export function SocketProvider({children}){return children}export function useSocket(){return {socket:null,isConnected:false}}';
}, configureServer(server) {
  server.middlewares.use(async (req, res, next) => {
    if (!/^\/(?:home|profile|settings|impressum|datenschutz|konto-loeschen)?(?:\?|$)/.test(req.url)) return next();
    res.setHeader('content-type', 'text/html');
    res.end(await server.transformIndexHtml('/legal-fixture', '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0"><div id="root"></div><script type="module" src="/__legal_fixture.tsx"></script></body></html>'));
  });
} });
async function serverFor(name, env) {
  const server = await createServer({ configFile: false, plugins: [fixture(), react()], server: { host: '127.0.0.1', port: 0, hmr: false, fs: { strict: false } }, cacheDir: 'node_modules/.vite-legal-' + name,
    optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom/client', 'react-router-dom', 'lucide-react', 'chess.js', '@supabase/supabase-js', 'clsx', 'tailwind-merge'] },
    define: Object.fromEntries(Object.entries({ VITE_SUPABASE_URL: 'https://mock-url.supabase.co', VITE_SUPABASE_ANON_KEY: 'mock', ...env }).map(([k, v]) => ['import.meta.env.' + k, JSON.stringify(v)])) });
  await server.listen(); return server;
}

test('Impressum and Datenschutz: complete with operator data, absent without it', { timeout: 180000 }, async t => {
  const executablePath = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
  assert.ok(executablePath, 'Chromium required');
  const on = await serverFor('on', operator), all = await serverFor('all', { ...operator, VITE_SCHACH_TREFF_VOICE_REVIEW: 'true', VITE_WORLD_CHAT_ENABLED: 'true', VITE_SCHACHSPUR: 'true', VITE_TEAM_TOURNAMENTS_ENABLED: 'true', VITE_SPIELER_V1_ENABLED: 'true', VITE_AI_COACH_ENABLED: 'true', VITE_AI_ORGANIZER_ENABLED: 'true' });
  const off = await serverFor('off', { ...operator, VITE_LEGAL_STREET: '' });
  const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', ...JSON.parse(process.env.CHROME_ARGS || '[]')] });
  t.after(async () => { await browser.close(); await on.close(); await all.close(); await off.close(); });
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const external = [];
  await context.route(/^https?:\/\/(?!127\.0\.0\.1:|localhost:)/, route => { external.push(route.request().url()); return route.abort(); });
  const page = await context.newPage(), errors = []; page.on('pageerror', e => errors.push(String(e)));
  const open = async (server, path, lang, width, height) => { await page.setViewportSize({ width, height }); await page.goto(server.resolvedUrls.local[0] + path + '?lang=' + lang); };
  const capture = async (name, fullPage = false) => { if (process.env.LEGAL_CAPTURE) { await mkdir(process.env.LEGAL_CAPTURE, { recursive: true }); await page.screenshot({ path: join(process.env.LEGAL_CAPTURE, name + '.png'), fullPage }); } };
  const legal = name => page.locator('[data-legal-page="' + name + '"]');

  // On the phone the links are visible above the menu bar and do not cover the page.
  const clear = async label => {
    await page.locator('main [data-legal-links]').scrollIntoViewIfNeeded();
    const r = await page.evaluate(() => { const box = document.querySelector('main [data-legal-links]').getBoundingClientRect(), nav = document.querySelector('[data-mobile-app-nav]').getBoundingClientRect(); const a = document.querySelector('main [data-legal-links] a').getBoundingClientRect(); return { top: box.top, bottom: box.bottom, nav: nav.top, hit: document.elementFromPoint(a.x + a.width / 2, a.y + a.height / 2)?.textContent }; });
    assert.ok(r.top >= 0 && r.bottom <= r.nav + 1 && r.hit === 'Impressum', label + JSON.stringify(r));
  };

  await t.test('the imprint names the operator, address and e-mail', async () => {
    await open(on, 'impressum', 'ru', 1536, 737); await legal('impressum').waitFor();
    const text = await legal('impressum').innerText();
    for (const part of ['§ 5 DDG', 'Maria Muster', 'Musterstraße 1', '44787 Bochum', 'kontakt@muster.test', '§ 18 Abs. 2 MStV', 'Этот текст доступен только на немецком языке.']) assert.ok(text.includes(part), part);
    assert.ok(!text.includes('Telefon'), 'no empty phone line'); assert.equal(await page.title(), 'Impressum – Chessaz.de'); await capture('impressum-1536');
  });
  await t.test('the privacy text names only functions of this build, with unbroken numbering', async () => {
    for (const [server, count, extras] of [[on, 10, false], [all, 13, true]]) {
      await open(server, 'datenschutz', 'de', 1536, 737); await legal('datenschutz').waitFor();
      const text = await legal('datenschutz').innerText();
      for (const part of ['Art. 13', 'Mikrofon', 'World Chat', 'Turniere und Mannschaften', 'in deinem Partienarchiv', 'OpenAI Ireland Ltd.', 'Gemini', 'KI-Trainer', 'Turnierassistent', 'ratings.fide.com']) if (part !== 'Art. 13') assert.equal(text.includes(part), extras, part);
      for (const part of ['Maria Muster', extras ? 'Meine Partien vor anderen Spielern verbergen' : 'Meine Partien nicht im Chat zeigen', 'über einen Link, den wir dir per E-Mail schicken', 'Vercel Inc.', 'Render Services, Inc.', 'Supabase, Inc.', 'Art. 46', 'Widerspruchsrecht', 'Landesbeauftragten für Datenschutz', '§ 25 Abs. 2 Nr. 2 TDDDG']) assert.ok(text.includes(part), part);
      assert.ok(!text.includes('Sentry'));
      const numbers = (await legal('datenschutz').locator('h2').allInnerTexts()).map(h => /^(\d+)\./.exec(h)?.[1]).filter(Boolean).map(Number);
      assert.deepEqual(numbers, Array.from({ length: count }, (_, i) => i + 1));
    }
    await capture('datenschutz-1536');
  });
  await t.test('two clicks at most from the start page, on the computer and on the phone', async () => {
    for (const lang of ['de', 'en', 'az', 'tr', 'ua', 'ru']) {
      await open(on, 'home', lang, 1536, 737);
      const links = page.locator('aside [data-legal-links] a'); await links.first().waitFor();
      for (const box of [await links.nth(0).boundingBox(), await links.nth(1).boundingBox()]) assert.ok(box.x >= 0 && box.x + box.width <= 240 && box.y + box.height <= 737, lang + JSON.stringify(box));
    }
    await capture('home-1536'); await page.locator('aside [data-legal-links] a').first().click(); await legal('impressum').waitFor();
    await open(on, 'home', 'ru', 390, 844); await page.locator('[data-mobile-app-nav] a[href="/profile"]').click();
    await page.locator('#auth-email').waitFor(); const link = page.locator('main [data-legal-links] a[href="/datenschutz"]'); await clear('/profile'); await link.scrollIntoViewIfNeeded(); await capture('profile-390'); await link.click();
    await legal('datenschutz').waitFor(); await capture('datenschutz-390');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no sideways scrolling');
    await page.locator('.legal-page > p:last-child a').scrollIntoViewIfNeeded(); await page.locator('.legal-page > p:last-child a').click(); await legal('impressum').waitFor();
    await open(on, 'settings', 'ru', 390, 844); await page.locator('.settings-hub-link').first().waitFor(); await clear('/settings'); await capture('settings-390');
  });
  await t.test('eight menu entries and the legal links are visible together without scrolling', async () => {
    const eight = await serverFor('eight', { ...operator, VITE_PUZZLES: 'true', VITE_CLUBS_NRW_ENABLED: 'true', VITE_SPIELTAG_ENABLED: 'true', VITE_WORLD_CHAT_ENABLED: 'true' });
    t.after(() => eight.close());
    for (const [width, height] of [[1280, 650], [1366, 768], [1536, 737]]) for (const lang of ['de', 'ru']) {
      await open(eight, 'impressum', lang, width, height); await legal('impressum').waitFor();
      const m = await page.evaluate(() => { const a = document.querySelector('aside'), nav = a.querySelector('nav'), box = nav.parentElement, links = [...nav.querySelectorAll('a')].map(e => e.getBoundingClientRect()), foot = a.querySelector('[data-legal-links]').getBoundingClientRect(); return { count: links.length, scroll: box.scrollHeight - box.clientHeight, last: links.at(-1).bottom, end: box.getBoundingClientRect().bottom, foot: innerHeight - foot.bottom, settings: innerHeight - a.querySelector('a[href="/settings"]').getBoundingClientRect().bottom }; });
      assert.ok(m.count === 8 && m.scroll <= 1 && m.last <= m.end && m.foot >= 4 && m.settings >= 30, width + 'x' + height + lang + JSON.stringify(m));
    }
    await capture('menu-1536');
  });
  await t.test('registration points to the privacy text, sign-in does not', async () => {
    for (const lang of ['de', 'en', 'az', 'tr', 'ua', 'ru']) {
      await open(on, 'profile', lang, 1536, 900); await page.locator('#auth-email').waitFor();
      assert.equal(await page.locator('[data-registration-privacy]').count(), 0);
      await page.locator('main button[type="button"]').nth(1).click(); await page.locator('#auth-display-name').waitFor();
      assert.equal(await page.locator('[data-registration-privacy] a').getAttribute('href'), '/datenschutz');
    }
    await capture('register-1536');
  });
  await t.test('maintenance mode hides the site but not the legal pages', async () => {
    const hold = await serverFor('hold', { ...operator, VITE_MAINTENANCE_MODE: 'true' }); t.after(() => hold.close());
    for (const path of ['home', 'profile', 'settings']) {
      await open(hold, path, 'de', 390, 844); await page.getByText('We are preparing for launch.').waitFor(); assert.equal(await page.locator('h1').innerText(), 'chessaz.de');
      assert.equal(await page.locator('[data-legal-links] a').count(), 2);
      assert.equal(await page.locator('aside, [data-mobile-app-nav], #auth-email').count(), 0, path);
    }
    await capture('maintenance-390');
    await page.locator('[data-legal-links] a').first().click(); await legal('impressum').waitFor();
    await page.locator('.legal-page > p:last-child a').click(); await legal('datenschutz').waitFor();
    assert.equal(await page.locator('aside, [data-mobile-app-nav]').count(), 0);
  });
  await t.test('incomplete operator data: no links, no pages', async () => {
    await open(off, 'impressum', 'de', 1536, 737); await page.waitForURL(/\/home/);
    assert.equal(await page.locator('[data-legal-links]').count(), 0);
  });
  await t.test('account deletion: needs the exact name, reports refusals, signs out only after success', async () => {
    const del = await serverFor('delete', { ...operator, VITE_ACCOUNT_DELETION_ENABLED: 'true', VITE_SERVER_URL: 'https://server.test' });
    t.after(() => del.close());
    const calls = []; let answer = [409, { code: 'active_game' }];
    await context.route('https://server.test/**', route => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
      calls.push([route.request().url(), route.request().postDataJSON(), route.request().headers().authorization]);
      return route.fulfill({ status: answer[0], json: answer[1], headers: { 'access-control-allow-origin': '*' } });
    });
    const signIns = [];
    await context.route('https://mock-url.supabase.co/auth/v1/**', route => {
      const url = route.request().url(), headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': 'x-supabase-api-version' };
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (!url.includes('grant_type=password')) { signIns.push(new URL(url).pathname.split('/').at(-1)); return route.fulfill({ status: 204, headers }); }
      const { email, password } = route.request().postDataJSON(); signIns.push(email + ' ' + password);
      return password === 'richtig-1' ? route.fulfill({ status: 200, headers, json: { access_token: 'fresh.' + btoa(JSON.stringify({ sub: 'u1', exp: 4102444800 })) + '.x', token_type: 'bearer', expires_in: 3600, refresh_token: 'r', user: { id: 'u1', email } } })
        : route.fulfill({ status: 400, headers: { ...headers, 'x-supabase-api-version': '2024-01-01' }, json: { code: 'invalid_credentials', message: 'Invalid login credentials' } });
    });
    const state = value => page.locator('[data-delete-account="' + value + '"]');
    const guest = async lang => { await open(del, 'konto-loeschen', lang, 1536, 737); await state('idle').waitFor(); };
    for (const lang of ['de', 'en', 'az', 'tr', 'ua', 'ru']) {
      await guest(lang); assert.equal(await page.locator('#delete-account-name').count(), 0); assert.equal(await page.locator('main a[href="/profile"]').count(), 1);
      await open(del, 'konto-loeschen', lang + '&player=1', 390, 844); await page.locator('#delete-account-name').waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, lang);
    }
    const button = page.locator('.legal-page form button'), input = page.locator('#delete-account-name'), secret = page.locator('#delete-account-password');
    assert.equal(await button.isDisabled(), true); await input.fill('annamuster'); assert.equal(await button.isDisabled(), true, 'the password is needed'); await secret.fill('falsch-1'); await button.click(); await state('confirmation_mismatch').waitFor(); assert.deepEqual(calls, []);
    await input.fill('AnnaMuster'); await capture('delete-390'); await button.click(); await state('password_required').waitFor(); assert.deepEqual([calls, signIns], [[], ['anna@example.test falsch-1']]);
    await secret.fill('richtig-1'); await button.click(); await state('active_game').waitFor();
    assert.deepEqual(calls, [['https://server.test/api/account/delete', { confirm: 'AnnaMuster' }, 'Bearer fresh.' + btoa(JSON.stringify({ sub: 'u1', exp: 4102444800 })) + '.x']]); assert.deepEqual(signIns.slice(1), ['anna@example.test richtig-1', 'logout'], 'the second sign-in ends after a refusal'); assert.equal(await page.evaluate(() => window.signedOut), undefined);
    answer = [503, { code: 'unavailable' }]; await button.click(); await state('failed').waitFor(); assert.equal(await page.evaluate(() => window.signedOut), undefined);
    answer = [200, { deleted: true }]; await button.click(); await state('done').waitFor(); assert.equal(await page.evaluate(() => window.signedOut), true);
    await open(del, 'konto-loeschen', 'de&player=1', 1536, 737); await input.fill('AnnaMuster'); await secret.fill('richtig-1'); answer = [202, { deleted: true, pending: true }]; await button.click(); await state('pending').waitFor(); assert.equal(await page.evaluate(() => window.signedOut), true, 'closed, the rest follows');
    await open(del, 'datenschutz', 'de', 1536, 737); await legal('datenschutz').waitFor(); assert.equal(await legal('datenschutz').locator('a[href="/konto-loeschen"]').count(), 1);
    await open(on, 'konto-loeschen', 'de', 1536, 737); await page.waitForURL(/\/home/);
    await open(del, 'konto-loeschen', 'ru&player=1', 1536, 737); await page.locator('#delete-account-name').waitFor(); await capture('delete-1536');
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(external.filter(url => !/^https:\/\/(mock-url\.supabase\.co|server\.test)\//.test(url)), [], 'no request to other companies');
});

test('a public production build without operator data fails, every other build passes', async () => {
  const { default: config } = await import('../vite.config.ts'), before = process.env.VERCEL_ENV;
  const guard = config.plugins.flat().find(plugin => plugin.name === 'chessaz-build-commit');
  const check = (vercel, env) => { process.env.VERCEL_ENV = vercel; guard.configResolved({ env }); };
  try {
    assert.throws(() => check('production', {}), /Impressum is incomplete/);
    assert.throws(() => check('production', { ...operator, VITE_LEGAL_EMAIL: '' }), /Impressum is incomplete/);
    assert.throws(() => check('production', { VITE_MAINTENANCE_MODE: 'true' }), /Impressum is incomplete/);
    check('production', operator); check('production', { ...operator, VITE_MAINTENANCE_MODE: 'true' }); check('preview', {});
  } finally { if (before === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = before; }
});

test('no image, font or script of another company in the styles', () => {
  const files = dir => readdirSync(dir, { withFileTypes: true }).flatMap(f => f.isDirectory() ? files(join(dir, f.name)) : join(dir, f.name));
  const root = new URL('../src', import.meta.url).pathname;
  for (const file of files(root).filter(f => /\.(css|tsx?)$/.test(f))) assert.doesNotMatch(readFileSync(file, 'utf8'), /url\(\s*['"]?https?:|<(?:script|img|link)[^>]+(?:src|href)=["']https?:/, file);
});
