import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import ts from 'typescript';
const read = p => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
test('legacy community keeps the approved non-chat tabs and message composer', () => {
  const baseline = execFileSync('git', ['show', '4af51e5:tmp/src/screens/ChessAZCommunityScreen.tsx'], {encoding:'utf8'}).replace(/\r\n/g, '\n');
  const current = read('../src/screens/ChessAZCommunityScreen.tsx');
  const nonChatTabs = source => source.split('<div id="club-panel-tournaments"')[1];
  assert.equal(nonChatTabs(current), nonChatTabs(baseline));
  const composer = source => source.split('<form onSubmit={sendMessage}')[1].split('</form>')[0];
  assert.equal(composer(current), composer(baseline));
  assert.match(current, /: supabase.from\('chess_club_messages'\).select\('id,author_id,body,created_at'\)/);
  assert.match(current, /return desktop \? <SchachTreffDesktop \/> : <LegacyCommunityScreen \/>/);
  assert.match(read('../src/components/schachTreff/useDesktop.ts'), /\(min-width: 1024px\)/);
  for (const width of [360,390,430,768]) assert.equal(width >= 1024, false);
});
test('mobile navigation preserves its routes and interactions with the approved label/style update', () => {
  const baseline = execFileSync('git', ['show', '4af51e5:tmp/src/components/Layout.tsx'], {encoding:'utf8'}).replace(/\r\n/g, '\n');
  const current = read('../src/components/Layout.tsx');
  const nav = source => source.split('<nav data-mobile-app-nav')[1].split('</nav>')[0];
  const withSpieltag = nav(current);
  const flagAttribute = ' data-spieltag-enabled={showSpieltag || undefined}';
  const spieltagLink = /        \{showSpieltag && <MobileNavItem to="\/spieltag"[^\n]*\n[^\n]*\/>\}\n/;
  assert.ok(withSpieltag.includes(flagAttribute));
  assert.match(withSpieltag, spieltagLink);
  assert.doesNotMatch(withSpieltag, /to="\/region\/nrw"/);
  const settingsWhenOff = "        {!showSpieltag && <MobileNavItem to=\"/settings\" icon={<Settings size={20} />} label={t('nav.settings')} accent=\"settings\" />}";
  const previousSettings = "        <MobileNavItem to=\"/settings\" icon={<Settings size={20} />} label={t('nav.settings')} accent=\"settings\" />";
  assert.equal(withSpieltag.split(settingsWhenOff).length, 2);
  assert.equal(withSpieltag.split('<MobileSchachTreffIcon />').length,2,'one approved mobile chat icon');
  assert.equal(withSpieltag.replace('<MobileSchachTreffIcon />','<MessageSquare size={20} />').replace(flagAttribute, '').replace(spieltagLink, '').replace(settingsWhenOff, previousSettings)
    .replace('label="Schach-Treff"', "label={t('nav.chat')}"), nav(baseline));
  const mobileNavItem = source => source.split('function MobileNavItem')[1].split('function SidebarGermanyFlag')[0];
  const newLabel='site-nav-label text-[0.75rem] font-semibold normal-case tracking-normal';
  assert.ok(mobileNavItem(current).includes(newLabel));
  const chatDot="{to !== '/chat' && <Circle size={4} className=\"absolute -top-1 -right-1 opacity-0 group-[.active]:opacity-100 text-current fill-current\" />}";
  assert.equal(mobileNavItem(current).split(chatDot).length,2,'only decorative chat dot removed');
  assert.equal(mobileNavItem(current).replace(chatDot,"<Circle size={4} className=\"absolute -top-1 -right-1 opacity-0 group-[.active]:opacity-100 text-current fill-current\" />").replace(newLabel,'text-[0.5rem] font-black uppercase tracking-widest'), mobileNavItem(baseline));
});
test('desktop names are stored usernames without suffix stripping or pseudonyms', () => {
  const current = read('../src/screens/SchachTreffDesktop.tsx');
  assert.doesNotMatch(current, /cleanDisplayName|displayPlayerName/);
  assert.match(current, /\{author.username\}/);
});
test('desktop player card renders — unconditionally and never shows stored placeholder ratings', () => {
  const current = read('../src/screens/SchachTreffDesktop.tsx');
  const cardBranch = current.split('{player ? ').at(-1)?.split(' : panel === ')[0] ?? '';
  assert.match(cardBranch, /<dl className="st-player-ratings"><div><dt>\{t\.blitz\}<\/dt><dd>—<\/dd><\/div><div><dt>\{t\.rapid\}<\/dt><dd>—<\/dd><\/div><\/dl>/);
  assert.doesNotMatch(cardBranch, /rating_blitz|rating_rapid|1200|1500/);
});
test('desktop ranking shows the upcoming-rating note without rating data or member ordering', () => {
  const current = read('../src/screens/SchachTreffDesktop.tsx');
  assert.doesNotMatch(current, /rating_blitz|rating_rapid/);
  const rankingBranch = current.split("panel === 'ranking' ? ")[1]?.split(' : panel && ')[0] ?? '';
  assert.equal(rankingBranch, '<><h2 id="st-panel-title" className="st2-about-title st2-steel-title">{t.ranking}</h2><div className="st2-about"><p className="st2-about-lead">{t.rankingSoon}</p></div></>');
  assert.match(read('../src/components/schachTreff/copy.ts'), /rankingSoon: 'Rangliste folgt mit der Elo-Wertung'/);
});

test('missing pin migration disables admin/moderator controls while chat still loads', async () => {
  const current = read('../src/screens/SchachTreffDesktop.tsx');
  const source = current.split('const refresh = useCallback(async () => {')[1].split('\n  }, [')[0];
  const wrapped = ts.transpileModule('async function fixture() {\n' + source + '\n}', {
    compilerOptions: { target: ts.ScriptTarget.ESNext },
  }).outputText;
  const refreshBody = wrapped.slice(wrapped.indexOf('{') + 1, wrapped.lastIndexOf('}'));
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  for (const code of ['42703', 'PGRST204', 'PGRST205', null]) {
    for (const [role, mobileV2, chatVisibleSince] of ['admin', 'moderator', 'member'].flatMap(role => [false, true].flatMap(mobile => [null, '2026-12-29T00:00:00.000Z'].map(since => [role, mobile, since])))) {
      const state = {};
      const calls = [], cutoffs = [];
      const setters = [...new Set(current.match(/set[A-Z]\w+(?=\()/g))];
      const supabase = { from(table) {
        let columns;
        const query = {
          select(value) { columns = value; return query; },
          eq() { return query; }, order() { return query; }, limit() { return query; }, in() { return query; },
          gte(column, value) { cutoffs.push([table, column, value]); return query; },
          maybeSingle() { return query; },
          then(resolve) {
            calls.push([table, columns]);
            if (table === 'chess_clubs') return resolve(columns === 'id' ? { data: { id: 'club' } } : code ? { error: { code } } : { data: { pinned_body: 'Pinned', pinned_by: 'user' } });
            if (table === 'chess_club_members') return resolve({ data: columns.includes('role') ? { user_id: 'user', role } : [{ user_id: 'user' }] });
            if (table === 'chess_club_messages') return resolve({ data: [{ id: 'message', author_id: 'user', body: 'Chat works' }] });
            return resolve({ data: [{ id: 'user', username: 'Player' }] });
          },
        };
        return query;
      } };
      // No room id is known in advance here, so this exercises the lookup-first path.
      await new AsyncFunction('worldChat', 'voiceEnabled', 'boardEnabled', 'supabase', 'user', 'warned', 'console', 'moderationEnabled', 'refreshVersion', 'v2Enabled', 'mobileV2', 'isMissingSchema', 'loadV2Extras', 'knownClubId', 'rememberClubId', 'chatVisibleSince', ...setters, refreshBody)(
        false, false, false, supabase, { id: 'user' }, new Set(), { warn() {} }, false, { current: 0 }, false, mobileV2, () => false, async () => null, () => undefined, () => {}, chatVisibleSince,
        ...setters.map(name => value => { state[name] = value; }),
      );
      assert.equal(state.setPinAvailable, code === null);
      assert.equal(state.setCanPin, code === null && role !== 'member');
      assert.equal(state.setMessages[0].body, 'Chat works');
      assert.ok(calls.some(([table]) => table === 'chess_club_messages'));
      assert.deepEqual(cutoffs, chatVisibleSince ? [['chess_club_messages','created_at',chatVisibleSince]] : [], 'Only guest sessions apply the agreed date filter, without changing pin controls');
      if (code) { assert.equal(state.setPin, null); assert.equal(state.setPinEdit, false); }
    }
  }
  assert.match(current, /\{pinAvailable && \(pin \|\| canPin\) &&/);
});

test('saving a pin cannot call the RPC when its migration is unavailable', async () => {
  const current = read('../src/screens/SchachTreffDesktop.tsx');
  const saveBody = current.split('async function savePin(event: FormEvent) {')[1].split('\n  function openChatAction')[0].replace(/\n  }\s*$/, '');
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  let attempted = false;
  await new AsyncFunction('event', 'clubId', 'pinAvailable', 'canPin', 'busy', 'perform', saveBody)(
    { preventDefault() {} }, 'club', false, true, false, () => { attempted = true; },
  );
  assert.equal(attempted, false);
});

test('desktop chats overlap independent loading stages after fresh membership; mobile path stays unchanged', async () => {
  const current = read('../src/screens/SchachTreffDesktop.tsx');
  const source = current.split('const refresh = useCallback(async () => {')[1].split('\n  }, [')[0];
  const wrapped = ts.transpileModule('async function fixture() {\n' + source + '\n}', {
    compilerOptions: { target: ts.ScriptTarget.ESNext },
  }).outputText;
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  for (const [mobileV2, worldChat, member, stale = false] of [[true,false,true], [false,false,true], [false,true,true], [true,true,true], [true,false,false], [false,false,false], [false,true,false], [false,false,true,true], [false,true,true,true]]) {
    const state = {};
    let approved = false, profilesDone = false, overlap = false;
    let pinStarted = false, pinDone = false, membershipOverlapped = false;
    const supabase = { from(table) {
      let columns;
      const query = {
        select(value) { columns = value; return query; },
        eq() { return query; }, is() { return query; }, order() { return query; },
        limit() { return query; }, in() { return query; }, maybeSingle() { return query; },
        then(resolve) {
          if (table === 'chess_clubs') {
            if (columns.includes('pinned_body')) {
              pinStarted = true;
              return setImmediate(() => {
                pinDone = true;
                // Navigation/account cleanup invalidates the old read while both queries are pending.
                if (stale) inputs.refreshVersion.current++;
                resolve({ data: null });
              });
            }
            return resolve({ data: { id: 'club' } });
          }
          if (columns.includes('role')) {
            membershipOverlapped = pinStarted && !pinDone;
            approved = member;
            return resolve({ data: member ? { role: 'member' } : null });
          }
          assert.ok(approved);
          if (table === 'chess_club_members') return resolve({ data: [{ user_id: 'user' }] });
          if (table === 'chess_club_messages') return resolve({ data: [{ id: 'post', author_id: 'user' }] });
          setImmediate(() => { profilesDone = true; resolve({ data: [{ id: 'user' }] }); });
        },
      };
      return query;
    } };
    const inputs = { mobileV2, worldChat, supabase, user: { id: 'user' }, voiceEnabled: false,
      boardEnabled: false, moderationEnabled: false, v2Enabled: true, refreshVersion: { current: 0 },
      knownClubId: () => undefined, rememberClubId() {}, chatVisibleSince: null,
      async loadV2Extras(club, ids) {
        assert.ok(approved);
        assert.equal(club, 'club');
        assert.deepEqual(ids, ['post']);
        overlap = !profilesDone;
        return { newestId: 'post' };
      },
    };
    for (const name of current.match(/set[A-Z]\w+(?=\()/g)) inputs[name] = value => { state[name] = value; };
    const run = new AsyncFunction(...Object.keys(inputs), wrapped.slice(wrapped.indexOf('{') + 1, wrapped.lastIndexOf('}')));
    assert.equal(await run(...Object.values(inputs)), member && !stale);
    assert.ok(membershipOverlapped, 'membership read must start before independent pin metadata finishes');
    if (stale) {
      assert.equal(state.setMember, undefined, 'obsolete membership must not update state');
      assert.equal(state.setMessages, undefined, 'obsolete chat must not paint a feed');
      assert.equal(profilesDone, false);
      assert.equal(overlap, false);
      continue;
    }
    assert.equal(overlap, (!mobileV2 || !worldChat) && member);
    assert.equal(profilesDone, member);
    assert.equal(state.setMessages[0]?.id, member ? 'post' : undefined);
    assert.equal(state.setV2Data?.newestId, member ? 'post' : undefined);
  }
});
