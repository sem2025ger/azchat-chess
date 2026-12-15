import { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { supabase } from '../../../../services/supabase';
import { MiniBoard, useOpenAnalysis } from '../Stage2';
import { useV2Copy2 } from '../copy2';
import { useVoiceCopy } from './copy';
import { clock, timeline, plyAt, type Review } from './timeline';
import './voice.css';
export function Player({ review, preview }: { review: Review; preview?: Blob }) {
  const t = useVoiceCopy();
  const c = useV2Copy2();
  const open = useOpenAnalysis();
  const line = useMemo(() => {
    try {
      return timeline(review);
    } catch {
      return null;
    }
  }, [review]);
  const audio = useRef<HTMLAudioElement>(null);
  const [ms, setMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [rate, setRate] = useState(1);
  const { moves, duration_ms: end } = review;
  const ply = plyAt(moves, ms);
  useEffect(() => {
    const a = audio.current;
    return () => {
      if (a) {
        a.pause();
        if (a.src.startsWith('blob:')) URL.revokeObjectURL(a.src);
        a.removeAttribute('src');
      }
    };
  }, []);
  useEffect(() => {
    if (!playing) return;
    let id = 0;
    function tick() {
      const a = audio.current;
      if (a && !a.paused) {
        setMs(Math.min(end, Math.floor(a.currentTime * 1000)));
        id = requestAnimationFrame(tick);
      }
    }
    tick();
    return () => cancelAnimationFrame(id);
  }, [playing, end]);
  async function toggle() {
    const a = audio.current!;
    if (!a.paused) {
      a.pause();
      return;
    }
    setBusy(true);
    setFailed(false);
    try {
      if (!a.src) {
        let blob = preview;
        if (!blob) {
          const { data, error } = await supabase.storage
            .from('schach-treff-voice')
            .createSignedUrl(review.audio_path, 120);
          if (error || !data) throw Error();
          const response = await fetch(data.signedUrl, { cache: 'no-store', referrerPolicy: 'no-referrer' });
          if (!response.ok) throw Error();
          blob = await response.blob();
        }
        if (!audio.current) return;
        a.src = URL.createObjectURL(blob);
      }
      a.currentTime = ms >= end ? 0 : ms / 1000;
      a.playbackRate = rate;
      await a.play();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  if (!line) return <span role="alert">{t.audioError}</span>;
  return (
    <div className="vr-card" data-ply={ply}>
      <audio
        ref={audio}
        preload="none"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setMs(end)}
        onError={() => setFailed(true)}
      />
      <MiniBoard
        fen={line.frames[ply]}
        size={216}
        label={t.title + ' ' + (moves[ply - 1]?.san || '')}
        coordinates
      />
      <div className="vr-track">
        {moves.map((m) => (
          <i key={m.t_ms} style={{ left: (100 * m.t_ms) / end + '%' }} />
        ))}
        <input
          aria-label={t.time}
          type="range"
          min={0}
          max={end}
          step={1}
          value={ms}
          onChange={(e) => {
            const value = +e.target.value;
            setMs(value);
            if (audio.current?.src) audio.current.currentTime = value / 1000;
          }}
        />
      </div>
      <div className="vr-controls">
        <button
          type="button"
          disabled={busy}
          aria-label={playing ? t.pause : preview ? t.listen : t.play}
          onClick={toggle}
        >
          {playing ? <Pause size={16} /> : <Play size={16} />}
          {preview && !playing ? t.listen : null}
        </button>
        <time>
          {clock(ms)} / {clock(end)}
        </time>
        <button
          type="button"
          aria-label={t.speed + ' ' + rate + '×'}
          onClick={() => {
            const r = rate === 1 ? 1.5 : 1;
            audio.current!.playbackRate = r;
            setRate(r);
          }}
        >
          {rate}×
        </button>
      </div>
      {failed && <span role="alert">{t.audioError}</span>}
      {!preview && (
        <button
          type="button"
          onClick={() =>
            open(
              moves.length ? { pgn: line.pgn, initialFen: review.start_fen, ply } : { fen: review.start_fen },
            )
          }
        >
          {c.openInAnalysis}
        </button>
      )}
    </div>
  );
}
