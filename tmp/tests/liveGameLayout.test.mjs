import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from '../../server/node_modules/playwright/index.mjs';
import { build, preview } from 'vite';
import { verifyGameResult } from './gameResult.browser.mjs';

test('online board and player rows stay stable through the result and in-place analysis', { timeout: 240_000 }, async () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const outDir = await mkdtemp(join(tmpdir(), 'chessaz-live-layout-'));
  let server;
  try {
    // Use a stable bundle so lazy route loads cannot trigger dev dependency reloads.
    await build({ root, logLevel: 'error', define: {
      'import.meta.env.VITE_SERVER_URL': JSON.stringify('http://127.0.0.1:6129'),
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://fixture.supabase.co'),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('layout-fixture'),
    }, build: { outDir } });
    server = await preview({ root, build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
    const executablePath = process.env.CHROME_BIN
      || ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
    const browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--disable-gpu'], timeout: 12_000 });
    try {
      const base = server.resolvedUrls.local[0];
      await verifyGameResult(browser, base);
    } finally {
      await browser.close();
    }
  } finally {
    await server?.close();
    await rm(outDir, { recursive: true, force: true });
  }
});
