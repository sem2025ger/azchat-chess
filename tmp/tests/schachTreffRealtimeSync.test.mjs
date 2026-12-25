import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const CLUB = '33333333-3333-4333-8333-333333333333';
const COUNTER_ROOT = 'Seed position for visible reply counter';
const COUNTER_ROOT_ID = 'root-counter';
const COUNTER_FEN = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2';
const people = [{ id: A, username: 'Sync sender' }, { id: B, username: 'Sync receiver' }];
const auth = `
const user = { id: new URLSearchParams(location.search).get('account') };
export const useAuth = () => ({ user, isLoading: false });
`;
const page = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { useAuth } from '/src/context/AuthContext';
import { LanguageProvider } from '/src/context/LanguageContext';
import { ThemeProvider } from '/src/context/ThemeContext';
import { ClubUnreadProvider } from '/src/components/schachTreff/unread';
import Layout from '/src/components/Layout';
import Chat from '/src/screens/ChessAZCommunityScreen';
import '/src/index.css';
const { user } = useAuth();
localStorage.setItem('app-language','en');
createRoot(document.querySelector('#root')).render(<LanguageProvider><ThemeProvider>
  <ClubUnreadProvider userId={user.id}><BrowserRouter><Routes><Route element={<Layout/>}>
    <Route path="/chat" element={<Chat/>}/>
  </Route></Routes></BrowserRouter></ClubUnreadProvider>
</ThemeProvider></LanguageProvider>);
`;
const mock = `
const club = ${JSON.stringify(CLUB)};
const people = ${JSON.stringify(people)};
let account = new URLSearchParams(location.search).get('account');
let lastWarmRoom = club;
const warmRead = typeof snapshotAuth !== 'undefined' ? async (kind,room) => {
  const trace = window.fixtureReadTrace;
  const query = new URLSearchParams({kind,room,account:account ?? ''});
  const response = await fetch('/__sync_fixture_warm_read?'+query.toString());
  if (!response.ok) throw new Error('Rejected warm fixture read: '+response.status);
  const rows = await response.json();
  // Ignore responses from the prior room or a refresh that started before this navigation.
  if (trace && trace === window.fixtureReadTrace && trace.room === room) {
    if (kind === 'feed') window.fixtureFeedAt = performance.now();
    if (kind === 'membership') window.fixtureMembershipResponseAt = performance.now();
    if (kind === 'club') window.fixtureClubResponseAt = performance.now();
  }
  return rows;
} : null;
const membership = people.map(({ id }) => ({ user_id: id, role: 'member' }));
const ok = data => ({ data, error: null });
const json = async (rows = undefined) => {
  const request = rows === undefined ? undefined : {
    method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(rows)
  };
  const response = await fetch('/__sync_fixture_messages?account=' + encodeURIComponent(account), request);
  if (!response.ok) throw new Error('Rejected fixture request: ' + response.status);
  return response.json();
};
export const supabase = {
  ...(warmRead ? {auth:snapshotAuth()} : {}),
  channel() {
    let sync;
    const channel = {on(type,filter,fn) {
      if (warmRead && slow && type==='presence' && filter.event==='sync') sync=fn;
      return channel;
    }, subscribe(callback) {callback?.('SUBSCRIBED');return channel},
      track: async () => {
        if (sync) setTimeout(()=>{window.syncAt=performance.now();sync()},420);
        return 'ok';
      }, presenceState: () => sync ? {[account]:[{}]} : ({})};
    return channel;
  },
  removeChannel: async () => 'ok',
  rpc: async () => ok([]),
  from(table) {
    const filters = [], order = [];
    let take = Infinity, one = false, columns;
    const equals = {};
    const q = {
      select(value) {columns=value;return q},
      eq(key, value) {equals[key]=value;filters.push(row => row[key] === value);return q},
      is(key, value) {filters.push(row => (row[key] ?? null) === value);return q},
      not(key, operator, value) {if(operator==='is')filters.push(row => (row[key] ?? null) !== value);return q},
      in(key, values) {filters.push(row => values.includes(row[key]));return q},
      limit(count) {take = count;return q},
      order(key, {ascending}={ascending:true}) {order.push([key,ascending]);return q},
      maybeSingle() {one=true;return q},
      single() {one=true;return q},
      abortSignal() {return q},
      async insert(row) {
        if (table !== 'chess_club_messages') throw new Error('Unexpected fixture write to ' + table);
        await json(row);return ok(null);
      },
      then(resolve, reject) {
        const run = async () => {
          let rows = [];
          if (warmRead) {
            if (table === 'chess_clubs') {
              const directory = !one;
              const room = equals.id ?? club;
              rows = await warmRead(directory ? 'directory' : columns.includes('pinned_body') ? 'pin' : 'club',room);
            }
            if (table === 'chess_club_members') {
              if (equals.club_id) lastWarmRoom = equals.club_id;
              rows = equals.club_id ? await warmRead(one && equals.user_id ? 'membership' : 'roster',equals.club_id) : [];
            }
            if (table === 'profiles') rows = await warmRead('profiles',lastWarmRoom);
            if (table === 'chess_club_messages') rows = await warmRead(columns.includes('body') && equals.club_id ? 'feed' : 'message',equals.club_id ?? lastWarmRoom);
          } else {
            if(table === 'chess_clubs') rows = [{id:club,kind:'community',slug:'chessaz-deutsch',is_open:true}];
            if(table === 'chess_club_members') rows = membership.map(row => ({...row,club_id:club}));
            if(table === 'profiles') rows = people;
            if(table === 'chess_club_messages') rows = await json();
          }
          rows = rows.filter(row => filters.every(filter => filter(row)));
          rows.sort((a,b) => {
            for(const [key,ascending] of order) {
              const c=String(a[key] ?? '').localeCompare(String(b[key] ?? ''));
              if(c) return ascending ? c : -c;
            }
            return 0;
          });
          rows = rows.slice(0,take);
          return ok(one ? rows[0] ?? null : rows);
        };
        return run().then(resolve,reject);
      }
    };
    return q;
  }
};
`;
const socket = `
const socket = { on() {}, off() {}, emit() {},
  timeout() { return { emit(_event, _payload, callback) { callback?.(null,{ok:true}); } }; },
};
export const useSocket = () => ({socket,isConnected:true});
`;

const PRIVATE_CLUB = '44444444-4444-4444-8444-444444444444';
const GENERAL_BODY = 'Cached General message';
const PRIVATE_BODY = 'Private room snapshot visible only to A';
const NEW_BODY = 'New General message from B';

const warmPage = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Routes, Route } from 'react-router-dom';
import { AuthProvider, useAuth } from '/src/context/AuthContext';
import { LanguageProvider } from '/src/context/LanguageContext';
import { ThemeProvider } from '/src/context/ThemeContext';
import { supabase } from '/src/services/supabase';
import Layout from '/src/components/Layout';
import Chat from '/src/screens/ChessAZCommunityScreen';
import '/src/index.css';
localStorage.setItem('app-language','en');
function FixtureControls() {
  const { user, signOut } = useAuth();
  return <div hidden>
    <output id="fixture-identity">{user?.id ?? 'guest'}</output>
    <button id="fixture-sign-out" onClick={() => void signOut()}>Sign out</button>
    <button id="fixture-sign-in" onClick={() => void supabase.auth.signInWithPassword({email:'fixture-b@example.invalid',password:'synthetic'})}>Sign in as B</button>
    <Link id="fixture-private-link" to="/chat?club=${PRIVATE_CLUB}">Private deep link</Link>
    <Link id="fixture-home-link" to="/home">Home</Link>
    <Link id="fixture-general-link" to="/chat">General chat</Link>
  </div>;
}
createRoot(document.querySelector('#root')).render(<LanguageProvider><ThemeProvider>
  <AuthProvider><BrowserRouter><FixtureControls/><Routes><Route element={<Layout/>}>
    <Route path="/chat" element={<Chat/>}/><Route path="/home" element={<h1 id="fixture-home">Home</h1>}/>
  </Route></Routes></BrowserRouter></AuthProvider>
</ThemeProvider></LanguageProvider>);
`;

const warmAuth = `
const authListeners = new Set();
const mockSession = () => account ? {user:{id:account}} : null;
const updateAccount = (event,id) => {
  account = id;
  for (const listener of authListeners) listener(event,mockSession());
  return ok({session:mockSession()});
};
function snapshotAuth() { return {
  getSession: async () => ({data:{session:mockSession()}}),
  onAuthStateChange(listener) {
    authListeners.add(listener);
    return {data:{subscription:{unsubscribe:() => authListeners.delete(listener)}}};
  },
  signOut: async () => updateAccount('SIGNED_OUT',null),
  signInWithPassword: async credentials => {
    if(credentials.email !== 'fixture-b@example.invalid') throw new Error('Unexpected fixture sign-in');
    return updateAccount('SIGNED_IN',${JSON.stringify(B)});
  },
}; }
`;

function startReadControls(rows, roles = new Map()) {
  const joined = new Map([[CLUB, new Set([A,B])], [PRIVATE_CLUB, new Set([A])]]);
  const rooms = [
    {id:CLUB,kind:'community',slug:'chessaz-deutsch',is_open:true,name:'General chat'},
    {id:PRIVATE_CLUB,kind:'room',slug:'fixture-private',is_open:false,name:'Fixture private room'},
  ];
  const gates = new Map(), reads = [];
  const key = (account,room,kind) => [account,room,kind].join('/');
  return {
    reads,
    joined,
    hold(account,room,kind) {
      const k = key(account,room,kind);
      assert.ok(!gates.has(k),'Read gate is already active: '+k);
      let resolve;
      gates.set(k,new Promise(done => { resolve=done; }));
      return () => { gates.delete(k);resolve(); };
    },
    async read(url) {
      const account=url.searchParams.get('account'), room=url.searchParams.get('room');
      const kind=url.searchParams.get('kind');
      const entry={account,room,kind,complete:false};
      reads.push(entry);
      await gates.get(key(account,room,kind));
      entry.complete=true;
      const result=(() => { switch(kind) {
        case 'club':
        case 'pin': return rooms;
        case 'directory': return rooms.filter(({id}) => id===CLUB || joined.get(id)?.has(account));
        case 'membership':
        case 'roster':
          return [...(joined.get(room) ?? [])].map(user_id => ({club_id:room,user_id,role:roles.get(room)?.get(user_id) ?? 'member'}));
        case 'profiles': return people;
        case 'feed':
        case 'message': return rows.filter(row => joined.get(row.club_id)?.has(account) && (kind !== 'feed' || row.club_id === room));
        default: throw new Error('Unexpected fixture read: '+kind);
      } })();
      // Like RLS, the fixture filters by membership; record what each read actually returned.
      entry.rows=result.length;
      return result;
    },
  };
}

async function startFixture({warm = false, positions = false, slowRole, voice = false} = {}) {
  const seed = (id, body, parent_id = null) => ({
    id, body, parent_id, club_id: CLUB, author_id: A, created_at: '2026-10-04T12:00:00Z',
  });
  const rows = [
    seed('root-open', 'Seed thread for live response'),
    seed('root-closed', 'Seed thread for closed counter'),
    seed('older-reply-open', 'Original first reply', 'root-open'),
    seed('older-reply-closed', 'Original second reply', 'root-closed'),
    { ...seed(COUNTER_ROOT_ID,COUNTER_ROOT), fen:COUNTER_FEN, created_at: '2026-10-04T12:06:00Z' },
    ...Array.from({length:4}, (_,i) => ({
      ...seed('seed-counter-'+i,'Seed position reply '+(i+1),COUNTER_ROOT_ID),
      created_at: `2026-10-04T12:${String(i+7).padStart(2,'0')}:00Z`,
    })),
  ];
  const roles = positions ? new Map([[CLUB, new Map([[A, slowRole ?? 'admin']])]]) : undefined;
  const control = warm ? startReadControls(rows, roles) : null;
  if (warm && !positions) rows.splice(0,rows.length,seed('cached-general',GENERAL_BODY), {...seed('private-only',PRIVATE_BODY),club_id:PRIVATE_CLUB});
  if (warm && positions) {
    // Match the same four-reply position geometry in General and the private room.
    const positionRows = rows.filter(row => row.id === COUNTER_ROOT_ID || row.parent_id === COUNTER_ROOT_ID);
    rows.push(...positionRows.map(row => ({...row, club_id:PRIVATE_CLUB, id:'club-'+row.id,
      parent_id:row.parent_id ? 'club-'+row.parent_id : null})));
  }
  const asset = {
    '/__sync_fixture.tsx': warm ? warmPage : page,
    '\0sync-auth': auth,
    '\0sync-socket': socket,
    '\0sync-db': warm ? 'const slow = '+Boolean(slowRole)+';'+mock + warmAuth : mock,
  };
  const plugin = {
    name: 'schach-treff-isolated-two-account-sync',
    enforce: 'pre',
    resolveId(id) {
      if (id === '/__sync_fixture.tsx') return id;
      if (!warm && /context\/AuthContext(?:\.tsx)?$/.test(id)) return '\0sync-auth';
      if (/context\/SocketContext(?:\.tsx)?$/.test(id)) return '\0sync-socket';
      if (/services\/supabase(?:\.ts)?$/.test(id)) return '\0sync-db';
    },
    load(id) { return asset[id]; },
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        if (url.pathname === '/chat') {
          res.setHeader('content-type', 'text/html');
          res.end(await server.transformIndexHtml('/chat', '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><script type="module" src="/__sync_fixture.tsx"></script>'));
          return;
        }
        if (control && url.pathname === '/__sync_fixture_warm_read') {
          if (slowRole) await sleep(300 + (control.reads.length * 73 % 501));
          res.setHeader('content-type','application/json');
          res.end(JSON.stringify(await control.read(url)));
          return;
        }
        if (url.pathname !== '/__sync_fixture_messages') return next();
        const account = url.searchParams.get('account');
        if (![A, B].includes(account)) { res.statusCode = 403;res.end();return; }
        if (req.method === 'POST') {
          let data = '';
          for await (const chunk of req) data += chunk;
          const row = JSON.parse(data);
          if ((control ? !control.joined.get(row.club_id)?.has(account) : row.club_id !== CLUB) || row.author_id !== account
              || (row.parent_id && !rows.some(parent => parent.id === row.parent_id))) {
            res.statusCode = 400;res.end();return;
          }
          rows.push({ ...row, id: 'new-' + rows.length, created_at: new Date().toISOString() });
        }
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify(rows));
      });
    },
  };
  const server = await createServer({
    configFile: false,
    define: {
      'import.meta.env.VITE_QA_PREVIEW': JSON.stringify(String(Boolean(slowRole))),
      'import.meta.env.VITE_SCHACH_TREFF_V2': '"true"',
      'import.meta.env.VITE_SCHACH_TREFF_MODERATION_ENABLED': '"true"',
      'import.meta.env.VITE_SCHACH_TREFF_VOICE_REVIEW': JSON.stringify(String(voice)),
      'import.meta.env.VITE_SUPABASE_URL': '"http://127.0.0.1:9"',
      'import.meta.env.VITE_SUPABASE_ANON_KEY': '"local-mock-only"',
    },
    cacheDir: join(tmpdir(), 'chessaz-sync-vite-' + process.pid),
    optimizeDeps: { noDiscovery: true, include: ['react','react-dom/client','react-router-dom','lucide-react'] },
    plugins: [plugin, react()],
    server: { host: '127.0.0.1', port: 0, hmr: false, fs: { strict: false } },
  });
  await server.listen();
  return { server, rows, control, url: new URL('chat', server.resolvedUrls.local[0]) };
}

async function startPhone(url, account, viewport = {width:390,height:844,deviceScaleFactor:1,mobile:true}) {
  const bin = process.env.CHROME_BIN || ['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(existsSync);
  assert.ok(bin, 'Chromium required for the Schach-Treff synchronization test');
  const profile = await mkdtemp(join(tmpdir(), 'chessaz-sync-phone-'));
  const child = spawn(bin, [
    '--headless=new','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--no-first-run',
    '--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost',
    '--proxy-server=http://127.0.0.1:9','--remote-allow-origins=*','--remote-debugging-port=0',
    '--user-data-dir=' + profile, 'about:blank',
  ], {stdio: ['ignore','ignore','pipe']});
  let ws, serial = 0, stderr = '';
  const requests = new Map();
  child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-2000); });
  const close = async () => {
    ws?.close();
    for (const [, request] of requests) clearTimeout(request.timer);
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'close');child.kill('SIGKILL');await exited;
    }
    await rm(profile, {recursive:true,force:true,maxRetries:10,retryDelay:100});
  };
  try {
    let port;
    for (let i=0; i<200 && !port; ++i) {
      if (child.exitCode !== null || child.signalCode !== null) throw Error(stderr);
      try { port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); }
      catch { await sleep(50); }
    }
    assert.ok(port, 'Chromium debugging port was not published. ' + stderr);
    const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
    ws = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
    await new Promise((resolve,reject) => {
      ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});
    });
    ws.addEventListener('message', ({data}) => {
      const message = JSON.parse(data), request = requests.get(message.id);
      if (!request) return;
      clearTimeout(request.timer);requests.delete(message.id);
      if(message.error) request.reject(Error(JSON.stringify(message.error)));else request.resolve(message.result);
    });
    const cdp = (method,params={}) => new Promise((resolve,reject) => {
      const id=++serial, timer=setTimeout(() => {requests.delete(id);reject(Error('CDP timeout: '+method));},15000);
      requests.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}));
    });
    const evaluate = async expression => {
      const {result,exceptionDetails} = await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
      if (exceptionDetails) throw Error(JSON.stringify(exceptionDetails));
      return result.value;
    };
    await cdp('Page.enable');
    await cdp('Page.setLifecycleEventsEnabled',{enabled:true});
    const loadDocument = async (method, params) => {
      const {frameTree:{frame:{id:frameId,loaderId}}} = await cdp('Page.getFrameTree');
      let onLifecycle, timer;
      const loaded = new Promise((resolve,reject) => {
        onLifecycle = ({data}) => {
          const message = JSON.parse(data);
          const event = message.params;
          if (message.method === 'Page.lifecycleEvent' && event.frameId === frameId &&
              event.loaderId !== loaderId && event.name === 'load') resolve();
        };
        ws.addEventListener('message',onLifecycle);
        timer = setTimeout(() => reject(Error('New document did not load after '+method)),15000);
      });
      // CDP acknowledges a navigation before replacing the old execution context.
      // Wait for this main frame's new loader before evaluating the DOM again.
      try { await Promise.all([cdp(method,params),loaded]); }
      finally { clearTimeout(timer);ws.removeEventListener('message',onLifecycle); }
    };
    await cdp('Emulation.setDeviceMetricsOverride',viewport);
    const target = new URL(url);target.searchParams.set('account',account);
    await loadDocument('Page.navigate',{url:target.toString()});
    const wait = async (expression, label, timeout=8000) => {
      const start = performance.now();
      do {
        if (await evaluate('Boolean('+expression+')')) return Math.round(performance.now()-start);
        await sleep(50);
      } while (performance.now()-start<timeout);
      const state = await evaluate("JSON.stringify({hidden:document.hidden,url:location.href,feed:document.querySelector('.st-messages')?.textContent?.slice(-350),thread:document.querySelector('.st2-thread')?.textContent?.slice(-350)})");
      assert.fail(label + ' [timeout ' + timeout + ' ms]: ' + state);
    };
    await wait("!!document.querySelector('.st-message')&&!document.hidden",'Independent phone and feed did not start',15000);
    const setOffline = async offline => {
      await cdp('Network.enable');
      await cdp('Network.emulateNetworkConditions',{offline,latency:0,downloadThroughput:-1,uploadThroughput:-1});
      await wait('navigator.onLine === '+!offline, 'Browser connectivity simulation did not take effect');
    };
    const setViewport = (width,height,screenHeight=height) => cdp('Emulation.setDeviceMetricsOverride',
      {width,height,screenWidth:width,screenHeight,deviceScaleFactor:1,mobile:width<1024});
    const reload = () => loadDocument('Page.reload',{ignoreCache:true});
    return {cdp,evaluate,wait,close,setOffline,setViewport,reload};
  } catch (error) {await close();throw error;}
}

const quoted = JSON.stringify;
const bodyIn = (selector, text) => 'Array.from(document.querySelectorAll('+quoted(selector)+')).some(e=>e.textContent==='+quoted(text)+')';
const root = text => 'Array.from(document.querySelectorAll(".st-message")).find(e=>e.querySelector(".st-mobile-message-line p, .st-message-content > p")?.textContent==='+quoted(text)+')';
const counter = (text,n) => '(/\\b'+n+'\\b/).test(('+root(text)+')?.querySelector(".st2-replies")?.textContent??"")';
const open = (phone,text) => phone.evaluate('('+root(text)+').querySelector(".st2-replies").click()');
const click = (phone, selector) => phone.evaluate('document.querySelector('+quoted(selector)+').click()');
const shut = phone => click(phone,'.st2-thread-head button');
const fill = (phone, selector, text) => phone.evaluate(
  '(()=>{const e=document.querySelector('+quoted(selector)+'); e.focus();'+
  'Object.getOwnPropertyDescriptor(e instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,"value").set.call(e,'+quoted(text)+');'+
  'e.dispatchEvent(new Event("input",{bubbles:true}));})()');
async function send(phone, form, text, field='textarea') {
  await fill(phone, form+' '+field, text);
  await phone.wait('!document.querySelector('+quoted(form+' button[type=submit], '+form+' .st-send')+').disabled','Composer did not become ready');
  await phone.evaluate('document.querySelector('+quoted(form)+').requestSubmit()');
}

async function sendPosition(phone, comment) {
  await fill(phone,'dialog[open] textarea[name=position-comment]',comment);
  await phone.wait('document.querySelector("dialog[open] button[type=submit]")?.disabled===false','Position cannot be submitted');
  await click(phone,'dialog[open] button[type=submit]');
}

test('Schach-Treff mobile: two independent accounts sync the feed, open thread and closed counter before the slow refresh', {timeout:60000}, async t => {
  const {server,rows,url} = await startFixture();
  let sender, receiver;
  try {
    const [startA,startB] = await Promise.allSettled([startPhone(url,A),startPhone(url,B)]);
    if (startA.status === 'fulfilled') sender = startA.value;
    if (startB.status === 'fulfilled') receiver = startB.value;
    if (startA.status === 'rejected') throw startA.reason;
    if (startB.status === 'rejected') throw startB.reason;
    const deadline = 4500;
    const measured = [];
    await send(sender,'.st-composer','From A: new feed message');
    measured.push(await receiver.wait(bodyIn('.st-messages .st-mobile-message-line p','From A: new feed message'),'Receiver feed did not synchronize',deadline));
    assert.equal(rows.at(-1).author_id,A);
    assert.equal(rows.at(-1).parent_id,undefined);

    const opened = 'Seed thread for live response';
    await Promise.all([open(sender,opened), open(receiver,opened)]);
    await Promise.all([sender,receiver].map(phone => phone.wait(bodyIn('.st2-thread-list li p','Original first reply'),'Thread seed did not load')));
    await fill(receiver,'.st2-thread-form textarea','Unsent receiver draft');
    await send(sender,'.st2-thread-form','From A: open thread response');
    measured.push(await receiver.wait(bodyIn('.st2-thread-list li p','From A: open thread response'),'Receiver open thread did not synchronize',deadline));
    assert.equal(await receiver.evaluate('document.querySelector(".st2-thread-form textarea").value'),'Unsent receiver draft');
    assert.equal(await receiver.evaluate('document.activeElement === document.querySelector(".st2-thread-form textarea")'),true,
      'Receiving a reply must not move focus out of the draft');
    assert.equal(rows.at(-1).parent_id,'root-open');
    await Promise.all([shut(sender),shut(receiver)]);

    const closed = 'Seed thread for closed counter';
    await receiver.wait(counter(closed,1),'Receiver did not show initial reply count');
    await open(sender,closed);
    await sender.wait(bodyIn('.st2-thread-list li p','Original second reply'),'Closed test seed did not load in sender');
    await send(sender,'.st2-thread-form','From A: closed thread response');
    measured.push(await receiver.wait(counter(closed,2),'Receiver closed thread counter did not synchronize',deadline));
    assert.equal(await receiver.evaluate('Boolean(document.querySelector(".st2-thread"))'),false,'Receiving a reply must not open the thread');
    assert.equal(await receiver.evaluate(bodyIn('.st-messages .st-mobile-message-line p','From A: closed thread response')),false,'Replies must not enter the main feed');
    assert.equal(rows.at(-1).parent_id,'root-closed');

    await open(receiver,closed);
    await receiver.wait(bodyIn('.st2-thread-list li p','From A: closed thread response'),'Previously closed thread did not show the synchronized reply');
    await send(receiver,'.st2-thread-form','From B: response back to A');
    measured.push(await sender.wait(bodyIn('.st2-thread-list li p','From B: response back to A'),'Sender did not receive the reverse reply',deadline));
    assert.equal(rows.at(-1).author_id,B);
    assert.equal(rows.at(-1).parent_id,'root-closed');
    await Promise.all([shut(sender),shut(receiver)]);
    const position = 'From A: initial position';
    const initialFen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2';
    const replyFen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
    await click(sender,'.st2-position-trigger');
    await sender.wait('document.querySelector("dialog[open] textarea[name=position-fen]")','Position editor did not open');
    await fill(sender,'dialog[open] textarea[name=position-fen]',initialFen);
    await sendPosition(sender, position);
    measured.push(await receiver.wait('('+root(position)+')?.querySelector(".st2-position .st2-board")',
      'Receiver did not get the position board', deadline));
    const sentPosition = rows.at(-1);
    assert.deepEqual([sentPosition.author_id,sentPosition.body,sentPosition.fen],[A,position,initialFen]);
    await receiver.evaluate('('+root(position)+').querySelector(".st2-position .st2-secondary").click()');
    await receiver.wait('document.querySelector("dialog[open] .st2-board-play [aria-label=b8] img")','Reply editor did not load original position');
    await click(receiver,'dialog[open] .st2-board-play [aria-label=b8]');
    await click(receiver,'dialog[open] .st2-board-play [aria-label=c6]');
    await receiver.wait('document.querySelector("dialog[open] .st2-board-play [aria-label=c6] img")','Legal reply move was not applied');
    const positionedReply = 'From B: position after Nc6';
    await sendPosition(receiver,positionedReply);
    measured.push(await sender.wait(counter(position,1),'Sender did not get the position reply count',deadline));
    assert.deepEqual([rows.at(-1).author_id,rows.at(-1).parent_id,rows.at(-1).fen],[B,sentPosition.id,replyFen]);
    await open(sender,position);
    await sender.wait(bodyIn('.st2-thread-list li p',positionedReply) + ' && document.querySelector(".st2-thread-position .st2-board")',
      'Sender did not get the position-reply board');
    await shut(receiver);
    const firstReplyTrigger='('+root(position)+')?.querySelector(".st2-replies")';
    await receiver.wait(counter(position,1)+' && '+isVisible(firstReplyTrigger),
      'Phone cannot see or tap its first position reply in the feed without reload',deadline);
    await open(receiver,position);
    await receiver.wait(bodyIn('.st2-thread-list li p',positionedReply),'Phone could not reopen its own first position reply');
    await Promise.all([shut(sender),shut(receiver)]);

    await receiver.setOffline(true);
    const missed = 'From A: written while receiver offline';
    await send(sender,'.st-composer',missed);
    await sender.wait(bodyIn('.st-messages .st-mobile-message-line p',missed),'Offline test message was not persisted');
    assert.equal(await receiver.evaluate(bodyIn('.st-messages .st-mobile-message-line p',missed)),false);
    await receiver.setOffline(false);
    measured.push(await receiver.wait(bodyIn('.st-messages .st-mobile-message-line p',missed),'Receiver did not catch up on reconnect',deadline));
    await sleep(2200);
    assert.equal(await receiver.evaluate('Array.from(document.querySelectorAll(".st-messages .st-mobile-message-line p")).filter(e=>e.textContent==='+quoted(missed)+').length'),1,
      'Catching up and subsequent refresh must not create duplicates');
    assert.equal(rows.filter(row => row.body===missed).length,1);
    t.diagnostic('Observed local update times in ms (feed/open/counter/reverse/position/position-reply/reconnect): '+measured.join('/'));
  } finally {
    await Promise.allSettled([sender?.close(), receiver?.close()]);
    await server.close();
  }
});


// Real viewport bounds and hit-testing distinguish a count in DOM text from a
// count the person can see and tap (especially after sending from the phone).
const isVisible = target => '(element=>{' +
  'if(!element||!element.getClientRects().length)return false;' +
  'const r=element.getBoundingClientRect(),v=visualViewport;' +
  'if(r.width<1||r.height<1||r.top<v.offsetTop-1||r.bottom>v.offsetTop+v.height+1||r.left<v.offsetLeft-1||r.right>v.offsetLeft+v.width+1)return false;' +
  'const feed=element.closest(".st-messages");if(feed){const f=feed.getBoundingClientRect();if(r.top<f.top+feed.clientTop-1||r.bottom>f.top+feed.clientTop+feed.clientHeight+1)return false;}' +
  'const style=getComputedStyle(element);if(style.visibility!=="visible"||Number(style.opacity)===0)return false;' +
  'return element.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));})('+target+')';

test('Schach-Treff: mobile position thread keeps the 4→5 reply count visible after sending', {timeout:60000}, async t => {
  const {server,rows,url} = await startFixture();
  let phone, desktop;
  try {
    const [startPhoneResult,startDesktopResult] = await Promise.allSettled([startPhone(url,A),startPhone(url,B)]);
    if(startPhoneResult.status==='fulfilled') phone=startPhoneResult.value;
    if(startDesktopResult.status==='fulfilled') desktop=startDesktopResult.value;
    if(startPhoneResult.status==='rejected') throw startPhoneResult.reason;
    if(startDesktopResult.status==='rejected') throw startDesktopResult.reason;
    // Load the installed face from bytes so headless font caches/network cannot
    // collapse this text-visibility measurement to an empty line box.
    const font = await readFile(new URL('../node_modules/@fontsource/inter/files/inter-latin-400-normal.woff2',import.meta.url));
    await phone.evaluate('(async()=>{const face=new FontFace("CounterInter","url(data:font/woff2;base64,'+font.toString('base64')+
      ')");document.fonts.add(await face.load());const style=document.createElement("style");'+
      'style.textContent="#root#root *{font-family:CounterInter,sans-serif!important}";'+
      'document.head.append(style);await document.fonts.ready;return true})()');
    await desktop.setViewport(1280,900);
    await desktop.wait('document.querySelector(".st-chat .st-composer input")','Desktop fixture did not switch layouts');
    await desktop.wait(counter(COUNTER_ROOT,4),'Desktop initial count did not show four replies');
    const feedTrigger = '('+root(COUNTER_ROOT)+')?.querySelector(".st2-replies")';
    await phone.wait(counter(COUNTER_ROOT,4),'Mobile initial count did not show four replies');
    await phone.evaluate(feedTrigger+'.scrollIntoView({block:"center"})');
    await phone.wait(isVisible(feedTrigger),'Mobile feed counter could not be tapped before opening');
    await open(phone,COUNTER_ROOT);
    assert.equal(await phone.evaluate('!!document.querySelector(".st2-thread-root .st2-board")'),true);
    await phone.wait(bodyIn('.st2-thread-list li p','Seed position reply 4'),'Mobile position thread did not load');
    await click(phone,'.st2-thread-root .st2-secondary');
    await phone.wait('document.querySelector("dialog[open] .st2-board-play [aria-label=b8] img")','Original board did not open for reply');
    await click(phone,'dialog[open] .st2-board-play [aria-label=b8]');
    await click(phone,'dialog[open] .st2-board-play [aria-label=c6]');
    await sendPosition(phone,'Fifth reply from phone');
    await phone.wait(bodyIn('.st2-thread-list li p','Fifth reply from phone'),'Mobile reply was not posted');
    await desktop.wait(counter(COUNTER_ROOT,5),'Desktop count did not update to five');
    assert.equal(rows.at(-1).parent_id,COUNTER_ROOT_ID);
    assert.equal(rows.at(-1).fen,'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3');
    await fill(phone,'.st2-thread-form textarea','Unsent keyboard check');
    await phone.setViewport(390,420,844);
    await phone.wait('document.querySelector(".st-mobile-v2").hasAttribute("data-st-keyboard")','Keyboard simulation did not activate');

    const mobileCount='document.querySelector(".st2-thread-count")';
    await phone.wait('('+mobileCount+')?.textContent==="5 replies"','Mobile thread count did not update to five');
    const measurement = await phone.evaluate('(()=>{const e='+mobileCount+',r=e.getBoundingClientRect(),v=visualViewport;return {text:e.textContent,rect:{top:r.top,bottom:r.bottom},viewport:v.height,scroll:document.querySelector(".st2-thread-content").scrollTop}})()');
    t.diagnostic('Mobile 390×420 count immediately after sending: '+JSON.stringify(measurement));
    assert.ok(measurement.rect.bottom>measurement.rect.top,'Font load did not produce a measurable count');
    const obscured=[];
    for (const [width,height,screenHeight] of [[390,420,844],[360,420,844],[360,720,720]]) {
      if (height===screenHeight) await phone.evaluate('document.activeElement?.blur()');
      await phone.setViewport(width,height,screenHeight);
      await phone.wait('visualViewport.height==='+height,'Expected mobile viewport');
      await sleep(100);
      if(!await phone.evaluate(isVisible(mobileCount))) obscured.push(width+'×'+height);
    }
    await shut(phone);
    await phone.wait(counter(COUNTER_ROOT,5),'Mobile feed counter did not update after thread closure');
    await phone.wait(isVisible(feedTrigger),'Mobile feed counter is not visible or tappable after thread closure without scrolling or reload');
    await open(phone,COUNTER_ROOT);
    await phone.wait(bodyIn('.st2-thread-list li p','Fifth reply from phone'),'Tapping the count did not reopen the position thread');
    assert.deepEqual(obscured,[],'Mobile count is outside its visible thread');
    await open(desktop,COUNTER_ROOT);
    await desktop.wait('document.querySelector(".st2-thread-form input")','Desktop thread composer did not open');
    await send(desktop,'.st2-thread-form','Sixth reply from desktop','input');
    await phone.wait('('+mobileCount+')?.textContent==="6 replies" && '+isVisible(mobileCount),
      'Open mobile thread did not visibly catch up with the desktop reply',4500);
    await phone.wait(bodyIn('.st2-thread-list li p','Sixth reply from desktop'),'Mobile thread did not render the desktop reply');

    const feedCard = '('+root(COUNTER_ROOT)+')';
    const cardVisible = ['.st-message-heading', '.st-mobile-message-line', '.st2-board',
      '.st2-secondary', '.st2-bronze-outline', '.st2-replies']
      .map(selector => isVisible(feedCard+'?.querySelector('+quoted(selector)+')')).join(' && ');
    await phone.setViewport(390,640);
    await shut(phone);
    await phone.wait(cardVisible,'Returning to the latest position clipped its heading or reply link on a short phone');
    await phone.reload();
    await phone.wait('!document.querySelector(".st2-thread") && '+counter(COUNTER_ROOT,6)+' && '+cardVisible,
      'Reloading the chat clipped its latest position heading or reply link on a short phone');
    await send(desktop,'.st2-thread-form','Seventh reply from desktop','input');
    await phone.wait('!document.querySelector(".st2-thread") && '+counter(COUNTER_ROOT,7)+' && '+cardVisible,
      'An incoming reply clipped the closed position card or opened its thread',4500);
    await phone.setViewport(390,844);
    await phone.wait(feedCard+'?.querySelector(".st2-board")?.getBoundingClientRect().width === 320 && '+cardVisible,
      'A taller viewport did not restore the full-sized position card');
  } finally {
    await Promise.allSettled([phone?.close(), desktop?.close()]);
    await server.close();
  }
});

test('desktop General and private chat start pin and membership together and never show unconfirmed feeds',
  {timeout:60000}, async () => {
  const {server,url,control} = await startFixture({warm:true});
  const gates = [];
  let browser;
  const hold = (...key) => {
    const release = control.hold(...key);
    gates.push(release);
    return release;
  };
  const feed = text => bodyIn('.st-messages .st-message-content > p',text);
  const waitReads = async (condition,label) => {
    const end = performance.now() + 5000;
    while (!condition() && performance.now() < end) await sleep(15);
    assert.ok(condition(),label);
  };
  const checkRoom = async (room,link,message,member,{fromHome = false} = {}) => {
    if (fromHome) {
      await click(browser,'#fixture-home-link');
      await browser.wait('document.querySelector("#fixture-home") && !document.querySelector(".st-messages")','Chat did not unmount');
    }
    const from = control.reads.length;
    const read = kind => control.reads.slice(from).filter(r=>r.account===A && r.room===room && r.kind===kind);
    const finishPin = hold(A,room,'pin');
    const finishMembership = hold(A,room,'membership');
    await click(browser,link);
    await waitReads(()=>['pin','membership'].every(kind=>read(kind).some(r=>!r.complete)),
      'Desktop membership and pin metadata must be in flight together');
    assert.equal(read('feed').length,0,'Desktop feed started before fresh membership');
    assert.equal(await browser.evaluate(feed(message)),false,'Message appeared before membership');
    assert.equal(await browser.evaluate('Boolean(document.querySelector(".st-messages .st-message"))'),false,'Previous room message remained visible');
    assert.equal(await browser.evaluate('window.desktopDocumentMarker'), 'same-document', 'Chat navigation reloaded the page');
    finishPin();
    await waitReads(()=>read('pin').some(r=>r.complete),'Pin metadata did not finish');
    assert.equal(read('feed').length,0,'Pin metadata alone must not trigger the feed');
    assert.equal(await browser.evaluate(feed(message)),false,'Message appeared with membership still pending');
    finishMembership();
    if (member) {
      await browser.wait(feed(message),'Authorized desktop feed did not render');
      assert.ok(read('feed').length > 0);
    } else {
      await browser.wait('Boolean(document.querySelector(".schach-treff > .st-surface button")) && !document.querySelector(".st-messages")',
        'Denied room did not display the join/no-access state');
      assert.equal(read('feed').length,0,'Revoked private room requested a feed');
      assert.equal(await browser.evaluate(feed(message)),false,'Revoked private room exposed a message');
    }
  };
  try {
    browser = await startPhone(url,A,{width:1440,height:900,deviceScaleFactor:1,mobile:false});
    await browser.wait(feed(GENERAL_BODY),'Desktop General did not load');
    await browser.evaluate("window.desktopDocumentMarker = 'same-document'");
    await checkRoom(CLUB,'#fixture-general-link',GENERAL_BODY,true,{fromHome:true});
    const privateLink = '.st-room-list > a[href="/chat?club='+PRIVATE_CLUB+'"]';
    await browser.wait('Boolean(document.querySelector('+quoted(privateLink)+'))','Private room link missing');
    const nativeClicks = await browser.evaluate(`(() => {
      const link = document.querySelector(${quoted(privateLink)});
      const attempt = (options = {}) => {
        let intercepted;
        // Observe React's event handling, then suppress the native action so the fixture
        // cannot actually open a new tab or follow an external link.
        document.addEventListener('click',event=>{intercepted=event.defaultPrevented;event.preventDefault()},{once:true});
        link.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,...options}));
        return intercepted;
      };
      const modified = attempt({ctrlKey:true});
      link.target='_blank'; const newTab=attempt(); link.removeAttribute('target');
      const original=link.getAttribute('href');
      link.href='https://example.invalid/chat'; const external=attempt(); link.setAttribute('href',original);
      return [modified,newTab,external];
    })()`);
    assert.deepEqual(nativeClicks,[false,false,false],'Desktop room handling must preserve modifier, target and external-link navigation');
    await checkRoom(PRIVATE_CLUB,privateLink,PRIVATE_BODY,true);
    await checkRoom(CLUB,'.st-back-general',GENERAL_BODY,true);
    control.joined.get(PRIVATE_CLUB).delete(A);
    await checkRoom(PRIVATE_CLUB,'#fixture-private-link',PRIVATE_BODY,false);
    // Account A's in-flight, now obsolete, grant cannot repopulate the same room for B.
    control.joined.get(PRIVATE_CLUB).add(A);
    await click(browser,'#fixture-home-link');
    await browser.wait('document.querySelector("#fixture-home")','Home did not mount');
    const finishOld = hold(A,PRIVATE_CLUB,'membership');
    const from = control.reads.length;
    await click(browser,'#fixture-private-link');
    await waitReads(()=>control.reads.slice(from).some(r=>r.account===A && r.room===PRIVATE_CLUB && r.kind==='membership' && !r.complete),'Old identity membership gate not entered');
    await click(browser,'#fixture-sign-out');
    await browser.wait('document.querySelector("#fixture-identity").textContent==="guest"','Old identity did not sign out');
    await click(browser,'#fixture-sign-in');
    await browser.wait('document.querySelector("#fixture-identity").textContent==='+quoted(B),'New identity did not sign in');
    finishOld();
    await browser.wait('Boolean(document.querySelector(".schach-treff > .st-surface button")) && !document.querySelector(".st-messages")','New identity did not get no-access state');
    assert.equal(await browser.evaluate(feed(PRIVATE_BODY)),false,'Old private message leaked after account switch');
    assert.equal(control.reads.slice(from).filter(r=>r.room===PRIVATE_CLUB && r.kind==='feed').length,0,'Obsolete or unauthorized session requested a private feed');
  } finally {
    for (const release of gates) release();
    await browser?.close();
    await server.close();
  }
});

test('Schach-Treff: General opens instantly from memory, rooms load in parallel, and no revoked or signed-out room leaks',
  {timeout:60000}, async t => {
  const {server,url,control,rows} = await startFixture({warm:true});
  const releases = [];
  let phone, peer;
  const feed = text => bodyIn('.st-messages .st-mobile-message-line p',text);
  const target = text => 'Array.from(document.querySelectorAll(".st-messages .st-mobile-message-line p"))'
    + '.find(element=>element.textContent==='+quoted(text)+')';
  const mobileNav = path => '[data-mobile-app-nav] a[href="'+path+'"]';
  const sleepUntil = async (condition,label) => {
    const end=performance.now()+8000;
    while (!condition() && performance.now()<end) await sleep(15);
    assert.ok(condition(),label);
  };
  const hold = (...key) => {
    const release=control.hold(...key);
    releases.push(release);
    return release;
  };
  const readsFor = (from,account,room,kind) => control.reads.slice(from)
    .filter(row=>row.account===account && row.room===room && row.kind===kind);
  const installFeedTrace = async text => {
    await phone.evaluate(`(() => {
      window.fixtureTraceObserver?.disconnect();
      window.fixtureReadTrace={room:${quoted(text === GENERAL_BODY ? CLUB : PRIVATE_CLUB)}};
      window.fixtureMembershipResponseAt=null;
      window.fixtureClubResponseAt=null;
      window.fixtureFirstFeedAt=null;
      const body=${quoted(text)};
      const sample=records=>{
        if (window.fixtureFirstFeedAt!==null) return;
        const exists=Array.from(document.querySelectorAll(".st-messages .st-mobile-message-line p"))
          .some(element=>element.textContent===body);
        const inserted=records.some(record=>Array.from(record.addedNodes)
          .some(node=>node.textContent?.includes(body)));
        if (exists || inserted) window.fixtureFirstFeedAt=performance.now();
      };
      window.fixtureTraceObserver=new MutationObserver(sample);
      window.fixtureTraceObserver.observe(document.querySelector("#root"),{childList:true,subtree:true,characterData:true});
      sample([]);
    })()`);
  };
  const noTracedMessage = async label => assert.equal(await phone.evaluate('window.fixtureFirstFeedAt'),null,label);
  const openPrivate = async () => {
    await click(phone,'.st-mobile-clubs-entry');
    const room='.st-mobile-rooms .st-room-list a[href="/chat?club='+PRIVATE_CLUB+'"]';
    await phone.wait('document.querySelector('+quoted(room)+')','My Clubs did not show the authorized private room');
    await click(phone,room);
    await phone.wait(feed(PRIVATE_BODY),'The authorized private room feed did not open');
  };
  const home = async () => {
    await click(phone,mobileNav('/home'));
    await phone.wait('location.pathname==="/home" && document.querySelector("#fixture-home") && !document.querySelector(".st-messages")',
      'Home tab did not unmount the chat feed');
  };
  // General Chat is an open community: a remembered feed renders at once, while the
  // fresh membership check and the full revalidation run in the background.
  const assertInstantGeneral = async (open,label,{post=false}={}) => {
    const from=control.reads.length;
    const completeClub=hold(A,CLUB,'club');
    const completeMember=hold(A,CLUB,'membership');
    const completeFeed=hold(A,CLUB,'feed');
    const completeRoster=hold(A,CLUB,'roster');
    const completeProfiles=hold(A,CLUB,'profiles');
    await installFeedTrace(GENERAL_BODY);
    await open();
    await phone.wait(isVisible(target(GENERAL_BODY)),label+': remembered General feed did not render while every read was held');
    assert.deepEqual(await phone.evaluate('[window.fixtureClubResponseAt,window.fixtureMembershipResponseAt]'),[null,null],
      label+': General feed waited for a network response');
    assert.equal(await phone.evaluate('Boolean(document.querySelector(".st-messages [role=status],.schach-treff > p[role=status]"))'),
      false,label+': showed feed loading over the remembered General feed');
    assert.equal(await phone.evaluate('Boolean(document.querySelector(".st-mobile-chat-tabs .st-mobile-active-general") && document.querySelector(".st-mobile-chat-tabs .st-mobile-clubs-entry"))'),
      true,label+': General Chat / My Clubs controls were not shown with the feed');
    await sleepUntil(()=>['club','membership','feed','roster'].every(kind=>readsFor(from,A,CLUB,kind).some(row=>!row.complete)),
      label+': lookup, membership, feed and roster were not requested together');
    assert.equal(readsFor(from,A,CLUB,'membership').length,1,label+': extra membership request');
    if(post) {
      await send(peer,'.st-composer',NEW_BODY);
      await peer.wait(feed(NEW_BODY),'B did not post the new General message');
      assert.ok(rows.some(row=>row.body===NEW_BODY && row.author_id===B),'The fixture did not persist B’s message');
      assert.equal(await phone.evaluate(feed(NEW_BODY)),false,'Held fresh feed somehow already contained the new message');
    }
    completeClub();
    completeMember();
    completeFeed();
    completeRoster();
    await sleepUntil(()=>readsFor(from,A,CLUB,'profiles').some(row=>!row.complete),label+': no fresh profile query');
    assert.equal(await phone.evaluate(feed(GENERAL_BODY)),true,label+': remembered feed disappeared during revalidation');
    completeProfiles();
    if(post) await phone.wait(feed(NEW_BODY),'A never rendered B’s newer message after revalidation');
    await phone.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
  };
  const fedRows = (from,account,room) => readsFor(from,account,room,'feed').reduce((sum,row)=>sum+(row.rows ?? 0),0);

  try {
    const [first,second]=await Promise.allSettled([startPhone(url,A),startPhone(url,B)]);
    if(first.status==='fulfilled') phone=first.value;
    if(second.status==='fulfilled') peer=second.value;
    if(first.status==='rejected') throw first.reason;
    if(second.status==='rejected') throw second.reason;
    for (const browser of [phone,peer]) {
      assert.equal(await browser.evaluate('innerWidth===390 && innerHeight===844'),true,'Test must use a 390×844 mobile viewport');
      await browser.wait(feed(GENERAL_BODY),'General messages did not load');
    }

    // First visit of a private room: the club id is in the URL, so membership, pin, feed and roster
    // start together with the lookup. Navigation shows at once; messages only after membership.
    {
      const from=control.reads.length;
      const completeClub=hold(A,PRIVATE_CLUB,'club');
      const completeMember=hold(A,PRIVATE_CLUB,'membership');
      await installFeedTrace(PRIVATE_BODY);
      await click(phone,'.st-mobile-clubs-entry');
      const room='.st-mobile-rooms .st-room-list a[href="/chat?club='+PRIVATE_CLUB+'"]';
      await phone.wait('document.querySelector('+quoted(room)+')','My Clubs did not show the authorized private room');
      await click(phone,room);
      await sleepUntil(()=>['club','membership','feed','roster'].every(kind=>readsFor(from,A,PRIVATE_CLUB,kind).length===1),
        'Cold private room did not request lookup, membership, feed and roster together');
      await phone.wait('Boolean(document.querySelector(".st-mobile-club-navigation .st-mobile-general-back"))',
        'Cold private room did not show its navigation while loading');
      await noTracedMessage('Cold private room rendered messages before membership was confirmed');
      completeClub();
      await phone.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
      await noTracedMessage('Cold private room rendered messages before membership answered');
      completeMember();
      await phone.wait(feed(PRIVATE_BODY),'The authorized private room feed did not open');
    }
    await assertInstantGeneral(()=>click(phone,'.st-mobile-general-back'),'Club → General',{post:true});
    await home();
    await assertInstantGeneral(()=>click(phone,mobileNav('/chat')),'Home → Schach-Treff');

    // An open room still re-checks membership: if A left General Chat, the remembered feed is cleared.
    await home();
    control.joined.get(CLUB).delete(A);
    {
      const from=control.reads.length;
      const confirmLeft=hold(A,CLUB,'membership');
      await click(phone,mobileNav('/chat'));
      await sleepUntil(()=>readsFor(from,A,CLUB,'membership').length===1,'General did not re-check membership');
      confirmLeft();
      await phone.wait('!document.querySelector(".st-messages") && Array.from(document.querySelectorAll(".schach-treff .st-surface button"))'
        + '.some(button=>/join/i.test(button.textContent))','General did not clear the remembered feed after membership ended');
      assert.equal(fedRows(from,A,CLUB),0,'General returned messages to a non-member');
    }
    control.joined.get(CLUB).add(A);
    await home();
    await click(phone,mobileNav('/chat'));
    await phone.wait(feed(GENERAL_BODY),'General did not load again after membership returned');

    await openPrivate();
    await home();
    control.joined.get(PRIVATE_CLUB).delete(A);
    const deniedFrom=control.reads.length;
    const confirmRevoked=hold(A,PRIVATE_CLUB,'membership');
    await installFeedTrace(PRIVATE_BODY);
    await click(phone,'#fixture-private-link');
    await sleepUntil(()=>readsFor(deniedFrom,A,PRIVATE_CLUB,'membership').length===1,'Revoked room did not check access');
    await noTracedMessage('Revoked room flashed cached messages while membership was pending');
    confirmRevoked();
    await phone.wait('!document.querySelector(".st-messages") && Array.from(document.querySelectorAll(".schach-treff .st-surface button"))'
      + '.some(button=>/join/i.test(button.textContent))','Revoked room did not display the existing Join/no-access state');
    assert.equal(fedRows(deniedFrom,A,PRIVATE_CLUB),0,'Revoked room received private messages');
    await noTracedMessage('Revoked room exposed cached messages after denial');

    await home();
    control.joined.get(PRIVATE_CLUB).add(A);
    const grantedFrom=control.reads.length;
    const allowFreshPrivate=hold(A,PRIVATE_CLUB,'feed');
    await installFeedTrace(PRIVATE_BODY);
    await click(phone,'#fixture-private-link');
    await sleepUntil(()=>readsFor(grantedFrom,A,PRIVATE_CLUB,'feed').some(row=>!row.complete),
      'Regranted room did not start a fresh read after access');
    await phone.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
    await noTracedMessage('The denied snapshot survived eviction and rendered on regrant');
    allowFreshPrivate();
    await phone.wait(feed(PRIVATE_BODY),'Regranted room did not render data from its fresh feed');
    await home();

    await installFeedTrace(PRIVATE_BODY);
    await click(phone,'#fixture-sign-out');
    await phone.wait('document.querySelector("#fixture-identity").textContent==="guest"','Real AuthProvider did not sign A out');
    await click(phone,'#fixture-sign-in');
    await phone.wait('document.querySelector("#fixture-identity").textContent==='+quoted(B),'Real AuthProvider did not sign B in');
    const secondFrom=control.reads.length;
    await click(phone,'#fixture-private-link');
    await sleepUntil(()=>readsFor(secondFrom,B,PRIVATE_CLUB,'membership').some(row=>row.complete),
      'Switched account did not check its own room access');
    await phone.wait('!document.querySelector(".st-messages") && Array.from(document.querySelectorAll(".schach-treff .st-surface button"))'
      + '.some(button=>/join/i.test(button.textContent))','B did not see the existing Join/no-access state in A’s private room');
    await noTracedMessage('A’s private snapshot was rendered after sign-out or while B was signed in');
    assert.equal(fedRows(secondFrom,B,PRIVATE_CLUB),0,'B received a private feed it was not authorized to read');
  } finally {
    for(const release of releases) release();
    await Promise.allSettled([phone?.close(),peer?.close()]);
    await server.close();
  }
});

test('Schach-Treff: mobile feed and position do not jump when a room finishes loading',
  {timeout:60000}, async t => {
  const {server,url,control} = await startFixture({warm:true,positions:true});
  const releases = [];
  const failures = [];
  let admin, member;
  const mobileNav = path => '[data-mobile-app-nav] a[href="'+path+'"]';
  const roomLink = '.st-mobile-rooms .st-room-list a[href="/chat?club='+PRIVATE_CLUB+'"]';
  const board = '.st-messages .st2-position .st2-board';
  const settings = '.st-chat-header .st-pin-menu button';
  const verify = (condition,error) => { if (!condition) failures.push(error); };
  const waitReads = async (after,account,room,kinds) => {
    const pending = () => kinds.every(kind => control.reads.slice(after)
      .some(read=>read.room===room && read.account===account && read.kind===kind && !read.complete));
    const deadline=performance.now()+8000;
    while (!pending() && performance.now()<deadline) await sleep(15);
    assert.ok(pending(),'Expected blocked '+kinds.join(' and ')+' read(s) for '+room);
  };
  const installTrace = (phone, selector, room) => phone.evaluate(`(() => {
    const started = performance.now(), samples = [];
    let firstBoard = null;
    const leaving = document.querySelector('.schach-treff');
    window.fixtureReadTrace={room:${quoted(room)}};
    window.fixtureMembershipResponseAt=null;
    window.fixtureLayoutTrace = new Promise(resolve => {
      const sample = now => {
        const section = document.querySelector('.schach-treff');
        if (section !== leaving && new URL(location.href).searchParams.get('club') === ${JSON.stringify(room === PRIVATE_CLUB ? room : null)} &&
            location.pathname === '/chat') {
          const board = document.querySelector(${quoted(board)});
          const btn = document.querySelector(${quoted(settings)});
          const nav = document.querySelector('.st-mobile-club-navigation');
          const header = document.querySelector('.st-chat-header');
          const feed = document.querySelector('.st-messages');
          if (board && firstBoard === null) firstBoard = now;
          samples.push({
            t:Math.max(0,Math.round(now-started)),
            width:board?.getBoundingClientRect().width ?? null,
            feed:feed?.clientHeight ?? null,
            online:!!document.querySelector('.st-mobile-online'),
            header:!!header,
            nav:nav ? (header?.contains(nav) ? 'header' : 'outside') : null,
            navHeight:nav?.getBoundingClientRect().height ?? null,
            settings:btn ? (btn.disabled || btn.closest('[inert]') ? 'inert' : 'active') : null,
            roleRead: window.fixtureMembershipResponseAt!==null,
          });
        }
        if ((firstBoard !== null && now-firstBoard>=1500) || now-started>=4200) resolve(samples);
        else requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    });
    document.querySelector(${quoted(selector)}).click();
  })()`);
  const capture = async (phone, account, room, selector, label, {hasCachedBoard, hasSettings}={}) => {
    const after=control.reads.length;
    const releaseMember=control.hold(account,room,'membership');
    const releaseFeed=control.hold(account,room,'feed');
    releases.push(releaseMember,releaseFeed);
    await installTrace(phone,selector,room);
    await waitReads(after,account,room,['membership','feed']);
    if (hasCachedBoard) await phone.wait('document.querySelector('+quoted(board)+')',label+': warm feed never rendered while reads were held');
    else if (room===PRIVATE_CLUB && !label.includes('cold')) {
      // Private snapshots are visible only after the new access check.
      assert.equal(await phone.evaluate('!!document.querySelector('+quoted(board)+')'),false,
        label+': cached position rendered before authorization');
    }
    await sleep(280);
    releaseMember();
    await sleep(160);
    releaseFeed();
    const samples=await phone.evaluate('window.fixtureLayoutTrace');
    const firstBoard=samples.findIndex(({width})=>width>0);
    const painted=firstBoard<0 ? [] : samples.slice(firstBoard);
    const trace = samples.filter((entry,index) => index===0 || index===samples.length-1 ||
      ['width','feed','online','header','nav','navHeight','settings','roleRead'].some(key=>entry[key]!==samples[index-1][key]));
    t.diagnostic(label+' '+JSON.stringify(trace));
    verify(painted.length>=2 && painted.at(-1)?.t-painted[0]?.t>=1499 &&
      painted.every(({width,feed})=>width>0 && feed>0),label+': did not continuously sample 1.5 s of visible board frames');
    const boardWidths=painted.map(row=>row.width);
    const feedHeights=samples.flatMap(row=>row.feed===null ? [] : [row.feed]);
    for (const [key, values] of [['width',boardWidths],['feed',feedHeights]]) {
      verify(Math.max(...values)-Math.min(...values)<=1,label+': '+key+' changed from '+Math.min(...values)+' to '+Math.max(...values));
    }
    if (room===PRIVATE_CLUB) {
      const navs=samples.filter(({nav})=>nav!==null);
      verify(navs.some(({width})=>width===null) && navs.some(({width})=>width>0) && navs.every(({header,nav,navHeight})=>header && nav==='header' &&
        Math.abs(navHeight-navs[0].navHeight)<=1),label+': navigation moved or changed height between loading and feed');
    }
    if (hasSettings) {
      verify(painted[0]?.settings==='inert' && !painted[0].roleRead &&
        painted.filter(({roleRead})=>!roleRead).every(({settings})=>settings==='inert'),
      label+': cached settings were missing or enabled before the fresh role read');
      verify(painted.at(-1)?.roleRead && painted.at(-1)?.settings==='active',
        label+': fresh settings never became interactive');
    } else verify(samples.every(({settings})=>settings===null),label+': a regular member saw a settings button');
    await phone.wait(counter(COUNTER_ROOT,4),label+': expected the position with four replies');
  };
  const home = async phone => {
    await click(phone,mobileNav('/home'));
    await phone.wait('location.pathname==="/home" && !document.querySelector(".st-messages")','Home did not unmount the chat feed');
  };
  const openPicker = async phone => {
    await click(phone,'.st-mobile-clubs-entry');
    await phone.wait('document.querySelector('+quoted(roomLink)+')','My Clubs did not show the private room');
  };
  try {
    member=await startPhone(url,B);
    for (const [width,height] of [[390,700],[360,640]]) {
      const viewport=width+'×'+height;
      // Use a new document for each admin width so the private-room cold pass is real.
      admin=await startPhone(url,A);
      await admin.setViewport(width,height);
      await member.setViewport(width,height);
      for (const phone of [admin,member]) {
        await phone.wait('innerWidth==='+width+' && innerHeight==='+height,'Expected the '+viewport+' mobile viewport');
        await phone.wait(counter(COUNTER_ROOT,4),'General room initial position did not load');
      }
      await admin.wait('document.querySelector('+quoted(settings)+')','Admin’s initial fresh role had no settings');
      await home(admin);
      await capture(admin,A,CLUB,mobileNav('/chat'),viewport+' Home → General (admin)',{hasCachedBoard:true,hasSettings:true});
      await home(member);
      await capture(member,B,CLUB,mobileNav('/chat'),viewport+' Home → General (member)',{hasCachedBoard:true});
      await openPicker(admin);
      await capture(admin,A,PRIVATE_CLUB,roomLink,viewport+' My Clubs → private (cold)');
      await capture(admin,A,CLUB,'.st-mobile-general-back',viewport+' private → General',{hasCachedBoard:true,hasSettings:true});
      await openPicker(admin);
      await capture(admin,A,PRIVATE_CLUB,roomLink,viewport+' My Clubs → private (warm)');
      await admin.close();
      admin=null;
    }
    assert.deepEqual(failures,[]);
  } finally {
    for(const release of releases) release();
    await Promise.allSettled([admin?.close(),member?.close()]);
    await server.close();
  }
});

function sampleGeneral(selector,room) {
  const find = css => document.querySelector(css);
  const old = find('.schach-treff');
  const frames = [], shifts = [];
  const observer = new PerformanceObserver(list => {
    for (const e of list.getEntries()) shifts.push([e.startTime,e.value,
      e.sources.map(({node})=>node?.localName + Array.from(node?.classList ?? [], c=>'.'+c).join(''))]);
  });
  observer.observe({type:'layout-shift'});
  window.fixtureReadTrace = {room};
  window.fixtureMembershipResponseAt = window.fixtureFeedAt = window.syncAt = null;
  find(selector).click();
  return new Promise(resolve => {
    let first;
    function frame(now) {
      const feed = find('.st-messages');
      const board = find('.st-messages .st2-position .st2-board');
      if (find('.schach-treff') !== old && board) first ??= now;
      if (first != null) {
        const rect = board?.getBoundingClientRect();
        const tail = board?.closest('.st-message')?.querySelector('.st2-reaction-row');
        frames.push([now-first,rect?.x,rect?.y,rect?.width,rect?.height,feed?.clientHeight,feed?.scrollTop,
          ...['.st-mobile-online','.st-chat-header','.st-pin','.st-mobile-feed-position-jump','.st-composer']
            .map(css=>find(css)?.getBoundingClientRect().height ?? null),tail?.getBoundingClientRect().height ?? null]);
        if (now-first>=3000) {
          observer.disconnect();
          resolve({frames,shifts,first,sync:window.syncAt, membership:window.fixtureMembershipResponseAt,
            feed:window.fixtureFeedAt, pieces:board?.querySelectorAll('img').length,
            loaded:board && [...board.querySelectorAll('img')].every(img=>img.naturalWidth>0),
            fonts:document.fonts.status});
          return;
        }
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  });
}

test('throttled warm General remount preserves each painted board and feed', {timeout:180000}, async () => {
  const failures = [];
  for (const role of ['admin','member']) {
    const {server,url} = await startFixture({warm:true,positions:true,slowRole:role});
    try {
      for (const [width,height] of [[390,780],[412,860]]) {
        const phone = await startPhone(url,A);
        try {
          await phone.cdp('Emulation.setDeviceMetricsOverride',{width,height,mobile:true,deviceScaleFactor:2.6});
          await phone.cdp('Network.enable');
          await phone.cdp('Network.emulateNetworkConditions',{offline:false,latency:300,downloadThroughput:-1,uploadThroughput:-1});
          await phone.cdp('Emulation.setCPUThrottlingRate',{rate:4});
          await phone.wait(counter(COUNTER_ROOT,4),'Missing replies');
          assert.equal(await phone.evaluate('!!document.querySelector(".st-pin-menu button")'),role==='admin');
          for (const from of ['home','club']) {
            if (from==='home') {
              await click(phone,'[data-mobile-app-nav] a[href="/home"]');
              await phone.wait('location.pathname==="/home"','Home');
            } else {
              await click(phone,'.st-mobile-clubs-entry');
              await phone.wait('document.querySelector(".st-mobile-rooms .st-room-list a")','Room list');
              await click(phone,'.st-mobile-rooms .st-room-list a[href="/chat?club='+PRIVATE_CLUB+'"]');
              await phone.wait('document.querySelector(".st-mobile-general-back")','Club route');
              await phone.wait(counter(COUNTER_ROOT,4),'Private replies');
            }
            const selector = from==='home' ? '[data-mobile-app-nav] a[href="/chat"]' : '.st-mobile-general-back';
            const trace = await phone.evaluate('('+sampleGeneral+')('+quoted(selector)+','+quoted(CLUB)+')');
            const {frames,first,sync} = trace;
            const label = [role,width,from].join(' ');
            const changes = frames.filter((row,i)=>!i || row.slice(1).some((n,j)=>n!==frames[i-1][j+1]));
            console.log(label,JSON.stringify({...trace,frames:changes,count:frames.length}));
            if (!sync || frames.some(row=>row.slice(1,6).some((n,j)=>n==null || Math.abs(n-frames[0][j+1])>(j===4?0:1)))) failures.push(label);
            assert.ok(trace.membership>first && trace.feed>first && sync>first,label+' must start on a snapshot');
            assert.ok(trace.loaded && trace.pieces>0,label+' missing real pieces');
            assert.equal(trace.fonts,'loaded');
            await phone.wait(counter(COUNTER_ROOT,4),'General replies');
          }
        } finally { await phone.close(); }
      }
    } finally { await server.close(); }
  }
  assert.deepEqual(failures,[]);
});

test('opted-in QA document copies a four-second warm remount without message content', {timeout:60000}, async () => {
  const {server,url} = await startFixture({warm:true,positions:true,slowRole:'admin'});
  let phone;
  try {
    url.searchParams.set('layoutTrace','1');
    phone = await startPhone(url,A);
    await phone.wait(counter(COUNTER_ROOT,4),'Missing initial replies');
    await phone.evaluate(`Object.defineProperty(navigator,'clipboard',{value:{
      writeText: async json => { window.copiedTrace=json; }
    }}); void 0`);
    await click(phone,'[data-mobile-app-nav] a[href="/home"]');
    await phone.wait('location.pathname==="/home" && !document.querySelector("body > button")','Old trace still mounted');
    await click(phone,'[data-mobile-app-nav] a[href="/chat"]');
    await phone.wait(counter(COUNTER_ROOT,4),'Missing warm replies');
    await sleep(4200);
    await click(phone,'body > button');
    const json = await phone.evaluate('window.copiedTrace');
    for (const secret of [A,CLUB,COUNTER_ROOT,COUNTER_FEN,people[0].username]) assert.ok(!json.includes(secret));
    const {events,frames} = JSON.parse(json);
    assert.ok(frames.at(-1)[0]>=4000);
    assert.ok(events.snapshotPaint < events.membershipResponse && events.membershipResponse < events.freshFeedRender);
    assert.ok(events.presenceSync>events.snapshotPaint);
    assert.ok(frames[0][3]>0);
  } finally { await phone?.close(); await server.close(); }
});

test('mobile General keeps the position still when earlier groups resize after navigation', {timeout:90000}, async () => {
  const {server,url,control} = await startFixture({warm:true,positions:true,slowRole:'member'});
  let phone;
  try {
    phone = await startPhone(url,A);
    await phone.cdp('Emulation.setDeviceMetricsOverride',{width:375,height:691,mobile:true,deviceScaleFactor:3.25});
    await phone.wait(counter(COUNTER_ROOT,4),'Missing initial General position');
    const samples = [];
    for (const from of ['home','club']) {
      if (from==='home') {
        await click(phone,'[data-mobile-app-nav] a[href="/home"]');
        await phone.wait('location.pathname==="/home" && !document.querySelector(".st-messages")','Home did not unmount the chat feed');
      } else {
        const roomLink = '.st-mobile-rooms .st-room-list a[href="/chat?club='+PRIVATE_CLUB+'"]';
        await click(phone,'.st-mobile-clubs-entry');
        await phone.wait('document.querySelector('+quoted(roomLink)+')','Missing private room in picker');
        await click(phone,roomLink);
        await phone.wait('document.querySelector('+quoted('[data-st-message-id="club-root-counter"] .st2-board')+')','Missing private position');
      }
      const releaseMember = control.hold(A,CLUB,'membership');
      const releaseFeed = control.hold(A,CLUB,'feed');
      try {
        await click(phone,from==='home' ? '[data-mobile-app-nav] a[href="/chat"]' : '.st-mobile-general-back');
        await phone.wait('!new URLSearchParams(location.search).has("club") && document.querySelector('+quoted('[data-st-message-id="root-counter"] .st2-board')+')','Missing cached General position');
        const result = await phone.evaluate(`(async () => {
          const feed = document.querySelector('.st-messages');
          const board = feed.querySelector('.st2-position .st2-board');
          const earlier = board.closest('.st-message-group').previousElementSibling;
          if (!earlier?.classList.contains('st-message-group')) throw new Error('Missing earlier message group');
          const nextPaint = () => new Promise(resolve => requestAnimationFrame(resolve));
          const sample = () => [board.getBoundingClientRect().y,board.getBoundingClientRect().width,feed.clientHeight,feed.scrollTop];
          const resize = delta => { earlier.style.paddingTop = (parseFloat(getComputedStyle(earlier).paddingTop)+delta)+'px'; };
          await nextPaint(); await nextPaint(); await nextPaint();
          const before = sample();
          resize(502);
          const frames = [];
          for (let i=0;i<8;i++) { await nextPaint(); frames.push(sample()); }
          // Scrolling away must opt out of automatic following.
          feed.scrollTop = 0;
          await nextPaint(); await nextPaint(); await nextPaint();
          const reading = feed.scrollTop;
          resize(211);
          await nextPaint(); await nextPaint(); await nextPaint();
          return {before,frames,reading,afterReading:feed.scrollTop};
        })()`);
        samples.push({from,...result});
      } finally { releaseMember(); releaseFeed(); }
    }
    for (const {from,before,frames,reading,afterReading} of samples) {
      assert.ok(frames.every(row => row.slice(0,3).every((n,i) => Math.abs(n-before[i])<=1)),from+': '+JSON.stringify({before,frames}));
      assert.ok(Math.abs(frames.at(-1)[3]-before[3]-502)<=1,from+': expected the scroll offset to compensate for the growth');
      assert.equal(reading,0,from+': manual scroll did not move away from the latest position');
      assert.equal(afterReading,reading,from+': resizing older content stole the manual scroll');
    }
  } finally { await phone?.close(); await server.close(); }
});


test('mobile General keeps the microphone visible on return without granting recording early', {timeout:60000}, async () => {
  const {server,url,control} = await startFixture({warm:true,voice:true});
  const mic='.st-composer .vr-trigger';
  const feed=text=>bodyIn('.st-messages .st-mobile-message-line p',text);
  const releases=[];
  const hold=kind=>{const release=control.hold(A,CLUB,kind);releases.push(release);return release;};
  let phone;
  const openPrivate=async ()=>{
    const link='.st-mobile-rooms .st-room-list a[href="/chat?club='+PRIVATE_CLUB+'"]';
    await click(phone,'.st-mobile-clubs-entry');
    await phone.wait('document.querySelector('+quoted(link)+')','Missing private room in picker');
    await click(phone,link);
    await phone.wait(feed(PRIVATE_BODY),'Missing authenticated club feed');
  };
  try {
    phone=await startPhone(url,A);
    await phone.wait(feed(GENERAL_BODY)+' && document.querySelector('+quoted(mic+':enabled')+')','Initial General microphone was not ready');
    await openPrivate();
    const membership=hold('membership'), pin=hold('pin'), freshFeed=hold('feed');
    await click(phone,'.st-mobile-general-back');
    await phone.wait(feed(GENERAL_BODY),'Cached General feed did not render');
    assert.deepEqual(await phone.evaluate(`(() => {
      const button=document.querySelector(${quoted(mic)});
      window.warmMic=button;
      return [Boolean(button?.getBoundingClientRect().width),button?.disabled??null];
    })()`),[true,true],'Microphone must be visible but disabled on the first warm pass');
    await phone.evaluate('window.warmMic.click()');
    assert.equal(await phone.evaluate('Boolean(document.querySelector(".vr-dialog"))'),false);
    membership();
    await phone.wait('window.warmMic?.isConnected && !window.warmMic.disabled','Same microphone did not enable after the fresh membership check');
    assert.equal(await phone.evaluate('document.querySelector('+quoted(mic)+') === window.warmMic'),true);
    pin();freshFeed();
    await openPrivate();
    control.joined.get(CLUB).delete(A);
    const denied=hold('membership');
    await click(phone,'.st-mobile-general-back');
    await phone.wait(feed(GENERAL_BODY)+' && document.querySelector('+quoted(mic+':disabled')+')','Pending access must never enable recording');
    denied();
    await phone.wait('!document.querySelector('+quoted(mic)+') && !('+feed(GENERAL_BODY)+')','Denied access did not remove the microphone and cached feed');
  } finally {
    for (const release of releases) release();
    await phone?.close(); await server.close();
  }
});
