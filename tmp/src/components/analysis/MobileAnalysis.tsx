import { useState, type ReactNode } from 'react';
import { ClipboardCopy, Check } from 'lucide-react';
import { colorizeAnalysisMoves, formatPlayedMoves, type AnalysisSide } from '../../utils/mobileAnalysisNotation';
import { useLanguage } from '../../context/LanguageContext';
import type { EngineResult } from '../../utils/StockfishEngine';
import Notation from '../Notation';
import { analysisCopy } from './copy';
import { mobileAnalysisCopy } from './mobileAnalysisCopy';
import './mobileAnalysis.css';

type Tab = 'analysis' | 'moves';
interface Line { evaluation: number; mate?: number | null; moves: string[] }
interface MovePair { n: number; w: string; b?: string; wIndex: number; bIndex: number }

export function MobileAnalysisHeader({ activeTab, onTab, actions }: {
  activeTab: Tab; onTab: (tab: Tab) => void;
  actions: ReactNode;
}) {
  const { language, t } = useLanguage();
  const words = analysisCopy[language];
  return <header className="mobile-analysis-header md:hidden" data-mobile-analysis-header>
    <div className="mobile-analysis-topbar">
      <div className="mobile-analysis-tabs" role="group" aria-label={words.analysis}>
        {(['analysis', 'moves'] as const).map(tab => <button key={tab} type="button"
          aria-pressed={activeTab === tab} aria-controls="mobile-analysis-details" onClick={() => onTab(tab)}>
          {t(`game.tabs.${tab}`)}
        </button>)}
      </div>
      <span className="mobile-analysis-engine">Stockfish 19</span>
      {actions}
    </div>
  </header>;
}

const scoreText = (result?: { evaluation: number; mate?: number | null } | null) =>
  !result ? '—' : result.mate != null
    ? `${result.mate < 0 ? '−' : ''}M${Math.abs(result.mate)}`
    : `${result.evaluation > 0 ? '+' : ''}${result.evaluation.toFixed(2)}`;

// Presentation only: preserve SAN in the session, engine and accessible label.
function FigurineMove({ move, side }: { move: string; side: AnalysisSide }) {
  return <span className="mobile-analysis-san">{move.split(/(^[KQRBN]|=[QRBN])/).map((part, index) => {
    const piece = /^[KQRBN]$/.test(part) ? part : /^=[QRBN]$/.test(part) ? part[1] : null;
    return piece ? <span key={index}>{part.startsWith('=') ? '=' : ''}<img
      className="mobile-analysis-figurine" src={`/pieces/classic/${side}${piece}.svg`}
      width={33} height={33} alt="" aria-hidden="true" draggable={false} />
      {side === 'w' && <span className="computer-v2-light-figurine"
        style={{ maskImage: `url(/pieces/classic/b${piece}.svg)`, WebkitMaskImage: `url(/pieces/classic/b${piece}.svg)` }}
        aria-hidden="true" />}</span> : part;
  })}</span>;
}

export function MobileAnalysisDetails({ activeTab, result, lines, loading, failed, moves,
  currentIndex, onMove, depth, startSide = 'w', lineCount = 2 }: {
  activeTab: Tab; result: EngineResult | null; lines?: Line[]; loading: boolean; failed: boolean;
  moves: MovePair[]; currentIndex: number; onMove: (index: number) => void;
  depth: number; startSide?: AnalysisSide; lineCount?: 2 | 3;
}) {
  const { language, t } = useLanguage();
  const copy = mobileAnalysisCopy[language];
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const copyMoves = async () => {
    if (!moves.some(row => row.w || row.b)) return;
    try { await navigator.clipboard.writeText(formatPlayedMoves(moves)); setCopyStatus('copied'); }
    catch { setCopyStatus('error'); }
  };
  const visibleLines = result ? lines?.slice(0, lineCount) || [] : [];
  return <section id="mobile-analysis-details" className="mobile-analysis-details md:hidden"
    aria-label={t(`game.tabs.${activeTab}`)}>
    {activeTab === 'analysis' ? <>
      <div className="sr-only">
        <span>{copy.lines}</span><span>{result?.depth || 0}/{depth}</span>
      </div>
      <div id="mobile-engine-lines" aria-label={copy.lines} aria-busy={loading && !failed}>
        {Array.from({ length: lineCount }, (_, index) => {
          const line = visibleLines[index];
          return <div key={index} className="mobile-analysis-line" data-mobile-engine-line>
            <span className="mobile-analysis-score">{scoreText(line)}</span>
            <p tabIndex={line ? 0 : undefined} aria-label={`${copy.lines}: ${index + 1}${line ? `. ${line.moves.join(' ')}` : ''}`}>
              {failed ? t('game.analysis.unavailable') : line?.moves.length
                ? colorizeAnalysisMoves(line.moves, startSide).map(({ move, side }, moveIndex) => side
                  ? <FigurineMove key={moveIndex} move={move} side={side} />
                  : <span key={moveIndex} className="mobile-analysis-san">{move}</span>)
                : t(loading ? 'game.analysis.analyzing' : 'game.analysis.ready')}
            </p>
          </div>;
        })}
      </div>
    </> : <div className="mobile-analysis-moves">
      {/* Floating, icon-only control: keeps both rows of played moves in view. */}
      <button type="button" data-copy-moves className="mobile-analysis-moves-copy"
        aria-label={copyStatus === 'copied' ? copy.copied : copy.copyMoves}
        title={copyStatus === 'copied' ? copy.copied : copy.copyMoves}
        data-copy-status={copyStatus}
        disabled={!moves.some(row => row.w || row.b)} onClick={() => void copyMoves()}>
        {copyStatus === 'copied' ? <Check size={19} aria-hidden="true"/> : <ClipboardCopy size={19} aria-hidden="true"/>}
      </button>
      <span className="sr-only" role="status" aria-live="polite">
        {copyStatus === 'copied' ? copy.copied : copyStatus === 'error' ? copy.copyFailed : ''}
      </span>
      <div className="mobile-analysis-moves-scroll" tabIndex={0}>
      {moves.length ? <table><tbody>{moves.map(move => <tr key={move.n}>
        <th scope="row">{move.n}.</th>
        <td>{move.w && <button type="button" aria-current={currentIndex === move.wIndex ? 'step' : undefined}
          onClick={() => onMove(move.wIndex)}><Notation text={move.w} /></button>}</td>
        <td>{move.b && <button type="button" aria-current={currentIndex === move.bIndex ? 'step' : undefined}
          onClick={() => onMove(move.bIndex)}><Notation text={move.b} side="b" /></button>}</td>
      </tr>)}</tbody></table> : <p className="mobile-analysis-notice">{t('game.analysis.nomoves')}</p>}
      </div>
    </div>}
  </section>;
}
