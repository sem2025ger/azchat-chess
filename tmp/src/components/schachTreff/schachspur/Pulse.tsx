import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from '../../../services/supabase';
import { SchachspurHistory } from './History';
import { useSchachTreffCopy } from '../copy';
import { useSchachspurCopy } from './copy';
import { usePulseCopy } from './pulseCopy';
import './style.css';
import './pulse.css';

type Player = { name: string; id: string; today: number };
const fields = ['online', 'playing', 'games', 'today', 'guests'] as const;
type Snapshot = Record<(typeof fields)[number], number> & {
  at: number;
  since: number;
  items: Player[];
};
const clock = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });
async function request(path: string, signal: AbortSignal) {
  const url = new URL('/api/pulse' + path, import.meta.env.VITE_SERVER_URL);
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) throw Error();
  const token = (await supabase.auth.getSession()).data.session?.access_token;
  if (!token) throw Error();
  const res = await fetch(url, {
    headers: { Authorization: 'Bearer ' + token },
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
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
      {open && createPortal(<Panel close={() => show(false)} />, document.body)}
    </>
  );
}
function Panel({ close }: { close: () => void }) {
  const c = usePulseCopy(), s = useSchachspurCopy(), t = useSchachTreffCopy();
  const [chosen, choose] = useState('');
  const ref = useRef<HTMLDialogElement>(null);
  const [data, set] = useState<Snapshot | null>(null),
    [failed, fail] = useState(false),
    [refresh, reload] = useState(0);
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
          !x.items.every((p: Player) => typeof p?.name === 'string' && typeof p.id === 'string' &&
            Number.isSafeInteger(p.today) && p.today >= 0) ||
          ![...fields.map(k => x[k]), x.at, x.since].every(Number.isSafeInteger)
        )
          throw Error();
        set(x);
        fail(false);
        timer = window.setTimeout(load, 20000);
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
  const player = data?.items.find(p => p.id === chosen);
  return (
    <dialog ref={ref} aria-label={c.title} className="schachspur-dialog pulse" onCancel={close}>
      <header>
        <div><small>ChessAZ · QA</small><h2>{c.title}</h2></div>
        {player && <button onClick={() => choose('')}>← {c.title}</button>}
        <button onClick={close} aria-label={t.close}>×</button>
      </header>
      {failed ? (
        <p role="alert">{t.error} <button onClick={() => reload(v => v + 1)}>{s.retry}</button></p>
      ) : !data ? <p role="status">{s.loading}</p> : player ? (
        <SchachspurHistory key={player.id} userId={player.id} username={player.name} />
      ) : (
        <>
          <dl className="schachspur-stats">
            {fields.map(k => <div key={k}><dt>{c[k]}</dt><dd>{data[k]}</dd></div>)}
            <div><dt>{c.visits}</dt><dd>{data.items.length}</dd></div>
          </dl>
          <p>{c.note} · {c.since} {clock.format(data.since)} – {clock.format(data.at)} · Europe/Berlin</p>
          <h3>{c.played} · {data.items.filter(p => p.today > 0).length}</h3>
          <div className="pulse-list">
            <table>
              <thead><tr><th scope="col">{c.players}</th><th scope="col">{c.count}</th></tr></thead>
              <tbody>
                {data.items.map(p => (
                  <tr key={p.id}>
                    <th scope="row"><button type="button" onClick={() => choose(p.id)}>{p.name} →</button></th>
                    <td>{p.today}</td>
                  </tr>
                ))}
                {!data.items.length && <tr><td colSpan={2}>—</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
    </dialog>
  );
}
