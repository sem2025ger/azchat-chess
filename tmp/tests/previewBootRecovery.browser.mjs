import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { chromium } from '../../server/node_modules/playwright/index.mjs';

// Build with fixture-only VITE_SUPABASE_URL=https://fixture.invalid,
// VITE_SUPABASE_ANON_KEY=fixture-public-key and
// VITE_SENTRY_DSN=https://fixture@monitor.invalid/1 before running this harness.
// All traffic outside the local build is stubbed or blocked.
const dist = resolve('dist');
const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css' };
const index = await readFile(resolve(dist, 'index.html'), 'utf8');
const entry = index.match(/<script[^>]+type="module"[^>]+src="([^"]+)"/)?.[1];
assert.ok(entry, 'A Vite production build must exist in dist/');
const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  const file = resolve(dist, '.' + (extname(pathname) ? pathname : '/index.html'));
  if (!file.startsWith(dist + sep)) return res.writeHead(400).end();
  try {
    const bytes = await readFile(file);
    return res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(bytes);
  } catch {
    return res.writeHead(404).end();
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const chatChunk = /^\/assets\/ChatScreen-.*\.js$/;
const monitoringChunk = /^\/assets\/sentry-.*\.js$/i;
const user = {
  id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated',
  app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00.000Z',
};
let browser;
try {
  browser = await chromium.launch({
    ...(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : {}),
    args: ['--no-sandbox'],
  });
  async function phone() {
    const context = await browser.newContext({ viewport: { width: 375, height: 720 }, hasTouch: true });
    const page = await context.newPage();
    await page.addInitScript(() => localStorage.setItem('app-language', 'ru'));
    return { context, page };
  }

  // An authenticated return to /chat with the lazy route request broken.
  {
    const { context, page } = await phone();
    await page.addInitScript(user => {
      const now = Math.floor(Date.now() / 1000);
      localStorage.setItem('sb-fixture-auth-token', JSON.stringify({
        user, access_token: 'fixture-access-token', refresh_token: 'fixture-refresh-token',
        token_type: 'bearer', expires_at: now + 3600, expires_in: 3600,
      }));
    }, user);
    let fail = true;
    let failures = 0;
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === origin) {
        if (fail && chatChunk.test(url.pathname)) { failures++; return route.abort('failed'); }
        return route.continue();
      }
      if (url.origin === 'https://fixture.invalid' && url.pathname === '/rest/v1/profiles') {
        return route.fulfill({ json: { id: user.id, username: 'Fixture' } });
      }
      return route.abort();
    });
    await page.goto(origin + '/profile?returnTo=%2Fchat');
    await page.waitForURL(origin + '/chat');
    await page.getByRole('alert').getByText('Страница не загрузилась.', { exact: true }).waitFor();
    assert.ok(failures > 0);
    fail = false;
    await page.getByRole('button', { name: 'Перезагрузить' }).click();
    await page.locator('[data-mobile-app-nav]').waitFor();
    assert.equal(page.url(), origin + '/chat');
    assert.equal(await page.locator('[data-app-recovery], [data-app-bootstrap]').count(), 0);
    await context.close();
  }

  // The actual ES module entry fails, before React has a chance to render.
  {
    const { context, page } = await phone();
    let fail = true;
    let failures = 0;
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (fail && url.pathname === entry) { failures++; return route.abort('failed'); }
      return route.continue();
    });
    await page.goto(origin + '/chat?fixture=boot#position', { waitUntil: 'domcontentloaded' });
    await page.locator('[data-app-bootstrap]').waitFor();
    await page.getByRole('button', { name: 'Перезагрузить' }).waitFor({ timeout: 12_000 });
    assert.equal(failures, 1, 'No automatic reload loop');
    fail = false;
    await page.getByRole('button', { name: 'Перезагрузить' }).click();
    await page.locator('[data-mobile-app-nav]').waitFor();
    assert.equal(page.url(), origin + '/chat?fixture=boot#position');
    assert.equal(await page.locator('[data-app-recovery], [data-app-bootstrap]').count(), 0);
    await context.close();
  }

  // Optional monitoring does not delay a functional UI indefinitely.
  {
    const { context, page } = await phone();
    let blocked = 0;
    let release;
    const hold = new Promise(resolve => { release = resolve; });
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (monitoringChunk.test(url.pathname)) {
        blocked++;
        await hold;
        return route.abort('failed').catch(() => undefined);
      }
      return route.continue();
    });
    try {
      await page.goto(origin + '/chat', { waitUntil: 'domcontentloaded' });
      await page.locator('[data-mobile-app-nav]').waitFor({ timeout: 5000 });
      assert.ok(blocked > 0, 'Use the fixture monitoring DSN when building Vite');
      assert.equal(await page.locator('[data-app-recovery], [data-app-bootstrap]').count(), 0);
    } finally {
      release();
      await context.close();
    }
  }
  const qaCss = [...index.matchAll(/<link[^>]+href="([^"]+)"[^>]+data-qa-boot-style/g)].map(match => match[1]);
  if (qaCss.length) {
    for (const failCss of [false, true]) {
      const { context, page } = await phone();
      let release;
      const hold = new Promise(resolve => { release = resolve; });
      const seen = new Set();
      await page.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (qaCss.includes(url.pathname)) {
          seen.add(url.pathname);
          await hold;
          if (failCss) return route.abort('failed').catch(() => undefined);
        }
        return route.continue().catch(() => undefined);
      });
      try {
        await page.goto(origin + '/chat', { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length > 0);
        await page.locator('[data-app-bootstrap]').waitFor();
        assert.equal(await page.locator('[data-mobile-app-nav]').count(), 0, 'No unstyled app while CSS is held');
        assert.equal(seen.size, qaCss.length, 'All entry sheets were requested');
        release();
        if (failCss) {
          await page.getByRole('button', { name: 'Перезагрузить' }).waitFor({ timeout: 12_000 });
          assert.equal(await page.locator('[data-mobile-app-nav]').count(), 0, 'Keep a readable recovery screen if CSS fails');
        } else {
          await page.locator('[data-mobile-app-nav]').waitFor({ timeout: 5000 });
          assert.equal(await page.locator('[data-app-bootstrap]').count(), 0);
          assert.equal(await page.locator('link[data-qa-boot-style][media=all]').count(), qaCss.length);
        }
      } finally {
        release();
        await context.close();
      }
    }
    // Chromium can expose an unreadable CSSStyleSheet even for a request that
    // failed before the app installed its load/error handlers.
    {
      const { context, page } = await phone();
      let releaseEntry;
      const holdEntry = new Promise(resolve => { releaseEntry = resolve; });
      const broken = qaCss.at(-1);
      const failed = page.waitForEvent('requestfailed', { predicate: r => new URL(r.url()).pathname === broken });
      await page.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin || url.pathname === broken) return route.abort('failed');
        if (url.pathname === entry) await holdEntry;
        return route.continue().catch(() => undefined);
      });
      try {
        await page.goto(origin + '/chat', { waitUntil: 'commit' });
        await failed;
        releaseEntry();
        await page.getByRole('button', { name: 'Перезагрузить' }).waitFor({ timeout: 12_000 });
        assert.equal(await page.locator('[data-mobile-app-nav]').count(), 0, 'An already-failed sheet must not mount the app');
      } finally {
        releaseEntry();
        await context.close();
      }
    }
    console.log('PASS: first contentful paint before delayed entry CSS; failed CSS shows manual recovery');
  } else if (process.env.REQUIRE_QA_BOOT_CSS === 'true') {
    throw new Error('Expected marked QA entry CSS in the fixture build');
  }
  console.log('PASS: authenticated redirect, startup asset interruption, and stalled optional monitoring');
} finally {
  await browser?.close();
  server.close();
}
