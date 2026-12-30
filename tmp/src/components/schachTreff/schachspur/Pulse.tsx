import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from '../../../services/supabase';
import { useOptionalLanguage } from '../../../context/LanguageContext';
import { GameViewer, MiniBoard } from '../v2/Stage2';
import type { ChatGameResult } from '../v2/core';
import { useSchachTreffCopy } from '../copy';
import { useSchachspurCopy } from './copy';
import { usePulseCopy } from './pulseCopy';
import './style.css';
import './pulse.css';

type Player = { name: string; id: string };
type Game = {
  key: string;
  white: Player;
  black: Player;
  control: string;
  match: string | null;
  fen?: string;
  at?: number;
  result?: string;
};
type Snapshot = {
  online: number;
  playing: number;
  games: number;
  today: number;
  yesterday: number;
  at: number;
  items: Game[];
};
const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' });
const tabs = ['players', 'now', 'played', 'archive', 'saved'] as const;
async function request(path: string, signal: AbortSignal) {
  const url = new URL('/api/pulse' + path, import.meta.env.VITE_SERVER_URL);
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) throw Error();
  const token = (await supabase.auth.getSession()).data.session?.access_token;
  if (!token) throw Error();
  const res = await fetch(url, {
    headers: { Authorization: 'Bearer ' + token },
    cache: 'no-store',
    redirect: 'error',
    credentials: 'omit',
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
  });
  if (!res.ok) throw Error();
  return res.json();
}
export default function Pulse({ closeMenu }: { closeMenu: () => void }) {
  const c = usePulseCopy();
  const [allowed, allow] = useState(false),
    [open, show] = useState(false);
  const [saved, save] = useState<string[]>([]);
  useEffect(() => {
    const a = new AbortController();
    request('/access', a.signal)
      .then((data) => {
        if (!a.signal.aborted && data?.owner === true) allow(true);
      })
      .catch(() => {});
    return () => a.abort();
  }, []);
  if (!allowed) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => {
          show(true);
          closeMenu();
        }}
      >
        {c.title}
      </button>
      {open &&
        createPortal(
          <Panel
            saved={saved}
            toggle={(key) =>
              save((old) => (old.includes(key) ? old.filter((x) => x !== key) : [...old, key]))
            }
            close={() => show(false)}
          />,
          document.body,
        )}
    </>
  );
}
function Panel({
  saved,
  toggle,
  close,
}: {
  saved: string[];
  toggle: (key: string) => void;
  close: () => void;
}) {
  const c = usePulseCopy(),
    s = useSchachspurCopy(),
    t = useSchachTreffCopy();
  const lang = useOptionalLanguage()?.language ?? 'de';
  const fmt = new Intl.DateTimeFormat(lang === 'ua' ? 'uk' : lang, {
    timeZone: 'Europe/Berlin',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  const ref = useRef<HTMLDialogElement>(null);
  const [data, set] = useState<Snapshot | null>(null),
    [failed, fail] = useState(false),
    [refresh, reload] = useState(0);
  const [tab, select] = useState<(typeof tabs)[number]>('players'),
    [query, search] = useState(''),
    [who, pick] = useState(''),
    [control, filter] = useState('');
  const [chosen, choose] = useState(''),
    [replay, view] = useState<ChatGameResult | null>(null),
    [bad, error] = useState(false);
  const item = data?.items.find((i) => i.key === chosen);
  const match = item?.match,
    player = item?.white.id;
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    const a = new AbortController();
    let timer = 0;
    async function load() {
      try {
        const x = await request('', a.signal);
        if (a.signal.aborted) return;
        if (
          !Array.isArray(x?.items) ||
          ![x.online, x.games, x.playing, x.today, x.yesterday, x.at].every(Number.isSafeInteger)
        )
          throw Error();
        set(x);
        fail(false);
        timer = window.setTimeout(load, 8000);
      } catch {
        if (!a.signal.aborted) {
          set(null);
          fail(true);
          choose('');
        }
      }
    }
    void load();
    return () => {
      a.abort();
      clearTimeout(timer);
    };
  }, [refresh]);
  useEffect(() => {
    if (!match || !player) return;
    const a = new AbortController();
    async function read() {
      try {
        const r = await supabase
          .rpc('schachspur_game', { p_user: player, p_match: match })
          .abortSignal(a.signal);
        if (a.signal.aborted) return;
        if (r.error || !r.data || r.data.match_id !== match) throw Error();
        view({ ...r.data, message_id: '', challenge_id: '' } as ChatGameResult);
      } catch {
        if (!a.signal.aborted) error(true);
      }
    }
    void read();
    return () => a.abort();
  }, [match, player]);
  function open(key: string) {
    view(null);
    error(false);
    choose(key);
  }
  const items = data?.items ?? [];
  const people = new Map<string, Player>();
  for (const i of items) for (const p of [i.white, i.black]) people.set(p.id, p);
  const matches = (p: Player) => p.name.toLowerCase().includes(query.trim().toLowerCase());
  const list = items.filter(
    (i) =>
      (!control || control === i.control) &&
      (!who || i.white.id === who || i.black.id === who) &&
      (matches(i.white) || matches(i.black)) &&
      (tab === 'now'
        ? !i.match
        : tab === 'played'
          ? i.at && calendar.format(i.at) === calendar.format(data?.at)
          : tab === 'saved'
            ? saved.includes(i.key)
            : tab === 'archive' && !who
              ? i.match
              : true),
  );
  function change(next: (typeof tabs)[number], id = '') {
    select(next);
    pick(id);
    filter('');
    search('');
    open('');
  }
  return (
    <dialog ref={ref} aria-label={c.title} className="schachspur-dialog pulse" onCancel={close}>
      <header>
        <div>
          <small>{c.qa}</small>
          <h2>{c.heading}</h2>
        </div>
        <button onClick={() => reload((v) => v + 1)} aria-label={c.refresh}>
          ↻
        </button>
        <button onClick={close} aria-label={t.close}>
          ×
        </button>
      </header>
      {failed ? (
        <p role="alert">
          {t.error} <button onClick={() => reload((v) => v + 1)}>{s.retry}</button>
        </p>
      ) : !data ? (
        <p role="status">{s.loading}</p>
      ) : (
        <>
          <dl className="schachspur-stats">
            {[
              [c.online, data.online],
              [c.playing, data.playing],
              [c.live, data.games],
              [c.today, data.today],
            ].map(([label, n]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{n}</dd>
              </div>
            ))}
          </dl>
          <footer>
            <span>
              {c.yesterday} · {data.yesterday}
            </span>
            <span>
              {c.updated} {fmt.format(data.at)} · Berlin
            </span>
          </footer>
          <div className="pulse-tabs">
            {tabs.map((k) => (
              <button key={k} aria-pressed={tab === k} onClick={() => change(k)}>
                {c[k]}
              </button>
            ))}
          </div>
          <p>{tab === 'saved' ? s.title + ' · ' + c.savedHint : c.scope}</p>
          <div className="pulse-tools">
            {who && <button onClick={() => change('players')}>{people.get(who)?.name} ×</button>}
            <input
              type="search"
              aria-label={c.search}
              placeholder={c.search}
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <select aria-label={s.control} value={control} onChange={(e) => filter(e.target.value)}>
              <option value="">{s.control}</option>
              {[...new Set(items.map((i) => i.control))].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </div>
          {!list.length ? (
            <p>{s.empty}</p>
          ) : tab === 'players' ? (
            <div className="schachspur-table-scroll">
              <table className="schachspur-table">
                <thead>
                  <tr>
                    {[c.players, s.visible, s.wins, s.draws, s.losses].map((x) => (
                      <th key={x}>{x}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {[...people.values()].filter(matches).map((p) => {
                    const games = list.filter((i) => i.white.id === p.id || i.black.id === p.id);
                    if (!games.length) return null;
                    const done = games.filter((i) => i.match),
                      wins = done.filter((i) => i.result === (p.id === i.white.id ? '1-0' : '0-1')).length,
                      draws = done.filter((i) => i.result === '1/2-1/2').length;
                    return (
                      <tr key={p.id}>
                        <td>
                          <button onClick={() => change('archive', p.id)}>
                            {p.name}
                            {done.length < games.length ? ' ●' : ''}
                          </button>
                        </td>
                        <td>{done.length}</td>
                        <td>{wins}</td>
                        <td>{draws}</td>
                        <td>{done.length - draws - wins}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="pulse-list">
              {list.map((i) => (
                <div key={i.key}>
                  <button onClick={() => open(i.key)}>
                    <strong>
                      {i.white.name} – {i.black.name}
                    </strong>
                    <small>
                      {i.at ? fmt.format(i.at) : c.now} · {i.control} · {i.result || c.delay}
                    </small>
                  </button>
                  <button
                    aria-pressed={saved.includes(i.key)}
                    title={saved.includes(i.key) ? c.remove : c.save}
                    aria-label={saved.includes(i.key) ? c.remove : c.save}
                    onClick={() => toggle(i.key)}
                  >
                    {saved.includes(i.key) ? '★' : '☆'}
                  </button>
                </div>
              ))}
            </div>
          )}
          {item && (
            <section>
              <button onClick={() => open('')}>← {s.back}</button>
              <button aria-pressed={saved.includes(chosen)} onClick={() => toggle(chosen)}>
                {saved.includes(chosen) ? c.remove : c.save}
              </button>
              {match ? (
                bad ? (
                  <p role="alert">{s.gameUnavailable}</p>
                ) : replay?.match_id === match ? (
                  <GameViewer key={match} game={replay} archive onClose={() => open('')} />
                ) : (
                  <p>{s.loading}</p>
                )
              ) : (
                <>
                  <h3>
                    {item.white.name} – {item.black.name}
                  </h3>
                  <p>{c.delay}</p>
                  {item.fen ? (
                    <MiniBoard fen={item.fen} size={350} coordinates label={c.live} />
                  ) : (
                    <p role="status">{c.wait}</p>
                  )}
                </>
              )}
            </section>
          )}
        </>
      )}
    </dialog>
  );
}
