import Notation from '../components/Notation';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronLeft, ChevronRight, Copy, FastForward, Flag, Handshake, Rewind } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { REVIEW_BOARD_GUTTER, measureReviewLayout } from '../utils/reviewLayout';
import { mobileAnalysisCopy } from '../components/analysis/mobileAnalysisCopy';

export type GameScore = '1-0' | '0-1' | '1/2-1/2';
type Player = { color: 'w' | 'b'; name: string; flag?: string | null; clock?: string; active?: boolean };
type Props = {
  board: ReactNode;
  opponent: Player;
  self: Player;
  active: boolean;
  ready: boolean;
  history: string[];
  viewed: number;
  onPosition: (position: number) => void;
  canAct: boolean;
  /** Seconds left for the first move; without it the game is cancelled. */
  firstMove?: number | null;
  drawPending: boolean;
  onDraw: () => void;
  onResign: () => void;
  notice?: ReactNode;
  analysis?: ReactNode;
  result?: {message: string; score?: GameScore | null; note?: string; onNewGame: () => void; onAnalysis: () => void;
    /** Opens the finished game on the Analysis page; only a phone shows this button. */
    onOpenAnalysis?: () => void; practiceLabel?: string};
  practice?: ReactNode;
  /** The game against the computer after this one: not open, settings, or running. */
  practiceStage?: 'closed' | 'chosen' | 'playing';
  onPractice?: () => void;
  analysisMode?: boolean;
};

function LivePlayer({player, side}: {player: Player; side: 'opponent' | 'self'}) {
  const { t } = useLanguage();
  return <div data-live-game-player={side} data-side={player.color} className="live-player">
    <span className="live-player-avatar" aria-hidden="true">{Array.from(player.name.trim())[0]?.toLocaleUpperCase() ?? '·'}</span>
    <span className="live-player-king" data-king={player.color} role="img" aria-label={t(player.color === 'w' ? 'game.white' : 'game.black')}><span /></span>
    <div className="live-player-info">
      <div className="live-player-identity">
        <span className="live-player-name" title={player.name}>{player.name}</span>
        {player.flag && <span className="live-player-flag" aria-hidden="true">{player.flag}</span>}
      </div>
      {player.clock !== undefined && <span className="live-player-rating">{t('profile.unrated')}</span>}
    </div>
    {player.clock !== undefined && <span className="live-player-clock" data-clock-active={!!player.active}>{player.clock}</span>}
  </div>;
}

/* Copies the moves of the finished game; the label confirms it, or says that the browser refused. */
export function CopyMovesButton({moves}: {moves: string}) {
  const { language } = useLanguage();
  const copy = mobileAnalysisCopy[language];
  const [status, setStatus] = useState<{moves: string; ok: boolean} | null>(null);
  useEffect(() => {
    if (!status) return;
    const timer = window.setTimeout(() => setStatus(null), status.ok ? 2000 : 5000);
    return () => window.clearTimeout(timer);
  }, [status]);
  const shown = status?.moves === moves ? status : null;
  const copyMoves = async () => {
    try { await navigator.clipboard.writeText(moves); setStatus({moves, ok:true}); }
    catch { setStatus({moves, ok:false}); }
  };
  return <button type="button" className="live-copy-moves" disabled={!moves} onClick={() => void copyMoves()}>
    {shown?.ok ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
    <span aria-live="polite">{shown ? shown.ok ? copy.copied : copy.copyFailed : copy.copyMoves}</span>
  </button>;
}

/* The site's own question before resigning, instead of the browser's white window. */
function ResignDialog({open, onCancel, onConfirm}: {open: boolean; onCancel: () => void; onConfirm: () => void}) {
  const { t } = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
    if (!open && dialog.current?.open) dialog.current.close();
  }, [open]);
  return <dialog ref={dialog} className="live-resign-dialog" aria-labelledby="live-resign-title" aria-describedby="live-resign-hint"
    onClose={onCancel} onClick={event => { if (event.target === event.currentTarget) onCancel(); }}>
    <div className="live-resign-body">
      <Flag size={20} aria-hidden="true" />
      <h2 id="live-resign-title">{t('game.resign.confirm')}</h2>
      <p id="live-resign-hint">{t('game.resign.hint')}</p>
      <div className="live-resign-actions">
        <button type="button" autoFocus onClick={onCancel}>{t('game.resign.cancel')}</button>
        <button type="button" data-resign-confirm onClick={onConfirm}>{t('game.resign')}</button>
      </div>
    </div>
  </dialog>;
}

/* Desktop, during the game: the whole score sheet, White on the left and Black on the right. */
function ScoreSheet({history, position, onPosition, empty}: {history: string[]; position: number; onPosition: (position: number) => void; empty?: string}) {
  const { t } = useLanguage();
  const list = useRef<HTMLOListElement>(null);
  // The shown move stays in view; only this list scrolls.
  useLayoutEffect(() => {
    const area = list.current;
    if (!area) return;
    const move = area.querySelector<HTMLElement>('[aria-current]');
    if (!move) { area.scrollTop = 0; return; }
    const row = move.getBoundingClientRect(), box = area.getBoundingClientRect();
    if (row.top < box.top) area.scrollTop -= box.top - row.top;
    else if (row.bottom > box.bottom) area.scrollTop += row.bottom - box.bottom;
  }, [history.length, position]);
  const move = (ply: number) => history[ply - 1] && <button type="button" aria-current={position === ply ? 'step' : undefined}
    onClick={() => onPosition(ply === history.length ? -1 : ply)}><Notation text={history[ply - 1]} side={ply % 2 ? 'w' : 'b'} /></button>;
  return <div className="live-score-sheet" data-live-score-sheet>
    <div className="live-score-sheet-head" aria-hidden="true">
      {(['w', 'b'] as const).map(side => <span key={side}><span className="live-player-king" data-king={side}><span /></span>{t(side === 'w' ? 'game.white' : 'game.black')}</span>)}
    </div>
    {empty && <p className="live-score-sheet-empty">{empty}</p>}
    <ol ref={list} tabIndex={0} aria-label={t('game.tabs.moves')}>
      {Array.from({length: Math.ceil(history.length / 2)}, (_, row) => <li key={row}><span>{row + 1}.</span>{move(row * 2 + 1)}{move(row * 2 + 2)}</li>)}
    </ol>
  </div>;
}

export default function LiveGameView({board, opponent, self, active, ready, history, viewed, onPosition, canAct, firstMove, drawPending, onDraw, onResign, notice, analysis, practice, practiceStage = 'closed', onPractice, analysisMode, result}: Props) {
  const { t } = useLanguage();
  const last = history.length;
  const noMoves = firstMove ? t(self.color === 'w' ? 'game.live.firstMove.self' : 'game.live.firstMove.opponent').replace('{seconds}', String(firstMove)) : t('game.live.noMoves');
  const position = viewed === -1 ? last : viewed;
  const moves = useRef<HTMLDivElement>(null);
  const analysisArea = useRef<HTMLDivElement>(null);
  const resultSection = useRef<HTMLElement>(null);
  const wasActive = useRef(active);
  const showResult = !active && !!result;
  useLayoutEffect(() => {
    const justFinished = wasActive.current && showResult;
    wasActive.current = active;
    if (!justFinished || !window.matchMedia('(width < 1024px)').matches) return;

    // Wait for the shell to restore the dock and its scroll container.
    const frame = requestAnimationFrame(() => {
      resultSection.current?.scrollIntoView({block:'nearest', behavior:'instant'});
    });
    return () => cancelAnimationFrame(frame);
  }, [active, showResult]);
  const [resigning, setResigning] = useState(false);
  // The question disappears when the game ends or the connection drops while it is open.
  const askingToResign = resigning && active && canAct;
  const canPractice = showResult && !!result?.practiceLabel;
  const pageSection = useRef<HTMLElement>(null);
  // Desktop: the board and the panel stand exactly where Analysis has them, so the board does not move between the pages.
  useLayoutEffect(() => {
    const page = pageSection.current;
    const route = page?.closest<HTMLElement>('[data-route-scroll]');
    if (!page || !route || typeof ResizeObserver === 'undefined') return;
    const place = () => {
      if (!window.matchMedia('(min-width: 1024px)').matches) return;
      const { boardSize, boardColumn, panelWidth, columnGap, topInset, leftInset } = measureReviewLayout(page, route.clientHeight);
      const edge = REVIEW_BOARD_GUTTER + 1;
      if (!(boardSize > 2 * edge)) return;
      for (const [name, value] of Object.entries({
        board: boardSize - 2 * edge, top: topInset + edge, left: leftInset + boardColumn - boardSize + edge, 'gap-x': columnGap + edge, panel: panelWidth,
      })) page.style.setProperty(`--live-${name}`, `${value}px`);
    };
    const observer = new ResizeObserver(place);
    observer.observe(route);
    window.addEventListener('resize', place);
    place();
    return () => { observer.disconnect(); window.removeEventListener('resize', place); };
  }, []);
  const lastStage = useRef(practiceStage);
  useLayoutEffect(() => {
    const previous = lastStage.current;
    lastStage.current = practiceStage;
    if (previous === practiceStage) return;
    // A phone shows only the board and the block, in one screen: there is nothing to scroll to.
    // On the way back the result, where the block was opened, is in view again.
    if (window.matchMedia('(width < 768px)').matches) {
      if (practiceStage === 'closed') resultSection.current?.scrollIntoView({block:'nearest', behavior:'instant'});
      else pageSection.current?.closest('[data-route-scroll]')?.scrollTo({top:0, behavior:'instant'});
      return;
    }
    // Desktop shows every mode in the same place.
    if (practiceStage === 'closed' || window.matchMedia('(width >= 1024px)').matches) return;
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
    // A tablet shows the settings first and the whole board once the game starts.
    if (practiceStage === 'playing') pageSection.current?.querySelector('.live-game-board-row')?.scrollIntoView({block:'start', behavior});
    else pageSection.current?.querySelector('.live-postgame-practice')?.scrollIntoView({block:'end', behavior});
  }, [practiceStage]);
  const openAnalysis = () => {
    result?.onAnalysis();
    requestAnimationFrame(() => {
      const area = analysisArea.current;
      if (!area) return;
      area.focus({preventScroll:true});
      area.scrollIntoView({block:'nearest', behavior:'instant'});
    });
  };
  useLayoutEffect(() => {
    const strip = moves.current;
    if (!strip) return;
    // A move cut at the left edge fades out: half of "Nxd4" would read as the pawn move "d4".
    const mark = () => strip.toggleAttribute('data-more', strip.scrollLeft > 2);
    // The shown move stays whole in the row, also when the arrows walk through the game.
    const follow = () => {
      const move = strip.querySelector<HTMLElement>('[data-current]');
      if (!move || position === history.length) strip.scrollLeft = position === 0 ? 0 : strip.scrollWidth;
      else {
        const box = strip.getBoundingClientRect(), row = move.getBoundingClientRect();
        if (row.left < box.left + 60) strip.scrollLeft -= box.left + 60 - row.left;
        else if (row.right > box.right - 10) strip.scrollLeft += row.right - box.right + 10;
      }
      mark();
    };
    follow();
    strip.addEventListener('scroll', mark, { passive: true });
    // The page scrollbar after the game narrows the strip; the shown move stays whole.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(follow);
    observer?.observe(strip);
    return () => { observer?.disconnect(); strip.removeEventListener('scroll', mark); };
  }, [history.length, position]);
  // A mouse has no finger to swipe with: the wheel moves the rows of moves, and the strip can also be dragged.
  useEffect(() => {
    const page = pageSection.current;
    if (!page) return;
    const wheel = (event: WheelEvent) => {
      const row = (event.target as Element).closest<HTMLElement>('.live-move-strip, .live-page .analysis-engine-moves');
      if (!row || event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      const before = row.scrollLeft;
      row.scrollLeft += event.deltaY * (event.deltaMode === 1 ? 24 : 1);
      if (row.scrollLeft !== before) event.preventDefault();
    };
    const drag = (event: PointerEvent) => {
      const row = (event.target as Element).closest<HTMLElement>('.live-move-strip');
      if (!row || event.pointerType !== 'mouse' || event.button !== 0) return;
      const from = event.clientX, start = row.scrollLeft;
      let moved = false;
      const move = (next: PointerEvent) => {
        if (Math.abs(next.clientX - from) > 4) moved = true;
        if (moved) row.scrollLeft = start - (next.clientX - from);
      };
      // Letting go after a drag is not a click on the move under the pointer.
      const click = (next: MouseEvent) => { if (moved) { next.preventDefault(); next.stopPropagation(); } };
      const stop = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', stop);
        window.removeEventListener('pointercancel', stop);
        setTimeout(() => window.removeEventListener('click', click, true));
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', stop);
      window.addEventListener('pointercancel', stop);
      window.addEventListener('click', click, true);
    };
    page.addEventListener('wheel', wheel, { passive: false });
    page.addEventListener('pointerdown', drag);
    return () => { page.removeEventListener('wheel', wheel); page.removeEventListener('pointerdown', drag); };
  }, []);

  const controls = [
    {key:'first', icon: Rewind, value:0, disabled:position===0},
    {key:'previous', icon: ChevronLeft, value:position-1, disabled:position===0},
    {key:'next', icon: ChevronRight, value:position + 1 >= last ? -1 : position+1, disabled:position>=last},
    {key:'last', icon: FastForward, value:-1, disabled:position>=last},
  ] as const;
  return <section ref={pageSection} data-practice-open={practiceStage === 'closed' ? undefined : practiceStage} data-live-game-layout data-postgame-analysis={analysisMode || showResult ? '' : undefined} data-live-active={active ? '' : undefined} data-panel-modes={canPractice ? 'computer' : showResult ? 'analysis' : undefined} className="live-page">
    <LivePlayer player={opponent} side="opponent" />
    <div className="live-move-strip" data-live-moves ref={moves} tabIndex={0} role="region" aria-label={t('game.tabs.moves')}>
      {history.length ? history.map((san, i) => <button type="button" className="live-move" key={i} data-current={position===i+1 ? '' : undefined} aria-current={position===i+1 ? 'step' : undefined}
        disabled={practiceStage === 'playing'} onClick={() => onPosition(i+1 === history.length ? -1 : i+1)}>
        {i%2===0 && <span className="live-move-number">{Math.floor(i/2)+1}.</span>}<span><Notation text={san} side={i%2 ? 'b' : 'w'} /></span>
      </button>) : <span className="live-move-number">{ready ? noMoves : t('game.live.waiting')}</span>}
    </div>
    {active && <ScoreSheet history={history} position={position} onPosition={onPosition} empty={firstMove ? noMoves : undefined} />}
    <div className="live-game-board-row">{board}</div>
    <LivePlayer player={self} side="self" />
    {!active && result && <section ref={resultSection} data-live-result className="live-result" aria-labelledby="live-result-title">
      <div className="live-result-head">
        {result.score && <span className="live-result-score" data-score={result.score}>{result.score === '1/2-1/2' ? '½ : ½' : result.score.replace('-', ' : ')}</span>}
        <div className="live-result-text">
          <h2 id="live-result-title" aria-live="polite">{result.message}</h2>
          {result.score && result.score !== '1/2-1/2' && <p>{t(result.score === '1-0' ? 'game.result.whiteWins' : 'game.result.blackWins')}</p>}
          {result.note && <p>{result.note}</p>}
        </div>
      </div>
      <div className="live-result-actions">
        <button type="button" onClick={result.onNewGame}>{t('game.result.newGame')}</button>
        {/* The analysis is already open below, so the second button leads to the game against the computer. */}
        {result.practiceLabel
          ? <button type="button" aria-pressed={practiceStage !== 'closed'} disabled={practiceStage === 'playing'} onClick={onPractice}>{result.practiceLabel}</button>
          : <button type="button" onClick={openAnalysis}>{t('game.tabs.analysis')}</button>}
        {/* On a phone the analysis below is hidden behind the menu, so a button leads to the Analysis page. */}
        {result.practiceLabel && result.onOpenAnalysis && <button type="button" className="live-result-open-analysis"
          disabled={practiceStage === 'playing'} onClick={result.onOpenAnalysis}>{t('game.tabs.analysis')}</button>}
      </div>
    </section>}
    <div className="live-action-bar" data-live-game-navigation role="group" aria-label={t('game.live.actions')}>
      {controls.map(({key, icon: Icon, value, disabled}) => {
        const name = t(`game.navigation.${key}`);
        return <button key={key} type="button" onClick={() => onPosition(value)} disabled={disabled} aria-label={name} title={name}><Icon size={20} aria-hidden="true" /></button>;
      })}
      {active && <>
        <button type="button" onClick={onDraw} disabled={!canAct || drawPending} aria-label={t('game.draw')} title={t('game.draw')}><Handshake size={20} aria-hidden="true" /></button>
        <button type="button" onClick={() => setResigning(true)} disabled={!canAct} aria-label={t('game.resign')} title={t('game.resign')}><Flag size={20} aria-hidden="true" /></button>
      </>}
    </div>
    {notice && <div className="live-notice">{notice}</div>}
    {!active && analysis && <div className="live-postgame-analysis" data-postgame-mobile-analysis ref={analysisArea} tabIndex={-1}>{analysis}</div>}
    {!active && practice && <div className="live-postgame-practice" data-postgame-multiverse-mobile>{practice}</div>}
    <ResignDialog open={askingToResign} onCancel={() => setResigning(false)} onConfirm={() => { setResigning(false); onResign(); }} />
  </section>;
}
