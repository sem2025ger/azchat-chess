import { useState, useRef, useEffect } from 'react';
import type { ClubMessage } from '../../Moderation';
import { Chess, DEFAULT_POSITION } from 'chess.js';
import { Undo2 } from 'lucide-react';
import { loadAnalysisSession } from '../../../../utils/analysisSession';
import { supabase } from '../../../../services/supabase';
import { useSchachTreffCopy } from '../../copy';
import { MiniBoard } from '../Stage2';
import { canPickUp } from '../core';
import { useV2Copy2 } from '../copy2';
import { useVoiceCopy } from './copy';
import { clock, timeline, opus, type Step } from './timeline';
import { Player } from './Player';
function current() {
  const session = loadAnalysisSession();
  return (
    session.positionHistory[
      session.viewMoveIndex === -1 ? session.positionHistory.length - 1 : session.viewMoveIndex
    ] || DEFAULT_POSITION
  );
}
export function Recorder({
  club,
  initial,
  close,
  refresh,
  published,
}: {
  club: string;
  initial: string;
  close: () => void;
  published: (message: ClubMessage) => void;
  refresh: () => Promise<unknown>;
}) {
  const t = useVoiceCopy(),
    c = useV2Copy2(),
    chat = useSchachTreffCopy();
  const dialog = useRef<HTMLDialogElement>(null);
  const session = useRef<{ start: number; stop: () => void; dispose: () => void } | null>(null);
  const [base, setBase] = useState(() => initial || current());
  const [line, setLine] = useState<(Step & { fen: string })[]>([]);
  const [selected, select] = useState<string | null>(null);
  const [ms, time] = useState(0);
  const [blob, save] = useState<Blob | null>(null);
  const [phase, set] = useState<'idle' | 'waiting' | 'recording' | 'ready' | 'sending'>('idle');
  const [error, warn] = useState('');
  const raw = useRef(false);
  const attempted = useRef(false);
  const pending = useRef(false);
  const [retrying, setRetrying] = useState(false);
  const live = phase === 'recording';
  const fen = line.at(-1)?.fen || base;
  const review = {
    start_fen: base,
    moves: line.map(({ uci, san, t_ms }) => ({ uci, san, t_ms })),
    duration_ms: ms,
    mime: blob?.type || opus,
    audio_path: '',
  };
  useEffect(() => {
    dialog.current?.showModal();
    return () => {
      session.current?.dispose();
    };
  }, []);
  async function record() {
    set('waiting');
    warn('');
    time(0);
    setLine([]);
    select(null);
    attempted.current = false;
    save(null);
    let stream: MediaStream | undefined;
    const release = () => stream?.getTracks().forEach((track) => track.stop());
    try {
      const mime = [opus, 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported(m));
      if (!mime) throw Error();
      try {
        // The server denoises once. Browser suppression, and the phone-call path that echo
        // cancellation selects on Android, thin the voice first. Nothing plays while recording.
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true, channelCount: 1 },
        });
        raw.current = true;
      } catch (error) {
        if (!(
          error &&
          typeof error === 'object' &&
          'name' in error &&
          error.name === 'OverconstrainedError'
        )) {
          throw error;
        }
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        raw.current = false;
      }
      if (!dialog.current || document.hidden) {
        set('idle');
        release();
        return;
      }
      const rec = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 64000 });
      const parts: Blob[] = [];
      let size = 0,
        broken = false,
        aborted = false;
      const start = performance.now();
      const elapsed = () => Math.min(90000, Math.max(1, Math.floor(performance.now() - start)));
      let duration = 0;
      const stop = () => {
        document.removeEventListener('visibilitychange', onVisibility);
        clearInterval(timer);
        clearTimeout(limit);
        if (rec.state === 'recording') {
          duration = elapsed();
          rec.stop();
        }
        release();
      };
      const onVisibility = () => {
        if (document.hidden) stop();
      };
      document.addEventListener('visibilitychange', onVisibility);
      const timer = setInterval(() => time(elapsed()), 100);
      const limit = setTimeout(stop, 89900);
      session.current = {
        start,
        stop,
        dispose: () => {
          aborted = true;
          stop();
        },
      };
      rec.ondataavailable = (e) => {
        size += e.data.size;
        if (size > 2000000) {
          broken = true;
          stop();
        } else parts.push(e.data);
      };
      rec.onerror = () => {
        broken = true;
        stop();
      };
      rec.onstop = () => {
        stop();
        session.current = null;
        if (aborted) return;
        if (broken || !size || !duration) {
          warn(t.micError);
          set('idle');
          return;
        }
        time(duration);
        save(new Blob(parts, { type: mime }));
        set('ready');
      };
      rec.start(500);
      set('recording');
    } catch {
      session.current?.dispose();
      release();
      warn(t.micError);
      set('idle');
    }
  }
  function pick(square: string) {
    if (!session.current || line.length >= 120) return;
    if (selected) {
      const game = new Chess(fen);
      const move = game
        .moves({ verbose: true })
        .find((m) => m.from === selected && m.to === square && (!m.promotion || m.promotion === 'q'));
      if (move) {
        const t_ms = Math.max(
          (line.at(-1)?.t_ms ?? -1) + 1,
          Math.floor(performance.now() - session.current.start),
        );
        if (t_ms <= 90000) setLine([...line, { uci: move.lan, san: move.san, fen: move.after, t_ms }]);
        select(null);
        return;
      }
    }
    select(selected !== square && canPickUp(fen, square) ? square : null);
  }
  async function send() {
    if (!blob || phase !== 'ready' || pending.current) return;
    pending.current = true;
    setRetrying(attempted.current);
    set('sending');
    warn('');
    try {
      timeline(review);
      const token = (await supabase.auth.getSession()).data.session?.access_token;
      const url = new URL('/api/schach-treff/voice', import.meta.env.VITE_SERVER_URL);
      if (!token || !(url.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(url.hostname)))
        throw Error();
      const body = new FormData();
      body.append('review', JSON.stringify({ ...review, club_id: club, ...(raw.current && { capture: 'raw' }) }));
      body.append('audio', blob, review.mime === opus ? 'review.webm' : 'review.mp4');
      for (let attempt = 0; attempt < 2; attempt++) {
        if (!dialog.current) return;
        // A separate route prevents automatic replay against a pre-idempotency API.
        const target = url.href + (attempted.current ? '/retry' : '');
        attempted.current = true;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 65000);
        const result = await fetch(target, {
          method: 'POST',
          signal: controller.signal,
          redirect: 'error',
          headers: { Authorization: 'Bearer ' + token },
          body,
        })
          .then(async (result) => ({
            status: result.status,
            message: result.status === 201 ? await result.json().catch(() => null) : null,
          }))
          .catch(() => null)
          .finally(() => clearTimeout(timer));
        if (result?.status === 201 || result?.status === 200) {
          const message = result.message;
          if (!dialog.current) return;
          if (message?.id && message.club_id === club && message.kind === 'voice') published(message);
          close();
          void refresh().catch(() => false);
          return;
        }
        if (result && [400, 413, 422].includes(result.status)) {
          warn(t.invalid);
          set('ready');
          return;
        }
        if (attempt || (result && ![408, 429, 502, 503, 504].includes(result.status))) break;
        setRetrying(true);
        await new Promise((resolve) => setTimeout(resolve, 5200));
      }
      warn(t.unconfirmed);
      set('ready');
    } catch {
      warn(chat.error);
      set('ready');
    } finally {
      pending.current = false;
    }
  }
  return (
    <dialog
      ref={dialog}
      className="st2-player-dialog vr-dialog"
      aria-label={t.title}
      onCancel={(e) => {
        e.preventDefault();
        if (phase !== 'sending') close();
      }}
    >
      <div className="vr-header">
        <strong>{t.title}</strong>
        <time>
          {live && <b>● </b>}
          {clock(ms)} / 1:30
        </time>
      </div>
      <small>{t.notice}</small>
      {blob ? (
        <Player review={review} preview={blob} />
      ) : (
        <>
          <MiniBoard
            fen={fen}
            size={272}
            label={c.position}
            onSquare={live ? pick : undefined}
            selected={selected}
            coordinates
          />
          <small>{line.at(-1)?.san || c.boardHint}</small>
        </>
      )}
      {error && <div role="alert">{error}</div>}
      <div className="vr-controls">
        {live ? (
          <>
            <button
              type="button"
              aria-label={c.undoMove}
              disabled={!line.length}
              onClick={() => {
                setLine(line.slice(0, -1));
                select(null);
              }}
            >
              <Undo2 size={18} />
            </button>
            <button type="button" className="vr-main" onClick={() => session.current?.stop()}>
              ■ {t.stop}
            </button>
          </>
        ) : (
          <>
            {phase === 'idle' && base !== DEFAULT_POSITION && (
              <button onClick={() => setBase(DEFAULT_POSITION)}>{c.resetPosition}</button>
            )}
            <button
              type="button"
              className={blob ? '' : 'vr-main'}
              disabled={phase === 'waiting' || phase === 'sending'}
              onClick={record}
            >
              {blob ? (
                t.again
              ) : (
                <>
                  <b>●</b> {t.record}
                </>
              )}
            </button>
            {blob && (
              <button type="button" className="vr-main" disabled={phase === 'sending'} onClick={send}>
                {phase === 'sending' ? (retrying ? t.retrying : t.sending) : chat.send}
              </button>
            )}
          </>
        )}
        <button type="button" disabled={phase === 'sending'} onClick={close}>
          {chat.cancel}
        </button>
      </div>
    </dialog>
  );
}
