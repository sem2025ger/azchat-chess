import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { ChevronsLeft, ChevronLeft, ChevronRight, ChevronsRight, CheckCircle2, CircleHelp } from 'lucide-react';
import ChessBoard from '../components/ChessBoard';
import { useLanguage } from '../context/LanguageContext';
import { puzzleCopy } from '../puzzles/copy';
import { loadPuzzlePool } from '../puzzles/catalog';
import { LEVELS, THEMES, SERIES_LENGTH, berlinDay, decodePuzzle, gameAt, newAttempt, attemptMove, opponentReply, reveal, reviewAt, hintSquare, terminal, pickSeries, validSeries, type Attempt, type Level, type Theme, type Selection, type SavedSeries, type Puzzle, type Outcome } from '../puzzles/core';
import './PuzzlesScreen.css';

const LAST_KEY = 'chessaz.puzzles.v1.lastSeries';
const DAY_KEY = 'chessaz.puzzles.v1.solvedToday';
type Daily = { date: string; ids: string[] };
type Series = SavedSeries & { puzzles: Puzzle[]; index: number; outcomes: Outcome[] };

function storedLast(): SavedSeries | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(LAST_KEY) ?? 'null');
    return validSeries(value) ? value : null;
  } catch { return null; }
}
function storedDaily(): Daily {
  const date = berlinDay();
  try {
    const value = JSON.parse(localStorage.getItem(DAY_KEY) ?? 'null') as Daily | null;
    if (value?.date === date && Array.isArray(value.ids)) return { date, ids: [...new Set(value.ids.filter(id => typeof id === 'string'))] };
  } catch { /* local storage can be disabled */ }
  return { date, ids: [] };
}
function remember(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* training is still usable in memory */ }
}

export default function PuzzlesScreen() {
  const { language } = useLanguage();
  const copy = puzzleCopy(language);
  const [last, setLast] = useState(storedLast);
  const [selection, setSelection] = useState<Selection>(() => {
    const previous = storedLast();
    return previous ? { level: previous.level, theme: previous.theme } : { level: 'beginner', theme: 'mixed' };
  });
  const [daily, setDaily] = useState(storedDaily);
  const [series, setSeries] = useState<Series | null>(null);
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const liveAttempt = useRef<Attempt | null>(null);
  const request = useRef(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [finished, setFinished] = useState(false);
  const [failedRepeat, setFailedRepeat] = useState<SavedSeries | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => { remember(DAY_KEY, daily); }, [daily]);
  useEffect(() => {
    const refresh = () => setDaily(previous => previous.date === berlinDay() ? previous : storedDaily());
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, []);

  const setPosition = (next: Attempt | null) => {
    liveAttempt.current = next;
    setAttempt(next);
  };
  const reset = (next: Selection) => {
    request.current++;
    setSelection(next);
    setSeries(null);
    setPosition(null);
    setFinished(false);
    setError(false);
    setFailedRepeat(null);
    setLoading(false);
  };
  const start = async (repeat: SavedSeries | null = null) => {
    const nonce = ++request.current;
    const mode: Selection = repeat ? { level: repeat.level, theme: repeat.theme } : selection;
    setLoading(true);
    setError(false);
    setFailedRepeat(repeat);
    try {
      const pool = await loadPuzzlePool(mode.level);
      if (!mounted.current || request.current !== nonce) return;
      const available = pool.byTheme[mode.theme];
      const samePrevious = last?.level === mode.level && last.theme === mode.theme ? last.ids : [];
      const ids = repeat ? repeat.ids : pickSeries(available, samePrevious);
      if (!ids.every(id => available.includes(id) && pool.rows[id])) throw new Error('Series is no longer available');
      const puzzles = ids.map(id => decodePuzzle(id, pool.rows[id]));
      const descriptor = { ...mode, ids };
      setLast(descriptor);
      remember(LAST_KEY, descriptor);
      setSelection(mode);
      setSeries({ ...descriptor, puzzles, index: 0, outcomes: [] });
      setPosition(newAttempt(puzzles[0]));
      setFinished(false);
      setFailedRepeat(null);
    } catch {
      if (mounted.current && request.current === nonce) setError(true);
    } finally {
      if (mounted.current && request.current === nonce) setLoading(false);
    }
  };

  function commitAttempt(next: Attempt) {
    const previous = liveAttempt.current;
    setPosition(next);
    if (!terminal(previous) && terminal(next)) {
      setSeries(active => active ? { ...active, outcomes: [...active.outcomes, next.phase] } : active);
      if (next.phase === 'solved') {
        setDaily(previousDay => {
          const date = berlinDay();
          const ids = previousDay.date === date ? previousDay.ids : [];
          const value = { date, ids: ids.includes(next.puzzle.id) ? ids : [...ids, next.puzzle.id] };
          return value;
        });
      }
    }
  }

  useEffect(() => {
    if (attempt?.phase !== 'reply') return;
    const timer = window.setTimeout(() => {
      if (liveAttempt.current !== attempt) return;
      const next = opponentReply(attempt);
      liveAttempt.current = next;
      setAttempt(next);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [attempt]);

  const board = useMemo(() => attempt ? gameAt(attempt.puzzle, attempt.played, terminal(attempt) ? attempt.review : attempt.played.length) : new Chess(), [attempt]);
  const puzzle = attempt?.puzzle;
  const orientation = useMemo(() => puzzle ? gameAt(puzzle, []).turn() : 'w', [puzzle]);
  const canReview = terminal(attempt);
  const completed = series?.outcomes.length ?? 0;
  const solved = series?.outcomes.filter(x => x === 'solved').length ?? 0;
  const active = attempt?.phase === 'active' && !loading && !finished;
  const onMove = (from: string, to: string, promotion?: string) => {
    const current = liveAttempt.current;
    if (!current || !active) return false;
    const result = attemptMove(current, from, to, promotion);
    commitAttempt(result.attempt);
    return result.accepted;
  };
  const changeReview = (cursor: number) => {
    if (liveAttempt.current) setPosition(reviewAt(liveAttempt.current, cursor));
  };
  const next = () => {
    if (!series || !terminal(liveAttempt.current)) return;
    if (series.index === SERIES_LENGTH - 1) { setFinished(true); return; }
    const index = series.index + 1;
    setSeries({ ...series, index });
    setPosition(newAttempt(series.puzzles[index]));
  };
  const status = loading ? copy.loading : error ? copy.error : finished ? copy.complete :
    !attempt ? copy.ready : attempt.phase === 'reply' ? copy.opponentReply :
    attempt.phase === 'solved' ? copy.solved : attempt.phase === 'revealed' ? copy.revealed :
    attempt.feedback === 'wrong' ? copy.wrong : attempt.feedback === 'correct' ? copy.correct :
    `${copy.yourTurn}: ${orientation === 'w' ? copy.white : copy.black}`;
  const statusTone = error || attempt?.feedback === 'wrong' ? 'wrong' :
    attempt?.phase === 'solved' || attempt?.feedback === 'correct' ? 'correct' : 'neutral';

  return (
    <section className="puzzles-page" data-puzzles-screen="" aria-label={copy.nav}>
      <div className="puzzles-workspace">
        <div className="puzzles-board-column">
          <div className="puzzles-board-top">
            <h1>{copy.heading}</h1>
            <span className="puzzles-board-context">{series ? `${copy[series.level]} · ${copy[series.theme]}` : copy.preview}</span>
          </div>
          <div className="puzzles-board-group">
            <div className="puzzles-side"><span className={`puzzles-color ${orientation === 'w' ? 'black' : 'white'}`} />{orientation === 'w' ? copy.black : copy.white}</div>
            <div className="puzzles-board-frame" data-puzzle-board="" data-puzzle-id={attempt?.puzzle.id}>
              <ChessBoard className="!p-0 !border-none" game={board} orientation={orientation}
                overrideBoardTheme="Classic Wood" homeBlackInk homeChessComPalette={import.meta.env.VITE_HOME_CHESSCOM_PIECES === 'true'}
                showCoordinates markInsideCoordinates
                highlightedSquares={attempt ? hintSquare(attempt) : []}
                readOnly={!active} onMove={onMove} />
            </div>
            <div className="puzzles-side bottom"><span className={`puzzles-color ${orientation === 'w' ? 'white' : 'black'}`} />{orientation === 'w' ? copy.white : copy.black}
              {attempt && <span className="puzzles-board-turn">{copy.yourTurn}: {board.turn() === 'w' ? copy.white : copy.black}</span>}
            </div>
            <nav className="puzzles-move-nav" aria-label={copy.moveNavigation} data-puzzle-moves="">
              {([
                [copy.first, ChevronsLeft, 0, !canReview || attempt.review === 0],
                [copy.previous, ChevronLeft, (attempt?.review ?? 0) - 1, !canReview || attempt.review === 0],
                [copy.forward, ChevronRight, (attempt?.review ?? 0) + 1, !canReview || attempt.review === attempt.played.length],
                [copy.last, ChevronsRight, attempt?.played.length ?? 0, !canReview || attempt.review === attempt.played.length],
              ] as const).map(([label, Icon, cursor, disabled]) => <button key={label} type="button" className="puzzles-button" aria-label={label} title={label} disabled={disabled} onClick={() => changeReview(cursor)}><Icon size={20} aria-hidden="true" /></button>)}
            </nav>
          </div>
        </div>

        <div className="puzzles-panel" data-puzzle-panel="">
          <fieldset>
            <legend>{copy.difficulty}</legend>
            <div className="puzzles-levels">
              {LEVELS.map(level => <button key={level} data-level={level} type="button" className="puzzles-button" aria-pressed={selection.level === level} disabled={loading} onClick={() => selection.level !== level && reset({ ...selection, level: level as Level })}>{copy[level]}</button>)}
            </div>
          </fieldset>
          <fieldset>
            <legend>{copy.theme}</legend>
            <div className="puzzles-themes">
              {THEMES.map(theme => <button type="button" key={theme} data-theme={theme} aria-pressed={selection.theme === theme} className={`puzzles-button ${theme === 'mixed' ? 'puzzles-mixed' : ''}`} disabled={loading} onClick={() => selection.theme !== theme && reset({ ...selection, theme: theme as Theme })}>{copy[theme]}</button>)}
              <button type="button" className="puzzles-button puzzles-studies" disabled>{copy.studies}</button>
            </div>
          </fieldset>
          <button type="button" className={series && !finished && !error ? "puzzles-button puzzles-new-series" : "puzzles-primary"} data-puzzle-start="" disabled={loading} onClick={() => void start(error ? failedRepeat : null)}>{error ? copy.retry : finished || series ? copy.newSeries : copy.start}</button>
          <div className="puzzles-progress">
            <div className="puzzles-progress-label">
              <span>{series && !finished ? `${copy.series} ${series.index + 1}` : copy.completed}</span>
              <strong data-puzzle-progress="">{completed} / {SERIES_LENGTH}</strong>
            </div>
            <progress aria-label={copy.completed} max={SERIES_LENGTH} value={completed} />
          </div>
          <div className="puzzles-feedback" data-tone={statusTone} role={error ? 'alert' : 'status'} aria-live="polite">
            <span className="puzzles-feedback-icon" aria-hidden="true">{attempt?.phase === 'solved' ? <CheckCircle2 size={17}/> : <CircleHelp size={17}/>}</span>
            <span>{status}{finished && <strong> · {copy.solvedOf} {solved} / {SERIES_LENGTH}</strong>}</span>
          </div>
          {finished ? (
            <button type="button" className="puzzles-button puzzles-repeat" data-puzzle-repeat="" disabled={loading || !last} onClick={() => last && void start(last)}>{copy.repeat}</button>
          ) : (
            <div className="puzzles-actions">
              <button type="button" className="puzzles-button" data-puzzle-hint="" disabled={!active || !attempt || attempt.hint} onClick={() => liveAttempt.current && setPosition({ ...liveAttempt.current, hint: true })}>{copy.hint}</button>
              <button type="button" className="puzzles-button" data-puzzle-reveal="" disabled={!active} onClick={() => liveAttempt.current && commitAttempt(reveal(liveAttempt.current))}>{copy.solution}</button>
              <button type="button" className="puzzles-button puzzles-next" data-puzzle-next="" disabled={!canReview || loading} onClick={next}>{series?.index === SERIES_LENGTH - 1 ? copy.finish : copy.next}</button>
            </div>
          )}
          {!series && last && !finished && (
            <button type="button" className="puzzles-button puzzles-repeat" data-puzzle-repeat="" disabled={loading} onClick={() => void start(last)}>{copy.repeat}</button>
          )}
          <div className="puzzles-footer">
            <span>{copy.scoreToday}</span><strong data-puzzle-today="">{daily.ids.length}</strong>
          </div>
          <a className="puzzles-source" href="https://database.lichess.org/#puzzles" target="_blank" rel="noreferrer">{copy.source}</a>
        </div>
      </div>
    </section>
  );
}
