import { chromium } from '../../server/node_modules/playwright/index.mjs';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { makePlugin } from './schachTreffLayout.browser.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
const out = process.env.SHOTS || '/tmp/kb-shots';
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
 window.postPiece=piece=>feed.unshift({id:'piece',kind:'club_board',author_id:uid,created_at:new Date().toISOString(),body:JSON.stringify(piece)})
 `;
  const server = await createServer({
    root: mode === 'base' ? process.env.KB_BASE : process.cwd(),
    cacheDir: '/tmp/kb-vite-' + process.pid + mode,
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
        SCHACH_TREFF_CLUB_BOARD: mode === 'on' ? 'true' : 'false',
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
      if(mode!=='on') await page.emulateMedia({reducedMotion:'reduce'});
      page.on('pageerror', (e) => console.error(e.message));
      let state={admin:true},calls=0;
      const piece={type:'q',color:'w',square:'h6',name:'Test'};
      const url=server.resolvedUrls.local[0]+'chat?mobileFixture=1&role=admin&polish=1';
      const shot=async name=>page.screenshot({path:out+'/'+width+'-'+name+'.png',animations:'disabled'});
      await page.route('https://fixture.invalid/api/schach-treff/club-board',async route=>{
        calls++;
        const {action,move}=route.request().postDataJSON();
        let json=state;
        if(action==='join')json=state={board:[],mode:'first',total:18,today:0,limit:3};
        if(action==='start')json={fen:'7k/8/5KQ1/8/8/8/8/R7 w - - 0 1',id:'fake'};
        if(action==='move'){
          json={wrong:true};
          if(move==='g6g7'){
            state.board.push(piece);
            state.today++;
            state.mode='home';
            json={outcome:'placed'};
            await page.evaluate(p=>window.postPiece(p),piece);
          }
        }
        await route.fulfill({json,headers:{'Access-Control-Allow-Origin':'*'}});
      });
      const room=url+'&club=22222222-2222-4222-8222-222222222222';
      await page.goto(room);
      await page.locator('.st-composer').first().waitFor();
      await page.evaluate(()=>document.fonts.ready);
      await page.waitForTimeout(600);
      console.log(mode,width);
      if(mode!=='on'){
        assert.equal(calls,0);
        const png=await shot(mode);
        if(mode==='base')baseline.set(width,png);
        else assert(png.equals(baseline.get(width)));
        await page.close();continue;
      }
      const click=name=>page.getByRole('button',{name,exact:true}).first().click();
      const solve=async()=>{
        await click('Задача дня');
        await click('g6');await click('g7');
      };
      await page.getByRole('button',{name:'Участвовать',exact:true}).waitFor();
      await shot('invite');
      await click('Участвовать');
      await page.locator('.kb-mini').waitFor();
      await shot('joined');
      await click('Задача дня');await click('g6');await shot('puzzle');
      await click('h6');await page.getByText('Попробуй ещё раз').waitFor();await shot('retry');
      await click('g6');await click('g7');
      await page.locator('.st-message-group small').filter({hasText:'ферзь'}).first().waitFor();
      await page.waitForTimeout(550);await shot('placed');
      await click('Доска клуба');await shot('detail');await page.keyboard.press('Escape');
      await click('Доска клуба');await click('Закрыть');
      await click('Доска клуба');await page.mouse.click(2,2);
      await page.locator('dialog.kb-dialog').waitFor({state:'hidden'});
      await page.evaluate(()=>window.setFixtureLanguage('en'));
      await page.getByText(/placed the white queen/).first().waitFor();await shot('english');
      state.board=Array.from({length:17},(_,i)=>({square:'abcdefgh'[i%8]+(1+Math.floor(i/8)),type:'p',color:'b',name:'Test'}));
      await page.goto(room);
      await page.emulateMedia({reducedMotion:'reduce'});
      await page.locator('.kb-mini').waitFor();
      state.game={players:'Test A · Test B',event:'Fixture',year:2000,ply:1,moves:['e4','e5'],idea:{en:'Fixture.'}};
      await solve();
      await page.getByText('Test A · Test B').waitFor();
      assert.equal(await page.locator('.kb-dialog').evaluate(el=>getComputedStyle(el).animationName),'none');
      await shot('final');await click('Назад');await click('Вперёд');await click('Смотреть');
      state={teams:Array.from({length:5},(_,i)=>({name:'Test '+i,board:[piece]})),winners:['Test 0'],total:18};
      await page.goto(url);await page.locator('.kb-team').first().waitFor();
      assert.equal(await page.locator('.kb-team').count(),4);await shot('leaders');
      console.log('overview bounds',await page.locator('.kb').evaluate(el=>[el.scrollHeight,el.clientHeight,el.scrollWidth,el.clientWidth]));
      assert(await page.locator('.kb').evaluate(el=>el.scrollHeight<=el.clientHeight&&el.scrollWidth<=el.clientWidth));
      await click('Показать все');await shot('all');
      await page.close();
    }
  } finally {await server.close()}
}
try{for(const mode of ['on','base','off'])await run(mode)}finally{await browser.close()}
