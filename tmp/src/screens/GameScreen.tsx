import Notation from '../components/Notation';
import { lazy, startTransition, Suspense, useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback, type CSSProperties } from 'react';
import { useSearchParams, useNavigate, useLocation, useOutletContext } from 'react-router-dom';
import { useSocket } from '../context/SocketContext';
import ChessBoard, { type ChessBoardMoveRefusal } from '../components/ChessBoard';
import GameResultDialog from '../components/GameResultDialog';
import LiveGameView, { CopyMovesButton, type GameScore } from './LiveGameView';
import './LiveGameLayout.css';
import { BookOpen, Flag, Handshake, ChevronLeft, ChevronRight, FastForward, Rewind, History, Cpu, RotateCcw, Clock, Map, FolderOpen, Pencil, X, ArrowUpDown, Undo2 } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import EvaluationBar from '../components/EvaluationBar';
import AnalysisPanel from '../components/AnalysisPanel';
import AnalysisWorkspaceHeader from '../components/analysis/AnalysisWorkspaceHeader';
import { MobileAnalysisHeader, MobileAnalysisDetails } from '../components/analysis/MobileAnalysis';
import { formatPlayedMoves } from '../utils/mobileAnalysisNotation';
import { useDesktop } from '../components/schachTreff/useDesktop';
import { mobileAnalysisCopy } from '../components/analysis/mobileAnalysisCopy';
import { PRACTICE_LEVELS, type PracticeStrength, type StockfishEngine, type EngineResult } from '../utils/StockfishEngine';
import { acquireAnalysisEngine, releaseAnalysisEngine } from '../utils/analysisEngineSession';
import { Chess, DEFAULT_POSITION, type Square } from 'chess.js';
import { MultiverseComputerSession } from '../utils/multiverseComputer';
import { type MultiverseBranch, multiverseUciMove, replayMultiverseBranch } from '../utils/multiverse';
import { computerPlayCopy, multiverseCopy } from '../utils/multiverseCopy';
import { MultiverseEvaluator, type MultiverseScores } from '../utils/multiverseEvaluation';
import { summarizePracticeAnalysis } from '../utils/practiceAccuracy';
import { findPracticeMistakes, judgePracticeAttempt } from '../utils/practiceMistakes';
import { loadMultiverseBranches, saveMultiverseBranches } from '../utils/multiverseStorage';
import { MULTIVERSE_SHARE_PARAM, decodeMultiverseShare } from '../utils/multiverseShare';
import MultiversePanel from '../components/analysis/MultiversePanel';


import { createPositionMapSnapshot, selectPositionMapVariation, type PositionMapSnapshot } from '../utils/positionMapNavigation';
import { positionMapLabel } from '../components/analysis/positionMapLabels';
import { REVIEW_BOARD_GUTTER, measureReviewLayout, type reviewLayout } from '../utils/reviewLayout';
import { annotatedPgn, type PositionEvaluation } from '../utils/positionMap';
import { playChessSound, preloadChessSounds, setChessSoundMuted, type ChessSoundType } from '../utils/chessSounds';
import { useThemeContext } from '../context/ThemeContext';
import { createTimeoutManager } from '../utils/timeoutManager';
import { emptyAnalysisSession, loadAnalysisSession, saveAnalysisSession } from '../utils/analysisSession';
import { analysisMovePairs, playAnalysisMoveAtView, positionDraft, placeDraftPiece, analysisFromFen, analysisFromMoves, type PositionDraft, type AnalysisLoad } from '../utils/analysisWorkspace';
import { stepOpeningTreeView, captureOpeningTreeReturn, type OpeningTreeReturnSnapshot, type OpeningTreeSelection } from '../utils/openingTree';
import { analysisCopy } from '../components/analysis/copy';
import { attachLiveRecovery, decodeLiveSnapshot } from '../utils/liveGameRecovery';
import { displayPlayerName } from '../utils/displayPlayerName';
import { fetchLivePlayerCards, readPlayerIds, type PlayerIds } from '../services/playerNames';
const OpeningTree = lazy(() => import('../components/analysis/OpeningTree'));
const openingTitles = { ru: 'Дерево дебютов', en: 'Opening tree', de: 'Eröffnungsbaum', az: 'Debüt ağacı', tr: 'Açılış ağacı', ua: 'Дерево дебютів' };
const PositionMap = lazy(() => import('../components/analysis/PositionMap'));
const PositionMapVariations = lazy(() => import('../components/analysis/PositionMapVariations'));
const SavedGamesPanel = lazy(() => import('../components/analysis/SavedGamesPanel'));
const PositionTools = lazy(() => import('../components/analysis/PositionTools'));
const EditorBoard = lazy(() => import('../components/analysis/EditorBoard'));

function countryCodeToFlag(code: string): string | null {
  const normalized = code.trim().toUpperCase();

  if (!/^[A-Z]{2}$/.test(normalized)) {
    return null;
  }

  return normalized
    .split('')
    .map(char =>
      String.fromCodePoint(0x1F1E6 + char.charCodeAt(0) - 65)
    )
    .join('');
}

type LiveSeconds = { white: number; black: number };
function finalLiveClocks(previous: LiveSeconds, data: LiveClockPayload): LiveSeconds {
  const seconds = (ms: number | undefined, whole: number | undefined, fallback: number) => {
    const value = clockMillis(ms, whole);
    return value === undefined ? fallback : Math.ceil(value / 1000);
  };
  const flagged = data.reason === 'timeout' ? flaggedSide(data) : null;
  return {
    white: flagged === 'w' ? 0 : seconds(data.whiteTimeMs, data.whiteTime, previous.white),
    black: flagged === 'b' ? 0 : seconds(data.blackTimeMs, data.blackTime, previous.black),
  };
}

function cx(...inputs: (string | undefined | null | false)[]) {
  return twMerge(clsx(inputs));
}

type LiveMoveBlockReason = ChessBoardMoveRefusal;
const DESKTOP_ANALYSIS_DEPTH = 24;

function isLiveMoveGuardQaHost(hostname: string) {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]'
    || (import.meta.env.VITE_VERCEL_ENV === 'preview' && (
      hostname === 'chessaz-preview-workspace.vercel.app'
      || /^chessaz-preview-workspace-[a-z0-9-]+-semov20207-3068s-projects\.vercel\.app$/.test(hostname)
    ));
}

const PRACTICE_STRENGTH_KEY = 'chessaz.computerPlay.strength.v1';

function samePracticeLine(first: MultiverseBranch, second: MultiverseBranch): boolean {
  return first.rootFen === second.rootFen && first.moves.length === second.moves.length
    && first.moves.every((move, i) => move === second.moves[i]);
}

interface GameScreenProps {
  mode: 'live' | 'review';
}

type ClockSide = 'white' | 'black';
type ClockTimes = Record<ClockSide, number>;
type LiveClockPayload = {
  whiteTime?: number; blackTime?: number;
  whiteTimeMs?: number; blackTimeMs?: number;
  /** Before the first move: how long the clock still stands. */
  clockDelayMs?: number;
  status?: string; reason?: string; result?: string; endedBy?: string | null; winnerColor?: string | null;
};
/** Whole seconds left for the first move, or null once the clock runs. */
function firstMoveSeconds(anchor: LiveClockAnchor, now: number) {
  const left = anchor.active ? anchor.deadline - now - anchor.times[anchor.active] : 0;
  return left > 0 ? Math.ceil(left / 1000) : null;
}

type LiveClockAnchor = {
  roomId: string;
  times: ClockTimes;
  active: ClockSide | null;
  deadline: number;
};

// The final score in chess notation; null when the server did not say who won.
function finalScore(data: LiveClockPayload): GameScore | null {
  if (data.reason === 'aborted') return null;
  if (data.result === '1-0' || data.result === '0-1') return data.result;
  if (data.result === '1/2-1/2' || ['draw', 'stalemate', 'draw_agreement'].includes(data.reason ?? '')) return '1/2-1/2';
  if (data.winnerColor === 'w' || data.winnerColor === 'b') return data.winnerColor === 'w' ? '1-0' : '0-1';
  if (data.endedBy === 'w' || data.endedBy === 'b') return data.endedBy === 'b' ? '1-0' : '0-1';
  return null;
}

function flaggedSide(data?: LiveClockPayload) {
  return data?.endedBy === 'w' || data?.endedBy === 'b' ? data.endedBy
    : data?.winnerColor === 'w' ? 'b' : data?.winnerColor === 'b' ? 'w'
    : data?.result === '1-0' ? 'b' : data?.result === '0-1' ? 'w' : null;
}

function clockMillis(ms?: number, seconds?: number) {
  if (typeof ms === 'number' && Number.isFinite(ms)) return Math.max(0, ms);
  if (typeof seconds === 'number' && Number.isFinite(seconds)) return Math.max(0, seconds) * 1000;
}

function remainingLiveClock(anchor: LiveClockAnchor, now: number): ClockTimes {
  return anchor.active
    ? { ...anchor.times, [anchor.active]: Math.min(anchor.times[anchor.active], Math.max(0, anchor.deadline - now)) }
    : anchor.times;
}

function formatLiveClock(ms: number) {
  const seconds = Math.floor(ms / 1000);
  const base = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  return ms > 0 && ms < 10_000 ? `${base}.${Math.floor(ms / 100) % 10}` : base;
}

function useLiveClock(enabled: boolean, running: boolean, roomId: string | null) {
  const anchor = useRef<LiveClockAnchor | null>(null);
  const [display, setDisplay] = useState<{ roomId: string; white: string; black: string; firstMove: number | null } | null>(null);
  const refresh = useCallback(() => {
    const clock = anchor.current;
    if (!roomId || clock?.roomId !== roomId) return;
    const now = performance.now();
    const time = remainingLiveClock(clock, now);
    const firstMove = firstMoveSeconds(clock, now);
    const white = formatLiveClock(time.white);
    const black = formatLiveClock(time.black);
    setDisplay(previous => previous?.roomId === roomId && previous.white === white && previous.black === black
      && previous.firstMove === firstMove ? previous : { roomId, white, black, firstMove });
  }, [roomId]);

  useEffect(() => {
    if (!enabled || !running || !roomId) return;
    let frame: number;
    const tick = () => {
      refresh();
      frame = window.requestAnimationFrame(tick);
    };
    document.addEventListener('visibilitychange', refresh);
    tick();
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [enabled, running, roomId, refresh]);

  const receive = useCallback((data: LiveClockPayload | undefined, turn: 'w' | 'b' | null) => {
    if (!enabled || !roomId) return;
    const now = performance.now();
    const previous = anchor.current?.roomId === roomId ? anchor.current : null;
    const current = previous ? remainingLiveClock(previous, now) : { white: 600_000, black: 600_000 };
    const times = {
      white: clockMillis(data?.whiteTimeMs, data?.whiteTime) ?? current.white,
      black: clockMillis(data?.blackTimeMs, data?.blackTime) ?? current.black,
    };
    const active = data?.status === 'ended' || turn === null ? null : turn === 'w' ? 'white' : 'black';
    if (!active && data?.reason === 'timeout') {
      const loser = flaggedSide(data);
      if (loser === 'w') times.white = 0;
      if (loser === 'b') times.black = 0;
    }
    anchor.current = { roomId, times, active, deadline: now + (active ? times[active] + (clockMillis(data?.clockDelayMs) ?? 0) : 0) };
    refresh();
  }, [enabled, roomId, refresh]);

  return { receive, display: display && display.roomId === roomId ? display : null };
}

export default function GameScreen({ mode }: GameScreenProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { t, language } = useLanguage();
  const words = analysisCopy[language];
  const mw = multiverseCopy[language];
  const multiverseFlag = import.meta.env.VITE_CHESSAZ_MULTIVERSE === 'true';
  // Share links and the Training tab belong to the Analysis route only.
  const multiverseReview = mode === 'review' && multiverseFlag;
  const [computerBranch, setComputerBranch] = useState<MultiverseBranch | null>(null);
  const [computerError, setComputerError] = useState(false);
  const [computerSide, setComputerSide] = useState<'w' | 'b'>('w');
  const [computerDepth, setComputerDepth] = useState(8);
  const practiceV2 = import.meta.env.VITE_COMPUTER_PLAY_V2 === 'true';
  const [practiceStrength, setPracticeStrength] = useState<PracticeStrength>(() => {
    if (practiceV2) {
      try {
        const saved = localStorage.getItem(PRACTICE_STRENGTH_KEY);
        return PRACTICE_LEVELS.find(([preset]) => String(preset) === saved)?.[0] ?? 1700;
      } catch { /* Storage is optional. */ }
    }
    return 1700;
  });
  const [practiceActualElo, setPracticeActualElo] = useState<number>();
  const [practiceThinking, setPracticeThinking] = useState(false);
  const [takebackCount, setTakebackCount] = useState(0);
  const [practiceSavedAttempt, setPracticeSavedAttempt] = useState<MultiverseBranch | null>(null);
  const [practiceSaveFeedback, setPracticeSaveFeedback] = useState<{ text: string } | null>(null);
  const [practiceReviewLine, setPracticeReviewLine] = useState<MultiverseBranch | null>(null);
  const [practiceReview, setPracticeReview] = useState<{
    branch: MultiverseBranch; scores: MultiverseScores | null;
  } | null>(null);
  const [practiceDrill, setPracticeDrill] = useState<{
    branch: MultiverseBranch;
    index: number;
    solved: number;
    status: 'waiting' | 'checking' | 'correct' | 'wrong' | 'revealed' | 'error';
    candidate?: { fen: string; uci: string };
    fen?: string;
  } | null>(null);
  const changePracticeStrength = (preset: PracticeStrength) => {
    setPracticeStrength(preset);
    setPracticeActualElo(undefined);
    if (mode === 'review') computerSession.current?.setLevel(preset);
    try { localStorage.setItem(PRACTICE_STRENGTH_KEY, String(preset)); } catch { /* Storage is optional. */ }
  };
  const [computerRoot, setComputerRoot] = useState<string | null>(null);
  const computerSession = useRef<MultiverseComputerSession | null>(null);
  const [multiverseNotice, setMultiverseNotice] = useState<string | null>(null);
  // A shared link (?mv=) is decoded once; invalid payloads never replace the saved analysis.
  const [sharedBranch] = useState<MultiverseBranch | null | 'invalid'>(() => {
    if (!multiverseReview) return null;
    const encoded = new URLSearchParams(window.location.search).get(MULTIVERSE_SHARE_PARAM);
    if (!encoded) return null;
    try { return decodeMultiverseShare(encoded, `shared-${Date.now()}`); } catch { return 'invalid'; }
  });
  const [savedBranches, setSavedBranches] = useState<MultiverseBranch[]>(() => {
    const stored = multiverseFlag && typeof localStorage !== 'undefined' ? loadMultiverseBranches(localStorage) : [];
    if (sharedBranch && sharedBranch !== 'invalid' && !stored.some(b => b.rootFen === sharedBranch.rootFen && b.moves.join(' ') === sharedBranch.moves.join(' '))) return [...stored.slice(-19), sharedBranch];
    return stored;
  });
  useEffect(() => { if (multiverseFlag && typeof localStorage !== 'undefined') saveMultiverseBranches(savedBranches, localStorage); }, [multiverseFlag, savedBranches]);
  const endComputer = () => {
    computerSession.current?.stop();
    computerSession.current = null;
    setComputerBranch(null);
    setComputerRoot(null);
    setComputerError(false);
    if (practiceV2) {
      setPracticeThinking(false);
      setTakebackCount(0);
      setPracticeSavedAttempt(null);
      setPracticeSaveFeedback(null);
      setPracticeReviewLine(null);
      setPracticeReview(null);
      setPracticeDrill(null);
      setMultiverseNotice(null);
    }
  };
  useEffect(() => () => { computerSession.current?.stop(); computerSession.current = null; }, []);
  const [workspaceTab, setWorkspaceTab] = useState<'analysis' | 'map' | 'games' | 'position' | 'multiverse'>('analysis');
  const [mapSnapshot, setMapSnapshot] = useState<PositionMapSnapshot | null>(null);
  // The mobile analysis tools open only on demand; preserve the full-size board.
  const [mobileTool, setMobileTool] = useState<'map' | 'games' | 'position' | null>(null);
  const mobileToolDialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (mobileTool && mobileToolDialogRef.current && !mobileToolDialogRef.current.open) {
      mobileToolDialogRef.current.showModal();
    }
    if (!mobileTool) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previousOverflow; };
  }, [mobileTool]);
  const [mobileOrientation, setMobileOrientation] = useState<'w' | 'b'>(() => location.state?.analysisSide === 'b' ? 'b' : 'w');
  const [desktopOrientation, setDesktopOrientation] = useState<'w' | 'b'>('w');
  const desktopReviewOrientation = computerBranch ? computerSide : desktopOrientation;
  const [planHighlight, setPlanHighlight] = useState<{ fen: string; squares: Square[] } | null>(null);
  const [evaluations, setEvaluations] = useState<Record<string, PositionEvaluation>>({});
  const [loadedGameTitle, setLoadedGameTitle] = useState('');
  const [loadedGameDetails, setLoadedGameDetails] = useState<{ white: string; black: string; timeControl?: string } | null>(null);
  const hasReviewPlayers = Boolean(loadedGameDetails && (loadedGameDetails.white.trim() || loadedGameDetails.black.trim()));
  const [editingPosition, setEditingPosition] = useState(false);
  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px)');
    const closeOnDesktop = () => {
      if (media.matches) { setMobileTool(null); setEditingPosition(false); }
    };
    media.addEventListener('change', closeOnDesktop);
    return () => media.removeEventListener('change', closeOnDesktop);
  }, []);
  const tabBeforeEditor = useRef<'analysis' | 'map' | 'games' | 'multiverse'>('analysis');
  const [editorSelectedPiece, setEditorSelectedPiece] = useState('P');
  const [positionDraftValue, setPositionDraftValue] = useState<PositionDraft>(() => positionDraft(new Chess().fen()));
  const [positionDraftUndo, setPositionDraftUndo] = useState<PositionDraft[]>([]);
  const updatePositionDraft = (next: PositionDraft) => {
    setPositionDraftUndo(history => [...history.slice(-29), positionDraftValue]);
    setPositionDraftValue(next);
  };
  const resetPositionDraft = (fen: string) => { setPositionDraftValue(positionDraft(fen)); setPositionDraftUndo([]); };
  const clearPositionDraft = () => updatePositionDraft({ ...positionDraftValue, squares: Array(64).fill(''), castling: '-', ep: '-', half: '0', full: '1' });
  const placePositionPiece = (index: number, piece = editorSelectedPiece) => updatePositionDraft(placeDraftPiece(positionDraftValue, index, piece));
  const movePositionPiece = (from: number, to: number) => {
    const piece = positionDraftValue.squares[from];
    if (!piece || from === to) return;
    const shifted = placeDraftPiece(positionDraftValue, to, piece);
    const squares = [...shifted.squares];
    squares[from] = '';
    updatePositionDraft({ ...shifted, squares });
  };
  const undoPositionDraft = () => {
    if (!positionDraftUndo.length) return;
    setPositionDraftValue(positionDraftUndo[positionDraftUndo.length - 1]);
    setPositionDraftUndo(previous => previous.slice(0, -1));
  };
  const { user, profile, session } = useAuth();
  const [treeOpen, setTreeOpen] = useState(false);
  const treeEntryRef = useRef<HTMLDivElement>(null);
  const workspaceTabsRef = useRef<HTMLElement>(null);
  const [treeReturn, setTreeReturn] = useState<OpeningTreeReturnSnapshot | null>(null);
  const [treeInitialSelection, setTreeInitialSelection] = useState<OpeningTreeSelection>();
  const [initialAnalysis] = useState(() => {
    if (mode !== 'review') return emptyAnalysisSession();
    const params = new URLSearchParams(window.location.search);
    const sharedVariation = import.meta.env.VITE_CHESSAZ_MULTIVERSE === 'true' ? params.get(MULTIVERSE_SHARE_PARAM) : null;
    if (sharedVariation) {
      try {
        const branch = decodeMultiverseShare(sharedVariation, 'shared');
        return { ...analysisFromMoves(branch.moves, branch.rootFen), viewMoveIndex: -1 };
      } catch { /* Invalid shared variation never replaces saved analysis. */ }
    }
    const sharedFen = params.get('fen');
    if (sharedFen) {
      try { return analysisFromFen(sharedFen); } catch { /* Invalid shared input never replaces saved analysis. */ }
    }
    return loadAnalysisSession();
  });

  // User preferences applied automatically via ThemeContext
  const [activeTab, setActiveTab] = useState<'moves' | 'analysis'>(() =>
    typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches
      ? 'analysis'
      : 'moves'
  );
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(min-width: 768px)').matches
      : false
  );
  const [practiceSetupOpen, setPracticeSetupOpen] = useState(sharedBranch !== null);
  const practiceLauncherRef = useRef<HTMLButtonElement>(null);
  const practiceSetupRef = useRef<HTMLDivElement>(null);
  const practiceFocusTarget = useRef<'launcher' | 'setup' | 'board' | null>(null);
  const mobilePracticeAnalysis = practiceV2 && mode === 'review' && !isDesktop;
  const effectivePvLines = mode === 'review' && !isDesktop ? 2 : 3;
  // The MULTIVERSE panel lives in the sidebar tab from lg upwards and below the board on smaller screens; never both.
  const [isWideDesktop, setIsWideDesktop] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches);
  useEffect(() => {
    if (!multiverseFlag) return;
    const media = window.matchMedia('(min-width: 1024px)');
    const handleChange = (event: MediaQueryListEvent) => setIsWideDesktop(event.matches);
    setIsWideDesktop(media.matches);
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, [multiverseFlag]);

  useEffect(() => {
    const media = window.matchMedia('(min-width: 768px)');
    const handleChange = (event: MediaQueryListEvent) => {
      setIsDesktop(event.matches);
    };
    setIsDesktop(media.matches);
    media.addEventListener('change', handleChange);
    return () => {
      media.removeEventListener('change', handleChange);
    };
  }, []);

  useEffect(() => {
    preloadChessSounds();
  }, []);

  const [timeLeft, setTimeLeft] = useState({ black: 600, white: 600 });
  const [viewMoveIndex, setViewMoveIndex] = useState(initialAnalysis.viewMoveIndex);
  const [positionHistory, setPositionHistory] = useState(initialAnalysis.positionHistory);
  const [moveHistory, setMoveHistory] = useState(initialAnalysis.moveHistory);

  // Chess Game State
  const [game, setGame] = useState(initialAnalysis.game);
  useEffect(() => {
    if (mode === 'review') saveAnalysisSession(moveHistory, viewMoveIndex, undefined, positionHistory[0]);
  }, [mode, moveHistory, viewMoveIndex, positionHistory]);
  const { socket, isConnected } = useSocket();
  const [searchParams] = useSearchParams();
  const roomId = mode === 'live' ? searchParams.get('roomId') : null;
  const requestedColor = searchParams.get('color');
  const [serverColor, setServerColor] = useState<{ roomId: string; color: 'w' | 'b' } | null>(null);
  const [syncedRoom, setSyncedRoom] = useState<string | null>(null);
  const playerColor: 'w' | 'b' = serverColor?.roomId === roomId ? serverColor.color : mode === 'live' && requestedColor === 'b' ? 'b' : 'w';
  const isMultiplayer = mode === 'live' && Boolean(roomId);
  const [roomPlayers, setRoomPlayers] = useState<{ roomId: string; ids: PlayerIds } | null>(null);
  const [roomCards, setRoomCards] = useState<{ roomId: string; cards: Awaited<ReturnType<typeof fetchLivePlayerCards>> } | null>(null);
  const opponentColor = playerColor === 'w' ? 'b' : 'w';
  const opponentCard = roomCards?.roomId === roomId ? roomCards?.cards[opponentColor] : undefined;
  const selfName = displayPlayerName(profile?.username || user?.user_metadata?.username, words.guest);
  const opponentName = displayPlayerName(opponentCard?.name, t('play.opponent'));
  useEffect(() => {
    if (!isMultiplayer || !roomPlayers || roomPlayers.roomId !== roomId) return;
    const request = new AbortController();
    void fetchLivePlayerCards(roomPlayers.ids, request.signal).then(cards => {
      if (!request.signal.aborted) setRoomCards({ roomId: roomPlayers.roomId, cards });
    }).catch(() => { /* A profile failure must never interrupt the game. */ });
    return () => request.abort();
  }, [isMultiplayer, roomId, roomPlayers]);

  // Match the desktop analysis panel's outer height to the actual chessboard frame.
  // ResizeObserver keeps this accurate when viewport dimensions or board sizing change.
  const reviewWorkspaceRef = useRef<HTMLDivElement>(null);
  const [reviewGeometry, setReviewGeometry] = useState<ReturnType<typeof reviewLayout> | null>(null);
  const analysisBoardRef = useRef<HTMLDivElement>(null);
  const [analysisBoardHeight, setAnalysisBoardHeight] = useState<number | null>(null);

  useEffect(() => {
    if (isMultiplayer || mode === 'review' || typeof ResizeObserver === 'undefined') return;
    const board = analysisBoardRef.current;
    if (!board) return;

    const measure = () => {
      if (!window.matchMedia('(min-width: 1280px)').matches) return;
      const height = Math.round(board.offsetHeight);
      if (height > 0) setAnalysisBoardHeight(prev => prev === height ? prev : height);
    };

    const observer = new ResizeObserver(measure);
    observer.observe(board);
    window.addEventListener('resize', measure);
    measure();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [isMultiplayer, mode]);

  // Measure review dimensions before first paint to prevent board/panel reflow.
  useLayoutEffect(() => {
    if (mode !== 'review' || typeof ResizeObserver === 'undefined') return;
    const workspace = reviewWorkspaceRef.current;
    if (!workspace) return;
    const measure = () => {
      if (!window.matchMedia('(min-width: 1024px)').matches) return;
      const next = measureReviewLayout(workspace, workspace.clientHeight, hasReviewPlayers);
      if (next.boardSize > 0) setReviewGeometry(previous =>
        previous?.scale === next.scale && previous.boardSize === next.boardSize &&
          previous.panelWidth === next.panelWidth && previous.topInset === next.topInset ? previous : next
      );
    };
    const observer = new ResizeObserver(measure);
    observer.observe(workspace);
    window.addEventListener('resize', measure);
    measure();
    return () => { observer.disconnect(); window.removeEventListener('resize', measure); };
  }, [mode, hasReviewPlayers]);

  const playerFlag = profile?.countryCode
    ? countryCodeToFlag(profile.countryCode)
    : null;

  const { sound, boardTheme, confirmMobileMoves } = useThemeContext();
  const soundThemeRef = useRef(sound);
  useEffect(() => {
    soundThemeRef.current = sound;
    setChessSoundMuted(sound === 'Muted / Off');
  }, [sound]);
  const locallyPlayedFenRef = useRef<string | null>(null);

  const lastConfirmedFenRef = useRef(new Chess().fen());
  const [moveRejectMessage, setMoveRejectMessage] = useState<string | null>(null);
  const [disconnectNotice, setDisconnectNotice] = useState<string | null>(null);
  const [gameOverMessage, setGameOverMessage] = useState<string | null>(null);
  // Kept as data, not as text, so the reason follows a later change of the language.
  const [finalResult, setFinalResult] = useState<LiveClockPayload | null>(null);
  const confirmedEndedRoomRef = useRef<string | null>(null);
  const postGameAnalysisRoomRef = useRef<string | null>(null);
  const [postGameAnalysisRoom, setPostGameAnalysisRoom] = useState<string | null>(null);
  const isPostGameAnalysis = isMultiplayer && postGameAnalysisRoom === roomId;
  // Training is available in Analysis and on the finished online game: at once with the current practice block,
  // after the result is dismissed with the older one.
  const confirmedResult = confirmedEndedRoomRef.current === roomId ? finalResult : null;
  const finishedPractice = practiceV2 && isMultiplayer && !!gameOverMessage && confirmedEndedRoomRef.current === roomId;
  const multiverseEnabled = multiverseFlag && (mode === 'review' || isPostGameAnalysis || finishedPractice);
  const dismissResult = useCallback(() => {
    // A connection error is not confirmation that the online game has ended.
    if (isMultiplayer && roomId && confirmedEndedRoomRef.current === roomId) {
      postGameAnalysisRoomRef.current = roomId;
      setPostGameAnalysisRoom(roomId);
    }
    setActiveTab('analysis');
  }, [isMultiplayer, roomId, setActiveTab]);
  // With the current practice block the finished game opens in analysis by itself: no extra button before the pieces move.
  useEffect(() => { if (multiverseFlag && finishedPractice) dismissResult(); }, [multiverseFlag, finishedPractice, dismissResult]);
  const [drawOfferBy, setDrawOfferBy] = useState<'w' | 'b' | null>(null);
  const [gameActionMessage, setGameActionMessage] = useState<string | null>(null);
  const isLiveMultiplayer = isMultiplayer && !gameOverMessage;
  const setImmersiveRoom = useOutletContext<((room: string | null) => void) | null>();
  useLayoutEffect(() => {
    if (!isLiveMultiplayer || !roomId || !setImmersiveRoom) return;
    setImmersiveRoom(roomId);
    return () => setImmersiveRoom(null);
  }, [setImmersiveRoom, isLiveMultiplayer, roomId]);
  const liveClockV2 = import.meta.env.VITE_LIVE_CLOCK_V2 === 'true' && isMultiplayer;
  const { receive: receiveClock, display: clockDisplay } = useLiveClock(liveClockV2, isLiveMultiplayer, roomId);
  const wideDesktop = useDesktop();
  const analysisActive = !isLiveMultiplayer && !computerBranch && (isDesktop || activeTab === 'analysis');
  const canSendGameAction =
    isMultiplayer && isConnected && syncedRoom === roomId && Boolean(socket) && Boolean(roomId) && !gameOverMessage;

  const liveMoveGuard = import.meta.env.VITE_LIVE_MOVE_GUARD === 'true'
    && !isDesktop && isLiveMultiplayer && !isPostGameAnalysis && !computerBranch;
  const [liveMoveNotice, setLiveMoveNotice] = useState<LiveMoveBlockReason | null>(null);
  const liveMoveNoticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const liveMoveRefusalCounts = useRef<Partial<Record<LiveMoveBlockReason, number>>>({});

  useEffect(() => {
    setLiveMoveNotice(null);
    liveMoveRefusalCounts.current = {};
    return () => {
      if (liveMoveNoticeTimer.current !== null) clearTimeout(liveMoveNoticeTimer.current);
      liveMoveNoticeTimer.current = null;
    };
  }, [liveMoveGuard, roomId]);

  const reportLiveMoveRefusal = useCallback((reason: LiveMoveBlockReason) => {
    if (!liveMoveGuard) return;
    if (reason === 'viewing_history') setViewMoveIndex(-1);
    setLiveMoveNotice(reason);
    if (liveMoveNoticeTimer.current !== null) clearTimeout(liveMoveNoticeTimer.current);
    liveMoveNoticeTimer.current = setTimeout(() => {
      liveMoveNoticeTimer.current = null;
      setLiveMoveNotice(null);
    }, 2000);
    if (isLiveMoveGuardQaHost(window.location.hostname)) {
      liveMoveRefusalCounts.current[reason] = (liveMoveRefusalCounts.current[reason] ?? 0) + 1;
      console.info('[move-guard]', reason, { isConnected, roomSynced: syncedRoom === roomId, viewMoveIndex });
    }
  }, [liveMoveGuard, isConnected, syncedRoom, roomId, viewMoveIndex]);

  const checkLiveMove = useCallback((): true | LiveMoveBlockReason => {
    if (!liveMoveGuard) return true;
    const reason: LiveMoveBlockReason | null =
      !isConnected || !socket?.connected ? 'offline' :
      !canSendGameAction ? 'syncing' :
      viewMoveIndex !== -1 ? 'viewing_history' :
      playerColor !== game.turn() ? 'not_your_turn' : null;
    if (!reason) return true;
    reportLiveMoveRefusal(reason);
    return reason;
  }, [liveMoveGuard, isConnected, socket, canSendGameAction, viewMoveIndex, playerColor, game, reportLiveMoveRefusal]);

  const mapGameOverReason = useCallback((data?: LiveClockPayload, color = playerColor) => {
    const winner = data?.winnerColor ?? (data?.result === '1-0' ? 'w' : data?.result === '0-1' ? 'b' : null);
    const lost = data?.endedBy ? data.endedBy === color : winner !== null && winner !== color;
    switch (data?.reason) {
      case 'aborted': return t('game.result.aborted');
      case 'opponent_disconnected': return t(lost ? 'game.result.disconnected.self' : 'game.result.opponentDisconnected');
      case 'checkmate': return t(winner ? winner === color ? 'game.result.checkmate.win' : 'game.result.checkmate.loss' : 'game.result.checkmate');
      // The server names a clock only when it ran out against a side that cannot mate (FIDE 6.9).
      case 'draw': return t(data.endedBy ? 'game.result.drawOnTime' : 'game.result.draw');
      case 'stalemate': return t('game.result.stalemate');
      case 'resignation': return t(lost ? 'game.result.resignation.self' : 'game.result.resignation.opponent');
      case 'timeout': return t(lost ? 'game.result.timeout.self' : 'game.result.timeout.opponent');
      case 'draw_agreement': return t('game.result.drawAgreement');
      default: return t(data?.result === '1/2-1/2' ? 'game.result.draw' : 'game.result.finished');
    }
  }, [playerColor, t]);

  const playerColorRef = useRef(playerColor);
  const tRef = useRef(t);
  const mapGameOverReasonRef = useRef(mapGameOverReason);
  const navigateRef = useRef(navigate);
  const timeoutManagerRef = useRef(createTimeoutManager());

  useEffect(() => {
    playerColorRef.current = playerColor;
    tRef.current = t;
    mapGameOverReasonRef.current = mapGameOverReason;
    navigateRef.current = navigate;
  }, [playerColor, t, mapGameOverReason, navigate]);

  useEffect(() => {
    const tm = timeoutManagerRef.current;
    return () => {
      tm.clearAll();
    };
  }, []);

  useEffect(() => {
    if (!socket || !roomId) return;
    // Once the result is dismissed, this workspace is a local analysis only.
    const isLocalAnalysis = () => postGameAnalysisRoomRef.current === roomId;
    const isCurrentRoomEvent = (data: any) => !isLocalAnalysis() && (!data?.roomId || data.roomId === roomId);
    const onStart = (data: any) => {
      if (!isCurrentRoomEvent(data)) return;
      if (liveClockV2) receiveClock(data, data.fen?.split(' ')[1] === 'b' ? 'b' : 'w');
      else setTimeLeft({ white: data.whiteTime, black: data.blackTime });
    };
    const onUpdate = (data: any) => {
      if (!isCurrentRoomEvent(data)) return;
      const snapshot = decodeLiveSnapshot(data);
      if (!snapshot) return;
      const isLocalEcho = data.fen === locallyPlayedFenRef.current;
      if (isLocalEcho) {
        locallyPlayedFenRef.current = null;
      } else {
        const lastSan = Array.isArray(data.history) && data.history.length > 0
          ? data.history[data.history.length - 1]
          : '';
        const soundType: ChessSoundType =
          lastSan.includes('#') || lastSan.includes('+')
            ? 'check'
            : lastSan.includes('x')
              ? 'capture'
              : 'move';
        void playChessSound(soundType, soundThemeRef.current);
      }

      lastConfirmedFenRef.current = data.fen;
      setMoveRejectMessage(null);
      setGame(snapshot.game);
      setPositionHistory(snapshot.positions);
      setViewMoveIndex(-1);
      if (!snapshot.ended) {
        if (liveClockV2) receiveClock(data, snapshot.game.turn());
        else if (data.whiteTime !== undefined) setTimeLeft({ white: data.whiteTime, black: data.blackTime });
      }
      if (Array.isArray(data.history)) {
        setMoveHistory(data.history);
      }
      if (snapshot.ended) onGameOver(data.outcome, data);
    };
    const applyFinalClocks = (data: LiveClockPayload) => {
      if (liveClockV2) {
        receiveClock({ ...data, status: 'ended' }, null);
        return;
      }
      setTimeLeft(previous => finalLiveClocks(previous, data));
    };
    const onGameOver = (data?: LiveClockPayload, clockPayload?: LiveClockPayload) => {
      if (!isCurrentRoomEvent(data)) return;
      confirmedEndedRoomRef.current = roomId;
      const final = { ...clockPayload, ...data };
      applyFinalClocks(final);
      timeoutManagerRef.current.clear('gameActionMessage');
      timeoutManagerRef.current.clear('disconnectNotice');
      setDrawOfferBy(null);
      setGameActionMessage(null);
      setDisconnectNotice(null);
      setGameOverMessage(mapGameOverReasonRef.current(final, playerColorRef.current));
      setFinalResult(final);
      setActiveTab('analysis');
    };

    const onMoveRejected = (data: { reason?: string }) => {
      if (isLocalAnalysis()) return;
      locallyPlayedFenRef.current = null;
      const confirmedFen = lastConfirmedFenRef.current;
      const rollbackGame = new Chess(confirmedFen);

      setGame(rollbackGame);
      setPositionHistory((prev) => {
        const idx = prev.lastIndexOf(confirmedFen);
        return idx >= 0 ? prev.slice(0, idx + 1) : [confirmedFen];
      });
      setViewMoveIndex(-1);

      let msg = tRef.current('game.moveRejected.generic');
      if (data?.reason === 'not_your_turn') msg = tRef.current('game.moveRejected.notYourTurn');
      else if (data?.reason === 'illegal_move') msg = tRef.current('game.moveRejected.illegal');
      else if (data?.reason === 'invalid_payload') msg = tRef.current('game.moveRejected.invalid');
      else if (data?.reason === 'room_not_found') msg = tRef.current('game.moveRejected.expired');
      
      setMoveRejectMessage(msg);
    };

    const onDrawOfferReceived = (data: any) => {
      if (!isCurrentRoomEvent(data)) return;

      const offeredBy = data?.offeredBy;
      if (offeredBy !== 'w' && offeredBy !== 'b') return;

      setDrawOfferBy(offeredBy);
      setGameActionMessage(null);
    };

    const onDrawOfferDeclined = (data: any) => {
      if (!isCurrentRoomEvent(data)) return;

      setDrawOfferBy(null);

      if (!data?.declinedBy || data.declinedBy !== playerColorRef.current) {
        setGameActionMessage(tRef.current('game.draw.declined'));
        timeoutManagerRef.current.set('gameActionMessage', () => setGameActionMessage(null), 4000);
      }
    };

    const onGameActionRejected = (data: any) => {
      if (!isCurrentRoomEvent(data)) return;

      setDrawOfferBy(null);
      setGameActionMessage(tRef.current('game.action.rejected'));
      timeoutManagerRef.current.set('gameActionMessage', () => setGameActionMessage(null), 4000);
    };

    const onPlayerDisconnected = (data: any) => {
      if (!isCurrentRoomEvent(data)) return;
      if (data?.color !== playerColorRef.current) {
        timeoutManagerRef.current.clear('disconnectNotice');
        setDisconnectNotice(data?.graceSeconds
          ? tRef.current('game.connection.waiting').replace('{seconds}', String(data.graceSeconds))
          : tRef.current('game.connection.opponentDisconnected'));
      }
    };

    const onPlayerReconnected = (data: any) => {
      if (!isCurrentRoomEvent(data)) return;
      if (data?.color !== playerColorRef.current) {
        setDisconnectNotice(tRef.current('game.connection.opponentReconnected'));
        timeoutManagerRef.current.set('disconnectNotice', () => setDisconnectNotice(null), 3000);
      }
    };

    const onReconnectSuccess = (data: any) => {
      if (!isCurrentRoomEvent(data)) return;
      const snapshot = decodeLiveSnapshot(data);
      if (!snapshot) return;
      const ids = readPlayerIds(data.playerIds);
      if (ids) setRoomPlayers(previous => previous?.roomId === roomId && previous.ids.w === ids.w && previous.ids.b === ids.b ? previous : { roomId, ids });
      timeoutManagerRef.current.clear('reconnectRedirect');
      timeoutManagerRef.current.clear('disconnectNotice');
      setDisconnectNotice(null);
      locallyPlayedFenRef.current = null;
      lastConfirmedFenRef.current = snapshot.game.fen();
      setGame(snapshot.game);
      setPositionHistory(snapshot.positions);
      setViewMoveIndex(-1);
      setSyncedRoom(roomId);
      setMoveRejectMessage(null);
      setDrawOfferBy(snapshot.drawOfferBy);
      if (snapshot.color) {
        playerColorRef.current = snapshot.color;
        setServerColor({ roomId, color: snapshot.color });
      }
      if (snapshot.ended) {
        confirmedEndedRoomRef.current = roomId;
        const final = { ...data, ...data.outcome };
        applyFinalClocks(final);
        setGameOverMessage(mapGameOverReasonRef.current(final, playerColorRef.current));
        setFinalResult(final);
        setActiveTab('analysis');
      } else {
        setGameOverMessage(null);
        if (liveClockV2) receiveClock(data, snapshot.game.turn());
        else if (data?.whiteTime !== undefined) setTimeLeft({ white: data.whiteTime, black: data.blackTime });
      }
      if (Array.isArray(data?.history)) {
        setMoveHistory(data.history);
      }
    };

    const onSessionExpired = () => {
      if (isLocalAnalysis()) return;
      setSyncedRoom(null);
      timeoutManagerRef.current.clear('disconnectNotice');
      setDisconnectNotice(null);
      setGameOverMessage(tRef.current('game.connection.sessionExpired'));
      timeoutManagerRef.current.set('reconnectRedirect', () => {
        navigateRef.current('/play');
      }, 2500);
    };
    const onReconnectFailed = (data: any) => {
      if (!isCurrentRoomEvent(data)) return;
      if (data?.reason === 'recovery_pending' || data?.reason === 'storage_unavailable') {
        setSyncedRoom(null);
        setDisconnectNotice(tRef.current('game.connection.recovering'));
        return;
      }
      onSessionExpired();
    };
    
    socket.on('game_start', onStart);
    socket.on('update_board', onUpdate);
    socket.on('game_over', onGameOver);
    socket.on('move_rejected', onMoveRejected);
    socket.on('draw_offer_received', onDrawOfferReceived);
    socket.on('draw_offer_declined', onDrawOfferDeclined);
    socket.on('game_action_rejected', onGameActionRejected);
    socket.on('player_disconnected', onPlayerDisconnected);
    socket.on('player_reconnected', onPlayerReconnected);
    socket.on('reconnect_success', onReconnectSuccess);
    socket.on('reconnect_failed', onReconnectFailed);

    const stopRecovery = attachLiveRecovery(socket, roomId, () => setSyncedRoom(null), onSessionExpired);
    
    return () => { 
      stopRecovery();
      timeoutManagerRef.current.clearAll();
      socket.off('game_start', onStart);
      socket.off('update_board', onUpdate); 
      socket.off('game_over', onGameOver);
      socket.off('move_rejected', onMoveRejected);
      socket.off('draw_offer_received', onDrawOfferReceived);
      socket.off('draw_offer_declined', onDrawOfferDeclined);
      socket.off('game_action_rejected', onGameActionRejected);
      socket.off('player_disconnected', onPlayerDisconnected);
      socket.off('player_reconnected', onPlayerReconnected);
      socket.off('reconnect_success', onReconnectSuccess);
      socket.off('reconnect_failed', onReconnectFailed);
    };
  }, [socket, roomId, liveClockV2, receiveClock]);

  useEffect(() => {
    confirmedEndedRoomRef.current = null;
    postGameAnalysisRoomRef.current = null;
    setPostGameAnalysisRoom(null);
    setDrawOfferBy(null);
    setGameActionMessage(null);
  }, [roomId]);



  // Analysis States
  const engineRef = useRef<StockfishEngine | null>(null);
  const completedAnalysis = useRef<string | null>(null);
  const [engineResult, setEngineResult] = useState<EngineResult | null>(null);
  const [isAnalysing, setIsAnalysing] = useState(false);
  const [engineFailed, setEngineFailed] = useState(false);
  const [mobileAnalysisDepth, setMobileAnalysisDepth] = useState(18);
  const analysisDepth = isWideDesktop ? DESKTOP_ANALYSIS_DEPTH : mobileAnalysisDepth;
  // Fetch the other desktop sections once the board has settled, so their first opening is instant.
  useEffect(() => {
    if (mode !== 'review' || !isWideDesktop) return;
    const timer = window.setTimeout(() => {
      void Promise.allSettled([import('../components/analysis/PositionMapVariations'), import('../components/analysis/SavedGamesPanel')]);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [mode, isWideDesktop]);

  const loadWorkspaceAnalysis = (analysis: AnalysisLoad, title = '', details?: { white: string; black: string; timeControl?: string }) => {
    if (mode !== 'review') return;
    setTreeReturn(null);
    setTreeInitialSelection(undefined);
    setTreeOpen(false);
    endComputer();
    engineRef.current?.stop();
    setEvaluations({});
    setPlanHighlight(null);
    setMapSnapshot(null);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('fen');
    navigate({ search: nextParams.toString() }, { replace: true });
    setGame(analysis.game);
    setPositionHistory(analysis.positionHistory);
    setMoveHistory(analysis.moveHistory);
    setViewMoveIndex(analysis.viewMoveIndex);
    setGameOverMessage(null);
    setEngineResult(null);
    setEngineFailed(false);
    setLoadedGameTitle(title);
    setLoadedGameDetails(details || null);
    setWorkspaceTab('analysis');
    setMobileTool(null);
    setEditingPosition(false);
    saveAnalysisSession(analysis.moveHistory, analysis.viewMoveIndex, undefined, analysis.positionHistory[0]);
  };

  const startNewAnalysis = () => {
    setTreeOpen(false);
    setTreeReturn(null);
    setTreeInitialSelection(undefined);
    endComputer();
    engineRef.current?.stop();
    setEvaluations({});
    setPlanHighlight(null);
    setMapSnapshot(null);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('fen');
    navigate({ search: nextParams.toString() }, { replace: true });
    const empty = emptyAnalysisSession();
    setLoadedGameTitle('');
    setLoadedGameDetails(null);
    setWorkspaceTab('analysis');
    setMobileTool(null);
    setEditingPosition(false);
    saveAnalysisSession([], -1);
    setGame(empty.game);
    setPositionHistory(empty.positionHistory);
    setMoveHistory([]);
    setViewMoveIndex(-1);
    setGameOverMessage(null);
    setEngineResult(null);
    setEngineFailed(false);
  };

  // Authoritative server clock countdown
  useEffect(() => {
    if (!isLiveMultiplayer || liveClockV2) return;
    const timer = setInterval(() => {
      // A tick can already be queued while React commits the terminal frame.
      if (roomId && confirmedEndedRoomRef.current === roomId) return;
      const activeColor = game.turn() === 'w' ? 'white' : 'black';
      setTimeLeft((prev) => ({
        ...prev,
        [activeColor]: Math.max(0, prev[activeColor] - 1),
      }));
    }, 1000);
    return () => clearInterval(timer);
  }, [isLiveMultiplayer, liveClockV2, game, roomId]);

  // Engine Initialization
  useEffect(() => {
    if (isLiveMultiplayer) {
      engineRef.current?.destroy();
      engineRef.current = null;
      return;
    }

    if (!engineRef.current) {
      engineRef.current = acquireAnalysisEngine();
      engineRef.current.onResult((res) => {
        setEngineResult(res);
        if (res.final) completedAnalysis.current = res.analyzedFen ?? null;
        if (mode === 'review' && res.analyzedFen && res.depth >= 5) {
          const fen = res.analyzedFen;
          setEvaluations(previous => {
            if ((previous[fen]?.depth || 0) > res.depth) return previous;
            return { ...previous, [fen]: { evaluation: res.evaluation, mate: res.mate, depth: res.depth } };
          });
        }
        setIsAnalysing(false);
        setEngineFailed(false);
      });
      engineRef.current.onError(() => {
        setIsAnalysing(false);
        setEngineFailed(true);
      });
    }
    return () => {
      if (engineRef.current) releaseAnalysisEngine(engineRef.current);
      engineRef.current = null;
    };
  }, [isLiveMultiplayer, mode]);

  // Update analysis when tab changes to analysis or fen changes
  const liveFen = game.fen();

  useEffect(() => {
    if (analysisActive && engineRef.current) {
      setIsAnalysing(true);

      const historyIndex = Math.max(
        0,
        Math.min(viewMoveIndex, positionHistory.length - 1)
      );

      const targetFen =
        viewMoveIndex === -1
          ? liveFen
          : positionHistory[historyIndex] || liveFen;

      // The finished game may be left for the computer game and opened again: a completed search is still on screen.
      if (mode !== 'review' && completedAnalysis.current === targetFen) {
        setIsAnalysing(false);
        return;
      }
      completedAnalysis.current = null;
      engineRef.current.analyze(targetFen, mode === 'review' ? analysisDepth : 18, mode === 'review' ? effectivePvLines : 3);
    } else if (engineRef.current) {
      engineRef.current.stop();
    }
  }, [
    analysisActive,
    viewMoveIndex,
    liveFen,
    positionHistory,
    analysisDepth,
    effectivePvLines,
    mode
  ]);

  useEffect(() => {
    if (isLiveMultiplayer && activeTab === 'analysis') {
      setActiveTab('moves');
    }
  }, [isLiveMultiplayer, activeTab]);

  const handleGameMove = useCallback(
    (source: string, target: string, promotion: string = 'q') => {
      if (computerBranch) {
        // Training move against the local Stockfish session; never reaches the socket.
        const uci = `${source}${target}${promotion === 'q' ? '' : promotion}`;
        return computerSession.current?.move(uci) ?? false;
      }
      const moveGuardResult = checkLiveMove();
      if (moveGuardResult !== true) return moveGuardResult;
      if (isMultiplayer && !isPostGameAnalysis && !canSendGameAction) return false;
      // Replay of a live game is read-only. Analysis may branch at any past ply.
      if (mode !== 'review' && !isPostGameAnalysis && viewMoveIndex !== -1) {
        setViewMoveIndex(-1);
        return false;
      }
      if (isMultiplayer && !isPostGameAnalysis && playerColor !== game.turn()) {
        return false;
      }
      try {
        if (mode === 'review' || isPostGameAnalysis) {
          const branch = playAnalysisMoveAtView(
            moveHistory, positionHistory, viewMoveIndex, source, target, promotion,
          );
          if (!branch) return false;
          const { analysis, check, captured } = branch;
          void playChessSound(check ? 'check' : captured ? 'capture' : 'move', sound);
          setMapSnapshot(null);
          setGame(analysis.game);
          setPositionHistory(analysis.positionHistory);
          setMoveHistory(analysis.moveHistory);
          setViewMoveIndex(-1);
          // Keep the authoritative online outcome, including after analysis mate/draw.
          if (!isPostGameAnalysis) setGameOverMessage(analysis.game.isGameOver()
            ? analysis.game.isCheckmate() ? t('game.result.checkmate')
              : analysis.game.isStalemate() ? t('game.result.stalemate')
              : t('game.result.draw')
            : null);
          return true;
        }
        const g = new Chess(game.fen());
        const move = g.move({ from: source, to: target, promotion });
        if (move) {
          const soundType: ChessSoundType = g.isCheck() ? 'check' : move.captured ? 'capture' : 'move';
          void playChessSound(soundType, sound);

          if (socket && roomId) {
            locallyPlayedFenRef.current = g.fen();
            socket.emit('make_move', { roomId, move: { from: source, to: target, promotion } });
            setGame(g);
            setPositionHistory(prev => prev[prev.length - 1] === g.fen() ? prev : [...prev, g.fen()]);
            setViewMoveIndex(-1);
          } else {
            setGame(g);
            setPositionHistory(prev => prev[prev.length - 1] === g.fen() ? prev : [...prev, g.fen()]);
            setMoveHistory(prev => [...prev, move.san]);
            setViewMoveIndex(-1);
          }
          
          // Ensure game over states are handled properly
          if (!isMultiplayer && g.isGameOver()) {
            if (g.isCheckmate()) setGameOverMessage(t('game.result.checkmate'));
            else if (g.isDraw()) setGameOverMessage(t('game.result.draw'));
            else if (g.isStalemate()) setGameOverMessage(t('game.result.stalemate'));
            else setGameOverMessage(t('game.result.finished'));
          }
          return true;
        }
      } catch {
        // chess.js may throw for an invalid or stale attempt. Keep the existing rules.
      }
      if (!liveMoveGuard) return false;
      reportLiveMoveRefusal('illegal');
      return 'illegal';
    },
    [computerBranch, viewMoveIndex, moveHistory, positionHistory, game, socket, roomId, sound, mode, isMultiplayer, isPostGameAnalysis, playerColor, canSendGameAction, setViewMoveIndex, liveMoveGuard, checkLiveMove, reportLiveMoveRefusal, t]
  );





  const handleResign = () => {
    if (!canSendGameAction || !socket || !roomId) return;
    socket.emit('resign_game', { roomId });
  };

  const handleOfferDraw = () => {
    if (!canSendGameAction || !socket || !roomId) return;
    if (drawOfferBy !== null) return;

    setDrawOfferBy(playerColor);
    socket.emit('draw_offer', { roomId });
  };

  const handleAcceptDraw = () => {
    if (!canSendGameAction || !socket || !roomId) return;

    setGameActionMessage(null);
    socket.emit('draw_accept', { roomId });
  };

  const handleDeclineDraw = () => {
    if (!canSendGameAction || !socket || !roomId) return;

    setDrawOfferBy(null);
    setGameActionMessage(null);
    socket.emit('draw_decline', { roomId });
  };

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };



  const displayClock = (side: ClockSide) => liveClockV2
    ? clockDisplay?.[side] ?? formatTime(timeLeft[side])
    : formatTime(timeLeft[side]);

  const tabs = [
    { id: 'moves', icon: History, label: t('game.tabs.moves') },
    ...(isLiveMultiplayer ? [] : [{ id: 'analysis', icon: Cpu, label: t('game.tabs.analysis') }]),
  ] as const;

  const movePairs = analysisMovePairs(moveHistory, mode === 'review' ? positionHistory[0] : DEFAULT_POSITION);

  const displayedGame = useMemo(() => {
    if (viewMoveIndex === -1) return game;
    try {
      const safeIndex = Math.max(0, Math.min(viewMoveIndex, positionHistory.length - 1));
      return new Chess(positionHistory[safeIndex]);
    } catch (e) {
      console.error("Failed to load historical FEN", e);
      return game;
    }
  }, [game, viewMoveIndex, positionHistory]);

  const computerGame = useMemo(() => computerBranch ? replayMultiverseBranch(computerBranch) : null, [computerBranch]);
  const showPracticeOnly = practiceV2 && computerBranch !== null;
  // The finished online game: the computer block is open from the choice until it is left.
  const [practiceChosenRoom, setPracticeChosenRoom] = useState<string | null>(null);
  const practiceChosen = finishedPractice && practiceChosenRoom === roomId;
  const compactPractice = practiceV2 && multiverseEnabled && mode === 'review' && !isDesktop;
  useLayoutEffect(() => {
    const target = practiceFocusTarget.current;
    if (!target || !compactPractice) return;
    if (target === 'board') {
      if (!showPracticeOnly || !analysisBoardRef.current) return;
      practiceFocusTarget.current = null;
      const board = analysisBoardRef.current;
      // The setup is below the board. Its scroll offset must not carry into play.
      board.focus({ preventScroll: true });
      board.closest('[data-route-scroll]')?.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    if (showPracticeOnly) return;
    const element = target === 'setup' ? practiceSetupRef.current : practiceLauncherRef.current;
    if (!element) return;
    practiceFocusTarget.current = null;
    element.focus({ preventScroll: true });
    element.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  }, [compactPractice, practiceSetupOpen, showPracticeOnly]);
  const togglePracticeSetup = () => {
    practiceFocusTarget.current = practiceSetupOpen ? 'launcher' : 'setup';
    setPracticeSetupOpen(!practiceSetupOpen);
  };
  const returnFromPractice = () => {
    if (compactPractice) {
      practiceFocusTarget.current = 'launcher';
      setPracticeSetupOpen(false);
    }
    endComputer();
    setPracticeChosenRoom(null);
    setWorkspaceTab('analysis');
  };
  const beginComputer = (fen: string) => {
    if (!multiverseEnabled) return;
    endComputer();
    engineRef.current?.stop();
    try {
      const session = new MultiverseComputerSession(fen, computerSide, computerDepth, setComputerBranch,
        () => setComputerError(true), practiceV2 ? {
          elo: practiceStrength,
          legacyTiming: mode !== 'review',
          onRating: actual => setPracticeActualElo(typeof actual === 'number' ? actual : undefined),
          onThinking: setPracticeThinking,
        } : undefined);
      computerSession.current = session;
      if (compactPractice && !showPracticeOnly) practiceFocusTarget.current = 'board';
      setComputerRoot(fen);
      setComputerBranch(session.getBranch());
      setEditingPosition(false);
      setWorkspaceTab('multiverse');
    } catch { setComputerError(true); }
  };
  const saveComputerBranch = () => {
    if (!computerBranch || computerBranch.moves.length === 0) return;
    const entry = { ...computerBranch, id: `${Date.now()}`, label: `${mw.branch} ${savedBranches.length + 1}` };
    if (!practiceV2) {
      setSavedBranches(old => [...old.slice(-19), entry]);
      setMultiverseNotice(mw.saved);
      return;
    }
    const practiceCopy = computerPlayCopy[language];
    // Replace rather than append the toast, even if its text is the same.
    setMultiverseNotice(null);
    if (savedBranches.some(branch => samePracticeLine(branch, computerBranch))) {
      setPracticeSavedAttempt(computerBranch);
      setPracticeSaveFeedback({ text: practiceCopy.alreadySaved });
      return;
    }
    if (savedBranches.length >= 20) {
      setPracticeSaveFeedback({ text: practiceCopy.storageFull });
      return;
    }
    setPracticeSavedAttempt(computerBranch);
    setSavedBranches(old => old.length >= 20 || old.some(branch => samePracticeLine(branch, entry)) ? old : [...old, entry]);
    setPracticeSaveFeedback({ text: mw.saved });
  };
  const takebackPractice = () => {
    if (!practiceV2 || !computerSession.current?.takeback()) return;
    setComputerError(false);
    setTakebackCount(count => count + 1);
    setPracticeSaveFeedback(null);
    setMultiverseNotice(null);
  };
  const redoPractice = () => {
    if (!practiceV2 || !computerSession.current?.redo()) return;
    setPracticeSaveFeedback(null);
    setMultiverseNotice(null);
  };
  const practiceFinishedLine = practiceV2 && computerBranch
    ? practiceReviewLine ?? (computerGame?.isGameOver() ? computerBranch : null)
    : null;
  useEffect(() => {
    if (!practiceFinishedLine) return;
    const branch = practiceFinishedLine;
    computerSession.current?.stop();
    const scores: MultiverseScores = {};
    let active = true;
    const evaluator = new MultiverseEvaluator(12,
      (fen, score) => { scores[fen] = score; },
      () => { if (active) setPracticeReview({ branch, scores: null }); },
      () => {
        if (!active) return;
        const finalGame = replayMultiverseBranch(branch);
        if (finalGame.isThreefoldRepetition()) {
          scores[branch.positions[branch.positions.length - 1]] = { evaluation: 0, depth: 0, terminal: 'draw' };
        }
        setPracticeReview({ branch, scores: branch.positions.every(fen => scores[fen]) ? scores : null });
      },
    );
    evaluator.enqueue(branch.positions);
    return () => { active = false; evaluator.destroy(); };
  }, [practiceFinishedLine]);

  const reviewScores = practiceReview && practiceReview.branch === practiceFinishedLine ? practiceReview.scores : null;
  const practiceSummary = practiceFinishedLine && reviewScores
    ? summarizePracticeAnalysis(practiceFinishedLine, reviewScores, computerSide)
    : null;
  const practiceMistakes = useMemo(() => mode === 'review' && practiceFinishedLine && reviewScores
    ? findPracticeMistakes(practiceFinishedLine, reviewScores, computerSide) : [],
  [mode, practiceFinishedLine, reviewScores, computerSide]);
  const activeDrill = practiceV2 && practiceSummary && practiceDrill?.branch === practiceFinishedLine ? practiceDrill : null;
  const drillItem = activeDrill ? practiceMistakes[activeDrill.index] : undefined;
  const drillFen = drillItem ? (activeDrill?.fen ?? activeDrill?.candidate?.fen ?? drillItem.fenBefore) : undefined;
  const drillGame = useMemo(() => drillFen ? new Chess(drillFen) : null, [drillFen]);
  const drillReadOnly = activeDrill?.status === 'checking' || activeDrill?.status === 'correct'
    || activeDrill?.status === 'revealed' || drillGame?.turn() !== computerSide;
  useEffect(() => {
    if (!activeDrill?.candidate || !drillItem || !reviewScores) return;
    const candidate = activeDrill.candidate;
    const before = reviewScores[drillItem.fenBefore];
    let settled = false;
    const finish = (status: 'correct' | 'wrong' | 'error') => {
      if (settled) return;
      settled = true;
      setPracticeDrill(current => current === activeDrill
        ? { ...current, status, candidate: undefined, fen: status === 'correct' ? candidate.fen : undefined,
          solved: current.solved + Number(status === 'correct') }
        : current);
    };
    const evaluator = new MultiverseEvaluator(12,
      (fen, score) => {
        if (fen === candidate.fen) finish(judgePracticeAttempt(before, score, computerSide, candidate.uci, drillItem.bestMove));
      },
      () => finish('error'), () => finish('error'));
    try { evaluator.enqueue([candidate.fen]); } catch { finish('error'); }
    return () => { settled = true; evaluator.destroy(); };
  }, [activeDrill, drillItem, reviewScores, computerSide]);

  const attemptPracticeDrill = (from: string, to: string, promotion?: string) => {
    if (!activeDrill || !drillItem || drillReadOnly) return false;
    try {
      const game = new Chess(drillItem.fenBefore);
      const move = game.move({ from, to, promotion });
      const uci = move.from + move.to + (move.promotion ?? '');
      const fen = game.fen();
      setPracticeDrill(current => current !== activeDrill ? current : uci === drillItem.bestMove
        ? { ...current, status: 'correct', solved: current.solved + 1, fen }
        : { ...current, status: 'checking', candidate: { fen, uci } });
      return true;
    } catch { return false; }
  };
  const revealPracticeDrill = () => {
    if (!activeDrill || !drillItem || activeDrill.status === 'correct' || activeDrill.status === 'revealed') return;
    let fen: string | undefined;
    try { fen = multiverseUciMove(drillItem.fenBefore, drillItem.bestMove); } catch { /* Invalid engine move: keep Skip available. */ }
    setPracticeDrill(current => current === activeDrill
      ? { ...current, status: fen ? 'revealed' : 'error', candidate: undefined, fen } : current);
  };
  const advancePracticeDrill = () => {
    if (!activeDrill || !drillItem) return;
    setPracticeDrill(current => current === activeDrill
      ? { branch: current.branch, index: current.index + 1, solved: current.solved, status: 'waiting' }
      : current);
  };
  const finishPractice = () => {
    if (!practiceV2 || !computerBranch?.moves.length || computerSession.current?.isComputerThinking()) return;
    computerSession.current?.stop();
    setPracticeSaveFeedback(null);
    setPracticeReviewLine(computerBranch);
  };


  // The whole finished game opens on the Analysis page, at its last position and from the player's side.
  const openFinishedGame = () => {
    saveAnalysisSession(moveHistory, -1, undefined, positionHistory[0]);
    navigate('/game', { state: { analysisSide: playerColor } });
  };

  const openSavedBranch = (branch: MultiverseBranch) => {
    endComputer();
    if (mode !== 'review') {
      // The finished online game stays untouched: open the variation on the Analysis route instead.
      try { saveAnalysisSession(branch.moves, -1, undefined, branch.rootFen); navigate('/game'); } catch { setComputerError(true); }
      return;
    }
    try { loadWorkspaceAnalysis({ ...analysisFromMoves(branch.moves, branch.rootFen), viewMoveIndex: -1 }, branch.label); } catch { setComputerError(true); }
  };
  // Leaving the postgame workspace (new game, room change) ends any running training session.
  useEffect(() => {
    if (multiverseEnabled || !computerSession.current) return;
    endComputer();
  }, [multiverseEnabled]);
  useEffect(() => {
    if (!multiverseNotice) return;
    const timer = setTimeout(() => setMultiverseNotice(null), 2500);
    return () => clearTimeout(timer);
  }, [multiverseNotice]);
  useEffect(() => {
    if (!practiceSaveFeedback) return;
    const timer = setTimeout(() => setPracticeSaveFeedback(null), 2500);
    return () => clearTimeout(timer);
  }, [practiceSaveFeedback]);
  useEffect(() => {
    if (sharedBranch === null) return;
    setMultiverseNotice(sharedBranch === 'invalid' ? mw.sharedInvalid : mw.shared);
    setWorkspaceTab('multiverse');
    const nextParams = new URLSearchParams(window.location.search);
    nextParams.delete(MULTIVERSE_SHARE_PARAM);
    navigate({ search: nextParams.toString() }, { replace: true });
    // Runs once for the initial URL; copy language changes must not re-trigger it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharedBranch]);
  const practicePly = viewMoveIndex === -1 ? moveHistory.length : viewMoveIndex;
  const practiceLastMove = moveHistory[practicePly - 1];
  const [, practiceMoveSide, , , , practiceMoveNumber] = positionHistory[practicePly - 1]?.split(' ') ?? [];
  const practicePositionLabel = practiceLastMove && practiceMoveNumber
    ? `${practiceMoveNumber}${practiceMoveSide === 'b' ? '…' : '. '}${practiceLastMove}`
    : practiceLastMove;
  const changePracticeSide = (side: 'w' | 'b') => {
    setComputerSide(side);
    if (mode === 'review') {
      setMobileOrientation(side);
      setDesktopOrientation(side);
    }
  };
  const multiversePanel = multiverseEnabled ? <MultiversePanel
    mw={mw}
    playable={!computerBranch && !displayedGame.isGameOver()}
    computerBranch={computerBranch}
    computerGame={computerGame}
    computerError={computerError}
    computerSide={computerSide}
    computerDepth={computerDepth}
    onSideChange={changePracticeSide}
    onDepthChange={setComputerDepth}
    onPlayFromHere={() => beginComputer(displayedGame.fen())}
    onRetry={() => computerRoot && beginComputer(computerRoot)}
    onReturn={practiceV2 ? returnFromPractice : endComputer}
    onSave={saveComputerBranch}
    v2={practiceV2 ? {
      language,
      lastMove: practicePositionLabel,
      strength: practiceStrength,
      actualElo: practiceActualElo,
      onStrengthChange: changePracticeStrength,
      thinking: practiceThinking,
      canTakeback: computerSession.current?.canTakeback() ?? false,
      takebackCount,
      onTakeback: takebackPractice,
      canRedo: computerSession.current?.canRedo() ?? false,
      onRedo: redoPractice,
      alreadySaved: computerBranch !== null && practiceSavedAttempt === computerBranch,
      onAnalyze: finishPractice,
      onDrill: practiceFinishedLine && practiceMistakes.length > 0
        ? () => {
          setWorkspaceTab('multiverse');
          setPracticeDrill({ branch: practiceFinishedLine, index: 0, solved: 0, status: 'waiting' });
        } : undefined,
      mistakeCount: practiceMistakes.length,
      drill: activeDrill ? {
        item: drillItem, side: computerSide, index: activeDrill.index, total: practiceMistakes.length, solved: activeDrill.solved,
        status: activeDrill.status, onReveal: revealPracticeDrill, onAdvance: advancePracticeDrill, onBack: () => setPracticeDrill(null),
      } : undefined,
      onClose: practiceChosen ? returnFromPractice : undefined,
      onOpenInAnalysis: practiceFinishedLine ? () => {
        if (compactPractice) setPracticeSetupOpen(false);
        openSavedBranch(practiceFinishedLine);
        setWorkspaceTab('analysis');
        if (mode === 'review') {
          setMobileOrientation(computerSide);
          setDesktopOrientation(computerSide);
        }
      } : undefined,
      result: !practiceFinishedLine ? undefined : !practiceSummary
        ? { state: practiceReview?.branch === practiceFinishedLine ? 'error' : 'loading' }
        : {
          state: 'ready',
          playerAccuracy: practiceSummary.playerAccuracy,
          computerAccuracy: practiceSummary.computerAccuracy,
        },
    } : undefined}
    savedBranches={savedBranches}
    onOpen={openSavedBranch}
    onDelete={id => setSavedBranches(old => old.filter(x => x.id !== id))}
    notice={practiceV2 && practiceFinishedLine ? null : practiceSaveFeedback?.text ?? multiverseNotice}
  /> : null;
  const currentEngineResult = (mode === 'review' || isPostGameAnalysis) && engineResult?.analyzedFen !== displayedGame.fen() ? null : engineResult;
  const openPositionMap = () => {
    setEditingPosition(false);
    setPlanHighlight(null);
    if (mode === 'review' && !mapSnapshot?.frozen) {
      const fen = displayedGame.fen();
      setMapSnapshot({
        ...createPositionMapSnapshot(fen, moveHistory, viewMoveIndex),
        result: currentEngineResult,
      });
    }
    setWorkspaceTab('map');
  };

  // Preserve the result once it has been selected; live engine updates must not
  // overwrite the three original candidate lines during a comparison.
  useEffect(() => {
    if (!mapSnapshot || mapSnapshot.frozen || !currentEngineResult ||
        currentEngineResult.analyzedFen !== mapSnapshot.fen) return;
    setMapSnapshot(previous => previous && !previous.frozen && previous.fen === currentEngineResult.analyzedFen
      ? { ...previous, result: currentEngineResult } : previous);
  }, [currentEngineResult, mapSnapshot?.fen, mapSnapshot?.frozen]);

  const hasHistory = positionHistory.length > 1;
  const mobileReviewControlClass = 'min-h-11 flex items-center justify-center rounded-xl border border-white/10 bg-gradient-to-b from-white/[0.07] to-white/[0.02] text-neutral-200 shadow-sm transition-[color,background-color,transform] duration-150 hover:bg-cyan-500/10 hover:text-cyan-100 active:scale-95 disabled:opacity-30 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/60';

  const analysisData = useMemo(() => {
    if (!engineResult) return null;
    const analysisFen = engineResult.analyzedFen || liveFen;
    const g = new Chess(analysisFen);
    let bestMoveSan = engineResult.bestMove;
    const continuationSan: string[] = [];
    
    if (engineResult.bestMove) {
      try {
        const from = engineResult.bestMove.slice(0, 2);
        const to = engineResult.bestMove.slice(2, 4);
        const promotion = engineResult.bestMove[4];
        const move = g.move({ from, to, promotion });
        if (move) bestMoveSan = move.san;
      } catch {
        // fallback
      }
    }

    if (engineResult.continuation && Array.isArray(engineResult.continuation)) {
      for (const uci of engineResult.continuation) {
        try {
          const from = uci.slice(0, 2);
          const to = uci.slice(2, 4);
          const promotion = uci[4];
          const move = g.move({ from, to, promotion });
          if (move) {
            continuationSan.push(move.san);
          } else {
            break;
          }
        } catch {
          break;
        }
      }
    }

    const lines = engineResult.lines?.map(line => {
      const c = new Chess(analysisFen);
      const tokens: string[] = [];
      let first = true;
      let sanCount = 0;
      const maxVisibleSanMoves = mode === 'review' ? Number.POSITIVE_INFINITY : 12;
      let truncatedByLimit = false;

      for (const uci of line.pv) {
        if (sanCount >= maxVisibleSanMoves) {
          truncatedByLimit = true;
          break;
        }

        const turn = c.turn();
        const num =
          typeof (c as any).moveNumber === 'function'
            ? (c as any).moveNumber()
            : Number(c.fen().split(' ')[5]);

        let move;
        try {
          move = c.move({
            from: uci.slice(0, 2),
            to: uci.slice(2, 4),
            promotion: uci[4],
          });
        } catch {
          break;
        }

        if (!move) break;

        if (turn === 'w') {
          tokens.push(`${num}.`, move.san);
        } else {
          if (first) tokens.push(`${num}...`, move.san);
          else tokens.push(move.san);
        }

        first = false;
        sanCount += 1;
      }

      const hasMore = truncatedByLimit;

      return {
        evaluation: line.evaluation,
        mate: line.mate,
        depth: line.depth,
        moves: tokens,
        hasMore
      };
    }).filter(line => line.moves.length > 0);

    return {
      bestMove: bestMoveSan,
      continuation: continuationSan,
      lines
    };
  }, [engineResult, liveFen, mode]);

  // Keep a SINGLE set of real handlers: the toolbar stays in the analysis panel.
  // In review, navigation must not add height below
  // the main board; in live mode it stays in its existing right-side location.
  const desktopTransportControls = (
              <div className={cx("h-14 bg-black/50 border-t border-white/[0.03] flex items-center justify-center gap-8 px-6 shrink-0 shadow-[0_-15px_30px_rgba(0,0,0,0.5)]", mode === 'review' && "desktop-analysis-transport")}>
                <button type="button" aria-label={t('game.navigation.first')} title={t('game.navigation.first')} disabled={!hasHistory} onClick={() => { if (hasHistory) setViewMoveIndex(0); }} className="text-neutral-500 hover:text-white p-2 bg-gradient-to-br from-teal-500/10 via-neutral-800/60 to-violet-500/10 hover:from-teal-500/30 hover:via-blue-500/25 hover:to-violet-500/30 rounded-2xl transition-all duration-500 shadow-xl hover:shadow-[0_0_25px_rgba(0,206,209,0.45)] active:scale-95 group disabled:opacity-30 disabled:pointer-events-none border border-white/5 hover:border-cyan-400/50 ring-1 ring-teal-500/20 hover:ring-cyan-400/40"><Rewind size={22} className="group-hover:scale-110 transition-transform group-hover:drop-shadow-[0_0_8px_rgba(0,206,209,0.8)]" /></button>
                <button type="button" aria-label={t('game.navigation.previous')} title={t('game.navigation.previous')} disabled={!hasHistory} onClick={() => {
                  if (!hasHistory) return;
                  const currentIndex = viewMoveIndex === -1 ? positionHistory.length - 1 : viewMoveIndex;
                  setViewMoveIndex(Math.max(0, currentIndex - 1));
                }} className="text-neutral-500 hover:text-white p-2 bg-gradient-to-br from-teal-500/10 via-neutral-800/60 to-violet-500/10 hover:from-teal-500/30 hover:via-blue-500/25 hover:to-violet-500/30 rounded-2xl transition-all duration-500 shadow-xl hover:shadow-[0_0_25px_rgba(0,206,209,0.45)] active:scale-95 group disabled:opacity-30 disabled:pointer-events-none border border-white/5 hover:border-cyan-400/50 ring-1 ring-teal-500/20 hover:ring-cyan-400/40"><ChevronLeft size={28} className="group-hover:-translate-x-1 transition-transform group-hover:drop-shadow-[0_0_8px_rgba(0,206,209,0.8)]" /></button>
                <button type="button" aria-label={t('game.navigation.next')} title={t('game.navigation.next')} disabled={!hasHistory} onClick={() => {
                  if (!hasHistory) return;
                  if (viewMoveIndex === -1) return;
                  if (viewMoveIndex >= positionHistory.length - 2) {
                    setViewMoveIndex(-1);
                  } else {
                    setViewMoveIndex(viewMoveIndex + 1);
                  }
                }} className="text-neutral-500 hover:text-white p-2 bg-gradient-to-br from-teal-500/10 via-neutral-800/60 to-violet-500/10 hover:from-teal-500/30 hover:via-blue-500/25 hover:to-violet-500/30 rounded-2xl transition-all duration-500 shadow-xl hover:shadow-[0_0_25px_rgba(0,206,209,0.45)] active:scale-95 group disabled:opacity-30 disabled:pointer-events-none border border-white/5 hover:border-cyan-400/50 ring-1 ring-teal-500/20 hover:ring-cyan-400/40"><ChevronRight size={28} className="group-hover:translate-x-1 transition-transform group-hover:drop-shadow-[0_0_8px_rgba(0,206,209,0.8)]" /></button>
                <button type="button" aria-label={t('game.navigation.last')} title={t('game.navigation.last')} disabled={!hasHistory} onClick={() => setViewMoveIndex(-1)} className="text-neutral-500 hover:text-white p-2 bg-gradient-to-br from-teal-500/10 via-neutral-800/60 to-violet-500/10 hover:from-teal-500/30 hover:via-blue-500/25 hover:to-violet-500/30 rounded-2xl transition-all duration-500 shadow-xl hover:shadow-[0_0_25px_rgba(0,206,209,0.45)] active:scale-95 group disabled:opacity-30 disabled:pointer-events-none border border-white/5 hover:border-cyan-400/50 ring-1 ring-teal-500/20 hover:ring-cyan-400/40"><FastForward size={22} className="group-hover:scale-110 transition-transform group-hover:drop-shadow-[0_0_8px_rgba(0,206,209,0.8)]" /></button>
              </div>
  );
  const desktopAnalysisTransport = mode === 'review' ? (
    <div className="desktop-analysis-transport-stack">
      {desktopTransportControls}
      <div className="desktop-analysis-bottom-actions">
        <button type="button" onClick={startNewAnalysis} className="desktop-analysis-new-button inline-flex items-center justify-center gap-2 rounded-lg border border-white/10 text-xs font-semibold text-neutral-300">
          <RotateCcw size={17} aria-hidden="true" />{t('game.analysis.new')}
        </button>
        <DesktopAnalysisSave initialFen={positionHistory[0] || DEFAULT_POSITION} moveHistory={moveHistory} evaluations={evaluations} />
        <button type="button" data-desktop-board-flip
          aria-label={mobileAnalysisCopy[language].flip} title={mobileAnalysisCopy[language].flip}
          aria-pressed={desktopReviewOrientation === 'b'} disabled={!!computerBranch || (workspaceTab === 'position' && editingPosition)}
          className="desktop-analysis-flip-button hidden lg:inline-flex items-center justify-center"
          onClick={() => setDesktopOrientation(previous => previous === 'w' ? 'b' : 'w')}>
          <ArrowUpDown size={20} aria-hidden="true" />
        </button>
        {analysisWorkspaceHeader()}
      </div>
    </div>
  ) : desktopTransportControls;
  function analysisWorkspaceHeader(mobile = false) { return mode === 'review' ? (
    <AnalysisWorkspaceHeader
          mobile={mobile}
          onMobileTool={mobile ? openMobileTool : undefined}
          mobileDepth={mobile ? analysisDepth : undefined}
          onMobileDepth={mobile ? (direction) => setMobileAnalysisDepth(depth => Math.max(6, Math.min(36, depth + direction * 6))) : undefined}
          currentResult={mobile ? currentEngineResult : undefined}
          title={loadedGameTitle}
          initialFen={positionHistory[0] || DEFAULT_POSITION}
          moveHistory={moveHistory}
          currentFen={displayedGame.fen()}
          onNew={startNewAnalysis}
          evaluations={evaluations}
          editing={workspaceTab === 'position'}
          onEdit={() => {
            if (workspaceTab !== 'position') tabBeforeEditor.current = workspaceTab;
            resetPositionDraft(displayedGame.fen());
            setEditingPosition(true);
            setPlanHighlight(null);
            setWorkspaceTab('position');
          }}
        />
  ) : null; }
  const openMobileTool = (tool: 'map' | 'games' | 'position') => {
    if (tool === 'position') {
      resetPositionDraft(displayedGame.fen());
      setEditingPosition(true);
    }
    setPlanHighlight(null);
    setMobileTool(tool);
  };
  const handleMobileMapHighlight = useCallback((selection: { fen: string; squares: Square[] } | null) => {
    setPlanHighlight(selection);
    if (selection) setMobileTool(null);
  }, []);
  const canExplore = isWideDesktop && mode === 'review' && !isLiveMultiplayer && !computerBranch && !drillGame && !showPracticeOnly;
  // Dock the new entry to the existing middle tabs without redistributing their widths.
  useLayoutEffect(() => {
    const nav = workspaceTabsRef.current;
    const entry = treeEntryRef.current;
    if (!nav || !entry) return;
    const map = nav.querySelector<HTMLElement>('[data-analysis-tab="map"]');
    const games = nav.querySelector<HTMLElement>('[data-analysis-tab="games"]');
    if (!map || !games) return;
    const align = () => {
      const row = nav.getBoundingClientRect();
      const left = map.getBoundingClientRect().left - row.left;
      const right = games.getBoundingClientRect().right - row.left;
      if (right > left) {
        entry.style.marginInlineStart = `${left}px`;
        entry.style.width = `${right - left}px`;
      }
    };
    align();
    const observer = new ResizeObserver(align);
    observer.observe(nav);
    observer.observe(map);
    observer.observe(games);
    return () => observer.disconnect();
  }, [canExplore, isDesktop, workspaceTab, language, multiverseReview]);

  if (isMultiplayer) {
    const currentTurn = isLiveMultiplayer && syncedRoom === roomId ? game.turn() : null;
    const board = <div className="live-game-board-frame">
      <ChessBoard className="live-game-chessboard" markInsideCoordinates overrideBoardTheme={boardTheme}
        confirmMovesMobile={!isPostGameAnalysis && confirmMobileMoves} game={computerGame || displayedGame}
        onMove={handleGameMove} beforeMove={liveMoveGuard ? () => checkLiveMove() === true : undefined}
        onReadOnlyTap={liveMoveGuard ? checkLiveMove : undefined} preserveSelectionOnRefusal={liveMoveGuard}
        orientation={computerBranch ? computerSide : playerColor}
        readOnly={computerBranch
          ? (computerGame?.turn() !== computerSide || computerError || (practiceV2 && (practiceThinking || !!practiceFinishedLine)))
          : !isPostGameAnalysis && (!!gameOverMessage || (!(liveMoveGuard && viewMoveIndex !== -1)
            && (viewMoveIndex !== -1 || playerColor !== game.turn())))}
      />
    </div>;
    // The desktop panels name who plays now; the finished game's names and clocks return with it.
    const practicePlayers = wideDesktop && finishedPractice && computerBranch !== null;
    // The connection dropped in the middle of a game: say so, instead of only stopping the clock and the buttons.
    const connectionLost = isLiveMultiplayer && moveHistory.length > 0 && (!isConnected || syncedRoom !== roomId);
    const noticeText = disconnectNotice || (connectionLost ? t('game.connection.recovering') : null) || moveRejectMessage || (liveMoveGuard && liveMoveNotice ? t(`game.liveMove.${liveMoveNotice}`) : null)
      || gameActionMessage || (drawOfferBy === playerColor ? t('game.draw.pending') : null)
      || (viewMoveIndex !== -1 ? t('game.navigation.replayHint') : null);
    const notice = isLiveMultiplayer && (drawOfferBy && drawOfferBy !== playerColor && !connectionLost
      ? <div className="live-draw-response">
        <span role="status">{t('game.draw.received')}</span>
        <button type="button" disabled={!canSendGameAction} onClick={handleAcceptDraw}>{t('game.draw.accept')}</button>
        <button type="button" disabled={!canSendGameAction} onClick={handleDeclineDraw}>{t('game.draw.decline')}</button>
      </div>
      : noticeText ? <p role="status" data-live-move-guard={liveMoveNotice ?? undefined}>{noticeText}</p> : null);
    const analysis = !isLiveMultiplayer && <>
      <div className="live-analysis-tabs" role="group" aria-label={t('game.tabs.analysis')}>
        <button type="button" aria-pressed={activeTab === 'analysis'} onClick={() => setActiveTab('analysis')}>{t('game.tabs.analysis')}</button>
        <button type="button" aria-pressed={activeTab === 'moves'} onClick={() => setActiveTab('moves')}>{t('game.tabs.moves')}</button>
        {activeTab === 'moves' && <CopyMovesButton moves={formatPlayedMoves(movePairs)} />}
      </div>
      {activeTab === 'analysis'
        ? <div className="live-analysis-display">
            <div className="live-game-evaluation" aria-hidden="true">
              <EvaluationBar score={currentEngineResult?.evaluation || 0} isMate={currentEngineResult?.mate != null}
                mateIn={currentEngineResult?.mate} flipped={playerColor === 'b'} />
            </div>
            <AnalysisPanel score={currentEngineResult?.evaluation || 0} bestMove={currentEngineResult ? analysisData?.bestMove : undefined}
          depth={currentEngineResult?.depth || 0} mate={currentEngineResult?.mate} loading={isAnalysing || (!currentEngineResult && !engineFailed)}
          candidates={currentEngineResult && analysisData?.continuation?.length ? [analysisData.continuation] : undefined}
          lines={currentEngineResult?.analyzedFen === displayedGame.fen() ? analysisData?.lines : undefined} stableLines error={engineFailed} />
          </div>
        : <ol className="live-postgame-moves" aria-label={t('game.tabs.moves')}>{movePairs.map(move =>
          <li key={move.n}><span>{move.n}.</span>
            {move.w && <button type="button" onClick={() => setViewMoveIndex(move.wIndex)}><Notation text={move.w} /></button>}
            {move.b && <button type="button" onClick={() => setViewMoveIndex(move.bIndex)}><Notation text={move.b} side="b" /></button>}
          </li>)}</ol>}
    </>;
    return <LiveGameView board={board} active={isLiveMultiplayer} ready={syncedRoom === roomId}
      opponent={practicePlayers ? {color: computerSide === 'w' ? 'b' : 'w', name: computerPlayCopy[language].computer} : {color: playerColor === 'w' ? 'b' : 'w', name: opponentName, flag: countryCodeToFlag(opponentCard?.countryCode || ''), clock: displayClock(playerColor === 'w' ? 'black' : 'white'), active: currentTurn === opponentColor}}
      self={practicePlayers ? {color: computerSide, name: t('game.practice.you')} : {color: playerColor === 'b' ? 'b' : 'w', name: selfName, flag: playerFlag, clock: displayClock(playerColor === 'w' ? 'white' : 'black'), active: currentTurn === playerColor}}
      history={computerBranch ? moveHistory.slice(0, practicePly) : moveHistory} viewed={computerBranch ? -1 : viewMoveIndex} onPosition={setViewMoveIndex} canAct={canSendGameAction} firstMove={isLiveMultiplayer && !moveHistory.length ? clockDisplay?.firstMove : null}
      drawPending={drawOfferBy !== null} onDraw={handleOfferDraw} onResign={handleResign} notice={notice}
      analysis={analysis} result={gameOverMessage ? {message: confirmedResult ? mapGameOverReason(confirmedResult) : gameOverMessage, score: confirmedResult && finalScore(confirmedResult), note: confirmedResult?.reason === 'aborted' ? t('game.result.aborted.note') : undefined, onNewGame:() => navigate('/play'), onAnalysis:dismissResult,
        onOpenAnalysis: moveHistory.length ? openFinishedGame : undefined,
        practiceLabel: multiverseFlag && finishedPractice ? computerPlayCopy[language].launcher : undefined} : undefined} practice={multiversePanel} practiceStage={!finishedPractice ? 'closed' : computerBranch ? 'playing' : practiceChosen ? 'chosen' : 'closed'}
      onPractice={() => setPracticeChosenRoom(practiceChosen ? null : roomId)} analysisMode={isPostGameAnalysis} />;
  }

  const showTree = canExplore && treeOpen && (!isWideDesktop || workspaceTab === 'analysis');
  const analyzeHere = () => {
    setTreeOpen(false);
    setActiveTab('analysis');
    setWorkspaceTab('analysis');
    if (!isDesktop) requestAnimationFrame(() => document.getElementById('mobile-analysis-details')?.scrollIntoView({block:'nearest'}));
  };
  const treeSnapshot = (selection?: OpeningTreeSelection) => captureOpeningTreeReturn({
    moves: moveHistory, start: positionHistory[0], view: viewMoveIndex,
    title: loadedGameTitle, players: loadedGameDetails || undefined, selection,
  });
  const treeRestoreButton = treeReturn && <button type="button" className="w-full min-h-12 text-sm text-amber-100 flex items-center justify-center gap-1" onClick={() => {
    const original = analysisFromMoves(treeReturn.moves, treeReturn.start);
    loadWorkspaceAnalysis({ ...original, viewMoveIndex: treeReturn.view }, treeReturn.title, treeReturn.players);
    setTreeInitialSelection(treeReturn.selection);
    setTreeOpen(true);
  }}><ChevronLeft size={24} aria-hidden="true" className="shrink-0" />{openingTitles[language]} · {words.analysis}</button>;
  const treeSection = canExplore && (
    <>
      {!showTree && treeRestoreButton}
      <div id="analysis-opening-tree" hidden={!showTree} className="min-h-0 max-lg:max-h-[48dvh] overflow-y-auto custom-scrollbar">
        {showTree && <Suspense fallback={<p role="status">{words.loading}</p>}>
          <OpeningTree fen={displayedGame.fen()} history={positionHistory}
            ply={viewMoveIndex === -1 ? moveHistory.length : viewMoveIndex}
            language={language} token={session?.access_token || ''} accountId={user?.id}
            initialSelection={treeInitialSelection}
            onFirst={() => setViewMoveIndex(current => stepOpeningTreeView(current, moveHistory.length, 'first'))}
            onBack={() => setViewMoveIndex(current => stepOpeningTreeView(current, moveHistory.length, 'back'))}
            onForward={() => setViewMoveIndex(current => stepOpeningTreeView(current, moveHistory.length, 'forward'))}
            onMove={(from, to, promotion) => {
              const moved = handleGameMove(from, to, promotion);
              if (moved === true) {
                if (viewMoveIndex !== -1 && viewMoveIndex < moveHistory.length) setTreeReturn(treeReturn || treeSnapshot());
                document.getElementById('analysis-opening-tree')?.scrollTo(0, 0);
              }
              return moved;
            }} onAnalyze={analyzeHere}
            onGame={(parsed, record, selection) => {
              const restore = treeSnapshot(selection);
              loadWorkspaceAnalysis(parsed, record.white + ' – ' + record.black, { white: record.white, black: record.black });
              setTreeReturn(restore);
              analyzeHere();
            }} />
        </Suspense>}
        {showTree && treeRestoreButton}
      </div>
    </>
  );

  return (
    <div data-computer-analysis-three={mobilePracticeAnalysis && !showPracticeOnly ? "" : undefined} data-live-game-layout={isMultiplayer ? "" : undefined} data-postgame-analysis={isPostGameAnalysis ? "" : undefined} ref={reviewWorkspaceRef} style={mode === 'review' && reviewGeometry ? {
      "--review-scale": reviewGeometry.scale,
      "--review-board-size": `${reviewGeometry.boardSize}px`,
      "--review-board-column": `${reviewGeometry.boardColumn}px`,
      "--review-panel-width": `${reviewGeometry.panelWidth}px`,
      "--review-column-gap": `${reviewGeometry.columnGap}px`,
      "--review-board-gutter": `${REVIEW_BOARD_GUTTER}px`,
      "--review-top-label": `${reviewGeometry.topLabel}px`,
      "--review-top-inset": `${reviewGeometry.topInset}px`,
      "--review-left-inset": `${reviewGeometry.leftInset}px`,
    } as CSSProperties : undefined} data-review-players={mode === 'review' && hasReviewPlayers ? 'true' : undefined} className={cx("flex-1 min-h-0 flex flex-col lg:flex-row w-full max-w-[100rem] mx-auto px-0 md:px-2 lg:px-4 xl:px-6 pb-12 md:pb-6 lg:pb-1 pt-0 md:pt-2 lg:pt-0 gap-1 md:gap-4 lg:gap-3 overflow-y-auto lg:overflow-hidden bg-transparent relative lg:items-center min-h-full lg:h-[calc(100vh-85px)] max-md:h-full max-md:max-h-full max-md:min-h-0 max-md:pb-1 max-md:gap-0 max-md:overflow-hidden", isMultiplayer ? "lg:py-4" : "lg:-mt-4 xl:h-[calc(100vh-40px)] xl:translate-y-[32px]", mode === 'review' ? "desktop-analysis-screen" : "animate-fade-in transition-all")}>

      {mode === 'review' && !showPracticeOnly && <>
        <MobileAnalysisHeader activeTab={activeTab} onTab={setActiveTab}
          actions={analysisWorkspaceHeader(true)} />
        <div className="hidden md:block lg:hidden">{analysisWorkspaceHeader()}</div>
      </>}
      {mode === 'review' && !showPracticeOnly && <MobileAnalysisDetails activeTab={activeTab}
        result={currentEngineResult} lines={currentEngineResult ? analysisData?.lines : undefined}
        loading={isAnalysing || !currentEngineResult && !engineFailed} failed={engineFailed}
        moves={movePairs} currentIndex={viewMoveIndex === -1 ? positionHistory.length - 1 : viewMoveIndex}
        onMove={setViewMoveIndex} depth={analysisDepth} startSide={displayedGame.turn()} />}


      {mode === 'review' && !showPracticeOnly && (
        <nav aria-label={words.analysis} className="lg:hidden mx-2 mb-1 hidden md:grid grid-cols-3 gap-1.5 shrink-0" data-mobile-analysis-tools>
          {([
            { tab: 'map' as const, label: positionMapLabel[language], icon: Map },
            { tab: 'games' as const, label: words.games, icon: FolderOpen },
            { tab: 'position' as const, label: words.editor, icon: Pencil },
          ]).map(({ tab, label, icon: Icon }) => (
            <button key={tab} type="button" aria-haspopup="dialog" onClick={() => openMobileTool(tab)}
              className="min-w-0 min-h-11 flex items-center justify-center gap-1 rounded-lg border border-amber-200/20 bg-[#181c1b] px-1.5 text-xs font-semibold text-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200">
              <Icon size={15} aria-hidden="true" className="shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          ))}
        </nav>
      )}
            {/* Mobile analysis panel above the board */}
      {mode !== 'review' && !isLiveMultiplayer && !showPracticeOnly && (
        <section data-postgame-mobile-analysis={isMultiplayer ? "" : undefined} className="md:hidden mx-1 mt-1 mb-1 overflow-hidden rounded-xl border border-white/[0.08] bg-[#111310]/95 ring-1 ring-cyan-400/10 shrink-0 shadow-[0_10px_24px_-18px_rgba(0,206,209,0.45)]">
          <div className="min-h-14 grid grid-cols-[max-content_minmax(0,1fr)_max-content] items-center gap-1 px-1.5 py-1.5 border-b border-white/[0.08] bg-gradient-to-r from-cyan-950/30 via-black/25 to-black/40">
            <div className="flex min-w-0 shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => setActiveTab('analysis')}
                className={cx(
                  "min-h-11 px-1.5 rounded-lg text-[0.6875rem] font-black tracking-[0.04em] whitespace-nowrap transition-colors duration-150",
                  activeTab === 'analysis'
                    ? "bg-cyan-500/15 text-cyan-100 ring-1 ring-cyan-400/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                    : "bg-white/[0.03] text-neutral-400 ring-1 ring-white/[0.06]"
                )}
              >
                {t('game.tabs.analysis')}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('moves')}
                className={cx(
                  "min-h-11 px-1.5 rounded-lg text-[0.6875rem] font-black tracking-[0.04em] whitespace-nowrap transition-colors duration-150",
                  activeTab === 'moves'
                    ? "bg-cyan-500/15 text-cyan-100 ring-1 ring-cyan-400/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                    : "bg-white/[0.03] text-neutral-400 ring-1 ring-white/[0.06]"
                )}
              >
                {t('game.tabs.moves')}
              </button>
            </div>
            <div className="postgame-stockfish-name min-h-11 min-w-0 justify-self-end flex items-center rounded-lg px-2 text-[0.875rem] font-bold text-cyan-100 bg-cyan-500/15 ring-1 ring-cyan-400/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] whitespace-nowrap">
              <span>Stockfish 19</span>
            </div>
          </div>

          {/* Keep the mobile analysis header height stable while stepping through moves;
              the move navigation below the board already provides return to latest. */}

          {activeTab === 'analysis' ? (
            <div className="px-2 py-1.5 space-y-1">
              {Array.from({ length: 2 }, (_, index) => {
                const line = analysisData?.lines?.[index];
                const score = line
                  ? (line.mate != null
                      ? (line.mate < 0 ? `-M${Math.abs(line.mate)}` : `M${line.mate}`)
                      : (line.evaluation > 0 ? `+${line.evaluation.toFixed(2)}` : line.evaluation.toFixed(2)))
                  : index === 0 && engineResult
                    ? (engineResult.mate != null
                        ? (engineResult.mate < 0 ? `-M${Math.abs(engineResult.mate)}` : `M${engineResult.mate}`)
                        : (engineResult.evaluation > 0 ? `+${engineResult.evaluation.toFixed(2)}` : engineResult.evaluation.toFixed(2)))
                    : '—';

                const moves = line?.moves?.length
                  ? line.moves.slice(0, 10).join(' ')
                  : index === 0 && analysisData?.continuation?.length
                    ? [analysisData.bestMove, ...analysisData.continuation.slice(0, 8)].filter(Boolean).join(' ')
                    : (isAnalysing ? t('game.analysis.analyzing_position') : '—');

                return (
                  <div key={index} aria-label={t('game.analysis.engineLine').replace('{line}', String(index + 1))} className="min-h-10 grid grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-2 border-b border-white/[0.06] last:border-b-0">
                    <div className={cx(
                      "postgame-engine-score h-8 rounded-lg flex items-center justify-center font-mono text-[0.82rem] font-black border",
                      score.startsWith('+')
                        ? "bg-white text-black border-white"
                        : score.startsWith('-')
                          ? "bg-black text-white border-white/15"
                          : "bg-neutral-800 text-neutral-200 border-neutral-700"
                    )}>
                      {score}
                    </div>
                    <div tabIndex={0} aria-label={t('game.analysis.engineLineMoves').replace('{line}', String(index + 1))} className="postgame-engine-moves min-w-0 whitespace-nowrap overflow-x-auto overscroll-x-contain touch-pan-x py-2 text-[0.8125rem] leading-5 font-semibold text-neutral-100 tracking-tight">
                      <Notation text={moves} />
                    </div>
                  </div>
                );
              })}
              {engineFailed && (
                <div className="px-1 py-1 text-[0.62rem] font-bold text-red-300">
                  {t('game.analysis.unavailable')}
                </div>
              )}
            </div>
          ) : (
            <div className="h-28 min-h-0 shrink-0 overflow-y-auto overscroll-contain touch-pan-y bg-black/[0.08]">
              {movePairs.length === 0 ? (
                <div className="flex min-h-16 items-center justify-center px-3 text-[0.62rem] font-bold tracking-widest text-neutral-600">
                  {t('game.analysis.nomoves')}
                </div>
              ) : (
                <table className="w-full border-collapse text-left">
                  <tbody className="divide-y divide-white/[0.04]">
                    {movePairs.map((move, i) => {
                      const whitePositionIndex = move.wIndex;
                      const blackPositionIndex = move.bIndex;
                      return (
                        <tr key={i} className="text-[0.7rem] font-bold text-neutral-300">
                          <td className="w-8 px-2 py-1.5 text-center font-mono text-neutral-600">{move.n}.</td>
                          <td
                            className="px-2 py-1.5"
                            onClick={() => {
                              if (move.w && whitePositionIndex < positionHistory.length) setViewMoveIndex(whitePositionIndex);
                            }}
                          >
                            <Notation text={move.w || '…'} />
                          </td>
                          <td
                            className="px-2 py-1.5"
                            onClick={() => {
                              if (move.b && blackPositionIndex < positionHistory.length) setViewMoveIndex(blackPositionIndex);
                            }}
                          >
                            {move.b && <Notation text={move.b} side="b" />}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </section>
      )}


      {/* Native modal preserves touch-size board and traps focus while tools are open. */}
      {mode === 'review' && mobileTool && (
        <dialog ref={mobileToolDialogRef}
          aria-label={mobileTool === 'map' ? positionMapLabel[language] : mobileTool === 'games' ? words.games : words.editor}
          onClose={() => { setMobileTool(null); setEditingPosition(false); }}
          className="mobile-analysis-tool-dialog w-[calc(100%-1rem)] max-w-[42rem] h-[calc(100dvh-1rem)] max-h-[calc(100dvh-1rem)] overflow-hidden rounded-2xl border border-amber-200/25 bg-[#121716] p-0 text-white shadow-2xl backdrop:bg-black/85"
          data-mobile-analysis-dialog>
          <div className="flex h-full min-h-0 flex-col">
            <header className="flex min-h-14 shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4">
              <h2 className="min-w-0 truncate text-base font-semibold text-amber-100">
                {mobileTool === 'map' ? positionMapLabel[language] : mobileTool === 'games' ? words.games : words.editor}
              </h2>
              {mobileTool === 'position' && editingPosition && <div data-mobile-editor-header-actions className="ml-auto flex shrink-0 gap-1">
                <button type="button" data-mobile-editor-action="undo" aria-label={words.undo} title={words.undo}
                  disabled={positionDraftUndo.length === 0} onClick={undoPositionDraft}>
                  <Undo2 size={18} aria-hidden="true"/>
                </button>
                <button type="button" data-mobile-editor-action="start" aria-label={words.start} title={words.start}
                  onClick={() => resetPositionDraft(DEFAULT_POSITION)}>
                  <RotateCcw size={17} aria-hidden="true"/>
                </button>
              </div>}
              <button type="button" onClick={() => mobileToolDialogRef.current?.close()}
                aria-label={mobileAnalysisCopy[language].close} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200">
                <X size={20} aria-hidden="true"/>
              </button>
            </header>
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <Suspense fallback={<p role="status" className="p-4 text-xs text-neutral-400">{words.loading}</p>}>
                {mobileTool === 'games' && (
                  <SavedGamesPanel key={user?.id || 'guest'} userId={user?.id} language={language} words={words}
                    onLoad={loadWorkspaceAnalysis}/>
                )}
                {mobileTool === 'map' && (
                  <PositionMap key={displayedGame.fen()} fen={displayedGame.fen()}
                    result={currentEngineResult} language={language} failed={engineFailed}
                    onHighlight={handleMobileMapHighlight}/>
                )}
                {mobileTool === 'position' && (
                  <PositionTools currentFen={displayedGame.fen()} words={words}
                    mobile
                    board={editingPosition && <div className="mobile-position-board" data-mobile-position-editor>
                      <Suspense fallback={<p role="status" className="p-3 text-center text-xs">{words.loading}</p>}>
                        <EditorBoard draft={positionDraftValue} selected={editorSelectedPiece} words={words}
                          onPlace={placePositionPiece} onMove={movePositionPiece} mobile/>
                      </Suspense>
                    </div>}
                    onLoad={loadWorkspaceAnalysis}
                    onCancel={() => { setMobileTool(null); setEditingPosition(false); }}
                    draft={positionDraftValue} selected={editorSelectedPiece}
                    onSelected={setEditorSelectedPiece} onDraft={updatePositionDraft}
                    onClear={clearPositionDraft} onUndo={undoPositionDraft}
                    canUndo={positionDraftUndo.length > 0} onReset={resetPositionDraft}
                    onEditingChange={setEditingPosition}/>
                )}
              </Suspense>
            </div>
          </div>
        </dialog>
      )}

      {/* Mobile Analysis Drawer Header */}
      <div className={cx("flex flex-col items-center justify-start lg:justify-between relative min-h-0 group w-full py-0 lg:flex-1", isMultiplayer && "live-game-board-column", !isMultiplayer && "lg:min-w-0 lg:-translate-y-4", mode === 'review' ? "desktop-analysis-board-column" : "animate-scale-up")}>

        <div className={cx("live-game-board-stack w-full lg:max-w-[70vh] xl:max-w-[82vh] flex flex-col justify-start lg:justify-center gap-0 md:gap-2 lg:gap-1 relative mx-auto min-h-0 lg:h-full", !isMultiplayer && "lg:!max-w-[74vh] xl:!max-w-[94vh]", mode === 'review' && "desktop-analysis-board-stack")}>

          {mode === 'review' && (
            <header className="desktop-analysis-hero hidden lg:flex shrink-0 min-w-0 items-center justify-between gap-3 px-2" aria-label={words.analysis}>
              <div className="min-w-0">
                <h1 className="truncate text-[1.125rem] font-semibold text-[#f3e6c4]" title={loadedGameTitle || words.analysis}>{loadedGameTitle || words.analysis}</h1>
                <p className="truncate text-xs text-[#aaa395]">{loadedGameDetails ? [loadedGameDetails.white, loadedGameDetails.black, loadedGameDetails.timeControl].filter(Boolean).join(" · ") : "Stockfish 19"}</p>
              </div>
              <span className="shrink-0 rounded-md border border-[#c9a665]/50 px-2 py-1 text-[11px] font-semibold text-[#e7c37b]">ChessAZ</span>
            </header>
          )}

          {/* Player names are shown only for loaded games, never as generic colour labels. */}
          {mode === 'review' && hasReviewPlayers && (
            <div className="desktop-analysis-player-top hidden lg:flex h-7 shrink-0 items-center justify-between gap-3 px-1.5 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <span aria-hidden="true" className={cx("h-3 w-3 shrink-0 rounded-full border border-neutral-500", desktopReviewOrientation === 'w' ? "bg-neutral-950" : "bg-[#f5f2e8]")} />
                <span className="min-w-0 truncate font-semibold text-neutral-200" title={displayPlayerName(desktopReviewOrientation === 'w' ? loadedGameDetails?.black || words.black : loadedGameDetails?.white || words.white)}>
                  {displayPlayerName(desktopReviewOrientation === 'w' ? loadedGameDetails?.black || words.black : loadedGameDetails?.white || words.white)}
                </span>
              </div>
              {loadedGameDetails?.timeControl && (
                <span className="flex shrink-0 items-center gap-1 font-mono text-[11px] tracking-wide text-neutral-500" title={loadedGameDetails.timeControl}>
                  <Clock size={12} aria-hidden="true" />
                  {loadedGameDetails.timeControl}
                </span>
              )}
            </div>
          )}

          <div className={cx(
            "flex justify-between items-center px-3 py-1 bg-black/40 rounded-xl border border-white/5 shadow-2xl backdrop-blur-xl ring-1 ring-white/5 shrink-0 z-10",
            !isMultiplayer && "hidden md:flex",
            mode === 'review' && "lg:hidden"
          )} data-live-game-player={isMultiplayer ? "opponent" : undefined}>
            <div className="flex min-w-0 flex-1 items-center gap-2.5 pr-2">
              <div className="relative w-8 h-8 bg-neutral-900 rounded-lg border border-white/10 ring-1 ring-black flex items-center justify-center">
                <div className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-emerald-500 rounded-full border-[2px] border-[#161512] animate-pulse" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate font-black text-white text-xs tracking-tight italic">{isMultiplayer ? opponentName : displayPlayerName(playerColor === 'w' ? loadedGameDetails?.black : loadedGameDetails?.white, words.guest)}</span>
                </div>
                <div className="text-[0.55rem] text-neutral-500 font-bold uppercase tracking-[0.2em] mt-0.5 opacity-60 leading-none">{t('profile.unrated')}</div>
              </div>
            </div>
            <div className="bg-[#1a1a1a] px-3 py-1 rounded-lg border-b-[2px] border-neutral-800 font-mono text-lg font-black text-neutral-400 shadow-xl flex items-center justify-center min-w-[75px] ring-1 ring-white/5">
              {isMultiplayer ? displayClock(playerColor === 'w' ? 'black' : 'white') : '--:--'}
            </div>
          </div>

          <div className={cx("relative flex gap-0 md:gap-6 w-full justify-center group/board items-center py-0 md:py-1 lg:h-full lg:min-h-0 lg:flex-1", isMultiplayer && "live-game-board-row", mode === 'review' && "desktop-analysis-board-row")}>

            {/* Evaluation stays outside the online board geometry. */}
            <div aria-hidden={!analysisActive} className={cx(
              "hidden md:block self-stretch rounded-2xl overflow-hidden py-1",
              mode !== 'review' && "transition-all duration-1000 ease-in-out",
              analysisActive ? "w-6 md:w-8 opacity-100 translate-x-0" : "w-0 opacity-0 overflow-hidden -translate-x-8 pointer-events-none",
              isMultiplayer && "live-game-evaluation",
              mode === 'review' && "desktop-analysis-evaluation"
            )}>
              <EvaluationBar
                score={engineResult?.evaluation || 0.0}
                isMate={!!engineResult?.mate}
                mateIn={engineResult?.mate}
                flipped={mode === 'review' && isDesktop && desktopReviewOrientation === 'b'}
                className="h-full rounded-xl ring-1 ring-white/10"
              />
            </div>

            <div ref={analysisBoardRef} tabIndex={compactPractice && showPracticeOnly ? -1 : undefined} className={cx(
              isMultiplayer && "live-game-board-frame",
              mode === 'review' && "desktop-analysis-board-frame",
              "max-w-none shrink min-w-0 aspect-square relative rounded-none md:rounded-[1.5rem] overflow-hidden shadow-2xl md:shadow-[0_45px_100px_-20px_rgba(0,0,0,1)] border-b-[2px] md:border-b-[8px] border-black/60 ring-0 md:ring-1 ring-white/5 mx-auto sm:max-w-[560px] lg:max-w-none lg:flex-1 lg:max-h-full",
              isMultiplayer
                ? "w-[min(96vw,56dvh)] md:w-full"
                : "w-[min(100%,calc(100dvh-18rem-env(safe-area-inset-bottom,0px)))] max-md:!aspect-[50/51] border-b-0 md:w-full md:border-b-[8px] lg:!w-full lg:!max-w-[min(630px,calc(100dvh-120px))] lg:!flex-[0_1_auto]",
              mode !== 'review' && "transition-[width] duration-300"
            )}>
              <div className={cx("absolute inset-0 bg-gradient-to-br from-white/[0.03] to-transparent pointer-events-none z-10", mode === 'review' && "lg:hidden")} />
              
              {gameOverMessage ? (
                <GameResultDialog key={`${roomId}:${gameOverMessage}`} message={gameOverMessage} onDismiss={dismissResult} onNewGame={() => navigate('/play')} />
              ) : disconnectNotice ? (
                <div className="absolute top-2 left-1/2 -translate-x-1/2 z-50 bg-amber-600/90 text-white px-4 py-2 rounded-lg text-sm font-bold shadow-2xl backdrop-blur-md animate-fade-in text-center pointer-events-none">
                  {disconnectNotice}
                </div>
              ) : moveRejectMessage ? (
                <div className="absolute top-2 left-1/2 -translate-x-1/2 z-50 bg-red-500/90 text-white px-4 py-2 rounded-lg text-sm font-bold shadow-2xl backdrop-blur-md animate-fade-in text-center pointer-events-none">
                  {moveRejectMessage}
                </div>
              ) : null}

              {mode === 'review' && workspaceTab === 'position' && editingPosition ? (
                <Suspense fallback={null}>
                  <EditorBoard draft={positionDraftValue} selected={editorSelectedPiece} words={words} onPlace={placePositionPiece} onMove={movePositionPiece} />
                </Suspense>
              ) : <ChessBoard
                className={isMultiplayer ? 'live-game-chessboard' : `p-0 border-0 rounded-none md:p-3 md:border-[6px] md:rounded-lg max-md:[&_[draggable]_img]:scale-110 max-md:[&_.aspect-square]:!aspect-[50/51] ${mode === 'review' ? 'desktop-analysis-main-board transition-none duration-0' : ''}`}
                externalCoordinates={isMultiplayer}
                externalCoordinatesOnDesktop={mode === 'review'}
                highlightedSquares={drillItem && activeDrill?.status === 'revealed'
                  ? [drillItem.bestMove.slice(0, 2) as Square, drillItem.bestMove.slice(2, 4) as Square]
                  : mode === 'review' && workspaceTab === 'map' && planHighlight?.fen === displayedGame.fen() ? planHighlight.squares : undefined}
                overrideBoardTheme={boardTheme}
                confirmMovesMobile={mode === 'live' && !isPostGameAnalysis && confirmMobileMoves}
                game={drillGame || computerGame || displayedGame}
                onMove={drillGame ? attemptPracticeDrill : handleGameMove}
                beforeMove={liveMoveGuard ? () => checkLiveMove() === true : undefined}
                onReadOnlyTap={liveMoveGuard ? checkLiveMove : undefined}
                preserveSelectionOnRefusal={liveMoveGuard}
                orientation={computerBranch ? computerSide : mode === 'review' ? (isDesktop ? desktopOrientation : mobileOrientation) : playerColor}
                readOnly={drillGame ? drillReadOnly : computerBranch
                  ? (computerGame?.turn() !== computerSide || computerError || (practiceV2 && (practiceThinking || !!practiceFinishedLine)))
                  : !isPostGameAnalysis && ((mode !== 'review' && !!gameOverMessage)
                    || (!(liveMoveGuard && viewMoveIndex !== -1)
                      && ((mode !== 'review' && viewMoveIndex !== -1) || (isMultiplayer && playerColor !== game.turn()))))}
              />}
            </div>
          </div>

          {liveMoveGuard && liveMoveNotice && (
            <div role="status" data-live-move-guard={liveMoveNotice}
              className="pointer-events-none shrink-0 px-3 py-1 text-center text-xs text-amber-100">
              {t(`game.liveMove.${liveMoveNotice}`)}
            </div>
          )}

          <div className={cx(
            "flex justify-between items-center px-3 py-1 bg-black/40 rounded-xl border border-white/5 shadow-2xl backdrop-blur-xl ring-1 ring-white/5 shrink-0 z-10",
            !isMultiplayer && "hidden md:flex",
            mode === 'review' && "lg:hidden"
          )} data-live-game-player={isMultiplayer ? "self" : undefined}>
            <div className="flex min-w-0 flex-1 items-center gap-2.5 pr-2">
              <div className="relative group/avatar">
                <div className="w-8 h-8 bg-neutral-900 rounded-lg flex items-center justify-center overflow-hidden shadow-2xl border border-chess-gold/30 ring-1 ring-black group-hover/avatar:ring-chess-gold transition-all duration-500">
                  {playerFlag ? (
                    <span className="text-sm" aria-label={profile?.countryCode}>
                      {playerFlag}
                    </span>
                  ) : (
                    <span
                      className="text-sm text-neutral-500"
                      aria-label={t('profile.countryNotSet')}
                    >
                      ●
                    </span>
                  )}
                </div>
                <div className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-emerald-500 rounded-full border-[2px] border-[#161512] shadow-xl animate-pulse" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate font-black text-white text-xs tracking-tight italic">{isMultiplayer ? selfName : displayPlayerName(playerColor === 'w' ? loadedGameDetails?.white : loadedGameDetails?.black, selfName)}</span>
                  {profile?.role && <span className="bg-chess-gold/20 text-chess-gold text-[0.45rem] px-1 py-0.5 rounded font-black uppercase ring-1 ring-chess-gold/40 shadow-[0_0_20px_rgba(223,176,98,0.35)] border border-chess-gold/20 tracking-widest">{profile.role.toLowerCase() === 'player' ? t('profile.role.player') : profile.role}</span>}
                </div>
              </div>
            </div>
            <div className="bg-neutral-950 px-3 py-1 rounded-lg border-b-[2px] border-chess-active font-mono text-lg font-black text-white shadow-[0_15px_50px_-5px_rgba(0,206,209,0.5)] ring-1 ring-chess-active/40 flex items-center justify-center min-w-[75px] transition-all hover:translate-y-[-1px] active:translate-y-[1px]">
              {isMultiplayer ? displayClock(playerColor === 'w' ? 'white' : 'black') : '--:--'}
            </div>
          </div>

          {mode === 'review' && hasReviewPlayers && (
            <div className="desktop-analysis-review-player-bottom hidden lg:flex h-7 shrink-0 items-center gap-2 px-1.5 text-xs">
              <span aria-hidden="true" className={cx("h-3 w-3 shrink-0 rounded-full border border-neutral-400", desktopReviewOrientation === 'w' ? "bg-[#f5f2e8]" : "bg-neutral-950")} />
              <span className="min-w-0 truncate font-semibold text-neutral-200" title={displayPlayerName(desktopReviewOrientation === 'w' ? loadedGameDetails?.white || words.white : loadedGameDetails?.black || words.black)}>
                {displayPlayerName(desktopReviewOrientation === 'w' ? loadedGameDetails?.white || words.white : loadedGameDetails?.black || words.black)}
              </span>
            </div>
          )}

        </div>
      </div>

      {/* Mobile review navigation stays visible in both Analysis and Moves. */}
      {!isMultiplayer && !showPracticeOnly && (
        <nav aria-label="Move navigation" data-mobile-move-navigation className={cx("md:hidden grid gap-2 mx-2 mt-1 mb-1 p-1 shrink-0 rounded-2xl border border-white/[0.06] bg-black/20", mode === 'review' ? "grid-cols-5" : "grid-cols-4")}>
          <button
            type="button"
            aria-label="First position"
            title="First position"
            className={mobileReviewControlClass}
            disabled={!hasHistory || viewMoveIndex === 0}
            onClick={() => setViewMoveIndex(0)}
          >
            <Rewind size={22} />
          </button>
          <button
            type="button"
            aria-label="Previous move"
            title="Previous move"
            className={mobileReviewControlClass}
            disabled={!hasHistory || viewMoveIndex === 0}
            onClick={() => {
              const currentIndex = viewMoveIndex === -1 ? positionHistory.length - 1 : viewMoveIndex;
              setViewMoveIndex(Math.max(0, currentIndex - 1));
            }}
          >
            <ChevronLeft size={24} />
          </button>
          <button
            type="button"
            aria-label="Next move"
            title="Next move"
            className={mobileReviewControlClass}
            disabled={!hasHistory || viewMoveIndex === -1 || viewMoveIndex >= positionHistory.length - 1}
            onClick={() => setViewMoveIndex(viewMoveIndex >= positionHistory.length - 2 ? -1 : viewMoveIndex + 1)}
          >
            <ChevronRight size={24} />
          </button>
          <button
            type="button"
            aria-label="Last position"
            title="Last position"
            className={mobileReviewControlClass}
            disabled={!hasHistory || viewMoveIndex === -1 || viewMoveIndex >= positionHistory.length - 1}
            onClick={() => setViewMoveIndex(-1)}
          >
            <FastForward size={22} />
          </button>
          {mode === 'review' && <button type="button" data-mobile-board-flip
            aria-label={mobileAnalysisCopy[language].flip} title={mobileAnalysisCopy[language].flip}
            aria-pressed={mobileOrientation === 'b'} className={mobileReviewControlClass}
            onClick={() => setMobileOrientation(previous => previous === 'w' ? 'b' : 'w')}>
            <ArrowUpDown size={20} aria-hidden="true"/>
          </button>}
        </nav>
      )}
      {compactPractice && !showPracticeOnly && (
        <button type="button" ref={practiceLauncherRef} className="computer-v2-launcher md:hidden"
          data-computer-v2-launcher aria-expanded={practiceSetupOpen} aria-controls="mobile-computer-practice"
          aria-labelledby="mobile-practice-launcher-title"
          onClick={togglePracticeSetup}>
          <span className="computer-v2-launcher-tile" aria-hidden="true"><Cpu size={16} /></span>
          <span id="mobile-practice-launcher-title">{computerPlayCopy[language].launcher}</span>
          <ChevronRight className="computer-v2-launcher-chevron" size={16} aria-hidden="true" />
        </button>
      )}
      {multiversePanel && !isWideDesktop && <div data-postgame-multiverse-mobile={mode !== 'review' ? "" : undefined}
        id={compactPractice ? 'mobile-computer-practice' : undefined}
        ref={compactPractice ? practiceSetupRef : undefined} tabIndex={compactPractice ? -1 : undefined}
        hidden={compactPractice && !practiceSetupOpen && !showPracticeOnly}
        className={cx("lg:hidden mx-2 mb-2 shrink-0", mode !== 'review' && "order-4")}>
        {multiversePanel}
      </div>}

      {/* Professional Sidebar Sidebar Tabs */}
      <div className={cx("w-full lg:w-[440px] xl:w-[470px] lg:-left-10 lg:-top-[15px] shrink-0 flex flex-col bg-transparent md:bg-[#121212]/80 md:backdrop-blur-[60px] rounded-none md:rounded-[1.5rem] lg:rounded-[2rem] border-0 md:border-[2px] border-transparent shadow-none md:shadow-[0_20px_50px_-10px_rgba(0,0,0,0.8)] min-h-0 md:min-h-[400px] lg:h-[calc(82vh+30px)] lg:min-h-[630px] lg:max-h-[810px] relative overflow-hidden border-b-0 md:border-b-[4px] border-b-black/40 panel-glow-cycle mx-2 md:mx-0 max-md:flex-1 max-md:shrink max-md:mx-0", !isMultiplayer && "lg:left-0 lg:!w-[35%] xl:!w-[35%] lg:!max-w-[440px] xl:bg-[linear-gradient(155deg,#121715_0%,#101311_55%,#0C100E_100%)] xl:min-h-0 xl:max-h-none xl:h-[var(--analysis-board-height)]", mode === 'review' ? "desktop-analysis-panel" : "animate-fade-in-right transition-all")} style={!isMultiplayer && analysisBoardHeight !== null ? { "--analysis-board-height": `${analysisBoardHeight}px` } as CSSProperties : undefined}>

        {mode === 'review' && <h2 className="desktop-analysis-panel-title hidden lg:flex">
          <span>{words.analysis}</span>
        </h2>}
        {/* Premium Segmented Control Tab Navigation */}
        <nav className="hidden p-0.5 bg-black/40 border-b border-white/[0.03] relative z-20 shrink-0">
          <div className="flex bg-neutral-900/80 p-1 rounded-xl gap-0.5 relative overflow-hidden ring-1 ring-white/5">
            <div
              className={cx(
                "absolute top-1 bottom-1 bg-white/10 rounded-lg transition-all duration-500 ease-in-out shadow-lg ring-1 ring-white/10",
                activeTab === 'moves' ? "left-1 w-[calc(50%-2px)]" :
                  "left-[calc(50%+2px)] w-[calc(50%-4px)]"
              )}
            />
            {tabs.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={cx(
                  "flex-1 py-1 px-1 rounded-lg text-[0.45rem] font-bold uppercase tracking-[0.1em] transition-all duration-300 flex flex-col items-center gap-0.5 relative z-10",
                  activeTab === tab.id ? "text-white scale-105 drop-shadow-md" : "text-neutral-600 hover:text-neutral-400 opacity-60 hover:opacity-100"
                )}
              >
                <tab.icon size={12} className={cx("transition-transform group-hover:scale-110", activeTab === tab.id ? "text-chess-active" : "text-neutral-700")} />
                <span className={cx("truncate w-full text-center scale-90 leading-tight font-black", activeTab === tab.id ? "text-glow-cycle opacity-100" : "opacity-80")}>{tab.label}</span>
              </button>
            ))}
          </div>
        </nav>

        {mode === 'review' && (
          <>
            <nav ref={workspaceTabsRef} aria-label={words.analysis} className="desktop-analysis-workspace-tabs hidden lg:flex shrink-0 items-center gap-1 border-b border-white/[0.06] bg-black/15 p-2">
              {([...(['analysis', 'map', 'games'] as const), ...(multiverseReview ? (['multiverse'] as const) : [])]).map(tab => (
                <button key={tab} type="button" data-analysis-tab={tab} aria-pressed={workspaceTab === tab} onClick={() => {
                  setTreeOpen(false);
                  if (activeDrill && tab !== 'multiverse') setPracticeDrill(null);
                  setEditingPosition(false);
                  setPlanHighlight(null);
                  // A transition keeps the open section on screen instead of flashing the loading line.
                  startTransition(() => {
                    if (tab === 'map') openPositionMap();
                    else setWorkspaceTab(tab);
                  });
                }} className={cx("min-h-9 min-w-0 flex-1 rounded-xl px-2 text-xs font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-200", workspaceTab === tab ? "border border-amber-200/20 bg-gradient-to-br from-amber-200/10 via-[#1c1c18] to-teal-900/15 text-amber-100" : "border border-transparent text-neutral-500 hover:bg-white/5 hover:text-neutral-200")}>
                  {tab === 'map' ? positionMapLabel[language] : tab === 'multiverse' ? mw.tab : words[tab]}
                </button>
              ))}
            </nav>
            {canExplore && isDesktop && workspaceTab === 'analysis' && (
              <div ref={treeEntryRef} className="desktop-analysis-tree-entry shrink-0">
                <button type="button" aria-expanded={showTree} aria-controls="analysis-opening-tree"
                  className="flex items-center justify-center gap-1.5 w-full min-h-8 rounded-b-xl border px-1 text-xs font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
                  onClick={() => setTreeOpen(!showTree)}>
                  <BookOpen size={14} aria-hidden="true" />
                  <span>{openingTitles[language]}</span>
                  <ChevronRight className={cx('transition-transform', showTree && 'rotate-90')} size={13} aria-hidden="true" />
                </button>
              </div>
            )}
            <Suspense fallback={<p role="status" className="hidden lg:block p-4 text-xs text-neutral-400">{words.loading}</p>}>
            {workspaceTab === 'multiverse' && multiversePanel && isWideDesktop && <div className="hidden lg:block min-h-0 flex-1 overflow-y-auto custom-scrollbar p-2">{multiversePanel}</div>}
            {workspaceTab === 'games'  && <div className="hidden lg:flex min-h-0 flex-1 flex-col"><SavedGamesPanel key={user?.id || 'guest'} userId={user?.id} language={language} words={words} onLoad={loadWorkspaceAnalysis} /></div>}
            {workspaceTab === 'map' && <div className="hidden lg:flex min-h-0 flex-1 flex-col">
              <PositionMapVariations key={mapSnapshot?.fen || displayedGame.fen()} fen={mapSnapshot?.fen || displayedGame.fen()} result={mapSnapshot?.result || null} language={language} failed={engineFailed}
                refreshAction={mapSnapshot?.frozen && <button type="button" className="w-full mt-3 rounded-lg border border-amber-200/20 px-3 py-2 text-xs font-semibold text-amber-100 hover:bg-white/5" onClick={() => {
                  setMapSnapshot({ ...createPositionMapSnapshot(displayedGame.fen(), moveHistory, viewMoveIndex), result: currentEngineResult });
                }}>{({ru:'Новые варианты текущей позиции',en:'New lines for current position',de:'Neue Varianten der aktuellen Stellung',az:'Cari mövqe üçün yeni variantlar',tr:'Geçerli konum için yeni varyantlar',ua:'Нові варіанти поточної позиції'} as const)[language]}</button>}
                onSelectLine={(moves) => { if (!mapSnapshot) return; try {
                  const { analysis, snapshot } = selectPositionMapVariation(mapSnapshot, mapSnapshot.result, moves, positionHistory[0]);
                  loadWorkspaceAnalysis(analysis);
                  setMapSnapshot(snapshot);
                } catch { /* Reject stale or illegal engine lines. */ } }} /></div>}
            {workspaceTab === 'position' && <div className="hidden lg:flex min-h-0 flex-1 flex-col"><PositionTools currentFen={displayedGame.fen()} words={words} onLoad={loadWorkspaceAnalysis} onCancel={() => { setEditingPosition(false); setWorkspaceTab(tabBeforeEditor.current); }}
              draft={positionDraftValue} selected={editorSelectedPiece} onSelected={setEditorSelectedPiece}
              onDraft={updatePositionDraft} onClear={clearPositionDraft} onUndo={undoPositionDraft}
              canUndo={positionDraftUndo.length > 0} onReset={resetPositionDraft} onEditingChange={setEditingPosition} /></div>}
            </Suspense>
          </>
        )}
        {canExplore && isDesktop && (!isWideDesktop || workspaceTab === 'analysis') &&
          <div className={cx('mx-2 flex min-h-0 flex-col', showTree ? 'flex-1' : 'shrink-0')}>{treeSection}</div>}
        <div className={cx("hidden md:flex flex-1 min-h-0 flex-col overflow-hidden bg-black/[0.05]", showTree && "!hidden", !isMultiplayer && "xl:bg-white/[0.015]", mode === 'review' && workspaceTab !== 'analysis' && "lg:hidden", showPracticeOnly && "!hidden")}>
          {mode === 'review' && loadedGameTitle && <p role="status" className="hidden lg:block truncate px-4 pt-2 text-[11px] text-amber-100/60" title={loadedGameTitle}>{loadedGameTitle}</p>}


          <div className={cx("shrink-0 flex flex-col border-b border-white/[0.06]", mode === "review" && "desktop-analysis-stockfish")}>
            {!isLiveMultiplayer && (
              <AnalysisPanel
                score={currentEngineResult?.evaluation || 0.0}
                bestMove={currentEngineResult ? analysisData?.bestMove : undefined}
                depth={currentEngineResult?.depth || 0}
                mate={currentEngineResult?.mate}
                loading={isAnalysing || mode === 'review' && !currentEngineResult && !engineFailed}
                candidates={currentEngineResult && analysisData?.continuation?.length ? [analysisData.continuation] : undefined}
                lines={currentEngineResult?.analyzedFen === displayedGame.fen() ? analysisData?.lines : undefined}
                reviewLayout={mode === 'review'}
                stableLines={isMultiplayer}
                error={engineFailed}
              />
            )}
          </div>
          {mode !== 'review' && multiversePanel && isWideDesktop && <div data-postgame-multiverse="" className="shrink-0 max-h-[50%] overflow-y-auto custom-scrollbar p-2 border-b border-white/[0.06]">{multiversePanel}</div>}

          <div className={cx("flex-1 min-h-0 flex flex-col overflow-hidden bg-black/[0.1]", !isMultiplayer && "xl:bg-black/[0.025]")}>
            <div className="desktop-analysis-move-scroll flex-1 min-h-0 overflow-y-auto custom-scrollbar">
              <table className="desktop-analysis-move-table w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-neutral-950/95 backdrop-blur-3xl z-20 border-b border-white/[0.03]">
                    <tr className="text-[0.6rem] font-black text-neutral-600 uppercase tracking-[0.2em]">
                      <th className="py-1.5 px-3 text-center w-12 border-r border-white/[0.03]">#</th>
                      <th className="py-1.5 px-4">{t('game.white')}</th>
                      <th className="py-1.5 px-4">{t('game.black')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.03]">
                    {movePairs.map((move, i) => {
                      const whitePositionIndex = move.wIndex;
                      const blackPositionIndex = move.bIndex;

                      return (
                        <tr key={i} className="hover:bg-white/[0.04] transition-all group text-xs font-black relative group/row">
                          <td className="py-1.5 px-2 text-neutral-600 bg-black/30 text-center border-r border-white/[0.03] text-[0.7rem] font-mono tracking-tighter italic">{move.n}.</td>
                          <td 
                            className={cx("py-1.5 px-4 relative cursor-pointer", move.w && viewMoveIndex === whitePositionIndex && "bg-white/5")}
                            onClick={() => {
                              if (move.w && whitePositionIndex < positionHistory.length) {
                                setViewMoveIndex(whitePositionIndex);
                              }
                            }}
                          >
                            <div className="flex justify-between items-center group-hover/row:text-chess-gold transition-colors">
                              <span className="text-neutral-300 group-hover/row:scale-105 transition-transform origin-left"><Notation text={move.w} /></span>
                              
                            </div>
                          </td>
                          <td 
                            className={cx("py-1.5 px-4 relative", move.b ? "cursor-pointer" : "", move.b && viewMoveIndex === blackPositionIndex && "bg-white/5")}
                            onClick={() => {
                              if (move.b && blackPositionIndex < positionHistory.length) {
                                setViewMoveIndex(blackPositionIndex);
                              }
                            }}
                          >
                            <div className="flex justify-between items-center group-hover/row:text-chess-active transition-colors">
                              <span className="text-neutral-300 group-hover/row:scale-105 transition-transform origin-left">{move.b && <Notation text={move.b} side="b" />}</span>
                              
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {desktopAnalysisTransport}

            </div>

        </div>



        {viewMoveIndex !== -1 && isLiveMultiplayer && (
          <div className="md:hidden text-center text-chess-gold text-[0.58rem] font-bold animate-pulse mt-0.5 -mb-0.5 leading-none">
            {t('game.navigation.replayHint')}
          </div>
        )}
        {/* Mobile Move Controls Row */}
        <div data-live-game-navigation className={cx(
          "md:hidden items-center justify-between gap-1.5 py-1 px-1 mx-2 shrink-0 mt-0 mb-1 z-10",
          isMultiplayer ? "flex" : "hidden"
        )}>
          <button type="button" aria-label={t('game.navigation.first')}
            onClick={() => { if (hasHistory) setViewMoveIndex(0); }} 
            disabled={!hasHistory} 
            className="flex-1 flex justify-center text-white p-2 rounded-lg transition-all duration-200 active:scale-95 disabled:opacity-30 disabled:pointer-events-none bg-gradient-to-br from-white/5 to-white/[0.02] border border-white/10 backdrop-blur-md shadow-xl hover:from-white/10 hover:to-white/5 hover:shadow-[0_0_20px_rgba(255,255,255,0.1)] ring-1 ring-white/5 hover:ring-white/20"
          >
            <Rewind size={18} />
          </button>
          
          <button type="button" aria-label={t('game.navigation.previous')}
            onClick={() => {
              if (!hasHistory) return;
              const currentIndex = viewMoveIndex === -1 ? positionHistory.length - 1 : viewMoveIndex;
              setViewMoveIndex(Math.max(0, currentIndex - 1));
            }} 
            disabled={!hasHistory} 
            className="flex-1 flex justify-center text-white p-2 rounded-lg transition-all duration-200 active:scale-95 disabled:opacity-30 disabled:pointer-events-none bg-gradient-to-br from-white/5 to-white/[0.02] border border-white/10 backdrop-blur-md shadow-xl hover:from-white/10 hover:to-white/5 hover:shadow-[0_0_20px_rgba(255,255,255,0.1)] ring-1 ring-white/5 hover:ring-white/20"
          >
            <ChevronLeft size={20} />
          </button>
          
          <button type="button" aria-label={t('game.navigation.last')}
            onClick={() => setViewMoveIndex(-1)} 
            disabled={!hasHistory} 
            className="flex-[1.35] flex justify-center text-white hover:text-white p-2 rounded-lg transition-all duration-200 active:scale-95 disabled:opacity-30 disabled:pointer-events-none bg-gradient-to-br from-chess-active/90 to-chess-active/70 border border-chess-active/50 shadow-[0_5px_20px_rgba(0,206,209,0.4)] hover:shadow-[0_8px_25px_rgba(0,206,209,0.6)] ring-1 ring-chess-active/40"
          >
            <History size={20} className={viewMoveIndex !== -1 ? "animate-pulse" : ""} />
          </button>
          
          <button type="button" aria-label={t('game.navigation.next')}
            onClick={() => {
              if (!hasHistory) return;
              if (viewMoveIndex === -1) return;
              if (viewMoveIndex >= positionHistory.length - 2) {
                setViewMoveIndex(-1);
              } else {
                setViewMoveIndex(viewMoveIndex + 1);
              }
            }} 
            disabled={!hasHistory} 
            className="flex-1 flex justify-center text-white p-2 rounded-lg transition-all duration-200 active:scale-95 disabled:opacity-30 disabled:pointer-events-none bg-gradient-to-br from-white/5 to-white/[0.02] border border-white/10 backdrop-blur-md shadow-xl hover:from-white/10 hover:to-white/5 hover:shadow-[0_0_20px_rgba(255,255,255,0.1)] ring-1 ring-white/5 hover:ring-white/20"
          >
            <ChevronRight size={20} />
          </button>
          
          <button type="button" aria-label={t('game.navigation.last')}
            onClick={() => setViewMoveIndex(-1)} 
            disabled={!hasHistory} 
            className="flex-1 flex justify-center text-white p-2 rounded-lg transition-all duration-200 active:scale-95 disabled:opacity-30 disabled:pointer-events-none bg-gradient-to-br from-white/5 to-white/[0.02] border border-white/10 backdrop-blur-md shadow-xl hover:from-white/10 hover:to-white/5 hover:shadow-[0_0_20px_rgba(255,255,255,0.1)] ring-1 ring-white/5 hover:ring-white/20"
          >
            <FastForward size={18} />
          </button>
        </div>


        {drawOfferBy && drawOfferBy !== playerColor && !gameOverMessage && (
          <div className="p-2 mb-1 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex flex-col gap-1.5">
            <span className="font-semibold">{t('game.draw.received')}</span>
            <div className="flex gap-1.5">
              <button
                onClick={handleAcceptDraw}
                disabled={!canSendGameAction}
                className="flex-1 py-1 rounded bg-green-500/20 hover:bg-green-500/30 text-green-100 border border-green-500/40 uppercase font-bold text-[0.6rem] tracking-wide transition-colors disabled:opacity-50 disabled:pointer-events-none"
              >
                {t('game.draw.accept')}
              </button>
              <button
                onClick={handleDeclineDraw}
                disabled={!canSendGameAction}
                className="flex-1 py-1 rounded bg-white/10 hover:bg-white/20 text-white border border-white/20 uppercase font-bold text-[0.6rem] tracking-wide transition-colors disabled:opacity-50 disabled:pointer-events-none"
              >
                {t('game.draw.decline')}
              </button>
            </div>
          </div>
        )}

        {drawOfferBy === playerColor && !gameOverMessage && (
          <div className="p-2 mb-1 rounded-lg bg-blue-500/10 border border-blue-500/30 text-blue-200 text-xs">
            {t('game.draw.pending')}
          </div>
        )}

        {gameActionMessage && !gameOverMessage && (
          <div className="p-2 mb-1 rounded-lg bg-red-500/10 border border-red-500/30 text-red-200 text-xs">
            {gameActionMessage}
          </div>
        )}

        {/* Live-game actions do not belong to the replay and analysis workspace. */}
        {mode !== 'review' && (
        <div className={cx(
          "p-2 bg-transparent md:bg-black/60 border-0 md:border-t border-white/10 flex md:grid md:grid-cols-2 gap-2 shrink-0 shadow-none md:shadow-[0_-30px_60px_-15px_rgba(0,0,0,0.8)] relative z-30 ring-0 md:ring-1 ring-white/5 md:backdrop-blur-3xl",
          !isMultiplayer && "hidden md:grid"
        )}>
          <button
            disabled={!canSendGameAction}
            onClick={handleResign}
            className={cx(
              "flex-1 flex md:flex-col items-center justify-center gap-1 py-1.5 rounded-lg md:rounded-xl bg-white/5 hover:bg-red-500/10 text-neutral-500 hover:text-red-400 font-black text-[0.6rem] uppercase tracking-[0.1em] border border-white/5 group shadow-2xl transition-all duration-150 active:scale-95 hover:border-red-500/20 ring-1 ring-white/5",
              !canSendGameAction && "opacity-50 pointer-events-none"
            )}
          >
            <Flag size={16} className="group-hover:rotate-[15deg] group-hover:scale-110 transition-all duration-200" />
            {t('game.resign')}
          </button>
          <button
            disabled={!canSendGameAction || drawOfferBy !== null}
            onClick={handleOfferDraw}
            className={cx(
              "flex-1 flex md:flex-col items-center justify-center gap-1 py-1.5 rounded-lg md:rounded-xl bg-white/5 hover:bg-white/10 text-neutral-500 hover:text-white font-black text-[0.6rem] uppercase tracking-[0.1em] border border-white/5 shadow-2xl transition-all duration-150 active:scale-95 group hover:border-white/20 ring-1 ring-white/5",
              (!canSendGameAction || drawOfferBy !== null) && "opacity-50 pointer-events-none"
            )}
          >
            <Handshake size={18} strokeWidth={2.5} className="group-hover:scale-110 transition-all duration-200" />
            {t('game.draw')}
          </button>
        </div>
        )}

      </div>
    </div>
  );
}



/** Desktop-only PGN actions; mobile actions stay in AnalysisWorkspaceHeader. */
function DesktopAnalysisSave({ initialFen, moveHistory, evaluations }: {
  initialFen: string;
  moveHistory: string[];
  evaluations: Record<string, PositionEvaluation>;
}) {
  const { language } = useLanguage();
  const words = analysisCopy[language];
  const menuRef = useRef<HTMLDetailsElement>(null);
  const feedbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [feedback, setFeedback] = useState<'copied' | 'failed' | null>(null);
  useEffect(() => () => { if (feedbackTimer.current) clearTimeout(feedbackTimer.current); }, []);

  const report = (state: 'copied' | 'failed') => {
    setFeedback(state);
    if (feedbackTimer.current) clearTimeout(feedbackTimer.current);
    feedbackTimer.current = setTimeout(() => setFeedback(null), 1800);
  };
  const buildPgn = () => {
    // Reuse the existing legal-move PGN exporter; its principal line is the game history.
    if (moveHistory.length) return annotatedPgn(initialFen, moveHistory, evaluations);
    const game = new Chess(initialFen);
    game.header('Event', 'ChessAZ Analysis');
    game.header('Result', '*');
    return game.pgn();
  };
  const copyPgn = async () => {
    menuRef.current?.removeAttribute('open');
    try {
      const pgn = buildPgn();
      if (!pgn.trim()) throw new Error('empty PGN');
      await navigator.clipboard.writeText(pgn);
      report('copied');
    } catch { report('failed'); }
  };
  const downloadPgn = () => {
    menuRef.current?.removeAttribute('open');
    try {
      const pgn = buildPgn();
      if (!pgn.trim()) throw new Error('empty PGN');
      const date = new Date();
      const day = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
      const blobUrl = URL.createObjectURL(new Blob([pgn], { type: 'application/x-chess-pgn;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = `chessaz-analysis-${day}.pgn`;
      document.body.appendChild(link);
      try { link.click(); } finally { link.remove(); setTimeout(() => URL.revokeObjectURL(blobUrl), 0); }
      setFeedback(null);
    } catch { report('failed'); }
  };
  return (
    <div className="desktop-analysis-save-wrapper">
      <details ref={menuRef} className="desktop-analysis-save-menu-root"
        onKeyDown={event => { if (event.key === 'Escape') { menuRef.current?.removeAttribute('open'); menuRef.current?.querySelector('summary')?.focus(); } }}
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) menuRef.current?.removeAttribute('open'); }}>
        <summary aria-label={words.save} className="desktop-analysis-save-button">{words.save}</summary>
        <div className="desktop-analysis-save-menu">
          <button type="button" onClick={() => void copyPgn()}>{words.copyPgn}</button>
          <button type="button" onClick={downloadPgn}>{words.downloadPgn}</button>
        </div>
      </details>
      <span role="status" className="desktop-analysis-save-feedback">{feedback ? words[feedback === 'copied' ? 'copied' : 'exportFailed'] : ''}</span>
    </div>
  );
}
