import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createServer } from 'vite';
import { chromium } from '../../server/node_modules/playwright/index.mjs';

// The first Wood theme was a 190 Hz hum: laptop speakers made it about 21 dB quieter than Default.
test('every synthetic or filtered sound stays audible next to Default on small speakers', { timeout: 60000 }, async () => {
  const executablePath = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
  assert.ok(executablePath, 'Chromium required');
  const page404 = { name: 'blank-page', configureServer(server) { server.middlewares.use('/blank', (_req, res) => { res.setHeader('content-type', 'text/html'); res.end('<!doctype html>'); }); } };
  const server = await createServer({ configFile: false, plugins: [page404], server: { host: '127.0.0.1', port: 0, hmr: false }, cacheDir: 'node_modules/.vite-wood-sound-test', optimizeDeps: { noDiscovery: true } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    const page = await browser.newPage();
    await page.goto(server.resolvedUrls.local[0] + 'blank');
    const levels = await page.evaluate(async () => {
      const rate = 48000, result = {};
      let current, copy = 0;
      window.AudioContext = function () { return current; };
      for (const theme of ['Default', 'Soft', 'Soft Full', 'Soft Deep', 'Soft Smooth', 'Wood', 'Wood Soft', 'Wood Crisp']) for (const type of ['move', 'capture', 'check']) {
        current = new OfflineAudioContext(1, rate * 0.6, rate);
        Object.defineProperty(current, 'state', { value: 'running' });
        const sounds = await import('/src/utils/chessSounds.ts?copy=' + copy++);
        await sounds.playChessSound(type, theme);
        const rendered = await current.startRendering();
        // Small speakers: drop what lies below 350 Hz, then take the loudest 30 ms.
        const speaker = new OfflineAudioContext(1, rendered.length, rate);
        const source = speaker.createBufferSource();
        source.buffer = rendered;
        let node = source;
        for (let i = 0; i < 2; i++) { const cut = speaker.createBiquadFilter(); cut.type = 'highpass'; cut.frequency.value = 350; node.connect(cut); node = cut; }
        node.connect(speaker.destination); source.start();
        const data = (await speaker.startRendering()).getChannelData(0), size = rate * 0.03;
        let sum = 0, best = 0;
        data.forEach((v, i) => { sum += v * v; if (i >= size) sum -= data[i - size] ** 2; best = Math.max(best, sum / size); });
        result[`${theme} ${type}`] = { db: 10 * Math.log10(best + 1e-12), peak: rendered.getChannelData(0).reduce((max, v) => Math.max(max, Math.abs(v)), 0) };
      }
      return result;
    });
    for (const type of ['move', 'capture', 'check']) {
      for (const theme of ['Soft', 'Soft Full', 'Soft Deep', 'Soft Smooth', 'Wood', 'Wood Soft', 'Wood Crisp']) {
        const gap = levels[`${theme} ${type}`].db - levels['Default ' + type].db;
        assert.ok(gap >= -7 && gap <= 3, `${theme} ${type} is ${gap.toFixed(1)} dB from Default`);
        assert.ok(levels[`${theme} ${type}`].peak < 1, `${theme} ${type} does not clip`);
      }
    }
  } finally {
    await browser?.close();
    await server.close();
  }
});
