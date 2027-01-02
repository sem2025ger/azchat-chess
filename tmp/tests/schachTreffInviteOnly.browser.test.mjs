import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { chromium } from '../../server/node_modules/playwright/index.mjs';

const club = '22222222-2222-4222-8222-222222222222', room = '77777777-7777-4777-8777-777777777777';
// Answers like the database: a closed Schach-Treff does not exist for people who are not members.
const supabase = `const q = new URLSearchParams(location.search), who = sessionStorage.who = q.get('who') ?? sessionStorage.who ?? 'guest', club = '${club}', room = '${room}';
const member = who === 'admin' || who === 'moderator' || who === 'member', open = q.get('open') === '1';
window.calls = [];
function answer(table, filters, single, write) {
  if (write) { window.calls.push([table, write]); return { data: null, error: null }; }
  if (table === 'chess_clubs') {
    if (filters.kind === 'room') return { data: who === 'rooms' ? [{ id: room, name: 'SV Beispiel 1920' }] : [], error: null };
    const visible = (filters.slug === 'chessaz-deutsch' || filters.id === club) && (open || member);
    return { data: visible ? { id: club, slug: 'chessaz-deutsch', kind: 'community', name: 'ChessAZ Deutsch', is_open: open, pinned_body: null, pinned_by: null } : null, error: null };
  }
  if (table === 'chess_club_members') return { data: single ? member ? { user_id: 'u1', role: who === 'member' ? 'member' : who } : null : member ? [{ user_id: 'u1' }] : [], error: null };
  if (table === 'profiles') return { data: single ? { id: 'u1', username: 'Shah' } : [{ id: 'u1', username: 'Shah' }], error: null };
  return { data: single ? null : [], error: null };
}
function from(table) { const filters = {}; let single = false, write = null; const chain = new Proxy({}, { get(_, key) {
  if (key === 'then') { const result = Promise.resolve(answer(table, filters, single, write)); return result.then.bind(result); }
  return (...args) => { if (key === 'eq') filters[args[0]] = args[1]; if (key === 'maybeSingle' || key === 'single') single = true; if (['insert', 'update', 'delete', 'upsert'].includes(key)) write = [key, args[0]]; return chain; };
} }); return chain; }
const channel = { on: () => channel, subscribe: () => channel, track: async () => {}, untrack: async () => {}, unsubscribe: async () => {}, presenceState: () => ({}) };
export const supabase = { from, channel: () => channel, removeChannel: async () => {}, realtime: { setAuth() {} }, auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), getSession: async () => ({ data: { session: null }, error: null }) },
  rpc: (name, args) => { window.calls.push([name, args]); const result = Promise.resolve({ data: name === 'create_club_invite' ? 'a'.repeat(32) : name === 'revoke_club_invites' ? null : [], error: null }); result.abortSignal = () => result; return result; } };
export const hasPasswordRecoveryIntent = () => false, clearPasswordRecoveryIntent = () => {}, signInAgain = async () => null;`;
const auth = `const who = new URLSearchParams(location.search).get('who') ?? sessionStorage.who ?? 'guest', value = who === 'guest' ? { user: null, session: null, profile: null, isLoading: false, signOut: async () => {} } : { user: { id: 'u1' }, session: { access_token: 't', user: { id: 'u1' } }, profile: { id: 'u1', username: 'Shah' }, isLoading: false, signOut: async () => {} };
export function AuthProvider({ children }) { return children } export function useAuth() { return value }`;
const fixture = () => ({ name: 'invite-only', enforce: 'pre', resolveId(id) {
  if (id === '/__invite_fixture.tsx') return id;
  if (/(?:^|\/)services\/supabase(?:\.ts)?$/.test(id)) return '\0invite-supabase';
  if (/(?:^|\/)context\/AuthContext(?:\.tsx)?$/.test(id)) return '\0invite-auth';
  if (/(?:^|\/)context\/SocketContext(?:\.tsx)?$/.test(id)) return '\0invite-socket';
}, load(id) {
  if (id === '/__invite_fixture.tsx') return `import '@fontsource/inter/400.css';import '@fontsource/inter/600.css';import '/src/index.css';import React from 'react';import{createRoot}from'react-dom/client';import App from '/src/App.tsx';
const lang=new URLSearchParams(location.search).get('lang');if(lang)localStorage.setItem('app-language',lang);createRoot(document.getElementById('root')).render(<App/>);`;
  if (id === '\0invite-supabase') return supabase;
  if (id === '\0invite-auth') return auth;
  if (id === '\0invite-socket') return 'export function SocketProvider({children}){return children}export function useSocket(){return {socket:null,isConnected:false}}';
}, configureServer(server) { server.middlewares.use(async (req, res, next) => {
  if (!/^\/(?:chat|world-chat|profile|home)?(?:\?|$)/.test(req.url)) return next();
  res.setHeader('content-type', 'text/html'); res.end(await server.transformIndexHtml('/invite', '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0"><div id="root"></div><script type="module" src="/__invite_fixture.tsx"></script></body></html>'));
}); } });
const titles = { de: 'Zugang auf Einladung', en: 'By invitation', az: 'Giriş dəvətlə', tr: 'Davetle giriş', ua: 'Вхід за запрошенням', ru: 'Вход по приглашению' };

test('Schach-Treff by invitation: the card for visitors, the link for admins', { timeout: 180000 }, async t => {
  const executablePath = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync); assert.ok(executablePath, 'Chromium required');
  const server = await createServer({ configFile: false, plugins: [fixture(), react()], server: { host: '127.0.0.1', port: 0, hmr: false, fs: { strict: false } }, cacheDir: 'node_modules/.vite-invite-only',
    optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom/client', 'react-router-dom', 'lucide-react', 'chess.js', '@supabase/supabase-js', 'clsx', 'tailwind-merge'] },
    define: Object.fromEntries(['VITE_SCHACH_TREFF_V2', 'VITE_SCHACH_TREFF_MODERATION_ENABLED', 'VITE_WORLD_CHAT_ENABLED', 'VITE_HOME_UNIFIED_CARD'].map(key => ['import.meta.env.' + key, '"true"'])) });
  await server.listen(); const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', ...JSON.parse(process.env.CHROME_ARGS || '[]')] });
  t.after(async () => { await browser.close(); await server.close(); });
  const context = await browser.newContext({ reducedMotion: 'reduce' }), errors = [];
  const open = async (path, width = 1440, height = 900) => { const page = await context.newPage(); page.on('pageerror', e => errors.push(String(e))); await page.setViewportSize({ width, height }); await page.goto(server.resolvedUrls.local[0] + path); return page; };
  const capture = async (page, name) => { if (process.env.INVITE_CAPTURE) { await mkdir(process.env.INVITE_CAPTURE, { recursive: true }); await page.screenshot({ path: join(process.env.INVITE_CAPTURE, name + '.png') }); } };

  await t.test('six languages, computer and phone, guests and signed-in players', async () => {
    for (const [lang, title] of Object.entries(titles)) for (const width of [1440, 390]) for (const who of ['guest', 'visitor']) {
      const page = await open(`chat?lang=${lang}&who=${who}`, width, width === 390 ? 844 : 900), card = page.locator('[data-invite-only]'); await card.waitFor();
      assert.equal(await card.locator('h2').innerText(), 'Schach-Treff Club'); assert.equal(await card.locator('.st-invite-only-access').innerText(), title); assert.equal(await card.locator('p strong').innerText(), 'Schach-Treff'); assert.equal(await card.locator('.st-invite-only-heading .st-invite-only-lock').count(), 1); assert.ok(parseFloat(await card.locator('p:has(strong)').evaluate(el => getComputedStyle(el).fontSize)) >= (width === 390 ? 18 : 19)); assert.equal(await card.locator('.st-invite-only-world').getAttribute('href'), '/world-chat');
      assert.equal(await card.locator('.st-invite-only-login').count(), who === 'guest' ? 1 : 0); assert.equal(await page.locator('.st-messages, .st-invite-trigger').count(), 0);
      const fit = await card.evaluate(el => { const box = el.getBoundingClientRect(); return { left: box.left >= 0, right: box.right <= innerWidth, page: document.documentElement.scrollWidth <= innerWidth, inside: el.scrollWidth <= el.clientWidth + 1 }; });
      assert.deepEqual(fit, { left: true, right: true, page: true, inside: true }, lang + width);
      if (['de', 'ru'].includes(lang)) await capture(page, `${lang}-${width}-${who}`); await page.close();
    }
  });
  await t.test('the button leads to the World Chat, own club chats stay reachable', async () => {
    const page = await open('chat?lang=ru&who=rooms'); await page.locator('[data-invite-only] nav a').waitFor(); assert.equal(await page.locator('[data-invite-only] nav a').getAttribute('href'), '/chat?club=' + room); await capture(page, 'ru-rooms');
    await page.locator('.st-invite-only-world').click(); await page.waitForURL(/\/world-chat/); await page.locator('[data-invite-only]').waitFor({ state: 'detached' }); await page.close();
  });
  await t.test('open community and members: no card', async () => {
    for (const path of ['chat?lang=de&who=visitor&open=1', 'chat?lang=de&who=member']) { const page = await open(path); await page.locator('.st-surface').first().waitFor(); assert.equal(await page.locator('[data-invite-only]').count(), 0, path); assert.equal(await page.getByText('Schach-Treff Club', {exact: true}).count(), 0, 'member heading not changed');
      assert.equal(await page.locator('.st-invite-trigger').count(), 0, path); await page.close(); }
  });
  await t.test('admins and moderators of the closed Schach-Treff copy a link, only admins revoke links', async () => {
    for (const who of ['admin', 'moderator']) for (const width of [1440, 390]) {
      const page = await open('chat?lang=ru&who=' + who, width, width === 390 ? 844 : 900), button = page.locator('.st-invite-trigger'); await button.waitFor(); assert.equal(await button.count(), 1);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true); await capture(page, who + '-' + width);
      await button.click(); await page.waitForFunction(() => window.calls.some(call => call[0] === 'create_club_invite')); assert.deepEqual(await page.evaluate(() => window.calls.find(call => call[0] === 'create_club_invite')[1]), { p_club_id: club });
      await page.locator('.st-pin-menu > button').click(); const actions = await page.locator('.st-pin-actions button').allInnerTexts();
      assert.equal(actions.some(text => /ссыл|приглаш/i.test(text)), who === 'admin', who + actions); assert.equal(actions.some(text => /очист/i.test(text)), false, 'the general chat cannot be cleared'); await page.close();
    }
    const page = await open('chat?lang=ru&who=admin&open=1'); await page.locator('.st-pin-menu > button').waitFor(); assert.equal(await page.locator('.st-invite-trigger').count(), 0, 'open: no link needed'); await page.close();
  });
  assert.deepEqual(errors, []);
});
