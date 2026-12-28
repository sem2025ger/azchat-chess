import { Chess } from 'chess.js';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useSocket } from '../context/SocketContext';
import { useAuth } from '../context/AuthContext';
import { useThemeContext } from '../context/ThemeContext';
import ChessBoard from '../components/ChessBoard';
import MobileFriendTimeControl from '../components/MobileFriendTimeControl';
import { toServerTimeControl } from '../components/OnlineLobby';
import ArenaPlayPanel from '../components/ArenaPlayPanel';
import MobileOpponentSearchOverlay from '../components/MobileOpponentSearchOverlay';

import PlayWaitingContent from '../components/PlayWaitingContent';
import { reviewLayout } from '../utils/reviewLayout';

const longSearchSeconds = 30;
const desktopPlayQuery = '(min-width:1024px)';
const isDesktopPlay = () => window.matchMedia(desktopPlayQuery).matches;
function subscribeToDesktopPlay(update: () => void) {
  const viewport = window.matchMedia(desktopPlayQuery);
  viewport.addEventListener('change', update);
  return () => viewport.removeEventListener('change', update);
}

export default function PlayScreen() {
  const { t } = useLanguage();
  const playWorkspace = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const workspace = playWorkspace.current;
    if (!workspace || typeof ResizeObserver === 'undefined') return;
    const sizeBoard = () => {
      if (!window.matchMedia('(min-width:1024px)').matches) {
        workspace.style.removeProperty('--play-review-board-size');
        workspace.style.removeProperty('--play-board-top');
        return;
      }
      const guide = getComputedStyle(workspace, '::before');
      const frame = parseFloat(guide.width);
      const inset = parseFloat(guide.paddingLeft);
      const width = workspace.clientWidth;
      // The sidebar can make this route taller than a short window; Home always fits the window.
      const height = Math.min(workspace.clientHeight, window.innerHeight);
      const compact = window.matchMedia('(max-width:1279px)').matches;
      const top = inset + (compact ? parseFloat(getComputedStyle(document.documentElement).fontSize) / 2 : (height - 6 - frame - 63) / 2);
      const { boardSize, topInset } = reviewLayout(width, height, frame - 2 * inset, top, compact);
      if (boardSize > 0) workspace.style.setProperty('--play-review-board-size', `${boardSize}px`);
      workspace.style.setProperty('--play-board-top', `${topInset}px`);
    };
    const observer = new ResizeObserver(sizeBoard);
    observer.observe(workspace);
    window.addEventListener('resize', sizeBoard);
    sizeBoard();
    return () => { observer.disconnect(); window.removeEventListener('resize', sizeBoard); };
  }, []);

  const [timeControl, setTimeControl] = useState('3 min.');
  const searchId = useRef<string | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [waitingForSocket, setWaitingForSocket] = useState(false);
  const [waitingForFriendSocket, setWaitingForFriendSocket] = useState(false);
  const [searchTime, setSearchTime] = useState(0);

  const [isPrivateCreating, setIsPrivateCreating] = useState(false);
  const [privateRoomId, setPrivateRoomId] = useState<string | null>(null);
  const [isJoiningPrivate, setIsJoiningPrivate] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  
  const [searchParams] = useSearchParams();
  const hasAutoJoinedRef = useRef(false);
  const mobileInviteReset = useRef<(() => void) | null>(null);
  const mobileFriendOpen = useRef<(() => void) | null>(null);
  const roomParam = searchParams.get('room');

  const navigate = useNavigate();
  const { socket, isConnected, authError } = useSocket();
  const { session, isLoading: authIsLoading } = useAuth();
  const { boardTheme, confirmMobileMoves } = useThemeContext();

  const desktopPlay = useSyncExternalStore(subscribeToDesktopPlay, isDesktopPlay, () => false);
  // One authoritative game; historical views read snapshots from its own move list.
  const [lobbyGame, setLobbyGame] = useState(() => new Chess());
  const [reviewPly, setReviewPly] = useState<number | null>(null);
  const latestFen = lobbyGame.fen();
  const history = useMemo(() => lobbyGame.history({ verbose: true }), [lobbyGame]);
  const browsingBlocked = isSearching || waitingForSocket || isPrivateCreating || isJoiningPrivate || waitingForFriendSocket;
  const displayedPly = browsingBlocked ? history.length : reviewPly ?? history.length;
  const displayedFen = displayedPly === history.length ? latestFen : displayedPly === 0 ? history[0]?.before : history[displayedPly - 1]?.after;
  const historicalBoard = useMemo(() => displayedFen && displayedFen !== latestFen ? new Chess(displayedFen) : undefined, [displayedFen, latestFen]);
  const step = (direction: -1 | 1) => {
    setReviewPly(current => {
      const next = Math.max(0, Math.min(history.length, (current ?? history.length) + direction));
      return next === history.length ? null : next;
    });
  };
  useEffect(() => {
    if (browsingBlocked || !desktopPlay) setReviewPly(null);
  }, [browsingBlocked, desktopPlay]);
  useEffect(() => {
    if (!desktopPlay || browsingBlocked) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.closest('input,textarea,select,[role="textbox"],[role="combobox"],[role="slider"],dialog[open]'))) return;
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      const direction = event.key === 'ArrowLeft' ? -1 : 1;
      if ((direction === -1 && displayedPly === 0) || (direction === 1 && displayedPly === history.length)) return;
      event.preventDefault();
      setReviewPly(current => {
        const next = Math.max(0, Math.min(history.length, (current ?? history.length) + direction));
        return next === history.length ? null : next;
      });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [browsingBlocked, desktopPlay, displayedPly, history.length]);
  const moveOnLobbyBoard = (from: string, to: string, promotion = 'q') => {
    if (browsingBlocked || historicalBoard) return false;
    try {
      const next = new Chess(history[0]?.before ?? latestFen);
      for (const move of history) next.move(move.san);
      next.move({ from, to, promotion });
      setLobbyGame(next);
      setReviewPly(null);
      return true;
    } catch {
      return false;
    }
  };

  // User preferences applied automatically via ThemeContext

  useEffect(() => {
    if (!socket) return;
    const onMatchFound = (data: any) => {
      searchId.current = null;
      setIsSearching(false);
      setWaitingForSocket(false);
      setIsPrivateCreating(false);
      setIsJoiningPrivate(false);
      navigate(`/play?roomId=${data.roomId}&color=${data.color}`);
    };
    
    const onPrivateRoomCreated = (data: { roomId: string }) => {
      setPrivateRoomId(data.roomId);
    };
    
    const onJoinFailed = (data: { reason: string }) => {
      setIsJoiningPrivate(false);
      searchId.current = null;
      setWaitingForSocket(false);
      setIsSearching(false);
      if (data.reason === 'storage_unavailable') {
        setIsSearching(false);
        setIsPrivateCreating(false);
        setJoinError('Game storage is unavailable. Please try again shortly.');
      }
      else if (data.reason === 'room_not_found') setJoinError("Room not found or expired.");
      else if (data.reason === 'room_full') setJoinError("This room is already full.");
      else if (data.reason === 'already_in_room') setJoinError("You are already in this room.");
      else setJoinError("Failed to join room.");
      
      setTimeout(() => setJoinError(null), 5000);
    };

    const disconnected = () => {
      if (searchId.current && toServerTimeControl(timeControl) === '1+0') setWaitingForSocket(true);
    };
    const rateLimited = ({ action }: { action: string }) => {
      if (action === 'join_queue' && searchId.current) onJoinFailed({ reason: 'rate_limit' });
    };
    const ready = (id: string, ack: (ok: boolean) => void) => {
      ack(searchId.current === id && !document.hidden);
    };
    socket.on('queue_ready', ready);
    socket.on('disconnect', disconnected);
    socket.on('rate_limit_exceeded', rateLimited);
    socket.on('match_found', onMatchFound);
    socket.on('private_room_created', onPrivateRoomCreated);
    socket.on('join_failed', onJoinFailed);
    
    return () => { 
      socket.off('queue_ready', ready);
      socket.off('disconnect', disconnected);
      socket.off('rate_limit_exceeded', rateLimited);
      socket.off('match_found', onMatchFound); 
      socket.off('private_room_created', onPrivateRoomCreated);
      socket.off('join_failed', onJoinFailed);
    };
  }, [socket, navigate, timeControl]);

  useEffect(() => {
    if (!roomParam || hasAutoJoinedRef.current) return;
    if (authIsLoading && window.matchMedia('(max-width: 767px)').matches) return;
    if (!session) {
      hasAutoJoinedRef.current = true;
      if (window.matchMedia('(max-width: 767px)').matches) {
        navigate(`/profile?returnTo=${encodeURIComponent(`/play?room=${encodeURIComponent(roomParam)}`)}`);
        return;
      }
      setJoinError('Sign in required to join a private room.');
      setTimeout(() => setJoinError(null), 5000);
      return;
    }
    if (socket && isConnected) {
      hasAutoJoinedRef.current = true;
      setIsJoiningPrivate(true);
      socket.emit('join_private_room', { roomId: roomParam });
    }
  }, [roomParam, socket, isConnected, session, authIsLoading, navigate]);

  useEffect(() => {
    if (authError === 'unauthorized') {
      searchId.current = null;
      setJoinError('Session expired. Please sign in again.');
      setIsSearching(false);
      setWaitingForSocket(false);
      setIsPrivateCreating(false);
      setIsJoiningPrivate(false);
      const timer = setTimeout(() => setJoinError(null), 5000);
      return () => clearTimeout(timer);
    }
  }, [authError]);

  useEffect(() => {
    let interval: any;
    if (isSearching) {
      interval = setInterval(() => setSearchTime(prev => prev + 1), 1000);
    } else {
      setSearchTime(0);
    }
    return () => clearInterval(interval);
  }, [isSearching]);

  // A sleeping multiplayer backend can take time to establish its first WebSocket.
  // Queue exactly once after connection, unless the player cancels or times out.
  useEffect(() => {
    if (!waitingForSocket || !isConnected || !socket) return;
    const id = searchId.current;
    if (!id || socket.connected === false) return;
    if (toServerTimeControl(timeControl) === '1+0') {
      // Load the lazy live route before entering the one-minute pool.
      let cancelled = false;
      void import('./GameScreen').then(() => {
        if (cancelled || id !== searchId.current || !socket.connected) return;
        setWaitingForSocket(false);
        socket.emit('join_queue', { timeControl: '1+0', searchId: id });
      }, () => {
        if (cancelled || id !== searchId.current) return;
        searchId.current = null;
        setWaitingForSocket(false);
        setIsSearching(false);
        setJoinError('Connection unavailable. Please try again shortly.');
      });
      return () => { cancelled = true; };
    }
    setWaitingForSocket(false);
    socket.emit('join_queue', { timeControl: toServerTimeControl(timeControl) });
  }, [waitingForSocket, isConnected, socket, timeControl]);

  // The server drops a request without an answer while the last game is being closed, and forgets it when the
  // connection breaks. Asking again is safe: a player who already waits keeps the place in the queue.
  useEffect(() => {
    if (!isSearching || waitingForSocket || !isConnected || !socket) return;
    const timer = setInterval(() => {
      const id = searchId.current;
      if (!id || socket.connected === false) return;
      const control = toServerTimeControl(timeControl);
      socket.emit('join_queue', control === '1+0' ? { timeControl: control, searchId: id } : { timeControl: control });
    }, 5000);
    return () => clearInterval(timer);
  }, [isSearching, waitingForSocket, isConnected, socket, timeControl]);

  useEffect(() => {
    if (!waitingForSocket) return;
    const timer = setTimeout(() => {
      searchId.current = null;
      setWaitingForSocket(false);
      setIsSearching(false);
      setJoinError('Connection unavailable. Please try again shortly.');
    }, 65000);
    return () => clearTimeout(timer);
  }, [waitingForSocket]);

  useEffect(() => {
    if (!waitingForFriendSocket || !socket || !isConnected) return;
    setWaitingForFriendSocket(false);
    setIsPrivateCreating(true);
    setPrivateRoomId(null);
    socket.emit('create_private_room', { timeControl: toServerTimeControl(timeControl) });
  }, [waitingForFriendSocket, socket, isConnected, timeControl]);

  useEffect(() => {
    if (!waitingForFriendSocket) return;
    const timeout = setTimeout(() => {
      setWaitingForFriendSocket(false);
      setIsPrivateCreating(false);
      setJoinError('Connection unavailable. Please try again shortly.');
    }, 65000);
    return () => clearTimeout(timeout);
  }, [waitingForFriendSocket]);

  const cancelMatchmaking = () => {
    searchId.current = null;
    if (socket && isConnected) socket.emit('cancel_matchmaking');
    setWaitingForSocket(false);
    setWaitingForFriendSocket(false);
    setIsSearching(false);
    setIsPrivateCreating(false);
    setIsJoiningPrivate(false);
    setPrivateRoomId(null);
    setJoinError(null);
    setCopiedLink(false);
  };

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const timePresets = {
    Bullet: ['1 min.', '1 | 1', '2 | 1'],
    Blitz: ['3 min.', '3 | 2', '5 min.'],
    Rapid: ['10 min.', '15 | 10', '30 min.'],
  };

  return (
    <div ref={playWorkspace} className="play-lobby-screen min-h-full lg:h-full w-full bg-transparent flex flex-col items-center justify-start lg:justify-center p-2 lg:p-3 overflow-y-auto relative pb-6 lg:pb-3 max-md:px-1">
      

      <div className="play-lobby-grid w-full max-w-[1500px] grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_370px] 2xl:grid-cols-[minmax(0,1fr)_430px] gap-2 lg:gap-4 items-start justify-center flex-1 min-h-0 max-lg:flex-none max-lg:min-h-fit pt-0 lg:pt-4">

        {/* ── Left Side: Chess Board ────────────────────────────── */}
        <div className="play-lobby-board-column w-full flex flex-col gap-1 md:gap-1.5 animate-fade-in-up min-h-0">
          <div className="relative group/board flex-1 flex flex-col min-h-0 justify-center">
            {joinError && (
              <div className="absolute top-2 left-1/2 -translate-x-1/2 z-[60] bg-red-500/90 text-white px-4 py-2 rounded-lg text-sm font-bold shadow-2xl backdrop-blur-md animate-fade-in text-center pointer-events-none whitespace-nowrap">
                {joinError}
              </div>
            )}
            {/* Use the same search artwork and controls at every viewport. */}
            {isSearching && (
              <MobileOpponentSearchOverlay
                title={t('play.searching')}
                hint={isConnected && !waitingForSocket && searchTime >= longSearchSeconds ? t('play.longSearchHint') : undefined}
                elapsed={formatTime(searchTime)}
                cancelLabel={t('play.cancel')}
                onCancel={cancelMatchmaking}
              />
            )}
            {/* Private rooms keep their separate invite and join controls. */}
            {(isPrivateCreating || isJoiningPrivate) && (
              <div className="absolute inset-0 z-50 flex items-center justify-center rounded-[2rem] overflow-hidden">
                <div className="absolute inset-0 bg-black/95 backdrop-blur-3xl transition-all duration-700" />
                <PlayWaitingContent
                  title={isJoiningPrivate ? 'Joining private room...' : 'Waiting for friend...'}
                  description="Get ready for a great match"
                  inviteUrl={isPrivateCreating && privateRoomId ? `${window.location.origin}/play?room=${privateRoomId}` : undefined}
                  copied={copiedLink}
                  copyLabel={t(copiedLink ? 'invite.copied' : 'invite.copy')}
                  cancelLabel={t('play.cancel')}
                  onCopy={() => {
                    navigator.clipboard.writeText(`${window.location.origin}/play?room=${privateRoomId}`);
                    setCopiedLink(true);
                    setTimeout(() => setCopiedLink(false), 2000);
                  }}
                  onCancel={cancelMatchmaking}
                />
              </div>
            )}

            <div 
              className="play-lobby-board mobile-home-board-frame w-full aspect-square overflow-hidden relative max-md:transition-all max-md:duration-700 self-center max-w-[94vw] sm:max-w-[560px] max-md:max-w-none max-md:border-0 max-md:rounded-lg max-md:ring-0 max-md:bg-transparent"
            >
              <div className="absolute inset-0 bg-gradient-to-br from-white/5 to-transparent pointer-events-none z-10" />
              <ChessBoard game={desktopPlay ? historicalBoard ?? lobbyGame : undefined} onMove={desktopPlay ? moveOnLobbyBoard : undefined} readOnly={desktopPlay && (browsingBlocked || Boolean(historicalBoard))} confirmMovesMobile={confirmMobileMoves} overrideBoardTheme={boardTheme} markInsideCoordinates className="play-analysis-board border-none p-0 bg-transparent shadow-none" />
            </div>
          </div>
          {desktopPlay && (
            <div className="play-move-navigation" data-play-move-navigation>
              <button type="button" aria-label={t('home.board.previousMove')} title={t('home.board.previousMove')}
                disabled={browsingBlocked || displayedPly === 0} onClick={() => step(-1)}>
                <ChevronLeft size={17} strokeWidth={2.5} aria-hidden="true" />
                <span>{t('home.board.previousMove')}</span>
              </button>
              <button type="button" aria-label={t('home.board.nextMove')} title={t('home.board.nextMove')}
                disabled={browsingBlocked || displayedPly === history.length} onClick={() => step(1)}>
                <span>{t('home.board.nextMove')}</span>
                <ChevronRight size={17} strokeWidth={2.5} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        {/* ── Right Side: Control Panel ────────────────────────── */}
        <div className="play-lobby-panel-column w-full flex flex-col animate-fade-in-right lg:min-h-[min(630px,calc(100dvh-120px))] lg:justify-center lg:-ml-4">
          <MobileFriendTimeControl timeControl={timeControl} onTimeChange={setTimeControl} presets={timePresets} resetRef={mobileInviteReset} openRef={mobileFriendOpen} controlsHidden />
          <ArenaPlayPanel
            timeControl={timeControl}
            onTimeChange={setTimeControl}
            onStart={() => {
              mobileInviteReset.current?.();
              if (authIsLoading) return;
              if (!session) { navigate('/profile?returnTo=%2Fplay'); return; }
              if (authError === 'unauthorized') {
                setJoinError('Session expired. Please sign in again.');
                return;
              }
              if (searchId.current) return;
              searchId.current = crypto.randomUUID();
              setWaitingForSocket(true);
              setIsSearching(true);
            }}
            onFriend={() => {
              if (window.matchMedia('(max-width: 767px)').matches) {
                mobileFriendOpen.current?.();
                return;
              }
              if (authIsLoading) return;
              if (!session) { navigate('/profile?returnTo=%2Fplay'); return; }
              if (!socket || !isConnected) {
                if (authError === 'unauthorized') { setJoinError('Session expired. Please sign in again.'); return; }
                setWaitingForFriendSocket(true);
                setIsPrivateCreating(true);
                return;
              }
              setWaitingForFriendSocket(false);
              setIsPrivateCreating(true);
              setPrivateRoomId(null);
              socket.emit('create_private_room', { timeControl: toServerTimeControl(timeControl) });
            }}
          />
        </div>
      </div>

    </div>
  );
}

