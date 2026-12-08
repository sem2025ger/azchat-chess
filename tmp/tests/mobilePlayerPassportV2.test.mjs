import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

const baseline = 'e1c8b8bccfd20ac78947a05cc0bf4c77dd84e5e9';
const user = 'fixture-user';
const games = Array.from({ length: 10 }, (_, i) => ({
  white_id: i % 2 === 0 ? user : 'fixture-opponent',
  black_id: i % 2 === 0 ? 'fixture-opponent' : user,
  result: i % 3 === 0 ? (i % 2 === 0 ? '1-0' : '0-1') : i % 3 === 1 ? '1/2-1/2' : (i % 2 === 0 ? '0-1' : '1-0'),
  white_profile: { username: 'White player' },
  black_profile: { username: 'Black player' },
  created_at: new Date(Date.UTC(2026, 11, 8 - i, 12)).toISOString(),
  time_control: '10+0',
}));

const page = `
import '/src/index.css';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '/src/context/ThemeContext.tsx';
import { LanguageProvider } from '/src/context/LanguageContext.tsx';
import Profile, * as screen from '/src/screens/ProfileScreen.tsx';
import * as passport from '/src/components/profile/MobilePlayerPassport.tsx';
localStorage.setItem('app-language', new URLSearchParams(location.search).get('lang') || 'ru');
createRoot(document.getElementById('root')).render(
  <ThemeProvider><LanguageProvider><MemoryRouter initialEntries={['/profile']}><Profile/></MemoryRouter></LanguageProvider></ThemeProvider>
);
window.passportUnit = () => {
  const games = Array.from({length: 12}, (_, i) => ({opp: String(i)}));
  return {
    order: passport.passportForm(games).map(item => item.opp),
    original: games.map(item => item.opp),
    scores: ['win','draw','loss'].map(passport.passportScore),
    sides: [
      screen.profileMatchSide('me','other','me'),
      screen.profileMatchSide('other','me','me'),
      screen.profileMatchSide('other',null,'me'),
    ],
    dates: ['ru','de','ua','invalid-locale','en'].map(lang =>
      passport.passportDate('2026-12-08T12:00:00Z',lang,'fallback')
    ),
    invalid: passport.passportDate('bad','ru','fallback'),
    modes: ['ru','ua','de','az','tr','en'].map(lang =>
      ['blitz','rapid','bullet'].map(mode => passport.passportModeName(lang,mode))
    ),
    counts: ['ru','ua','de'].map(lang => [1,3,5,10].map(n => passport.passportRecentCount(lang,n))),
  };
};
`;

function fixture(testHelpers, fontImports) {
  const modules = {
    '/__passport_fixture.tsx': fontImports + '\n' + page,
    '\0passport-auth': `const auth = {
      user: { id: '${user}' }, session: { access_token: 'fixture-only' }, isLoading: false,
      profile: { username: 'QA Player', countryCode: 'DE', ratingBlitz: 1200, ratingRapid: 1200, ratingBullet: 1200, createdAt: '2025-01-01' },
      signOut: async () => {},
    }; export const useAuth = () => auth;`,
    '\0passport-db': `export const supabase = { from(table) {
      if (table === 'profiles') {
        const profile = { select: () => profile, eq: () => profile, maybeSingle: async () => ({ data: {
          rating_blitz: new URLSearchParams(location.search).has('rating-cases') ? null : 1200,
          rating_rapid: new URLSearchParams(location.search).has('rating-cases') ? 1187 : 1200,
          rating_bullet: 1200,
        }, error: null }) };
        return profile;
      }
      const q = { select: () => q, or: () => q, order: () => q, limit: () => q,
        then: (ok, fail) => Promise.resolve({ data: ${JSON.stringify(games)}.slice(0, new URLSearchParams(location.search).get('games') ?? 10), error: null }).then(ok, fail) };
      return q;
    } };`,
    '\0passport-preload': 'export const prefetchRoute = () => {};',
  };
  return {
    name: 'mobile-passport-fixture', enforce: 'pre',
    resolveId(id) {
      if (id === '/__passport_fixture.tsx') return id;
      if (/(?:^|\/)context\/AuthContext(?:\.tsx)?$/.test(id)) return '\0passport-auth';
      if (/(?:^|\/)services\/supabase(?:\.ts)?$/.test(id)) return '\0passport-db';
      if (/(?:^|\/)routeLoaders(?:\.ts)?$/.test(id)) return '\0passport-preload';
    },
    load(id) { return modules[id]; },
    transform(source, id) {
      // Expose internal pure functions only in the synthetic test module.
      if (!testHelpers) return;
      if (id.endsWith('/MobilePlayerPassport.tsx')) return source + '\nexport { passportForm, passportScore, passportDate, passportModeName, passportRecentCount };';
      if (id.endsWith('/ProfileScreen.tsx')) return source + '\nexport { profileMatchSide };';
    },
    configureServer(server) {
      server.middlewares.use('/passport-qa', async (req, res) => {
        res.setHeader('content-type', 'text/html');
        res.end(await server.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}</style></head><body><div id="root"></div><script type="module" src="/__passport_fixture.tsx"></script></body></html>'));
      });
    },
  };
}

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const publishedPatterns = { ru: 'Текущий рейтинг', de: 'Aktuelle Wertung' };

test('Mobile Player Passport v2: unit contracts, mobile layout and exact legacy parity', { timeout: 180000 }, async t => {
  const work = await mkdtemp(join(tmpdir(), 'chessaz-passport-v2-'));
  const servers = [];
  let browser, socket;
  try {
    execFileSync('bash', ['-o', 'pipefail', '-c', 'git archive "$1" tmp | tar -xf - -C "$2"', 'archive', baseline, work], { cwd: resolve('..'), timeout: 40000 });
    const oldRoot = join(work, 'tmp');
    await symlink(resolve('node_modules'), join(oldRoot, 'node_modules'), 'dir');
    const fontImports = (await readFile('src/main.tsx', 'utf8')).split('\n')
      .filter(line => line.startsWith("import '@fontsource/cormorant-garamond/")).join('\n');
    for (const [phase, root, flag] of [['baseline', oldRoot, 'false'], ['off', process.cwd(), 'TRUE'], ['on', process.cwd(), 'true']]) {
      const server = await createServer({
        root, configFile: false, cacheDir: join(work, 'cache-' + phase),
        optimizeDeps: { include: ['react', 'react/jsx-dev-runtime', 'react-dom/client', 'react-router-dom', 'lucide-react'], noDiscovery: true },
        plugins: [fixture(phase !== 'baseline', phase === 'baseline' ? '' : fontImports), react()],
        server: { host: '127.0.0.1', port: 0, hmr: false, fs: { strict: false } },
        define: { 'import.meta.env.VITE_PROFILE_V2': JSON.stringify(flag) },
      });
      servers.push(server);
      await server.listen();
    }
    const binary = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
    assert.ok(binary, 'Chromium required');
    const profile = join(work, 'chrome');
    browser = spawn(binary, ['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-gpu',
      '--disable-gpu-compositing','--disable-gpu-rasterization','--disable-partial-raster',
      '--run-all-compositor-stages-before-draw','--num-raster-threads=1','--disable-skia-runtime-opts',
      '--force-color-profile=srgb','--disable-lcd-text','--remote-allow-origins=*',
      '--remote-debugging-port=0','--user-data-dir=' + profile,'about:blank'], { stdio: 'ignore' });
    let debugPort;
    for (let i = 0; i < 200 && !debugPort; i++) {
      if (browser.exitCode !== null) throw new Error('Chromium exited: ' + browser.exitCode);
      try { debugPort = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); } catch { await pause(50); }
    }
    assert.ok(debugPort, 'Chromium debugging port');
    const targets = await (await fetch('http://127.0.0.1:' + debugPort + '/json/list')).json();
    socket = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
    await new Promise((ok, fail) => {
      socket.addEventListener('open', ok, { once: true });
      socket.addEventListener('error', fail, { once: true });
    });
    let seq = 0;
    const pending = new Map();
    socket.addEventListener('message', ({ data }) => {
      const msg = JSON.parse(data);
      const job = pending.get(msg.id);
      if (!job) return;
      pending.delete(msg.id);
      clearTimeout(job.timer);
      if (msg.error) job.fail(new Error(JSON.stringify(msg.error)));
      else job.ok(msg.result);
    });
    const cdp = (method, params = {}) => new Promise((ok, fail) => {
      const id = ++seq;
      const timer = setTimeout(() => { pending.delete(id); fail(new Error('CDP timeout: ' + method)); }, 15000);
      pending.set(id, { ok, fail, timer });
      socket.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async expression => {
      const reply = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      assert.equal(reply.exceptionDetails, undefined, JSON.stringify(reply.exceptionDetails));
      return reply.result.value;
    };
    await cdp('Page.enable');
    await cdp('Runtime.enable');
    await cdp('DOM.enable');
    await cdp('CSS.enable');
    await cdp('Network.enable');
    const remoteFonts = new Set();
    const pageErrors = [];
    socket.addEventListener('message', ({ data }) => {
      const msg = JSON.parse(data);
      if (msg.method === 'Network.requestWillBeSent' &&
          /(^|\.)(fonts\.googleapis\.com|fonts\.gstatic\.com)$/.test(new URL(msg.params.request.url).hostname)) {
        remoteFonts.add(msg.params.request.url);
      }
      if (msg.method === 'Runtime.exceptionThrown') pageErrors.push(msg.params.exceptionDetails.exception?.description);
    });
    await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await cdp('Emulation.setTimezoneOverride', { timezoneId: 'UTC' });

    const visit = async (server, width, height, lang, count = 10, extra = '') => {
      pageErrors.length = 0;
      await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 768 });
      const url = servers[server].resolvedUrls.local[0] + 'passport-qa?lang=' + lang + '&games=' + count + '&visit=' + seq + extra;
      // Do not wait on Page.navigate's loader reply: Chromium can hold it when
      // replacing an emulated document. Wait on this exact document and the fixture.
      await evaluate(`setTimeout(() => location.assign(${JSON.stringify(url)}), 0)`);
      for (let i = 0; i < 300; i++) {
        if (await evaluate(`location.href === ${JSON.stringify(url)} && document.body?.innerText.includes('Black player')`)) {
          await evaluate('document.fonts.ready.then(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))))');
          return;
        }
        if (pageErrors.length) assert.fail(pageErrors.join('\n'));
        await pause(50);
      }
      assert.fail('Profile did not load from ' + server + ' at ' + width + '×' + height + ': ' + await evaluate('document.body?.innerText'));
    };
    const restingMobileScroll = async () => {
      // Navigation/viewport emulation can show the platform's transient
      // overlay scrollbar on one document only. Capture both in the same
      // resting state, without hiding scrollbars or masking any pixels.
      await evaluate(`new Promise(resolve => {
        window.scrollTo(0, 1);
        requestAnimationFrame(() => {
          window.scrollTo(0, 0);
          requestAnimationFrame(() => resolve(window.scrollY));
        });
      })`);
      await pause(1200);
      assert.equal(await evaluate('window.scrollY'), 0);
    };
    const snap = async () => (await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, fromSurface: true })).data;
    const markup = () => evaluate('document.getElementById("root").innerHTML');
    const capture = process.env.SECTIONS_CAPTURE;
    if (capture) await mkdir(capture, { recursive: true });
    const save = async name => {
      if (capture) await writeFile(join(capture, 'passport-' + name + '.png'), Buffer.from(await snap(), 'base64'));
    };
    const capturePair = async (phase, lang) => {
      await save(phase + '-393x723-' + lang + '-top');
      await evaluate("document.querySelector('.passport-performance').scrollIntoView()");
      await pause(120);
      await save(phase + '-393x723-' + lang + '-results');
    };

    let legacyAmber;
    for (const [width, height, current] of [[1440,900,2],[900,1100,2],[390,844,1]]) {
      await t.test('legacy DOM and exact screenshot at ' + width + '×' + height, async () => {
        await visit(0, width, height, 'ru');
        if (width < 768) await restingMobileScroll();
        const [beforeDOM, beforeImage] = [await markup(), await snap()];
        if (current === 1) {
          legacyAmber = await evaluate("getComputedStyle(document.querySelector('.passport-identity .lucide-calendar')).color");
          assert.ok(legacyAmber, 'legacy calendar color must be available for comparison');
        }
        await visit(current, width, height, 'ru');
        if (width < 768) await restingMobileScroll();
        const afterImage = await snap();
        if (capture) for (const [phase, png] of [['baseline', beforeImage], ['current', afterImage]]) {
          await writeFile(join(capture, 'passport-parity-' + width + 'x' + height + '-' + phase + '.png'), Buffer.from(png, 'base64'));
        }
        assert.equal(await markup(), beforeDOM, 'DOM changed');
        assert.ok(afterImage === beforeImage, 'PNG changed');
        assert.equal(await evaluate('!!document.querySelector("[data-profile-v2]")'), false);
        if (current === 1) assert.equal(await evaluate(`[...document.querySelectorAll('header p')].some((el, i, all) =>
          el.textContent === 'ПАСПОРТ ИГРОКА' && all[i + 1]?.textContent === 'Твоя шахматная история')`), true);
        if (current === 1) assert.deepEqual(await evaluate(`(() => {
          const passport = document.querySelector('.passport-identity').parentElement;
          const tile = passport.querySelector('header svg.lucide-crown').parentElement;
          const footer = passport.querySelector('footer');
          const identity = passport.querySelector('.passport-identity');
          return [tile.classList.contains('passport-crown-tile'), getComputedStyle(tile).color,
            getComputedStyle(tile).backgroundColor, passport.querySelectorAll('.passport-side-pawn').length,
            footer.children.length, getComputedStyle(footer).color, footer.textContent.endsWith(' · CHESSAZ.DE'),
            getComputedStyle(identity.querySelector('.uppercase')).color,
            getComputedStyle(identity.querySelector('.lucide-calendar')).color === ${JSON.stringify(legacyAmber)},
            getComputedStyle(identity.lastElementChild).backgroundImage.includes('rgb(212, 181, 108)')];
        })()`), [false, 'rgb(136, 220, 197)', 'rgb(22, 53, 47)', 0, 0, 'rgb(112, 134, 121)', true,
          'rgb(228, 199, 138)', true, true]);
      });
    }
    await t.test('stored and missing ratings have different labels, without changing flag-off ratings', async () => {
      const rating = () => evaluate(`[...document.querySelector('.passport-rating [role="group"]')
        .nextElementSibling.firstElementChild.children].map(el => el.textContent)`);
      await visit(2, 390, 844, 'ru', 10, '&rating-cases');
      assert.deepEqual(await rating(), ['Стартовый рейтинг', '1200']);
      await evaluate(`document.querySelectorAll('.passport-rating [role="group"] button')[1].click()`);
      assert.deepEqual(await rating(), ['Текущий рейтинг', '1187']);
      await evaluate(`document.querySelectorAll('.passport-rating [role="group"] button')[2].click()`);
      assert.deepEqual(await rating(), ['Текущий рейтинг', '1200']);
      await visit(1, 390, 844, 'ru', 10, '&rating-cases');
      assert.deepEqual(await rating(), ['Текущий рейтинг', '1200']);
    });
    const titles = {
      ru: 'Паспорт игрока', ua: 'Паспорт гравця', en: 'Player passport',
      de: 'Spielerpass', az: 'Oyunçu pasportu', tr: 'Oyuncu pasaportu',
    };
    for (const [lang, title] of Object.entries(titles)) {
      await t.test('one-line self-hosted Passport heading at 360 and 390px (' + lang + ')', async () => {
        for (const [width, height] of [[360, 640], [390, 844]]) {
          await visit(2, width, height, lang);
          const metrics = await evaluate(`(() => {
            const passport = document.querySelector('[data-profile-v2]');
            const heading = passport.querySelector('h1');
            const ornament = heading.nextElementSibling;
            const range = document.createRange();
            range.selectNodeContents(heading);
            const text = range.getBoundingClientRect();
            const style = getComputedStyle(heading);
            const spacing = getComputedStyle(heading.parentElement);
            const crownTile = passport.querySelector('header .passport-crown-tile');
            const king = crownTile.querySelector('.passport-king-mark');
            const tileStyle = getComputedStyle(crownTile);
            const kingStyle = getComputedStyle(king);
            const [left, diamond, right] = [...ornament.children].map(el => getComputedStyle(el));
            const role = getComputedStyle(passport.querySelector('.passport-role-badge'));
            const calendar = getComputedStyle(passport.querySelector('.passport-calendar-icon'));
            const identityLine = getComputedStyle(passport.querySelector('.passport-identity-line'));
            const amber = ${JSON.stringify(legacyAmber)};
            const oldGold = /rgb[a]?[()] *(198, 164, 106|228, 199, 138|212, 181, 108|212, 179, 106|222, 196, 130|142, 109, 51)(?=[,)])/;
            const colorProperties = ['color', 'backgroundColor', 'backgroundImage', 'borderTopColor',
              'borderRightColor', 'borderBottomColor', 'borderLeftColor', 'stroke', 'fill', 'boxShadow', 'textShadow'];
            const legacyGolds = [...passport.querySelectorAll('*')].flatMap(element => {
              const css = getComputedStyle(element);
              return colorProperties.filter(key => oldGold.test(css[key]) || (amber && css[key].includes(amber)))
                .map(key => [element.tagName, key, css[key]]);
            });
            const nextCrown = passport.querySelector('.passport-next h2 svg');
            const footer = passport.querySelector('footer');
            const brand = footer.querySelector('.passport-footer-brand');
            return {
              spacing: [spacing.marginTop, spacing.marginBottom],
              king: [king.offsetWidth, king.offsetHeight, kingStyle.maskImage.includes('/brand/sidebar-king.svg'),
                kingStyle.animationName, king.getAttribute('aria-hidden'), !!crownTile.querySelector('svg'),
                tileStyle.backgroundImage, tileStyle.borderColor,
                crownTile.offsetWidth === Math.round(2.5 * parseFloat(getComputedStyle(document.documentElement).fontSize)),
                crownTile.offsetWidth === crownTile.offsetHeight],
              accents: [left.backgroundColor, diamond.borderColor, diamond.backgroundColor, right.backgroundImage,
                role.color, role.backgroundColor, role.borderColor, calendar.color,
                identityLine.backgroundImage, identityLine.height],
              legacyGolds,
              achievements: !!passport.querySelector('.passport-achievements'),
              nextCrown: [getComputedStyle(nextCrown).color, getComputedStyle(nextCrown).filter, nextCrown.getAttribute('width')],
              footer: [brand.textContent, getComputedStyle(brand).color, getComputedStyle(footer).color,
                footer.firstChild.textContent.trimEnd().endsWith('·') || brand.previousSibling.textContent === ' · ',
                footer.scrollWidth - footer.clientWidth],
              title: heading.textContent, h1: passport.querySelectorAll('h1').length,
              headerText: passport.querySelector('.passport-language-control > span').textContent,
              headerParagraphs: passport.querySelectorAll('header p').length,
              ornament: [ornament.getAttribute('aria-hidden'), ornament.children.length],
              lines: range.getClientRects().length, used: text.width, available: heading.clientWidth,
              overflow: document.documentElement.scrollWidth - innerWidth,
              size: parseFloat(style.fontSize), weight: style.fontWeight, color: style.color,
            };
          })()`);
          assert.equal(metrics.title, title);
          assert.equal(metrics.h1, 1);
          assert.equal(metrics.headerText, lang.toUpperCase());
          assert.equal(metrics.headerParagraphs, 0);
          assert.deepEqual(metrics.ornament, ['true', 3]);
          assert.equal(metrics.lines, 1);
          assert.ok(metrics.used <= metrics.available && metrics.overflow <= 0, JSON.stringify(metrics));
          assert.ok(metrics.size >= 36 && metrics.size <= 44, JSON.stringify(metrics));
          assert.equal(metrics.weight, '600');
          assert.equal(metrics.color, 'rgb(242, 238, 227)');
          assert.deepEqual(metrics.spacing, ['12px', '22px']);
          assert.deepEqual(metrics.king, [15, 30, true, 'none', 'true', false,
            'linear-gradient(160deg, rgb(46, 48, 52), rgb(30, 32, 35))', 'rgba(214, 206, 190, 0.45)', true, true]);
          assert.deepEqual(metrics.accents, [
            'rgb(201, 162, 133)', 'rgb(226, 191, 160)', 'rgba(226, 191, 160, 0.18)',
            'linear-gradient(90deg, rgb(201, 162, 133), rgba(0, 0, 0, 0))',
            'rgb(226, 191, 160)', 'rgba(226, 191, 160, 0.1)', 'rgba(226, 191, 160, 0.35)',
            'rgb(226, 191, 160)', 'linear-gradient(to right, rgb(201, 162, 133), rgb(103, 204, 177), rgba(0, 0, 0, 0))', '2px',
          ]);
          assert.deepEqual(metrics.legacyGolds, []);
          assert.equal(metrics.achievements, false);
          assert.deepEqual(metrics.nextCrown, ['rgb(193, 242, 219)', 'none', '15']);
          assert.deepEqual(metrics.footer, ['CHESSAZ.DE', 'rgb(217, 211, 199)', 'rgb(112, 134, 121)', true, 0]);
          const { root } = await cdp('DOM.getDocument');
          const { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '[data-profile-v2] h1' });
          const { fonts } = await cdp('CSS.getPlatformFontsForNode', { nodeId });
          assert.ok(fonts.length && fonts.every(font => font.isCustomFont &&
            font.familyName.startsWith('Cormorant Garamond')), JSON.stringify(fonts));
          if (width === 390 && ['ru', 'de', 'az'].includes(lang)) await save('heading-390x844-' + lang);
          if (width === 390 && lang === 'ru' && capture) {
            await evaluate("document.querySelector('footer').scrollIntoView({ block: 'end' })");
            await pause(120);
            await save('recent-footer-390x844-ru');
          }
        }
      });
    }
    assert.deepEqual([...remoteFonts], []);
    await visit(2, 393, 723, 'ru');
    await t.test('score symbols, newest ten in chronological order, side only for a matching player, locale formatting', async () => {
      const unit = await evaluate('window.passportUnit()');
      assert.deepEqual(unit.order, ['9','8','7','6','5','4','3','2','1','0']);
      assert.deepEqual(unit.original, Array.from({ length: 12 }, (_, i) => String(i)));
      assert.deepEqual(unit.scores, ['1','½','0']);
      assert.deepEqual(unit.sides, ['white','black',null]);
      assert.deepEqual(unit.dates, ['08.12.2026','8.12.2026','08.12.2026','12/8/2026','12/8/2026']);
      assert.equal(unit.invalid, 'fallback');
    });
    await t.test('localized mode names and counts for Russian, Ukrainian and German', async () => {
      const unit = await evaluate('window.passportUnit()');
      assert.deepEqual(unit.modes, [
        ['Блиц','Рапид','Пуля'], ['Бліц','Рапід','Куля'], ['Blitz','Schnellschach','Bullet'],
        ['Blits','Rapid','Bullet'], ['Yıldırım','Hızlı','Bullet'], ['Blitz','Rapid','Bullet'],
      ]);
      assert.deepEqual(unit.counts, [
        ['Последняя партия','Последние 3 партии','Последние 5 партий','Последние 10 партий'],
        ['Остання партія','Останні 3 партії','Останніх 5 партій','Останні 10 партій'],
        ['Letzte Partie','Letzte 3 Partien','Letzte 5 Partien','Letzte 10 Partien'],
      ]);
    });
    for (const [lang, text] of [['ru','Последние 3 партии'],['de','Letzte 3 Partien']]) {
      await t.test('performance displays actual game count (' + lang + ')', async () => {
        await visit(2, 393, 723, lang, 3);
        assert.equal(await evaluate("document.querySelector('.passport-performance h2 + p').textContent"), text);
        assert.equal(await evaluate("document.querySelectorAll('.passport-form > span').length"), 3);
      });
    }
    for (const [width, height] of [[360,640],[393,723],[412,915]]) for (const lang of ['ru','de']) {
      await t.test('mobile v2 at ' + width + '×' + height + ' (' + lang + ')', async () => {
        if (width === 393 && capture) {
          await visit(0, width, height, lang);
          await capturePair('before', lang);
        }
        await visit(2, width, height, lang);
        const metrics = await evaluate(`(() => {
          const root = document.querySelector('[data-profile-v2]');
          const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
          const tiny = [];
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const el = node.parentElement;
            if (node.textContent.trim() && !el.closest('select,svg') && el.getClientRects().length &&
                parseFloat(getComputedStyle(el).fontSize) < 12) tiny.push(node.textContent);
          }
          const form = root.querySelector('.passport-form');
          const squares = [...form.children];
          const badges = [...root.querySelectorAll('.passport-recent [role=img][title]')];
          const sides = [...root.querySelectorAll('.passport-recent [role=img]:not([title])')];
          const colors = el => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor];
          return {
            tiny,
            overflow: Math.max(root.scrollWidth - root.clientWidth, document.documentElement.scrollWidth - innerWidth, form.scrollWidth - form.clientWidth),
            heading: root.querySelector('.passport-rating p').textContent,
            tabs: [...root.querySelectorAll('.passport-rating [role="group"] button')].map(button => {
              const span = button.querySelector('span');
              const range = document.createRange();
              range.selectNodeContents(span);
              const rect = range.getBoundingClientRect();
              const bounds = button.getBoundingClientRect();
              return [span.textContent, range.getClientRects().length, rect.left >= bounds.left &&
                rect.right <= bounds.right && rect.top >= bounds.top && rect.bottom <= bounds.bottom];
            }),
            ratingItemCount: root.querySelector('.passport-rating [role="group"]').nextElementSibling.children.length,
            performanceHeaderCount: root.querySelector('.passport-performance').firstElementChild.children.length,
            history: root.querySelector('.passport-rating').innerText,
            achievements: !!root.querySelector('.passport-achievements'),
            resultLabels: badges.map(el => [el.textContent.trim(), el.getAttribute('aria-label'), el.title, parseFloat(getComputedStyle(el).fontSize)]),
            dates: [...root.querySelectorAll('.passport-recent p:not(.truncate)')].map(el => el.textContent),
            sideLabels: sides.map(el => el.getAttribute('aria-label')),
            pawns: sides.map(el => {
              const svg = el.querySelector('svg');
              const css = getComputedStyle(svg);
              const row = el.parentElement;
              const bounds = row.getBoundingClientRect();
              const slot = el.getBoundingClientRect();
              const opponent = row.querySelector('p[title]');
              const pw = el.style.width;
              const ph = el.style.height;
              el.style.width = '12px';
              el.style.height = '12px';
              const originalSlotBounds = row.getBoundingClientRect();
              el.style.width = pw;
              el.style.height = ph;
              return [slot.width, slot.height, svg.getAttribute('viewBox'), svg.getAttribute('aria-hidden'),
                css.fill, css.stroke, css.strokeWidth, bounds.width === originalSlotBounds.width &&
                bounds.height === originalSlotBounds.height, getComputedStyle(opponent).textOverflow];
            }),
            statLines: [...root.querySelectorAll('.passport-performance .truncate')].map(el => {
              const range = document.createRange();
              range.selectNodeContents(el);
              return range.getClientRects().length;
            }),
            formSymbols: squares.map(el => el.textContent.trim()).join(''),
            formColorsMatch: badges.every(el => squares.some(square => square.textContent.trim() === el.textContent.trim() &&
              JSON.stringify(colors(el)) === JSON.stringify(colors(square)))),
            formSquare: squares.every(el => Math.abs(el.offsetWidth - el.offsetHeight) <= 1),
            touch: [...root.querySelectorAll('button,label.passport-language-control')].every(el => el.offsetHeight >= 44 && el.offsetWidth >= 44),
            interactiveGame: !!root.querySelector('.passport-recent .space-y-2 :is(button,a,[tabindex])'),
          };
        })()`);
        assert.deepEqual(metrics.tiny, []);
        assert.ok(metrics.overflow <= 0, JSON.stringify(metrics));
        assert.equal(metrics.heading, publishedPatterns[lang]);
        assert.deepEqual(metrics.tabs, (lang === 'ru' ? ['Блиц','Рапид','Пуля'] : ['Blitz','Schnellschach','Bullet']).map(label => [label,1,true]));
        assert.equal(metrics.ratingItemCount, 1, 'duplicate mode label');
        assert.equal(metrics.performanceHeaderCount, 1, 'duplicate games pill');
        assert.doesNotMatch(metrics.history, /История рейтинга|Wertungsverlauf/);
        assert.equal(metrics.achievements, false);
        assert.deepEqual(metrics.resultLabels, (lang === 'ru' ? ['победа','ничья','поражение'] : ['sieg','remis','niederlage'])
          .map((label, i) => [['1','½','0'][i], label, label, 16]));
        assert.deepEqual(metrics.dates, lang === 'ru' ? ['08.12.2026','07.12.2026','06.12.2026'] : ['8.12.2026','7.12.2026','6.12.2026']);
        assert.deepEqual(metrics.sideLabels, lang === 'ru' ? ['Белые','Черные','Белые'] : ['Weiß','Schwarz','Weiß']);
        assert.deepEqual(metrics.pawns, ['white','black','white'].map(side => [
          20, 20, '0 0 16 16', 'true', side === 'white' ? 'rgb(242, 238, 227)' : 'rgb(12, 18, 16)',
          side === 'white' ? 'rgba(0, 0, 0, 0.55)' : 'rgba(242, 238, 227, 0.7)', '1px', true, 'ellipsis',
        ]));
        assert.deepEqual(metrics.statLines, [1,1,1]);
        assert.equal(metrics.formSymbols, '10½10½10½1');
        assert.equal(metrics.formColorsMatch, true);
        assert.equal(metrics.formSquare, true);
        assert.equal(metrics.touch, true);
        assert.equal(metrics.interactiveGame, false);
        if (width === 393 && capture) await capturePair('after', lang);
      });
    }
  } finally {
    socket?.close();
    browser?.kill('SIGKILL');
    await Promise.all(servers.map(server => server.close()));
    await rm(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
