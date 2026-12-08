import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { Chess } from 'chess.js';
import { translations } from '../src/translations.ts';

const roomId = 'layout-fixture';
const users = {
  w: {id:'11111111-1111-4111-8111-111111111111', username:'Mara', country_code:'AZ'},
  b: {id:'22222222-2222-4222-8222-222222222222', username:'Nico', country_code:'DE'},
};
const socketPattern = /127\.0\.0\.1:6129\/socket\.io\//;
const moves = ['e4','e5','Nf3','Nc6','Bb5','a6','Ba4','Nf6','O-O','Be7'];
const cases = [
  [[360,640],'ru'], [[1024,600],'ru'], [[412,915],'ru'], [[412,780],'az'],
  ...[[360,780],[390,844],[430,932],[768,1024],[1440,900]].flatMap(size=>['ru','az'].map(lang=>[size,lang])),
  ...['de','en','tr','ua'].map(lang=>[[390,844],lang]),
];
const clockSelector = side => `[data-live-game-player="${side}"] .live-player-clock`;
const square = (page,s) => page.locator(`[data-square="${s}"]:not([data-piece-square])`);
const resultSelector = '[data-live-result]';
const liveGeometrySelectors = [
  '[data-live-game-player=opponent]', '[data-live-moves]', '.live-game-chessboard > .aspect-square',
  '[data-live-game-player=self]', '[data-live-game-navigation]',
];
const baselineBoardWidths = new Map([['360x780',344],['390x844',374],['430x932',414]]);

async function assertResultAboveDock(page) {
  const box = await page.evaluate(() => {
    const result = document.querySelector('[data-live-result]');
    const dock = document.querySelector('[data-mobile-app-nav]').getBoundingClientRect();
    const route = document.querySelector('[data-route-scroll]');
    const viewport = route.getBoundingClientRect();
    const rects = [result, ...result.querySelectorAll('button')].map(el => el.getBoundingClientRect().toJSON());
    return {dock: dock.toJSON(), viewport: viewport.toJSON(), width: innerWidth, rects, scroll: route.scrollTop + window.scrollY};
  });
  assert.equal(box.rects.length,3,'The result and both buttons are present');
  assert.ok(box.dock.height > 0,'The bottom nav is restored and visible');
  for (const rect of box.rects) {
    assert.ok(rect.height > 0 && rect.width > 0 && rect.left >= 0 && rect.right <= box.width
      && rect.top >= Math.max(0,box.viewport.top)
      && rect.bottom <= Math.min(box.dock.top,box.viewport.bottom),
      `Result section/button is clipped or covered by the dock: ${JSON.stringify(box)}`);
  }
  return box.scroll;
}

async function assertDockPaintOrder(page, phase) {
  const samples = await page.evaluate(() => {
    const dock = document.querySelector('[data-mobile-app-nav]');
    const rect = dock.getBoundingClientRect();
    return [.1,.3,.5,.7,.9].flatMap(x => [.2,.5,.8].map(y => {
      const px = rect.left + rect.width * x;
      const py = rect.top + rect.height * y;
      const top = document.elementFromPoint(px,py);
      return {
        x:px, y:py, dockOnTop:!!top && dock.contains(top),
        // Hit testing just the top element would pass with a transparent dock
        // even while game controls remain visible through it.
        gameBehind:document.elementsFromPoint(px,py).some(el => el.closest('.live-page')),
      };
    }));
  });
  assert.equal(samples.length,15);
  for (const sample of samples) {
    assert.ok(sample.dockOnTop && !sample.gameBehind,
      `${phase}: dock must own the point without any live content behind it: ${JSON.stringify(sample)}`);
  }
}

async function assertDockBeforeAndAfterScroll(page) {
  await assertDockPaintOrder(page,'Immediately after game over');
  const route = page.locator('[data-route-scroll]');
  const {start,target} = await route.evaluate(el => {
    const start = el.scrollTop;
    const target = Math.min(start + 200,el.scrollHeight - el.clientHeight);
    el.scrollBy({top:200,behavior:'instant'});
    return {start,target};
  });
  try {
    assert.ok(target > start,'The manual scroll must move the live page');
    assert.ok(Math.abs(await route.evaluate(el => el.scrollTop) - target) <= 1,
      'The route scrolled 200px (or to its natural end)');
    await assertDockPaintOrder(page,'After scrolling 200px');
  } finally {
    await route.evaluate((el,top) => el.scrollTo({top,behavior:'instant'}),start);
  }
}

async function geometrySnapshot(page) {
  return page.evaluate(selectors => {
    const box = el => {
      const r = el?.getBoundingClientRect();
      return r && {x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height};
    };
    const dock = document.querySelector('[data-mobile-app-nav]');
    return {
      blocks:selectors.map(s=>box(document.querySelector(s))),
      viewport:box(document.querySelector('[data-route-scroll]')),
      visibleDock: dock?.getClientRects().length ? box(dock) : null,
    };
  }, liveGeometrySelectors);
}

async function assertResultGeometry(page, before, [width,height]) {
  const after = await geometrySnapshot(page);
  // Centering intentionally ends on game_over; in the stacked layout only the
  // vertical position may change. The desktop geometry must stay unchanged.
  const dimensions = width < 1024 ? ['x','width','height'] : ['x','y','width','height'];
  for (const index of [0,2,3]) {
    assert.ok(before.blocks[index] && after.blocks[index], `Missing game block ${index}`);
    for (const dimension of dimensions) {
      const delta = Math.abs(before.blocks[index][dimension] - after.blocks[index][dimension]);
      assert.ok(delta <= 1,`${width}x${height}: block ${index} ${dimension} changed by ${delta}px after game_over`);
    }
  }
  const board = after.blocks[2];
  const visibleBottom = Math.min(height, after.visibleDock?.y ?? height, after.viewport.bottom);
  assert.ok(board.y >= after.viewport.y-1 && board.bottom <= visibleBottom+1 && board.x >= 0 && board.right <= width+1,
    `Final board must be fully visible: ${JSON.stringify(after)}`);
}

async function assertStablePv(page, game) {
  // Opening Analysis focuses its region and scrolls in the next animation frame.
  // Sample the pending slots after that intentional scroll, before any engine data.
  await page.waitForFunction(() => document.activeElement?.matches('[data-postgame-mobile-analysis]'));
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const panel = page.locator('[data-postgame-mobile-analysis] .analysis-engine-content');
  const slots = panel.locator('[data-engine-slot]');
  assert.equal(await slots.count(),3,'Three PV slots before any synthetic result');
  const boxes = () => Promise.all([panel.boundingBox(), ...[0,1,2].map(i=>slots.nth(i).boundingBox())]);
  const pending = await boxes();
  assert.ok(pending.every(Boolean),'All pending slots are laid out');
  const badges = slots.locator('.analysis-engine-score');
  assert.deepEqual(await badges.allTextContents(),['—','—','—'],'Each PV slot starts in the pending state');
  const assertBadgeSizes = async () => {
    for (const badge of await badges.all()) {
      const rect = await badge.boundingBox();
      assert.ok(rect && rect.width <= 54 && rect.height <= 26,`Compact PV score badge: ${JSON.stringify(rect)}`);
    }
  };
  await assertBadgeSizes();
  for (const [depth,length] of [[8,2],[18,24],[24,3]]) {
    const updates = Array.from({length:3},(_,index) => {
      const position = new Chess(game.fen()), pv=[];
      for(let ply=0;ply<length;ply++) {
        const legal=position.moves({verbose:true}).sort((a,b)=>b.san.length-a.san.length);
        if (!legal.length) break;
        const move=legal[index % legal.length];
        pv.push(move.from+move.to+(move.promotion||''));
        position.move(move);
      }
      assert.equal(pv.length,length,'Fixture really supplies the required short/long PV');
      return `info depth ${depth} multipv ${index+1} score cp ${index===0 ? 25 : index===1 ? -30 : 0} pv ${pv.join(' ')}`;
    });
    await page.evaluate(lines=>lines.forEach(line=>window.__engineReply(line)),updates);
    await page.waitForFunction(depth=>document.querySelector('[data-postgame-mobile-analysis] .analysis-stockfish-depth')
      ?.textContent?.trim().endsWith(' '+depth),depth);
    assert.deepEqual(await badges.allTextContents(),['+0.25','-0.30','0.00'],'All three UCI lines reached the UI');
    assert.equal(await slots.count(),3,'PV slots neither collapse nor multiply during search');
    await assertBadgeSizes();
    assert.notEqual(await badges.first().evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)','Positive evaluation stays subdued');
    const actual = await boxes();
    for(let i=0;i<pending.length;i++) {
      assert.ok(actual[i],`PV block ${i} must stay visible at depth ${depth}`);
      for (const dimension of ['x','y','width','height']) {
        const delta=Math.abs(actual[i][dimension]-pending[i][dimension]);
        assert.ok(delta<=1,`PV block ${i} ${dimension} moved by ${delta}px at depth ${depth}`);
      }
    }
  }
}

async function fixture(browser, base, size, lang, color) {
  const page = await browser.newPage({ viewport:{width:size[0],height:size[1]}, reducedMotion:'reduce', ...(size[0]<768?{isMobile:true,hasTouch:true}:{}) });
  const errors = [];
  const commands = [];
  page.on('pageerror', e=>errors.push(e.message));
  let send, resync;
  const game = new Chess();
  const snapshots = () => ({
    roomId, fen:game.fen(), initialFen:new Chess().fen(), history:game.history(), color,
    playerIds:{w:users.w.id,b:users.b.id}, whiteTime:53, blackTime:51, status:'active',
  });
  await page.addInitScript(({lang,u})=>{
    window.__resultScrolls = [];
    const scrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (options) {
      if (this.matches('[data-live-result]')) window.__resultScrolls.push(options);
      return scrollIntoView.call(this, options);
    };
    localStorage.setItem('app-language',lang);
    localStorage.setItem('chess_confirmMobileMoves','true');
    localStorage.setItem('sb-fixture-auth-token',JSON.stringify({access_token:'fixture',refresh_token:'fixture',
      expires_at:Math.floor(Date.now()/1000)+3600,user:{id:u.id,user_metadata:{username:u.username}}}));
    window.__uci=[];
    window.Worker=class {
      onmessage;
      postMessage(message) {
        window.__uci.push(message);
        if (message==='uci' || message==='isready') queueMicrotask(()=>this.onmessage?.({data:message==='uci'?'uciok':'readyok'}));
        if (message==='stop') queueMicrotask(()=>this.onmessage?.({data:'bestmove a2a3'}));
      }
      terminate() {}
      constructor(){ window.__engineReply = data => this.onmessage?.({data}); }
    };
  },{lang,u:users[color]});
  await page.routeWebSocket('**/*',ws=>ws.close());
  await page.routeWebSocket(socketPattern,ws=>{
    send=(name,data)=>ws.send('42'+JSON.stringify([name,data]));
    ws.onMessage(message=>{
      if(message.startsWith('40'))ws.send('40'+JSON.stringify({sid:'live-fixture'}));
      if(!message.startsWith('42'))return;
      const [name,data]=JSON.parse(message.slice(2)); commands.push([name,data]);
      if(name==='reconnect_game')resync=()=>send('reconnect_success',snapshots());
    });
    ws.send('0'+JSON.stringify({sid:'live-engine',upgrades:[],pingInterval:25000,pingTimeout:20000,maxPayload:1000000}));
  });
  await page.route('**/*', route=>{
    const url=new URL(route.request().url());
    if(url.hostname==='fixture.supabase.co')return route.fulfill({json:url.searchParams.has('id') && url.searchParams.get('id').startsWith('eq.') ? users[color] : Object.values(users),headers:{'access-control-allow-origin':'*'}});
    return url.origin===new URL(base).origin ? route.continue() : route.abort();
  });
  page.setDefaultTimeout(7000);
  await page.goto(base+`play?roomId=${roomId}&color=${color}`,{waitUntil:'domcontentloaded'});
  await page.locator('[data-live-game-layout]').waitFor();
  await page.waitForFunction(()=>!!document.querySelector('[data-live-moves]'));
  return {
    page, errors, commands, game,
    async start(){
      for(let i=0;i<80 && !resync;i++)await page.waitForTimeout(25);
      assert.ok(resync,'real client requested a snapshot');
      resync();
      await page.getByText(users[color==='w'?'b':'w'].username,{exact:true}).waitFor();
    },
    play(){
      for(const san of moves)game.move(san);
      send('update_board',snapshots());
    },
    send(name,data){send(name,{roomId,...data});},
    snapshot:snapshots,
  };
}

async function activeGeometry(page, color, size, lang, state) {
  const [width,height]=size;
  const geometry=await page.evaluate(selectors=>{
    const box=s=>{const el=document.querySelector(s), r=el?.getBoundingClientRect();return r&&{x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height};};
    const board=box('.live-game-chessboard > .aspect-square');
    const children=selectors.map(box);
    const viewport=box('[data-route-scroll]');
    const coordinates=[...document.querySelectorAll('[data-live-coordinate]')].map(e=>{
      const a=e.getBoundingClientRect(), b=e.closest('[data-square]').getBoundingClientRect();
      return a.left>=b.left-.5&&a.right<=b.right+.5&&a.top>=b.top-.5&&a.bottom<=b.bottom+.5;
    });
    return {board,children,coordinates,viewport,
      free:[children[0].y-viewport.y,viewport.bottom-children[4].bottom],
      clocks:[...document.querySelectorAll('.live-player-clock')].map(e=>parseFloat(getComputedStyle(e).fontSize)),
      scroll:[document.documentElement.scrollHeight,document.querySelector('[data-route-scroll]').scrollHeight,document.querySelector('[data-route-scroll]').clientHeight],
      names:[...document.querySelectorAll('.live-player-name')].map(e=>[parseFloat(getComputedStyle(e).fontSize),getComputedStyle(e).fontStyle,+getComputedStyle(e).fontWeight]),
      targets:[...document.querySelectorAll('[data-live-game-navigation] button')].map(e=>[e.offsetWidth,e.offsetHeight]),
      docks:document.querySelectorAll('[data-mobile-app-nav]').length};
  },liveGeometrySelectors);
  const {board,children,coordinates,scroll,names,targets,docks,free,clocks}=geometry;
  assert.ok(board.y>=0&&board.bottom<=height+1&&board.x>=0&&board.right<=width+1,JSON.stringify(geometry));
  assert.ok(Math.abs(board.width-board.height)<1);
  assert.equal(coordinates.length,16);assert.ok(coordinates.every(Boolean));
  if(width<768){
    assert.equal(docks,0); assert.ok(scroll[0]<=height+1&&scroll[1]<=scroll[2]+1,JSON.stringify(geometry));
    for(let i=1;i<children.length;i++)assert.ok(children[i-1].bottom<=children[i].y+.5,JSON.stringify(geometry));
    if(width===390) assert.ok(board.width>=width*.92);
  } else if (width>=1024) {
    for(const i of [0,1,3,4]) assert.ok(board.right<=children[i].x,JSON.stringify(geometry));
    for(const [i,j] of [[0,1],[1,3],[3,4]]) assert.ok(children[i].bottom<=children[j].y+.5,JSON.stringify(geometry));
  }
  // The route container is the scrolling element, not just documentElement.
  assert.ok(scroll[0]<=height+1 && scroll[1]<=scroll[2]+1,JSON.stringify(geometry));
  assert.equal(docks,0,'The bottom nav must not be mounted before or during a live game');
  assert.ok(children.every(r=>r.y>=0&&r.bottom<=height+1&&r.x>=0&&r.right<=width+1),JSON.stringify(geometry));
  if (width<1024) {
    for(let i=1;i<children.length;i++) assert.ok(children[i-1].bottom<=children[i].y+.5,JSON.stringify(geometry));
    assert.ok(free.every(px=>px>=0) && Math.abs(free[0]-free[1])<=8,`Uneven ${state} space at ${width}x${height}: ${free}`);
    assert.ok([children[0],children[3]].every(r=>r.height>=64),'Players have at least 64px height');
    assert.ok(clocks.length===2&&clocks.every(px=>px>=26),'Both clocks need at least 26px type');
    const beforeWidth=baselineBoardWidths.get(size.join('x'));
    if (state==='active' && beforeWidth!==undefined) {
      assert.ok(board.width>=width*.95,`Board must fill 95% of ${width}px, got ${board.width}px`);
      assert.ok(board.width>=beforeWidth,`Board shrank from ${beforeWidth}px to ${board.width}px`);
    }
  }
  for(const [w,h] of targets)assert.ok(w>=40&&h>=40);
  for(const [px,style,weight] of names)assert.ok(px>=16&&style==='normal'&&weight>=600);
  const a=await square(page,color==='w'?'a8':'h1').boundingBox();
  assert.ok(Math.abs(a.x-board.x)<2&&Math.abs(a.y-board.y)<2,'Orientation is correct');
  assert.equal(await page.locator('[data-postgame-mobile-analysis]').count(),0);
  const clockStyles = await page.locator('.live-player-clock').evaluateAll(clocks => clocks.map(clock => {
    const {fontFamily,fontVariantNumeric,fontFeatureSettings} = getComputedStyle(clock);
    return {fontFamily,fontVariantNumeric,fontFeatureSettings};
  }));
  assert.equal(clockStyles.length,2);
  for (const style of clockStyles) {
    assert.match(style.fontVariantNumeric,/\btabular-nums\b/);
    assert.equal(style.fontFeatureSettings,'"tnum"');
    assert.match(style.fontFamily,/\bsans-serif\b/);
    assert.doesNotMatch(style.fontFamily,/mono/i);
  }
  await assertLocale(page,lang);
  return geometry;
}

async function assertLocale(page,lang) {
  if(lang==='en')return;
  const visible=await page.locator('[data-live-game-layout]').evaluate(root=>{
    const names=[...root.querySelectorAll('[aria-label],button[title]')].filter(e=>e.getClientRects().length)
      .flatMap(e=>[e.getAttribute('aria-label'),e.getAttribute('title')]).filter(Boolean);
    return [...root.innerText.split('\n').map(s=>s.trim()),...names];
  });
  const norms = new Set(visible.map(s=>s.toLowerCase()));
  for(const [key,record] of Object.entries(translations)){
    if(!/^(game\.(live|result|tabs|navigation|analysis|draw|resign)(\.|$)|profile\.(unrated|role\.player)$)/.test(key))continue;
    if(record.en.toLowerCase()===record[lang].toLowerCase() || record.en.includes('{'))continue;
    assert.ok(!norms.has(record.en.toLowerCase()),`${lang}: untranslated ${key}`);
  }
  assert.ok(!visible.includes('ANALYSİS'));
}

export async function verifyGameResult(browser,base,{captureDir=process.env.LIVE_GAME_CAPTURE}={}) {
  if(captureDir)await mkdir(captureDir,{recursive:true});
  for(const [size,lang] of cases){
    const t = key=>translations[key][lang];
    const shot=async(page,state)=>{if(captureDir)await page.screenshot({path:`${captureDir}/${lang}-${size.join('x')}-${state}.png`,animations:'disabled'});};
    for(const color of ['w','b']){
      const f=await fixture(browser,base,size,lang,color);
      const {page,commands}=f;
      try{
        const pre=await activeGeometry(page,color,size,lang,'pregame');
        if(color==='w')await shot(page,'pregame');
        await f.start();
        // Preserve the live-clock regression independently of the result display:
        // the side to move counts down, and the other player's clock does not.
        if (lang === 'ru' && size[0] === 390) {
          const white = color === 'w' ? 'self' : 'opponent';
          const black = color === 'b' ? 'self' : 'opponent';
          const assertCountdown = async (moving, waiting) => {
            const before = await page.locator(clockSelector(moving)).innerText();
            const stopped = await page.locator(clockSelector(waiting)).innerText();
            await page.waitForFunction(({ selector, before }) => {
              const clock = document.querySelector(selector);
              return clock?.getAttribute('data-clock-active') === 'true' && clock.textContent.trim() !== before;
            }, { selector: clockSelector(moving), before });
            assert.equal(await page.locator(clockSelector(waiting)).innerText(), stopped);
          };
          assert.equal(await page.locator(clockSelector(white)).innerText(), '0:53');
          assert.equal(await page.locator(clockSelector(black)).innerText(), '0:51');
          await assertCountdown(white, black);
          f.game.move('e4');
          f.send('update_board', f.snapshot());
          await page.locator('[data-piece-square=e4]').waitFor();
          await assertCountdown(black, white);
          f.game.undo();
        }
        f.play();
        await page.locator('[data-live-moves]').getByText('Be7',{exact:false}).waitFor();
        const active=await activeGeometry(page,color,size,lang,'active');
        if (lang==='ru' && size[0]<768) {
          console.info('live-layout-metrics',JSON.stringify({viewport:size.join('x'),side:color,board:active.board.width,
            above:active.free[0],below:active.free[1]}));
        }
        assert.deepEqual(active.board,pre.board,'board does not jump after the first move');
        assert.equal(await page.locator('.live-player-flag').count(),2);
        assert.ok(!(await page.evaluate(()=>window.__uci)).some(cmd=>cmd.startsWith('go ')));
        await shot(page,color==='w'?'active-white':'active-black');

        const nav=page.locator('[data-live-game-navigation]');
        await nav.getByRole('button',{name:t('game.navigation.first'),exact:true}).click();
        await page.locator('[data-piece-square=e2]').waitFor();
        await nav.getByRole('button',{name:t('game.navigation.last'),exact:true}).click();
        await page.locator('[data-piece-square=e4]').waitFor();
        await nav.getByRole('button',{name:t('game.draw'),exact:true}).click();
        await page.waitForFunction(()=>!!document.querySelector('.live-notice'));
        assert.ok(commands.some(([name])=>name==='draw_offer'));
        page.once('dialog',d=>d.dismiss());
        await nav.getByRole('button',{name:t('game.resign'),exact:true}).click();
        assert.ok(!commands.some(([name])=>name==='resign_game'));
        if(color==='w'){
          page.once('dialog',d=>d.accept());
          await nav.getByRole('button',{name:t('game.resign'),exact:true}).click();
          await f.page.waitForTimeout(100);
          assert.ok(commands.some(([name])=>name==='resign_game'));
        }

        const reason=color==='w'?'resignation':'timeout';
        if (reason==='timeout') {
          const whiteRow = color==='w' ? 'self' : 'opponent';
          assert.notEqual(await page.locator(clockSelector(whiteRow)).innerText(),'0:00');
          await page.evaluate(row=>{
            const obs=new MutationObserver(()=>{
              if(!document.querySelector('[data-live-result]'))return;
              window.__clockAtResult=document.querySelector(`[data-live-game-player="${row}"] .live-player-clock`)?.textContent?.trim();
              obs.disconnect();
            });
            obs.observe(document.body,{subtree:true,childList:true,characterData:true});
          },whiteRow);
        }
        const checkResultScroll = size[0] < 768;
        const focusBefore = await page.evaluateHandle(() => document.activeElement);
        const beforeResult = await geometrySnapshot(page);
        f.send('game_over',{reason,endedBy:'w',winnerColor:'b'}); // Main's existing result event carries no clocks.
        const expected=t(color==='w'?'game.result.resignation.self':'game.result.timeout.opponent');
        const result=page.locator(resultSelector);
        await result.getByRole('heading',{name:expected,exact:true}).waitFor();
        if (checkResultScroll) {
          await page.waitForFunction(() => window.__resultScrolls.length > 0);
          assert.deepEqual(await page.evaluate(() => window.__resultScrolls),[{block:'nearest',behavior:'instant'}]);
          assert.equal(await focusBefore.evaluate(el => !el.isConnected || el === document.activeElement),true,
            'Result auto-scroll does not move focus from a control that stays mounted');
          assert.equal(await result.evaluate(el => el.contains(document.activeElement)),false,'Result did not receive focus');
          await assertResultAboveDock(page);
        }
        await assertResultGeometry(page,beforeResult,size);
        if (lang === 'ru' && size[0] === 360 && size[1] === 640) {
          const geometry = await geometrySnapshot(page);
          console.info('short-result-board',reason,JSON.stringify(geometry.blocks[2]));
        }
        if (lang==='tr' || lang==='ua') {
          const outcomeKey=color==='w'?'game.result.resignation.self':'game.result.timeout.opponent';
          assert.notEqual(expected,translations[outcomeKey].en);
          for (const key of ['game.result.newGame','game.tabs.analysis']) {
            assert.notEqual(t(key),translations[key].en,`${lang}: ${key} must not fall back to English`);
            assert.equal(await result.getByRole('button',{name:t(key),exact:true}).count(),1);
            assert.equal(await result.getByRole('button',{name:translations[key].en,exact:true}).count(),0);
          }
        }
        if (size[0] === 1440 && size[1] === 900) {
          const actions = await nav.boundingBox();
          const panel = await page.locator('[data-postgame-mobile-analysis]').boundingBox();
          assert.ok(actions && panel,'Desktop actions and analysis are both laid out');
          const gap = panel.y - actions.y - actions.height;
          assert.ok(gap >= 0 && gap <= 16,`Desktop analysis gap must be 0–16px: ${gap}px`);
          if (lang === 'ru') console.info('desktop-result-gap',reason,gap);
        }
        await assertLocale(page,lang);
        if (reason==='timeout') {
          assert.equal(await page.evaluate(()=>window.__clockAtResult),'0:00');
          assert.equal(await page.locator(clockSelector('opponent')).innerText(),'0:00');
        }
        await shot(page,reason);
        if (checkResultScroll) {
          // A second result payload updates a clock and re-renders the view;
          // it must leave the reader at the same scroll offset.
          const scroll = await assertResultAboveDock(page);
          const blackClock = page.locator(clockSelector(color === 'b' ? 'self' : 'opponent'));
          assert.notEqual(await blackClock.innerText(),'0:17');
          f.send('game_over',{reason,endedBy:'w',winnerColor:'b',blackTime:17});
          await page.waitForFunction(selector => document.querySelector(selector)?.textContent === '0:17',
            clockSelector(color === 'b' ? 'self' : 'opponent'));
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          assert.equal(await assertResultAboveDock(page),scroll,'Clock refresh does not scroll again');
          assert.equal(await page.evaluate(() => window.__resultScrolls.length),1,'Result requested one scroll only');
        }
        if (['360x780','390x844','412x915','412x780'].includes(size.join('x'))) {
          await assertDockBeforeAndAfterScroll(page);
        }
        assert.equal(await page.getByRole('dialog').count(),0,'result never overlays the board');
        await result.getByRole('button',{name:t('game.tabs.analysis'),exact:true}).click();
        await page.locator('[data-postgame-analysis]').waitFor();
        if (size[0]<768) {
          await page.waitForFunction(()=>{
            const panel=document.querySelector('[data-postgame-mobile-analysis]')?.getBoundingClientRect();
            const dock=document.querySelector('[data-mobile-app-nav]')?.getBoundingClientRect();
            return panel && dock && panel.top>=-1 && panel.bottom<=dock.top+1;
          });
        }
        await page.waitForFunction(()=>window.__uci.some(cmd=>cmd.startsWith('position fen ')));
        assert.ok((await page.evaluate(()=>window.__uci)).includes('position fen '+f.game.fen()));
        if (size[0]>=768) await assertStablePv(page,f.game);
        assert.ok(await page.locator('[data-piece-square=e4]').count());
        await nav.getByRole('button',{name:t('game.navigation.first'),exact:true}).click();
        await page.locator('[data-piece-square=e2]').waitFor();
        const play = async (from,to)=>{
          for (const pos of [from,to]) {
            const cell = square(page,pos);
            await cell.scrollIntoViewIfNeeded();
            const r = await cell.boundingBox();
            assert.ok(r);
            await page.mouse.click(r.x + r.width/2,r.y + r.height/2);
          }
        };
        await play('e2','e5');
        assert.equal(await page.locator('[data-piece-square=e5]').count(),0,'invalid analysis move rejected');
        await play('e2','e4');
        await page.locator('[data-piece-square=e4]').waitFor();
        await play('c7','c5');
        await page.locator('[data-piece-square=c5]').waitFor();
        const local = new Chess(); local.move('e4'); local.move('c5');
        await page.waitForFunction(fen=>window.__uci.includes('position fen '+fen),local.fen());
        f.send('update_board', f.snapshot()); // A late packet cannot overwrite local analysis.
        await page.waitForTimeout(70);
        assert.equal(await page.locator('[data-piece-square=c5]').count(),1);
        assert.equal(commands.filter(([name])=>name==='make_move').length,0);
        assert.ok(await page.locator('[data-mobile-app-nav]').count(),'Dock is restored after the game');
        assert.equal(await page.locator('[data-testid="multiverse-play"]').count(),0);
        assert.deepEqual(f.errors,[]);
        await result.getByRole('button',{name:t('game.result.newGame'),exact:true}).click();
        await page.waitForURL(u=>u.pathname==='/play'&&!u.searchParams.has('roomId'));
        await page.locator('[data-mobile-app-nav]').waitFor({state:'attached'});
      }finally{await page.close();}
    }
  }
}
