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
const beforeTileResize = 'd08c039b28a1f4cfbc1aa8f4133869ebf77298c4';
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
const root = createRoot(document.getElementById('root'));
const show = (Screen, route) => root.render(
  <ThemeProvider><LanguageProvider><MemoryRouter initialEntries={[route]}><Screen/></MemoryRouter></LanguageProvider></ThemeProvider>
);
if (new URLSearchParams(location.search).has('home')) {
  import('/src/screens/HomeScreen.tsx').then(({ default: Home }) => show(Home, '/'));
} else {
  show(Profile, '/profile');
}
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
        const animatedKing = new URL(req.url, 'http://localhost').searchParams.has('check-motion');
        const stable = animatedKing ? '*:not(.sidebar-king-sheen),*::before,*::after' : '*,*::before,*::after';
        res.end(await server.transformIndexHtml(req.url, '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>' + stable + '{animation:none!important;transition:none!important;caret-color:transparent!important}</style></head><body><div id="root"></div><script type="module" src="/__passport_fixture.tsx"></script></body></html>'));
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
    const resizeBaseline = join(work, 'before-tile-resize');
    await mkdir(resizeBaseline);
    execFileSync('bash', ['-o', 'pipefail', '-c', 'git archive "$1" tmp | tar -xf - -C "$2"', 'archive',
      beforeTileResize, resizeBaseline], { cwd: resolve('..'), timeout: 40000 });
    const resizeBaselineRoot = join(resizeBaseline, 'tmp');
    await symlink(resolve('node_modules'), join(resizeBaselineRoot, 'node_modules'), 'dir');
    const fontImports = (await readFile('src/main.tsx', 'utf8')).split('\n')
      .filter(line => line.startsWith("import '@fontsource/cormorant-garamond/")).join('\n');
    for (const [phase, root, flag] of [
      ['baseline', oldRoot, 'false'], ['off', process.cwd(), 'TRUE'], ['on', process.cwd(), 'true'],
      ['before-tile-resize', resizeBaselineRoot, 'true'],
    ]) {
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
        const loaded = extra.includes('&home') ? '!!document.querySelector(".mobile-home-king img")'
          : `document.body?.innerText.includes('Black player') &&
            (!document.querySelector('[data-profile-v2]') || !!document.querySelector('.passport-rating p')?.textContent.trim())`;
        if (await evaluate(`location.href === ${JSON.stringify(url)} && (${loaded})`)) {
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
    for (const [width, height, current] of [[1440,900,1],[900,1100,2],[390,844,1]]) {
      await t.test('legacy DOM and exact screenshot at ' + width + '×' + height, async () => {
        await visit(0, width, height, 'ru');
        if (width < 768) await restingMobileScroll();
        const [beforeDOM, beforeImage] = [await markup(), await snap()];
        if (current === 1 && width < 768) {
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
        if (current === 1 && width < 768) assert.equal(await evaluate(`[...document.querySelectorAll('header p')].some((el, i, all) =>
          el.textContent === 'ПАСПОРТ ИГРОКА' && all[i + 1]?.textContent === 'Твоя шахматная история')`), true);
        if (current === 1 && width < 768) assert.deepEqual(await evaluate(`(() => {
          const passport = document.querySelector('.passport-identity').parentElement;
          const tile = passport.querySelector('header svg.lucide-crown').parentElement;
          const footer = passport.querySelector('footer');
          const identity = passport.querySelector('.passport-identity');
          return [tile.classList.contains('passport-crown-tile'), getComputedStyle(tile).color,
            getComputedStyle(tile).backgroundColor, passport.querySelectorAll('.passport-side-pawn').length,
            footer.children.length, getComputedStyle(footer).color, footer.textContent.endsWith(' · CHESSAZ.DE'),
            getComputedStyle(identity.querySelector('.uppercase')).color,
            getComputedStyle(identity.querySelector('.lucide-calendar')).color === ${JSON.stringify(legacyAmber)},
            getComputedStyle(identity.lastElementChild).backgroundImage.includes('rgb(212, 181, 108)'),
            tile.getBoundingClientRect().width === parseFloat(getComputedStyle(document.documentElement).fontSize) * 2.5,
            tile.getBoundingClientRect().width === tile.getBoundingClientRect().height];
        })()`), [false, 'rgb(136, 220, 197)', 'rgb(22, 53, 47)', 0, 0, 'rgb(112, 134, 121)', true,
          'rgb(228, 199, 138)', true, true, true, true]);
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
      await t.test('one-line Passport heading and aligned king tile at 360 and 390px (' + lang + ')', async t => {
        for (const [width, height] of [[360, 640], [390, 844]]) {
          await visit(3, width, height, lang);
          const previousTitleTop = await evaluate("document.querySelector('.passport-heading h1').getBoundingClientRect().top");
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
            const king = crownTile.querySelector('.passport-king');
            const image = king.querySelector('img');
            const sheen = king.querySelector('.sidebar-king-sheen');
            const tileStyle = getComputedStyle(crownTile);
            const imageStyle = getComputedStyle(image);
            const tileRect = crownTile.getBoundingClientRect();
            const buttonRect = passport.querySelector('header button').getBoundingClientRect();
            const languageRect = passport.querySelector('.passport-language-control').getBoundingClientRect();
            const kingRect = king.getBoundingClientRect();
            const edges = rect => [rect.top, rect.bottom];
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
              king: [image.offsetWidth, image.offsetHeight, image.getAttribute('src'), imageStyle.objectFit, imageStyle.filter,
                getComputedStyle(king).maskImage, imageStyle.maskImage, !!sheen,
                getComputedStyle(sheen).animationName, king.getAttribute('aria-hidden'), !!crownTile.querySelector('svg'),
                tileStyle.backgroundImage, tileStyle.borderColor],
              titleTop: heading.getBoundingClientRect().top,
              tileSize: [tileRect.width, tileRect.height],
              buttonSize: [buttonRect.width, buttonRect.height],
              edgeOffsets: [buttonRect, languageRect].flatMap(control =>
                edges(control).map((edge, i) => Math.abs(edge - edges(tileRect)[i]))),
              clearance: [kingRect.top - tileRect.top, tileRect.bottom - kingRect.bottom,
                kingRect.left - tileRect.left, tileRect.right - kingRect.right],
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
          assert.deepEqual(metrics.king, [19, 38, '/brand/sidebar-king.svg', 'fill', 'brightness(1.19) contrast(0.96)',
            'none', 'none', true, 'none', 'true', false,
            'linear-gradient(160deg, rgb(46, 48, 52), rgb(30, 32, 35))', 'rgba(214, 206, 190, 0.45)']);
          assert.ok(metrics.tileSize.every((size, i) => Math.abs(size - metrics.buttonSize[i]) <= 0.5), JSON.stringify(metrics));
          assert.ok(metrics.edgeOffsets.every(offset => offset <= 0.5), JSON.stringify(metrics.edgeOffsets));
          assert.ok(metrics.clearance.every(space => space >= 2), JSON.stringify(metrics.clearance));
          assert.ok(Math.abs(metrics.titleTop - previousTitleTop) <= 4, `Title moved ${metrics.titleTop - previousTitleTop}px`);
          if (lang === 'ru') t.diagnostic(`Tile ${width}px: ${metrics.tileSize.join('×')}, edge offsets ${metrics.edgeOffsets}, title delta ${metrics.titleTop - previousTitleTop}px, clearance ${metrics.clearance}`);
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
            const clip = await evaluate(`(() => {
              const tile = document.querySelector('.passport-crown-tile').getBoundingClientRect();
              const x = Math.floor(tile.left) - 4, y = Math.floor(tile.top) - 4;
              return { x, y, width: Math.ceil(tile.right) + 4 - x, height: Math.ceil(tile.bottom) + 4 - y, scale: 3 };
            })()`);
            const zoom = (await cdp('Page.captureScreenshot', { format:'png', fromSurface:true, clip })).data;
            await writeFile(join(capture, 'passport-king-tile-3x-390-ru.png'), Buffer.from(zoom, 'base64'));
            await evaluate("document.querySelector('footer').scrollIntoView({ block: 'end' })");
            await pause(120);
            await save('recent-footer-390x844-ru');
          }
        }
      });
    }
    await t.test('language focus ring follows the input method and preserves keyboard focus', async () => {
      await visit(2, 390, 844, 'ru');
      await cdp('Emulation.setTouchEmulationEnabled', { enabled:true, maxTouchPoints:1 });
      const languageControl = '.passport-language-control';
      const center = await evaluate(`(() => {
        const input = document.querySelector('${languageControl} select');
        const rect = input.getBoundingClientRect();
        input.addEventListener('pointerdown', e => { window.languagePointer = e.pointerType; }, { once:true });
        return { x:Math.floor(rect.x + rect.width / 2), y:Math.floor(rect.y + rect.height / 2) };
      })()`);
      const state = () => evaluate(`(() => {
        const label = document.querySelector('${languageControl}');
        const select = label.querySelector('select');
        return { pointer:window.languagePointer, focus:document.activeElement === select,
          visible:select.matches(':focus-visible'), shadow:getComputedStyle(label).boxShadow };
      })()`);
      try {
        await cdp('Input.dispatchTouchEvent', { type:'touchStart', touchPoints:[center] });
        await cdp('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] });
        const tapped = await state();
        assert.equal(tapped.pointer, 'touch');
        assert.equal(tapped.focus, true);
        assert.equal(tapped.shadow, 'none');
        // Use a clean document so the native select popup cannot capture Tab.
        await visit(2, 390, 844, 'ru');
        const tab = { key:'Tab', code:'Tab', windowsVirtualKeyCode:9, nativeVirtualKeyCode:9 };
        await cdp('Input.dispatchKeyEvent', { type:'rawKeyDown', ...tab });
        await cdp('Input.dispatchKeyEvent', { type:'keyUp', ...tab });
        const keyed = await state();
        assert.equal(keyed.focus, true);
        assert.equal(keyed.visible, true);
        assert.notEqual(keyed.shadow, 'none');
        assert.match(keyed.shadow, /0px 0px 0px 2px/);
      } finally {
        await cdp('Emulation.setTouchEmulationEnabled', { enabled:false });
      }
    });
    await t.test('actual mobile Home and Passport have the same silhouette and sheen', async t => {
      async function kingCapture(selector, extra) {
        await visit(2, 390, 844, 'ru', 10, extra + '&check-motion');
        const q = JSON.stringify(selector);
        await evaluate(`document.querySelector(${q}).querySelector('img').decode().then(() => true)`);
        const metrics = () => evaluate(`(() => {
          const ref = document.querySelector(${q});
          const img = ref.querySelector('img');
          const overlay = getComputedStyle(ref.querySelector('.sidebar-king-sheen'));
          return { image:img.getAttribute('src'), filter:getComputedStyle(img).filter,
            gradient:overlay.backgroundImage, mask:overlay.maskImage,
            animation:[overlay.animationName, overlay.animationDuration, overlay.animationTimingFunction, overlay.animationIterationCount],
            opacity:overlay.opacity };
        })()`);
        const reduced = await metrics();
        assert.equal(reduced.animation[0], 'none');
        assert.equal(reduced.opacity, '0');
        await cdp('Emulation.setEmulatedMedia', { features:[{ name:'prefers-reduced-motion', value:'no-preference' }] });
        const live = await metrics();
        assert.deepEqual(live.animation, ['sidebarKingSoftSheen','9s','ease-in-out','infinite']);
        await cdp('Emulation.setEmulatedMedia', { features:[{ name:'prefers-reduced-motion', value:'reduce' }] });
        const original = await snap();
        const layout = await evaluate(`(() => {
          const king = document.querySelector(${q});
          const rect = king.getBoundingClientRect();
          const title = king.closest('.chess-arena-reference-title') || king.closest('header')?.parentElement;
          const logo = title?.getBoundingClientRect();
          const upper = king.closest('[data-profile-v2]')?.querySelector('.passport-identity').getBoundingClientRect().bottom
            ?? ((logo?.bottom ?? rect.bottom) + 32);
          return { x:rect.x, y:rect.y, w:rect.width, h:rect.height, upper };
        })()`);
        const measureStage = await evaluate(`(() => {
          const source = document.querySelector(${q});
          const canvas = document.createElement('div');
          canvas.id = 'king-silhouette-crop';
          Object.assign(canvas.style, { position:'fixed', zIndex:'2147483647', top:'0', left:'0', width:'100vw',
            height:'100vh', background:'#ff00ff', pointerEvents:'none' });
          const img = source.querySelector('img').cloneNode();
          const rect = source.getBoundingClientRect();
          const h = Math.round(rect.height / 2) * 2;
          const w = h / 2;
          Object.assign(img.style, { position:'absolute', left:'0', top:'0', width:w+'px', height:h+'px',
            filter:getComputedStyle(source.querySelector('img')).filter });
          canvas.append(img);
          document.body.append(canvas);
          return [w,h];
        })()`);
        const pixels = (await cdp('Page.captureScreenshot', { format:'png', captureBeyondViewport:false, fromSurface:true,
          clip:{ x:0, y:0, width:measureStage[0], height:measureStage[1], scale:1 } })).data;
        await evaluate("document.getElementById('king-silhouette-crop').remove()");
        return { original, layout, pixels, live };
      }
      const passport = await kingCapture('.passport-king', '');
      const home = await kingCapture('.mobile-home-king', '&home');
      assert.equal(passport.live.image, home.live.image);
      assert.equal(passport.live.filter, home.live.filter);
      assert.equal(passport.live.gradient, home.live.gradient);
      assert.equal(passport.live.mask, home.live.mask);
      const { overlap, union } = await evaluate(`(async () => {
        const alphaMask = async data => {
          const img = new Image();
          img.src = 'data:image/png;base64,' + data;
          await img.decode();
          const canvas = document.createElement('canvas');
          canvas.width = 19; canvas.height = 38;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, 19, 38);
          const pixels = ctx.getImageData(0, 0, 19, 38).data;
          // The isolated #ff00ff background makes the rendered alpha edge measurable.
          return Array.from({ length: 19 * 38 }, (_, i) => pixels[i * 4 + 1] > 45);
        };
        const a = await alphaMask(${JSON.stringify(passport.pixels)});
        const b = await alphaMask(${JSON.stringify(home.pixels)});
        return { overlap:a.filter((px, i) => px && b[i]).length, union:a.filter((px, i) => px || b[i]).length };
      })()`);
      assert.ok(union > 100 && overlap / union >= 0.94, `King silhouette overlap: ${overlap}/${union}`);
      t.diagnostic(`Normalized silhouette overlap: ${overlap}/${union}`);
      if (capture) for (const [label, zoom] of [['profile-and-home', false], ['kings-3x', true]]) {
        const png = await evaluate(`(async () => {
          const scenes = ${JSON.stringify([passport, home].map(({ original, layout }) => ({ original, layout })))};
          const canvas = document.createElement('canvas');
          const gap = 16, panel = ${zoom} ? 196 : 390, pad = 2;
          canvas.width = panel * 2 + gap;
          canvas.height = (${zoom} ? (Math.ceil(Math.max(...scenes.map(scene => scene.layout.h))) + pad * 2) * 3
            : Math.ceil(Math.max(...scenes.map(scene => scene.layout.upper)))) + 32;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#22252a'; ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#f2eee3';
          for (const [i, scene] of scenes.entries()) {
            const img = new Image();
            img.src = 'data:image/png;base64,' + scene.original;
            await img.decode();
            const x = i * (panel + gap);
            ctx.fillText(i === 0 ? 'Паспорт игрока' : 'Главная', x + panel / 2, 20);
            const { x:sx, y:sy, w, h, upper } = scene.layout;
            if (${zoom}) {
              const sw = Math.ceil(w) + pad * 2, sh = Math.ceil(h) + pad * 2;
              ctx.imageSmoothingEnabled = false;
              ctx.drawImage(img, Math.round(sx) - pad, Math.round(sy) - pad, sw, sh, x + (panel - sw * 3) / 2, 32, sw * 3, sh * 3);
            } else {
              const sh = Math.ceil(upper);
              ctx.drawImage(img, 0, 0, 390, sh, x, 32, 390, sh);
            }
          }
          return canvas.toDataURL('image/png').split(',')[1];
        })()`);
        await writeFile(join(capture, 'passport-' + label + '-390-ru.png'), Buffer.from(png, 'base64'));
      }
    });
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
