import { Chess } from 'chess.js';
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
      const page = await browser.newPage({ viewport: { width, height: width === 375 ? 844 : 900 }, hasTouch: width === 375 });
      page.setDefaultTimeout(7000);
      if(mode!=='on') await page.emulateMedia({reducedMotion:'reduce'});
      page.on('pageerror', (e) => console.error(e.message));
      let state={admin:true},calls=0;
      let piece={type:'q',color:'w',square:'h6',name:'Test'};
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
      const puzzle=width===375?'Решить задачу дня':'Задача дня';
      const details=width===375?'Посмотреть позицию клуба':'Доска клуба';
      const solve=async()=>{
        await click(puzzle);
        await click('g6');await click('g7');
      };
      await page.getByRole('button',{name:'Участвовать',exact:true}).waitFor();
      await shot('invite');
      await click('Участвовать');
      await page.locator('.kb-mini').waitFor();
      await shot('joined');
      if(width===375){
        const header=page.locator('.kb-header');
        assert.equal(await header.getAttribute('aria-expanded'),'true');
        await header.tap();
        assert.equal(await header.getAttribute('aria-expanded'),'false');
        await header.tap();
        const cta=page.getByRole('button',{name:puzzle,exact:true});
        assert.ok((await cta.boundingBox()).height>=44);
      }
      await click(puzzle);await click('g6');await page.getByText('Ход белых').waitFor();await shot('puzzle');
      await click('h6');await page.getByText('Попробуй ещё раз').waitFor();await shot('retry');
      await click('g6');await click('g7');
      await page.locator('.st-message-group small').filter({hasText:'ферзь'}).first().waitFor();
      await page.waitForTimeout(550);
      await page.locator('.st-message-group small').filter({hasText:'· белый ферзь на h6'}).first().waitFor();
      if(width===375){
        const toast=await page.locator('.kb .st2-toast').boundingBox();
        const field=await page.locator('.st-composer').first().boundingBox();
        assert(toast && field && toast.y+toast.height<=field.y);
      }
      await shot('placed');
      await click(details);await shot('detail');await page.keyboard.press('Escape');
      await click(details);await click('Закрыть');
      await click(details);await page.mouse.click(2,2);
      await page.locator('dialog.kb-dialog').waitFor({state:'hidden'});
      await page.evaluate(()=>window.setFixtureLanguage('en'));
      await page.getByText(/placed the white queen/).first().waitFor();await shot('english');
      // Artificial capture sequence, generated only for layout tests.
      const moves='f3 g5 c4 b5 cxb5 Bb7 e4 Bxe4 fxe4 e6 Nc3 f5 exf5 exf5 b6 cxb6 a3 Bxa3 bxa3 h6 a4 h5 Qxh5+ Rxh5 Ba3 Rxh2 Rxh2 f4 d4 d6 Bxd6 Qxd6'.split(' ');
      const chess=new Chess();
      for(const move of moves) chess.move(move);
      const pieces=chess.board().flat().filter(Boolean).map(p=>({...p,name:'Test'}));
      piece=pieces.find(p=>p.type==='q');
      const partial=pieces.filter(p=>p!==piece).sort((a,b)=>Number('kp'.includes(b.type))-Number('kp'.includes(a.type)));
      const checkSize=async selector=>{
        const cells=await page.locator(selector+' .st2-board img').evaluateAll(imgs=>imgs.map(img=>{
          const rect=img.getBoundingClientRect(),cell=img.parentElement.getBoundingClientRect();
          return Math.min(rect.width/cell.width,rect.height/cell.height);
        }));
        assert(cells.length && cells.every(ratio=>ratio>=.98));
      };
      state.board=partial.slice(0,9);
      await page.goto(room);await page.locator('.kb-mini img').first().waitFor();
      await checkSize('.kb-mini');await shot('half');
      await click(details);await shot('half-detail');await page.keyboard.press('Escape');
      state.board=partial.slice();
      await page.goto(room);
      await page.emulateMedia({reducedMotion:'reduce'});
      await page.locator('.kb-mini').waitFor();
      state.game={players:'Test A · Test B',event:'Fixture',year:2000,ply:moves.length,moves,idea:{ru:'Тестовая позиция. Чёрные возвращают фигуру на d6.'}};
      await solve();
      if(width===375){
        const replay=page.getByRole('button',{name:'Смотреть историческую партию',exact:true});
        await replay.waitFor();
        assert.equal(await page.locator('dialog.kb-dialog[open]').count(),0);
        await replay.click();
      }
      await page.getByText('Test A · Test B').waitFor();
      assert.equal(await page.locator('.kb-dialog').evaluate(el=>getComputedStyle(el).animationName),'none');
      assert.equal(await page.locator('.kb-dialog details').evaluate(el=>el.open),false);
      await shot('final');await page.locator('.kb-dialog summary').click();await shot('history');
      await page.locator('.kb-dialog summary').click();await click('Назад');await click('Вперёд');await click('Смотреть');
      await page.keyboard.press('Escape');await checkSize('.kb-mini');await shot('full');
      state={teams:Array.from({length:5},(_,i)=>({name:'Test '+i,board:pieces.slice(0,18-i*3)})),winners:['Test 0'],total:18};
      await page.goto(url);await page.locator('.kb-team').first().waitFor();
      assert.equal(await page.locator('.kb-team').count(),4);await checkSize('.kb-over');await shot('leaders');
      console.log('overview bounds',await page.locator('.kb').evaluate(el=>[el.scrollHeight,el.clientHeight,el.scrollWidth,el.clientWidth]));
      assert(await page.locator('.kb').evaluate(el=>el.scrollHeight<=el.clientHeight&&el.scrollWidth<=el.clientWidth));
      await click('Показать все');await checkSize('.kb-dialog');await shot('all');
      if(width===375){
        await click('Закрыть');
        await page.getByText('Решайте задачи и открывайте фигуры из легендарной партии.',{exact:true}).waitFor();
        const openClub=page.getByRole('button',{name:'Открыть свой клуб',exact:true});
        assert.ok((await openClub.boundingBox()).height>=44);
        await openClub.tap();
        await page.getByRole('dialog',{name:'Куда пишем?'}).waitFor();
        const link=page.locator('.st-mobile-rooms a[href*="club="]').first();
        await link.waitFor();
        await link.tap();
        await page.waitForURL(/club=22222222/);
        await page.getByRole('dialog',{name:'Куда пишем?'}).waitFor({state:'hidden'});
      }
      state={available:false};
      await page.goto(room);await page.getByText(/Сезон ещё не начался/).waitFor();
      assert.equal(await page.getByRole('button',{name:'Участвовать'}).count(),0);
      await shot('unavailable');
      await page.close();
    }
  } finally {await server.close()}
}
try{for(const mode of process.env.KB_BASE?['on','base','off']:['on'])await run(mode)}finally{await browser.close()}
