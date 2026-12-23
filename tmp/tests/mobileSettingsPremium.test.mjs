import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { chromium } from '../../server/node_modules/playwright/index.mjs';
import { build, preview } from 'vite';
import { languageOptions, translations } from '../src/translations.ts';
import { BOARD_THEME_DETAILS, pieceAssetSrc, BOARD_THEMES } from '../src/lib/chessThemes.ts';
import { premiumInterfaceThemes } from '../src/lib/interfaceThemes.ts';

const root = resolve(import.meta.dirname, '..');
const capture = process.env.SETTINGS_CAPTURE
  || (process.env.SECTIONS_CAPTURE && join(process.env.SECTIONS_CAPTURE, 'mobile-settings-premium'));
const viewports = [[320,568], [360,800], [390,844], [393,723], [430,932]];
const nativeName = ({ id, name }) => id === 'az' ? 'Azərbaycan dili' : name;
const hub = page => page.locator('.settings-mobile-view');
const link = (page, section) => hub(page).locator(`[data-settings-link="${section}"]`);
const back = page => hub(page).locator('.settings-spoke-back');
const luminance = (value) => {
  const values = value.match(/[\d.]+/g).slice(0, 3).map(Number);
  return values.map(n => n / 255).map(n => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4)
    .reduce((sum, channel, i) => sum + channel * [.2126, .7152, .0722][i], 0);
};
const contrast = (foreground, background) => {
  const values = [luminance(foreground), luminance(background)].sort((a,b) => b-a);
  return (values[0] + .05) / (values[1] + .05);
};

test('Premium mobile settings: responsive, translated controls and real selections persist', { timeout: 150_000 }, async () => {
  const local = process.env.SETTINGS_TEST_URL;
  // CI's ordinary artifact intentionally has no Supabase environment. Build a
  // separate fixture with reserved .invalid origins; do not modify that artifact,
  // depend on secrets, or hide application console errors.
  let output, server, chrome;
  try {
    let base = local;
    if (!base) {
      output = await mkdtemp(join(tmpdir(), 'chessaz-settings-fixture-'));
      await build({
        root,
        logLevel: 'silent',
        build: { outDir: output },
        define: {
          'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://settings-fixture.invalid'),
          'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('local-fixture-only'),
          'import.meta.env.VITE_SERVER_URL': JSON.stringify('https://settings-fixture.invalid'),
        },
      });
      server = await preview({
        root, build: { outDir: output }, preview: { host: '127.0.0.1', port: 0 }, logLevel: 'silent',
      });
      base = server.resolvedUrls.local[0];
    }
    chrome = await chromium.launch({
      executablePath: process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync),
      args: ['--no-sandbox', '--disable-gpu'],
    });
    const consoleErrors = [];
    if (capture) await mkdir(capture, { recursive: true });
    const newContext = opts => chrome.newContext({ ...opts, serviceWorkers: 'block', reducedMotion: 'reduce', deviceScaleFactor: 1 });
    const configure = async page => {
      page.on('pageerror', error => consoleErrors.push(error.message));
      page.on('console', message => {
        if (message.type() === 'error' && !message.text().includes('ERR_BLOCKED_BY_CLIENT')
            && !message.text().includes('ERR_FAILED')) consoleErrors.push(message.text());
      });
      await page.route('**/*', route => route.request().url().startsWith(base) && route.request().method() === 'GET'
        ? route.continue() : route.abort('blockedbyclient'));
      await page.routeWebSocket('**/*', ws => ws.close());
    };
    const active = page => hub(page).locator('button[aria-pressed=true]:visible');
    const captureAt = async (page, name) => {
      if (!capture) return;
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all([...document.images].filter(el => el.getClientRects().length)
          .map(el => el.decode().catch(() => {})));
      });
      await page.screenshot({ path: join(capture, name), animations: 'disabled' });
    };

    for (const language of languageOptions) {
      const context = await newContext({ viewport: { width: 393, height: 723 }, isMobile: true, hasTouch: true });
      const page = await context.newPage();
      await configure(page);
      await page.addInitScript(id => {
        if (localStorage.getItem('app-language') === null) localStorage.setItem('app-language', id);
        if (localStorage.getItem('chess_boardTheme') === null) localStorage.setItem('chess_boardTheme', 'Classic Wood');
      }, language.id);
      await page.goto(base + 'settings');
      await hub(page).locator('.settings-hub').waitFor();
      assert.equal(await link(page, 'language').locator('.settings-row-value').textContent(), nativeName(language));
      assert.equal(await link(page, 'sound').locator('.settings-row-value').textContent(), translations['settings.soundSoft'][language.id]);
      for (const canvas of ['Soft Graphite', 'Champagne Light']) {
        await link(page, 'background').click();
        await hub(page).getByRole('button', { name: canvas, exact: true }).click();
        await back(page).click();
        const colors = await hub(page).evaluate(el => {
          const style = selector => getComputedStyle(el.querySelector(selector));
          const surface = style('.settings-mobile-card').backgroundColor;
          const control = style('.settings-mobile-toggle');
          return {
            surface,
            label: style('.settings-row-label').color,
            value: style('.settings-row-value').color,
            hint: style('.settings-row-hint').color,
            controlBorder: control.borderTopColor,
            controlTrack: control.backgroundColor,
          };
        });
        for (const ink of [colors.label, colors.value, colors.hint]) {
          assert.ok(contrast(ink, colors.surface) >= 4.5, JSON.stringify(colors));
        }
        assert.ok(contrast(colors.controlBorder, colors.controlTrack) >= 3, JSON.stringify(colors));
        for (const [width, height] of viewports) {
          await page.setViewportSize({ width, height });
          for (const scale of [100, 125, 150]) {
            const m = await hub(page).evaluate((el, scale) => {
              document.documentElement.style.fontSize = scale + '%';
              el.scrollTop = el.scrollHeight;
              const reset = el.querySelector('.settings-restore-defaults').getBoundingClientRect();
              const dock = document.querySelector('[data-mobile-app-nav]').getBoundingClientRect();
              const targets = [...el.querySelectorAll('button')].map(button => {
                const b = button.getBoundingClientRect();
                return [b.width, b.height];
              });
              const clips = [...el.querySelectorAll('.settings-row-copy > span, h2')].filter(s => s.scrollWidth > s.clientWidth + 1);
              return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, resetBottom: reset.bottom, dockTop: dock.top,
                pageWidth: document.documentElement.scrollWidth, targets, clips: clips.map(s => s.textContent) };
            }, scale);
            const contextInfo = JSON.stringify({ canvas, language: language.id, width, height, scale, ...m });
            assert.ok(m.scrollWidth <= m.clientWidth + 1 && m.pageWidth <= width + 1, contextInfo);
            assert.ok(m.resetBottom <= m.dockTop + 1, contextInfo);
            assert.ok(m.targets.every(([w,h]) => w >= 44 && h >= 44), contextInfo);
            assert.deepEqual(m.clips, [], contextInfo);
          }
          await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
          await hub(page).evaluate(el => { el.scrollTop = 0; });
          if (language.id === 'ru' && canvas === 'Soft Graphite' || language.id === 'de' && canvas === 'Champagne Light' && width === 393) {
            await captureAt(page, `after-${language.id}-${width}x${height}.png`);
          }
        }
      }
      await context.close();
    }

    const context = await newContext({ viewport: { width: 393, height: 723 }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    await configure(page);
    await page.goto(base + 'settings');

    // Access the exact same Settings screen the owner uses; no Supabase/Render writes.
    const allInterfaceThemes = ['Void Black','Deep Space','Velvet Gold','Champagne Light','Coffee Brown','Walnut Dark',
      'Emerald Night','Royal Blue','Royal Violet','Obsidian Gold', ...premiumInterfaceThemes.map(theme => theme.id)];
    await link(page, 'background').focus();
    assert.equal(await link(page, 'background').evaluate(el => getComputedStyle(el).outlineWidth), '2px');
    await page.keyboard.press('Enter');
    await back(page).waitFor();
    assert.ok(await back(page).evaluate(el => el === document.activeElement));
    for (const name of allInterfaceThemes) {
      await hub(page).getByRole('button', { name, exact: true }).click();
      assert.equal(await active(page).textContent(), name);
      assert.equal(await page.evaluate(() => localStorage.getItem('chess_background')), name);
      assert.equal(await page.locator('[data-settings-mobile]').getAttribute('data-settings-mobile'), name === 'Champagne Light' ? 'light' : 'dark');
    }
    await page.keyboard.press('Shift+Tab');
    await back(page).click();
    assert.ok(await link(page, 'background').evaluate(el => el === document.activeElement));
    assert.equal(await link(page, 'background').locator('.settings-row-value').textContent(), allInterfaceThemes.at(-1));

    const v2OnlyBoards = new Set(['Deep Blue']);
    for (const { id, name } of BOARD_THEME_DETAILS) {
      const { light, dark } = BOARD_THEMES[id];
      await link(page, 'board').click();
      if (v2OnlyBoards.has(id)) {
        assert.equal(await hub(page).getByRole('button', { name, exact: true }).count(), 0, `${id} belongs to desktop Settings v2`);
        await back(page).click();
        continue;
      }
      await hub(page).getByRole('button', { name, exact: true }).click();
      assert.equal(await page.evaluate(() => localStorage.getItem('chess_boardTheme')), id);
      await back(page).click();
      assert.deepEqual(await link(page, 'board').locator('.settings-board-swatch > span').evaluateAll(els => els.map(el => el.className)), [light, dark, dark, light]);
    }
    for (const [label, id] of [['Merida Flat','neo'], ['Merida Classic','tournament']]) {
      await link(page, 'pieces').click();
      await hub(page).getByRole('button', { name: new RegExp(label) }).click();
      await back(page).click();
      assert.equal(await link(page, 'pieces').locator('img').getAttribute('src'), pieceAssetSrc(id,'wK'));
    }
    await link(page, 'presets').click();
    await hub(page).getByRole('button', { name: /Classical Pro/ }).click();
    await back(page).click();
    assert.equal(await link(page, 'board').locator('.settings-row-value').textContent(), 'Classic Green');
    assert.equal(await link(page, 'pieces').locator('.settings-row-value').textContent(), 'Merida Classic');
    for (const language of languageOptions) {
      await link(page, 'language').click();
      await hub(page).getByRole('button', { name: new RegExp(nativeName(language)) }).click();
      await back(page).click();
      assert.equal(await link(page, 'language').locator('.settings-row-value').textContent(), nativeName(language));
    }

    await link(page, 'sound').click();
    for (const [name, key] of Object.entries({
      Default: 'soundDefault', Soft: 'soundSoft', Classic: 'soundClassic',
      Wood: 'soundWood', Crystal: 'soundCrystal', 'Muted / Off': 'soundMuted',
    })) {
      await hub(page).getByRole('button', { name: translations['settings.' + key].ru, exact: true }).click();
      assert.equal(await page.evaluate(() => localStorage.getItem('chess_sound')), name);
    }
    for (const key of ['soundSoftFull', 'soundSoftDeep', 'soundSoftSmooth', 'soundWoodSoft', 'soundWoodCrisp']) {
      assert.equal(await hub(page).getByRole('button', { name: translations['settings.' + key].ru, exact: true }).count(), 0, `${key} belongs to desktop Settings v2`);
    }
    await back(page).click();
    const confirmation = hub(page).getByRole('switch');
    await confirmation.click();
    assert.equal(await confirmation.getAttribute('aria-checked'), 'true');
    assert.ok(await confirmation.getAttribute('aria-describedby'));

    await page.reload();
    assert.equal(await confirmation.getAttribute('aria-checked'), 'true');
    assert.equal(await link(page, 'board').locator('.settings-row-value').textContent(), 'Classic Green');
    assert.equal(await link(page, 'pieces').locator('.settings-row-value').textContent(), 'Merida Classic');
    assert.equal(await link(page, 'background').locator('.settings-row-value').textContent(), 'Amethyst Mist');
    assert.equal(await link(page, 'language').locator('.settings-row-value').textContent(), 'Русский');
    assert.equal(await link(page, 'sound').locator('.settings-row-value').textContent(), translations['settings.soundMuted'].ru);
    await hub(page).locator('.settings-restore-defaults').click();
    assert.deepEqual(await page.evaluate(() => ['boardTheme','pieceTheme','background','sound','confirmMobileMoves'].map(k => localStorage.getItem('chess_' + k))),
      ['Classic Wood','neo','Soft Graphite','Soft','false']);
    assert.equal(await link(page, 'language').locator('.settings-row-value').textContent(), 'Русский');
    assert.match(await hub(page).getByRole('status').textContent(), /✓/);
    await hub(page).getByRole('button', { name: translations['play.timeControl'].ru, exact: false }).click();
    await page.waitForURL(/\/play$/);
    await context.close();

    const desktop = await newContext({ viewport: { width: 1440, height: 900 } });
    const desktopPage = await desktop.newPage();
    await configure(desktopPage);
    await desktopPage.goto(base + 'settings');
    const desktopSettings = desktopPage.locator('[data-settings-desktop-shared]');
    await desktopSettings.locator('.settings-desktop-master-detail').waitFor();
    assert.equal(await desktopSettings.locator('.settings-desktop-list .settings-hub').isVisible(), true);
    assert.equal(await desktopSettings.locator('.settings-desktop-detail[data-settings-board-preview] .settings-desktop-board-preview').isVisible(), true);
    assert.equal(await desktopSettings.locator('[data-settings-link="board"]').getAttribute('aria-current'), 'true');
    await captureAt(desktopPage, 'after-desktop-1440x900.png');
    await desktop.close();
    assert.deepEqual(consoleErrors, []);
  } finally {
    await chrome?.close();
    if (server) await new Promise(resolve => server.httpServer.close(resolve));
    if (output) await rm(output, { recursive: true, force: true });
  }
});
