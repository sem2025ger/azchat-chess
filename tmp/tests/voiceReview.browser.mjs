import { chromium } from '../../server/node_modules/playwright/index.mjs';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { makePlugin } from './schachTreffLayout.browser.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
const out = process.env.SHOTS || '/tmp/voice-shots';
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/chromium',
  args: ['--no-sandbox'],
});
const baseline = new Map();
async function run(mode) {
  const mock = makePlugin(null);
  const load = mock.load;
  mock.load = (id) =>
    id !== '\0room-db'
      ? load(id)
      : load(id) +
        `
 supabase.auth={getSession:async()=>({data:{session:{access_token:'stub'}}})}
 supabase.storage={from:()=>({createSignedUrl:async()=>({data:{signedUrl:'data:audio/webm;base64,QQ=='}})})}
 window.postVoice=voice=>feed.push({id:'voice',kind:'voice',author_id:uid,created_at:new Date().toISOString(),body:'🎙',voice})
 `;
  const server = await createServer({
    root: mode === 'base' ? process.env.VOICE_BASE : process.cwd(),
    cacheDir: '/tmp/voice-vite-' + process.pid + mode,
    configFile: false,
    plugins: [mock, react()],
    server: { host: '127.0.0.1', port: 0, hmr: false, fs: { strict: false } },
    optimizeDeps: {
      noDiscovery: true,
      include: ['react', 'react-dom/client', 'react-router-dom', 'lucide-react'],
    },
    define: Object.fromEntries(
      Object.entries({
        SUPABASE_URL: 'https://fixture.invalid',
        SCHACH_TREFF_VOICE_REVIEW: mode === 'on' ? 'true' : 'false',
        SCHACH_TREFF_MODERATION_ENABLED: 'true',
        SCHACH_TREFF_V2: 'true',
        CLUBS_NRW_ENABLED: 'true',
        SPIELTAG_ENABLED: 'true',
        SERVER_URL: 'https://fixture.invalid',
      }).map(([k, v]) => ['import.meta.env.VITE_' + k, JSON.stringify(v)]),
    ),
  });
  await server.listen();
  try {
    for (const width of [1366, 375]) {
      const page = await browser.newPage({ viewport: { width, height: width === 375 ? 844 : 900 } });
      page.setDefaultTimeout(7000);
      page.on('pageerror', (e) => console.error(e.message));
      await page.addInitScript((fallback) => {
        window.micCalls = [];
        navigator.mediaDevices.getUserMedia = async (constraints) => {
          window.asked = true;
          window.micCalls.push(constraints);
          if (fallback && window.micCalls.length === 1) {
            throw new DOMException('Unsupported microphone constraints', 'OverconstrainedError');
          }
          return {
            getTracks: () => [
              {
                stop() {
                  window.stopped = true;
                },
              },
            ],
          };
        };
        window.MediaRecorder = class {
          static isTypeSupported() {
            return true;
          }
          start() {
            this.state = 'recording';
          }
          stop() {
            this.state = 'inactive';
            this.ondataavailable({ data: new Blob(['sample']) });
            this.onstop();
          }
        };
        const proto = HTMLMediaElement.prototype;
        Object.defineProperties(proto, {
          src: {
            get() {
              return this.blobURL || '';
            },
            set(v) {
              this.blobURL = v;
            },
          },
          paused: {
            get() {
              return !this.running;
            },
          },
          currentTime: {
            set(v) {
              this.at = v;
            },
            get() {
              return this.at || 0;
            },
          },
        });
        proto.play = async function () {
          this.running = true;
          this.dispatchEvent(new Event('play'));
        };
        proto.pause = function () {
          this.running = false;
          this.dispatchEvent(new Event('pause'));
        };
        const original = window.fetch;
        window.fetch = async (url, options) => {
          if (String(url).includes('fixture.invalid/api')) {
            if (!(options.body instanceof FormData) || options.body.get('audio').size !== 6) throw Error('missing audio');
            const payload = JSON.parse(options.body.get('review'));
            window.attempts = (window.attempts || 0) + 1;
            if (String(url).endsWith('/retry')) {
              if (options.body !== window.originalBody) throw Error('payload changed');
              return new Response('', { status: 200 });
            }
            window.originalBody = options.body;
            window.sent = payload;
            window.postVoice({ ...payload, audio_path: 'stub.webm' });
            if (fallback) throw new TypeError('response lost after publication');
            return Response.json({ id: 'voice', kind: 'voice', club_id: payload.club_id,
              created_at: new Date().toISOString(), author_id: '11111111-1111-4111-8111-111111111111',
              voice: { ...payload, audio_path: 'stub.webm' } }, { status: 201 });
          }
          return original(url, options);
        };
      }, width === 375);
      await page.goto(server.resolvedUrls.local[0] + 'chat?mobileFixture=1&role=member&polish=1');
      const composer = page.locator('.st-composer').first();
      await composer.waitFor();
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(500);
      const button = page.locator('.st-composer .vr-trigger');
      console.log(mode, width);
      if (mode !== 'on') {
        assert.equal(await button.count(), 0);
        const image = await composer.screenshot({ animations: 'disabled' });
        if (mode === 'base') baseline.set(width, image);
        else if (baseline.size) assert(image.equals(baseline.get(width)));
        await page.close();
        continue;
      }
      const snap = (name) => page.screenshot({ path: out + '/' + width + '-' + name + '.png' });
      for (const lang of ['en', 'de', 'ua', 'az', 'tr', 'ru']) {
        await page.evaluate((l) => window.setFixtureLanguage(l), lang);
        await page.waitForTimeout(80);
        assert(await button.getAttribute('aria-label'));
        assert(await composer.evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
      }
      await snap('composer');
      await button.click();
      assert.equal(await page.evaluate(() => !!window.asked), false);
      const dialog = page.locator('.vr-dialog');
      await dialog.locator('.vr-main').click();
      const requested = {
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true, channelCount: 1 },
      };
      assert.deepEqual(await page.evaluate(() => window.micCalls), width === 375
        ? [requested, { audio: true }]
        : [requested]);
      const move = async (from, to) => {
        for (const s of [from, to]) await dialog.locator('[aria-label="' + s + '"]').click();
      };
      await page.waitForTimeout(1200);
      await move('d2', 'd4');
      await dialog.locator('.vr-controls button').first().click();
      await move('e2', 'e4');
      await page.waitForTimeout(1150);
      await move('e7', 'e5');
      await snap('recording');
      await page.waitForTimeout(1150);
      await dialog.locator('.vr-main').click();
      assert(await page.evaluate(() => window.stopped));
      await dialog.locator('.vr-main').click();
      const card = page.locator('.st-message .vr-card');
      await dialog.waitFor({state: 'detached', timeout: 12000});
      await card.waitFor();
      assert.equal(await card.count(), 1);
      assert.equal(await page.evaluate(() => window.attempts), width === 375 ? 2 : 1);
      const { moves, duration_ms, capture } = await page.evaluate(() => window.sent);
      // The fallback microphone keeps browser processing, so it must not claim a raw capture.
      assert.equal(capture, width === 375 ? undefined : 'raw');
      assert.deepEqual(
        moves.map((m) => m.uci),
        ['e2e4', 'e7e5'],
      );
      assert(moves[0].t_ms > 0 && moves[1].t_ms > moves[0].t_ms && duration_ms > moves[1].t_ms);
      await card.locator('.vr-controls button').last().click();
      const play = card.locator('button').first();
      await play.click();
      const at = async (ms, ply) => {
        await card.locator('audio').evaluate((a, v) => (a.currentTime = v / 1000), ms);
        await page.waitForSelector('.st-message .vr-card[data-ply="' + ply + '"]');
      };
      assert.equal(await card.locator('audio').evaluate((a) => a.playbackRate), 1.5);
      await at(moves[0].t_ms - 1, 0);
      await at(moves[0].t_ms, 1);
      await at(moves[1].t_ms, 2);
      await play.click();
      await card.locator('input').fill(String(moves[0].t_ms));
      assert.equal(await card.getAttribute('data-ply'), '1');
      await card.scrollIntoViewIfNeeded();
      assert.equal(await card.locator('[role=alert]').count(), 0);
      assert.equal(
        await card.locator('.st2-board > span').nth(36).locator('img').getAttribute('src'),
        '/pieces/classic/wP.svg',
      );
      await snap('paused');
      const article = page.locator('[data-st-message-id=voice]');
      await article
        .locator(width === 375 ? '.st-mobile-reaction-trigger' : 'summary')
        .first()
        .click();
      await page
        .getByRole('button', { name: /Удалить/ })
        .first()
        .click();
      await page
        .locator('dialog[open]')
        .getByRole('button', { name: /Удалить/ })
        .click();
      await card.waitFor({ state: 'detached' });
      assert.equal(await page.evaluate(() => window.fixtureDelete.p_message_id), 'voice');
      await page.close();
    }
  } finally {
    await server.close();
  }
}
try {
  if (process.env.VOICE_BASE) {
    await run('base');
    await run('off');
  }
  await run('on');
} finally {
  await browser.close();
}
