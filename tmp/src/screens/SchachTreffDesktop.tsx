import Notation from '../components/Notation';
import { visibleSince } from '../utils/guestEntry';
import {lazy,Suspense} from 'react';
import { pulseDemo } from '../components/schachTreff/schachspur/pulseMode';
import {line as boardLine} from '../components/schachTreff/v2/clubBoard/copy';
const boardEnabled=import.meta.env.VITE_SCHACH_TREFF_CLUB_BOARD==='true';
const ClubBoard=lazy(()=>import('../components/schachTreff/v2/clubBoard'));
const Pulse=lazy(()=>import('../components/schachTreff/schachspur/Pulse'));
const SchachspurHistory=lazy(()=>import('../components/schachTreff/schachspur/History').then(module=>({default:module.SchachspurHistory})));
import { useVoiceCopy } from '../components/schachTreff/v2/voice/copy';
import { VoiceButton } from '../components/schachTreff/v2/voice/VoiceButton';
import { Recorder } from '../components/schachTreff/v2/voice/Recorder';
import { Player } from '../components/schachTreff/v2/voice/Player';
import {useRegionalCopy} from '../i18n/regionalCopy';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowDown, ArrowLeft, ArrowUp, Check, Link2, Pin, ChevronDown, Settings2, X } from 'lucide-react';
import type { ReactNode } from 'react';
import VorbereitungLink from '../components/spieler/VorbereitungLink';
import { useAuth } from '../context/AuthContext';
import { useOptionalLanguage } from '../context/LanguageContext';
import { translations } from '../translations';
import { supabase } from '../services/supabase';
import { useSchachTreffCopy } from '../components/schachTreff/copy';
import '@fontsource/bodoni-moda/latin-600.css';
import '@fontsource/bodoni-moda/latin-ext-600.css';
import './SchachTreffDesktop.css';
import { ChallengeProvider, ChallengeButton, ChallengeMessage, useChallengeMessageIds } from '../components/schachTreff/Challenges';
import PlayerSummary from '../components/schachTreff/PlayerSummary';
import { schachspurEnabled } from '../components/schachTreff/schachspur/copy';
import ClubRooms, { RoomTitle, useMobileClubRoomList } from '../components/schachTreff/ClubRooms';
import GeneralRoomLink from '../components/schachTreff/GeneralRoomLink';
import InviteOnlyCard from '../components/schachTreff/InviteOnlyCard';
import DachLine from '../components/schachTreff/v2/DachLine';
import WelcomeLine from '../components/schachTreff/v2/WelcomeLine';
import AboutCard from '../components/schachTreff/v2/AboutCard';
import { useDesktop } from '../components/schachTreff/useDesktop';
import { startLayoutTrace } from '../components/schachTreff/layoutTrace';
import { clearRoomSnapshots, getRoomSnapshot, getRoomSnapshotEpoch, knownClubId, rememberClubId, setRoomSnapshot } from '../components/schachTreff/roomSnapshot';

type Profile = { id: string; username: string };
import { inviteCacheKey, MessageActions, ModerationDialog, type ClubMessage, type ModerationAction } from '../components/schachTreff/Moderation';
import { moderationEnabled, useMarkClubRead } from '../components/schachTreff/unread';
import { SEEK_CONTROLS, recentlyActive, isMissingSchema, mergeTimeline, resultMessageId, summarizeReactions, v2Enabled as schachTreffV2Enabled, type ChatGameResult, type Reaction, type ReactionSummary } from '../components/schachTreff/v2/core';
import { useV2Copy } from '../components/schachTreff/v2/copy';
import { positionBody, useV2Copy2 } from '../components/schachTreff/v2/copy2';
import { DirectList, GameResultCard, GameViewer, PositionDialog, PositionMessage, refusalMessage, useBlock, useDirectChats, useOpenDirectChat } from '../components/schachTreff/v2/Stage2';
import { DEFAULT_POSITION } from 'chess.js';
import { loadV2Extras, type V2Extras } from '../components/schachTreff/v2/data';
import { Toast } from '../components/schachTreff/v2/Toast';
import { FeedbackButton, MembersPanel, MessageTools, ReactionBar, SeekButton, ThreadPanel, PositionTrigger, MiniBoardIcon, nameStyle } from '../components/schachTreff/v2/Parts';
import { positionScrollTop, positionWithTailScrollTop, latestThreadBoard, threadBoardJumpDirection, centerThreadBoard } from '../components/schachTreff/v2/positionScroll';

const latestFeedMessage = '.st-message-group:last-of-type > .st-message:last-child';
const feedBoardLimitProperty = '--st-feed-board-limit';

function fitFeedPositionReplyCard(feed: HTMLElement, message: HTMLElement) {
  const tail = message.querySelector('.st2-reaction-row:has(.st2-replies)');
  const board = message.querySelector('.st2-position .st2-board');
  if (!tail || !board || feed.closest('[data-st-keyboard]')) {
    message.style.removeProperty(feedBoardLimitProperty);
    return;
  }
  const heightWithoutBoard = tail.getBoundingClientRect().bottom - message.getBoundingClientRect().top
    - board.getBoundingClientRect().height;
  const available = Math.floor(feed.clientHeight - heightWithoutBoard - 8);
  // Keep the board readable when a long comment or very short viewport
  // needs scrolling even with a smaller board.
  const limit = available >= 200 ? `${available}px` : '';
  if (message.style.getPropertyValue(feedBoardLimitProperty) !== limit) {
    if (limit) message.style.setProperty(feedBoardLimitProperty, limit);
    else message.style.removeProperty(feedBoardLimitProperty);
  }
}

function feedBoardLayout(feed: HTMLElement, board: Element) {
  return [feed.clientHeight, feed.scrollHeight, board.getBoundingClientRect().height].join(':');
}

function latestFeedScrollTop(feed: HTMLElement, mobile: boolean) {
  const message = mobile ? feed.querySelector(latestFeedMessage) : null;
  const position = message?.querySelector('.st2-position');
  if (!message || !position) return feed.scrollHeight - feed.clientHeight;
  const keyboard = Boolean(feed.closest('[data-st-keyboard]'));
  const tail = message.querySelector('.st2-reaction-row');
  // Outside keyboard mode, never trade the approved complete position heading
  // for the reply counter. Returning from a thread has its own targeted scroll.
  const reactions = tail && (keyboard || (message.querySelector('.st2-replies') &&
    tail.getBoundingClientRect().bottom - message.getBoundingClientRect().top <= feed.clientHeight))
    ? tail : null;
  return (reactions ? positionWithTailScrollTop(feed, message, position, reactions) : undefined)
    ?? positionScrollTop(feed, message, position, keyboard);
}

type Panel = 'tournaments' | 'members' | 'ranking' | 'about';
const warned = new Set<string>();
type ScreenProps = { hideRooms?: boolean; worldChat?: boolean };
export default function SchachTreffDesktop(props: ScreenProps = {}) {
  const desktop = useDesktop();
  const { search } = useLocation();
  const { user, isLoading: authLoading } = useAuth();
  // The chat needs only the session user, not the separately fetched profile row.
  const isLoading = authLoading && !user;
  const mobile = !desktop && props.hideRooms && (props.worldChat || schachTreffV2Enabled);
  const mobileKey = mobile && user?.id
    ? user.id + ':' + (props.worldChat ? 'world' : new URLSearchParams(window.location.search).get('club') ?? 'general')
    : null;
  // Desktop always loads a fresh feed. Remount on account changes so even the
  // previous account's in-memory component state cannot appear during a new load.
  const roomKey = new URLSearchParams(search || window.location.search).get('club') ?? 'general';
  const desktopKey = 'desktop:' + (user?.id ?? 'guest') + ':' + (props.worldChat ? 'world' : 'schach-treff:' + roomKey);
  return <SchachTreffRoom key={mobileKey ?? (mobile ? 'guest' : desktopKey)}
    {...props} desktop={desktop} snapshotKey={isLoading ? null : mobileKey} />;
}

// The guest copy starts with empty chats: messages older than this moment are not loaded.
const chatVisibleSince = visibleSince(import.meta.env.VITE_CHAT_VISIBLE_SINCE, import.meta.env.VITE_SUPABASE_URL);

function SchachTreffRoom({ hideRooms = false, worldChat = false, desktop, snapshotKey }: ScreenProps & {
  desktop: boolean; snapshotKey: string | null;
}) {
 const regional=useRegionalCopy();
  const t=useSchachTreffCopy();
  const language=useOptionalLanguage()?.language||'de';
  const world = (key: string) => translations['world.' + key][language];
  const title = worldChat ? world('title') : t.title;
  const v2Enabled = worldChat || schachTreffV2Enabled;
  const positionRepliesEnabled = !worldChat;
  const voiceEnabled = v2Enabled && moderationEnabled && !worldChat && import.meta.env.VITE_SCHACH_TREFF_VOICE_REVIEW === 'true';
  const [boardRoom,setBoardRoom]=useState<string|null>(null);
  const [voiceRoom, setVoiceRoom] = useState<string | null>(null);
  const [recordFrom, startVoice] = useState<string | null>(null);
  const generalLink = (className: string) => worldChat
    ? <Link to="/world-chat" className={className} aria-current="page"><span className="st-general-label">{t.general}</span></Link>
    : <GeneralRoomLink label={t.general} search={window.location.search} className={className} />;
  const { user, isLoading: authLoading } = useAuth();
  const isLoading = authLoading && !user;
  const [entry] = useState(() => snapshotKey ? getRoomSnapshot(snapshotKey) : undefined);
  const warmOnEntry = Boolean(entry);
  // General Chat and World Chat are open communities any signed-in player may join, so their
  // remembered feed is shown at once; the fresh membership check still runs and clears it on denial.
  // Private rooms keep the fresh-access-first rule.
  const openEntry = entry && snapshotKey && /:(general|world)$/.test(snapshotKey) ? entry : undefined;
  const warmPending = useRef(warmOnEntry);
  const [clubId, setClubId] = useState<string | null>(openEntry?.clubId ?? null);
  const [roomIdentity, setRoomIdentity] = useState<{id: string; kind: string; name: string} | null>(null);
  const [pin, setPin] = useState<{ body: string; author: string | null } | null>(openEntry?.pin ?? null);
  const [canPin, setCanPin] = useState(false);
  const [rolesConfirmed, setRolesConfirmed] = useState(false);
  const [pinAvailable, setPinAvailable] = useState(Boolean(openEntry?.pin));
  const [pinExpanded, setPinExpanded] = useState(false);
  const [pinMenu, setPinMenu] = useState(false);
  const [moderator, setModerator] = useState(false);
  const [privateAdmin, setPrivateAdmin] = useState(false);
  const [moderationAction, setModerationAction] = useState<ModerationAction | null>(null);
  const [moderationNotice, setModerationNotice] = useState('');
  const [inviteRevision, setInviteRevision] = useState(0);
  const chatMenuButton = useRef<HTMLButtonElement>(null);
  const [canInvite, setCanInvite] = useState(false);
  const [canRevoke, setCanRevoke] = useState(false);
  const [pinEdit, setPinEdit] = useState(false);
  const [pinDraft, setPinDraft] = useState('');
  const [member, setMember] = useState(Boolean(openEntry));
  const [worldJoinFailed, setWorldJoinFailed] = useState(false);
  const worldJoinAttempt = useRef('');
  const [messages, setMessages] = useState<ClubMessage[]>(openEntry?.messages ?? []);
  const [profiles, setProfiles] = useState<Profile[]>(openEntry?.profiles ?? []);
  const [roster, setRoster] = useState<string[]>(openEntry?.roster ?? []);
  const [initialLoading, setLoading] = useState(true);
  const [showWarm, setShowWarm] = useState(Boolean(openEntry));
  const loading = initialLoading && !showWarm;
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState('');
  const [saving, setBusy] = useState(false);
  const busy = loading || saving;
  const [body, setBody] = useState('');
  const [menu, setMenu] = useState(false);
  const [mobileSheet, setMobileSheet] = useState<'rooms' | 'clubs' | 'menu' | null>(null);
  const [mobileClubFormOwner, setMobileClubFormOwner] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [player, setPlayer] = useState<Profile | null>(null);
  const [notify, setNotify] = useState(false);
  const [v2Data, setV2Data] = useState<V2Extras | null>(openEntry?.v2Data ?? null);
  const [thread, setThread] = useState<ClubMessage | null>(null);
  // One position composer: a new position (root null) or a reply that continues the position of a thread root.
  const [composer, setComposer] = useState<{ fen: string; root: ClubMessage | null; flipped?: boolean } | null>(null);
  const [threadRevision, setThreadRevision] = useState(0);
  const [threadScroll, setThreadScroll] = useState(false);
  const threadScrolled = useCallback(() => setThreadScroll(false), []);
  const [viewing, setViewing] = useState<ChatGameResult | null>(null);
  // Only an authenticated mobile room owns the optional snapshot context.
  // Refreshes without it have no cache dependency and keep the original read path.
  const trace = useRef<ReturnType<typeof startLayoutTrace>>(undefined);
  const tracedSnapshot = useRef<ClubMessage[] | undefined>(undefined);
  const tracedFresh = useRef<ClubMessage[] | undefined>(undefined);
  const refreshVersion = useMemo(() => ({
    trace, tracedSnapshot, tracedFresh,
    current: 0,
    snapshot: snapshotKey ? {
      pending: warmPending,
      read: () => getRoomSnapshot(snapshotKey),
      epoch: getRoomSnapshotEpoch,
      commit: (value: Parameters<typeof setRoomSnapshot>[1], epoch: number) => setRoomSnapshot(snapshotKey, value, epoch),
      evict: () => clearRoomSnapshots({ key: snapshotKey }),
      clearVisible: () => {
        setShowWarm(false);
        setRolesConfirmed(true);
        setMember(false); setModerator(false); setPrivateAdmin(false); setCanRevoke(false); setCanInvite(false); setCanPin(false);
        setMessages([]); setProfiles([]); setRoster([]); setV2Data(null);
        setPin(null); setPinAvailable(false); setPinEdit(false); setPinMenu(false);
        setVoiceRoom(null); setBoardRoom(null); startVoice(null); setThread(null); setComposer(null);
        setPlayer(null); setPanel(null); setViewing(null); setModerationAction(null);
      },
    } : undefined,
  }), [snapshotKey]);
  const copy1 = useV2Copy();
  const subtitle = worldChat ? world('subtitle') : copy1.subtitle;
  const copy2 = useV2Copy2();
  const [onlineIds, setOnlineIds] = useState<string[] | null>(null);
  // Supabase Presence counts actual connected participant IDs; never show a hard-coded online total.
  useEffect(() => {
    if (!v2Enabled || !clubId || !user?.id || !member) {
      setOnlineIds(null);
      return;
    }
    let live = true;
    const channel = supabase.channel('schach-treff-v2-presence:' + clubId, {
      config: { presence: { key: user.id } },
    });
    channel.on('presence', { event: 'sync' }, () => {
      if (live) trace.current?.mark('presenceSync');
      if (live) setOnlineIds(Object.keys(channel.presenceState()));
    }).subscribe(status => {
      if (!live) return;
      if (status === 'SUBSCRIBED') {
        void channel.track({ joinedAt: Date.now() }).then(result => {
          if (live && result !== 'ok') setOnlineIds(null);
        }).catch(() => { if (live) setOnlineIds(null); });
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        setOnlineIds(null);
      }
    });
    return () => {
      live = false;
      void supabase.removeChannel(channel);
    };
  }, [clubId, member, user?.id, v2Enabled]);
  const mobileV2 = v2Enabled && !desktop && hideRooms;
  const about = panel === 'about' && !player;
  const mobileAbout = mobileV2 && about;
  const direct = useDirectChats(v2Enabled ? user?.id : undefined, mobileV2 && !worldChat);
  const dmChat = v2Enabled ? direct.chats.find(chat => chat.clubId === clubId) : undefined;
  const block = useBlock(dmChat?.partnerId);
  const dmOpen = useOpenDirectChat(desktop);
  const navigate = useNavigate();
  // Match the existing mobile same-document room navigation only on desktop.
  // Native new-tab/modifier behaviour and all links outside these room lists stay intact.
  const selectDesktopRoom = (event: MouseEvent<HTMLElement>) => {
    if (!desktop || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
        event.shiftKey || event.altKey || !(event.target instanceof Element)) return;
    const link = event.target.closest<HTMLAnchorElement>(
      'a.st-general-link, a.st-back-general, .st-room-list > a, .st2-direct > a',
    );
    if (!link || link.target || link.hasAttribute('download') ||
        link.origin !== window.location.origin || link.pathname !== '/chat') return;
    event.preventDefault();
    if (link.pathname === window.location.pathname && link.search === window.location.search) return;
    navigate(link.pathname + link.search + link.hash);
  };
  // World Chat never accepts a foreign room ID from the URL. Private room and DM links use /chat.
  const isClub = !worldChat && new URLSearchParams(window.location.search).has('club');
  const prepareMobileRooms = mobileV2 && (!worldChat || mobileSheet === 'rooms' || mobileSheet === 'clubs');
  const mobileRoomList = useMobileClubRoomList(prepareMobileRooms ? user?.id ?? null : null);
  const seekInRooms = v2Enabled && desktop && !hideRooms && !isClub;
  useLayoutEffect(() => {
    if (!mobileV2 || worldChat) return;
    trace.current = startLayoutTrace();
    if (trace.current) tracedSnapshot.current = openEntry?.messages;
    return () => { trace.current?.dispose(); trace.current = undefined; };
  }, [mobileV2, worldChat, openEntry]);
  useLayoutEffect(() => {
    if (!trace.current) return;
    if (messages === tracedFresh.current) trace.current.mark('freshFeedRender');
    if (messages === tracedSnapshot.current) {
      const frame = requestAnimationFrame(() => trace.current?.mark('snapshotPaint'));
      return () => cancelAnimationFrame(frame);
    }
  }, [messages]);
  const feedRef = useRef<HTMLDivElement>(null);
  const returningThread = useRef<string | null>(null);
  const followFeed = useRef(true);
  // Explicit board navigation survives a soft-keyboard resize, but not manual scrolling.
  const feedPositionAnchor = useRef<{ board: Element; layout: string; scrollTop: number } | null>(null);
  const feedPositionRest = useRef<{ board: Element; layout: string; scrollTop: number } | null>(null);
  const [feedPositionJump, setFeedPositionJump] = useState<'up' | 'down' | null>(null);
  const [latestPositionMessage, setLatestPositionMessage] = useState<HTMLElement | null>(null);
  const feedPositionLayout = useRef<{ message: Element; feedHeight: number; messageHeight: number; scrollHeight: number } | null>(null);
  const mobileGeneralMessages = mobileV2 && !worldChat && !isClub ? messages : null;
  const mobileGeneralExtras = mobileGeneralMessages ? v2Data : null;
  const mobileInput = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const input = mobileInput.current;
    if (!mobileV2 || !input) return;
    const resize = () => {
      const feed = feedRef.current;
      const follow = followFeed.current;
      const style = getComputedStyle(input);
      const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      const border = parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
      const max = 4 * parseFloat(style.lineHeight) + padding + border;
      input.style.height = '0px';
      input.style.height = `${Math.max(44, Math.min(max, input.scrollHeight + border))}px`;
      if (feed && follow && !feedPositionAnchor.current) feed.scrollTop = latestFeedScrollTop(feed, true);
    };
    resize();
    let width = input.clientWidth;
    const observer = new ResizeObserver(() => {
      if (input.clientWidth !== width) { width = input.clientWidth; resize(); }
    });
    observer.observe(input);
    window.addEventListener('resize', resize);
    return () => { observer.disconnect(); window.removeEventListener('resize', resize); };
  }, [body, mobileV2, member, loading, isLoading, language]);
  const newestMessage = messages.at(-1)?.id;
  useMarkClubRead(clubId, v2Data?.newestId ?? newestMessage, member && !loading && !isLoading, feedRef, user?.id);
  useEffect(() => { returningThread.current = null; setThread(null); }, [clubId]);
  useLayoutEffect(() => {
    const feed = feedRef.current;
    if (!feed) return;
    const followLatest = () => {
      if (followFeed.current && !feedPositionAnchor.current) feed.scrollTop = latestFeedScrollTop(feed, mobileV2);
    };
    const message = latestPositionMessage;
    if (!message) {
      followLatest();
      return;
    }
    const syncPosition = () => {
      fitFeedPositionReplyCard(feed, message);
      feedPositionLayout.current = { message, feedHeight: feed.clientHeight, messageHeight: message.getBoundingClientRect().height, scrollHeight: feed.scrollHeight };
      followLatest();
    };
    let frame = 0;
    const observer = new ResizeObserver(() => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        syncPosition();
      });
    });
    observer.observe(feed);
    observer.observe(message, { box: 'border-box' });
    // Earlier cards can change height without resizing the feed or latest position.
    // Keep an already-following General feed anchored before the browser paints the shift.
    const contentObserver = mobileGeneralMessages ? new ResizeObserver(() => {
      const layout = feedPositionLayout.current;
      if (!layout || layout.scrollHeight === feed.scrollHeight) return;
      if (layout.feedHeight !== feed.clientHeight || layout.messageHeight !== message.getBoundingClientRect().height) return;
      layout.scrollHeight = feed.scrollHeight;
      followLatest();
    }) : null;
    if (contentObserver) {
      for (const group of feed.querySelectorAll(':scope > .st-message-group')) {
        contentObserver.observe(group, { box: 'border-box' });
      }
    }
    syncPosition();
    return () => {
      feedPositionLayout.current = null;
      observer.disconnect();
      contentObserver?.disconnect();
      cancelAnimationFrame(frame);
      message.style.removeProperty(feedBoardLimitProperty);
    };
  }, [clubId, member, newestMessage, latestPositionMessage, loading, mobileV2, mobileGeneralMessages, mobileGeneralExtras]);

  // Return to the actual thread trigger, not just the position board. The
  // button can be outside the feed's scrollport even when it is in the DOM.
  useLayoutEffect(() => {
    const id = returningThread.current;
    const feed = feedRef.current;
    if (!mobileV2 || thread || !id || !feed) return;
    const root = Array.from(feed.querySelectorAll<HTMLElement>('[data-st-message-id]'))
      .find(message => message.dataset.stMessageId === id);
    if (!root) { returningThread.current = null; return; }
    const trigger = root.querySelector<HTMLButtonElement>('.st2-replies');
    if (!trigger) return; // Wait for an in-flight reply count refresh.
    returningThread.current = null;
    if (root === latestPositionMessage && !feed.closest('[data-st-keyboard]')) {
      fitFeedPositionReplyCard(feed, root);
      const tail = trigger.closest('.st2-reaction-row');
      if (tail && tail.getBoundingClientRect().bottom - root.getBoundingClientRect().top <= feed.clientHeight) {
        feed.scrollTop = latestFeedScrollTop(feed, true);
        return;
      }
    }
    const bounds = trigger.getBoundingClientRect();
    const top = feed.getBoundingClientRect().top + feed.clientTop;
    const bottom = top + feed.clientHeight;
    const inset = 4;
    if (bounds.bottom > bottom - inset) feed.scrollTop += bounds.bottom - bottom + inset;
    else if (bounds.top < top + inset) feed.scrollTop -= top + inset - bounds.top;
  }, [thread, mobileV2, messages, v2Data, latestPositionMessage]);

  // A general-chat position can be followed by ordinary text messages.
  // Reuse the thread's board geometry, but only move the general feed.
  useLayoutEffect(() => {
    const feed = feedRef.current;
    if (!mobileV2 || isClub || thread || !feed || loading || isLoading || !member) {
      feedPositionAnchor.current = null;
      feedPositionRest.current = null;
      setFeedPositionJump(null);
      return;
    }
    const board = latestThreadBoard(feed);
    if (!board) {
      feedPositionAnchor.current = null;
      feedPositionRest.current = null;
      setFeedPositionJump(null);
      return;
    }
    if (feedPositionAnchor.current?.board !== board) feedPositionAnchor.current = null;
    if (feedPositionRest.current?.board !== board) feedPositionRest.current = null;
    const update = () => {
      if (!feed.contains(board) || feed.clientHeight <= 0) {
        setFeedPositionJump(null);
        return;
      }
      const layout = feedBoardLayout(feed, board);
      const anchor = feedPositionAnchor.current;
      if (anchor?.board === board && layout !== anchor.layout) {
        // Recompute against the new viewport and board dimensions, never
        // reuse a scroll offset measured while the keyboard was open.
        followFeed.current = false;
        centerThreadBoard(feed, board);
        anchor.layout = layout;
        anchor.scrollTop = feed.scrollTop;
        feedPositionRest.current = { ...anchor };
      }
      const rest = feedPositionRest.current;
      if (rest && rest.layout !== layout) feedPositionRest.current = null;
      // After an explicit jump, a deliberate scroll can move the board away
      // from its resting position before enough of it is clipped to hide.
      const distance = rest?.layout === layout ? rest.scrollTop - feed.scrollTop : 0;
      setFeedPositionJump(Math.abs(distance) >= 12 ? distance > 0 ? 'down' : 'up'
        : threadBoardJumpDirection(feed, board));
    };
    const observer = new ResizeObserver(update);
    observer.observe(feed);
    observer.observe(board);
    const group = board.closest('.st-message-group');
    const tail = feed.querySelector('.st-message-group:last-of-type');
    if (group) observer.observe(group, { box: 'border-box' });
    if (tail && tail !== group) observer.observe(tail, { box: 'border-box' });
    feed.addEventListener('scroll', update, { passive: true });
    update();
    return () => { observer.disconnect(); feed.removeEventListener('scroll', update); };
  }, [mobileV2, isClub, thread, clubId, member, loading, isLoading, messages, v2Data]);

  function jumpToFeedPosition() {
    const feed = feedRef.current;
    const board = feed && latestThreadBoard(feed);
    if (!feed || !board) return;
    followFeed.current = false;
    centerThreadBoard(feed, board);
    feedPositionAnchor.current = { board, layout: feedBoardLayout(feed, board), scrollTop: feed.scrollTop };
    feedPositionRest.current = { ...feedPositionAnchor.current };
    setFeedPositionJump(null);
  }

  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const previous = document.title; document.title = title; return () => { document.title = previous; }; }, [title]);
  useEffect(() => { if (panel || player) dialog.current?.showModal(); else dialog.current?.close(); }, [panel, player]);
  const refresh = useCallback(async () => {
    const version = ++refreshVersion.current;
    const cache = refreshVersion.snapshot;
    const epoch = cache?.epoch() ?? 0;
    const current = () => version === refreshVersion.current && (!cache || epoch === cache.epoch());
    const snapshot = cache?.pending.current ? cache.read() : undefined;
    const denyMobileAccess = () => {
      if (!cache || !current()) return;
      cache.evict();
      cache.pending.current = false;
      cache.clearVisible();
    };
    const readMembership = (id: string, userId: string) => {
      const read = supabase.from('chess_club_members')
        .select('user_id,role').eq('club_id', id).eq('user_id', userId).maybeSingle();
      const recorder = refreshVersion.trace?.current;
      return recorder ? read.then(result => { recorder.mark('membershipResponse'); return result; }) : read;
    };
    const feedQuery = (id: string, threaded: boolean, withVoice: boolean) => {
      const query = (withVoice
        ? supabase.from('chess_club_messages').select('id,author_id,body,created_at,kind,deleted_at,hidden_at,voice')
        : moderationEnabled
        ? supabase.from('chess_club_messages').select('id,author_id,body,created_at,kind,deleted_at,hidden_at')
        : (boardEnabled || v2Enabled) && !worldChat ? supabase.from('chess_club_messages').select('id,author_id,body,created_at,kind')
        : supabase.from('chess_club_messages').select('id,author_id,body,created_at')).eq('club_id', id);
      // v2: thread replies are shown in the thread panel, not in the main feed.
      const recent = chatVisibleSince ? query.gte('created_at', chatVisibleSince) : query;
      return (threaded ? recent.is('parent_id', null) : recent).order('created_at', { ascending: false }).limit(50);
    };
    const rosterQuery = (id: string) => supabase.from('chess_club_members').select('user_id').eq('club_id', id).order('joined_at').limit(200);
    // Start the one fresh membership query as soon as we know which cached room to verify.
    // Observe rejection immediately, even if the club lookup later returns a different room.
    const wrap = <T,>(read: PromiseLike<T>) =>
      Promise.resolve(read).then(value => ({ value } as const), failure => ({ failure: failure as unknown } as const));
    const requested = worldChat || typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('club');
    const requestedId = requested && /^[0-9a-f-]{36}$/i.test(requested) ? requested : null;
    const roomSlug = worldChat ? 'world-chat' : requestedId ? null : 'chessaz-deutsch';
    // Mobile: when the room id is already known (URL, snapshot or an earlier lookup), start the
    // membership, pin, feed and roster reads together with the club lookup instead of one after
    // another. RLS still filters every read; nothing renders before membership is confirmed.
    const knownId = mobileV2 && user ? snapshot?.clubId ?? requestedId ?? (roomSlug ? knownClubId(roomSlug) : undefined) ?? null : null;
    const earlierMembership = knownId && user ? wrap(readMembership(knownId, user.id)) : null;
    const speculativeVoice = voiceEnabled;
    const early = knownId ? {
      id: knownId,
      pin: wrap(supabase.from('chess_clubs').select('pinned_body,pinned_by').eq('id', knownId).maybeSingle()),
      feed: wrap(feedQuery(knownId, v2Enabled, speculativeVoice)),
      members: wrap(rosterQuery(knownId)),
    } : null;
    const query = moderationEnabled || boardEnabled || v2Enabled ? supabase.from('chess_clubs').select('id,kind,is_open,slug,name') : supabase.from('chess_clubs').select('id');
    const club = await (worldChat
      ? query.eq('slug', 'world-chat').eq('kind', 'community').eq('is_open', true)
      : requested && /^[0-9a-f-]{36}$/i.test(requested) ? query.eq('id',requested) : query.eq('slug','chessaz-deutsch')).maybeSingle();
    if (!current()) return false;
    if (club.error) { denyMobileAccess(); throw club.error; }
    const clubData = club.data as { id: string; kind?: string; is_open?: boolean; slug?: string; name?: string } | null;
    const voice = voiceEnabled && !!clubData && clubData.slug !== 'world-chat' && (clubData.kind === 'room' || clubData.slug === 'chessaz-deutsch');
    if (clubData && roomSlug && clubData.slug === roomSlug) rememberClubId(roomSlug, clubData.id);
    const sameRoom = Boolean(early && clubData && early.id === clubData.id);
    if (snapshot && snapshot.clubId !== clubData?.id) {
      denyMobileAccess(); setClubId(null); setRoomIdentity(null);
      return false;
    }
    if(boardEnabled)setBoardRoom(clubData && !worldChat && clubData.slug!=='world-chat' && (clubData.kind==='room'||(clubData.kind==='community'&&clubData.slug==='chessaz-deutsch'))?clubData.id:null);
    setClubId(clubData?.id ?? null);
    setRoomIdentity(clubData?.kind && clubData.name ? {id:clubData.id, kind:clubData.kind, name:clubData.name} : null);
    let freshMembership: Awaited<ReturnType<typeof readMembership>> | undefined;
    let pinnedAuthor: string | null = null;
    let freshPinValue: { body: string; author: string | null } | null = null;
    let pinMigrationAvailable = false;
    if (clubData) {
      const pinQuery = () => supabase.from('chess_clubs').select('pinned_body,pinned_by').eq('id',clubData.id).maybeSingle();
      let pinInfo: Awaited<ReturnType<typeof pinQuery>>;
      const pinRead = async () => {
        if (sameRoom && early) {
          const result = await early.pin;
          if ('failure' in result) throw result.failure;
          return result.value;
        }
        return pinQuery();
      };
      if (cache && snapshot && earlierMembership && user) {
        const earlierPin = wrap(pinRead());
        const authorized = await earlierMembership;
        if (!current()) return false;
        if ('failure' in authorized) { denyMobileAccess(); throw authorized.failure; }
        freshMembership = authorized.value;
        if (freshMembership.error || freshMembership.data?.user_id !== user.id) {
          denyMobileAccess();
          if (freshMembership.error) throw freshMembership.error;
          return false;
        }
        cache.pending.current = false;
        // DMs retain their normal first-open path and independent partner/block checks.
        if (clubData.kind !== 'dm') {
          setMember(true);
          // Warm General can enable its existing control as soon as the current user's
          // membership is verified; the unrelated pin and feed reads may still be pending.
          if (roomSlug === 'chessaz-deutsch' && clubData.slug === roomSlug && voice) setVoiceRoom(clubData.id);
          if (refreshVersion.trace?.current) refreshVersion.tracedSnapshot.current = snapshot.messages;
          setMessages(snapshot.messages); setProfiles(snapshot.profiles);
          setRoster(snapshot.roster); setV2Data(snapshot.v2Data); setPin(snapshot.pin);
          setPinAvailable(Boolean(snapshot.pin));
          // The fresh pin replaces this value below; privileged controls never use cached roles.
          // Do not start the existing catch-up poll ahead of the first full refresh.
          setShowWarm(true);
        } else cache.evict();
        const pinResult = await earlierPin;
        if (!current()) return false;
        if ('failure' in pinResult) throw pinResult.failure;
        pinInfo = pinResult.value;
      } else {
        const membershipRead = async () => {
          if (sameRoom && earlierMembership) {
            const result = await earlierMembership;
            if ('failure' in result) throw result.failure;
            return result.value;
          }
          return readMembership(clubData.id, user!.id);
        };
        // Pin metadata and this player's membership are independent once the room
        // is known. Overlap the two reads on desktop as well as mobile; membership
        // still gates every fresh feed/roster read and the rendered content.
        const [freshPin, membershipInfo] = user
          ? await Promise.all([pinRead(), membershipRead()])
          : [await pinQuery(), undefined] as const;
        pinInfo = freshPin;
        freshMembership = membershipInfo;
      }
      if (!current()) return false;
      if (cache && user && freshMembership && (freshMembership.error || !freshMembership.data)) {
        denyMobileAccess();
        if (freshMembership.error) throw freshMembership.error;
        return false;
      }
      if (pinInfo.error) {
        const code = pinInfo.error.code;
        if (['42703','PGRST204','PGRST205'].includes(code)) {
          if (!warned.has('pin-migration')) { warned.add('pin-migration'); console.warn('Schach-Treff pin unavailable:', code); }
          setPin(null);
          setPinEdit(false);
        } else throw pinInfo.error;
      } else {
        pinMigrationAvailable = true;
        pinnedAuthor = pinInfo.data?.pinned_by ?? null;
        freshPinValue = pinInfo.data?.pinned_body ? { body: pinInfo.data.pinned_body, author: pinnedAuthor } : null;
        setPin(freshPinValue);
      }
    } else setPin(null);
    setPinAvailable(pinMigrationAvailable);
    if (!user || !clubData) { denyMobileAccess(); setModerator(false); setPrivateAdmin(false); setCanRevoke(false); setCanInvite(false); setCanPin(false); setMember(false); setMessages([]); setProfiles([]); setV2Data(null); return false; }
    const membership = freshMembership ?? await readMembership(clubData.id, user.id);
    if (!current()) return false;
    if (membership.error) { denyMobileAccess(); throw membership.error; }
    const staff = ['admin', 'moderator'].includes(membership.data?.role ?? '');
    // The general Schach-Treff, once it is open to invited people only.
    const invitedGeneral = clubData.slug === 'chessaz-deutsch' && clubData.is_open === false;
    const nextRoles = {
      moderator: moderationEnabled && staff,
      privateAdmin: moderationEnabled && membership.data?.role === 'admin' && clubData.kind === 'room' && !clubData.is_open && clubData.slug !== 'chessaz-deutsch',
      canInvite: (Boolean(requested) || invitedGeneral) && staff,
      canPin: pinMigrationAvailable && staff,
    };
    if (moderationEnabled) {
      setModerator(nextRoles.moderator);
      setPrivateAdmin(nextRoles.privateAdmin);
      setCanRevoke(nextRoles.privateAdmin || (invitedGeneral && membership.data?.role === 'admin'));
    }
    setMember(Boolean(membership.data));
    setCanInvite(nextRoles.canInvite);
    setCanPin(nextRoles.canPin);
    setRolesConfirmed(true);
    if (!membership.data) { denyMobileAccess(); setMessages([]); setProfiles([]); setV2Data(null); return false; }
    setVoiceRoom(voice ? clubData.id : null);
    let threaded = v2Enabled;
    // An early feed is usable when it selected at least the columns this room needs.
    const useEarly = sameRoom && early && (speculativeVoice || !voice);
    const settled = async <T,>(read: Promise<{ value: T } | { failure: unknown }>) => {
      const result = await read;
      if ('failure' in result) throw result.failure;
      return result.value;
    };
    const [firstFeed, members] = useEarly && early
      ? await Promise.all([settled(early.feed), settled(early.members)])
      : await Promise.all([feedQuery(clubData.id, threaded, voice), rosterQuery(clubData.id)]);
    if (!current()) return false;
    let feed = firstFeed;
    if (threaded && feed.error && isMissingSchema(feed.error.code)) {
      threaded = false;
      if (!warned.has('v2-migration')) { warned.add('v2-migration'); console.warn('Schach-Treff v2 schema unavailable:', feed.error.code); }
      feed = await feedQuery(clubData.id, false, voice);
      if (!current()) return false;
    }
    if (feed.error) throw feed.error;
    if (members.error) throw members.error;
    const ids = [...new Set([...members.data.map(m => m.user_id), ...feed.data.map(m => m.author_id), ...(pinnedAuthor ? [pinnedAuthor] : [])])];
    const readPeople = async () => {
      const people = ids.length ? await supabase.from('profiles').select('id,username').in('id', ids) : { data: [], error: null };
      if (people.error) throw people.error;
      return people.data;
    };
    const readExtras = () => threaded
      ? loadV2Extras(clubData.id, feed.data.map(m => m.id), feed.data.length >= 50 ? feed.data.at(-1)?.created_at : chatVisibleSince ?? undefined)
      : null;
    // Both consume the authorized fresh feed, not one another. Keep the
    // approved mobile World Chat path; desktop need not wait for profiles first.
    const [profiles, extras] = (!mobileV2 || !worldChat)
      ? await Promise.all([readPeople(), readExtras()])
      : [await readPeople(), await readExtras()] as const;
    if (!current()) return false;
    const nextProfiles = profiles ?? [];
    const nextRoster = members.data.map(m => m.user_id);
    const nextMessages = ([...feed.data].reverse() as ClubMessage[]).filter(m => (voice || m.kind !== 'voice') && (boardEnabled || m.kind !== 'club_board'));
    setV2Data(extras);
    if (refreshVersion.trace?.current) refreshVersion.tracedFresh.current = nextMessages;
    setProfiles(nextProfiles); setRoster(nextRoster); setMessages(nextMessages);
    if (cache && clubData.kind !== 'dm' && membership.data.user_id === user.id) {
      cache.commit({
        clubId: clubData.id, roles: nextRoles, pin: freshPinValue, messages: nextMessages.filter(m => m.kind !== 'club_board'),
        profiles: nextProfiles, roster: nextRoster, v2Data: extras,
      }, epoch);
    }
    return true;
  }, [user, worldChat, v2Enabled, voiceEnabled, mobileV2, refreshVersion]);
  useEffect(() => {
    let active = true;
    let warmRefreshing = false;
    const update = async () => {
      if (warmRefreshing) return;
      warmRefreshing = warmPending.current;
      try { await refresh(); if (active) setError(''); }
      catch (e) {
        const code = (e as { code?: string }).code;
        if (active && code && ['PGRST205', '42P01'].includes(code)) {
          setMissing(true);
          if (!warned.has(code)) { warned.add(code); console.warn('Schach-Treff unavailable:', code); }
        } else if (active) setError(t.error);
      } finally { warmRefreshing = false; if (active) setLoading(false); }
    };
    if (!isLoading) void update();
    const timer = window.setInterval(() => { if (!document.hidden && !isLoading) void update(); }, 12000);
    return () => { active = false; refreshVersion.current++; window.clearInterval(timer); };
  }, [refresh, isLoading, mobileV2]);
  // World Chat is open to every signed-in player: join on first visit instead of asking.
  // The database still allows only the player's own 'member' row in an open club.
  // If joining fails, the join button is shown again.
  const joiningWorld = worldChat && Boolean(user) && !worldJoinFailed;
  useEffect(() => {
    if (!joiningWorld || !user || !clubId || member || isLoading || initialLoading) return;
    const key = user.id + ':' + clubId;
    if (worldJoinAttempt.current === key) return;
    worldJoinAttempt.current = key;
    void (async () => {
      const { error: joinError } = await supabase.from('chess_club_members')
        .insert({ club_id: clubId, user_id: user.id, role: 'member' });
      // 23505: already joined, for example in another tab.
      if (joinError && joinError.code !== '23505') throw joinError;
      await refresh();
    })().catch(() => { setWorldJoinFailed(true); setError(t.error); });
  }, [joiningWorld, user, clubId, member, isLoading, initialLoading, refresh, t.error]);
  // Check only the newest visible message (including replies) between the regular
  // full refreshes. The normal Supabase reads still enforce room membership/RLS;
  // no message data or room activity is broadcast on the presence channel.
  useEffect(() => {
    if (!v2Enabled || isLoading || initialLoading || !clubId || !member || !user?.id) return;
    let active = true;
    let checking = false;
    let latest: string | null | undefined;
    let catchUp = false;
    let retryAt = 0;
    let failures = 0;
    const check = async () => {
      if (!active || checking || document.hidden || !navigator.onLine || Date.now() < retryAt) return;
      checking = true;
      let forced = false;
      try {
        const { data, error } = await supabase.from('chess_club_messages').select('id')
          .eq('club_id', clubId).order('created_at', { ascending: false })
          .order('id', { ascending: false }).limit(1).maybeSingle();
        if (!active) return;
        if (error) throw error;
        const id = data?.id ?? null;
        if (id === latest && !catchUp) { failures = 0; retryAt = 0; return; }
        forced = catchUp;
        catchUp = false;
        const applied = await refresh();
        if (!active) return;
        if (!applied) { catchUp ||= forced; return; }
        failures = 0;
        retryAt = 0;
        latest = id;
        // An open thread reloads in place. A closed thread stays closed.
        setThreadRevision(value => value + 1);
      } catch {
        // Preserve the last successful marker and retry without clearing the UI.
        catchUp ||= forced;
        retryAt = Date.now() + Math.min(12000, 2000 * 2 ** Math.min(++failures, 3));
      } finally {
        checking = false;
      }
    };
    const resume = () => {
      if (document.hidden) return;
      catchUp = true;
      retryAt = 0;
      void check();
    };
    void check();
    const timer = window.setInterval(() => void check(), 2000);
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('online', resume);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('online', resume);
    };
  }, [clubId, isLoading, initialLoading, member, refresh, user?.id]);
  async function perform(action: () => PromiseLike<{ error: unknown }>) {
    setBusy(true); setError('');
    try { const result = await action(); if (result.error) throw result.error; await refresh(); return true; }
    catch (failure) { setError((v2Enabled && refusalMessage(failure, copy2)) || t.error); return false; } finally { setBusy(false); }
  }
  async function send(event: FormEvent) {
    event.preventDefault();
    if (!user || !clubId || !member || busy || !body.trim()) return;
    feedPositionAnchor.current = null;
    if (await perform(() => supabase.from('chess_club_messages').insert({ club_id: clubId, author_id: user.id, body: body.trim() }))) setBody('');
    else if (dmChat) block.reload(); // e.g. blocked from another tab: show the real state in the header and composer
  }
  async function savePin(event: FormEvent) {
    event.preventDefault();
    if (!clubId || !pinAvailable || !canPin || busy) return;
    if (await perform(() => supabase.rpc('set_club_pin', { p_club_id: clubId, p_body: pinDraft }))) setPinEdit(false);
  }
  function openChatAction(action: ModerationAction) {
    chatMenuButton.current?.focus();
    setPinMenu(false);
    setModerationNotice('');
    setModerationAction(action);
  }
  async function toggleReaction(messageId: string, reaction: Reaction, mine: boolean) {
    if (!user || busy) return;
    await perform(() => mine
      ? supabase.from('chess_club_message_reactions').delete().eq('message_id', messageId).eq('user_id', user.id).eq('reaction', reaction)
      : supabase.from('chess_club_message_reactions').insert({ message_id: messageId, user_id: user.id, reaction }));
  }
  async function sendPosition(fen: string, body: string) {
    if (!user || !clubId || !member || !composer) return false;
    feedPositionAnchor.current = null;
    const root = composer.root;
    if (root && !positionRepliesEnabled) return false;
    const sent = await perform(() => supabase.from('chess_club_messages').insert({ club_id: clubId, author_id: user.id, body, fen, ...(root ? { parent_id: root.id } : {}) }));
    // A reply lives in the thread of the original position: show it there.
    if (sent && root) { setThread(root); setThreadRevision(value => value + 1); setThreadScroll(true); }
    return sent;
  }
  function stamp(value: string) {
    const date = new Date(value), now = new Date(), yesterday = new Date(); yesterday.setDate(now.getDate() - 1);
    const time = date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    return date.toDateString() === now.toDateString() ? time : date.toDateString() === yesterday.toDateString() ? `${t.yesterday} ${time}` : `${date.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })} ${time}`;
  }
  if (missing) return null;
  // Guest copy only (this branch is never merged): the card can be looked at while the chat is still open.
  const showInviteCard = !worldChat && !isClub && new URLSearchParams(window.location.search).has('einladung');
  const hasChatActions = canPin || (moderationEnabled && (moderator || privateAdmin));
  // Snapshot flags only determine what to paint. Actual actions consume fresh flags, never these.
  const cachedRoles = rolesConfirmed ? undefined : entry?.roles;
  const showCachedSettings = Boolean(cachedRoles && (cachedRoles.canPin ||
    (moderationEnabled && (cachedRoles.moderator || cachedRoles.privateAdmin))));
  const showCachedInvite = Boolean(cachedRoles?.canInvite);
  const members = profiles.filter(p => roster.includes(p.id));
  const onlineCount = onlineIds?.length ?? null;
  const activeIds = mobileV2 ? new Set(onlineIds ?? recentlyActive(messages, Date.now())) : undefined;
  const mobileOnline = mobileV2 ? members.filter(person => activeIds?.has(person.id)) : [];
  const desktopClubRoom = boardEnabled && desktop && isClub && !dmChat;
  const mobileRoomIdentity = mobileV2 && roomIdentity?.id === clubId ? roomIdentity : null;
  const mobileClubRoom = mobileV2 && isClub && !dmChat && mobileRoomIdentity?.kind !== 'dm';
  const mobileGeneralRoom = mobileV2 && !worldChat && !isClub;
  const loadingClubShell = mobileClubRoom && !isLoading && loading;
  const voiceReady = !loading && voiceEnabled && voiceRoom === clubId;
  // Match the already-visible warm General composer without opening the recorder on cached access.
  const voicePendingInMobileGeneral = !loading && voiceEnabled && mobileV2 && !worldChat && !isClub
    && Boolean(openEntry) && initialLoading && !rolesConfirmed;
  const clubRoomLabel = ({ru:'Клуб', en:'Club', de:'Klub', ua:'Клуб', az:'Klub', tr:'Kulüp'})[language] || 'Klub';
  const namedClubRoom = desktopClubRoom || mobileClubRoom;
  const fallbackRoomName = mobileClubRoom ? mobileRoomIdentity?.name || clubRoomLabel : clubRoomLabel;
  const roomName = isClub ? (dmChat ? dmChat.partnerName : <RoomTitle clubId={clubId} fallback={namedClubRoom ? fallbackRoomName : undefined} viewerId={namedClubRoom ? user?.id ?? null : undefined} />) : t.general;
  // A DM partner I blocked cannot receive messages: say so in the composer instead of letting a send fail.
  const iBlocked = Boolean(dmChat && block.blocked);
  const finishedChallenges = new Set(v2Data?.results.map(result => result.challenge_id) ?? []);
  const v2 = v2Enabled && v2Data ? {
    summary: summarizeReactions(v2Data.reactions, user?.id), replies: v2Data.replyCounts, reactions: v2Data.reactionsAvailable,
    toggle: (id: string, reaction: Reaction, mine: boolean) => void toggleReaction(id, reaction, mine), openThread: setThread,
    fens: v2Data.fens, results: new Map(v2Data.results.map(result => [resultMessageId(result), result])),
    replyPosition: positionRepliesEnabled
      ? (message: ClubMessage, fen: string, flipped: boolean) => setComposer({ fen, root: message, flipped })
      : undefined,
    watch: setViewing,
    kindLabel: (control: string) => {
      const kind = SEEK_CONTROLS.find(item => item.value === control)?.kind;
      return kind === 'bullet' ? copy2.bullet : kind === 'rapid' ? copy1.rapid : copy1.blitz;
    },
  } : undefined;
  const visibleMessages = desktop ? messages : messages.filter(message => message.kind !== 'club_board');
  const timeline = v2 && v2Data?.results.length
    ? mergeTimeline(visibleMessages, v2Data.results, result => ({ id: resultMessageId(result), author_id: '', body: null, created_at: result.completed_at } as ClubMessage))
    : visibleMessages;
  const clubControls = <>
    {dmChat && <button type="button" className="st2-block" disabled={block.busy} onClick={() => void block.toggle()}>{block.blocked ? copy2.unblock : copy2.block}</button>}
    {(canInvite && clubId || showCachedInvite) && <RoomInvite key={clubId + '-' + inviteRevision} clubId={clubId ?? ''} displayOnly={!canInvite || !clubId} />}
    {v2Enabled && !dmChat && !hideRooms && <SeekButton />}
  </>;
  const mobileClubForm = !!user && mobileClubFormOwner === user.id;
  const mobileClubNavigation = mobileClubRoom && <div className="st-mobile-club-navigation">
    <a className="st-mobile-general-back" href="/chat"><ArrowLeft size={17} aria-hidden="true" />{t.general}</a>
    <button type="button" className="st-mobile-clubs-back" data-st-current-section aria-haspopup="dialog" aria-expanded={mobileSheet==='clubs'} onClick={() => setMobileSheet('clubs')}>
      {copy1.myClubs}<ChevronDown size={16} aria-hidden="true" />
    </button>
  </div>;
  return <section className={v2Enabled ? 'schach-treff st-v2' : 'schach-treff'} lang={language==="ua"?"uk":language} data-schach-treff-desktop data-world-chat={worldChat || undefined} onClick={desktop ? selectDesktopRoom : undefined}>
    <ChallengeProvider clubId={clubId} me={user?.id ?? ''} people={profiles} enabled={member} finished={finishedChallenges} mobileV2={mobileV2} activeIds={activeIds}>
    {mobileV2 ? <div className="st-mobile-v2-top" data-st-split-nav={mobileGeneralRoom || undefined}>
      {mobileGeneralRoom && <div className="st-mobile-chat-tabs">
        <a className="st-mobile-active-general" href="/chat" aria-current="page" data-st-current-section={mobileSheet !== 'rooms' || undefined}>{t.general}</a>
        <button type="button" className="st-mobile-room-trigger st-mobile-clubs-entry" data-st-current-section={mobileSheet==='rooms' || undefined} aria-haspopup="dialog" aria-expanded={mobileSheet==='rooms'} onClick={() => setMobileSheet('rooms')}>
          <span><strong>{copy1.myClubs}</strong></span><ChevronDown size={16} aria-hidden="true" />
        </button>
      </div>}
      <div className="st-mobile-v2-title"><h1>{mobileGeneralRoom ? t.general : title}</h1><button type="button" className="st-mobile-v2-more" aria-label={t.more} aria-haspopup="dialog" onClick={() => setMobileSheet('menu')}>⋯</button></div>
      <div className="st-mobile-v2-row" data-st-active-club={mobileClubRoom || undefined} data-st-feed-toolbar={!isClub || undefined}>
        {!mobileGeneralRoom && <button type="button" className="st-mobile-room-trigger" aria-haspopup="dialog" aria-expanded={mobileSheet==='rooms'} onClick={() => setMobileSheet('rooms')}>
          <span><strong>{roomName}</strong>{!mobileClubRoom && <small>{dmChat ? copy2.directChat : isClub ? copy1.myClubs : subtitle}</small>}</span><ChevronDown size={18} aria-hidden="true" />
        </button>}
         {!isClub && !thread && member && !loading && !isLoading && feedPositionJump && <button type="button" className="st-mobile-feed-position-jump"
           aria-label={copy1.jumpToPosition} title={copy1.jumpToPosition}
           onPointerDown={event => { if (document.activeElement === mobileInput.current) event.preventDefault(); }}
           onClick={jumpToFeedPosition}><span className="st-mobile-feed-jump-icons" aria-hidden="true"><MiniBoardIcon />{feedPositionJump === 'up' ? <ArrowUp size={14} /> : <ArrowDown size={14} />}</span><span className="st-mobile-feed-jump-label">{copy1.jumpToPosition}</span></button>}
         <ChallengeButton targetUserId={dmChat?.partnerId} disabled={!member || iBlocked} play />
       </div>
      {member && mobileOnline.length > 0 && <div className="st-mobile-online"><div className="st-mobile-online-label"><span className="st2-online-dot" aria-hidden="true" />{onlineIds === null ? copy1.activeNow : copy1.onlineNow} · {mobileOnline.length}</div><div className="st-mobile-online-list">{mobileOnline.slice(0,12).map(person => <button type="button" key={person.id} aria-label={person.username} onClick={() => setPlayer(person)}><span className="st-mobile-online-avatar" style={nameStyle(person.id)}>{Array.from(person.username)[0]?.toLocaleUpperCase()}</span><span>{person.username}</span></button>)}{mobileOnline.length > 12 && <button type="button" aria-label={t.members} onClick={() => setPanel('members')}>+{mobileOnline.length-12}</button>}</div></div>}
      {(mobileSheet === 'rooms' || mobileSheet === 'clubs') && <MobileSheet title={mobileClubForm ? t.createClub.replace(/^\+\s*/, '') : copy2.roomSwitcher} clubList={mobileGeneralRoom || mobileSheet === 'clubs'}
        headerAction={!worldChat && !mobileClubForm ? generalLink('st-mobile-general st-mobile-picker-general') : undefined}
        closeLabel={t.close} onClose={() => { setMobileClubFormOwner(null); setMobileSheet(null); }}>
        <aside className="st-mobile-rooms" data-st-mobile-picker={!worldChat || undefined}>
          {worldChat && generalLink('st-mobile-general')}
          {!worldChat && user && (mobileRoomList.phase === 'loading' || direct.loading)
            ? <p className="st-mobile-picker-loading" role="status">{t.loading}</p>
            : <>
              <ClubRooms currentClubId={isClub ? clubId : null} heading={copy1.myClubs} key={user?.id ?? 'guest'} mobileList={mobileRoomList} mobileForm={!worldChat ? { open: mobileClubForm, setOpen: open => setMobileClubFormOwner(open ? user?.id ?? null : null) } : undefined} />
              <DirectList currentClubId={clubId} prepared={worldChat ? undefined : direct} />
            </>}
        </aside>
      </MobileSheet>}
      {mobileSheet === 'menu' && <MobileSheet title={roomName} closeLabel={t.close} onClose={() => setMobileSheet(null)}>
        <p className="st-mobile-sheet-meta"><span>{copy1.memberCount(members.length)}</span>{' · '}<span>{mobileOnline.length > 0 && <span className="st2-online-dot" aria-hidden="true" />}{mobileOnline.length} {onlineIds === null ? copy1.activeNow : copy1.onlineNow}</span></p>
        <div className="st-mobile-sheet-rows">{(['members', 'ranking', 'tournaments', 'about'] as const).map(key => key === 'tournaments' && import.meta.env.VITE_SPIELTAG_ENABLED === 'true' ? <Link key={key} to="/spieltag">{t[key]}</Link> : <button type="button" key={key} onClick={() => { setMobileSheet(null); setPanel(key); }}>{t[key]}</button>)}<FeedbackButton /></div>
      </MobileSheet>}
    </div> : <header><h1>{title}</h1>{!worldChat && import.meta.env.VITE_CLUBS_NRW_ENABLED === 'true' && <Link className="st-region-entry" to="/region/nrw" aria-label={regional('NRW-Regionalübersicht öffnen')}>NRW ↗</Link>}<div className="st-menu"><button aria-label={t.more} aria-expanded={menu} onClick={() => setMenu(!menu)}>⋯</button>
      {(v2Enabled || menu) && <nav hidden={!menu} aria-label={t.more}>{(['tournaments', 'members', 'ranking', 'about'] as const).map(key => <button key={key} onClick={() => { setPanel(key); setMenu(false); }}>{t[key]}{key === 'tournaments' && <small>{t.soon}</small>}</button>)}{desktop && v2Enabled && schachspurEnabled && ((member && import.meta.env.VITE_CHESSAZ_PULSE_QA === 'true') || pulseDemo()) && <Suspense fallback={null}><Pulse closeMenu={()=>setMenu(false)}/></Suspense>}{v2Enabled && <FeedbackButton />}</nav>}
    </div></header>}
    {error && (v2Enabled ? <Toast message={error} closeLabel={t.close} onClose={() => setError('')} /> : <p role="alert">{error}</p>)}
    {(isLoading || (loading && !loadingClubShell && !(!warmOnEntry && mobileV2 && !worldChat && !isClub && member && clubId))) ? <p role="status">{t.loading}</p> : showInviteCard ? <InviteOnlyCard /> : !clubId && !loadingClubShell ? worldChat || isClub || error ? <p>{worldChat ? world('unavailable') : t.noClub}</p> : <InviteOnlyCard /> : !member && joiningWorld ? <p role="status">{t.loading}</p> : !member && !loadingClubShell ? <div className="st-surface">{mobileClubNavigation}<p>{worldChat ? world('joinHint') : t.joinHint}</p>{user ? <button disabled={busy} onClick={() => void perform(() => supabase.from('chess_club_members').insert({ club_id: clubId, user_id: user.id, role: 'member' }))}>{t.join}</button> : <Link to={worldChat ? "/profile?returnTo=%2Fworld-chat" : "/profile?returnTo=%2Fchat"}>{t.login}</Link>}</div> :
    <div className={hideRooms && v2Enabled ? 'st-columns st2-no-rooms' : seekInRooms ? 'st-columns st2-seek-in-rooms' : 'st-columns'}>{!hideRooms && <aside className="st-surface st-rooms">{generalLink('st-general-link')}<ClubRooms currentClubId={clubId} heading={v2Enabled ? copy1.myClubs : undefined} />{v2Enabled && <DirectList currentClubId={clubId} prepared={direct} showFailure={false} />}{seekInRooms && <div className="st2-rooms-seek"><SeekButton /></div>}</aside>}
      <section className="st-surface st-chat" inert={mobileV2 && Boolean(thread && v2?.reactions)}>
        {(showCachedSettings || showCachedInvite || (mobileV2 ? mobileClubRoom || hasChatActions || Boolean(dmChat) || canInvite : isClub || hasChatActions || v2Enabled)) && <div className={desktopClubRoom ? "st-chat-header st-club-board-header" : "st-chat-header"}>
          {mobileClubNavigation}
          {/* The rooms column already says "General chat": the feed headline is the room's motto (owner, 13 Nov). */}
          {!mobileV2 && v2Enabled && !isClub && <div className="st2-general-heading">
            {worldChat ? <div className="st2-motto-block">
              <h2 className="st2-general-title st2-general-motto"><span className="st2-sr-only">{title}: </span>{subtitle}</h2>
            </div> : <div className="st2-motto-block">
            <h2 className="st2-general-title st2-general-motto"><span className="st2-sr-only">{t.general}: </span>{copy1.subtitle.split(' ').flatMap((word, index) => [index ? ' ' : '', word.includes('-') ? <span key={index} className="st2-nowrap">{word}</span> : word])}</h2>
            <DachLine />
            </div>}
          </div>}
          {!mobileV2 && v2Enabled && !isClub && <div className="st2-chat-meta">
            <span className="st2-online" aria-label={onlineCount === null ? copy1.onlineNow : `${onlineCount} ${copy1.onlineNow}`} aria-live="polite">
              <span className="st2-online-dot" aria-hidden="true" /><strong>{onlineCount ?? '—'}</strong> {copy1.onlineNow}
            </span>
            {!seekInRooms && <SeekButton />}
          </div>}
          {!isClub && canInvite && clubId && <RoomInvite key={clubId + '-' + inviteRevision} clubId={clubId} iconOnly />}
          {isClub && <>
            {!mobileV2 && <><a className={desktopClubRoom ? "st-back-general st-back-club-board" : "st-back-general"} href="/chat"><ArrowLeft size={16} aria-hidden="true" /><span>{t.general}</span></a>
            <h2>{dmChat ? <span className="st2-dm-title" style={nameStyle(dmChat.partnerId)}>{dmChat.partnerName}</span> : roomName}</h2></>}
            {desktopClubRoom ? <div className="st-club-board-actions">{clubControls}</div> : clubControls}
          </>}
          {(hasChatActions || showCachedSettings) && <div className="st-pin-menu" inert={!hasChatActions} onKeyDown={event => {
            if (event.key === 'Escape' && pinMenu) {
              setPinMenu(false);
              event.currentTarget.querySelector('button')?.focus();
            }
          }}>
            <button type="button" ref={chatMenuButton} aria-label={moderationEnabled ? t.moderation : t.editPin} aria-expanded={hasChatActions && pinMenu} disabled={!hasChatActions} onClick={hasChatActions ? () => setPinMenu(!pinMenu) : undefined}>{mobileV2 ? <Settings2 size={18} aria-hidden="true" /> : '⋯'}</button>
            {hasChatActions && pinMenu && <div className="st-pin-actions">
              {canPin && <button type="button" onClick={() => {
                setPinMenu(false); setPinEdit(true); setPinDraft(pin?.body ?? '');
              }}>{t.editPin}</button>}
              {moderationEnabled && moderator && <button type="button" onClick={() => openChatAction({ kind: 'reports' })}>{t.reports}</button>}
              {moderationEnabled && privateAdmin && <button type="button" onClick={() => openChatAction({ kind: 'clear' })}>{t.clearChat}</button>}
              {moderationEnabled && canRevoke && <button type="button" onClick={() => openChatAction({ kind: 'revoke' })}>{t.revokeInvites}</button>}
            </div>}
          </div>}
        </div>}
        {desktop && !mobileV2 && v2Enabled && !isClub && !worldChat && !dmChat && <WelcomeLine />}
        {clubId && desktop && boardEnabled && member && !dmChat && !worldChat && boardRoom===clubId && <Suspense fallback={<div style={{height:118,flex:'none'}}/>}>
          <ClubBoard key={clubId} club={clubId} lang={language} tick={messages} refresh={refresh} onChooseClub={!isClub && !hideRooms ? () => {
            feedRef.current?.closest('.st-columns')?.querySelector<HTMLElement>('.st-rooms .st-room-list a, .st-rooms .st-room-list .st-create-room')?.focus();
          } : undefined} />
        </Suspense>}
        {pinAvailable && (pin || canPin) && (pinEdit && canPin ? <form onSubmit={savePin} className="st-pin-form">
          <input autoFocus aria-label={t.pinned} value={pinDraft} maxLength={500} onChange={e => setPinDraft(e.target.value)} />
          <button disabled={busy}>{t.pinAction}</button>
          <button type="button" onClick={() => setPinEdit(false)}>{t.cancel}</button>
        </form> : pin && <button type="button" className="st-pin" aria-expanded={pinExpanded}
          title={pinExpanded ? t.showLess : t.showMore} onClick={() => setPinExpanded(!pinExpanded)}>
          <Pin size={15} aria-hidden="true" /><span className="st-pin-title">{t.pinned}</span><span className="st-pin-text">{pin.body}</span>
        </button>)}
        <div className="st-messages" aria-live="polite" ref={feedRef}
          onPointerDown={() => { returningThread.current = null; }}
          onWheel={() => { returningThread.current = null; }}
          onScroll={event => {
          const feed = event.currentTarget;
          const anchor = feedPositionAnchor.current;
          if (anchor && feed.contains(anchor.board)) {
            // The scroll event from a resize can precede ResizeObserver.
            if (feedBoardLayout(feed, anchor.board) !== anchor.layout) return;
            if (Math.abs(feed.scrollTop - anchor.scrollTop) <= 2) return;
            feedPositionAnchor.current = null;
          }
          const layout = feedPositionLayout.current;
          // A resize can emit a scroll before the position observer settles the layout.
          if (layout && (feed.clientHeight !== layout.feedHeight || layout.message.getBoundingClientRect().height !== layout.messageHeight
             || (mobileGeneralMessages && feed.scrollHeight !== layout.scrollHeight))) return;
          followFeed.current = feed.scrollHeight - feed.clientHeight - feed.scrollTop <= 64
            || (mobileV2 && Math.abs(feed.scrollTop - latestFeedScrollTop(feed, true)) <= 2);
        }}>
          {loading ? <p role="status">{t.loading}</p> : !messages.length && !error && <p>{worldChat ? world('empty') : t.empty}</p>}
          <MessageItems messages={timeline} profiles={profiles} me={user?.id} onPlayer={setPlayer} stamp={stamp} moderator={moderator}
            openModeration={setModerationAction} v2={v2} mobileV2={mobileV2} positionRef={mobileV2 ? setLatestPositionMessage : undefined} />
        </div>
        {clubId && member && <>
        {moderationEnabled && moderationNotice && (v2Enabled
          ? <Toast message={moderationNotice} tone="status" closeLabel={t.close} onClose={() => setModerationNotice('')} />
          : <p role="status">{moderationNotice}</p>)}
        {moderationEnabled && moderationAction && <ModerationDialog clubId={clubId} action={moderationAction}
          close={() => setModerationAction(null)} refresh={async () => { await refresh(); }} onNotice={setModerationNotice}
          onRevoked={() => setInviteRevision(value => value + 1)} />}
        {dmChat && <p className="st2-note st2-dm-note">{block.blocked ? copy2.blockedNote : copy2.directChat}</p>}
        {dmOpen.error && (v2Enabled ? <Toast message={dmOpen.error} closeLabel={t.close} onClose={dmOpen.clear} /> : <p role="alert">{dmOpen.error}</p>)}
        </>}
        {(member && clubId || loadingClubShell) && <form className="st-composer" inert={loadingClubShell} onSubmit={loadingClubShell ? undefined : send} autoComplete={mobileV2 ? 'off' : undefined}>
          {/* Desktop: Seek sits in the header (general chat and club rooms) so the input stays wide. The compact
              mobile room view (hideRooms) keeps its approved composer layout. DMs challenge the partner here. */}
          {!mobileV2 && (v2Enabled ? (dmChat ? <ChallengeButton composer targetUserId={dmChat.partnerId} disabled={iBlocked} /> : isClub && hideRooms ? <SeekButton /> : null) : <ChallengeButton composer />)}
          {(!loading || loadingClubShell) && v2Enabled && <PositionTrigger label={copy2.sendPosition} disabled={iBlocked} onClick={() => { if (!loadingClubShell) setComposer({ fen: DEFAULT_POSITION, root: null }); }} />}
          {(voiceReady || voicePendingInMobileGeneral) && <VoiceButton disabled={!voiceReady} onClick={()=>startVoice('')} />}
          {mobileV2 ? <textarea ref={mobileInput} rows={1} aria-label={t.placeholder} name="chat-message" autoComplete="off" autoCorrect="on" spellCheck inputMode="text" enterKeyHint="send" placeholder={iBlocked ? copy2.composerBlocked : t.shortPlaceholder} value={body} onChange={e => setBody(e.target.value)} maxLength={1200} disabled={iBlocked}
            onKeyDown={event => {
              if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
              event.preventDefault();
              if (!busy && !iBlocked && body.trim()) event.currentTarget.form?.requestSubmit();
            }} /> : <input aria-label={t.placeholder} placeholder={iBlocked ? copy2.composerBlocked : hideRooms ? t.shortPlaceholder : t.placeholder} value={body} onChange={e => setBody(e.target.value)} maxLength={1200} required={!v2Enabled} disabled={iBlocked} />}
          <button className="st-send" disabled={busy || iBlocked || !body.trim()}>{t.send}</button>
        </form>}
      </section>
      {clubId && member && v2Enabled && (thread && v2?.reactions
        ? <ThreadPanel key={thread.id} clubId={clubId} root={thread} people={profiles} onClose={() => {
              if (mobileV2) {
                returningThread.current = thread.id;
                followFeed.current = false;
                feedPositionAnchor.current = null;
              }
              setThread(null);
            }} onChanged={() => void refresh()}
            mobile={mobileV2} revision={threadRevision} rootFen={v2.fens.get(thread.id)} scrollToEnd={threadScroll} onScrolled={threadScrolled}
            renderPosition={fen => <PositionMessage fen={fen} size={200} onReply={positionRepliesEnabled ? (fen, flipped) => setComposer({ fen, root: thread, flipped }) : undefined} />} />
        : mobileV2 ? null : hideRooms ? <details className="st-mobile-members" key={clubId}>
            <summary>{copy1.members}</summary>
            <MembersPanel members={members} messages={messages} me={user?.id} onlineIds={onlineIds} onPlayer={setPlayer}
              onMessage={direct.available ? person => void dmOpen.open(person.id) : undefined} />
          </details>
        : <MembersPanel members={members} messages={messages} me={user?.id} onlineIds={onlineIds} onPlayer={setPlayer}
            onMessage={direct.available ? person => void dmOpen.open(person.id) : undefined} />)}
      {clubId && voiceEnabled && voiceRoom === clubId && recordFrom !== null && <Recorder key={clubId} club={clubId} initial={recordFrom} close={()=>startVoice(null)} refresh={refresh}
        published={message => {
          if (message.author_id !== user?.id) return;
          followFeed.current = true;
          setMessages(rows => rows.some(row => row.id === message.id) ? rows : [...rows, message].slice(-50));
        }} />}
      {v2Enabled && composer && (positionRepliesEnabled || !composer.root) && <PositionDialog onVoice={voiceEnabled && voiceRoom === clubId ? fen=>{setComposer(null);startVoice(fen)}:undefined} mobile={mobileV2} initialFen={composer.fen}
        initialFlipped={mobileV2 ? composer.flipped : undefined} reply={Boolean(composer.root)} onSend={sendPosition} onClose={() => setComposer(null)} />}
      {v2Enabled && viewing && <GameViewer game={viewing} onClose={() => setViewing(null)} />}
    </div>}
    <dialog ref={dialog} className={desktop && schachspurEnabled && player ? 'st2-modal schachspur-dialog' : v2Enabled && player ? 'st2-player-dialog' : mobileV2 ? 'st-mobile-sheet' : undefined} aria-labelledby={player ? 'st-player-name' : about ? 'st-about-title' : panel ? 'st-panel-title' : undefined} onCancel={() => { setPanel(null); setPlayer(null); }} onClose={event => { if (!event.currentTarget.open) { setPanel(null); setPlayer(null); } }}>
      {mobileAbout ? <div className="st-mobile-sheet-head"><h2 id="st-about-title">{t.about}</h2><button type="button" aria-label={t.close} onClick={() => setPanel(null)}><X size={20} aria-hidden="true" /></button></div>
        : <button className="st-close" onClick={() => { setPanel(null); setPlayer(null); }}>{t.close}</button>}
      {/* Genuine ratings will be introduced by the future Glicko-2 task; do not display stored placeholder values here. */}
      {player ? <>{desktop && schachspurEnabled ? <Suspense fallback={<><h2 id="st-player-name">{player.username}</h2><p role="status">{t.loading}</p></>}><SchachspurHistory key={player.id} userId={player.id} username={player.username} windowControls/></Suspense> : <PlayerSummary userId={player.id}><header className="st-player-header"><h2 id="st-player-name">{player.username}</h2><p>{t.noLocation}</p></header><dl className="st-player-ratings"><div><dt>{t.blitz}</dt><dd>—</dd></div><div><dt>{t.rapid}</dt><dd>—</dd></div></dl></PlayerSummary>}<div className="st-player-actions"><ChallengeButton targetUserId={player.id} beforeOpen={() => setPlayer(null)} />{v2Enabled && direct.available && player.id !== user?.id && <button type="button" onClick={() => { const id = player.id; setPlayer(null); void dmOpen.open(id); }}>{copy2.writePrivately}</button>}{worldChat && <VorbereitungLink onClick={()=>{setPlayer(null);setPanel(null);}}/>}</div></> : panel === 'tournaments' ? <><h2 id="st-panel-title" className="st2-about-title st2-steel-title">{t.tournamentTitle}</h2><div className="st2-about"><p className="st2-about-lead">{worldChat ? world('tournamentText') : t.tournamentText}</p><button type="button" className="st2-silver" aria-pressed={notify} onClick={() => setNotify(!notify)}>{notify ? t.notified : t.notify}</button></div></> : panel === 'about' ? <>{!mobileAbout && <h2 id="st-about-title" className="st2-about-title">{t.about}</h2>}<AboutCard worldChat={worldChat} />{worldChat && <WorldChatShare label={world('share')} copied={world('linkCopied')} />}</> : panel === 'ranking' ? <><h2 id="st-panel-title" className="st2-about-title st2-steel-title">{t.ranking}</h2><div className="st2-about"><p className="st2-about-lead">{t.rankingSoon}</p></div></> : panel && <><h2 id="st-panel-title" className={mobileV2 ? undefined : 'st2-about-title st2-steel-title'}>{t[panel]}</h2>{v2Enabled ? <MembersPanel members={members} messages={messages} me={user?.id} onlineIds={onlineIds} onPlayer={setPlayer} onMessage={direct.available ? person => { if (!mobileV2) setPanel(null); void dmOpen.open(person.id); } : undefined} /> : <div className="st2-about">{!members.length && !error && <p>{t.noMembers}</p>}{members.map(p => <div className="st-member" key={p.id}><button className="st-name" onClick={() => setPlayer(p)}>{p.username}</button></div>)}</div>}</>}
    </dialog>
    </ChallengeProvider>
  </section>;
}

function WorldChatShare({ label, copied }: { label: string; copied: string }) {
  const [didCopy, setDidCopy] = useState(false);
  const url = new URL('/world-chat', window.location.origin).href;
  return <div className="st2-about-share">
    <input aria-label={label} value={url} readOnly onFocus={event => event.currentTarget.select()} />
    {navigator.clipboard && <button type="button" onClick={() => {
      void navigator.clipboard.writeText(url).then(() => setDidCopy(true), () => setDidCopy(false));
    }}>{label}</button>}
    {didCopy && <span role="status">{copied}</span>}
  </div>;
}

function MobileSheet({ title, closeLabel, onClose, children, headerAction, messageActions = false, clubList = false }: { title: ReactNode; closeLabel: string; onClose: () => void; children: ReactNode; headerAction?: ReactNode; messageActions?: boolean; clubList?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const dialog = ref.current; dialog?.showModal(); return () => { dialog?.close(); }; }, []);
  return <dialog ref={ref} data-st-club-list={clubList || undefined} className={messageActions ? 'st-mobile-sheet st-mobile-message-sheet' : 'st-mobile-sheet'} aria-labelledby="st-mobile-sheet-title" onCancel={onClose} onClose={event => { if (!event.currentTarget.open) onClose(); }}
    onClick={event => {
      if (!messageActions || event.target !== event.currentTarget) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose();
    }}>
    <div className="st-mobile-sheet-head"><h2 id="st-mobile-sheet-title" className={headerAction ? 'st2-sr-only' : undefined}>{title}</h2>{headerAction}<button type="button" aria-label={closeLabel} onClick={onClose}><X size={20} aria-hidden="true" /></button></div>
    {children}
  </dialog>;
}

type V2Items = {
  summary: Map<string, ReactionSummary[]>; replies: Map<string, number>; reactions: boolean;
  toggle: (id: string, reaction: Reaction, mine: boolean) => void; openThread: (message: ClubMessage) => void;
  fens: Map<string, string>; results: Map<string, ChatGameResult>; replyPosition?: (message: ClubMessage, fen: string, flipped: boolean) => void;
  watch: (game: ChatGameResult) => void; kindLabel: (control: string) => string;
};
function MessageItems({ messages, profiles, me, onPlayer, stamp, moderator, openModeration, v2, mobileV2 = false, positionRef }: {
  messages: ClubMessage[]; profiles: Profile[]; me?: string;
  onPlayer: (profile: Profile) => void; stamp: (value: string) => string;
  moderator: boolean; openModeration: (action: ModerationAction) => void; v2?: V2Items; mobileV2?: boolean;
  positionRef?: (message: HTMLElement | null) => void;
}) {
  const boardLang=useOptionalLanguage()?.language||'de';
  const voiceTitle = useVoiceCopy().title;
  const challengeIds = useChallengeMessageIds();
  const t = useSchachTreffCopy();
  const copy = useV2Copy();
  const copy2 = useV2Copy2();
  const [activeTools, setActiveTools] = useState<string | null>(null);
  const latest = messages.at(-1);
  const selected = mobileV2 ? messages.find(message => message.id === activeTools && !message.deleted_at) : undefined;
  const closeActions = () => setActiveTools(null);
  const isSocial = (message: ClubMessage) => Boolean(v2?.reactions && !challengeIds.has(message.id) && message.kind !== 'challenge' && !message.deleted_at && !message.hidden_at);
  const openActions = (message: ClubMessage) => { if (!message.deleted_at) setActiveTools(message.id); };
  const groups: ClubMessage[][] = [];
  for (const message of messages) {
    const previous = groups.at(-1)?.at(-1);
    const date = new Date(message.created_at);
    const previousDate = previous && new Date(previous.created_at);
    const newGroup = !previous || message.kind==='club_board' || previous.kind==='club_board' || previous.author_id !== message.author_id
      || Boolean(v2?.results.has(message.id) || v2?.results.has(previous.id))
      || challengeIds.has(message.id) || challengeIds.has(previous.id)
      || !previousDate || date.toDateString() !== previousDate.toDateString()
      || date.getTime() - previousDate.getTime() < 0
      || date.getTime() - previousDate.getTime() > 5 * 60 * 1000;
    if (newGroup) groups.push([message]);
    else groups[groups.length - 1].push(message);
  }
  return <>{groups.map(group => {
    const own = group[0].author_id === me;
    const finished = v2?.results.get(group[0].id);
    if (v2 && finished) return <div key={group[0].id} className="st-message-group st2-result-group">
      <GameResultCard game={finished} kind={v2.kindLabel(finished.time_control)} onWatch={() => v2.watch(finished)} />
    </div>;
    return <div key={group[0].id} className={own ? 'st-message-group st-message-group-own' : 'st-message-group'}>
      {group.map((row, index) => {
        const message = row.kind === 'voice' && !row.deleted_at ? { ...row, body: voiceTitle } : row;
        const author = profiles.find(profile => profile.id === message.author_id);
        if(row.kind==='club_board' && !row.deleted_at && !row.hidden_at) return <small key={row.id} role="status">{boardLine(boardLang,row.body||'',author?.username||'—')}</small>;
        const first = index === 0;
        const date = new Date(message.created_at);
        const exactTime = date.toLocaleString('de-DE', { dateStyle: 'full', timeStyle: 'medium' });
        const social = isSocial(message);
        const challengeCard = challengeIds.has(message.id) || message.kind === 'challenge';
        const review = message.voice;
        const shownBody = positionBody(message.body, Boolean(v2?.fens.has(message.id)), copy2);
        const summary = v2?.summary.get(message.id) ?? [];
        const messageActions = moderationEnabled && <MessageActions message={message} own={own} moderator={moderator}
          challenge={challengeIds.has(message.id)} open={openModeration} t={t} compact={mobileV2} />;
        return <article key={message.id} data-st-message-id={message.id} ref={message === latest && !message.deleted_at && v2?.fens.has(message.id) ? positionRef : undefined}
          className={['st-message', own && 'st-message-own', !first && 'st-message-grouped'].filter(Boolean).join(' ')}
          title={exactTime} tabIndex={first ? undefined : 0} style={v2 ? nameStyle(message.author_id) : undefined}>
          {first && <span className="st-avatar" aria-hidden="true">{Array.from(author?.username ?? '?')[0]?.toLocaleUpperCase()}</span>}
          <div className="st-message-content">
            {first && <div className="st-message-heading">
              {first && author && <button type="button" className="st-name" onClick={() => onPlayer(author)}>{author.username}</button>}
              <time dateTime={message.created_at}>{stamp(message.created_at)}</time>
              {!mobileV2 && first && !own && <ChallengeButton targetUserId={message.author_id} icon />}
            </div>}
            {mobileV2 ? <div className="st-mobile-message-line">
              {moderationEnabled && message.deleted_at ? <p className="st-moderation-status">{t.deleted}</p>
                : challengeCard ? <div className="st-mobile-card-target" tabIndex={0} aria-label={t.messageActions} aria-haspopup="dialog"
                  onClick={event => { if (!(event.target as Element).closest('button,a,input,textarea,select,summary')) openActions(message); }}
                  onKeyDown={event => { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); openActions(message); } }}><ChallengeMessage messageId={message.id} body={shownBody ?? ''} /></div>
                : <p className="st-mobile-reaction-trigger" role="button" tabIndex={0} aria-haspopup="dialog" aria-expanded={activeTools === message.id}
                  aria-label={shownBody || t.messageActions} onClick={() => openActions(message)}
                  onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openActions(message); } }}><Notation text={shownBody || (v2?.fens.has(message.id) ? t.messageActions : '')} /></p>}
              {!first && <time className="st-mobile-grouped-time" dateTime={message.created_at}>{stamp(message.created_at)}</time>}
            </div> : moderationEnabled && message.deleted_at ? <p className="st-moderation-status">{t.deleted}</p> : <ChallengeMessage messageId={message.id} body={shownBody ?? ''} />}
            {review && !message.deleted_at && <Player review={review}/>}
            {moderationEnabled && message.hidden_at && <p className="st-moderation-status">{t.hiddenMessage}</p>}
            {v2 && !message.deleted_at && v2.fens.get(message.id) && <PositionMessage fen={v2.fens.get(message.id)!} onReply={v2.replyPosition && ((fen, flipped) => v2.replyPosition?.(message, fen, flipped))} />}
            {v2 && social && <>
              <ReactionBar summary={summary} replies={v2.replies.get(message.id) ?? 0}
                onToggle={(reaction, mine) => v2.toggle(message.id, reaction, mine)} onThread={() => v2.openThread(message)} />
              {!mobileV2 && <MessageTools summary={summary} onToggle={(reaction, mine) => v2.toggle(message.id, reaction, mine)} onThread={() => v2.openThread(message)} />}
            </>}
            {!mobileV2 && messageActions}
          </div>
        </article>;
      })}
    </div>;
  })}{selected && <MobileSheet title={t.messageActions} closeLabel={t.close} onClose={closeActions} messageActions>
    {v2 && isSocial(selected) && <>
      <MessageTools summary={v2.summary.get(selected.id) ?? []} onToggle={(reaction, mine) => { closeActions(); v2.toggle(selected.id, reaction, mine); }} />
      <div className="st-mobile-sheet-rows"><button type="button" onClick={() => { closeActions(); v2.openThread(selected); }}>{copy.reply}</button></div>
    </>}
    {selected.author_id !== me && <div className="st-mobile-sheet-rows"><ChallengeButton targetUserId={selected.author_id} beforeOpen={closeActions} /></div>}
    <MessageActions message={selected} own={selected.author_id === me} moderator={moderator} challenge={challengeIds.has(selected.id)}
      open={action => { closeActions(); openModeration(action); }} t={t} inline />
  </MobileSheet>}</>;
}

function RoomInvite({ clubId, displayOnly = false, iconOnly = false }: { clubId: string; displayOnly?: boolean; iconOnly?: boolean }) {
  const t = useSchachTreffCopy();
  const cacheKey = inviteCacheKey(clubId);
  const mounted = useRef(false);
  const remembered = useRef('');
  const inFlight = useRef(false);
  const copyTimer = useRef<number | undefined>(undefined);
  const noteTimer = useRef<number | undefined>(undefined);
  const fallbackInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [fallback, setFallback] = useState('');
  const [note, setNote] = useState('');

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      window.clearTimeout(copyTimer.current);
      window.clearTimeout(noteTimer.current);
    };
  }, []);
  useEffect(() => {
    if (fallback) { fallbackInput.current?.focus(); fallbackInput.current?.select(); }
  }, [fallback]);

  function savedLink(): string | null {
    const valid = (value: string) => {
      try {
        const url = new URL(value);
        return url.origin === window.location.origin
          && /^\/schach-treff\/einladung\/[0-9a-f]{32}$/.test(url.pathname)
          && !url.search && !url.hash;
      } catch { return false; }
    };
    if (valid(remembered.current)) return remembered.current;
    try {
      const stored = window.sessionStorage.getItem(cacheKey);
      if (stored && valid(stored)) { remembered.current = stored; return stored; }
    } catch { /* Disabled or unavailable storage: retain in-memory link. */ }
    return null;
  }

  async function copyInvite() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setCopied(false);
    setFallback('');
    setNote('');
    window.clearTimeout(copyTimer.current);
    window.clearTimeout(noteTimer.current);
    try {
      let link = savedLink();
      if (!link) {
        const { data, error } = await supabase.rpc('create_club_invite', { p_club_id: clubId });
        if (error) throw error;
        if (moderationEnabled && !mounted.current) return;
        if (typeof data !== 'string' || !/^[0-9a-f]{32}$/.test(data)) throw new Error();
        link = window.location.origin + '/schach-treff/einladung/' + data;
        remembered.current = link;
        try { window.sessionStorage.setItem(cacheKey, link); }
        catch { /* Clipboard copying works without storage. */ }
      }
      try {
        await navigator.clipboard.writeText(link);
        setCopied(true);
        copyTimer.current = window.setTimeout(() => setCopied(false), 2500);
      } catch {
        setFallback(link);
      }
    } catch (error) {
      const code = (error as { message?: string }).message;
      setNote(code && Object.hasOwn(t.roomErrors, code)
        ? t.roomErrors[code as keyof typeof t.roomErrors] : t.error);
      if (code === 'invite_limit') noteTimer.current = window.setTimeout(() => setNote(''), 5000);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return <div className="st-invite-control" inert={displayOnly}>
    <button type="button" className={iconOnly ? 'st-invite-trigger st-invite-icon' : 'st-invite-trigger'} title={iconOnly ? t.inviteLink : undefined} disabled={displayOnly || busy}
      aria-label={copied ? t.linkCopied : t.inviteLink} onClick={displayOnly ? undefined : () => void copyInvite()}>
      {copied ? <Check size={16} aria-hidden="true" /> : <Link2 size={16} aria-hidden="true" />}
      <span className="st-invite-label">{copied ? '✓ ' + t.linkCopied : t.inviteLink}</span>
      <span className="st-invite-mobile-status" role="status">{copied ? t.linkCopied : ''}</span>
    </button>
    {note && <p className="st-invite-note" role="status">{note}</p>}
    {fallback && <div className="st-invite-popover" role="group" aria-label={t.inviteLink}>
      <input ref={fallbackInput} value={fallback} readOnly aria-label={t.inviteLink}
        onFocus={event => event.currentTarget.select()} />
      <button type="button" onClick={() => setFallback('')}>{t.close}</button>
    </div>}
  </div>;
}
