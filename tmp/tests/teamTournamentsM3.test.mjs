import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { createTournamentM3Api, tournamentsEnabled } from '../src/services/teamTournaments.ts';
import { nrwAuthReturnTarget } from '../src/lib/nrwAuthReturn.ts';

const event = '11111111-1111-4111-8111-111111111111';
const match = '22222222-2222-4222-8222-222222222222';
const signal = new AbortController().signal;
const tab = '/spieltag?tab=turniere';
const eventTarget = tab + '&tournament=' + event;
const invite = 'a'.repeat(64);
const inviteTarget = eventTarget + '&invite=' + invite;
const legacyReturns = { clubs: true, spieltag: true, preparation: true };
const returnsEnabled = { ...legacyReturns, tournaments: tournamentsEnabled('true') };

// Render the component with controlled hook updates and network responses.
async function withM3Component(name, api, check) {
  const path = '/src/components/teamTournaments/' + name + '.tsx';
  const fixture = '/__m3_hooks.ts';
  const vite = await createServer({
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false }, appType: 'custom',
    plugins: [{
      name: 'm3-component-fixture',
      enforce: 'pre',
      resolveId(id, importer) {
        if (id === fixture) return fixture;
        if (importer?.endsWith(path) && ['../../context/AuthContext',
          '../../context/LanguageContext', '../../services/teamTournaments'].includes(id)) return fixture;
      },
      transform(code, id) {
        if (id.endsWith(path)) return code.replace("from 'react'", "from '" + fixture + "'");
      },
      load(id) {
        if (id !== fixture) return;
        return `
          const state = [];
          const dependencies = [];
          const cleanups = [];
          const effects = [];
          let cursor = 0;
          let api;
          export const setApi = value => { api = value; };
          export const createTournamentM3Api = () => api;
          export const createTournamentApi = () => api;
          export const useAuth = () => ({ session: { access_token: 'fixture-token', user: { id: '${event}' } } });
          export const useLanguage = () => ({ language: 'en' });
          export const useCallback = fn => fn;
          export const useRef = initial => useState({ current: initial })[0];
          export function useState(initial) {
            const i = cursor++;
            if (!(i in state)) state[i] = initial;
            return [state[i], next => { state[i] = typeof next === 'function' ? next(state[i]) : next; }];
          }
          export function useEffect(effect, deps) {
            const i = cursor++;
            if (!dependencies[i] || deps.some((dep, index) => !Object.is(dep, dependencies[i][index]))) {
              dependencies[i] = deps;
              effects.push(() => { cleanups[i]?.(); cleanups[i] = effect(); });
            }
          }
          export function render(component) {
            cursor = 0;
            return component();
          }
          export function runEffects() {
            for (const effect of effects.splice(0)) effect();
          }
        `;
      },
    }],
  });
  try {
    const hooks = await vite.ssrLoadModule(fixture);
    hooks.setApi(api);
    await check(await vite.ssrLoadModule(path), hooks);
  } finally { await vite.close(); }
}

function findElement(element, predicate) {
  if (Array.isArray(element)) {
    for (const child of element) {
      const found = findElement(child, predicate);
      if (found) return found;
    }
    return;
  }
  if (!element?.props) return;
  return predicate(element) ? element : findElement(element.props.children, predicate);
}

test('My tournament keeps the board rendered while a report refresh is pending', async () => {
  const board = {
    tournament_id: event, match_id: match, tournament_name: 'Fixture Cup', round_no: 1,
    board_no: 1, side: 'white', opponent: 'Fixture opponent', result: 'pending',
    status: 'pending', confirmed: false,
  };
  const refresh = Promise.withResolvers();
  let fetches = 0;
  const reports = [];
  const api = {
    myBoard: async () => {
      if (++fetches === 1) return { board };
      if (fetches === 2) return refresh.promise;
      return { board: null };
    },
    report: async (_, action, result) => { reports.push({ action, result }); },
  };
  await withM3Component('MyTournamentCard', api, async ({ default: Card }, hooks) => {
    const render = () => hooks.render(() => {
      const card = Card();
      return typeof card?.type === 'function' ? card.type(card.props) : card;
    });
    assert.equal(render(), null);
    hooks.runEffects();
    await new Promise(setImmediate);

    const original = render();
    findElement(original, element => element.props['aria-label'] === 'Win').props.onClick();
    await new Promise(setImmediate);
    render();
    hooks.runEffects();
    assert.equal(fetches, 2);
    assert.deepEqual(reports, [{ action: 'report', result: '1-0' }]);
    const duringRefresh = render();
    assert.equal(duringRefresh?.type, original.type);
    assert.match(renderToStaticMarkup(duringRefresh), /Fixture opponent/);

    refresh.resolve({ board: { ...board, result: '1-0', status: 'confirmed', confirmed: true } });
    await new Promise(setImmediate);
    const updated = render();
    assert.match(renderToStaticMarkup(updated), /Result confirmed/);

    findElement(updated, element => element.type === 'button').props.onClick();
    render();
    hooks.runEffects();
    await new Promise(setImmediate);
    assert.equal(render(), null);
  });
});

test('M3 captain sees the highest-priority reason the lineup cannot be submitted', async () => {
  const players = [event, match, 'third', 'fourth'];
  const api = {
    event: async () => ({
      id: event, name: 'Fixture Cup', status: 'registration', board_count: 4,
      starts_at: new Date(Date.now() + 7200000).toISOString(),
      registration_deadline: new Date(Date.now() + 3600000).toISOString(),
      remaining_spots: 2, max_teams: 2, teams: [],
      entries: [{ id: 'entry', captain_id: event, club_name: 'Fixture Club' }],
      lineups: players.map((player_id, index) => ({
        entry_id: 'entry', board_no: index + 1, player_id, consented_at: null,
      })),
    }),
  };
  await withM3Component('TeamTournamentsM3Panel', api, async ({ M3EventPanel }, hooks) => {
    const { tournamentCopy } = await import('../src/components/teamTournaments/copy.ts');
    const tr = tournamentCopy('en');
    const render = () => hooks.render(() => M3EventPanel({
      tr, id: event, token: 'fixture-token', userId: event,
    }));
    render();
    hooks.runEffects();
    await new Promise(setImmediate);

    const verifyHint = text => {
      const panel = render();
      const submit = findElement(panel, element =>
        element.type === 'button' && element.props.children === tr('m3Submit'));
      const hint = findElement(panel, element => element.props.role === 'status');
      assert.equal(submit.props.disabled, true);
      assert.equal(hint?.props.children, text);
      return panel;
    };
    const click = (panel, label) => findElement(panel, element =>
      element.props['aria-label'] === label).props.onClick();
    click(verifyHint('Awaiting player consent'), tr('m3MoveDown') + ' 1');
    click(verifyHint('Save the draft first.'), tr('m3RemovePlayer') + ' 4');
    click(render(), tr('m3RemovePlayer') + ' 3');
    click(render(), tr('m3RemovePlayer') + ' 2');
    verifyHint('Players in the lineup 1 / 4');
  });
});

test('captain sees the official lineup separately while a complete revision awaits submission', async () => {
  const tr = (await import('../src/components/teamTournaments/copy.ts')).tournamentCopy('en');
  const rows = (ids) => ids.map((player_id, index) => ({
    entry_id: 'entry', player_id, board_no: index + 1, consented_at: '2026-12-01T16:00:00Z',
  }));
  const calls = [];
  const api = {
    event: async () => ({
      id: event, name: 'Bochum fixture', status: 'registration', board_count: 2,
      starts_at: new Date(Date.now() + 7200000).toISOString(),
      registration_deadline: new Date(Date.now() + 3600000).toISOString(),
      remaining_spots: 0, max_teams: 2, teams: [],
      entries: [{ id: 'entry', captain_id: event, club_name: 'North', submitted_at: '2026-12-01T16:00:00Z', revision_pending: true }],
      profiles: [{ id: 'old', username: 'Official player' }, { id: 'new', username: 'Draft player' }],
      lineups: rows(['old', event]),
      revision_lineups: rows([event, 'new']),
    }),
    lineupAction: async (_, action) => { calls.push(action); },
  };
  await withM3Component('TeamTournamentsM3Panel', api, async ({ M3EventPanel }, hooks) => {
    const render = () => hooks.render(() => M3EventPanel({ tr, id: event, token: 'fixture-token', userId: event }));
    render();
    hooks.runEffects();
    await new Promise(setImmediate);
    const panel = render();
    const html = renderToStaticMarkup(panel);
    assert.match(html, /Submitted lineup \(official\)<\/p><ol[^>]*><li>Official player/);
    assert.match(html, /Draft changes not yet submitted<\/p><ol[^>]*>.*Draft player/);
    const submit = findElement(panel, element => element.type === 'button' && element.props.children === tr('m3SubmitRevision'));
    assert.equal(submit.props.disabled, false);
    submit.props.onClick();
    await new Promise(setImmediate);
    assert.deepEqual(calls, ['submit-revision']);
  });
});

test('M3 availability refers to teams in every locale', async () => {
  const { tournamentCopy } = await import('../src/components/teamTournaments/copy.ts');
  for (const [language, teamLabel] of Object.entries({
    de: 'Mannschaften', en: 'team', az: 'Komandalar', tr: 'Takımlar', ua: 'команд', ru: 'команд',
  })) {
    assert.ok(tournamentCopy(language)('m3Spots').includes(teamLabel), language);
  }
});

test('M3 typed API transmits authenticated no-store actions; denies unsafe values', async () => {
  const calls = [];
  const api = createTournamentM3Api('https://qa.example', 'fixture-token', async (url, options) => {
    calls.push({ url: new URL(url), ...options });
    return Response.json({ id: event, status: 'registration', users: [] });
  });
  await api.create({ name: 'Fixture', start_time: '2026-11-10T20:00',
    registration_deadline: '2026-11-09T20:00', boards_per_team: 4, min_teams: 2, max_teams: 4 }, signal);
  await api.invite(event, 'Fixture Club', signal);
  await api.redeem(event, 'a'.repeat(64), signal);
  await api.lineup(event, [event], signal);
  await api.consent(event, event, signal);
  await api.userSearch('check_user', signal);
  await api.boardAction(event, match, 1, 'report', '1-0', null, signal);
  assert.equal(calls.length, 7);
  assert.ok(calls.every(call => call.headers.Authorization === 'Bearer fixture-token' && call.cache === 'no-store'));
  assert.equal(calls[0].url.pathname, '/api/team-tournaments/self-service');
  assert.equal(calls[5].url.searchParams.get('q'), 'check_user');
  assert.equal(calls[6].url.pathname, '/api/team-tournaments/'+event+'/matches/'+match+'/boards/1/m3/report');
  assert.deepEqual(JSON.parse(calls[6].body), { result: '1-0', reason: null });
  assert.throws(() => createTournamentM3Api('https://qa.example', ''), {code:'authentication_required'});
  assert.throws(() => createTournamentM3Api('https://attacker:password@qa.example', 'token'), {code:'configuration'});
  assert.throws(() => api.lineup(event, ['../../../'], signal), {code:'invalid_input'});
  assert.throws(() => api.userSearch('%', signal), {code:'invalid_input'});
  assert.throws(() => api.boardAction(event, match, 17, 'report', '1-0', null, signal), {code:'invalid_input'});
});

test('tournament auth accepts only canonical return paths with the flag enabled', () => {
  for (const target of [tab, eventTarget, inviteTarget]) {
    assert.equal(nrwAuthReturnTarget(target, returnsEnabled), target);
    for (const flag of [undefined, 'false', '1', true]) {
      assert.equal(nrwAuthReturnTarget(target, { ...legacyReturns, tournaments: tournamentsEnabled(flag) }), null);
    }
  }

  const rejected = {
    'embedded CR': tab + '\r&tournament=' + event,
    'trailing CRLF': inviteTarget + '\r\n',
    'trailing line separator': inviteTarget + '\u2028',
    'extra parameter': inviteTarget + '&next=/profile',
    'duplicate parameter': eventTarget + '&tournament=' + event,
    'reordered parameters': '/spieltag?tournament=' + event + '&tab=turniere',
    'invite before tournament': tab + '&invite=' + invite + '&tournament=' + event,
    'invite without tournament': tab + '&invite=' + invite,
    'encoded slash': '%2fspieltag?tab=turniere',
    'encoded slash inside target': tab + '&tournament=%2f' + event,
    'absolute URL': 'https://chessaz.de' + inviteTarget,
    'protocol-relative URL': '//foreign.example' + inviteTarget,
    'backslash': '/\\spieltag?tab=turniere',
    'fragment': inviteTarget + '#extra',
    'non-v4 UUID': tab + '&tournament=' + event.replace('-4111-', '-5111-'),
    'invalid UUID variant': tab + '&tournament=' + event.replace('-8111-', '-7111-'),
    'uppercase UUID': tab + '&tournament=' + event.replace(/^1/, 'A'),
    'uppercase token': eventTarget + '&invite=' + invite.toUpperCase(),
    'short token': eventTarget + '&invite=' + invite.slice(1),
    'long token': inviteTarget + 'a',
  };
  for (const [reason, target] of Object.entries(rejected)) {
    assert.equal(nrwAuthReturnTarget(target, returnsEnabled), null, reason);
  }
});

test('tournament sign-in links round-trip through the ProfileScreen allowlist', async () => {
  const vite = await createServer({ optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false }, appType: 'custom' });
  try {
    const { tournamentSignInPath } = await vite.ssrLoadModule('/src/components/teamTournaments/TeamTournamentsTab.tsx');
    for (const [selected, search, expected] of [
      [null, '?tab=turniere', tab],
      [event, '?tab=turniere&tournament=' + event, eventTarget],
      [event, '?tab=turniere&tournament=' + event + '&invite=' + invite, inviteTarget],
      [event, '?invite=https://foreign.example', eventTarget],
      [null, '?invite=' + invite, tab],
      ['invalid-id', '?invite=' + invite, tab],
    ]) {
      const link = new URL(tournamentSignInPath(selected, search), 'https://fixture.invalid');
      assert.equal(link.pathname, '/profile');
      const target = link.searchParams.get('returnTo');
      assert.equal(target, expected);
      assert.equal(nrwAuthReturnTarget(target, returnsEnabled), target);
    }
  } finally { await vite.close(); }
});

test('M3 organizer form and board results use six existing locale translations without raw codes', async () => {
  const vite = await createServer({ optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false }, appType: 'custom' });
  try {
    const { M3Create, M3BoardStatus } = await vite.ssrLoadModule('/src/components/teamTournaments/TeamTournamentsM3Panel.tsx');
    const { tournamentCopy, tournamentErrorMessage } = await vite.ssrLoadModule('/src/components/teamTournaments/copy.ts');
    for (const language of ['de','en','az','tr','ua','ru']) {
      const tr = tournamentCopy(language);
      assert.ok(tr('m3Create') && tr('m3Consent') && tr('m3Disputes') && tr('myTournament'));
      for (const [code, label] of [
        ['event_full', 'm3Full'],
        ['invalid_invite', 'm3InvalidInvite'],
        ['lineup_incomplete', 'm3LineupIncomplete'],
        ['player_already_registered', 'm3DuplicatePlayer'],
        ['no_previous_lineup', 'm3NoPrevious'],
        ['revision_incomplete', 'm3LineupIncomplete'],
        ['revision_closed', 'm3RevisionClosed'],
        ['revision_missing', 'm3RevisionMissing'],
        ['round_time_order', 'm3RoundTimeOrder'],
        ['round_time_locked', 'm3RoundTimeLocked'],
        ['round_time_past', 'm3RoundTimePast'],
        ['idempotency_conflict', 'm3RequestConflict'],
      ]) {
        assert.equal(tournamentErrorMessage(code, tr), tr(label), language + ': ' + code);
      }
      for (const key of ['m3Pending','m3Reported','m3Confirmed','m3DisputedStatus',
        'm3Forfeit','m3Played','m3MoveUp','m3MoveDown','m3RemovePlayer','m3LineupCount','m3DraftNotSaved',
        'm3RoundInterval','m3RoundTime','m3SaveRoundTime','m3OfficialLineup','m3RevisionDraft','m3SubmitRevision']) {
        assert.ok(tr(key), language + ': ' + key);
      }
      const html = renderToStaticMarkup(createElement(M3Create, {
        tr, token: 'fixture', onCreated() {},
      }));
      assert.ok(html.includes(tr('m3Create')));
      assert.match(html, /name="boards_per_team"[^>]*value="4"/);
      assert.match(html, /name="min_teams"[^>]*value="2"/);
      assert.match(html, /name="max_teams"[^>]*value="4"/);
      assert.match(html, /type="datetime-local"/);
      assert.match(html, /<input(?=[^>]*name="round_interval_minutes")(?=[^>]*min="10")(?=[^>]*max="10080")[^>]*>/);
      for (const [status, label] of [
        [undefined, 'm3Pending'], ['pending', 'm3Pending'],
        ['reported', 'm3Reported'], ['confirmed', 'm3Confirmed'], ['disputed', 'm3DisputedStatus'],
      ]) {
        for (const [result, text] of [
          ['pending', ''], ['1-0', '1–0'], ['1/2-1/2', '½–½'], ['0-1', '0–1'],
          ['+/-', '+/−'], ['-/+', '−/+'], ['-/-', '−/−'],
        ]) {
          const board = renderToStaticMarkup(createElement(M3BoardStatus, { result, status, tr }));
          const visible = board.replace(/<[^>]*>/g, '');
          assert.equal(visible, (text ? text + ' · ' : '') + tr(label), language + ': ' + result + '/' + status);
          assert.doesNotMatch(visible, /\b(pending|reported|confirmed|disputed)\b/);
          assert.doesNotMatch(visible, /1\/2-1\/2/);
        }
      }
    }
  } finally { await vite.close(); }
});

test('M3 arbiter drafts are independent across boards and matches', async t => {
  const other = '33333333-3333-4333-8333-333333333333';
  const calls = [];
  const api = {
    event: async () => ({
      id: event, status: 'published', roles: [{ role: 'arbiter' }], teams: [], board_count: 2,
    }),
    workspace: async () => ({
      rounds: [], matches: [
        { id: match, boards: [{ board_no: 1 }, { board_no: 2 }] },
        { id: other, boards: [{ board_no: 1, confirmed: true }] },
      ],
    }),
    boardAction: async (...args) => {
      calls.push(args);
      if (args[2] === 2) throw new Error('idempotency_conflict');
    },
  };
  await withM3Component('TeamTournamentsM3Panel', api, async ({ M3EventPanel }, hooks) => {
    const { tournamentCopy } = await import('../src/components/teamTournaments/copy.ts');
    const tr = tournamentCopy('en');
    const render = () => hooks.render(() => M3EventPanel({
      tr, id: event, token: 'fixture-token', userId: event,
    }));
    render();
    hooks.runEffects();
    await new Promise(setImmediate);

    function form(id, number) {
      const section = findElement(render(), el => el.type === 'section' && el.key === id);
      const board = findElement(section, el => el.type === 'div' && el.key === String(number));
      const control = type => findElement(board, el => el.type === type).props;
      return { result: control('select'), reason: control('input'), button: control('button') };
    }
    const first = () => form(match, 1);
    const second = () => form(match, 2);
    const confirmed = () => form(other, 1);
    const values = board => [board.result.value, board.reason.value];
    function edit(board, result, reason) {
      board().result.onChange({ target: { value: result } });
      board().reason.onChange({ target: { value: reason } });
    }
    async function submit(board) {
      board().button.onClick();
      await new Promise(setImmediate);
      render();
      hooks.runEffects();
      await new Promise(setImmediate);
    }

    edit(first, '0-1', ' first ');
    await t.test('only the edited board changes and enables submission', () => {
      assert.equal(first().button.disabled, false);
      assert.deepEqual([values(second()), values(confirmed()), second().button.disabled],
        [['1-0', ''], ['1-0', ''], true]);
    });

    edit(second, '1/2-1/2', 'second');
    await submit(first);
    await t.test('decide sends and clears only the first draft', () => {
      assert.equal(calls.length, 1);
      assert.deepEqual(calls[0].slice(0, 6), [event, match, 1, 'decide', '0-1', 'first']);
      assert.deepEqual(values(first()), ['1-0', '']);
      assert.deepEqual(values(second()), ['1/2-1/2', 'second']);
    });

    edit(first, '0-1', 'new draft');
    await submit(second);
    await t.test('failed decision shows the error and retains both drafts', () => {
      assert.deepEqual(calls[1].slice(0, 6), [event, match, 2, 'decide', '1/2-1/2', 'second']);
      assert.equal(findElement(render(), el => el.props.role === 'alert').props.children, tr('m3RequestConflict'));
      assert.deepEqual(values(first()), ['0-1', 'new draft']);
      assert.deepEqual(values(second()), ['1/2-1/2', 'second']);
    });

    edit(confirmed, '0-1', 'correction');
    await submit(confirmed);
    await t.test('correct uses only the confirmed board in the other match', () => {
      assert.deepEqual(calls[2].slice(0, 6), [event, other, 1, 'correct', '0-1', 'correction']);
      assert.deepEqual(values(confirmed()), ['1-0', '']);
      assert.deepEqual(values(first()), ['0-1', 'new draft']);
      assert.deepEqual(values(second()), ['1/2-1/2', 'second']);
    });
  });
});
