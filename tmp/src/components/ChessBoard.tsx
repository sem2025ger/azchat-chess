import { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback, memo } from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { useOptionalLanguage } from '../context/LanguageContext';
import { translations } from '../translations';
import { useThemeContext } from '../context/ThemeContext';
import { BOARD_THEMES, pieceAssetSrc, type BoardTheme, type PieceTheme } from '../lib/chessThemes';
import { Chess, type Square, type Move, type PieceSymbol, type Color } from 'chess.js';
import { squareAtPoint, type BoardRect } from '../utils/boardCoordinates';

interface PointerDrag {
  pointerId: number;
  source: Square;
  fen: string;
  orientation: 'w' | 'b';
  bounds: BoardRect;
  board: HTMLDivElement;
  element: HTMLElement;
  startX: number;
  startY: number;
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  moved: boolean;
  wasSelected: boolean;
}

interface PieceData {
  id: string;
  type: PieceSymbol;
  color: Color;
  square: Square;
}

function getBoardPieces(game: Chess): PieceData[] {
  const pieces: PieceData[] = [];
  const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  for (let r = 1; r <= 8; r++) {
    for (const f of files) {
      const sq = `${f}${r}` as Square;
      const p = game.get(sq);
      if (p) pieces.push({ id: '', type: p.type, color: p.color, square: sq });
    }
  }
  return pieces;
}

function cx(...inputs: (string | undefined | null | false)[]) {
  return twMerge(clsx(inputs));
}

export type ChessBoardMoveRefusal = 'offline' | 'syncing' | 'viewing_history' | 'not_your_turn' | 'illegal';

type GuardedOrigin = { square: Square; color: Color; type: PieceSymbol };

function legalTargets(game: Chess, origin: GuardedOrigin): Square[] {
  const piece = game.get(origin.square);
  if (!piece || piece.color !== origin.color || piece.type !== origin.type || piece.color !== game.turn()) return [];
  return game.moves({ square: origin.square, verbose: true }).map(move => move.to);
}

function ChessBoard({
  className,
  showCoordinates = true,
  markInsideCoordinates = false,
  externalCoordinatesOnDesktop = false,
  externalCoordinates = false,
  highlightedSquares = [],
  game,
  onMove,
  orientation = 'w',
  overrideBoardTheme,
  overridePieceTheme,
  readOnly = false,
  preserveSelectionOnRefusal = false,
  onReadOnlyTap,
  beforeMove,
  confirmMovesMobile = false,
  homeBlackInk = false,
  homeChessComPalette = false,
}: {
  className?: string;
  showCoordinates?: boolean;
  markInsideCoordinates?: boolean;
  externalCoordinatesOnDesktop?: boolean;
  externalCoordinates?: boolean;
  highlightedSquares?: Square[];
  game?: Chess;
  onMove?: (source: string, target: string, promotion?: string) => boolean | ChessBoardMoveRefusal;
  orientation?: 'w' | 'b';
  overrideBoardTheme?: BoardTheme;
  overridePieceTheme?: PieceTheme;
  readOnly?: boolean;
  preserveSelectionOnRefusal?: boolean;
  onReadOnlyTap?: () => void;
  /** Reject before an optional promotion/confirmation dialog; onMove still validates at commit. */
  beforeMove?: () => boolean;
  confirmMovesMobile?: boolean;
  homeBlackInk?: boolean;
  homeChessComPalette?: boolean;
}) {
  const { boardTheme, pieceTheme, specialThemesEnabled } = useThemeContext();
  const locale = useOptionalLanguage();
  const label = (key: string) => locale ? locale.t(key) : translations[key].en;
  const [localGame, setLocalGame] = useState(() => new Chess());

  const activeGame = game || localGame;

  const [legacySelectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [legacyLegalMoves, setLegalMoves] = useState<string[]>([]);
  const [guardedOrigin, setGuardedOrigin] = useState<GuardedOrigin | null>(null);
  const pointerDrag = useRef<PointerDrag | null>(null);
  const dragFrame = useRef<number | null>(null);

  const boardFrame = useRef<HTMLDivElement>(null);
  const previousOrientation = useRef(orientation);
  useLayoutEffect(() => {
    if (previousOrientation.current === orientation) return;
    previousOrientation.current = orientation;
    const board = boardFrame.current;
    if (!board) return;

    const pieces = Array.from(board.querySelectorAll<HTMLElement>('[data-piece-square]'), piece =>
      [piece, piece.style.transitionProperty] as const);
    for (const [piece] of pieces) piece.style.transitionProperty = 'none';
    // Commit the mirrored positions before restoring ordinary move transitions.
    void board.offsetWidth;
    for (const [piece, transition] of pieces) piece.style.transitionProperty = transition;

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const fade = board.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
    return () => fade.cancel();
  }, [orientation]);

  const [pendingPromotion, setPendingPromotion] = useState<{ source: string; target: string; color: Color } | null>(null);
  const [pendingConfirmation, setPendingConfirmation] = useState<{ source: string; target: string; promotion: string } | null>(null);

  const activeFen = activeGame.fen();
  // Derive guarded hints from the position being rendered, not the last tapped
  // position. This also prevents a frame with stale dots when entering history.
  const guardedMoves = useMemo(() => preserveSelectionOnRefusal && guardedOrigin
    ? legalTargets(new Chess(activeFen), guardedOrigin)
    : [], [activeFen, guardedOrigin, preserveSelectionOnRefusal]);
  const selectedSquare = preserveSelectionOnRefusal
    ? guardedMoves.length ? guardedOrigin?.square ?? null : null
    : legacySelectedSquare;
  const legalMoves = preserveSelectionOnRefusal ? guardedMoves : legacyLegalMoves;

  function clearSelection() {
    if (preserveSelectionOnRefusal) setGuardedOrigin(null);
    else { setSelectedSquare(null); setLegalMoves([]); }
  }

  function selectOrigin(square: string) {
    if (preserveSelectionOnRefusal) {
      const piece = activeGame.get(square as Square);
      setGuardedOrigin(piece?.color === activeGame.turn() ? { square: square as Square, ...piece } : null);
    } else {
      setSelectedSquare(square);
      const moves = activeGame.moves({ square: square as Square, verbose: true }) as Move[];
      setLegalMoves(moves.map(move => move.to));
    }
  }

  const cancelDrag = useCallback(() => {
    if (dragFrame.current !== null) cancelAnimationFrame(dragFrame.current);
    dragFrame.current = null;
    const drag = pointerDrag.current;
    pointerDrag.current = null;
    if (!drag) return;
    drag.element.style.removeProperty('transform');
    drag.element.style.removeProperty('transition');
    drag.element.style.removeProperty('z-index');
    if (drag.board.hasPointerCapture(drag.pointerId)) {
      drag.board.releasePointerCapture(drag.pointerId);
    }
  }, []);

  useEffect(() => {
    if (preserveSelectionOnRefusal) {
      setGuardedOrigin(origin => origin && legalTargets(new Chess(activeFen), origin).length ? origin : null);
    } else {
      setSelectedSquare(null);
      setLegalMoves([]);
      setGuardedOrigin(null);
    }
    setPendingPromotion(null);
    setPendingConfirmation(null);
    cancelDrag();
    return cancelDrag;
  }, [activeFen, orientation, readOnly, preserveSelectionOnRefusal, cancelDrag]);

  // The new position is rendered in the same commit, without an effect/state round trip.
  const visualPieces = useMemo(() => getBoardPieces(activeGame).map(p => ({
    ...p,
    id: `${p.color}${p.type}-${p.square}`,
  })), [activeGame]);

  const lastMove = useMemo(() => {
    const history = activeGame.history({ verbose: true }) as Move[];
    const last = history.at(-1);
    return last ? { from: last.from, to: last.to } : null;
  }, [activeGame]);

  // Square-based keys remount the destination. Animate only the committed
  // position, including server snapshots that carry no move history.
  const previousBoard = useRef({ visualPieces, orientation, fen: activeFen });
  const dropOffset = useRef<{ from: string; to: string; x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    const previous = previousBoard.current;
    previousBoard.current = { visualPieces, orientation, fen: activeFen };
    if (previous.fen === activeFen && previous.orientation === orientation) return;
    const drop = dropOffset.current;
    dropOffset.current = null;
    const board = boardFrame.current;
    if (!board?.closest('[data-mobile-play]') || previous.orientation !== orientation ||
        !board.closest('.play-lobby-screen, .live-page[data-live-active]') ||
        !window.matchMedia('(max-width: 767px) and (prefers-reduced-motion: no-preference)').matches) return;

    const before = new Set(previous.visualPieces.map(p => p.id));
    const after = new Set(visualPieces.map(p => p.id));
    const arrivals = visualPieces.filter(p => !before.has(p.id));
    const departures = previous.visualPieces.filter(p => !after.has(p.id));
    if (departures.length > 2 || arrivals.length > 2 ||
        (arrivals.length === 2 && arrivals.map(p => p.type).sort().join('') !== 'kr')) return;
    const direction = orientation === 'w' ? 100 : -100;
    for (const piece of arrivals) {
      const source = departures.find(p => p.color === piece.color && p.type === piece.type);
      if (!source) continue;
      const element = board.querySelector<HTMLElement>(`[data-piece-square="${piece.square}"]`);
      if (!element?.animate) continue;
      const offset = drop?.from === source.square && drop.to === piece.square ? drop : null;
      const x = direction * (source.square.charCodeAt(0) - piece.square.charCodeAt(0)) + (offset?.x ?? 0);
      const y = direction * (Number(piece.square[1]) - Number(source.square[1])) + (offset?.y ?? 0);
      if (Math.hypot(x, y) < 1) continue;
      element.animate([
        { transform: `translate3d(${x}%, ${y}%, 0)`, zIndex: '45' },
        { transform: 'translate3d(0, 0, 0)', zIndex: '45' },
      ], { duration: offset ? 55 : 100, easing: 'ease-out' });
    }
  }, [activeFen, orientation, visualPieces]);

  const activeBoardThemeName: BoardTheme = overrideBoardTheme || boardTheme || 'Classic Green';
  const activeBoardTheme = specialThemesEnabled
    ? BOARD_THEMES[activeBoardThemeName as BoardTheme] || BOARD_THEMES['Classic Green']
    : BOARD_THEMES['Classic Green'];

  const ranks = orientation === 'w' ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8];
  const files =
    orientation === 'w'
      ? ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
      : ['h', 'g', 'f', 'e', 'd', 'c', 'b', 'a'];

  const handleMove = (source: string, target: string, chosenPromotion?: string, confirmed = false) => {
    const piece = activeGame.get(source as Square);
    const isPawnPromotion =
      piece?.type === 'p' &&
      ((piece.color === 'w' && target[1] === '8') || (piece.color === 'b' && target[1] === '1'));

    const needsPromotion = isPawnPromotion && !chosenPromotion;
    if (beforeMove && (needsPromotion || (confirmMovesMobile && !confirmed && window.matchMedia('(max-width: 767px)').matches))
      && !beforeMove()) {
      setPendingPromotion(null);
      setPendingConfirmation(null);
      if (preserveSelectionOnRefusal) selectOrigin(source);
      return false;
    }

    if (needsPromotion) {
      setPendingPromotion({ source, target, color: piece.color });
      return false;
    }

    const promotion = chosenPromotion || 'q';
    const moveObj = { from: source, to: target, promotion };
    // In quick games this remains off by default. Validate the candidate locally
    // before offering confirmation; never send a pending move to the server.
    if (confirmMovesMobile && !confirmed && window.matchMedia('(max-width: 767px)').matches) {
      try {
        const candidate = new Chess(activeFen);
        candidate.move(moveObj);
        setPendingPromotion(null);
        setPendingConfirmation({ source, target, promotion });
        return false;
      } catch {
        return false;
      }
    }
    setPendingConfirmation(null);
    if (onMove) {
      const moved = onMove(source, target, promotion);
      if (moved === true) {
        clearSelection();
        setPendingPromotion(null);
        return true;
      }
      if (preserveSelectionOnRefusal) {
        selectOrigin(source);
        setPendingPromotion(null);
      }
    } else {
      try {
        const nextGame = new Chess(activeFen);
        const move = nextGame.move(moveObj);
        if (move) {
          setLocalGame(nextGame);
          clearSelection();
          setPendingPromotion(null);
          return true;
        }
      } catch {
        return false;
      }
    }
    return false;
  };

  const onSquareClick = (square: string) => {
    if (pendingConfirmation) setPendingConfirmation(null);
    if (readOnly) {
      onReadOnlyTap?.();
      return;
    }

    const clickedPiece = activeGame.get(square as Square);

    if (selectedSquare) {
      if (selectedSquare === square) {
        clearSelection();
        return;
      }

      const selectedPiece = activeGame.get(selectedSquare as Square);
      if (!selectedPiece || selectedPiece.color !== activeGame.turn()) {
        clearSelection();
      } else {
        const isLegal = (legalMoves as readonly string[]).includes(square);

        if (isLegal) {
          if (!preserveSelectionOnRefusal) clearSelection();
          handleMove(selectedSquare, square);
          return;
        } else {
          if (clickedPiece && clickedPiece.color === activeGame.turn()) {
            selectOrigin(square);
            return;
          } else {
            clearSelection();
            return;
          }
        }
      }
    }

    if (clickedPiece && clickedPiece.color === activeGame.turn()) {
      selectOrigin(square);
    } else {
      clearSelection();
    }
  };

  const handleDragStart = (e: React.DragEvent, square: string) => {
    if (readOnly || window.matchMedia('(min-width: 1280px)').matches) {
      e.preventDefault();
      return;
    }
    const piece = activeGame.get(square as Square);
    if (piece && piece.color === activeGame.turn()) {
      e.dataTransfer.setData('text/plain', square);
    } else {
      e.preventDefault();
    }
  };

  const handleDrop = (e: React.DragEvent, square: string) => {
    e.preventDefault();
    if (readOnly) return;
    const source = e.dataTransfer.getData('text/plain');
    if (source && source !== square) {
      handleMove(source, square);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handledTouch = useRef(false);
  const mobilePlayTouch = (element: HTMLElement) =>
    window.matchMedia('(max-width: 767px)').matches && !!element.closest('[data-mobile-play]')
    // After the game a swipe on the board scrolls the page; pieces move by taps, as in Analysis.
    // With the computer block open the page does not scroll, so the board takes every touch again.
    && !element.closest('[data-live-game-layout]:not([data-live-active], [data-practice-open])');

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    handledTouch.current = !readOnly && !pendingPromotion && e.pointerType === 'touch' && mobilePlayTouch(e.currentTarget);
    if ((!window.matchMedia('(min-width: 1280px)').matches && !handledTouch.current) ||
        e.button !== 0 || !e.isPrimary || readOnly || pendingPromotion) return;
    const bounds = e.currentTarget.getBoundingClientRect();
    const square = squareAtPoint(e.clientX, e.clientY, bounds, orientation);
    if (!square) return;
    e.preventDefault();
    const piece = activeGame.get(square);
    if (piece?.color === activeGame.turn()) {
      const element = e.currentTarget.querySelector<HTMLElement>(`[data-piece-square="${square}"]`);
      if (!element) return;
      dropOffset.current = null;
      if (handledTouch.current) element.getAnimations?.().forEach(animation => animation.cancel());
      pointerDrag.current = {
        pointerId: e.pointerId, source: square, fen: activeFen, orientation, bounds,
        board: e.currentTarget, element, startX: e.clientX, startY: e.clientY,
        x: e.clientX, y: e.clientY,
        scaleX: bounds.width / e.currentTarget.offsetWidth,
        scaleY: bounds.height / e.currentTarget.offsetHeight,
        moved: false, wasSelected: selectedSquare === square,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
      if (selectedSquare !== square) onSquareClick(square);
    } else {
      onSquareClick(square);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = pointerDrag.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (!drag.moved && Math.hypot(drag.x - drag.startX, drag.y - drag.startY) < 4) return;
    drag.moved = true;
    if (dragFrame.current !== null) return;
    dragFrame.current = requestAnimationFrame(() => {
      dragFrame.current = null;
      if (pointerDrag.current !== drag) return;
      drag.element.style.transition = 'none';
      drag.element.style.zIndex = '50';
      drag.element.style.transform = `translate3d(${(drag.x - drag.startX) / drag.scaleX}px, ${(drag.y - drag.startY) / drag.scaleY}px, 0)`;
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = pointerDrag.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const target = squareAtPoint(e.clientX, e.clientY, drag.bounds, orientation);
    cancelDrag();
    if (readOnly || drag.fen !== activeFen || drag.orientation !== orientation) return;
    if (drag.moved && target && target !== drag.source && legalMoves.includes(target)) {
      if (handledTouch.current) {
        dropOffset.current = {
          from: drag.source, to: target,
          x: (e.clientX - drag.startX) * 800 / drag.bounds.width,
          y: (e.clientY - drag.startY) * 800 / drag.bounds.height,
        };
      }
      if (!handleMove(drag.source, target)) dropOffset.current = null;
    } else if (!drag.moved && drag.wasSelected) {
      onSquareClick(drag.source);
    }
  };

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    // Touch pointerdown already selected the square. Keep keyboard clicks.
    if (handledTouch.current && (e.detail !== 0 || (e.nativeEvent as PointerEvent).pointerType === 'touch')) return;
    if (window.matchMedia('(min-width: 1280px)').matches && e.detail !== 0) return;
    const square = (e.target as Element).closest<HTMLElement>('[data-square]')?.dataset.square;
    if (square) onSquareClick(square);
  };

  return (
    <div
      ref={boardFrame}
      className={cx(
        'w-full rounded-lg relative overflow-hidden transition-all duration-500 touch-manipulation',
        'p-2 md:p-3 bg-[#262421] border-[6px] border-[#312e2b] shadow-[0_16px_38px_-18px_rgba(0,0,0,0.72),inset_0_0_10px_rgba(0,0,0,0.28)]',
        className
      )}
    >
      {showCoordinates && (externalCoordinates || externalCoordinatesOnDesktop) && (
        <>
          {/* Use the existing desktop frame gutters; the square grid and pointer bounds stay unchanged. */}
          <div
            data-coordinate-axis="rank"
            aria-hidden="true"
            className={cx("grid-rows-8 absolute w-3 text-[0.65rem] leading-none font-bold text-neutral-400 select-none pointer-events-none", externalCoordinates ? "grid -left-4 top-px bottom-px" : "hidden lg:grid left-0 top-[calc(0.75rem+1px)] bottom-[calc(0.75rem+1px)]")}
          >
            {ranks.map(rank => <span key={rank} className="flex items-center justify-center">{rank}</span>)}
          </div>
          <div
            data-coordinate-axis="file"
            aria-hidden="true"
            className={cx("grid-cols-8 absolute h-3 text-[0.65rem] leading-none font-bold text-neutral-400 select-none pointer-events-none", externalCoordinates ? "grid left-px right-px -bottom-4" : "hidden lg:grid left-[calc(0.75rem+1px)] right-[calc(0.75rem+1px)] bottom-0")}
          >
            {files.map(file => <span key={file} className="flex items-center justify-center">{file}</span>)}
          </div>
        </>
      )}
      <div className="aspect-square w-full rounded-sm overflow-hidden relative shadow-2xl border border-black/40">
        <div
          className="grid grid-cols-8 grid-rows-8 w-full h-full relative z-0 xl:touch-none"
          data-play-grid=""
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={cancelDrag}
          onLostPointerCapture={cancelDrag}
          onClick={handleClick}
        >
          {ranks.map((rank, rIndex) =>
            files.map((file, fIndex) => {
              const squareRef = `${file}${rank}`;
              const fileCode = file.charCodeAt(0) - 96; // a=1, ..., h=8
              const isDark = (fileCode + rank) % 2 === 0;

              const tileBg = isDark ? activeBoardTheme.dark : activeBoardTheme.light;
              const isSelected = selectedSquare === squareRef;
              const isLastMove = lastMove?.from === squareRef || lastMove?.to === squareRef;
              const isLegalMove = legalMoves.includes(squareRef);

              return (
                <div
                  key={squareRef}
                  className={cx(
                    'w-full h-full relative group transition-colors duration-150 flex items-center justify-center',
                    tileBg
                  )}
                  data-square={squareRef}
                  onDragOver={handleDragOver}
                  onDrop={(e) => handleDrop(e, squareRef)}
                >
                  {highlightedSquares.includes(squareRef as Square) && <div data-plan-highlight className="absolute inset-0 z-10 border-[3px] border-amber-300 bg-amber-300/25 pointer-events-none" />}
                  {isLastMove && <div className="absolute inset-0 bg-yellow-400/30 pointer-events-none" />}
                  {isSelected && (
                    <div className="absolute inset-0 bg-white/20 border-2 border-white/50 pointer-events-none" />
                  )}

                  {isLegalMove && (
                    <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none">
                      {activeGame.get(squareRef as Square) ? (
                        <div className="w-full h-full border-[5px] border-black/20 rounded-full scale-[0.85]" />
                      ) : (
                        <div className="w-[30%] h-[30%] rounded-full bg-black/25" />
                      )}
                    </div>
                  )}

                  {showCoordinates && fIndex === 0 && (
                    <span data-live-coordinate={markInsideCoordinates ? 'rank' : undefined}
                      className={cx(
                        'absolute top-0.5 left-1 text-[0.55rem] md:text-[0.7rem] font-bold select-none z-10 pointer-events-none',
                        isDark ? 'text-white/50' : 'text-black/40',
                        externalCoordinates ? 'hidden' : externalCoordinatesOnDesktop && 'lg:hidden'
                      )}
                    >
                      {rank}
                    </span>
                  )}

                  {showCoordinates && rIndex === 7 && (
                    <span data-live-coordinate={markInsideCoordinates ? 'file' : undefined}
                      className={cx(
                        'absolute bottom-0.5 right-1 text-[0.55rem] md:text-[0.7rem] font-bold select-none z-10 pointer-events-none',
                        isDark ? 'text-white/50' : 'text-black/40',
                        externalCoordinates ? 'hidden' : externalCoordinatesOnDesktop && 'lg:hidden'
                      )}
                    >
                      {file}
                    </span>
                  )}

                </div>
              );
            })
          )}
          
          {/* Absolute Piece Layer for Smooth Animation */}
          <div className="absolute inset-0 pointer-events-none z-30">
            {visualPieces.map((p) => {
              const fileIdx = files.indexOf(p.square[0]);
              const rankIdx = ranks.indexOf(parseInt(p.square[1]));
              if (fileIdx === -1 || rankIdx === -1) return null;
              
              const isSelected = selectedSquare === p.square;

              return (
                <div
                  key={p.id}
                  data-square={p.square}
                  data-piece-square={p.square}
                  draggable
                  onDragStart={(e) => handleDragStart(e, p.square)}
                  className={cx(
                    'absolute w-[12.5%] h-[12.5%] transition-all duration-[150ms] xl:transition-none ease-out pointer-events-none md:pointer-events-auto xl:pointer-events-none cursor-grab active:cursor-grabbing max-xl:hover:scale-[1.05]',
                    isSelected ? 'max-xl:scale-[1.1] z-40' : 'z-30'
                  )}
                  style={{ left: `${fileIdx * 12.5}%`, top: `${rankIdx * 12.5}%` }}
                >
                  <PieceImage piece={p} theme={overridePieceTheme || pieceTheme} homeBlackInk={homeBlackInk} homeChessComPalette={homeChessComPalette} />
                </div>
              );
            })}
          </div>

          {pendingConfirmation && (
            <div className="absolute inset-x-2 bottom-2 z-50 flex items-center justify-between gap-2 rounded-xl border border-[#A3C4D8]/50 bg-[#202E40]/95 p-2 shadow-2xl" data-mobile-move-confirmation role="group" aria-label={label('game.live.confirmMove')}>
              <span className="min-w-0 truncate px-1 text-xs font-semibold text-slate-100">{pendingConfirmation.source} → {pendingConfirmation.target}</span>
              <button type="button" onClick={() => setPendingConfirmation(null)} className="min-h-11 rounded-lg border border-white/20 px-3 text-xs font-semibold text-slate-100" aria-label={label('game.live.cancelMove')}>✕</button>
              <button type="button" onClick={() => handleMove(pendingConfirmation.source, pendingConfirmation.target, pendingConfirmation.promotion, true)} className="min-h-11 rounded-lg bg-[#91BFC6] px-3 text-xs font-bold text-[#111F2B]" aria-label={label('game.live.confirmPendingMove')}>✓</button>
            </div>
          )}
          {pendingPromotion && (
            <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/88 animate-fade-in p-4 pointer-events-auto">
              <div className="bg-neutral-900/95 border border-white/20 rounded-2xl p-4 shadow-2xl flex flex-col items-center gap-3">
                <span className="text-white font-black text-xs uppercase tracking-widest">
                  {label('game.live.promotion')}
                </span>
                <div className="flex gap-2">
                  {(['q', 'r', 'b', 'n'] as const).map((pieceType) => (
                    <button
                      key={pieceType}
                      type="button"
                      aria-label={label(({q:'game.live.queen',r:'game.live.rook',b:'game.live.bishop',n:'game.live.knight'})[pieceType])}
                      onClick={() => {
                        handleMove(pendingPromotion.source, pendingPromotion.target, pieceType);
                      }}
                      className="w-14 h-14 bg-white/10 hover:bg-white/20 active:scale-95 border border-white/10 rounded-xl flex items-center justify-center transition-all p-1.5 shadow-lg cursor-pointer"
                    >
                      <PieceImage
                        piece={{ type: pieceType, color: pendingPromotion.color }}
                        theme={overridePieceTheme || pieceTheme}
                        homeBlackInk={homeBlackInk}
                      />
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setPendingPromotion(null)}
                  className="text-neutral-500 hover:text-white text-xs font-bold uppercase tracking-wider mt-1 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function PieceImage({
  piece,
  theme,
  homeBlackInk = false,
  homeChessComPalette = false,
}: {
  piece: { type: string; color: string };
  theme: PieceTheme;
  homeBlackInk?: boolean;
  homeChessComPalette?: boolean;
}) {
  const pieceSetName = theme || 'classic'; // Fallback only to classic if undefined
  const pieceCode = `${piece.color}${piece.type.toUpperCase()}`;
  // Alternate SVGs are scoped to the desktop Home board, not a new global theme.
  const homeBlackSource = homeBlackInk && piece.color === 'b' &&
    pieceSetName === 'cburnett-classic' && ['K', 'Q', 'R', 'B', 'N'].includes(piece.type.toUpperCase())
      ? `/pieces/home-cburnett-ink/${pieceCode}.svg`
      : null;
  const src = pieceAssetSrc(pieceSetName, pieceCode);

  // Share the Neo pawn silhouette across the four desktop sets; preserve smaller screens.
  const pawnPalette = piece.color === 'w'
    ? (pieceSetName === 'neo' || pieceSetName === 'tournament' ? 'merida' : 'classic')
    : (pieceSetName === 'neo' || pieceSetName === 'tournament' ? pieceSetName : 'classic');
  const desktopPawnSrc = ['classic', 'cburnett-classic', 'neo', 'tournament'].includes(pieceSetName) && piece.type === 'p'
    ? `/pieces/desktop/neo-pawns/${pieceCode}-${pawnPalette}.svg`
    : null;

  // Use Merida SVGs (/pieces/mobile/neo and /pieces/mobile/tournament) on both desktop and mobile.
  const mobileSrc = pieceSetName === 'neo' || pieceSetName === 'tournament'
    ? src
    : null;
  const image = (
    <img
      src={src}
      alt={pieceCode}
      data-home-black-ink={homeBlackSource ? '' : undefined}
      data-home-chesscom-piece={homeChessComPalette && pieceSetName === 'cburnett-classic' ? piece.color : undefined}
      data-home-graphite-set={homeChessComPalette && piece.color === 'b' && piece.type !== 'p' && ['classic', 'neo', 'tournament'].includes(pieceSetName) ? pieceSetName : undefined}
      data-desktop-pawn={desktopPawnSrc ? piece.color : undefined}
      data-piece-theme={desktopPawnSrc ? pieceSetName : undefined}
      className="w-full h-full object-contain transform-gpu"
      onError={(e) => {
        (e.target as HTMLImageElement).style.display = 'none';
      }}
    />
  );
  return (
    <div className="w-full h-full flex items-center justify-center p-[3%] md:p-[8%] lg:p-[5%] pointer-events-none select-none">
      {desktopPawnSrc || mobileSrc || homeBlackSource ? (
        <picture className="block w-full h-full">
          {homeBlackSource && <source media="(min-width: 1280px)" srcSet={homeBlackSource} type="image/svg+xml" />}
          {desktopPawnSrc && <source media="(min-width: 1280px)" srcSet={desktopPawnSrc} type="image/svg+xml" />}
          {mobileSrc && <source media="(max-width: 767px)" srcSet={mobileSrc} type="image/svg+xml" />}
          {image}
        </picture>
      ) : image}
    </div>
  );
}

export default memo(ChessBoard);
