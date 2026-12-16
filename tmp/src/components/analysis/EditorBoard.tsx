import { useRef, type DragEvent, type PointerEvent } from 'react';
import { useThemeContext } from '../../context/ThemeContext';
import { BOARD_THEMES, pieceAssetSrc } from '../../lib/chessThemes';
import type { PositionDraft } from '../../utils/analysisWorkspace';
import type { AnalysisWords } from './copy';

interface EditorBoardProps {
  draft: PositionDraft;
  selected: string;
  words: AnalysisWords;
  onPlace: (index: number, piece?: string) => void;
  onMove: (from: number, to: number) => void;
  mobile?: boolean;
}

const files = 'abcdefgh';
const pieces = /^[KQRBNPkqrbnp]$/;

// This replaces (rather than overlaps) the normal board during desktop setup.
// It accepts incomplete positions: chess.js validation is done only on Apply.
export default function EditorBoard({ draft, selected, words, onPlace, onMove, mobile = false }: EditorBoardProps) {
  const { boardTheme, pieceTheme, specialThemesEnabled } = useThemeContext();
  const colors = BOARD_THEMES[specialThemesEnabled ? boardTheme : 'Classic Green'] || BOARD_THEMES['Classic Green'];
  const drag = useRef<{ pointerId: number; from: number; x: number; y: number; capture: HTMLElement } | null>(null);
  const suppressClick = useRef(false);

  const pieceAsset = (piece: string) => {
    const code = `${piece === piece.toUpperCase() ? 'w' : 'b'}${piece.toUpperCase()}`;
    return pieceAssetSrc(pieceTheme, code);
  };

  const indexAt = (event: PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const col = Math.floor(8 * (event.clientX - bounds.left) / bounds.width);
    const row = Math.floor(8 * (event.clientY - bounds.top) / bounds.height);
    return col >= 0 && col < 8 && row >= 0 && row < 8 ? row * 8 + col : -1;
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !event.isPrimary) return;
    suppressClick.current = false;
    const index = indexAt(event);
    if (index < 0 || !draft.squares[index]) return;
    const capture = mobile ? (event.target as HTMLElement).closest<HTMLElement>('[data-editor-index]') : event.currentTarget;
    if (!capture) return;
    drag.current = { pointerId: event.pointerId, from: index, x: event.clientX, y: event.clientY, capture };
    capture.setPointerCapture(event.pointerId);
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state || state.pointerId !== event.pointerId) return;
    drag.current = null;
    if (state.capture.hasPointerCapture(event.pointerId)) state.capture.releasePointerCapture(event.pointerId);
    if (Math.hypot(event.clientX - state.x, event.clientY - state.y) < 8) return;
    // A dragged piece can be placed freely, without chess move-legality constraints.
    const to = indexAt(event);
    if (to >= 0 && to !== state.from) onMove(state.from, to);
    suppressClick.current = true;
    event.preventDefault();
  };

  const onDrop = (event: DragEvent<HTMLButtonElement>, index: number) => {
    event.preventDefault();
    const piece = event.dataTransfer.getData('application/x-chessaz-piece');
    if (pieces.test(piece)) onPlace(index, piece);
  };

  return (
    <div className="w-full rounded-none md:rounded-lg relative overflow-hidden p-0 md:p-3 bg-[#262421] md:border-[6px] md:border-[#312e2b] shadow-[0_16px_38px_-18px_rgba(0,0,0,0.72)] desktop-editor-board">
      <div data-coordinate-axis="rank" aria-hidden="true" className="hidden lg:grid grid-rows-8 absolute left-0 top-[calc(0.75rem+1px)] bottom-[calc(0.75rem+1px)] w-3 text-[0.65rem] font-bold text-neutral-400 pointer-events-none">
        {[8,7,6,5,4,3,2,1].map(n => <span key={n} className="flex items-center justify-center">{n}</span>)}
      </div>
      <div data-coordinate-axis="file" aria-hidden="true" className="hidden lg:grid grid-cols-8 absolute left-[calc(0.75rem+1px)] right-[calc(0.75rem+1px)] bottom-0 h-3 text-[0.65rem] font-bold text-neutral-400 pointer-events-none">
        {[...files].map(f => <span key={f} className="flex items-center justify-center">{f}</span>)}
      </div>
      {/* External ranks/files on phones. The original desktop coordinate rails
          remain untouched; neither axes nor labels intercept editor gestures. */}
      <div className="flex w-full items-stretch gap-[3px] md:block">
        <div data-coordinate-axis="rank-mobile" aria-hidden="true"
          className="grid w-[18px] shrink-0 grid-rows-8 text-[12px] font-semibold tabular-nums text-[#d3c5a5] md:hidden">
          {[8,7,6,5,4,3,2,1].map(rank => <span key={rank} className="flex items-center justify-center">{rank}</span>)}
        </div>
        <div className="aspect-square min-w-0 flex-1 overflow-hidden rounded-sm border border-black/40 md:w-full md:flex-none">
          <div
          aria-label={words.editor}
          data-selected-piece={selected || "erase"}
          data-main-position-editor
          className={`grid h-full w-full grid-cols-8 grid-rows-8 ${mobile ? '' : 'touch-none'}`}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={() => { drag.current = null; }}
        >
          {draft.squares.map((piece, index) => {
            const dark = (Math.floor(index / 8) + index % 8) % 2 === 1;
            const square = `${files[index % 8]}${8 - Math.floor(index / 8)}`;
            return (
              <button key={square} type="button" data-editor-index={index}
                aria-label={`${words.square} ${square}${piece ? ', ' + (piece === piece.toUpperCase() ? words.white : words.black) + ' ' + words[piece.toLowerCase() as 'k' | 'q' | 'r' | 'b' | 'n' | 'p'] : ''}`}
                onClick={() => {
                  if (suppressClick.current) { suppressClick.current = false; return; }
                  // Mobile: tap an occupied square to remove only that piece.
                  // Empty squares still place the selected piece, while drag moves pieces.
                  // Desktop retains its existing tap-to-replace behavior.
                  onPlace(index, mobile && piece ? '' : undefined);
                }}
                onContextMenu={event => { event.preventDefault(); onPlace(index, ''); }}
                onDragOver={event => event.preventDefault()}
                onDrop={event => onDrop(event, index)}
                className={`relative flex aspect-square min-w-0 items-center justify-center focus-visible:z-10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-200 ${mobile && piece ? 'touch-none' : ''} ${dark ? colors.dark : colors.light}`}
              >
                {piece && <img src={pieceAsset(piece)} draggable={false} alt="" aria-hidden="true"
                  className={`pointer-events-none select-none h-[89%] w-[89%] object-contain ${piece === piece.toLowerCase() ? 'desktop-editor-black-piece' : ''}`} />}
                {/* Medium-width tablet fallback only; phone axes are outside cells. */}
                {index % 8 === 0 && <span aria-hidden="true" className="pointer-events-none hidden md:block lg:hidden absolute left-1 top-0.5 text-[0.7rem] font-bold text-black/45">{8 - Math.floor(index / 8)}</span>}
                {index >= 56 && <span aria-hidden="true" className="pointer-events-none hidden md:block lg:hidden absolute bottom-0.5 right-1 text-[0.7rem] font-bold text-black/45">{files[index % 8]}</span>}
              </button>
            );
          })}
          </div>
        </div>
      </div>
      <div data-coordinate-axis="file-mobile" aria-hidden="true"
        className="ml-[21px] grid h-[17px] grid-cols-8 text-[12px] font-semibold tracking-wide text-[#d3c5a5] md:hidden">
        {[...files].map(file => <span key={file} className="flex items-center justify-center">{file}</span>)}
      </div>
    </div>
  );
}
