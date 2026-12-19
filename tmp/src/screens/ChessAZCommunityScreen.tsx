import { useDesktop } from '../components/schachTreff/useDesktop';
import { observeEditingViewport } from '../utils/observeEditingViewport';
import SchachTreffDesktop from './SchachTreffDesktop';
import { displayPlayerName } from '../utils/displayPlayerName';
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Globe, Users, MessageCircle, Trophy, Loader2, BarChart3, Info } from 'lucide-react';
import { useSchachTreffCopy } from '../components/schachTreff/copy';
import ClubRooms from '../components/schachTreff/ClubRooms';
import { v2Enabled } from '../components/schachTreff/v2/core';
import { useV2Copy } from '../components/schachTreff/v2/copy';
import { useV2Copy2 } from '../components/schachTreff/v2/copy2';
import { DirectList } from '../components/schachTreff/v2/Stage2';
import GeneralRoomLink from '../components/schachTreff/GeneralRoomLink';
import './SchachTreffMobileRooms.css';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { supabase } from '../services/supabase';

type Club = { id: string; name: string; description: string };
import { MessageActions, ModerationDialog, type ClubMessage, type ModerationAction } from '../components/schachTreff/Moderation';
import { moderationEnabled, useMarkClubRead } from '../components/schachTreff/unread';
type ClubEvent = {
  id: string; title: string; format: 'bullet' | 'blitz' | 'rapid';
  min_players: number; max_players: number; status: string; created_at: string;
};
type Participant = { event_id: string; user_id: string };
type ScheduledTournament = {
  id: string; title: string; format: 'bullet' | 'blitz' | 'rapid';
  min_players: number; max_players: number; status: string;
  registration_opens_at: string; starts_at: string;
};
type TournamentEntry = { tournament_id: string; user_id: string };
type ClubTab = 'discussions' | 'tournaments' | 'members' | 'rating' | 'about';
type ClubMember = { user_id: string; role: string; joined_at: string };
type ClubProfile = { id: string; username: string; rating_blitz: number | null; rating_rapid: number | null; rating_bullet: number | null; country_code: string | null };
const clubTabs = [
  { id: 'discussions', icon: MessageCircle, en: 'Discussions', de: 'Diskussionen', ru: 'Обсуждения' },
  { id: 'tournaments', icon: Trophy, en: 'Tournaments', de: 'Turniere', ru: 'Турниры' },
  { id: 'members', icon: Users, en: 'Members', de: 'Mitglieder', ru: 'Участники' },
  { id: 'rating', icon: BarChart3, en: 'Rating', de: 'Rangliste', ru: 'Рейтинг' },
  { id: 'about', icon: Info, en: 'About', de: 'Über den Club', ru: 'О клубе' }
] as const;
type Words = Record<'welcome' | 'subtitle' | 'join' | 'login' | 'membersOnly' | 'messages' | 'send' |
  'messagePlaceholder' | 'events' | 'create' | 'eventPlaceholder' | 'participate' | 'withdraw' |
  'ready' | 'players' | 'loading' | 'failed' | 'success' | 'emptyMessages' | 'emptyEvents' |
  'noClub' | 'foundation' | 'submit' | 'joined', string>;

const en: Words = {
  welcome: 'ChessAZ Deutsch', subtitle: 'A chess community for German-speaking players',
  join: 'Join community', login: 'Sign in to join the community',
  membersOnly: 'Join the club to see discussions and events',
  messages: 'Club discussion', send: 'Send', messagePlaceholder: 'Write a message to the club…',
  events: 'Club Pulse · event proposals', create: 'Propose event', eventPlaceholder: 'e.g. Blitz tonight?',
  participate: 'I am interested', withdraw: 'Withdraw', ready: 'Enough interested players',
  players: 'players', loading: 'Loading community…', failed: 'Unable to load or save club data. The community database may not be enabled yet.',
  success: 'Saved', emptyMessages: 'No messages yet. Start the conversation.',
  emptyEvents: 'No event proposals yet. Suggest one.',
  noClub: 'The founding club is not configured yet.',
  foundation: 'Event proposals gather players; automatic tournament scheduling is not live yet.',
  submit: 'Publishing…', joined: 'Member'
};
const de: Words = {
  welcome: 'ChessAZ Deutsch', subtitle: 'Die Schach-Community für deutschsprachige Spieler',
  join: 'Community beitreten', login: 'Zum Beitritt anmelden',
  membersOnly: 'Tritt dem Club bei, um Gespräche und Veranstaltungen zu sehen',
  messages: 'Club-Chat', send: 'Senden', messagePlaceholder: 'Schreibe eine Nachricht…',
  events: 'Club Pulse · Event-Vorschläge', create: 'Event vorschlagen', eventPlaceholder: 'z. B. Blitz heute Abend?',
  participate: 'Ich bin dabei', withdraw: 'Zurückziehen', ready: 'Genügend Interessierte',
  players: 'Teilnehmende', loading: 'Community wird geladen…', failed: 'Clubdaten konnten nicht geladen oder gespeichert werden. Die Datenbank ist möglicherweise noch nicht aktiviert.',
  success: 'Gespeichert', emptyMessages: 'Noch keine Nachrichten. Starte das Gespräch.',
  emptyEvents: 'Noch keine Events. Schlage eins vor.',
  noClub: 'Der Gründungsclub ist noch nicht eingerichtet.',
  foundation: 'Event-Vorschläge sammeln Interessierte; die automatische Turnierplanung ist noch nicht aktiv.',
  submit: 'Wird veröffentlicht…', joined: 'Mitglied'
};
const ru: Words = {
  welcome: 'ChessAZ Deutsch', subtitle: 'Шахматное сообщество для немецкоязычных игроков',
  join: 'Вступить в клуб', login: 'Войдите, чтобы вступить в клуб',
  membersOnly: 'Вступите в клуб, чтобы видеть сообщения и события',
  messages: 'Обсуждения клуба', send: 'Отправить', messagePlaceholder: 'Написать сообщение клубу…',
  events: 'Club Pulse · предложения событий', create: 'Предложить событие', eventPlaceholder: 'Например, блиц сегодня вечером?',
  participate: 'Я участвую', withdraw: 'Отменить участие', ready: 'Достаточно участников',
  players: 'участников', loading: 'Загрузка сообщества…', failed: 'Не удалось загрузить или сохранить данные клуба. Возможно, база сообщества ещё не активирована.',
  success: 'Сохранено', emptyMessages: 'Сообщений пока нет. Начните обсуждение.',
  emptyEvents: 'Событий пока нет. Предложите первое.',
  noClub: 'Первый клуб ещё не настроен.',
  foundation: 'Сбор желающих работает отдельно; автоматическое создание турниров пока не подключено.',
  submit: 'Публикация…', joined: 'Участник'
};

/** Mobile v2 owns its viewport; the feed, not the document, scrolls. */
export function MobileV2Viewport({ children }: { children?: ReactNode }) {
  const page = useRef<HTMLDivElement>(null);
  const { search } = useLocation();
  const navigate = useNavigate();
  const room = new URLSearchParams(search).get('club');

  function selectRoom(event: MouseEvent<HTMLDivElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
        event.shiftKey || event.altKey || !(event.target instanceof Element)) return;
    const link = event.target.closest<HTMLAnchorElement>(
      'a.st-mobile-active-general, a.st-mobile-general-back, a.st-mobile-picker-general, .st-mobile-rooms .st-room-list > a',
    );
    if (!link || link.target || link.hasAttribute('download') ||
        link.origin !== window.location.origin || link.pathname !== '/chat') return;
    event.preventDefault();
    if (new URLSearchParams(link.search).get('club') === room) {
      link.closest('dialog')?.close();
      return;
    }
    navigate(link.pathname + link.search);
  }

  useLayoutEffect(() => {
    const root = document.documentElement;
    const stop = observeEditingViewport(
      active => Boolean(active.closest('.st-composer, .st2-thread-form, .st2-position-form, .st-mobile-club-create') && page.current?.contains(active)),
      (height, keyboard) => {
        const current = page.current;
        if (!current) return;
        const nextHeight = height + 'px';
        const layoutChanged = current.hasAttribute('data-st-keyboard') !== keyboard ||
          root.style.getPropertyValue('--st-visible-height') !== nextHeight;
        if (layoutChanged) {
          const feed = current.querySelector<HTMLElement>('.st-messages');
          // The old layout is still in place. Preserve readers' scroll position,
          // but follow the newest message if they were already near the bottom.
          const follow = feed && feed.scrollHeight - feed.clientHeight - feed.scrollTop <= 64;
          current.toggleAttribute('data-st-keyboard', keyboard);
          root.style.setProperty('--st-visible-height', nextHeight);
          if (feed && follow) feed.scrollTop = feed.scrollHeight;
        }
        // A position dialog has its own scroll area and fixed submit button.
        // On keyboard resize, reveal the focused editor inside that area only.
        const active = document.activeElement;
        if (keyboard && layoutChanged && active instanceof HTMLTextAreaElement) {
          const content = active.closest<HTMLElement>('.st2-position-content');
          if (content && current.contains(content)) {
            // In the compact keyboard layout the editors can also scroll
            // inside their own column. Reveal the field from inside out.
            for (const area of [active.closest<HTMLElement>('.st2-position-fields'), content]) {
              if (!area || area.scrollHeight <= area.clientHeight) continue;
              const bounds = area.getBoundingClientRect();
              const field = active.getBoundingClientRect();
              if (field.bottom > bounds.bottom - 4) area.scrollTop += field.bottom - bounds.bottom + 4;
              else if (field.top < bounds.top + 4) area.scrollTop += field.top - bounds.top - 4;
            }
          }
        }
        const route = current.closest('[data-route-scroll]');
        if (route?.scrollTop) route.scrollTop = 0;
        if (document.scrollingElement?.scrollTop) window.scrollTo(0, 0);
      },
    );
    return () => {
      stop();
      root.style.removeProperty('--st-visible-height');
    };
  }, []);
  // Keep the viewport mounted, but never carry messages or drafts between rooms.
  return <div ref={page} className="st-mobile-page st-mobile-v2" onClick={children == null ? selectRoom : undefined}>
    {children ?? <Fragment key={room}><SchachTreffDesktop hideRooms /></Fragment>}
  </div>;
}

export default function ChessAZCommunityScreen() {
  const desktop = useDesktop();
  const t = useSchachTreffCopy();
  const copy = useV2Copy();
  const copy2 = useV2Copy2();
  const [showCommunity, setShowCommunity] = useState(false);
  if (desktop) return <CommunityRouter />;
  if (v2Enabled) return <MobileV2Viewport />;
  const params = new URLSearchParams(window.location.search);
  const club = params.get('club');
  return <div className="st-mobile-page">
    <header className="st-mobile-header"><h1>{t.title}</h1></header>
    <div className="st-mobile-controls">
      <details className="st-mobile-directory" key={club ?? 'general'}>
        <summary><MessageCircle size={18} aria-hidden="true" /><span>{v2Enabled ? copy.myClubs + ' · ' + copy2.direct : t.clubs}</span></summary>
        <aside className="st-mobile-rooms"><GeneralRoomLink label={t.general} search={window.location.search} className="st-mobile-general" />
          <ClubRooms currentClubId={club} heading={v2Enabled ? copy.myClubs : undefined} />
          {v2Enabled && <DirectList currentClubId={club} />}
        </aside>
      </details>
      {!club && <button type="button" className="st-mobile-community" aria-pressed={showCommunity} onClick={() => setShowCommunity(!showCommunity)}>{showCommunity ? t.backGeneral : t.more}</button>}
    </div>
    {!club && showCommunity ? <div className="st-mobile-legacy"><CommunityRouter /></div> : <SchachTreffDesktop hideRooms />}
  </div>;
}
function CommunityRouter() {
  const desktop = useDesktop();
  return desktop ? <SchachTreffDesktop /> : <LegacyCommunityScreen />;
}

function LegacyCommunityScreen() {
  const { language } = useLanguage();
  const t = language === 'de' ? de : language === 'ru' ? ru : en;
  const { user, isLoading: authLoading } = useAuth();
  const [club, setClub] = useState<Club | null>(null);
  const [member, setMember] = useState(false);
  const [messages, setMessages] = useState<ClubMessage[]>([]);
  const [events, setEvents] = useState<ClubEvent[]>([]);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [tournaments, setTournaments] = useState<ScheduledTournament[]>([]);
  const [tournamentEntries, setTournamentEntries] = useState<TournamentEntry[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [activeTab, setActiveTab] = useState<ClubTab>('discussions');
  const [ratingMode, setRatingMode] = useState<'blitz'|'rapid'|'bullet'>('blitz');
  const [members, setMembers] = useState<ClubMember[]>([]);
  const [memberProfiles, setMemberProfiles] = useState<ClubProfile[]>([]);
  const [message, setMessage] = useState('');
  const [eventTitle, setEventTitle] = useState('');
  const [eventFormat, setEventFormat] = useState<'bullet' | 'blitz' | 'rapid'>('blitz');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [moderationAction, setModerationAction] = useState<ModerationAction | null>(null);
  const [moderationNotice, setModerationNotice] = useState('');
  const feed = useRef<HTMLDivElement>(null);
  const role = members.find(row => row.user_id === user?.id)?.role;
  const moderator = role === 'admin' || role === 'moderator';
  const schach = useSchachTreffCopy();
  useMarkClubRead(club?.id ?? null, messages.at(-1)?.id, member && !loading && !authLoading && activeTab === 'discussions', feed, user?.id);

  const refresh = useCallback(async () => {
    const { data: found, error: clubError } = await supabase.from('chess_clubs')
      .select('id,name,description').eq('slug', 'chessaz-deutsch').maybeSingle();
    if (clubError) throw clubError;
    setClub(found as Club | null);
    if (!found || !user) {
      setMember(false); setMessages([]); setEvents([]); setParticipants([]);
      setTournaments([]); setTournamentEntries([]);
      setMembers([]); setMemberProfiles([]);
      return;
    }
    const { data: joined, error: memberError } = await supabase.from('chess_club_members')
      .select('user_id').eq('club_id', found.id).eq('user_id', user.id).maybeSingle();
    if (memberError) throw memberError;
    const active = Boolean(joined);
    setMember(active);
    if (!active) {
      setMessages([]); setEvents([]); setParticipants([]);
      setTournaments([]); setTournamentEntries([]);
      setMembers([]); setMemberProfiles([]);
      return;
    }
    const [messageResult, eventResult, tournamentResult, membersResult] = await Promise.all([
      (moderationEnabled
        ? supabase.from('chess_club_messages').select('id,author_id,body,created_at,kind,deleted_at,hidden_at')
        : supabase.from('chess_club_messages').select('id,author_id,body,created_at'))
        .eq('club_id', found.id).order('created_at', { ascending: false }).limit(50),
      supabase.from('chess_club_events')
        .select('id,title,format,min_players,max_players,status,created_at')
        .eq('club_id', found.id).order('created_at', { ascending: false }).limit(30),
      supabase.from('chess_club_tournaments')
        .select('id,title,format,min_players,max_players,status,registration_opens_at,starts_at')
        .eq('club_id', found.id).eq('status', 'scheduled')
        .gte('starts_at', new Date().toISOString()).order('starts_at').limit(30),
      supabase.from('chess_club_members').select('user_id,role,joined_at')
        .eq('club_id', found.id).order('joined_at', { ascending: true }).limit(200)
    ]);
    if (messageResult.error) throw messageResult.error;
    if (eventResult.error) throw eventResult.error;
    if (tournamentResult.error) throw tournamentResult.error;
    if (membersResult.error) throw membersResult.error;
    const memberRows = (membersResult.data ?? []) as ClubMember[];
    setMembers(memberRows);
    if (memberRows.length) {
      const { data, error } = await supabase.from('profiles')
        .select('id,username,rating_blitz,rating_rapid,rating_bullet,country_code')
        .in('id', memberRows.map(m => m.user_id));
      if (error) throw error;
      setMemberProfiles((data ?? []) as ClubProfile[]);
    } else setMemberProfiles([]);
    const nextTournaments = (tournamentResult.data ?? []) as ScheduledTournament[];
    setTournaments(nextTournaments);
    if (nextTournaments.length) {
      const { data, error: entryError } = await supabase.from('chess_club_tournament_entries')
        .select('tournament_id,user_id').in('tournament_id', nextTournaments.map(e => e.id));
      if (entryError) throw entryError;
      setTournamentEntries((data ?? []) as TournamentEntry[]);
    } else {
      setTournamentEntries([]);
    }
    const nextMessages = (messageResult.data ?? []) as ClubMessage[];
    const nextEvents = (eventResult.data ?? []) as ClubEvent[];
    setMessages([...nextMessages].reverse().filter(row=>row.kind!=='club_board'));
    setEvents(nextEvents);
    if (nextEvents.length) {
      const { data, error: participantError } = await supabase
        .from('chess_club_event_participants').select('event_id,user_id')
        .in('event_id', nextEvents.map(e => e.id));
      if (participantError) throw participantError;
      setParticipants((data ?? []) as Participant[]);
    } else {
      setParticipants([]);
    }
    const ids = [...new Set(nextMessages.map(m => m.author_id))];
    if (ids.length) {
      const { data } = await supabase.from('profiles').select('id,username').in('id', ids);
      setNames(Object.fromEntries((data ?? []).map(p => [p.id, displayPlayerName(p.username)])));
    } else {
      setNames({});
    }
  }, [user]);

  useEffect(() => {
    let active = true;
    const update = async (initial = false) => {
      try {
        await refresh();
        if (active) setError('');
      } catch {
        if (active) setError(t.failed);
      } finally {
        if (active && initial) setLoading(false);
      }
    };
    if (!authLoading) void update(true);
    // Poll only while this screen is visible. Realtime publication is not assumed.
    const timer = window.setInterval(() => {
      if (!authLoading && !document.hidden) void update();
    }, 12000);
    return () => { active = false; window.clearInterval(timer); };
  }, [refresh, authLoading, t.failed]);

  const perform = async (fn: () => PromiseLike<{ error: { message: string } | null }>): Promise<boolean> => {
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await fn();
      if (result.error) throw result.error;
      await refresh();
      setNotice(t.success);
      return true;
    } catch {
      setError(t.failed);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const sendMessage = async (event: FormEvent) => {
    event.preventDefault();
    if (!club || !user || !member || !message.trim() || busy) return;
    const body = message.trim();
    const saved = await perform(() => supabase.from('chess_club_messages')
      .insert({ club_id: club.id, author_id: user.id, body }));
    if (saved) setMessage('');
  };
  const proposeEvent = async (event: FormEvent) => {
    event.preventDefault();
    if (!club || !user || !member || eventTitle.trim().length < 4 || busy) return;
    const title = eventTitle.trim();
    const saved = await perform(() => supabase.from('chess_club_events').insert({
      club_id: club.id, created_by: user.id, title, format: eventFormat,
      min_players: 4, max_players: 16
    }));
    if (saved) setEventTitle('');
  };
  const membershipAction = () => {
    if (!club || !user || busy) return;
    void perform(() => supabase.from('chess_club_members')
      .insert({ club_id: club.id, user_id: user.id, role: 'member' }));
  };
  const toggleParticipation = (item: ClubEvent, participating: boolean) => {
    if (!user || busy) return;
    void perform(() => participating
      ? supabase.from('chess_club_event_participants')
          .delete().eq('event_id', item.id).eq('user_id', user.id)
      : supabase.from('chess_club_event_participants')
          .insert({ event_id: item.id, user_id: user.id }));
  };

  const toggleTournamentEntry = (item: ScheduledTournament, registered: boolean) => {
    if (!user || busy) return;
    void perform(() => registered
      ? supabase.from('chess_club_tournament_entries')
          .delete().eq('tournament_id', item.id).eq('user_id', user.id)
      : supabase.from('chess_club_tournament_entries')
          .insert({ tournament_id: item.id, user_id: user.id }));
  };

  const surface = 'rounded-2xl border border-white/10 bg-neutral-900/75 p-4 md:p-6 shadow-xl';
  const button = 'rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-bold text-neutral-950 disabled:opacity-50';
  const input = 'w-full rounded-xl border border-white/15 bg-neutral-950/80 px-3 py-2.5 text-white outline-none focus:border-amber-400';
  return (
    <div className="w-full min-h-full max-w-7xl mx-auto px-4 py-6 md:px-8 md:py-9 text-white">
      <header className={surface}>
        <div className="flex flex-wrap items-start gap-4">
          <div className="rounded-xl bg-amber-400/10 p-3 text-amber-300"><Globe size={32} /></div>
          <div className="flex-1 min-w-52">
            <h1 className="text-2xl md:text-3xl font-bold text-amber-200">{t.welcome}</h1>
            <p className="mt-1 text-sm text-neutral-300">{t.subtitle}</p>
            <p className="mt-2 text-xs text-neutral-400">{t.foundation}</p>
          </div>
          {member && <span className="rounded-full bg-emerald-800/40 px-3 py-1 text-xs text-emerald-200">{t.joined}</span>}
        </div>
      </header>
      {(loading || authLoading) && <p className="mt-5 flex items-center gap-2"><Loader2 className="animate-spin" size={18} />{t.loading}</p>}
      {error && <p role="alert" className="mt-4 rounded-lg border border-red-500/40 p-3 text-red-200">{error}</p>}
      {notice && <p role="status" className="mt-4 text-emerald-200">{notice}</p>}
      {!loading && !club && !error && <p className="mt-5">{t.noClub}</p>}
      {!loading && club && !member && (
        <section className={`${surface} mt-5 flex items-center justify-between gap-4`}>
          <p className="text-sm text-neutral-300">{user ? t.membersOnly : t.login}</p>
          {user
            ? <button className={button} disabled={busy} onClick={membershipAction}>{t.join}</button>
            : <Link to="/profile?returnTo=%2Fchat" className={button}>{language === 'de' ? 'Anmelden' : language === 'ru' ? 'Войти' : 'Sign in'}</Link>}
        </section>
      )}
      {club && member && !loading && (
        <div className="mt-5 space-y-5">
          <nav role="tablist" aria-label="ChessAZ Deutsch club sections" className="flex gap-2 overflow-x-auto rounded-xl border border-white/10 bg-neutral-900/80 p-2">
            {clubTabs.map(item => {
              const Icon = item.icon;
              return <button type="button" role="tab" key={item.id} id={`club-tab-${item.id}`}
                aria-selected={activeTab === item.id} aria-controls={`club-panel-${item.id}`}
                onClick={() => { setActiveTab(item.id); setError(''); setNotice(''); }}
                className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-300 ${activeTab === item.id ? 'bg-amber-400 text-neutral-950' : 'text-neutral-300 hover:bg-white/10'}`}>
                <Icon size={17} aria-hidden="true" /> {language === 'de' ? item.de : language === 'ru' ? item.ru : item.en}
              </button>;
            })}
          </nav>
          <div id="club-panel-discussions" role="tabpanel" aria-labelledby="club-tab-discussions" hidden={activeTab !== 'discussions'} className={activeTab === 'discussions' ? '' : 'hidden'}>
          <section className={surface} aria-label={t.messages}>
            <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold"><MessageCircle size={20} />{t.messages}</h2>
            {moderationEnabled && moderator && <details className="st-message-actions">
              <summary aria-label={schach.moderation}>⋯</summary>
              <button type="button" onClick={event => {
                event.currentTarget.closest('details')?.removeAttribute('open');
                setModerationAction({ kind: 'reports' });
              }}>{schach.reports}</button>
            </details>}
            <div ref={feed} aria-live="polite" className="mb-4 max-h-[26rem] min-h-48 space-y-3 overflow-y-auto">
              {!messages.length && <p className="text-neutral-400">{t.emptyMessages}</p>}
              {messages.map(item => (
                <article key={item.id} className="rounded-xl border border-white/5 bg-black/30 p-3">
                  <p className="mb-1 text-xs text-amber-200">{names[item.author_id] ?? (item.author_id === user?.id ? t.joined : 'ChessAZ')}
                    <time className="ml-2 text-neutral-500" dateTime={item.created_at}>
                      {new Date(item.created_at).toLocaleString(language === 'de' ? 'de-DE' : 'ru-RU')}
                    </time>
                  </p>
                  <p className="whitespace-pre-wrap break-words text-sm">{moderationEnabled && item.deleted_at ? schach.deleted : item.body}</p>
                  {moderationEnabled && item.hidden_at && <small>{schach.hiddenMessage}</small>}
                  {moderationEnabled && <MessageActions message={item} own={item.author_id === user?.id} moderator={moderator} open={setModerationAction} t={schach} />}
                </article>
              ))}
            </div>
            {moderationEnabled && moderationNotice && <p role="status">{moderationNotice}</p>}
            {moderationEnabled && club && moderationAction && <ModerationDialog clubId={club.id} action={moderationAction}
              close={() => setModerationAction(null)} refresh={refresh} onNotice={setModerationNotice} />}
            <form onSubmit={sendMessage} className="flex gap-2">
              <input aria-label={t.messagePlaceholder} maxLength={1200} required value={message}
                onChange={e => setMessage(e.target.value)} placeholder={t.messagePlaceholder} className={input} />
              <button className={button} disabled={busy || !message.trim()}>{t.send}</button>
            </form>
          </section>
          </div>
          <div id="club-panel-tournaments" role="tabpanel" aria-labelledby="club-tab-tournaments" hidden={activeTab !== 'tournaments'} className={activeTab === 'tournaments' ? 'space-y-5' : 'hidden'}>
          <section className={surface} aria-label={t.events}>
            <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold"><Trophy size={20} />{t.events}</h2>
            <form onSubmit={proposeEvent} className="mb-5 flex flex-col gap-2">
              <input required minLength={4} maxLength={100} aria-label={t.eventPlaceholder}
                value={eventTitle} onChange={e => setEventTitle(e.target.value)}
                placeholder={t.eventPlaceholder} className={input} />
              <div className="flex gap-2">
                <select value={eventFormat} aria-label="Time control" onChange={e => setEventFormat(e.target.value as ClubEvent['format'])}
                  className={`${input} max-w-40`}>
                  <option value="bullet">Bullet</option><option value="blitz">Blitz</option><option value="rapid">Rapid</option>
                </select>
                <button className={`${button} flex-1`} disabled={busy || eventTitle.trim().length < 4}>{t.create}</button>
              </div>
            </form>
            <div className="max-h-[32rem] space-y-3 overflow-y-auto">
              {!events.length && <p className="text-neutral-400">{t.emptyEvents}</p>}
              {events.map(item => {
                const signups = participants.filter(p => p.event_id === item.id);
                const participating = signups.some(p => p.user_id === user?.id);
                return (
                  <article key={item.id} className="rounded-xl border border-white/10 bg-black/30 p-4">
                    <h3 className="font-semibold break-words">{item.title}</h3>
                    <p className="mt-1 flex items-center gap-2 text-xs text-neutral-300">
                      <Users size={14} /> {signups.length}/{item.max_players} {t.players} · {item.format}
                    </p>
                    {signups.length >= item.min_players && <p className="my-2 text-xs text-emerald-200">{t.ready}</p>}
                    <button className="mt-3 rounded-lg border border-amber-300/40 px-3 py-2 text-sm text-amber-200 disabled:opacity-50"
                      disabled={busy || item.status !== 'collecting' || (!participating && signups.length >= item.max_players)}
                      onClick={() => toggleParticipation(item, participating)}>
                      {participating ? t.withdraw : t.participate}
                    </button>
                  </article>
                );
              })}
            </div>
          </section>
          <section className={surface} aria-label="ChessAZ tournament calendar">
            <h2 className="mb-2 flex items-center gap-2 text-lg font-semibold">
              <Trophy size={20} /> {language === 'de' ? 'Turnierkalender' : language === 'ru' ? 'Календарь турниров' : 'Tournament calendar'}
            </h2>
            <p className="mb-4 text-xs text-neutral-400">
              {language === 'de'
                ? 'Geplante Turniere und Anmeldung; automatische Partien und Paarungen sind noch nicht aktiviert.'
                : language === 'ru'
                  ? 'Расписание и запись участников; автоматический запуск партий и жеребьёвка пока не включены.'
                  : 'Upcoming dates and signups; automated games and pairings are not yet enabled.'}
            </p>
            {!tournaments.length && <p className="text-neutral-400">
              {language === 'de' ? 'Noch keine Termine geplant.' : language === 'ru' ? 'Пока нет запланированных турниров.' : 'No tournaments scheduled yet.'}
            </p>}
            <div className="grid gap-3 md:grid-cols-2">
              {tournaments.map(item => {
                const count = tournamentEntries.filter(p => p.tournament_id === item.id).length;
                const registered = tournamentEntries.some(p => p.tournament_id === item.id && p.user_id === user?.id);
                const opened = Date.now() >= Date.parse(item.registration_opens_at);
                const title = language === 'de' ? 'Anmelden' : language === 'ru' ? 'Записаться' : 'Register';
                return (
                  <article key={item.id} className="rounded-xl border border-white/10 bg-black/30 p-4">
                    <h3 className="font-semibold">{item.title}</h3>
                    <p className="mt-1 text-xs text-neutral-300">
                      {new Intl.DateTimeFormat(language === 'de' ? 'de-DE' : language === 'ru' ? 'ru-RU' : 'en-GB',
                        { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Berlin' }).format(new Date(item.starts_at))}
                      {' · Europe/Berlin · '}{item.format} · {count}/{item.max_players}
                    </p>
                    <button type="button" className="mt-3 rounded-lg border border-amber-300/40 px-3 py-2 text-sm text-amber-200 disabled:opacity-50"
                      disabled={busy || (!registered && (!opened || count >= item.max_players))}
                      onClick={() => toggleTournamentEntry(item, registered)}>
                      {registered
                        ? (language === 'de' ? 'Abmelden' : language === 'ru' ? 'Отменить запись' : 'Withdraw')
                        : !opened
                          ? (language === 'de' ? 'Anmeldung noch geschlossen' : language === 'ru' ? 'Регистрация пока закрыта' : 'Registration not open yet')
                          : title}
                    </button>
                  </article>
                );
              })}
            </div>
          </section>
          </div>
          <section id="club-panel-members" role="tabpanel" aria-labelledby="club-tab-members" hidden={activeTab !== 'members'} className={`${surface} ${activeTab !== 'members' ? 'hidden' : ''}`}>
            <h2 className="mb-3 flex items-center gap-2 text-xl font-bold"><Users size={22} />{language === 'de' ? 'Mitglieder' : language === 'ru' ? 'Участники' : 'Members'}</h2>
            <p className="mb-4 text-xs text-neutral-400">{language === 'de' ? 'Maximal 200 Mitglieder werden angezeigt.' : language === 'ru' ? 'Отображаются до 200 участников.' : 'Showing up to 200 members.'}</p>
            {!members.length && <p className="text-neutral-400">{language === 'de' ? 'Noch keine Mitglieder.' : language === 'ru' ? 'Пока нет участников.' : 'No members yet.'}</p>}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{members.map(m => {
              const p = memberProfiles.find(x => x.id === m.user_id);
              return <article key={m.user_id} className="rounded-xl border border-white/10 bg-black/30 p-4">
                <p className="truncate font-semibold">{displayPlayerName(p?.username, language === 'de' ? 'Spieler' : language === 'ru' ? 'Игрок' : 'Player')}</p>
                <p className="mt-1 text-xs text-neutral-400">{m.role}{p?.country_code ? ` · ${p.country_code}` : ''}</p>
                <p className="mt-2 text-xs text-neutral-400">{new Date(m.joined_at).toLocaleDateString(language === 'de' ? 'de-DE' : 'ru-RU')}</p>
              </article>;
            })}</div>
          </section>
          <section id="club-panel-rating" role="tabpanel" aria-labelledby="club-tab-rating" hidden={activeTab !== 'rating'} className={`${surface} ${activeTab !== 'rating' ? 'hidden' : ''}`}>
            <h2 className="mb-3 flex items-center gap-2 text-xl font-bold"><BarChart3 size={22}/>{language === 'de' ? 'Club-Rangliste' : language === 'ru' ? 'Рейтинг клуба' : 'Club ratings'}</h2>
            <p className="mb-4 text-sm text-neutral-400">{language === 'de' ? 'Gespeicherte Profilratings. Keine Turnierergebnisse. 1200 kann ein Startwert sein.' : language === 'ru' ? 'Сохранённые рейтинги профилей, не результаты турниров. 1200 может быть стартовым значением.' : 'Saved player ratings, not tournament results. 1200 may be a starting value.'}</p>
            <div role="group" aria-label="Time control" className="mb-4 flex gap-2">{(['blitz','rapid','bullet'] as const).map(m => <button type="button" key={m} aria-pressed={ratingMode===m} onClick={() => setRatingMode(m)} className={`rounded-lg px-4 py-2 text-sm ${m===ratingMode ? 'bg-amber-400 font-bold text-neutral-950' : 'border border-white/15 text-neutral-300'}`}>{m[0].toUpperCase()+m.slice(1)}</button>)}</div>
            {!memberProfiles.length && <p className="text-neutral-400">{language === 'de' ? 'Noch keine Wertungen.' : language === 'ru' ? 'Нет участников для рейтинга.' : 'No ranked members yet.'}</p>}
            <div className="divide-y divide-white/10 rounded-xl border border-white/10">{memberProfiles.filter(p => p[`rating_${ratingMode}`] != null).sort((a,b) => (b[`rating_${ratingMode}`] ?? 0)-(a[`rating_${ratingMode}`] ?? 0)||a.username.localeCompare(b.username)).map((p,i) => <div key={p.id} className="flex items-center gap-3 p-4"><span className="w-8 font-bold text-amber-200">{i+1}</span><span className="min-w-0 flex-1 truncate">{displayPlayerName(p.username)}</span><strong className="tabular-nums">{p[`rating_${ratingMode}`]}</strong></div>)}</div>
            <p className="mt-4 text-xs text-neutral-400">{language === 'de' ? 'Teilansicht: bis zu 200 Clubmitglieder.' : language === 'ru' ? 'Частичный список: до 200 членов клуба.' : 'Partial list: up to 200 club members.'}</p>
          </section>
          <section id="club-panel-about" role="tabpanel" aria-labelledby="club-tab-about" hidden={activeTab !== 'about'} className={`${surface} ${activeTab !== 'about' ? 'hidden' : ''}`}>
            <h2 className="mb-3 flex items-center gap-2 text-xl font-bold"><Info size={22}/>{language === 'de' ? 'Über den Club' : language === 'ru' ? 'О клубе' : 'About the club'}</h2>
            <p className="max-w-3xl text-neutral-300">{club.description || t.subtitle}</p>
            <div className="mt-5 grid gap-3 sm:grid-cols-2"><div className="rounded-xl border border-white/10 p-4"><p className="text-xs text-neutral-400">{language === 'de' ? 'Sprache' : language === 'ru' ? 'Язык' : 'Language'}</p><p>Deutsch</p></div><div className="rounded-xl border border-white/10 p-4"><p className="text-xs text-neutral-400">{language === 'de' ? 'Schachgemeinschaft' : language === 'ru' ? 'Сообщество' : 'Community'}</p><p>ChessAZ Deutsch</p></div></div>
            <p className="mt-4 text-sm text-neutral-400">{language === 'de' ? 'Automatische Paarungen und Live-Turnierpartien sind noch nicht verfügbar.' : language === 'ru' ? 'Автоматические жеребьёвки и турнирные партии пока не запущены.' : 'Automatic pairings and tournament games are not yet live.'}</p>
          </section>
        </div>
      )}
    </div>
  );
}
