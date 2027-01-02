import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { chromium } from '../../server/node_modules/playwright/index.mjs';

const auth = `import {useState} from 'react';
globalThis.country = undefined; const user={id:'country-fixture'};
export function useAuth(){const [,tick]=useState(0);return {user,session:{user},isLoading:false,signOut:async()=>{},
 refreshProfile:async()=>{tick(n=>n+1)},profile:{username:'Fixture',role:'player',countryCode:globalThis.country,ratingBlitz:1200,ratingRapid:1200,ratingBullet:1200,createdAt:'2027-01-01',created_at:'2027-01-01'}}}`;
const db = `globalThis.calls=[];export const supabase={rpc:async(name,args)=>{globalThis.calls.push([name,args]);if(globalThis.fail)return {data:null,error:{code:'TEST'}};globalThis.country=args.p_country??undefined;return {data:args.p_country,error:null}},
 from(){const q={select:()=>q,eq:()=>q,or:()=>q,order:()=>q,limit:()=>q,maybeSingle:()=>Promise.resolve({data:null,error:null}),then:(ok,err)=>Promise.resolve({data:[],error:null}).then(ok,err)};return q}}`;
const page = `import '/src/index.css';import React from 'react';import{createRoot}from'react-dom/client';import{MemoryRouter}from'react-router-dom';
import{ThemeProvider}from'/src/context/ThemeContext.tsx';import{LanguageProvider}from'/src/context/LanguageContext.tsx';import Profile from'/src/screens/ProfileScreen.tsx';
createRoot(document.getElementById('root')).render(<ThemeProvider><LanguageProvider><MemoryRouter initialEntries={['/profile']}><Profile/></MemoryRouter></LanguageProvider></ThemeProvider>);`;
const fixture = { name: 'profile-country-fixture', enforce: 'pre',
  transform(code, id) { if (id.endsWith('/screens/ProfileScreen.tsx')) return code.replace('import.meta.env.VITE_PROFILE_COUNTRY_ENABLED', "(new URLSearchParams(location.search).get('flag')??undefined)"); },
  resolveId(id) {
    if (id === '/__profile_country.tsx') return id;
    if (/(?:^|\/)context\/AuthContext(?:\.tsx)?$/.test(id)) return '\0pc-auth';
    if (/(?:^|\/)services\/supabase(?:\.ts)?$/.test(id)) return '\0pc-db';
  },
  load(id) { return { '/__profile_country.tsx': page, '\0pc-auth': auth, '\0pc-db': db }[id]; },
  configureServer(server) { server.middlewares.use(async (req, res, next) => {
    if (req.url?.split('?')[0] !== '/profile-country') return next();
    res.setHeader('content-type', 'text/html');
    res.end(await server.transformIndexHtml('/profile-country', '<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#161512"><div id="root"></div><script type="module" src="/__profile_country.tsx"></script></body></html>'));
  }); } };

test('a player chooses, changes and removes the country in the profile', { timeout: 120000 }, async () => {
  const executablePath = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
  assert.ok(executablePath, 'Chromium required');
  const server = await createServer({ configFile: false, plugins: [fixture, react()], server: { host: '127.0.0.1', port: 0, hmr: false }, cacheDir: 'node_modules/.vite-profile-country-test',
    optimizeDeps: { include: ['react', 'react-dom/client', 'react-router-dom', 'chess.js', 'lucide-react'], noDiscovery: true }, define: { 'import.meta.env.VITE_PROFILE_V2': '"true"', 'import.meta.env.VITE_SURFACES_D': '"true"' } });
  const browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    await server.listen();
    const base = server.resolvedUrls.local[0];
    // Phone, tablet (own layout) and computer.
    for (const [width, height] of [[360, 640], [800, 1000], [1440, 900]]) {
      const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
      await context.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
      const p = await context.newPage(); p.on('pageerror', error => console.log('page error', error.message));
      const open = async (flag, language = 'de') => {
        await p.goto(base + 'profile-country'); await p.evaluate(value => localStorage.setItem('app-language', value), language);
        await p.goto(base + 'profile-country' + flag); await p.getByText('2027').first().waitFor();
      };
      await open('');
      assert.equal(await p.locator('[data-country-picker]').count(), 0, 'off by default');
      await open('?flag=true');
      const picker = p.locator('[data-country-picker]'), select = picker.locator('select');
      assert.match(await picker.innerText(), /Land wählen/);
      assert.equal(await select.locator('option').count(), 251);
      assert.ok((await picker.boundingBox()).height >= 44);
      await select.selectOption({ label: 'Österreich' });
      await p.waitForFunction(() => document.querySelector('[data-country-picker]').textContent.includes('🇦🇹'));
      assert.match(await picker.locator('span').last().innerText(), /Österreich/);
      assert.equal(await picker.locator('span').last().evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)', 'the name has no box of its own');
      await p.evaluate(() => { globalThis.fail = true; });
      await select.selectOption('DE');
      await p.getByRole('alert').waitFor();
      assert.equal(await select.inputValue(), 'AT', 'a failed save keeps the stored country');
      await p.evaluate(() => { globalThis.fail = false; });
      await select.selectOption('');
      await p.waitForFunction(() => document.querySelector('[data-country-picker]').textContent.includes('Land wählen'));
      assert.equal(await p.getByRole('alert').count(), 0);
      assert.deepEqual(await p.evaluate(() => globalThis.calls), ['AT', 'DE', null].map(code => ['set_my_country', { p_country: code }]));
      for (const [language, label] of Object.entries({ en: 'Choose country', ru: 'Выбрать страну', ua: 'Вибрати країну', az: 'Ölkə seç', tr: 'Ülke seç' })) {
        await open('?flag=true', language);
        assert.match(await picker.innerText(), new RegExp(label));
        const own = { en: 'Germany', ru: 'Германия', ua: 'Німеччина', az: 'Almaniya', tr: 'Almanya' }[language];
        assert.equal(await select.locator('option[value=DE]').textContent(), own);
        assert.equal(await select.locator('option').count(), 251);
        await select.selectOption('GS'); // one of the longest names
        await p.waitForFunction(() => document.querySelector('[data-country-picker]').textContent.includes('🇬🇸'));
        assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${language} ${width}`);
      }
      if (process.env.COUNTRY_CAPTURE) { await open('?flag=true', 'ru'); await select.selectOption('DE'); await p.waitForTimeout(300); await p.screenshot({ path: `${process.env.COUNTRY_CAPTURE}/country-${width}.png` }); }
      await context.close();
    }
  } finally { await browser.close(); await server.close(); }
});
