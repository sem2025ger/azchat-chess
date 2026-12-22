// Real-browser geometry regression. Run after `npm run build` with CHROME_BIN
// pointing to Chromium/Chrome. No backend, credentials or production access.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';

const dist = resolve('dist');
assert.ok(existsSync(join(dist, 'index.html')), 'Run npm run build first');
const mime = { '.html':'text/html', '.js':'application/javascript', '.css':'text/css', '.wasm':'application/wasm', '.svg':'image/svg+xml', '.png':'image/png', '.webp':'image/webp', '.mp3':'audio/mpeg', '.mp4':'video/mp4' };
const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const file = resolve(dist, '.' + pathname);
    if (!file.startsWith(dist + sep)) { response.writeHead(403).end(); return; }
    const target = extname(file) ? file : join(dist, 'index.html');
    response.setHeader('Content-Type', mime[extname(target)] || 'application/octet-stream');
    response.end(await readFile(target));
  } catch { response.writeHead(404).end(); }
});

let chrome;
let ws;
let profile;
// Fail closed if Chromium or an open socket prevents the regression from ending.
const deadline = setTimeout(() => {
  console.error('FAIL mobile browser regression exceeded 120 seconds');
  chrome?.kill('SIGKILL');
  server.closeAllConnections();
  process.exit(1);
}, 120000);
try {
  await new Promise((done, fail) => server.listen(0, '127.0.0.1', error => error ? fail(error) : done()));
  const base = 'http://127.0.0.1:' + server.address().port;
  const binary = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
  assert.ok(binary, 'Chrome/Chromium required; set CHROME_BIN');
  profile = await mkdtemp(join(tmpdir(), 'chessaz-mobile-'));
  chrome = spawn(binary, ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu',
    '--no-first-run', '--disable-background-networking', '--remote-allow-origins=*', '--remote-debugging-port=0',
    '--user-data-dir=' + profile, ...JSON.parse(process.env.CHROME_ARGS || '[]'), 'about:blank'], { stdio:['ignore','ignore','pipe'] });
  let stderr = '';
  let launchError;
  chrome.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-8000); });
  chrome.on('error', error => { launchError = error; });
  const pause = () => new Promise(done => setTimeout(done, 100));
  let port;
  for (let n = 0; n < 300; n++) {
    if (launchError) throw launchError;
    if (chrome.exitCode !== null) throw Error('Chromium exited: ' + stderr);
    try { port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); if (port) break; } catch { /* Wait for startup. */ }
    await pause();
  }
  assert.ok(port, 'Chromium did not start: ' + stderr);
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  ws = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
  await new Promise((done, fail) => { ws.addEventListener('open', done, { once:true }); ws.addEventListener('error', fail, { once:true }); });
  let id = 0;
  const pending = new Map();
  const fontRequests = [];
  ws.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.method === 'Network.requestWillBeSent') fontRequests.push(message.params.request.url);
    const handler = pending.get(message.id);
    if (!handler) return;
    pending.delete(message.id);
    message.error ? handler.reject(Error(JSON.stringify(message.error))) : handler.resolve(message.result);
  });
  const cdp = (method, params = {}) => new Promise((resolve, reject) => {
    const requestId = ++id;
    const timer = setTimeout(() => { pending.delete(requestId); reject(Error('CDP timeout: ' + method)); }, 20000);
    pending.set(requestId, { resolve:value => { clearTimeout(timer); resolve(value); }, reject:error => { clearTimeout(timer); reject(error); } });
    ws.send(JSON.stringify({ id:requestId, method, params }));
  });
  const evaluate = async expression => {
    const value = await cdp('Runtime.evaluate', { expression, returnByValue:true, awaitPromise:true });
    if (value.exceptionDetails) throw Error(JSON.stringify(value.exceptionDetails));
    return value.result?.value;
  };
  const waitFor = async expression => {
    for (let n = 0; n < 200; n++) {
      try { if (await evaluate(expression)) return; }
      catch (error) {
        // Only a navigation context replacement is transient. A dead/unresponsive
        // renderer must fail with its real error rather than spin to the watchdog.
        if (!/context.*destroyed|Cannot find context|Inspected target navigated|Execution context was destroyed/i.test(String(error))) throw error;
      }
      await pause();
    }
    const state = await evaluate("JSON.stringify({url:location.href,ready:document.readyState,text:document.body?.innerText.slice(0,800)})").catch(()=>'context unavailable');
    throw Error('UI timeout: ' + expression + '; ' + state);
  };
  await cdp('Page.enable');
  await cdp('Network.enable');
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source:`
    localStorage.setItem('app-language','ru');localStorage.setItem('chess_sound','Muted / Off');
    window.__engineCommands = [];
    window.__stockfishId = '';
    window.__stockfishWorkerUrls = [];
    const NativeWorker = window.Worker;
    // Geometry-only pages need no engine computation. Running several WASM
    // workers sequentially in headless Chromium can stall the CDP renderer.
    // Keep the genuine browser engine for both full interaction scenarios.
    const realEngineQA = location.search.includes('mobile-qa=interactions') ||
      location.search.includes('desktop-qa=preserved');
    if (realEngineQA) {
      window.Worker = class extends NativeWorker {
        constructor(...args) {
          super(...args);
          window.__stockfishWorkerUrls.push(String(args[0]));
          this.addEventListener('message', event => {
            if (typeof event.data !== 'string') return;
            const name = event.data.match(/^id name (.*)$/m);
            if (name) window.__stockfishId = name[1].trim();
          });
        }
        postMessage(...args) { window.__engineCommands.push(args[0]); return super.postMessage(...args); }
      };
    } else {
      // UI geometry assertions are independent of evaluation. A minimal
      // handshake stub avoids WASM startup, without changing the app code.
      window.Worker = class {
        onmessage = null;
        onerror = null;
        postMessage(command) {
          window.__engineCommands.push(command);
          if (command === 'uci' || command === 'isready') {
            queueMicrotask(() => this.onmessage?.({ data: command === 'uci' ? 'uciok' : 'readyok' }));
          }
        }
        terminate() {}
      };
    }
  ` });
  const capture = async name => {
    if (!process.env.MOBILE_QA_SCREENSHOT_DIR) return;
    await mkdir(process.env.MOBILE_QA_SCREENSHOT_DIR, { recursive:true });
    const shot = await cdp('Page.captureScreenshot', { format:'png' });
    await writeFile(join(process.env.MOBILE_QA_SCREENSHOT_DIR, name + '.png'), Buffer.from(shot.data, 'base64'));
  };
  for (const [width, height] of [[320,568],[360,640],[393,725],[390,844],[430,932],[667,375]]) {
    await cdp('Emulation.setDeviceMetricsOverride', { mobile:true, width, height, deviceScaleFactor:1 });
    const url = `${base}/game?mobile-qa=${width}`;
    await cdp('Page.navigate', { url });
    await waitFor(`location.href === ${JSON.stringify(url)} && !!document.querySelector('[data-mobile-analysis-header]')`);
    assert.ok(await evaluate(`(async () => {
      for (const weight of [300,400,500,600,700,800,900]) {
        const faces = await document.fonts.load(weight + ' 16px Inter', 'Deutsch äöüß Azərbaycan ƏəİıŞşĞğ Русский Українська');
        if (faces.length < 3 || faces.some(face => face.status !== 'loaded')) return false;
      }
      return true;
    })()`), 'All Inter weights and supported language subsets load on mobile');
    const bounds = await evaluate(`(() => {
      const rect = selector => document.querySelector(selector).getBoundingClientRect().toJSON();
      return { width:innerWidth, scrollWidth:document.documentElement.scrollWidth,
        board:rect('.desktop-analysis-board-frame'), grid:rect('.desktop-analysis-main-board .aspect-square'),
        header:rect('[data-mobile-analysis-header]'), details:rect('#mobile-analysis-details'),
        moves:rect('[data-mobile-move-navigation]'), dock:rect('[data-mobile-app-nav]'),
        rows:document.querySelectorAll('[data-mobile-engine-line]').length,
        controls:[...document.querySelectorAll('[data-mobile-move-navigation] button')].map(button=>button.getBoundingClientRect().toJSON()),
        lineFontSize:parseFloat(getComputedStyle(document.querySelector('.mobile-analysis-line p')).fontSize),
        lineWeight:parseInt(getComputedStyle(document.querySelector('.mobile-analysis-line p')).fontWeight),
        lineBounds:[...document.querySelectorAll('[data-mobile-engine-line]')].map(row=>row.getBoundingClientRect().toJSON()),
        labelSize:getComputedStyle(document.querySelector('.mobile-analysis-engine')).fontSize,
        tabSize:getComputedStyle(document.querySelector('.mobile-analysis-tabs button')).fontSize };
    })()`);
    assert.deepEqual(await evaluate(`(() => {
      const style = getComputedStyle(document.querySelector('.mobile-analysis-engine'));
      return [style.color, style.fontWeight];
    })()`), ['rgb(242, 244, 246)', '700'], 'Mobile Stockfish label uses strong silver text');
    assert.equal(bounds.scrollWidth, width, 'Page must not scroll horizontally');
    assert.ok(Math.abs(bounds.board.width - bounds.board.height) < 1, 'Board frame must stay square');
    assert.ok(Math.abs(bounds.grid.width - bounds.grid.height) < 1, 'Actual square grid must stay square');
    assert.equal(bounds.rows, 2, 'Both line slots are visible without expansion');
    assert.ok(bounds.lineFontSize >= 17.9 && bounds.lineFontSize <= 18.1 && bounds.lineWeight >= 900, 'PV moves remain bold at the approved compact size');
    assert.ok(bounds.lineBounds.every(row => row.height >= 44 && row.height <= 45.5), 'Engine rows remain compact');
    assert.ok(bounds.lineBounds.every(row => row.top >= bounds.details.top && row.bottom <= bounds.details.bottom + 1), 'Both complete rows fit inside the analysis panel');
    assert.equal(bounds.labelSize, bounds.tabSize, 'Engine label matches tab typography');
    assert.ok(bounds.details.top >= bounds.header.bottom - 1 && bounds.board.top >= bounds.details.bottom - 1, 'Two engine rows sit between header and board');
    assert.ok(bounds.controls.every(button=>button.width >= 44 && button.height >= 44), 'Five controls keep 44px touch targets');
    const appearance = await evaluate(`(() => {
      const style = (selector, keys) => {
        const styles = getComputedStyle(document.querySelector(selector));
        return keys.map(key => styles[key]);
      };
      return {
        enabled: style('[data-mobile-move-navigation] button:not(:disabled)', ['backgroundImage', 'borderTopColor', 'color']),
        disabled: style('[data-mobile-move-navigation] button:disabled', ['backgroundColor', 'borderTopColor', 'color', 'opacity']),
        active: style('.mobile-analysis-tabs button[aria-pressed=true]', ['backgroundImage', 'borderTopColor', 'color']),
        inactive: style('.mobile-analysis-tabs button[aria-pressed=false]', ['color']),
        container: style('.mobile-analysis-tabs', ['backgroundColor']),
      };
    })()`);
    assert.deepEqual(appearance, {
      enabled: ['linear-gradient(rgb(43, 45, 49), rgb(30, 32, 35))', 'rgba(190, 198, 208, 0.4)', 'rgb(226, 230, 234)'],
      disabled: ['rgb(27, 28, 30)', 'rgba(255, 255, 255, 0.07)', 'rgb(128, 134, 141)', '1'],
      active: ['linear-gradient(rgb(47, 50, 55), rgb(35, 37, 41))', 'rgba(195, 203, 213, 0.45)', 'rgb(240, 242, 244)'],
      inactive: ['rgb(170, 174, 173)'],
      container: ['rgb(22, 23, 24)'],
    }, 'Mobile analysis uses the approved steel and graphite colors');
    const dockAppearance = await evaluate(`(() => {
      const active = document.querySelector('[data-mobile-app-nav] a[href="/game"][aria-current="page"]');
      const style = getComputedStyle(active);
      return [style.backgroundColor, style.backgroundImage, style.boxShadow, style.animationName,
        getComputedStyle(active, '::before').borderTopColor,
        getComputedStyle(active.querySelector('.site-nav-label')).color,
        getComputedStyle(active.querySelector('svg')).color];
    })()`);
    assert.deepEqual(dockAppearance, ['rgb(45, 41, 39)', 'none', 'rgb(62, 56, 53) 0px 0px 0px 1px inset', 'none',
      'rgb(229, 231, 235)', 'rgb(240, 241, 242)', 'rgb(237, 240, 242)']);
    assert.ok(bounds.moves.top - bounds.board.bottom >= 12 && bounds.moves.top - bounds.board.bottom <= 16, 'Board and controls retain a 14px gap: ' + JSON.stringify(bounds));
    if (height > width) {
      assert.ok(bounds.moves.top >= 0 && bounds.moves.bottom <= bounds.dock.top && bounds.details.bottom <= bounds.board.top,
        'Board, navigation and two lines must fit together above the dock in portrait: ' + JSON.stringify(bounds));
    } else {
      await evaluate("document.querySelector('#mobile-analysis-details').scrollIntoView({block:'end'})");
      assert.ok(await evaluate("document.querySelector('#mobile-analysis-details').getBoundingClientRect().bottom <= document.querySelector('[data-mobile-app-nav]').getBoundingClientRect().top"), 'Short landscape keeps lines reachable by scrolling');
    }
    if (width === 393 || width === 320 || width === 390) await capture(`analysis-${width}x${height}`);
    if (width === 320) assert.ok(bounds.board.width >= 256, 'Short portrait board uses the reclaimed space');
    if (width === 360) assert.ok(bounds.board.width >= 328, 'Medium portrait board uses the reclaimed space');
    console.log(`PASS mobile geometry ${width}x${height}`);
  }
  await cdp('Emulation.setDeviceMetricsOverride', { mobile:true, width:320, height:568, deviceScaleFactor:1 });
  await cdp('Page.navigate', {url:base + '/game?mobile-qa=safe-area'});
  await waitFor("!!document.querySelector('[data-mobile-analysis-header]')");
  const dockHeight = await evaluate("document.querySelector('[data-mobile-app-nav]').getBoundingClientRect().height");
  // 8810c988 moved the dock height to the shared CSS rule using the system inset.
  await cdp('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: 34 } });
  try {
    await waitFor(`Math.abs(document.querySelector('[data-mobile-app-nav]').getBoundingClientRect().height - ${dockHeight + 34}) < 1`);
    assert.ok(await evaluate("document.querySelector('[data-mobile-move-navigation]').getBoundingClientRect().bottom <= document.querySelector('[data-mobile-app-nav]').getBoundingClientRect().top"), 'Simulated 34px bottom safe area preserves transport clearance on a short phone');
  } finally {
    await cdp('Emulation.setSafeAreaInsetsOverride', { insets: {} });
  }
  console.log('PASS short portrait with simulated bottom safe area');
  await cdp('Emulation.setDeviceMetricsOverride', { mobile:true, width:390, height:844, deviceScaleFactor:1 });
  await cdp('Page.navigate', { url:base + '/game?mobile-qa=interactions' });
  await waitFor("document.querySelectorAll('.mobile-analysis-line').length === 2 && [...document.querySelectorAll('.mobile-analysis-score')].every(score=>score.textContent !== '—')");
  assert.ok(await evaluate("window.__engineCommands.some(command=>command === 'setoption name MultiPV value 2')"), 'Worker calculates two lines, rather than hiding extra work');
  await waitFor("typeof window.__stockfishId === 'string' && window.__stockfishId.length > 0");
  const realEngineIdentity = await evaluate("window.__stockfishId");
  assert.match(realEngineIdentity, /Stockfish\s+19\b/i, 'Official UCI id must identify the genuine Stockfish 19 engine');
  assert.ok(await evaluate("window.__stockfishWorkerUrls.some(url => url.endsWith('/stockfish-19-lite-single.js'))"), 'Analysis must load bundled Stockfish 19 worker');
  assert.equal(await evaluate("document.querySelector('.mobile-analysis-engine')?.textContent.trim()"), 'Stockfish 19', 'Engine label matches actual UCI version');
  console.log('PASS real Stockfish 19 UCI identity: ' + realEngineIdentity);
  console.log('PASS real Stockfish worker and two visible PV lines');
  await waitFor("document.querySelectorAll('.mobile-analysis-figurine').length > 0 && [...document.querySelectorAll('.mobile-analysis-figurine')].every(img => img.complete && img.naturalWidth > 0)");
  assert.ok(await evaluate("[...document.querySelectorAll('.mobile-analysis-figurine')].every(img => img.complete && img.naturalWidth > 0 && Math.abs(img.getBoundingClientRect().width - 28) < 0.5)"), 'Figurines load from existing assets at fixed readable size');
  assert.ok(await evaluate("!document.querySelector('.mobile-analysis-lines-heading') && getComputedStyle(document.querySelector('#mobile-analysis-details .sr-only')).position === 'absolute'"), 'Engine variant heading consumes no visible row');
  await capture('analysis-mobile-new');
  await evaluate("document.querySelector('.desktop-analysis-main-board [data-square=e2]').click()");
  await evaluate("document.querySelector('.desktop-analysis-main-board [data-square=e4]').click()");
  await waitFor("JSON.parse(localStorage.getItem('chess_analysis_session_v1')).moves.join(' ') === 'e4'");
  await evaluate("document.querySelector('.desktop-analysis-main-board [data-square=e7]').click()");
  await evaluate("document.querySelector('.desktop-analysis-main-board [data-square=e5]').click()");
  await waitFor("JSON.parse(localStorage.getItem('chess_analysis_session_v1')).moves.join(' ') === 'e4 e5'");
  await evaluate("document.querySelector('[data-mobile-move-navigation] button:nth-child(2)').click()");
  await waitFor("JSON.parse(localStorage.getItem('chess_analysis_session_v1')).viewMoveIndex === 1");
  await evaluate("document.querySelector('[data-mobile-move-navigation] button:nth-child(4)').click()");
  await waitFor("JSON.parse(localStorage.getItem('chess_analysis_session_v1')).viewMoveIndex === -1");
  await waitFor("[...document.querySelectorAll('.mobile-analysis-score')].every(score=>score.textContent !== '—')");
  const saved = await evaluate("localStorage.getItem('chess_analysis_session_v1')");
  const searchCount = await evaluate("window.__engineCommands.filter(command=>typeof command==='string' && command.startsWith('go ')).length");
  assert.equal(await evaluate("document.querySelector('.desktop-analysis-main-board [data-square]').dataset.square"), 'a8');
  await evaluate("document.querySelector('[data-mobile-board-flip]').click()");
  await waitFor("document.querySelector('.desktop-analysis-main-board [data-square]').dataset.square === 'h1'");
  assert.equal(await evaluate("localStorage.getItem('chess_analysis_session_v1')"), saved, 'Flip must preserve the current position and history');
  assert.equal(await evaluate("window.__engineCommands.filter(command=>typeof command==='string' && command.startsWith('go ')).length"), searchCount, 'Flip must not restart engine search');
  const boardTop = await evaluate("document.querySelector('.desktop-analysis-board-frame').getBoundingClientRect().top");
  await evaluate("document.querySelector('.mobile-analysis-line p').scrollLeft = 100");
  assert.equal(await evaluate("document.querySelector('.desktop-analysis-board-frame').getBoundingClientRect().top"), boardTop, 'Reading a PV continuation must not move the board');
  await evaluate("document.querySelectorAll('.mobile-analysis-tabs button')[1].click()");
  assert.equal(await evaluate("document.querySelector('.desktop-analysis-board-frame').getBoundingClientRect().top"), boardTop, 'Moves tab must not shift the board');
  const movesGeometry = await evaluate(`(() => {
    const copy = document.querySelector('[data-copy-moves]').getBoundingClientRect();
    const panel = document.querySelector('.mobile-analysis-moves').getBoundingClientRect();
    const rows = [...document.querySelectorAll('.mobile-analysis-moves tr')].map(row => row.getBoundingClientRect());
    return {copy:copy.toJSON(),panel:panel.toJSON(),rows:rows.map(row=>row.toJSON())};
  })()`);
  assert.ok(movesGeometry.copy.width <= 36 && movesGeometry.copy.height <= 36 && movesGeometry.copy.right <= movesGeometry.panel.right,
    'Copy action stays icon-sized in upper-right corner: ' + JSON.stringify(movesGeometry));
  assert.ok(movesGeometry.rows.length && movesGeometry.rows[0].bottom <= movesGeometry.panel.bottom,
    'At least the first played move remains visible with an unchanged board');
  await evaluate("document.querySelectorAll('.mobile-analysis-tabs button')[0].click()");
  assert.equal(await evaluate("document.querySelector('.desktop-analysis-board-frame').getBoundingClientRect().top"), boardTop, 'Returning to analysis must preserve board position');
  console.log('PASS moves, history, board flip without engine restart, stable tabs and independent PV scrolling');
  await evaluate("document.querySelector('.mobile-analysis-more').click()");
  await waitFor("!!document.querySelector('.mobile-analysis-actions-dialog[open]')");
  await capture('analysis-menu-new');
  await evaluate("document.querySelector('[data-mobile-tool=position]').click()");
  assert.equal(await evaluate("document.querySelector('.mobile-analysis-actions-dialog').open"), false, 'Overflow closes before the editor opens');
  await waitFor("!!document.querySelector('[data-main-position-editor]')");
  await evaluate("document.querySelector('.mobile-position-tools [data-mobile-editor-action=clear][aria-label=\"Очистить доску\"]').click()");
  const invalid = await evaluate(`(() => {
    const footer = document.querySelector('.mobile-position-tools footer');
    const status = footer.querySelector('[role=status]');
    const apply = footer.querySelector('button');
    const dialog = document.querySelector('[data-mobile-analysis-dialog]');
    return {disabled:apply.disabled, text:status.textContent, statusHeight:status.getBoundingClientRect().height, describedBy:apply.getAttribute('aria-describedby'), statusId:status.id,
      applyTop:apply.getBoundingClientRect().top, applyBottom:apply.getBoundingClientRect().bottom, dialogBottom:dialog.getBoundingClientRect().bottom};
  })()`);
  assert.equal(invalid.disabled, true);
  assert.match(invalid.text, /по одному белому и чёрному королю/);
  assert.equal(invalid.describedBy,invalid.statusId,'Apply retains its accessible validation message');
  assert.ok(invalid.statusHeight <= 1 && invalid.applyBottom < invalid.dialogBottom, 'Validation takes no space and Apply is visible');
  await evaluate("[...document.querySelectorAll('.mobile-position-tools footer button')].find(button=>button.textContent==='Отмена').click()");
  assert.equal(await evaluate("localStorage.getItem('chess_analysis_session_v1')"), saved, 'Cancel must preserve analysis');
  console.log('PASS editor validation placement and draft cancellation');
  // Desktop preservation is a separate scenario. Dispose the mobile document
  // before changing media queries, avoiding an unrelated engine restart during
  // unload; all real-engine and desktop assertions below remain unchanged.
  console.log('CHECK desktop: dispose mobile document before viewport change');
  await cdp('Page.navigate', { url:'about:blank' });
  await waitFor("location.href === 'about:blank'");
  console.log('CHECK desktop: switch viewport');
  await cdp('Emulation.setDeviceMetricsOverride', { mobile:false, width:1440, height:900, deviceScaleFactor:1 });
  await cdp('Page.navigate', { url:base + '/game?desktop-qa=preserved' });
  console.log('CHECK desktop: navigation committed; wait for three engine lines');
  await waitFor("document.querySelectorAll('.analysis-engine-line').length === 3");
  console.log('CHECK desktop: fixed three variations and no MultiPV selector');
  await waitFor("window.__engineCommands.some(command=>command === 'setoption name MultiPV value 3')");
  await waitFor("document.querySelectorAll('.analysis-engine-line').length === 3 && [...document.querySelectorAll('.analysis-engine-score')].every(score => score.textContent.trim() !== '—')");
  assert.equal(await evaluate("document.querySelectorAll('[aria-label^=\\\"Линий анализа:\\\" ]').length"),0,'Desktop has no line-count selector');
  assert.equal(await evaluate("getComputedStyle(document.querySelector('#mobile-analysis-details')).display"), 'none', 'Mobile panel stays hidden on desktop');
  const frame = await evaluate(`(() => {
    const wrapper = document.querySelector('.desktop-analysis-board-frame');
    const board = wrapper.querySelector('.desktop-analysis-main-board');
    const field = board.querySelector('.aspect-square.border');
    const fieldRect = field.getBoundingClientRect();
    const labelRects = axis => [...board.querySelectorAll('[data-coordinate-axis="' + axis + '"] span')].map(label => {
      const range = document.createRange();
      range.selectNodeContents(label);
      return range.getBoundingClientRect();
    });
    const ranks = labelRects('rank');
    const files = labelRects('file');
    return {
      wrapperShadow: getComputedStyle(wrapper).boxShadow,
      boardBackground: getComputedStyle(board).backgroundColor,
      boardShadow: getComputedStyle(board).boxShadow,
      fieldShadow: getComputedStyle(field).boxShadow,
      border: getComputedStyle(field).borderWidth,
      ranksOutside: ranks.length === 8 && ranks.every(label => label.right <= fieldRect.left - 2),
      filesOutside: files.length === 8 && files.every(label => label.top >= fieldRect.bottom + 2),
    };
  })()`);
  assert.equal(frame.wrapperShadow, 'none', 'The outer review wrapper must have no decorative frame');
  assert.equal(frame.boardBackground, 'rgba(0, 0, 0, 0)', 'Coordinate gutters must show the page background');
  assert.equal(frame.boardShadow, 'none');
  assert.equal(frame.fieldShadow, 'none');
  assert.equal(frame.border, '1px', 'Only the thin border at the playing field is visible');
  assert.ok(frame.ranksOutside && frame.filesOutside, 'All 16 labels must be visibly outside the field border');
  console.log('PASS desktop fixed three-line Stockfish analysis');
  // The final owner polish must keep three PVs while making their typography readable
  // and restoring visible score insets on a wide desktop monitor.
  await cdp('Page.navigate', {url:'about:blank'});
  await waitFor("location.href === 'about:blank'");
  await cdp('Emulation.setDeviceMetricsOverride', {mobile:false,width:1920,height:880,deviceScaleFactor:1});
  await cdp('Page.navigate', {url:base + '/game?desktop-qa=owner-final'});
  await waitFor("document.querySelectorAll('.desktop-analysis-screen .analysis-engine-line').length === 3");
  const ownerGeometry = await evaluate(`(() => {
    const lines=[...document.querySelectorAll('.desktop-analysis-screen .analysis-engine-line')];
    const text=lines[0].querySelector('.analysis-engine-moves');
    const badge=lines[0].querySelector('.analysis-engine-score');
    const row=lines[0].getBoundingClientRect();
    const br=badge.getBoundingClientRect();
    return {lineHeights:lines.map(el=>el.getBoundingClientRect().height),
      fontSize:parseFloat(getComputedStyle(text).fontSize),topInset:br.top-row.top,
      bottomInset:row.bottom-br.bottom,title:document.querySelector('.desktop-analysis-panel-title')?.firstElementChild?.textContent?.trim(),
      wideOpponentHidden:!document.querySelector('.desktop-analysis-compact-opponent'),
      width:document.querySelector('.desktop-analysis-panel')?.getBoundingClientRect().width};
  })()`);
  assert.deepEqual(ownerGeometry.lineHeights.map(Math.round),[46,46,46],JSON.stringify(ownerGeometry));
  assert.ok(ownerGeometry.fontSize>=14 && ownerGeometry.fontSize<=14.5,JSON.stringify(ownerGeometry));
  assert.ok(ownerGeometry.topInset>=4 && ownerGeometry.bottomInset>=4,JSON.stringify(ownerGeometry));
  assert.equal(ownerGeometry.title,'Анализ');
  assert.equal(ownerGeometry.wideOpponentHidden,true,'Generic Black/White caption must not be rendered in empty Analysis');
  console.log('PASS owner final desktop 1920x880 geometry '+JSON.stringify(ownerGeometry));

  // Lobby layout is independent of game/analysis layout and needs no account.
  await cdp('Page.navigate', { url:'about:blank' });
  await waitFor("location.href === 'about:blank'");
  // The existing later browser screenshot artifact is available on GitHub Actions.
  // Keep the new captures in a distinct subdirectory without changing the workflow.
  const playCaptureDir = process.env.MOBILE_QA_SCREENSHOT_DIR ||
    (process.env.RUNNER_TEMP ? join(process.env.RUNNER_TEMP, 'bochum-cup', 'mobile-play-round2') : null);
  const capturePlay = async (name, width, height) => {
    if (!playCaptureDir || !((width === 390 && height === 844) || (width === 360 && height === 640))) return;
    await evaluate('document.fonts.ready');
    await evaluate("Promise.all([...document.images].filter(img=>img.getClientRects().length).map(img=>img.decode().catch(()=>{})))");
    await mkdir(playCaptureDir, { recursive:true });
    const shot = await cdp('Page.captureScreenshot', { format:'png' });
    await writeFile(join(playCaptureDir, name + '-' + width + 'x' + height + '.png'), Buffer.from(shot.data, 'base64'));
  };
  const friendLabelGeometry = () => evaluate(`(() => {
    const button=document.querySelector('.mobile-arena-footer button'),label=button.querySelector('span'),range=document.createRange(),rect=button.getBoundingClientRect();
    range.selectNodeContents(label);const textRects=[...range.getClientRects()].filter(r=>r.width>0);
    return {text:label.textContent,height:rect.height,font:parseFloat(getComputedStyle(button).fontSize),lines:new Set(textRects.map(r=>Math.round(r.top))).size,fits:textRects.every(r=>r.left>=rect.left-.5&&r.right<=rect.right+.5)};
  })()`);
  const assertFriendLabel = async language => {
    const geometry=await friendLabelGeometry();
    assert.ok(geometry.height<=48 && geometry.font>=12 && geometry.lines===1 && geometry.fits,'Friend label overflow '+language+' '+JSON.stringify(geometry));
  };
  const friendFit = () => evaluate(`(() => {
    const dialog = document.querySelector('.mobile-friend-sheet');
    return { rect:dialog.getBoundingClientRect().toJSON(), width:innerWidth, height:innerHeight,
      scrolls:dialog.scrollHeight > dialog.clientHeight + 1 };
  })()`);
  const assertFriendFit = async language => {
    const {rect, width, height, scrolls} = await friendFit();
    assert.ok(rect.top >= 0 && Math.abs(rect.bottom-height) < 1 && Math.abs(rect.width-width) < 1 && !scrolls,
      'Friend bottom sheet fits at ' + width + 'x' + height + ' in ' + language + ' ' + JSON.stringify(rect));
  };
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  for (const [width, height] of [[375,667], [393,720], [390,844], [360,640]]) {
    await cdp('Emulation.setDeviceMetricsOverride', { mobile:true, width, height, deviceScaleFactor:width===390||width===360?2:1 });
    await cdp('Page.navigate', { url:base + '/play?mobile-qa=arena' });
    await waitFor("!!document.querySelector('.mobile-arena-more[aria-haspopup=dialog]')");
    const shimmer=await evaluate(`(()=>{const s=getComputedStyle(document.querySelector('.mobile-arena-start'));return {name:s.animationName,duration:s.animationDuration,direction:s.animationDirection,background:s.backgroundImage};})()`);
    assert.equal(shimmer.name,'mobileSoftSweep');assert.equal(shimmer.duration,'22s');assert.equal(shimmer.direction,'alternate');
    assert.ok(shimmer.background.includes('rgb(74, 138, 133)')&&shimmer.background.includes('rgb(102, 86, 143)'),JSON.stringify(shimmer));
    await assertFriendLabel('ru');
    await capturePlay('lobby-ru-default-dpr2',width,height);
    await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
    assert.equal(await evaluate("getComputedStyle(document.querySelector('.mobile-arena-start')).animationName"),'none');
    await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
    const geometry = await evaluate(`(() => {
      const panel = document.querySelector('.mobile-arena-panel');
      const board = document.querySelector('.play-lobby-board').getBoundingClientRect();
      const nav = document.querySelector('[data-mobile-app-nav]').getBoundingClientRect();
      return {panel:panel.getBoundingClientRect().toJSON(),board:board.toJSON(),nav:nav.toJSON(),
        internalScroll:panel.scrollHeight > panel.clientHeight + 2,
        lobby:document.querySelectorAll('.online-lobby').length,
        clocks:panel.querySelectorAll('.mobile-arena-times button').length,nativeLists:panel.querySelectorAll('select').length,
        timeHeights:[...panel.querySelectorAll('.mobile-arena-times button')].map(b=>b.getBoundingClientRect().height),
        pressed:[...panel.querySelectorAll('.mobile-arena-times button[aria-pressed=true]')].map(b=>b.textContent),
        scrollOwners:[...document.querySelectorAll('main,main div')].filter(n=>/auto|scroll/.test(getComputedStyle(n).overflowY)).map(n=>({client:n.clientHeight,scroll:n.scrollHeight}))};
    })()`);
    assert.ok(geometry.panel.bottom <= geometry.nav.top, 'All mobile arena actions stay above navigation: ' + JSON.stringify(geometry));
    assert.ok(Math.abs(geometry.board.width - geometry.board.height) < 1, 'Lobby board stays square');
    assert.equal(geometry.internalScroll, false);
    assert.equal(geometry.lobby, 0, 'Desktop lobby must not mount on mobile');
    assert.equal(geometry.clocks, 5);
    assert.deepEqual(geometry.pressed, ['3 мин.']);
    assert.equal(geometry.nativeLists, 0);
    assert.ok(geometry.timeHeights.every(h=>h>=44), 'All time chips keep touch targets');
    assert.ok(geometry.board.width >= Math.min(width - 4, geometry.nav.top - geometry.panel.height - 23) - 1, 'Board uses available vertical space: '+JSON.stringify(geometry));
    assert.ok(geometry.scrollOwners.every(n=>n.scroll<=n.client+2), 'Pre-game screen needs no nested vertical scrolling: '+JSON.stringify(geometry));
    await evaluate("document.querySelector('.mobile-arena-more').click()");
    await waitFor("document.querySelector('.mobile-time-dialog')?.open");
    const picker = await evaluate(`(() => {
      const d=document.querySelector('.mobile-time-dialog'); const r=d.getBoundingClientRect();
      return {rect:r.toJSON(),scroll:d.scrollHeight>d.clientHeight+1,buttons:d.querySelectorAll('.mobile-time-options button').length,
        groups:[...d.querySelectorAll('h3')].map(n=>n.textContent),width:innerWidth,height:innerHeight};
    })()`);
    assert.equal(picker.scroll, false, 'All nine options fit without a scroll');
    assert.equal(picker.buttons, 9);
    assert.deepEqual(picker.groups, ['Bullet','Blitz','Rapid']);
    assert.ok(picker.rect.top >= 0 && picker.rect.bottom <= height);
    assert.ok(Math.abs(picker.rect.bottom-height)<1 && Math.abs(picker.rect.width-width)<1, 'Time picker is a full-width bottom sheet');
    assert.equal(await evaluate("document.activeElement === document.querySelector('.mobile-time-options button[aria-pressed=true]')"), true);
    assert.equal(await evaluate("document.body.style.overflow"), 'hidden');
    await evaluate("[...document.querySelectorAll('.mobile-time-options button')].find(b=>b.textContent === '5 мин.').click()");
    await waitFor("!document.querySelector('.mobile-time-dialog')");
    assert.equal(await evaluate("document.querySelector('.mobile-arena-times button[aria-pressed=true]').textContent"), '5 мин.');
    assert.equal(await evaluate("document.activeElement === document.querySelector('.mobile-arena-more')"), true);
    assert.notEqual(await evaluate("document.body.style.overflow"), 'hidden');
    await evaluate("document.querySelector('.mobile-arena-more').click()");
    await waitFor("document.querySelector('.mobile-time-dialog')?.open");
    await evaluate("[...document.querySelectorAll('.mobile-time-options button')].find(b=>b.textContent === '3 + 2').click()");
    await waitFor("!document.querySelector('.mobile-time-dialog')");
    assert.equal(await evaluate("document.querySelector('.mobile-arena-more span').textContent"), '3 + 2');
    assert.equal(await evaluate("document.querySelectorAll('.mobile-arena-times button[aria-pressed=true]').length"), 0);
    assert.equal(await evaluate("document.querySelector('.mobile-arena-more').dataset.selected"), 'true');
    await evaluate("document.querySelector('.mobile-arena-more').click()");
    await waitFor("document.querySelector('.mobile-time-dialog')?.open");
    assert.equal(await evaluate("document.activeElement.textContent"), '3 + 2');
    await evaluate("document.querySelector('.mobile-time-options button[aria-pressed=true]').click()");
    await waitFor("!document.querySelector('.mobile-time-dialog')");
    await evaluate("document.querySelector('.mobile-arena-more').click()");
    await waitFor("document.querySelector('.mobile-time-dialog')?.open");
    await evaluate("document.querySelector('.mobile-time-close').click()");
    await waitFor("!document.querySelector('.mobile-time-dialog')");
    await evaluate("document.querySelector('.mobile-arena-more').click()");
    await waitFor("document.querySelector('.mobile-time-dialog')?.open");
    await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});
    await cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27,nativeVirtualKeyCode:27});
    await waitFor("!document.querySelector('.mobile-time-dialog')");
    assert.equal(await evaluate("document.activeElement === document.querySelector('.mobile-arena-more')"), true);
    await evaluate("document.querySelector('.mobile-arena-more').click()");
    await waitFor("document.querySelector('.mobile-time-dialog')?.open");
    await cdp('Input.dispatchMouseEvent',{type:'mousePressed',x:width/2,y:4,button:'left',clickCount:1});
    await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',x:width/2,y:4,button:'left',clickCount:1});
    await waitFor("!document.querySelector('.mobile-time-dialog')");
    await evaluate("[...document.querySelectorAll('.mobile-arena-times button[aria-pressed]')].find(b=>b.textContent === '3 мин.').click()");
    await waitFor("document.querySelector('.mobile-arena-times button[aria-pressed=true]')?.textContent === '3 мин.'");
    await evaluate("document.querySelector('.mobile-arena-footer button').focus();document.querySelector('.mobile-arena-footer button').click()");
    await waitFor("!!document.querySelector('[role=dialog]')");
    const assertFriendDialog = async selected => {
      await assertFriendFit('ru');
      const dialog = await evaluate(`(() => {
        const sheet = document.querySelector('.mobile-friend-sheet');
        const chip = sheet.querySelector('button[aria-pressed=true]');
        const lobby = document.querySelector('.mobile-arena-times button[aria-pressed=true], .mobile-arena-times button[data-selected=true]');
        const primary = getComputedStyle(sheet.querySelector('.mobile-friend-primary'));
        const chipStyle = element => {
          const style = getComputedStyle(element);
          return [style.borderTopColor, style.borderTopWidth, style.backgroundImage, style.color, style.boxShadow];
        };
        return {buttons:[...sheet.querySelectorAll('button')].map(b=>b.textContent.trim()),
          selection:chip.textContent, chip:chipStyle(chip), lobby:chipStyle(lobby),
          primary:[primary.animationName, primary.backgroundImage, primary.color, primary.borderTopColor],
          header:sheet.querySelector('h2 + p').textContent};
      })()`);
      assert.ok(dialog.buttons.every(label => !label.includes('|')), 'Raw time label ' + JSON.stringify(dialog));
      assert.equal(dialog.selection, selected);
      assert.equal(dialog.chip[0], 'rgba(208, 215, 223, 0.8)');
      assert.deepEqual(dialog.chip, dialog.lobby, 'Friend and lobby selected chips use identical steel styling');
      assert.deepEqual(dialog.primary, ['none', 'linear-gradient(rgb(59, 63, 69) 0%, rgb(42, 45, 50) 100%)',
        'rgb(242, 244, 246)', 'rgba(208, 215, 223, 0.6)']);
      assert.ok(dialog.header.startsWith(selected+' · '), 'Time summary ' + JSON.stringify(dialog));
    };
    await assertFriendDialog('3 мин.');
    await capturePlay('friend-ru-3-min-dpr2',width,height);
    await evaluate("[...document.querySelectorAll('[role=dialog] button[aria-pressed]')].find(b=>b.textContent === '15 + 10').click()");
    await waitFor("document.querySelector('[role=dialog] button[aria-pressed=true]')?.textContent === '15 + 10'");
    await waitFor("getComputedStyle(document.querySelector('.mobile-friend-sheet button[aria-pressed=true]')).borderTopColor === 'rgba(208, 215, 223, 0.8)'");
    await assertFriendDialog('15 + 10');
    await capturePlay('friend-ru-15-plus-10-dpr2',width,height);
    await evaluate("document.querySelector('[aria-label=\"Закрыть\"]').click()");
    await waitFor("!document.querySelector('[role=dialog]')");
    assert.equal(await evaluate("document.activeElement === document.querySelector('.mobile-arena-footer button')"), true, 'Closing the friend dialog restores focus to its visible trigger');
    if(width===360){
      for(const language of ['en','de','az','tr','ua']){
        const script=await cdp('Page.addScriptToEvaluateOnNewDocument',{source:"localStorage.setItem('app-language',"+JSON.stringify(language)+");"});
        try{
          await cdp('Page.navigate',{url:base+'/play?mobile-qa=arena'});
          await waitFor("document.documentElement?.lang === "+JSON.stringify(language==='ua'?'uk':language)+" && !!document.querySelector('.mobile-arena-footer button')");
          await assertFriendLabel(language);
          await evaluate("document.querySelector('.mobile-arena-footer button').focus();document.querySelector('.mobile-arena-footer button').click()");
          await waitFor("!!document.querySelector('.mobile-friend-sheet')");
          await evaluate('document.fonts.ready');
          await assertFriendFit(language);
          await evaluate("document.querySelector('.mobile-friend-sheet button').click()");
          await waitFor("!document.querySelector('.mobile-friend-sheet')");
          assert.equal(await evaluate("document.activeElement === document.querySelector('.mobile-arena-footer button')"), true);
        }finally{await cdp('Page.removeScriptToEvaluateOnNewDocument',{identifier:script.identifier});}
      }
    }
    console.log('PASS larger board, bottom sheet, immediate selection/close/focus and friend dialog at', width, height);
  }
  await cdp('Emulation.setEmulatedMedia',{features:[]});
  await cdp('Page.navigate', { url:'about:blank' });
  await waitFor("location.href === 'about:blank'");
  await cdp('Emulation.setDeviceMetricsOverride', { mobile:false, width:1440, height:900, deviceScaleFactor:1 });
  await cdp('Page.navigate', { url:base + '/play?desktop-qa=arena' });
  await waitFor("!!document.querySelector('.arena-play-panel .online-lobby')");
  assert.equal(await evaluate("document.querySelectorAll('.arena-quick-times button').length"), 5);
  assert.equal(await evaluate("document.querySelector('.arena-time-summary small').textContent"), '(Блиц)');
  assert.equal(await evaluate("document.querySelector('.play-lobby-screen').textContent.includes('GUEST')"), false, 'No player labels before a match');
  for (const [value, label, mode] of [['1 мин.', '1 мин.', '(Пуля)'], ['3 + 2', '3 + 2', '(Блиц)'], ['10 мин.', '10 мин.', '(Рапид)']]) {
    await evaluate("document.querySelector('.arena-selected-time').click()");
    await waitFor("document.querySelectorAll('.arena-time-disclosure[data-expanded=true] .arena-time-options button').length === 9");
    await waitFor("!!document.querySelector('.arena-time-disclosure[data-expanded=true]') && !document.querySelector('dialog[open]')");
    await waitFor("document.querySelector('.arena-time-disclosure').clientHeight >= document.querySelector('.arena-time-sheet').offsetHeight");
    const options = await evaluate("[...document.querySelectorAll('.arena-time-options button')].map(b=>b.getBoundingClientRect().toJSON())");
    assert.ok(options.every(b=>b.height>=44), 'All nine clock choices retain 44px targets inline');
    assert.equal(await evaluate("document.querySelectorAll('.arena-time-group').length"), 3);
    await evaluate(`([...document.querySelectorAll('.arena-time-options button')].find(b=>b.textContent===${JSON.stringify(value)})).click()`);
    await waitFor("!document.querySelector('.arena-time-disclosure[data-expanded=true]')");
    assert.equal(await evaluate("document.querySelector('.arena-time-value').textContent"), label);
    assert.equal(await evaluate("document.querySelector('.arena-time-summary small').textContent"), mode);
    assert.equal(await evaluate("document.activeElement === document.querySelector('.arena-selected-time')"), true);
  }
  await evaluate("document.querySelector('.arena-selected-time').click()");
  await evaluate("document.querySelector('.arena-selected-time').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
  await waitFor("!document.querySelector('.arena-time-disclosure[data-expanded=true]')");
  assert.equal(await evaluate("document.querySelectorAll('.mobile-arena-panel').length"), 0);
  assert.equal(await evaluate("document.querySelector('[role=switch]').getAttribute('aria-checked')"), 'false');
  console.log('PASS compact desktop arena, grouped clocks and opt-in readiness');
  for (const [width, height] of [[1440, 900], [1366, 768], [1280, 650]]) {
    await cdp('Emulation.setDeviceMetricsOverride', { mobile:false, width, height, deviceScaleFactor:1 });
    // The board is resized by a ResizeObserver; measure the settled page, not the frame in between.
    await waitFor(`innerWidth === ${width} && innerHeight === ${height}`);
    await evaluate('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done))))');
    const scroll = await evaluate("(() => { const el = document.querySelector('.play-lobby-screen'); return { content:el.scrollHeight, visible:el.clientHeight, bar:el.offsetWidth - el.clientWidth }; })()");
    console.log('PLAY_SCROLL', width, height, JSON.stringify(scroll));
    assert.ok(scroll.content <= scroll.visible && scroll.bar === 0, 'Desktop Play fits the window: ' + JSON.stringify({ width, height, scroll }));
    const geometry = await evaluate(`(() => {
      const board = document.querySelector('.play-lobby-board');
      const panel = document.querySelector('.arena-play-panel');
      const grid = document.querySelector('.play-lobby-screen > .grid');
      const rects = () => ({board:board.getBoundingClientRect().toJSON(),panel:panel.getBoundingClientRect().toJSON()});
      const shifted = rects();
      const offset = parseFloat(getComputedStyle(grid).paddingTop);
      grid.style.paddingTop = '0px';
      const original = rects();
      grid.style.removeProperty('padding-top');
      return {shifted,original,offset,fontSize:parseFloat(getComputedStyle(document.querySelector('.arena-time-value')).fontSize),
        fontWeight:Number(getComputedStyle(document.querySelector('.arena-time-value')).fontWeight)};
    })()`);
    for (const target of ['board', 'panel']) {
      assert.ok(geometry.offset > 0 && Math.abs(geometry.shifted[target].top - geometry.original[target].top - geometry.offset) < 1,
        'Board and controls share the Home-aligned desktop offset: ' + JSON.stringify(geometry));
      assert.equal(geometry.shifted[target].width, geometry.original[target].width);
      assert.equal(geometry.shifted[target].height, geometry.original[target].height);
    }
    assert.ok(geometry.fontSize >= 16 && geometry.fontSize <= 22 && geometry.fontWeight <= 700,
      'Selected time remains readable with a restrained size and weight');
    await evaluate("document.querySelector('.arena-selected-time').click()");
    await waitFor("!!document.querySelector('.arena-time-disclosure[data-expanded=true]') && !document.querySelector('dialog[open]')");
    await waitFor("document.querySelector('.arena-time-disclosure').clientHeight >= document.querySelector('.arena-time-sheet').offsetHeight");
    const options = await evaluate("[...document.querySelectorAll('.arena-time-options button')].map(b=>b.getBoundingClientRect().toJSON())");
    assert.equal(options.length, 9);
    assert.ok(options.every(b => b.height >= 44),
      'All clock controls remain usable on short desktop screens: ' + JSON.stringify({width,height,options}));
    await evaluate("document.querySelector('.arena-selected-time').click()");
  }
  console.log('PASS modest shared desktop offset, unchanged board size and compact time typography');
  assert.equal(fontRequests.filter(url => /fonts\.(googleapis|gstatic)\.com/.test(url)).length, 0,
    'No Google Fonts requests on desktop or mobile');
  const localInter = fontRequests.filter(url => /inter-.*\.woff2/.test(url));
  assert.ok(localInter.length >= 21 && localInter.every(url => url.startsWith(base + '/assets/')),
    'Inter weights and Latin/Cyrillic subsets are served by the application origin');
  console.log('PASS local Inter weights 300–900 and Latin/Cyrillic subsets; zero Google Fonts requests');
 } catch (error) {
  // Print the actual failing assertion before cleanup; a stuck child must not
  // mask it behind the outer watchdog's generic timeout.
  console.error('FAIL mobile browser check:', error);
  throw error;
} finally {
  // Closing a CDP socket can leave a pending Browser.close response unresolved.
  // Terminate the disposable browser after assertions and bound all cleanup.
  try { ws?.close(); } catch { /* Already disconnected. */ }
  if (chrome && chrome.exitCode === null && chrome.signalCode === null) {
    let cleanupTimer;
    await Promise.race([
      new Promise(done => { chrome.once('exit', done); if (!chrome.kill('SIGKILL')) done(); }),
      new Promise(done => { cleanupTimer = setTimeout(done, 3000); }),
    ]);
    clearTimeout(cleanupTimer);
  }
  server.closeAllConnections();
  let serverTimer;
  await Promise.race([
    new Promise(done => server.close(done)),
    new Promise(done => { serverTimer = setTimeout(done, 3000); }),
  ]);
  clearTimeout(serverTimer);
  if (profile) await rm(profile, { recursive:true, force:true, maxRetries:10, retryDelay:100 });
  clearTimeout(deadline);
}
