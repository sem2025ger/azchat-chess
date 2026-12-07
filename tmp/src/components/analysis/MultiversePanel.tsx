import { useEffect, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import type { Chess } from 'chess.js';
import { computerPlayCopy, type multiverseCopy } from '../../utils/multiverseCopy';
import type { Language } from '../../translations';
import './computerPlayV2.css';
import { type MultiverseBranch, multiverseBranchPgn } from '../../utils/multiverse';
import { MultiverseEvaluator, type MultiverseScores, formatMultiverseDelta, formatMultiverseScore, multiversePositionsToScore, summarizeMultiverseBranches } from '../../utils/multiverseEvaluation';
import { multiverseShareUrl } from '../../utils/multiverseShare';

type Copy = (typeof multiverseCopy)['en'];
const COMPARE_DEPTH = 12;
const DEPTHS = [4, 8, 12, 16, 20];

type Strength = 1400 | 1700 | 2000 | 2400 | 'max';
const PRESETS = [[1400, 'beginner'], [1700, 'amateur'], [2000, 'club'], [2400, 'strong'], ['max', 'max']] as const;

export interface ComputerPlayV2Props {
  language?: Language;
  lastMove?: string;
  strength: Strength;
  actualElo?: number;
  onStrengthChange: (value: Strength) => void;
  canTakeback: boolean;
  thinking?: boolean;
  takebackCount: number;
  onTakeback: () => void;
  alreadySaved: boolean;
  onAnalyze: () => void;
  onReplay: () => void;
  truth?: { state: 'loading' | 'error' } | {
    state: 'ready';
    critical: { ply: number; moveNumber: number; san: string; mover: 'w' | 'b'; before: string; after: string; bestMove?: string } | null;
    graph: readonly (number | null)[];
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

      <section aria-label={mw.variations} data-testid="multiverse-variations" className={props.v2 ? "computer-v2 computer-v2-variations" : "rounded-xl border border-white/10 bg-[#17191e] p-3 space-y-2"}>
        <div className="flex items-center justify-between gap-2">
          <strong className="text-sm">{mw.variations} ({savedBranches.length})</strong>
          {copyNotice && <span role="status" className="text-xs text-amber-100">{copyNotice}</span>}
        </div>
        {savedBranches.length === 0 && <p className="text-xs text-neutral-400">{mw.empty}</p>}
        <ul className="space-y-1 text-xs">
          {savedBranches.map(branch => <li key={branch.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-white/5 px-2 py-1">
            <span className="min-w-0 truncate" title={branch.moves.join(' ')}>{branch.label} · {branch.moves.length} {mw.plies}</span>
            <span className="flex flex-wrap gap-1">
              <button type="button" className={button} onClick={() => props.onOpen(branch)}>{mw.load}</button>
              <button type="button" className={button} onClick={() => share(branch)}>{mw.link}</button>
              <button type="button" className={button} onClick={() => { try { copyText(multiverseBranchPgn(branch), mw.pgnCopied); } catch { flash(mw.copyFailed); } }}>{mw.share}</button>
              <button type="button" className={button} onClick={() => props.onDelete(branch.id)}>{mw.delete}</button>
            </span>
          </li>)}
        </ul>
        {savedBranches.length > 0 && comparable.length === 0 && <p className="text-xs text-neutral-400">{mw.compareHint}</p>}
        {comparable.map(([rootFen, list]) => {
          const rows = summarizeMultiverseBranches(list, scores);
          const busy = comparing === rootFen;
          const started = rows.some(row => row.score) || busy;
          return <div key={rootFen} data-testid="multiverse-compare" className="rounded border border-white/10 p-2 text-xs space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-neutral-300">{mw.sameRoot}: {list.length}</span>
              <button type="button" className={primary} disabled={busy} onClick={() => compare(rootFen, list)}>{busy ? mw.evaluating : mw.compare}</button>
            </div>
            {started && <table className="w-full text-left"><thead className="text-neutral-400"><tr><th className="pr-2 font-normal">{mw.branch}</th><th className="pr-2 font-normal">{mw.evaluation}</th><th className="pr-2 font-normal">{mw.delta}</th><th className="font-normal">{mw.critical}</th></tr></thead>
              <tbody>{rows.map(row => <tr key={row.id} data-testid="multiverse-compare-row">
                <td className="pr-2">{row.label}</td>
                <td className="pr-2 font-mono">{formatMultiverseScore(row.score)}</td>
                <td className="pr-2 font-mono">{row.deltaFromRoot === undefined ? '…' : formatMultiverseDelta(row.deltaFromRoot)}</td>
                <td>{row.pendingPositions > 0 ? '…' : row.critical ? `${row.critical.moveNumber}${row.critical.mover === 'w' ? '.' : '…'} ${row.critical.san} (−${row.critical.loss.toFixed(2)})` : mw.noMistake}</td>
              </tr>)}</tbody></table>}
          </div>;
        })}
        {evalError && <p role="alert" className="text-xs text-red-300">{mw.evalError}</p>}
      </section>
    </div>
  );
}

function FigurineSan({ san, side }: { san: string; side: 'w' | 'b' }) {
  return <span aria-label={san} className="computer-v2-san">{san.split(/(^[KQRBN]|=[QRBN])/).map((token, index) => {
    const piece = token.match(/^(=)?([KQRBN])$/);
    return piece ? <span key={index}>{piece[1]}<img src={`/pieces/classic/${side}${piece[2]}.svg`} alt="" aria-hidden="true" draggable={false} /></span> : token;
  })}</span>;
}

function EvaluationGraph({ graph, critical, label, drop }: { graph: readonly (number | null)[]; critical?: number; label: string; drop: string }) {
  const x = (n: number) => 6 + n * 228 / Math.max(1, graph.length - 1);
  // Cap the graph scale at ±6 pawns so mate values do not hide smaller swings; textual scores remain exact.
  const y = (score: number) => 37 - Math.max(-6, Math.min(6, score)) * 4.7;
  const path = graph.map((score, i) => score === null ? '' : `${i > 0 && graph[i - 1] !== null ? 'L' : 'M'}${x(i)},${y(score)}`).join(' ');
  const dropScore = critical === undefined ? null : graph[critical];
  const before = critical === undefined ? null : graph[critical - 1];
  return <svg className="computer-v2-graph" viewBox="0 0 240 74" role="img" aria-label={label}>
    <path d="M6,37 H234" className="computer-v2-baseline" />
    <path d={path} className="computer-v2-trend" />
    {critical !== undefined && dropScore != null && <>
      {before != null && <path d={`M${x(critical - 1)},${y(before)} L${x(critical)},${y(dropScore)}`} className="computer-v2-drop" />}
      <circle cx={x(critical)} cy={y(dropScore)} r="3.5" className="computer-v2-drop"><title>{drop}</title></circle>
    </>}
  </svg>;
}

function ComputerPlayCard({ panel, v2, thinking }: { panel: MultiversePanelProps; v2: ComputerPlayV2Props; thinking: boolean }) {
  const { mw, computerBranch, computerGame, computerSide, computerError, playable } = panel;
  const words = computerPlayCopy[v2.language ?? 'en'];
  const sideToMove = computerSide === 'w' ? words.whiteTurn : words.blackTurn;
  const moves = computerBranch?.moves ?? [];
  const ended = !!computerGame?.isGameOver();
  const status = ended ? mw.ended : thinking ? mw.thinking : `${mw.yourMove} · ${sideToMove}`;
  const truth = v2.truth;
  const ready = truth?.state === 'ready' ? truth : undefined;
  const critical = ready?.critical;
  const strengthCaption = v2.strength === 'max' ? words.noLimit
    : `${words.rating} · ≈${v2.actualElo ?? v2.strength} Elo`;
  const accuracy = (value: number | null) => value === null ? '—' :
    `${new Intl.NumberFormat(v2.language === 'ua' ? 'uk' : v2.language ?? 'en', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value)}%`;

  const save = <button type="button" disabled={moves.length === 0 || v2.alreadySaved} onClick={panel.onSave}>{mw.save}</button>;
  const duplicate = v2.alreadySaved && panel.notice !== words.alreadySaved
    ? <p className="computer-v2-note">{words.alreadySaved}</p> : null;

  return <section className="computer-v2" data-testid="multiverse-play"
    data-computer-v2={truth ? 'truth' : computerBranch ? 'during' : 'before'} aria-label={truth ? words.truth : words.title}>
    <header className="computer-v2-header">
      <h2 className="computer-v2-title">{truth ? words.truth : words.title}</h2>
      {(computerBranch || truth) && <button type="button" className="computer-v2-icon" onClick={panel.onReturn} aria-label={mw.stop} title={mw.stop}><ArrowLeft size={18} aria-hidden="true" /></button>}
    </header>

    {truth ? <>
      {truth.state === 'loading' && <p className="computer-v2-status" role="status" data-thinking="true">{mw.evaluating}</p>}
      {truth.state === 'error' && <div>
        <p className="computer-v2-note" role="alert">{mw.evalError}</p>
        <button type="button" onClick={v2.onAnalyze}>{mw.retry}</button>
      </div>}
      {ready && <>
        {critical ? <div className="computer-v2-mistake">
          <strong className="computer-v2-critical">{critical.moveNumber}{critical.mover === 'w' ? '.' : '…'} {critical.san}?</strong>
          <div className="computer-v2-note">{words.evaluation}: <b>{critical.before} → {critical.after}</b></div>
          {critical.bestMove && <div className="computer-v2-note">{words.best}: <b>{critical.bestMove}</b></div>}
        </div> : <p className="computer-v2-note" role="status">{mw.noMistake}</p>}
        <EvaluationGraph graph={ready.graph} critical={critical?.ply} label={words.graph} drop={words.drop} />
        <dl className="computer-v2-split">
          <div><dt>{words.accuracy}</dt><dd>{accuracy(ready.playerAccuracy)}</dd></div>
          <div><dt>{words.computer}</dt><dd>{accuracy(ready.computerAccuracy)}</dd></div>
        </dl>
        <p className="computer-v2-note">{words.takebackCount.replace('{count}', String(v2.takebackCount))}</p>
        {critical && <button type="button" className="computer-v2-primary" onClick={v2.onReplay}>{words.replay}</button>}
        {save}
        {duplicate}
      </>}
    </> : computerBranch ? <>
      <div className="computer-v2-status" role="status" data-thinking={thinking || undefined}>
        <span className="computer-v2-dot" data-active={!ended && !thinking && !computerError || undefined} aria-hidden="true" />
        <span className="computer-v2-status-text">{computerError ? mw.error : status}</span>
        {v2.actualElo !== undefined && v2.actualElo !== v2.strength && <span className="computer-v2-rating">≈{v2.actualElo} Elo</span>}
      </div>
      <div className="computer-v2-moves" data-testid="multiverse-moves">
        {moves.length ? moves.map((san, index) =>
          <FigurineSan key={index} san={san} side={computerBranch.positions[index]?.split(' ')[1] === 'b' ? 'b' : 'w'} />)
          : <p className="computer-v2-note">{words.firstMove}</p>}
      </div>
      <div className="computer-v2-actions">
        <button type="button" disabled={!v2.canTakeback || thinking} onClick={v2.onTakeback}>{words.takeback}</button>
        {moves.length > 0 && <button type="button" onClick={panel.onRetry}>{computerError ? mw.retry : words.restart}</button>}
        {save}
      </div>
      {duplicate}
      {moves.length >= 6 && <button type="button" className="computer-v2-primary" onClick={v2.onAnalyze}>{words.analyze}</button>}
    </> : <>
      <p className="computer-v2-note">{v2.lastMove ? words.fromPosition.replace('{move}', v2.lastMove) : words.fromStart}</p>
      <fieldset>
        <legend>{mw.side}</legend>
        <div className="computer-v2-split">
          {(['w', 'b'] as const).map(side => <button key={side} type="button" aria-pressed={side === computerSide} onClick={() => panel.onSideChange(side)}>
            <img className="computer-v2-king" width="21" height="21" src={`/pieces/classic/${side}K.svg`} alt="" aria-hidden="true" />
            {side === 'w' ? words.asWhite : words.asBlack}
          </button>)}
        </div>
      </fieldset>
      <fieldset>
        <legend>{words.strength}</legend>
        <div className="computer-v2-strength">
          {PRESETS.map(([value, name]) =>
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
