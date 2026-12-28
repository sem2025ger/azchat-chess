import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build, preview } from 'vite';
import { chromium } from '../../server/node_modules/playwright/index.mjs';

test('a tab left open during a release loads the new version by itself, once', { timeout: 180_000 }, async () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const outDir = await mkdtemp(join(tmpdir(), 'chessaz-new-version-'));
  let server, browser;
  try {
    await build({ root, logLevel: 'error', define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://fixture.supabase.co'),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('layout-fixture'),
    }, build: { outDir } });
    server = await preview({ root, build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
    const base = server.resolvedUrls.local[0];
    browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync), args: ['--no-sandbox', '--disable-gpu'] });
    for (const stays of [false, true]) {
      const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
      const page = await context.newPage();
      page.setDefaultTimeout(12_000);
      let loads = 0;
      page.on('domcontentloaded', () => { loads += 1; });
      await page.addInitScript(() => localStorage.setItem('app-language', 'ru'));
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin !== new URL(base).origin) return route.abort();
        // The host answers a missing file with the start page.
        if (/SettingsScreen.*\.js$/.test(url.pathname) && (stays || loads < 2)) return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' });
        return route.continue();
      });
      await page.goto(`${base}home`, { waitUntil: 'domcontentloaded' });
      await page.locator('a[href="/settings"]').first().click();
      const message = page.locator('[data-app-recovery]');
      if (stays) {
        await message.waitFor();
        await page.waitForTimeout(1500);
        assert.equal(await message.getByRole('button', { name: 'Перезагрузить' }).count(), 1);
      } else {
        await page.waitForFunction(() => sessionStorage.getItem('chessaz.reloaded-for-new-version') && document.querySelector('main')?.innerText.trim().length > 20);
        assert.equal(await message.count(), 0);
      }
      assert.equal(new URL(page.url()).pathname, '/settings');
      assert.equal(loads, 2, 'One reload, never a loop');
      await context.close();
    }
  } finally {
    await browser?.close(); await server?.close();
    await rm(outDir, { recursive: true, force: true });
  }
});
