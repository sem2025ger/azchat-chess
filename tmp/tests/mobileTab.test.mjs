import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement, Suspense } from 'react';
import { renderToString } from 'react-dom/server';
import { createServer } from 'vite';

test('ready phone tabs render without Suspense and preserve desktop lazy loading', async t => {
  const server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false }, optimizeDeps: { noDiscovery: true } });
  t.after(() => server.close());
  const { mobileTab, rememberTab, prioritizeTabs } = await server.ssrLoadModule('/src/mobileTab.ts');
  const original = globalThis.window;
  t.after(() => { if (original === undefined) delete globalThis.window; else globalThis.window = original; });
  let mobile = true;
  globalThis.window = { matchMedia: query => ({ matches: mobile && query === '(max-width: 767px)' }) };
  let requests = 0;
  const screen = { default: () => createElement('main', null, 'Ready') };
  const loader = async () => { requests++; return screen; };
  const Tab = mobileTab(loader);
  const render = () => renderToString(createElement(Suspense, { fallback: 'Waiting' }, createElement(Tab)));
  rememberTab(loader, screen);
  assert.match(render(), /<main>Ready<\/main>/);
  assert.equal(requests, 0);
  const queue = ['/game', '/play', '/settings', '/chat', '/spieltag', '/region/nrw'];
  prioritizeTabs(queue, '/profile');
  assert.deepEqual(queue.slice(0, 3), ['/game', '/home', '/chat']);
  assert.equal(new Set(queue).size, queue.length);
  assert.ok(!queue.includes('/profile'));
  const home = ['/game', '/play', '/chat', '/profile'];
  prioritizeTabs(home, '/');
  assert.ok(!home.includes('/home'));
  assert.deepEqual(home.slice(0, 3), ['/game', '/play', '/chat']);
  assert.equal(home.filter(path => path === '/play').length, 1);
  mobile = false;
  const desktop = ['/game', '/play', '/chat', '/profile'];
  prioritizeTabs(desktop, '/settings');
  assert.deepEqual(desktop, ['/game', '/play', '/chat', '/profile']);
  assert.match(render(), /Waiting/);
  assert.equal(requests, 1);
});

test('opt-in non-game routes immediately reuse loaded modules on desktop but read the current session on every mount', async t => {
  const server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false }, optimizeDeps: { noDiscovery: true } });
  t.after(() => server.close());
  const { mobileTab, rememberTab } = await server.ssrLoadModule('/src/mobileTab.ts');
  const original = globalThis.window;
  t.after(() => { if (original === undefined) delete globalThis.window; else globalThis.window = original; });
  globalThis.window = { matchMedia: () => ({ matches: false }) };
  const { createContext, useContext } = await import('react');
  const Session = createContext('guest');
  let requests = 0;
  const screen = { default: () => createElement('main', null, useContext(Session)) };
  const loader = async () => { requests++; return screen; };
  const Tab = mobileTab(loader, true);
  rememberTab(loader, screen);
  const render = session => renderToString(createElement(Session.Provider, { value: session }, createElement(Suspense, { fallback: 'Waiting' }, createElement(Tab))));
  assert.match(render('owner-a'), /<main>owner-a<\/main>/);
  const next = render('owner-b');
  assert.match(next, /<main>owner-b<\/main>/);
  assert.doesNotMatch(next, /owner-a|Waiting/);
  assert.match(render('guest'), /<main>guest<\/main>/);
  assert.equal(requests, 0, 'warm route must not suspend or re-enter the loader');

  let coldRequests = 0;
  const coldLoader = () => { coldRequests++; return new Promise(() => {}); };
  const ColdTab = mobileTab(coldLoader, true);
  assert.match(renderToString(createElement(Suspense, { fallback: 'Waiting' }, createElement(ColdTab))), /Waiting/);
  assert.equal(coldRequests, 1);
});

test('Chromium: warm route transitions paint immediately, cold routes keep their loading shell, remount uses the current session', { timeout: 30_000 }, async t => {
  const { existsSync } = await import('node:fs');
  const { chromium } = await import('../../server/node_modules/playwright/index.mjs');
  const executablePath = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
  assert.ok(executablePath, 'Chromium required');
  const entry = '/__resolved-route-fixture.tsx';
  const plugin = {
    name: 'resolved-route-fixture',
    resolveId(id) { if (id === entry) return id; },
    load(id) { if (id === entry) return `
      import React, {Suspense, createContext, useContext, useState} from 'react';
      import {createRoot} from 'react-dom/client';
      import {flushSync} from 'react-dom';
      import {mobileTab, rememberTab} from '/src/mobileTab.ts';
      const Session = createContext('guest');
      let warmRequests = 0, coldRequests = 0;
      function Screen() {
        const session = useContext(Session);
        const [draft, setDraft] = useState('');
        return <main><strong>{session}</strong><input value={draft} onChange={event => setDraft(event.target.value)} /></main>;
      }
      let pending;
      const warmLoader = () => {
        warmRequests++;
        return pending ||= Promise.resolve({default: Screen}).then(module => { rememberTab(warmLoader, module); return module; });
      };
      const coldLoader = () => {
        coldRequests++;
        return new Promise(resolve => { window.completeCold = () => resolve({default: Screen}); });
      };
      const Warm = mobileTab(warmLoader, true);
      const Cold = mobileTab(coldLoader, true);
      await warmLoader();
      function Fixture() {
        const [route, setRoute] = useState('home');
        const [session, setSession] = useState('owner-a');
        window.go = (next, user = session) => {
          flushSync(() => { setSession(user); setRoute(next); });
          // Synchronous snapshot distinguishes a committed fallback from the next paint.
          return {text:document.querySelector('#root').textContent,warmRequests,coldRequests};
        };
        return <Session.Provider value={session}><aside>Persistent navigation</aside><Suspense key={route} fallback={<p role="status">Waiting</p>}>
          {route === 'warm' ? <Warm/> : route === 'cold' ? <Cold/> : <main>Home</main>}
        </Suspense></Session.Provider>;
      }
      flushSync(() => createRoot(document.getElementById('root')).render(<Fixture/>));
    `; },
    configureServer(server) { server.middlewares.use((req, res, next) => {
      if (req.url !== '/resolved-route-fixture') return next();
      res.setHeader('content-type', 'text/html');
      res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="'+entry+'"></script>');
    }); },
  };
  const { default: react } = await import('@vitejs/plugin-react');
  const server = await createServer({configFile:false,plugins:[plugin,react()],server:{host:'127.0.0.1',port:0,hmr:false},optimizeDeps:{include:['react','react-dom','react-dom/client'],noDiscovery:true}});
  t.after(() => server.close());
  await server.listen();
  const browser = await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage']});
  t.after(() => browser.close());
  const base = server.resolvedUrls.local[0];
  const context = await browser.newContext();
  await context.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
  for (const width of [1440,390]) {
    const page = await context.newPage({ viewport: {width,height:900} });
    await page.setViewportSize({width,height:900});
    try {
      await page.goto(base+'resolved-route-fixture');
      await page.waitForFunction(() => typeof window.go === 'function');
      assert.deepEqual(await page.evaluate(() => window.go('warm')), { text:'Persistent navigationowner-a',warmRequests:1,coldRequests:0 });
      await page.locator('input').fill('private draft');
      await page.evaluate(() => window.go('home','owner-b'));
      assert.deepEqual(await page.evaluate(() => window.go('warm')), { text:'Persistent navigationowner-b',warmRequests:1,coldRequests:0 });
      assert.equal(await page.locator('input').inputValue(), '');
      assert.deepEqual(await page.evaluate(() => window.go('cold')), { text:'Persistent navigationWaiting',warmRequests:1,coldRequests:1 });
      await page.evaluate(() => window.completeCold());
      await page.locator('main strong').waitFor();
      assert.equal(await page.locator('main strong').textContent(),'owner-b');
    } finally { await page.close(); }
  }
  await context.close();
});
