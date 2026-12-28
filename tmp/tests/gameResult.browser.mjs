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
  await playerRowGeometry(page);
  // Centering intentionally ends on game_over; in the stacked layout only the
  // vertical position may change. The desktop geometry must stay unchanged.
  const dimensions = width < 1024 ? ['x','width','height'] : ['x','y','width','height'];
  // Owner, 27.12.2026: on a phone both players and the whole result are seen together after the game,
  // so there the board may give up a little of its size; it stays centred and never falls under 280px.
  if (width<768) {
    const [was,now]=[before.blocks[2],after.blocks[2]];
    assert.ok(now.width<=was.width+1&&now.width>=Math.min(was.width-1,280),`${width}x${height}: board ${was.width} -> ${now.width}`);
    assert.ok(Math.abs(now.x+now.width/2-was.x-was.width/2)<=1,`${width}x${height}: the board stays centred`);
  }
  for (const index of width<768?[0,3]:[0,2,3]) {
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

async function fixture(browser, base, size, lang, color, initial = {}, fixtureUsers = users) {
  const page = await browser.newPage({ viewport:{width:size[0],height:size[1]}, reducedMotion:'reduce', ...(size[0]<768?{isMobile:true,hasTouch:true}:{}) });
  const errors = [];
  const commands = [];
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', e=>errors.push(e.message));
  let send, resync, drop;
  const game = new Chess();
  const snapshots = () => ({
    roomId, fen:game.fen(), initialFen:new Chess().fen(), history:game.history(), color,
    playerIds:{w:fixtureUsers.w.id,b:fixtureUsers.b.id}, whiteTime:53, blackTime:51, status:'active', ...initial,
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
  },{lang,u:fixtureUsers[color]});
  await page.routeWebSocket('**/*',ws=>ws.close());
  await page.routeWebSocket(socketPattern,ws=>{
    send=(name,data)=>ws.send('42'+JSON.stringify([name,data]));
    drop=()=>{resync=undefined;return ws.close();};
    ws.onMessage(message=>{
      if(message.startsWith('40'))ws.send('40'+JSON.stringify({sid:'live-fixture'}));
      if(!message.startsWith('42'))return;
      const [name,data]=JSON.parse(message.slice(2)); commands.push([name,data]);
      if(name==='reconnect_game'){
        resync=()=>send('reconnect_success',snapshots());
        if (initial.status === 'ended') resync();
      }
    });
    ws.send('0'+JSON.stringify({sid:'live-engine',upgrades:[],pingInterval:25000,pingTimeout:20000,maxPayload:1000000}));
  });
  await page.route('**/*', route=>{
    const url=new URL(route.request().url());
    if(url.hostname==='fixture.supabase.co')return route.fulfill({json:url.searchParams.has('id') && url.searchParams.get('id').startsWith('eq.') ? fixtureUsers[color] : Object.values(fixtureUsers),headers:{'access-control-allow-origin':'*'}});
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
      await page.getByText(fixtureUsers[color==='w'?'b':'w'].username,{exact:true}).waitFor();
    },
    play(){
      for(const san of moves)game.move(san);
      send('update_board',snapshots());
    },
    async reconnect(whileOffline){
      await drop();
      await whileOffline();
      for(let i=0;i<200 && !resync;i++)await page.waitForTimeout(25);
      assert.ok(resync,'the client asks for the game again after a lost connection');
      resync();
    },
    send(name,data){send(name,{roomId,...data});},
    snapshot:snapshots,
  };
}

export async function verifyActiveClockMilliseconds(browser, base) {
  const cases = [
    { color: 'w', moves: ['e4'] }, // White is stationary with Black to move.
    { color: 'b', moves: [] },     // Black is stationary with White to move.
  ];
  const actual = {};
  const pages = [];
  try {
    for (const { color, moves } of cases) {
      const f = await fixture(browser, base, [390, 844], 'ru', color, {
        whiteTime: 51, blackTime: 51, whiteTimeMs: 8_700, blackTimeMs: 8_700,
      });
      pages.push(f.page);
      for (const san of moves) f.game.move(san);
      await f.start();
      const clock = f.page.locator('[data-live-game-player="self"] .live-player-clock');
      // Wait for this snapshot to paint, including the legacy value on a regression.
      const clockHandle = await clock.elementHandle();
      await f.page.waitForFunction(el => ['0:08.7', '0:51'].includes(el.textContent.trim()), clockHandle);
      assert.equal(await f.page.locator(resultSelector).count(), 0, 'Game is still active');
      actual[color] = (await clock.innerText()).trim();
    }
    assert.deepEqual(actual, { w: '0:08.7', b: '0:08.7' },
      'LiveGameView must render server milliseconds instead of legacy seconds for both player colors');
  } finally {
    await Promise.all(pages.map(page => page.close()));
  }
}

// Verify actual content clearance, not merely the player-card outer rectangles.
async function playerRowGeometry(page) {
  const rows = await page.locator('[data-live-game-player]').evaluateAll(elements => elements.map(row => {
    const rect = el => {
      const {x,y,width,height,right,bottom}=el.getBoundingClientRect();
      return {x,y,width,height,right,bottom};
    };
    const avatar = row.querySelector('.live-player-avatar');
    const info = row.querySelector('.live-player-info');
    const name = row.querySelector('.live-player-name');
    const flag = row.querySelector('.live-player-flag');
    const clock = row.querySelector('.live-player-clock');
    const rating = row.querySelector('.live-player-rating');
    const text = document.createRange(); text.selectNodeContents(clock);
    const contrast = (fg,bg) => {
      const luminance = value => {
        const rgb = value.match(/[\d.]+/g).slice(0,3).map(Number).map(v => {
          v/=255; return v<=.04045 ? v/12.92 : ((v+.055)/1.055)**2.4;
        });
        return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
      };
      const [a,b]=[luminance(fg),luminance(bg)].sort((a,b)=>a-b);
      return (b+.05)/(a+.05);
    };
    const bg=getComputedStyle(row).backgroundColor, clockStyle=getComputedStyle(clock);
    return {side:row.dataset.liveGamePlayer, row:rect(row), avatar:rect(avatar), info:rect(info), name:rect(name),
      flag:flag&&rect(flag), clock:rect(clock), clockText:rect(text), rating:rect(rating),
      title:name.title, nameText:name.textContent, nameOverflow:name.scrollWidth>name.clientWidth+1,
      ellipsis:getComputedStyle(name).textOverflow,
      contrast:[contrast(getComputedStyle(name).color,bg), contrast(getComputedStyle(rating).color,bg),
        contrast(clockStyle.color,clockStyle.backgroundColor)]};
  }));
  assert.equal(rows.length,2,'Both player cards are laid out');
  const contained = (parent, child, inset = 0) => child.x >= parent.x + inset - .5 && child.right <= parent.right - inset + .5
      && child.y >= parent.y + inset - .5 && child.bottom <= parent.bottom - inset + .5;
  for(const row of rows) {
    for (const block of ['avatar','info','clock']) {
      assert.ok(contained(row.row,row[block],4), `Player card needs padding: ${block} ${JSON.stringify(row)}`);
    }
    assert.ok(row.avatar.right+6 <= row.info.x+.5 && row.info.right+6 <= row.clock.x+.5,
      `Avatar, player info and clock must not overlap: ${JSON.stringify(row)}`);
    assert.ok(contained(row.info,row.name) && contained(row.info,row.rating), JSON.stringify(row));
    assert.ok(row.name.width >= 24 && row.rating.width >= 24, `Player identification is squeezed: ${JSON.stringify(row)}`);
    if(row.flag) assert.ok(contained(row.info,row.flag) && row.name.right+4<=row.flag.x+.5,JSON.stringify(row));
    assert.ok(contained(row.clock,row.clockText,1), `Clock digits are clipped: ${JSON.stringify(row)}`);
    assert.ok(row.contrast.every(x=>x>=4.5), `Player name/rating/clock contrast: ${JSON.stringify(row)}`);
    assert.equal(row.title,row.nameText,'Full player name remains available as a title');
    if(row.nameOverflow) assert.equal(row.ellipsis,'ellipsis');
  }
  return rows;
}

// Synthetic players with long names exercise the clock transition that otherwise
// risks resizing their identity column just as the countdown reaches 10 seconds.
export async function verifyLivePlayerRows(browser,base) {
  const longUsers = {
    w:{...users.w,username:'Александра-Шахматистка-Международная'},
    b:{...users.b,username:'Maximilian-Schachspieler-Deutschland'},
  };
  for(const size of [[360,640],[390,844],[1024,600],[1440,900]]) {
    const color='b'; // black stationary while white counts down
    const f=await fixture(browser,base,size,'ru',color,{whiteTime:60,blackTime:60,whiteTimeMs:60_000,blackTimeMs:60_000},longUsers);
    const {page}=f;
    try {
      await f.start();
      const clock=page.locator(clockSelector('self'));
      await page.waitForFunction(()=>document.querySelector('[data-live-game-player="self"] .live-player-clock')?.textContent.trim()==='1:00');
      await page.evaluate(()=>document.fonts.ready);
      const before=await playerRowGeometry(page);
      const startBoard=await geometrySnapshot(page);
      const compact = rows => rows.map(({side,row,avatar,info,clock,clockText})=>({side,row,avatar,info,clock,clockText}));
      const assertRowsStable = (after, label) => {
        for(const row of after) assert.ok(Object.values(longUsers).some(u=>u.username===row.title), 'Full synthetic name is retained');
        for(let i=0;i<before.length;i++) for(const key of ['row','avatar','info','clock']) {
          for(const dim of ['x','y','width','height']) assert.ok(Math.abs(before[i][key][dim]-after[i][key][dim])<=1,
            `${size.join('x')}: ${before[i].side} ${key}.${dim} moved after ${label} (${before[i][key][dim]} -> ${after[i][key][dim]})`);
        }
      };
      // 30+0 is an allowed time control; the stationary clock stays exact.
      f.send('update_board',{...f.snapshot(),whiteTime:1800,blackTime:1800,whiteTimeMs:1_800_000,blackTimeMs:1_800_000});
      await page.waitForFunction(()=>document.querySelector('[data-live-game-player="self"] .live-player-clock')?.textContent.trim()==='30:00');
      const longTime=await playerRowGeometry(page);
      assertRowsStable(longTime,'30:00');
      f.send('update_board',{...f.snapshot(),whiteTime:9,blackTime:9,whiteTimeMs:8_700,blackTimeMs:8_700});
      await page.waitForFunction(()=>document.querySelector('[data-live-game-player="self"] .live-player-clock')?.textContent.trim()==='0:08.7');
      const after=await playerRowGeometry(page);
      assert.equal(await clock.innerText(),'0:08.7');
      console.info('live-player-clearance',size.join('x'),JSON.stringify({before:compact(before),longTime:compact(longTime),after:compact(after)}));
      assertRowsStable(after,'entering tenths');
      // A late font load must not resize the identity column at the widest clock text.
      for (const family of ['system-ui','Arial']) {
        const style=await page.addStyleTag({content:`.live-player-clock{font-family:${family},sans-serif!important}`});
        try { assertRowsStable(await playerRowGeometry(page),`clock font fallback: ${family}`); }
        finally { await style.evaluate(el=>el.remove()); }
      }
      assert.deepEqual((await geometrySnapshot(page)).blocks[2],startBoard.blocks[2],'The board must stay stable when tenths appear');
      f.send('game_over',{reason:'timeout',endedBy:'w',winnerColor:'b',whiteTimeMs:0,blackTimeMs:8_100});
      await page.locator(resultSelector).waitFor();
      assert.equal(await page.locator(clockSelector('opponent')).innerText(),'0:00');
      assert.equal(await clock.innerText(),'0:08.1');
      // Deliberately allow an active tenths clock to have advanced had it not stopped.
      await page.waitForTimeout(300);
      assert.equal(await page.locator(clockSelector('opponent')).innerText(),'0:00');
      assert.equal(await clock.innerText(),'0:08.1');
      const terminal=await playerRowGeometry(page);
      for(let i=0;i<before.length;i++) {
        assert.ok(Math.abs(terminal[i].clock.width-before[i].clock.width)<=1,'Result does not resize the clocks');
        assert.ok(Math.abs(terminal[i].info.width-before[i].info.width)<=1,'Result does not resize player identification');
      }
      assert.deepEqual(f.errors,[]);
    } finally {await page.close();}
  }
}

async function activeGeometry(page, color, size, lang, state) {
  const [width,height]=size;
  const geometry=await page.evaluate(selectors=>{
    const box=s=>{const el=document.querySelector(s), r=el?.getBoundingClientRect();return r&&{x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height};};
    const board=box('.live-game-chessboard > .aspect-square');
    // The computer shows the score sheet in place of the line of moves.
    const children=selectors.map(selector=>{const found=box(selector);return selector==='[data-live-moves]'&&!found?.width?box('[data-live-score-sheet]'):found;});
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
    for(const [i,j] of [[0,1],[1,4],[4,3]]) assert.ok(children[i].bottom<=children[j].y+.5,JSON.stringify(geometry));
    // Names stand at the edges of the board where their pieces stand.
    assert.ok(Math.abs(children[0].y-board.y)<=4&&Math.abs(children[3].bottom-board.bottom)<=4,JSON.stringify(geometry));
  }
  // The route container is the scrolling element, not just documentElement.
  assert.ok(scroll[0]<=height+1 && scroll[1]<=scroll[2]+1,JSON.stringify(geometry));
  assert.equal(docks,0,'The bottom nav must not be mounted before or during a live game');
  assert.ok(children.every(r=>r.y>=0&&r.bottom<=height+1&&r.x>=0&&r.right<=width+1),JSON.stringify(geometry));
  if (width<1024) {
    for(let i=1;i<children.length;i++) assert.ok(children[i-1].bottom<=children[i].y+.5,JSON.stringify(geometry));
    // Owner, 28.12.2026: on a phone the rows stand a little above the middle (8px), never below it.
    const lift=free[1]-free[0];
    assert.ok(free.every(px=>px>=0) && (width<768 ? lift>=-8&&lift<=19 : Math.abs(lift)<=8),`Uneven ${state} space at ${width}x${height}: ${free}`);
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
  await playerRowGeometry(page);
  assert.deepEqual(await page.locator('.live-player > .live-player-king').evaluateAll(kings=>kings.map(king=>king.dataset.king)),color==='w'?['b','w']:['w','b'],'Each name shows the king of its side');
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

export async function verifyGameResult(browser,base,{captureDir=process.env.LIVE_GAME_CAPTURE,timeoutMatrix=false,clockV2=false}={}) {
  await verifyClockAndReplay(browser,base,timeoutMatrix,clockV2,captureDir);
  if (timeoutMatrix) return;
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
        await page.locator(size[0]<1024?'[data-live-moves]':'[data-live-score-sheet]').getByText('Be7',{exact:false}).waitFor();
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
        // A draw offer must not move or resize the board, and its answer stays inside the screen.
        const boardStays=async kind=>{
          const box=await page.locator('.live-game-chessboard > .aspect-square').boundingBox();
          for(const key of ['x','y','width'])assert.ok(Math.abs(box[key]-active.board[key])<=(size[1]>=700?2:18),`${lang} ${size} ${kind}: board ${key} moved ${active.board[key]} -> ${box[key]}`);
        };
        await boardStays('offered');
        f.send('draw_offer_received',{offeredBy:color==='w'?'b':'w'});
        await page.locator('.live-draw-response').waitFor();
        await boardStays('received');
        const answer=await page.locator('.live-draw-response').evaluate(el=>[el,...el.children].map(e=>{const r=e.getBoundingClientRect();return [r.left,r.right,r.top,r.bottom];}));
        assert.ok(answer.every(([left,right,top,bottom])=>left>=0&&right<=size[0]+1&&top>=0&&bottom<=size[1]+1),`${lang} ${size}: draw answer fits ${JSON.stringify(answer)}`);
        if(color==='w')await shot(page,'draw-received');
        f.send('draw_offer_declined',{});
        await page.locator('.live-draw-response').waitFor({state:'detached'});
        if(lang==='ru'&&size[0]===390){
          // A lost connection is named on screen and disappears once the game is back.
          const lost=page.locator('.live-notice').getByText(t('game.connection.recovering'),{exact:true});
          await f.reconnect(async()=>{await lost.waitFor();await boardStays('offline');});
          await lost.waitFor({state:'detached'});
        }
        page.on('dialog',d=>{errors.push('browser dialog: '+d.message());void d.dismiss();});
        const question=page.getByRole('dialog',{name:t('game.resign.confirm'),exact:true});
        const askToResign=async()=>{await nav.getByRole('button',{name:t('game.resign'),exact:true}).click();await question.waitFor();};
        await askToResign();
        const questionBox=await question.boundingBox();
        assert.ok(questionBox.x>=0&&questionBox.x+questionBox.width<=size[0]&&questionBox.y>=0&&questionBox.y+questionBox.height<=size[1],'Resign question fits the screen');
        assert.ok(await question.getByRole('button',{name:t('game.resign.cancel'),exact:true}).evaluate(el=>el===document.activeElement),'Cancel has the focus, so Enter never resigns');
        await page.waitForTimeout(200);
        await boardStays('resign question');
        await shot(page,'resign-question');
        await page.keyboard.press('Escape');
        await question.waitFor({state:'hidden'});
        await askToResign();
        await question.getByRole('button',{name:t('game.resign.cancel'),exact:true}).click();
        await question.waitFor({state:'hidden'});
        assert.ok(!commands.some(([name])=>name==='resign_game'));
        if(color==='w'){
          await askToResign();
          await question.getByRole('button',{name:t('game.resign'),exact:true}).click();
          await question.waitFor({state:'hidden'});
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
        await assertResultFits(page, result);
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

async function assertResultFits(page, result) {
  const overflow = await result.evaluate(el => {
    const r = el.getBoundingClientRect();
    return r.left < 0 || r.right > innerWidth || el.scrollWidth > el.clientWidth + 1
      || document.documentElement.scrollWidth > innerWidth + 1;
  });
  assert.equal(overflow, false, 'Result overflow');
  assert.equal(await page.getByRole('dialog').count(),0);
  assert.equal(await page.locator('[data-game-result-overlay]').count(),0);
  assert.ok(await page.locator('.live-game-chessboard > .aspect-square').isVisible());
}

// Keep the clock matrix and the Sicilian replay independent of the layout fixtures.
async function verifyClockAndReplay(browser,base,timeoutMatrix,clockV2,captureDir) {
  if (captureDir) await mkdir(captureDir,{recursive:true});
  const languages = ['ru','de','en','az','tr','ua'];
  const sizes = [[1536,864], [1366,768], [1024,600], [768,1024], [390,844], [360,640]];
  const scenarios = languages.flatMap((language,index) =>
    (timeoutMatrix ? [[360,640],[390,844],[430,932]] : [sizes[index]])
      .map(size => ({index,language,size})));
  for (const {index,language,size:[width,height]} of scenarios) {
    const color = timeoutMatrix ? width === 430 ? 'b' : 'w' : index % 2 ? 'b' : 'w';
    const newGame = translations['game.result.newGame'][language];
    const initial = {whiteTime:178,blackTime:177};
    const f = await fixture(browser,base,[width,height],language,color,initial);
    const {page,errors,commands,game,send}=f;
    try {
      for (const san of ['e4','c5','Nf3','d6']) game.move(san);
      const snapshot = f.snapshot();
      await f.start();
      const result = page.locator(resultSelector);
      const noSearch = async () => assert.ok(!(await page.evaluate(() => window.__uci)).some(cmd => cmd.startsWith('go ')), 'No engine searches during a live game');
      const grid = page.locator('.live-game-chessboard > .aspect-square');
      const opponent = page.locator('[data-live-game-player="opponent"]');
      const self = page.locator('[data-live-game-player="self"]');

      const pvBounds = () => page.evaluate(() => [...document.querySelectorAll('.analysis-engine-content,[data-engine-slot]')].map(el=>{
        const r=el.getBoundingClientRect(), parent=el.closest('[data-postgame-mobile-analysis]').getBoundingClientRect();
        return {x:r.x-parent.x,y:r.y-parent.y,width:r.width,height:r.height};
      }));
      const assertSamePvBounds = (before, after) => {
        for (let i=0;i<before.length;i++) for (const dimension of ['x','y','width','height']) assert.ok(Math.abs(before[i][dimension]-after[i][dimension]) < 1,`PV ${i}/${dimension} moved (${before[i][dimension]} -> ${after[i][dimension]})`);
      };
      let stablePvBounds;

      const clock = row => row.locator('.live-player-clock');
      const clockSeconds = async row => (await clock(row).innerText()).split(':').reduce((minutes, seconds) => minutes * 60 + Number(seconds), 0);
      const whiteRow = color === 'w' ? self : opponent;
      const blackRow = color === 'b' ? self : opponent;
      if (timeoutMatrix) {
        const whiteClock = clock(whiteRow), blackClock = clock(blackRow);
        await page.waitForFunction(() => [...document.querySelectorAll('[data-live-game-player] .live-player-clock')]
          .some(clock => clock.textContent.trim() === '2:57'));
        assert.notEqual(await whiteClock.innerText(), '0:00');
        // Observe the first committed frame that contains the result, not a later clock tick.
        await page.evaluate(row => {
          window.__clockAtResult = null;
          const observer = new MutationObserver(() => {
            if (!document.querySelector('[data-live-result]')) return;
            window.__clockAtResult = document.querySelector(`[data-live-game-player="${row}"] .live-player-clock`)?.textContent?.trim();
            observer.disconnect();
          });
          observer.observe(document.body, {subtree:true, childList:true, characterData:true});
        }, color === 'w' ? 'self' : 'opponent');
        await noSearch();
        const before = await geometrySnapshot(page);
        send('game_over', {roomId:snapshot.roomId, reason:'timeout', endedBy:'w',
          whiteTimeMs:0, blackTimeMs:27_875, whiteTime:2, blackTime:28});
        const expected = translations[color === 'w' ? 'game.result.timeout.self' : 'game.result.timeout.opponent'][language];
        await result.getByRole('heading', {name:expected,exact:true}).waitFor();
        await result.getByRole('button', {name:newGame,exact:true}).waitFor();
        assert.equal(await page.evaluate(() => window.__clockAtResult), '0:00');
        assert.equal(await whiteClock.innerText(), '0:00');
        assert.equal(await blackClock.innerText(), clockV2 ? '0:27' : '0:28');

        await page.waitForFunction(()=>window.__resultScrolls.length>0);
        await assertResultFits(page,result);
        await assertResultAboveDock(page);
        await assertResultGeometry(page,before,[width,height]);
        assert.deepEqual(errors, []);
        if (captureDir && clockV2 && width === 390 && ['ru','de','az'].includes(language)) {
          await page.screenshot({path:`${captureDir}/timeout-${language}-390.png`});
        }
        continue;
      }
      if (index < 2) {
        assert.equal(await clockSeconds(whiteRow),178,'White clock belongs to the white player');
        assert.equal(await clockSeconds(blackRow),177,'Black clock belongs to the black player');
        const expectRunning = async (running, stopped) => {
          const beforeRunning = await clockSeconds(running), beforeStopped = await clockSeconds(stopped);
          await page.waitForTimeout(1200);
          assert.ok(await clockSeconds(running) < beforeRunning,'Side to move counts down');
          assert.equal(await clockSeconds(stopped),beforeStopped,'Other side stays stopped');
        };
        await expectRunning(whiteRow, blackRow);
        game.move('a3');
        snapshot.fen = game.fen(); snapshot.history = game.history(); snapshot.whiteTime = 175;
        send('update_board',snapshot);
        await page.locator('[data-piece-square="a3"]').waitFor();
        await expectRunning(blackRow, whiteRow);
        game.move('a6');
        snapshot.fen = game.fen(); snapshot.history = game.history(); snapshot.blackTime = 174;
        send('update_board',snapshot);
        await page.locator('[data-piece-square="a6"]').waitFor();
        await expectRunning(whiteRow, blackRow);
        // Resync supplies final authoritative times before the game is ended.
        send('update_board',snapshot);
        await page.waitForTimeout(50);
        console.log(`PASS ${color}: clock ownership and white -> black -> white countdown`);
      }

      const before = await geometrySnapshot(page);
      assert.equal(await page.getByRole('dialog').count(),0);
      assert.equal(await page.locator('.live-game-evaluation').isVisible(),false);
      await noSearch();
      const ranks = grid.locator('[data-live-coordinate="rank"]');
      const files = grid.locator('[data-live-coordinate="file"]');
      assert.deepEqual(await ranks.allTextContents(),color === 'w' ? ['8','7','6','5','4','3','2','1'] : ['1','2','3','4','5','6','7','8']);
      assert.deepEqual(await files.allTextContents(),color === 'w' ? ['a','b','c','d','e','f','g','h'] : ['h','g','f','e','d','c','b','a']);

      for (const labels of [ranks,files]) assert.ok(await labels.evaluateAll(elements=>elements.every(el=>{
        const a=el.getBoundingClientRect(), b=el.closest('[data-square]').getBoundingClientRect();
        return a.left>=b.left-.5 && a.right<=b.right+.5 && a.top>=b.top-.5 && a.bottom<=b.bottom+.5;
      })));
      const board=before.blocks[2];
      assert.ok(board.width>0 && Math.abs(board.width-board.height)<1);
      for(const row of [before.blocks[0],before.blocks[3]]) assert.ok(row.bottom<=board.y || row.y>=board.bottom || row.x>=board.right);
      if (captureDir && index === 0) await page.screenshot({path:`${captureDir}/live-before.png`});
      snapshot.status = 'ended'; snapshot.outcome = {reason:'resignation',endedBy:color};

      Object.assign(initial, {status:'ended',outcome:snapshot.outcome,whiteTime:snapshot.whiteTime,blackTime:snapshot.blackTime});
      send(index % 2 ? 'update_board' : 'game_over', index % 2 ? snapshot : {roomId:snapshot.roomId,...snapshot.outcome});

      await result.getByRole('heading',{name:translations['game.result.resignation.self'][language],exact:true}).waitFor();
      await result.getByRole('button',{name:newGame,exact:true}).waitFor();
      if(width<1024) await page.waitForFunction(()=>window.__resultScrolls.length>0);
      await assertResultFits(page,result);
      if(width<768) await assertResultAboveDock(page);
      await assertResultGeometry(page,before,[width,height]);
      if (width>=768) await page.locator('[data-engine-slot]').first().waitFor();
      if (width>=768) assert.ok((await page.locator('[data-live-game-layout] .analysis-engine-moves').first()
        .evaluate(el => getComputedStyle(el).scrollbarColor)).startsWith('rgb(75, 84, 75)'), 'Scrollbars are dark before Analysis is opened');
      // Opening Analysis scrolls the route. Compare positions in layout coordinates.
      const relativeGeometry = () => page.evaluate(selectors => {
        const origin = document.querySelector('[data-live-game-layout]').getBoundingClientRect();
        return selectors.map(selector => {
          const r = document.querySelector(selector).getBoundingClientRect();
          return {x:r.x-origin.x,y:r.y-origin.y,width:r.width,height:r.height};
        });
      },liveGeometrySelectors);
      const resultBlocks = await relativeGeometry();
      const beforeAnalysis = width>=768 ? await pvBounds() : null;
      await result.getByRole('button',{name:translations['game.tabs.analysis'][language],exact:true}).click();
      await page.locator('[data-postgame-analysis]').waitFor();
      await page.waitForFunction(() => window.__uci.some(command => command.startsWith('position fen ')));
      assert.ok((await page.evaluate(() => window.__uci)).includes('position fen '+game.fen()),'Analysis uses exact final FEN');

      if(width>=768) {
        await assertStablePv(page,game);
        stablePvBounds=await pvBounds();
        assert.equal(stablePvBounds.length,4);
        assert.equal(beforeAnalysis.length,4);
        assertSamePvBounds(beforeAnalysis,stablePvBounds);
      }
      if (captureDir) await page.screenshot({path:`${captureDir}/live-result-${width}.png`});

      assert.equal(await page.getByRole('dialog').count(),0);
      assert.equal(await page.locator('[data-game-result-overlay]').count(),0);
      assert.equal(await page.locator('[data-testid="multiverse-play"]').count(),0,'MULTIVERSE stays hidden when its flag is off');
      assert.ok(page.url().includes('roomId=layout-fixture'));
      assert.equal(await page.locator('[data-piece-square="f3"]').count(),1, 'Final position preserved');
      assert.equal(await page.locator('[data-postgame-analysis]').count(), 1);

      const after = await geometrySnapshot(page);
      const analysisBlocks = await relativeGeometry();
      for (const i of [0,2,3]) for (const key of ['x','y','width','height']) {
        assert.ok(Math.abs(resultBlocks[i][key]-analysisBlocks[i][key])<1, `Analysis shifted block ${i} on ${key}: ${resultBlocks[i][key]} to ${analysisBlocks[i][key]}`);
      }
      const slots = page.locator('[data-live-game-layout] [data-engine-slot]');
      if (width >= 768) {
        const name = page.locator('[data-postgame-analysis] .analysis-stockfish-name');
        assert.equal(await name.count(), 1, 'Postgame Stockfish label is present');
        const typography = await name.evaluate(el => {
          const style = getComputedStyle(el);
          return { weight: Number(style.fontWeight), color: style.color, size: style.fontSize };
        });
        assert.equal(typography.weight, 600, 'Postgame Stockfish name is lighter');
        assert.equal(typography.color, 'rgb(192, 164, 124)', 'Postgame name uses subdued metallic bronze');
        const depthBadge = page.locator('[data-postgame-analysis] .analysis-stockfish-depth');
        assert.equal(await depthBadge.evaluate(el => getComputedStyle(el).display), 'none', 'Postgame depth caption is hidden');
        const scoreBadge = slots.first().locator('.analysis-engine-score');
        const scoreStyle = await scoreBadge.evaluate(el => {
          const s = getComputedStyle(el);
          return { size: parseFloat(s.fontSize), weight: Number(s.fontWeight), variant: s.fontVariantNumeric };
        });
        // Desktop review sets the score to 0.8125rem; the app root is 17px (index.css), so compare in rem.
        const rootFontSize = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
        assert.equal(scoreStyle.size, 0.8125 * rootFontSize, 'Postgame score matches the 0.8125rem desktop review');
        assert.equal(scoreStyle.weight, 500, 'Postgame score matches the Inter review weight');
        const scoreBadgeRect = await scoreBadge.boundingBox();
        assert.equal(Math.round(scoreBadgeRect.width), 54, 'Postgame score matches review badge width');
        assert.equal(Math.round(scoreBadgeRect.height), 26, 'Postgame score matches review badge height');
        assert.equal(await scoreBadge.evaluate(el => getComputedStyle(el).borderRadius), '9px', 'Postgame score matches review rounded corners');
        assert.ok((await scoreBadge.evaluate(el => getComputedStyle(el).fontFamily)).startsWith('Inter'), 'Postgame score uses review Inter font');
        assert.ok(scoreStyle.variant.includes('tabular-nums'), 'Postgame score digits align');
        const firstMoves = page.locator('[data-postgame-analysis] .analysis-engine-moves > span.text-white');
        if (await firstMoves.count()) {
          const firstMoveStyle = await firstMoves.first().evaluate(el => {
            const s = getComputedStyle(el);
            return { color: s.color, weight: Number(s.fontWeight) };
          });
          assert.equal(firstMoveStyle.color, 'rgb(199, 203, 194)', 'First two engine moves have softer highlight');
          assert.equal(firstMoveStyle.weight, 600);
        }
      } else {
        const mobileName = page.locator('[data-postgame-analysis] .analysis-stockfish-name');
        assert.equal(await mobileName.count(), 1, 'Mobile postgame engine label is present');
        assert.equal(await mobileName.evaluate(el => getComputedStyle(el).color), 'rgb(192, 164, 124)');
        const mobileScore = page.locator('[data-postgame-analysis] .analysis-engine-score').first();
        // Mobile review and postgame both use .8125rem; compare in rem against the 17px app root.
        const mobileRootFontSize = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
        assert.equal(parseFloat(await mobileScore.evaluate(el => getComputedStyle(el).fontSize)), 0.8125 * mobileRootFontSize, 'Mobile postgame score matches the .8125rem mobile review');
        const mobileBadgeRect = await mobileScore.boundingBox();
        assert.equal(Math.round(mobileBadgeRect.width), 56, 'Mobile postgame score matches review badge width');
        assert.equal(Math.round(mobileBadgeRect.height), 28, 'Mobile postgame score matches review badge height');
      }

      const pvScroll = page.locator('[data-postgame-analysis] .analysis-engine-moves').first();
      assert.ok((await pvScroll.evaluate(el => getComputedStyle(el).scrollbarColor)).startsWith('rgb(75, 84, 75)'), 'Postgame scrollbar is dark');

      if (width>=1024) {
        const panel = await page.locator('[data-postgame-mobile-analysis]').boundingBox();
        // The place itself is compared with the Analysis page in gamePageOneWindow.test.mjs.
        const gap = panel.x-after.blocks[2].right;
        assert.ok(gap>=16 && gap<=36.5,`Analysis column adjoins the board ${gap}`);
        assert.ok(panel.width>=334.5 && panel.x+panel.width<=width,`The whole panel is in the window ${panel.x} ${panel.width}`);
        assert.ok(after.blocks[2].width>=Math.min(588,height-132,width*.4),`The board keeps the size of the Analysis board ${after.blocks[2].width}`);
      }
      const sentBefore = commands.filter(([name]) => name === 'make_move').length;
      const play = async (from, to) => {
        for (const square of [from, to]) {
          const cell = page.locator(`[data-square="${square}"]:not([data-piece-square])`);
          await cell.scrollIntoViewIfNeeded();
          const box = await cell.boundingBox();
          await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        }
      };
      const previousMove = async () => {
        if (width >= 768) await page.getByRole('button',{name:translations['game.navigation.previous'][language],exact:true}).click();
        else await page.locator('[data-live-game-navigation] button').nth(1).click();
      };
      const expectFen = async fen => page.waitForFunction(fen => window.__uci.at(-1) !== undefined && window.__uci.includes('position fen '+fen),fen);
      // Invalid moves remain rejected, but legal moves for either colour now work locally.
      await play('f3','f5');
      assert.equal(await page.locator('[data-piece-square="f5"]').count(),0);
      await play('f3','g5');
      await page.waitForFunction(() => document.querySelector('[data-piece-square="g5"]'),null,{timeout:3000});
      const variation = new Chess(game.fen()); variation.move('Ng5');
      await expectFen(variation.fen());
      if (stablePvBounds) assertSamePvBounds(stablePvBounds,await pvBounds());
      await play('g8','f6');
      await page.waitForFunction(() => document.querySelector('[data-piece-square="f6"]'));
      variation.move('Nf6'); await expectFen(variation.fen());
      assert.equal(commands.filter(([name]) => name === 'make_move').length,sentBefore, 'Analysis sends no live moves');
      // Stale socket delivery, recovery and rejections must not overwrite the local variation.
      send('game_over',{roomId:snapshot.roomId,...snapshot.outcome});
      send('update_board',snapshot);
      send('reconnect_success',snapshot);
      send('move_rejected',{reason:'game_over'});
      send('reconnect_failed',{roomId:snapshot.roomId,reason:'room_not_found'});
      await page.waitForTimeout(100);
      assert.equal(await page.getByRole('dialog').count(),0);
      assert.equal(await page.locator('[data-piece-square="g5"]').count(),1);
      assert.equal(await page.locator('[data-piece-square="f6"]').count(),1);
      assert.ok(page.url().includes('roomId=layout-fixture'));
      assert.equal(await clockSeconds(opponent),color === 'w' ? snapshot.blackTime : snapshot.whiteTime);
      assert.equal(await clockSeconds(self),color === 'w' ? snapshot.whiteTime : snapshot.blackTime);
      await previousMove();
      await page.waitForFunction(() => document.querySelector('[data-piece-square="g8"]'));
      await previousMove();
      await page.waitForFunction(() => document.querySelector('[data-piece-square="f3"]'));
      // Branch from the original final ply, replacing the previous analysis continuation.
      await play('d2','d4');
      await page.waitForFunction(() => document.querySelector('[data-piece-square="d4"]'));
      await play('c5','d4');
      await page.waitForFunction(() => !document.querySelector('[data-piece-square="c5"]'));
      const branched = new Chess(game.fen()); branched.move('d4'); branched.move('cxd4');
      await expectFen(branched.fen());
      assert.equal(await page.locator('[data-piece-square="d4"] img').getAttribute('alt'),'bP');
      assert.equal(commands.filter(([name]) => name === 'make_move').length,sentBefore);
      assert.deepEqual(snapshot.history,game.history(),'Recorded game remains unchanged');
      if (captureDir && index === 0) await page.screenshot({path:`${captureDir}/live-review.png`});
      console.log(`PASS ${language} ${width}x${height} ${color}: stable board, local moves for both sides, branching, FEN, replay and socket isolation`);
      assert.deepEqual(errors,[]);
      // A fresh result still opens and the new-game button returns to the lobby.
      await page.reload({waitUntil:'domcontentloaded'});
      await result.waitFor();
      await result.getByRole('button',{name:newGame,exact:true}).click();
      await page.waitForURL(url => url.pathname === '/play' && !url.searchParams.has('roomId'));
      assert.deepEqual(errors,[]);
    } finally { await page.close(); }
  }
}
