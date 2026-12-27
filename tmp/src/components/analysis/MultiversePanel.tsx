import Notation from '../Notation';
import type { PracticeMistake } from '../../utils/practiceMistakes';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { ArrowLeft, ArrowRight, Cpu, Trash2 } from 'lucide-react';
import type { Chess } from 'chess.js';
import { computerPlayCopy, samePositionVariationCount, type multiverseCopy } from '../../utils/multiverseCopy';
import type { Language } from '../../translations';
import './computerPlayV2.css';
import { type MultiverseBranch, multiverseBranchPgn } from '../../utils/multiverse';
import { MultiverseEvaluator, type MultiverseScores, formatMultiverseDelta, formatMultiverseScore, multiversePositionsToScore, summarizeMultiverseBranches } from '../../utils/multiverseEvaluation';
import { multiverseShareUrl } from '../../utils/multiverseShare';
import { PRACTICE_LEVELS, type PracticeStrength } from '../../utils/StockfishEngine';

type Copy = (typeof multiverseCopy)['en'];
const COMPARE_DEPTH = 12;
const DEPTHS = [4, 8, 12, 16, 20];

export interface ComputerPlayV2Props {
  language?: Language;
  lastMove?: string;
  strength: PracticeStrength;
  actualElo?: number;
  onStrengthChange: (value: PracticeStrength) => void;
  canTakeback: boolean;
  canRedo: boolean;
  onRedo: () => void;
  thinking?: boolean;
  takebackCount: number;
  onTakeback: () => void;
  alreadySaved: boolean;
  onAnalyze: () => void;
  onDrill?: () => void;
  mistakeCount?: number;
  drill?: {
    item?: PracticeMistake;
    side: 'w' | 'b';
    index: number;
    total: number;
    solved: number;
    status: 'waiting' | 'checking' | 'correct' | 'wrong' | 'revealed' | 'error';
    onReveal: () => void;
    onAdvance: () => void;
    onBack: () => void;
  };
  /** Leaves the settings before a game starts; without it there is no way-back button. */
  onClose?: () => void;
  /** Loads the finished practice line into Analysis. */
  onOpenInAnalysis?: () => void;
  result?: { state: 'loading' | 'error' } | {
    state: 'ready';
    playerAccuracy: number | null;
    computerAccuracy: number | null;
  };
}

export interface MultiversePanelProps {
  v2?: ComputerPlayV2Props;
  mw: Copy;
  playable: boolean;
  computerBranch: MultiverseBranch | null;
  computerGame: Chess | null;
  computerError: boolean;
  computerSide: 'w' | 'b';
  computerDepth: number;
  onSideChange: (side: 'w' | 'b') => void;
  onDepthChange: (depth: number) => void;
  onPlayFromHere: () => void;
  onRetry: () => void;
  onReturn: () => void;
  onSave: () => void;
  savedBranches: MultiverseBranch[];
  onOpen: (branch: MultiverseBranch) => void;
  onDelete: (id: string) => void;
  notice: string | null;
}

const button = 'rounded-lg border border-white/20 px-3 py-2 text-xs hover:bg-white/5 disabled:opacity-40';
const primary = 'rounded-lg border border-amber-200/40 bg-amber-200/10 px-3 py-2 text-xs font-semibold text-amber-100 hover:bg-amber-200/20 disabled:opacity-40';

export default function MultiversePanel(props: MultiversePanelProps) {
  const { mw, playable, computerBranch, computerGame, computerError, computerSide, computerDepth, savedBranches } = props;
  const [scores, setScores] = useState<MultiverseScores>({});
  const [comparing, setComparing] = useState<string | null>(null); // rootFen under evaluation
  const [evalError, setEvalError] = useState(false);
  const [copyNotice, setCopyNotice] = useState<string | null>(null);
  const evaluator = useRef<MultiverseEvaluator | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => { evaluator.current?.destroy(); evaluator.current = null; if (copyTimer.current) clearTimeout(copyTimer.current); }, []);

  const flash = (text: string) => {
    setCopyNotice(text);
    if (copyTimer.current) clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopyNotice(null), 2500);
  };
  const copyText = (text: string, done: string) => {
    if (!navigator.clipboard?.writeText) { flash(mw.copyFailed); return; }
    navigator.clipboard.writeText(text).then(() => flash(done)).catch(() => flash(mw.copyFailed));
  };
  const share = (branch: MultiverseBranch) => {
    try { copyText(multiverseShareUrl(window.location.origin, window.location.pathname, branch), mw.linkCopied); }
    catch { flash(mw.copyFailed); }
  };
  const compare = (rootFen: string, branches: MultiverseBranch[]) => {
    setEvalError(false);
    setComparing(rootFen);
    if (!evaluator.current) {
      try {
        evaluator.current = new MultiverseEvaluator(COMPARE_DEPTH, (fen, score) => setScores(old => ({ ...old, [fen]: score })), () => { setEvalError(true); setComparing(null); }, () => setComparing(null));
      } catch { setEvalError(true); setComparing(null); return; }
    }
    evaluator.current.enqueue(multiversePositionsToScore(branches, scores));
  };

  const groups = new Map<string, MultiverseBranch[]>();
  for (const branch of savedBranches) groups.set(branch.rootFen, [...(groups.get(branch.rootFen) ?? []), branch]);
  const variationNames = props.v2 ? new Map(savedBranches.map((branch, index) => [branch.id, `${mw.branch} ${index + 1}`])) : null;
  const variationLabel = (id: string, label: string) => variationNames ? <>
    <span className="computer-v2-legacy-action">{label}</span>
    <span className="computer-v2-mobile-action">{variationNames.get(id)}</span>
  </> : label;
  const comparable = Array.from(groups.entries()).filter(([, list]) => list.length > 1);
  const thinking = !!computerBranch && !computerError && computerGame?.turn() !== computerSide && !computerGame?.isGameOver();

  return (
    <div className="w-full space-y-2 text-neutral-100">
      {props.v2 ? <ComputerPlayCard panel={props} v2={props.v2} thinking={props.v2.thinking ?? thinking} /> : <section aria-label={mw.title} data-testid="multiverse-play" className="rounded-xl border border-amber-200/20 bg-[#17191e] p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <strong className="text-sm">{mw.title}</strong>
          {computerBranch
            ? <button type="button" className={button} onClick={props.onReturn}>{mw.stop}</button>
            : <button type="button" className={primary} disabled={!playable} title={playable ? undefined : mw.notAvailable} onClick={props.onPlayFromHere}>{mw.start}</button>}
        </div>
        {!computerBranch && <div className="flex flex-wrap items-center gap-3 text-xs">
          <label>{mw.side} <select className="ml-1 rounded bg-neutral-800 p-2" value={computerSide} onChange={e => props.onSideChange(e.target.value as 'w' | 'b')}><option value="w">{mw.white}</option><option value="b">{mw.black}</option></select></label>
          <label>{mw.level} <select className="ml-1 rounded bg-neutral-800 p-2" value={computerDepth} onChange={e => props.onDepthChange(Number(e.target.value))}>{DEPTHS.map(depth => <option key={depth} value={depth}>{depth}</option>)}</select></label>
          {!playable && <span className="text-neutral-400">{mw.notAvailable}</span>}
        </div>}
        {computerBranch && <div className="space-y-2 text-xs">
          <div className="min-h-[1.25rem] break-words font-mono text-[11px] text-neutral-300" data-testid="multiverse-moves">{computerBranch.moves.join(' ') || '—'}</div>
          <div className="flex flex-wrap items-center gap-2">
            <span role="status" className="text-neutral-300">{computerError ? '' : computerGame?.isGameOver() ? mw.ended : thinking ? mw.thinking : mw.yourMove}</span>
            <button type="button" className={button} onClick={props.onRetry}>{mw.retry}</button>
            <button type="button" className={primary} disabled={computerBranch.moves.length === 0} onClick={props.onSave}>{mw.save}</button>
          </div>
        </div>}
        {computerError && <p role="alert" className="text-xs text-red-300">{mw.error}</p>}
        {props.notice && <p role="status" className="text-xs text-amber-100">{props.notice}</p>}
      </section>}

      {!props.v2?.result && <section aria-label={mw.variations} data-testid="multiverse-variations" className={props.v2 ? "computer-v2 computer-v2-variations" : "rounded-xl border border-white/10 bg-[#17191e] p-3 space-y-2"}>
        <div className="flex items-center justify-between gap-2">
          <strong className="text-sm">{mw.variations} ({savedBranches.length})</strong>
          {copyNotice && <span role="status" className="text-xs text-amber-100">{copyNotice}</span>}
        </div>
        {savedBranches.length === 0 && <p className="text-xs text-neutral-400">{mw.empty}</p>}
        <ul className="space-y-1 text-xs">
          {savedBranches.map(branch => {
            const notation = props.v2 ? branch.moves.map((san, index) => {
              const [, active, , , , turn] = (branch.positions[index] ?? branch.rootFen).split(' ');
              const side = active === 'b' ? 'b' : 'w';
              const prefix = side === 'w' ? `${turn}. ` : index === 0 ? `${turn}…` : '';
              return { san, side, prefix } as const;
            }) : null;
            const notationText = notation?.map(({ prefix, san }) => prefix + san).join(' ');
            return <li key={branch.id} className="computer-v2-variation flex flex-wrap items-center justify-between gap-2 rounded border border-white/5 px-2 py-1">
              <span className="min-w-0 truncate" title={notationText ?? branch.moves.join(' ')}>
                <span className={props.v2 ? "computer-v2-legacy-action" : undefined}>{branch.label} · {branch.moves.length} {mw.plies}</span>
                {notation && <span className="computer-v2-mobile-action computer-v2-variation-preview"
                  title={notationText}>
                  {variationNames?.get(branch.id)}{notation.length > 0 && <> · {notation.slice(0, 6).map((move, index) =>
                    <FigurineSan key={index} {...move} preview />)}{notation.length > 6 && '…'}</>}
                </span>}
              </span>
              <span className="computer-v2-variation-actions flex flex-wrap gap-1">
                <button type="button" className={button} onClick={() => props.onOpen(branch)}>{mw.load}</button>
                <button type="button" className={button} onClick={() => share(branch)}>{mw.link}</button>
                <button type="button" className={button} onClick={() => { try { copyText(multiverseBranchPgn(branch), mw.pgnCopied); } catch { flash(mw.copyFailed); } }}>{mw.share}</button>
                <button type="button" className={`${button} computer-v2-variation-delete`} onClick={() => props.onDelete(branch.id)}
                  aria-label={props.v2 ? mw.delete : undefined} title={props.v2 ? mw.delete : undefined}>
                  {props.v2 ? <>
                    <span className="computer-v2-legacy-action">{mw.delete}</span>
                    <Trash2 className="computer-v2-mobile-action" size={18} aria-hidden="true" />
                  </> : mw.delete}
                </button>
              </span>
            </li>;
          })}
        </ul>
        {savedBranches.length > 0 && comparable.length === 0 && <p className={savedBranches.length === 1 ? "text-xs text-neutral-400" : "computer-v2-legacy-action text-xs text-neutral-400"}>{mw.compareHint}</p>}
        {comparable.map(([rootFen, list]) => {
          const rows = summarizeMultiverseBranches(list, scores);
          const busy = comparing === rootFen;
          const started = rows.some(row => row.score) || busy;
          return <div key={rootFen} data-testid="multiverse-compare" className="rounded border border-white/10 p-2 text-xs space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-neutral-300">
                <span className={props.v2 ? "computer-v2-legacy-action" : undefined}>{mw.sameRoot}: {list.length}</span>
                {props.v2 && <span className="computer-v2-mobile-action">{samePositionVariationCount(props.v2.language ?? 'en', list.length)}</span>}
              </span>
              <button type="button" className={primary} disabled={busy} onClick={() => compare(rootFen, list)}>{busy ? mw.evaluating : mw.compare}</button>
            </div>
            {started && <table className="w-full text-left"><thead className="text-neutral-400"><tr><th className="pr-2 font-normal">{mw.branch}</th><th className="pr-2 font-normal">{mw.evaluation}</th><th className="pr-2 font-normal">{mw.delta}</th><th className="font-normal">{mw.critical}</th></tr></thead>
              <tbody>{rows.map(row => <tr key={row.id} data-testid="multiverse-compare-row">
                <td className="pr-2">{variationLabel(row.id, row.label)}</td>
                <td className="pr-2 font-mono">{formatMultiverseScore(row.score)}</td>
                <td className="pr-2 font-mono">{row.deltaFromRoot === undefined ? '…' : formatMultiverseDelta(row.deltaFromRoot)}</td>
                <td>{row.pendingPositions > 0 ? '…' : row.critical ? <Notation text={`${row.critical.moveNumber}${row.critical.mover === 'w' ? '.' : '…'} ${row.critical.san} (−${row.critical.loss.toFixed(2)})`} /> : mw.noMistake}</td>
              </tr>)}</tbody></table>}
          </div>;
        })}
        {evalError && <p role="alert" className="text-xs text-red-300">{mw.evalError}</p>}
      </section>}
    </div>
  );
}

/** "2…Nc6" in a sentence, drawn with the same piece figurines as the move ribbon. */
function PositionAfter({ template, move }: { template: string; move: string }) {
  const [before, after = ''] = template.split('{move}');
  const numbered = move.match(/^(\d+)(…|\. )(\S+)$/);
  return <>{before}{numbered
    ? <FigurineSan san={numbered[3]} side={numbered[2] === '…' ? 'b' : 'w'} prefix={numbered[1] + numbered[2]} preview />
    : move}{after}</>;
}

function FigurineSan({ san, side, prefix, preview = false }: { san: string; side: 'w' | 'b'; prefix: string; preview?: boolean }) {
  return <span aria-label={prefix + san} className={preview ? "computer-v2-preview-san" : "computer-v2-san"}>
    {prefix && <b className="computer-v2-number" aria-hidden="true">{prefix}</b>}
    {san.split(/(^[KQRBN]|=[QRBN])/).map((token, index) => {
      const piece = token.match(/^(=)?([KQRBN])$/);
      return piece ? <span key={index}>{piece[1]}<img src={`/pieces/classic/${side}${piece[2]}.svg`}
        data-san-piece={side} alt="" aria-hidden="true" draggable={false} />
        {side === 'w' && <span className="computer-v2-light-figurine"
          style={{ '--san-white': `url(/pieces/notation/w${piece[2]}.svg)` } as CSSProperties}
          aria-hidden="true" />}</span> : token;
    })}
  </span>;
}

function scrollResultRibbonToEnd(ribbon: HTMLDivElement | null) {
  if (ribbon) ribbon.scrollTop = ribbon.scrollHeight;
}

function ComputerPlayCard({ panel, v2, thinking }: { panel: MultiversePanelProps; v2: ComputerPlayV2Props; thinking: boolean }) {
  const { mw, computerBranch, computerGame, computerSide, computerError, playable } = panel;
  const words = computerPlayCopy[v2.language ?? 'en'];
  const titleSuffix = words.titleSuffix ?? '';
  const sideToMove = computerSide === 'w' ? words.whiteTurn : words.blackTurn;
  const moves = computerBranch?.moves;
  const numberedMoves = computerBranch?.moves.reduce<{
    index: number;
    moves: { san: string; side: 'w' | 'b'; prefix: string }[];
  }[]>((groups, san, index) => {
    const [, active, , , , turn] = computerBranch.positions[index].split(' ');
    const side = active === 'b' ? 'b' : 'w';
    const prefix = side === 'w' ? `${turn}. ` : index === 0 ? `${turn}… ` : '';
    if (side === 'w' || index === 0) groups.push({ index, moves: [] });
    groups[groups.length - 1].moves.push({ san, side, prefix });
    return groups;
  }, []) ?? [];
  const ribbonRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const ribbon = ribbonRef.current;
    // Scroll only the ribbon, not the board or outer analysis workspace.
    if (ribbon) ribbon.scrollTop = ribbon.scrollHeight;
  }, [moves]);
  const moveCount = moves?.length ?? 0;
  const ended = !!computerGame?.isGameOver();
  const playerTurn = !ended && !thinking && !computerError;
  const status = ended ? mw.ended : thinking ? mw.thinking : `${mw.yourMove} · ${sideToMove}`;
  const result = v2.result;
  const strengthCaption = v2.strength === 'max' ? words.noLimit
    : `${words.rating} · ≈${v2.actualElo ?? v2.strength} Elo`;
  const accuracy = (value: number | null) => value === null || !Number.isFinite(value) ? '—' :
    `${value.toFixed(1).replace('.', !v2.language || v2.language === 'en' ? '.' : ',').replace('-', '−')}%`;

  if (result?.state === 'ready' && v2.drill) {
    const { item, side, index, total, solved, status, onReveal, onAdvance, onBack } = v2.drill;
    const heading = item ? words.drillTitle.replace('{index}', String(index + 1)).replace('{count}', String(total))
      : words.drillSummary.replace('{solved}', String(solved)).replace('{count}', String(total));
    const feedback = {
      waiting: '', checking: words.drillChecking, correct: words.drillCorrect, wrong: words.drillWrong,
      revealed: words.drillRevealed, error: words.drillError,
    }[status];
    const resolved = status === 'correct' || status === 'revealed';
    return <section className="computer-v2" data-testid="multiverse-play" data-computer-v2="result" data-practice-drill={item ? status : 'summary'} aria-label={heading}>
      <div className="computer-v2-result-top">
        <h2 className="computer-v2-title">{heading}</h2>
        {item && <nav className="computer-v2-result-nav" aria-label={words.drillBack}>
          <button type="button" className="computer-v2-icon" onClick={onBack} aria-label={words.drillBack} title={words.drillBack}><ArrowLeft size={18} aria-hidden="true" /></button>
        </nav>}
      </div>
      {item ? <>
        <p className="computer-v2-note"><PositionAfter
          template={words.drillPrompt.replace('{severity}', item.severity === 'blunder' ? words.drillBlunder : words.drillMistake)}
          move={`${item.moveNumber}${side === 'w' ? '. ' : '…'}${item.playedSan}`} /></p>
        {feedback && <p className="computer-v2-status" role={status === 'error' ? 'alert' : 'status'}>{feedback}</p>}
        <div className="computer-v2-result-actions">
          {resolved
            ? <button type="button" className="computer-v2-result-primary col-span-2" onClick={onAdvance}>{words.drillNext}</button>
            : <><button type="button" onClick={onReveal}>{words.drillReveal}</button>
              <button type="button" onClick={onAdvance}>{words.drillSkip}</button></>}
        </div>
      </> : <div className="computer-v2-result-actions">
        <button type="button" className="computer-v2-result-primary col-span-2" onClick={onBack}>{words.drillBack}</button>
      </div>}
    </section>;
  }

  if (result) {
    const loading = result.state === 'loading';
    // Owner QA 13.12.2026: the back arrow sits in the card's top-right corner, as during the game,
    // instead of on its own row above the card.
    return <section className="computer-v2" data-testid="multiverse-play" data-computer-v2="result" aria-label={words.accuracy} aria-live="polite">
      <div className="computer-v2-result-top">
        {loading && <p className="computer-v2-status" role="status" data-thinking="true">{mw.evaluating}</p>}
        {result.state === 'error' && <p className="computer-v2-note" role="alert">{words.accuracyUnavailable}</p>}
        {result.state === 'ready' && <dl className="computer-v2-split">
          <div><dt>{words.accuracy}</dt><dd>{accuracy(result.playerAccuracy)}</dd></div>
          <div><dt>{words.computer}</dt><dd>{accuracy(result.computerAccuracy)}</dd></div>
        </dl>}
        <nav className="computer-v2-result-nav" aria-label={mw.stop}>
          <button type="button" className="computer-v2-icon" onClick={panel.onReturn} aria-label={mw.stop} title={mw.stop}><ArrowLeft size={18} aria-hidden="true" /></button>
        </nav>
      </div>
      {result.state === 'ready' && v2.takebackCount > 0 && <p className="computer-v2-note">{words.takebackCount.replace('{count}', String(v2.takebackCount))}</p>}
      {!loading && numberedMoves.length > 0 &&
        <div ref={scrollResultRibbonToEnd} className="computer-v2-moves computer-v2-result-moves" role="region" aria-label={words.resultMoves} tabIndex={0} data-testid="multiverse-result-moves">
          {numberedMoves.map(group => <span key={group.index} className="computer-v2-numbered-turn">
            {group.moves.map(move => <FigurineSan key={move.side} {...move} />)}
          </span>)}
        </div>}
      {!loading && <div className="computer-v2-result-actions">
        <button type="button" onClick={panel.onRetry}>{words.newGame}</button>
        {v2.onOpenInAnalysis && <button type="button" className="computer-v2-result-primary" onClick={v2.onOpenInAnalysis}>{words.openInAnalysis}</button>}
        {result.state === 'ready' && v2.onDrill && !!v2.mistakeCount &&
          <button type="button" className="computer-v2-result-primary col-span-2" onClick={v2.onDrill}>
            {words.drillStart.replace('{count}', String(v2.mistakeCount))}
          </button>}
      </div>}
    </section>;
  }

  return <section className="computer-v2" data-testid="multiverse-play"
    data-computer-v2={computerBranch ? 'during' : 'before'} aria-label={words.title + titleSuffix}>
    <header className="computer-v2-header">
      <h2 className="computer-v2-title">
        <span className="computer-v2-card-title">{words.title}{titleSuffix && <span className="computer-v2-legacy-title">{titleSuffix}</span>}</span>
        <span className="computer-v2-training-title"><span className="computer-v2-launcher-tile" aria-hidden="true"><Cpu size={17} /></span>{words.launcher}</span>
      </h2>
      {(computerBranch || v2.onClose) && <button type="button" className="computer-v2-icon" onClick={computerBranch ? panel.onReturn : v2.onClose} aria-label={mw.stop} title={mw.stop}><ArrowLeft size={18} aria-hidden="true" /></button>}
    </header>

    {computerBranch ? <>
      <div className="computer-v2-status" role="status" data-thinking={thinking || undefined} data-player-turn={playerTurn || undefined}>
        <span className="computer-v2-dot" data-active={playerTurn || undefined} aria-hidden="true" />
        <span className="computer-v2-status-text">{computerError ? mw.error : !ended && thinking ? <>
          <span className="computer-v2-legacy-action">{mw.thinking}</span>
          {/* Owner QA 13.12.2026: the phone status cell is half width; the full phrase wrapped below the dot. */}
          <span className="computer-v2-mobile-action">{words.thinkingShort}</span>
        </> : status}</span>
        {v2.actualElo !== undefined && v2.actualElo !== v2.strength && <span className="computer-v2-rating">≈{v2.actualElo} Elo</span>}
      </div>
      <div ref={ribbonRef} className="computer-v2-moves" data-empty={moveCount === 0 || undefined} role="region" aria-label={words.moves} tabIndex={0} data-testid="multiverse-moves">
        {numberedMoves.length ? numberedMoves.map(group =>
          <span key={group.index} className="computer-v2-numbered-turn">
            {group.moves.map(move => <FigurineSan key={move.side} {...move} />)}
          </span>
        ) : <p className={playerTurn ? "computer-v2-note" : "computer-v2-note computer-v2-legacy-action"}>{words.firstMove}</p>}
      </div>
      <div className="computer-v2-actions">
        <button type="button" aria-label={words.takeback} disabled={!v2.canTakeback || thinking} onClick={v2.onTakeback}>
          <span className="computer-v2-legacy-action">{words.takebackShort}</span>
          <ArrowLeft className="computer-v2-mobile-action" size={14} aria-hidden="true" />
          <span className="computer-v2-mobile-action">{words.backShort}</span>
        </button>
        <button type="button" className="computer-v2-redo" aria-label={words.redo} title={words.redo} disabled={!v2.canRedo || thinking} onClick={v2.onRedo}>
          <span className="computer-v2-mobile-action">{words.redoShort}</span>
          <ArrowRight size={18} aria-hidden="true" />
        </button>
        {moveCount > 0 && <button type="button" aria-label={computerError ? mw.retry : words.restart} onClick={panel.onRetry}>{words.restartShort}</button>}
        <button type="button" className="computer-v2-save" aria-label={mw.save} disabled={moveCount === 0 || v2.alreadySaved} onClick={panel.onSave}>{words.saveShort}</button>
      </div>
      {moveCount > 0 && <button type="button" className="computer-v2-finish" disabled={thinking} onClick={v2.onAnalyze} aria-label={words.finish} title={words.finish}>
        <span className="computer-v2-legacy-action">{words.finish}</span><span className="computer-v2-mobile-action">{words.finishShort}</span>
      </button>}
    </> : <>
      <p className="computer-v2-note">{v2.lastMove ? <PositionAfter template={words.fromPosition} move={v2.lastMove} /> : words.fromStart}</p>
      <fieldset aria-label={mw.side}>
        <legend>{mw.side}</legend>
        <div className="computer-v2-split">
          {(['w', 'b'] as const).map(side => <button key={side} type="button" aria-pressed={side === computerSide} onClick={() => panel.onSideChange(side)}>
            <img className="computer-v2-king" width="21" height="21" src={`/pieces/classic/${side}K.svg`} alt="" aria-hidden="true" />
            {side === 'w' ? words.asWhite : words.asBlack}
          </button>)}
        </div>
      </fieldset>
      <fieldset aria-label={words.strength}>
        <legend>{words.strength}</legend>
        <div className="computer-v2-strength">
          {PRACTICE_LEVELS.map(([value, name]) =>
            <button type="button" key={value} aria-pressed={v2.strength === value} onClick={() => v2.onStrengthChange(value)}>
              {value !== 'max' && <b>{value}</b>}<span>{words[name]}</span>
            </button>)}
        </div>
        <p className="computer-v2-note computer-v2-caption">{strengthCaption}</p>
      </fieldset>
      {computerError && <p role="alert" className="computer-v2-note">{mw.error}</p>}
      <button type="button" className="computer-v2-primary" disabled={!playable} title={playable ? undefined : mw.notAvailable} onClick={panel.onPlayFromHere}>{words.start}</button>
    </>}
    {panel.notice && <p role="status" className="computer-v2-note">{panel.notice}</p>}
  </section>;
}
