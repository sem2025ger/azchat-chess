import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { chromium } from '../../server/node_modules/playwright/index.mjs';
import { sectionsFixturePlugin } from './sectionsFixtures.mjs';

const labels = {
 de: ['Deutschland', 'Schach in Deutschland', 'Quellen:'],
 en: ['Germany', 'Chess in Germany', 'Sources:'],
 az: ['Almaniya', 'Almaniyada şahmat', 'Mənbələr:'],
 tr: ['Almanya', 'Almanya’da satranç', 'Kaynaklar:'],
 ua: ['Німеччина', 'Шахи в Німеччині', 'Джерела:'],
 ru: ['Германия', 'Шахматы в Германии', 'Источники:'],
};
const nrwUrl = 'https://schach-nrw.de/fixture';
const original = 'https://www.schachbund.de/fixture';
const tabs = '.nrw-news-feed [role="group"] button:not([data-nrw-filter-region])';
const news = '.nrw-news-feed';
const content = news + ' .nrw-news-content';
const visibleHeadlines = page => page.locator(news + ' .nrw-news-row strong').allTextContents();

async function fixture(germanyEnabled) {
 const plugin = sectionsFixturePlugin();
 const load = plugin.load;
 plugin.load = id => {
  const code = load(id);
  if (id !== '/__sections_fixture.tsx') return code;
  return code.replace('import{LanguageProvider}', 'import{LanguageProvider,useLanguage}')
   .replace('<LanguageProvider><MemoryRouter>', '<LanguageProvider><Locale/><MemoryRouter initialEntries={["/region/nrw"]}>')
   .replace("else if(path==='/api/clubs-nrw/news')data={items:[]};", `else if(path==='/api/clubs-nrw/news'||path==='/api/clubs-nrw/germany-news'){
    const germany=path.endsWith('germany-news');
    if(germany)window.germanyRequests=(window.germanyRequests||0)+1;
    const updatedAt=new Date().toISOString();
    const item=(title,url,source,shortName,region,category,publishedAt=updatedAt)=>({title,url,source,shortName,region,category,publishedAt});
    data={updatedAt,sourcesOk:germany?2:1,items:germany?[
     item('DSB fixture',${JSON.stringify(original)},'Deutscher Schachbund','DSB','de','deutschland'),
     item('Perlen fixture','https://perlenvombodensee.de/fixture','Perlen vom Bodensee','Perlen vom Bodensee','de','deutschland',new Date(Date.now()-86400000).toISOString()),
     item('Misfiled NRW',${JSON.stringify(nrwUrl)},'Schachbund NRW','Schachbund NRW','nrw','landesverband'),
    ]:[
     item('NRW fixture',${JSON.stringify(nrwUrl)},'Schachbund Nordrhein-Westfalen','Schachbund NRW','nrw','landesverband'),
     item('Misfiled Germany',${JSON.stringify(original)},'Deutscher Schachbund','DSB','de','deutschland'),
    ]};
   }`) + '\nfunction Locale(){window.fixtureLanguage=useLanguage().setLanguage;return null;}';
 };
 return createServer({
  configFile: false, plugins: [plugin, react()], server: { host: '127.0.0.1', port: 0, hmr: false },
  optimizeDeps:{include:['react','react-dom/client','react-router-dom','chess.js','lucide-react'],noDiscovery:true},
  define: {
   'import.meta.env.VITE_SERVER_URL': JSON.stringify('https://sections-fixture.invalid'),
   'import.meta.env.VITE_NRW_REGION_MAP_ENABLED': JSON.stringify('true'),
   'import.meta.env.VITE_NRW_GERMANY_FEED_ENABLED': JSON.stringify(germanyEnabled ? 'true' : ''),
  },
 });
}

test('Germany tab is lazy, locale-aware and does not change the NRW news content', { timeout: 90000 }, async () => {
 const executablePath = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
 assert.ok(executablePath, 'Chromium required');
 const browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
 let nrwContent;
 try {
  for (const enabled of [false, true]) {
   const server = await fixture(enabled);
   const context = await browser.newContext();
   try {
    await server.listen();
    const home = server.resolvedUrls.local[0] + 'sections-fixture';
    await context.route('**/*', route => {
     if (route.request().url() === original) return route.fulfill({ body: 'Original article fixture' });
     if (route.request().url().startsWith(server.resolvedUrls.local[0])) return route.continue();
     return route.abort();
    });
    const page = await context.newPage();
    await page.goto(home);
    await page.locator(news + ' strong', { hasText: 'NRW fixture' }).waitFor();
    assert.deepEqual(await visibleHeadlines(page), ['NRW fixture']);
    assert.equal(await page.evaluate(() => window.germanyRequests || 0), 0);
    assert.equal(await page.locator(tabs).count(), enabled ? 2 : 0);
    const snapshot = () => page.locator(content).evaluate(el => ({
     headline: el.querySelector('strong').textContent,
     href: el.querySelector('.nrw-news-row').getAttribute('href'),
     filters: [...el.querySelectorAll('button[data-nrw-filter-region]')].map(button => button.textContent.trim()),
     map: Boolean(el.querySelector('[data-nrw-map-region]')),
    }));
    if (!enabled) {
     nrwContent = await snapshot();
     assert.equal(nrwContent.map, true);
     assert.deepEqual(nrwContent.filters.length, 2);
     continue;
    }
    assert.deepEqual(await snapshot(), nrwContent);
    await page.getByRole('button', { name: 'Deutschland', exact: true }).click();
    await page.locator(news + ' strong', { hasText: 'Perlen fixture' }).waitFor();
    assert.equal(await page.evaluate(() => window.germanyRequests), 1);
    assert.deepEqual(await visibleHeadlines(page), ['DSB fixture', 'Perlen fixture']);
    assert.equal(await page.locator(content + ' .nrw-news-filters, ' + content + ' [data-nrw-map-region]').count(), 0);
    assert.equal(await page.locator(news + ' .nrw-news-heading time').count(), 1);
    assert.deepEqual(await page.locator(news + ' .nrw-news-row .nrw-news-tag').allTextContents(), ['Deutscher Schachbund', 'Perlen vom Bodensee']);
    assert.deepEqual(await page.locator('#nrw-germany-sources a').evaluateAll(anchors => anchors.map(anchor => anchor.href)),
     ['https://www.schachbund.de/', 'https://perlenvombodensee.de/']);
    const [popup] = await Promise.all([page.waitForEvent('popup'), page.getByRole('link', { name: /DSB fixture/ }).click()]);
    await popup.waitForURL(original);
    await popup.close();
    for (const [locale, [name, heading, sources]] of Object.entries(labels)) {
     await page.evaluate(locale => window.fixtureLanguage(locale), locale);
     await page.getByRole('button', { name, exact: true }).waitFor();
     assert.equal(await page.locator(news + ' h2').textContent(), heading);
     assert.ok((await page.locator('#nrw-germany-sources').textContent()).startsWith(sources));
    }
    await page.evaluate(() => window.fixtureLanguage('de'));
    await page.getByRole('button', { name: 'NRW', exact: true }).click();
    await page.locator(news + ' strong', { hasText: 'NRW fixture' }).waitFor();
    assert.deepEqual(await snapshot(), nrwContent);
    assert.equal(await page.locator('#nrw-germany-sources').count(), 0);
   } finally {
    await context.close();
    await server.close();
   }
  }
 } finally {
  await browser.close();
 }
});
