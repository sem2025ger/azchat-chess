import { Chess } from 'chess.js';
import { chromium, webkit } from '../../server/node_modules/playwright/index.mjs';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { makePlugin } from './schachTreffLayout.browser.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
const out = process.env.SHOTS || '/tmp/kb-shots';
await mkdir(out, { recursive: true });
const browser = process.env.KB_BROWSER === 'webkit' ? await webkit.launch() : await chromium.launch({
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
      : load(id).replace("if(name==='club_chat_game_results') return ok([]);", `if(name==='club_chat_game_results') {
  if(!new URLSearchParams(location.search).has('resultCardFixture')) return ok([]);
  return ok([{challenge_id:'fixture-challenge',message_id:'fixture-message',match_id:'fixture-match',white_id:uid,black_id:'fixture-black',white_name:'resi_1fe10ff2',black_name:'LongPlayerNameWithoutSpaces0123456789',result:'1-0',time_control:'5+0',completed_at:new Date().toISOString(),pgn:'1. e4 e5 1-0'}]);
 }`) +
        `
 supabase.auth={getSession:async()=>({data:{session:{access_token:'stub'}}})}
 window.postPiece=piece=>feed.unshift({id:'piece',kind:'club_board',author_id:uid,created_at:new Date().toISOString(),body:JSON.stringify(piece)})
 if(new URLSearchParams(location.search).has('boardFeed'))window.postPiece({type:'q',color:'w',square:'h6',name:'Test'})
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
    for (const width of (process.env.KB_WIDTHS ? process.env.KB_WIDTHS.split(",").map(Number) : [1366, 1024, 1023, 375, 430])) {
      const page = await browser.newPage({ viewport: { width, height: width < 1024 ? 844 : 900 }, hasTouch: width < 1024 });
      page.setDefaultTimeout(12000);
      const goto=target=>page.goto(target,{waitUntil:'domcontentloaded',timeout:30000});
      if(mode!=='on') await page.emulateMedia({reducedMotion:'reduce'});
      page.on('pageerror', (e) => console.error(e.message));
      let state={admin:true},calls=0,drillMoves=0,twoMoveFixture=false;
      const drill=new Chess();
      let piece={type:'q',color:'w',square:'h6',name:'Test'};
      const url=server.resolvedUrls.local[0]+'chat?mobileFixture=1&role=admin&polish=1';
      const shot=async name=>page.screenshot({path:out+'/'+width+'-'+name+'.png',animations:'disabled'});
      await page.route('https://fixture.invalid/api/schach-treff/club-board',async route=>{
        calls++;
        const {action,move}=route.request().postDataJSON();
        let json=state;
        if(action==='join')json=state={board:[],mode:'first',total:18,today:0,limit:3};
        if(action==='start'&&twoMoveFixture){drill.reset();drillMoves=0;json={fen:drill.fen(),id:'practice'}}
        else if(action==='start')json={fen:'7k/8/5KQ1/8/8/8/8/R7 w - - 0 1',id:'fake'};
        if(action==='move'&&twoMoveFixture){
          assert.equal(move,['e2e4','g1f3'][drillMoves]);
          assert.equal(route.request().postDataJSON().index,[1,3][drillMoves]);
          drill.move(move);
          if(++drillMoves===1){const fen=drill.fen(),reply=drill.move('e5');json={fen,after:drill.fen(),from:reply.from,to:reply.to}}
          else {
            if(state.mode==='home'){state.board.push(piece);state.today++;}
            json={outcome:state.mode==='home'?'placed':'practice'};
          }
        }else if(action==='move'){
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
      if (mode === 'on' && width < 1024) {
        await goto(room+'&resultCardFixture=1');
        const result=page.locator('.st2-game-card');
        await result.waitFor();
        await page.evaluate(()=>document.fonts.ready);
        assert.ok(await result.evaluate(card=>{
          const main=card.querySelector('.st2-game-main').getBoundingClientRect();
          const name=card.querySelector('.st2-game-main p span');
          const line=parseFloat(getComputedStyle(name.parentElement).lineHeight);
          const score=card.querySelector('.st2-game-score').getBoundingClientRect();
          const watch=card.querySelector('button').getBoundingClientRect();
          return getComputedStyle(card).display==='grid'
            && name.getBoundingClientRect().height <= line+1
            && score.top>=main.bottom && watch.top>=main.bottom && watch.height>=44
            && card.scrollWidth<=card.clientWidth+1;
        }), 'Mobile result names keep the full card width; score and action stay below');
        await result.scrollIntoViewIfNeeded();
        await shot('mobile-game-result');
        await result.getByRole('button',{name:'Смотреть партию'}).tap();
        await page.locator('dialog[open]').waitFor();
        await page.keyboard.press('Escape');
        await page.locator('dialog[open]').waitFor({state:'hidden'});
      }
      await goto(room);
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
      if(width<1024){
        await goto(url+'&boardFeed=1&clubListFailOnce=1&clubDirectSlow=1');
        await page.locator('.st-composer').first().waitFor();
        const entry=page.locator('.st-mobile-clubs-entry');
        const generalTitle=page.locator('.st-mobile-active-general[aria-current=page]').getByText('Общий чат',{exact:true});
        const isHighlighted=el=>el.hasAttribute('data-st-current-section')
          && getComputedStyle(el).boxShadow.includes('inset')
          && getComputedStyle(el).borderTopColor==='rgb(212, 204, 189)';
        await generalTitle.waitFor();
        assert.equal(await generalTitle.evaluate(isHighlighted),true);
        assert.equal(await entry.evaluate(isHighlighted),false);
        assert.equal((await entry.innerText()).trim(),'Мои клубы');
        const tabs=await Promise.all([generalTitle.boundingBox(),entry.boundingBox()]);
        assert.ok(tabs.every(r=>r?.height>=44)&&tabs[0].x+tabs[0].width<tabs[1].x&&tabs[0].y===tabs[1].y);
        assert.equal(await entry.locator('small').count(),0);
        assert.equal(await entry.getAttribute('aria-expanded'),'false');
        assert.equal(await page.locator('.st-mobile-general-back').count(),0);
        assert.equal(await page.getByText(/белый ферзь на h6/).count(),0);
        await page.waitForFunction(()=>typeof window.finishClubListFailure==='function');
        await entry.tap();
        assert.equal(await entry.getAttribute('aria-expanded'),'true');
        assert.equal(await generalTitle.evaluate(isHighlighted),false);
        assert.equal(await entry.evaluate(isHighlighted),true);
        const sheet=page.getByRole('dialog',{name:'Куда пишем?',exact:true}).and(page.locator('[data-st-club-list]'));
        await sheet.getByText('Загрузка…',{exact:true}).waitFor();
        const sheetBounds=()=>sheet.evaluate(el=>{const r=el.getBoundingClientRect();return {top:r.top,height:r.height,bottom:r.bottom};});
        const initialSheet=await sheetBounds();
        await page.waitForFunction(()=>typeof window.releaseDirectList==='function');
        await page.evaluate(()=>window.finishClubListFailure());
        await sheet.locator('.st-mobile-picker-loading').waitFor();
        assert.equal(await sheet.locator('.st-room-list, .st2-direct').count(),0,'No partially revealed picker while direct chats are loading');
        await page.evaluate(()=>window.releaseDirectList());
        await sheet.getByText('Не удалось загрузить список клубов.',{exact:true}).waitFor();
        assert.deepEqual(await sheetBounds(),initialSheet,'Club sheet must not change height during failure');
        const retry=sheet.getByRole('button',{name:'Повторить попытку',exact:true});
        await retry.tap();
        await sheet.locator('.st-mobile-rooms a[href*="club=22222222"]').waitFor();
        assert.equal(await sheet.getByRole('heading',{name:'Личные сообщения',exact:true}).isVisible(),true,
          'The ready picker contains rooms and direct chats in the same render');
        assert.equal(await retry.count(),0,'A successful retry clears the previous read error');
        assert.deepEqual(await sheetBounds(),initialSheet,'Club sheet must not move when data arrives');
        await sheet.getByRole('button',{name:'+ Создать чат клуба',exact:true}).tap();
        const createSheet=page.getByRole('dialog',{name:'Создать чат клуба',exact:true});
        const form=createSheet.locator('form.st-mobile-club-create');
        assert.equal(await createSheet.getByRole('heading',{name:'Создать чат клуба',exact:true}).isVisible(),true);
        assert.equal(await createSheet.locator('.st-mobile-picker-general').count(),0);
        const titleInput=form.getByRole('textbox',{name:'Название клуба',exact:true});
        assert.equal(await form.getAttribute('autocomplete'),'off');
        assert.equal(await titleInput.getAttribute('autocomplete'),'off');
        assert.equal(await titleInput.evaluate(el=>el.tagName),'TEXTAREA');
        const submit=form.getByRole('button',{name:'Создать комнату',exact:true});
        const cancel=form.getByRole('button',{name:'Отмена',exact:true});
        assert.equal(await submit.isEnabled(),false);
        await titleInput.fill('Тестовый клуб');
        assert.equal(await submit.isEnabled(),true);
        await titleInput.press('Enter');
        assert.equal(await titleInput.inputValue(),'Тестовый клуб');
        assert.equal(await form.count(),1,'Keyboard Done must not create a room');
        await titleInput.focus();
        await page.setViewportSize({width,height:290});
        await page.waitForFunction(()=>document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard'));
        for(const target of [submit,cancel]){
          const rect=await target.boundingBox();
          assert.ok(rect && rect.height>=44 && rect.y+rect.height<=290,'Room creation actions remain above the keyboard: '+JSON.stringify(rect));
        }
        await shot('mobile-create-club-keyboard');
        await cancel.tap();
        await page.setViewportSize({width,height:844});
        await page.waitForFunction(()=>!document.querySelector('.st-mobile-v2').hasAttribute('data-st-keyboard'));
        assert.equal(await createSheet.count(),0);
        const generalChoice=sheet.locator('a.st-mobile-general[href="/chat"]');
        await generalChoice.getByText('Общий чат',{exact:true}).waitFor();
        assert.ok(await sheet.evaluate(el=>{
          const room=el.querySelector('.st-room-list>a[href*="club="]');
          const heading=el.querySelector('.st-room-list h2');
          const general=el.querySelector('.st-mobile-picker-general');
          const name=room?.querySelector('.st-mobile-club-name');
          if (!name || !heading || !general) return false;
          const g=general.getBoundingClientRect(), h=heading.getBoundingClientRect(), n=name.getBoundingClientRect();
          const head=el.querySelector('.st-mobile-sheet-head');
          const h2=head?.querySelector('h2'), close=head?.querySelector('button');
          const x=close?.getBoundingClientRect();
          return general.parentElement===head && h2?.classList.contains('st2-sr-only') && x && x.left>g.right
            && g.bottom < h.top && g.width > h.width && h.width > n.width
            && h.width-n.width>=20 && heading.nextElementSibling===room && getComputedStyle(heading).borderInlineStartWidth==='3px';
        }),'General first, then the framed My Clubs heading immediately followed by club names');
        await shot('mobile-clubs-first');
        assert.equal(await generalChoice.getAttribute('aria-current'),'page');
        await sheet.getByRole('button',{name:'Закрыть',exact:true}).tap();
        await generalTitle.waitFor();
        assert.equal(await sheet.count(),0);
        await entry.tap();
        assert.equal(await page.evaluate(()=>window.fixtureClubListRequests),2,'Reopening uses the ready list, not another request');
        assert.equal(await page.evaluate(()=>window.fixtureDirectListRequests),1,'Reopening does not fetch private chats again');
        const readyRoom=sheet.locator('.st-mobile-rooms a[href*="club=22222222"]');
        assert.equal(await readyRoom.isVisible(),true,'The prefetched name is visible on first render');
        assert.ok(await readyRoom.evaluate(el=>{const style=getComputedStyle(el);return style.animationName==='none'&&style.transform==='none';}));
        await readyRoom.tap();
        await page.waitForURL(/club=22222222/);
        const clubTitle=page.locator('.st-mobile-room-trigger strong').getByText('Schachverein',{exact:true});
        await clubTitle.waitFor();
        assert.equal(await generalTitle.count(),0);
        assert.ok(await clubTitle.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Club name must be readable on narrow phones');
        assert.equal((await page.locator('.st-mobile-room-trigger').innerText()).trim(),'Schachverein');
        await page.locator('.st-mobile-room-trigger').tap();
        const roomPicker=page.getByRole('dialog',{name:'Куда пишем?',exact:true});
        const roomGeneral=roomPicker.locator('.st-mobile-picker-general');
        await roomGeneral.getByText('Общий чат',{exact:true}).waitFor();
        const clubsHeading=roomPicker.getByRole('heading',{name:'Мои клубы',exact:true});
        await clubsHeading.waitFor();
        assert.equal(await clubsHeading.evaluate(el=>getComputedStyle(el).borderInlineStartWidth),'3px');
        assert.equal(await roomPicker.getByRole('button',{name:'Мои клубы',exact:true}).count(),0,
          'The room menu uses a heading for its already-visible club list, not a second button');
        assert.equal(await roomGeneral.getAttribute('aria-current'),null);
        assert.ok(await roomGeneral.evaluate(el=>el.getBoundingClientRect().height>=48
          && getComputedStyle(el).borderTopStyle==='solid' && getComputedStyle(el,'::after').content!== 'none'));
        await shot('mobile-club-picker');
        await roomGeneral.tap();
        await generalTitle.waitFor();
        await entry.tap();
        await sheet.locator('.st-mobile-rooms a[href*="club=22222222"]').tap();
        await clubTitle.waitFor();
        const clubsBack=page.locator('.st-chat-header').getByRole('button',{name:'Мои клубы',exact:true});
        assert.equal(await clubsBack.evaluate(isHighlighted),true);
        assert.equal(await page.locator('.st-mobile-general-back').evaluate(isHighlighted),false);
        await clubsBack.tap();
        assert.equal(await sheet.getAttribute('data-st-club-list'),'true');
        const selectedRoom=sheet.locator('.st-mobile-rooms a[href*="club=22222222"][aria-current="page"]');
        await selectedRoom.waitFor();
        assert.ok(await selectedRoom.evaluate(row=>{
          const label=row.querySelector('.st-mobile-club-name'), r=row.getBoundingClientRect(), l=label.getBoundingClientRect();
          return r.height>=44 && l.height<r.height && l.width<r.width && getComputedStyle(label).boxShadow.includes('inset');
        }),'Selected club has a compact visible mark and a full-size touch target');
        await shot('mobile-selected-club');
        assert.match(page.url(),/club=22222222/,'Opening My Clubs does not leave the current room');
        await sheet.getByRole('button',{name:'Закрыть',exact:true}).tap();
        const back=page.locator('.st-chat-header').getByRole('link',{name:'Общий чат',exact:true});

        await back.waitFor();
        const rect=await back.boundingBox();
        const clubsRect=await clubsBack.boundingBox();
        assert.ok(clubsRect && clubsRect.x>=rect.x+rect.width && Math.abs(clubsRect.y-rect.y)<1 && clubsRect.height>=44,
          'Both club navigation actions are separate and visible in the same row');
        assert.ok(rect.height>=46&&rect.x>=0&&rect.x+rect.width<=width);
        const pin=await page.locator('.st-pin').boundingBox();
        const title=await clubTitle.boundingBox();
        assert.ok(pin && title && rect.y>=title.y+title.height+8 && rect.y+rect.height<=pin.y, 'Return must be in the chat toolbar above the pin, separated from the title');
        assert.equal(await page.locator('.kb, .kb-dialog').count(),0);
        assert.equal(await page.getByText(/белый ферзь на h6/).count(),0);
        assert.equal(calls,0,'The Club Board must not request state on mobile');
        await shot('mobile-club-navigation');
        await back.tap();
        await page.waitForURL(/\/chat$/);
        await generalTitle.waitFor();
        assert.equal(await generalTitle.evaluate(isHighlighted),true);
        assert.equal(calls,0);
        if(width===375){
          await goto(url+'&club=44444444-4444-4444-8444-444444444444');
          await page.locator('.st-mobile-room-trigger strong').getByText('Maksim',{exact:true}).waitFor();
          assert.equal(await page.locator('.st-mobile-general-back, .kb').count(),0);
          await page.locator('.st-mobile-room-trigger').tap();
          const dmGeneral=page.getByRole('dialog',{name:'Куда пишем?',exact:true}).locator('.st-mobile-picker-general');
          await dmGeneral.getByText('Общий чат',{exact:true}).waitFor();
          await shot('mobile-dm-picker');
          await dmGeneral.tap();
          await generalTitle.waitFor();

          await goto(url+'&duplicate=1');
          await entry.tap();
          const duplicateNames=sheet.locator('.st-mobile-club-name');
          await duplicateNames.first().waitFor();
          assert.deepEqual(await duplicateNames.allTextContents(),['Schachverein · #222222','Schachverein · #333333']);
          assert.ok(await duplicateNames.first().evaluate(label =>
            parseFloat(getComputedStyle(label.querySelector('small')).fontSize) < parseFloat(getComputedStyle(label).fontSize)));
          await sheet.getByRole('button',{name:'Закрыть',exact:true}).tap();
          await goto(url);
        }
        if(width===1023){
          state={teams:[],total:21};
          await page.setViewportSize({width:1024,height:900});
          await page.locator('.kb-over-title').waitFor();
          assert.ok(calls>0);
          await page.setViewportSize({width:1023,height:900});
          await page.locator('.kb').waitFor({state:'detached'});
        }
        await shot('mobile-restored');
        await page.close();
        continue;
      }
      const click=name=>page.getByRole('button',{name,exact:true}).first().click();
      const puzzle='Решить задачу дня';
      const details='Посмотреть позицию клуба';
      const solve=async()=>{
        await click(puzzle);
        await click('g6');await click('g7');
      };
      await page.getByRole('button',{name:'Участвовать',exact:true}).waitFor();
      await shot('invite');
      await click('Участвовать');
      await page.locator('.kb-mini').waitFor();
      await shot('joined');
      {
        const header=page.locator('.kb-header');
        assert.equal(await header.getAttribute('aria-expanded'),'true');
        await header.click();
        assert.equal(await header.getAttribute('aria-expanded'),'false');
        await header.click();
        const cta=page.getByRole('button',{name:puzzle,exact:true});
        assert.ok((await cta.boundingBox()).height>=36);
      }
      await click(puzzle);await page.getByText(/Доска клуба сначала пуста/).waitFor();await click('g6');await page.getByText('Ход белых').waitFor();await shot('puzzle');
      await click('h6');await page.getByText('Попробуй ещё раз').waitFor();await shot('retry');
      await click('g6');await click('g7');
      await page.locator('.st-message-group small').filter({hasText:'ферзь'}).first().waitFor();
      await page.waitForTimeout(550);
      await page.locator('.st-message-group small').filter({hasText:'· белый ферзь на h6'}).first().waitFor();
      {
        const active=page.locator('dialog.kb-dialog[open]');
        await active.getByRole('status').filter({hasText:'На доске клуба появилась новая фигура.'}).waitFor();
        await shot('credited-result');
        await active.getByRole('button',{name:'Закрыть'}).click();
        assert.equal(await page.locator('.kb .st2-toast').count(),0);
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
      await goto(room);await page.locator('.kb-mini img').first().waitFor();
      await checkSize('.kb-mini');await shot('half');
      await click(details);await shot('half-detail');await page.keyboard.press('Escape');
      state.board=partial.slice();
      await goto(room);
      await page.emulateMedia({reducedMotion:'reduce'});
      await page.locator('.kb-mini').waitFor();
      state.game={players:'Test A · Test B',event:'Fixture',year:2000,ply:moves.length,moves,idea:{ru:'Тестовая позиция. Чёрные возвращают фигуру на d6.'}};
      await solve();
      {
        await page.locator('dialog.kb-dialog[open] .kb-result').waitFor();
        await page.locator('dialog.kb-dialog[open]').getByRole('button',{name:'Закрыть',exact:true}).click();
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
      await goto(url);await page.locator('.kb-team').first().waitFor();
      assert.equal(await page.locator('.kb-team').count(),4);await checkSize('.kb-over');await shot('leaders');
      console.log('overview bounds',await page.locator('.kb').evaluate(el=>[el.scrollHeight,el.clientHeight,el.scrollWidth,el.clientWidth]));
      assert(await page.locator('.kb').evaluate(el=>el.scrollHeight<=el.clientHeight&&el.scrollWidth<=el.clientWidth));
      await click('Показать все');await checkSize('.kb-dialog');await shot('all');
      {
        await click('Закрыть');
        await page.getByText('Решайте задачи и открывайте фигуры из легендарной партии.',{exact:true}).waitFor();
        const openClub=page.getByRole('button',{name:'Открыть свой клуб',exact:true});
        assert.ok((await openClub.boundingBox()).height>=36);
        await openClub.click();
        const link=page.locator('.st-rooms .st-room-list a[href*="club="]').first();
        assert.equal(await link.evaluate(el=>document.activeElement===el),true);
        await page.keyboard.press('Enter');
        await page.waitForURL(/club=22222222/);
      }
      {
        twoMoveFixture=true;
        for(const mode of ['practice','home']){
          state={board:[],mode,total:21,today:0,limit:3};
          await goto(room);
          const back=page.locator('.st-chat-header .st-back-club-board');
          await back.getByText('Общий чат',{exact:true}).waitFor();
          const box=await back.boundingBox();
          assert.ok(box.height>=36&&box.x>=0&&box.x+box.width<=width);
          const heading=page.locator('.st-chat-header h2').getByText('Schachverein',{exact:true});
          await heading.waitFor();
          assert.ok((await heading.boundingBox()).width>=75,'The club name must not collapse beside the controls');
          const layout=await page.locator('.st-club-board-header').evaluate(e=>[e.scrollWidth,e.clientWidth]);
          assert.ok(layout[0]<=layout[1]+1,'Desktop room controls must not overflow');
          await page.getByRole('button',{name:mode==='practice'?'Решить без зачёта':puzzle,exact:true}).click();
          const modal=page.locator('dialog.kb-dialog[open]');
          await modal.getByText(mode==='practice'?'Твои решения в этом месяце идут в зачёт другого клуба.':/Доска клуба сначала пуста/).waitFor();
          assert.equal(await modal.getByText(/Нажми на фигуру/).count(),0);
          const square=name=>modal.getByRole('button',{name,exact:true});
          await square('e2').click();
          assert.equal(await square('e2').getAttribute('aria-pressed'),'true');
          await square('e4').click();
          await square('e5').locator('img').waitFor();
          await square('g1').click();
          assert.equal(await square('g1').getAttribute('aria-pressed'),'true');
          await square('f3').click();
          const status=modal.getByRole('status').filter({hasText:mode==='practice'?'Задача решена. Фигура на доске этого клуба не добавилась.':'На доске клуба появилась новая фигура.'});
          await status.waitFor();
          assert.equal(drillMoves,2);
          const finalBoard=modal.getByRole('img',{name:'Задача дня'});
          assert.equal(await finalBoard.locator(':scope > span').nth(45).locator('img').getAttribute('src'),'/pieces/classic/wN.svg');
          await page.getByText(new RegExp('Открыто фигур: '+(mode==='home'?1:0)+' / 21')).waitFor({state:'attached'});
          await page.mouse.click(3,3);
          assert.equal(await status.isVisible(),true);
          await shot(mode+'-result');
          await modal.getByRole('button',{name:'Закрыть'}).click();
          await back.click();
          await page.waitForURL(/\/chat$/);
          assert.equal(await page.locator('.st-mobile-general-back').count(),0);
        }
        twoMoveFixture=false;
      }
      state={available:false};
      await goto(room);await page.getByText(/Сезон ещё не начался/).waitFor();
      assert.equal(await page.getByRole('button',{name:'Участвовать'}).count(),0);
      await shot('unavailable');
      await page.close();
    }
  } finally {await server.close()}
}
try{for(const mode of process.env.KB_BASE?['on','base','off']:['on'])await run(mode)}finally{await browser.close()}
