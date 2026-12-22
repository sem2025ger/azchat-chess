import { displayPlayerName } from '../../utils/displayPlayerName';
import { useState, type ReactNode } from 'react';
import { Activity, ArrowRight, Calendar, ChevronDown, Crown, Lock, LogOut, MapPin, MoreHorizontal, Play, Settings, Shield, Swords, Target, Trophy, Zap } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { languageOptions } from '../../translations';
import type { MatchStats, PlayerMatchResult } from '../../utils/profileContract';
import './PlayerPassportDesktop.css';
import './MobilePlayerPassportV2.css';

type Mode = 'blitz' | 'rapid' | 'bullet';
export type PassportRatings = Record<Mode, number | null>;
export type RecentGame = {
  result: PlayerMatchResult; opp: string; type: string; date: string;
  playedAt?: string; side?: 'white' | 'black';
};
type Props = {
  desktop?: boolean;
  desktopColumn?: boolean;
  surfaceD?: boolean;
  mobileV2?: boolean;
  username: string; role?: string; countryCode?: string; joinedAt?: string;
  ratings: PassportRatings; ratingsVerified?: boolean; performance: MatchStats; recentGames: RecentGame[];
  onPlay: () => void; onSettings: () => void; onSignOut: () => void | Promise<void>;
};

const i18n = {
  en: { passport:'PLAYER PASSPORT', subtitle:'Your chess identity', player:'PLAYER', member:'MEMBER SINCE', options:'Profile options', settings:'Settings', signout:'Sign out', rating:'RATING CENTER', current:'Current rating', history:'Rating history coming later', next:'YOUR NEXT MOVE', first:'Every great game starts with a first move.', again:'Build your story, one game at a time.', playFirst:'Play your first game', playAgain:'Play again', performance:'PERFORMANCE', last:'Last 10 games', games:'GAMES', recent:'RECENT GAMES', all:'Show all', less:'Show less', empty:'No games yet', emptyInfo:'Your match results will appear here.', vs:'vs', achievements:'ACHIEVEMENTS', achievementsInfo:'Achievements are in development.', tagline:'MADE FOR THE NEXT MOVE', win:'WIN', draw:'DRAW', loss:'LOSS' },
  ru: { passport:'ПАСПОРТ ИГРОКА', subtitle:'Твоя шахматная история', player:'ИГРОК', member:'В ИГРЕ С', options:'Меню профиля', settings:'Настройки', signout:'Выйти', rating:'ЦЕНТР РЕЙТИНГА', current:'Текущий рейтинг', history:'История рейтинга появится позже', next:'ТВОЙ СЛЕДУЮЩИЙ ХОД', first:'Каждая партия начинается с первого хода.', again:'Продолжай свой путь — партия за партией.', playFirst:'Сыграть первую партию', playAgain:'Играть снова', performance:'РЕЗУЛЬТАТЫ', last:'Последние 10 партий', games:'ПАРТИЙ', recent:'ПОСЛЕДНИЕ ПАРТИИ', all:'Показать все', less:'Свернуть', empty:'Партий пока нет', emptyInfo:'Здесь появятся результаты твоих игр.', vs:'против', achievements:'ДОСТИЖЕНИЯ', achievementsInfo:'Система достижений в разработке.', tagline:'ВСЁ НАЧИНАЕТСЯ С ХОДА', win:'ПОБЕДА', draw:'НИЧЬЯ', loss:'ПОРАЖЕНИЕ' },
  az: { passport:'OYUNÇU PASPORTU', subtitle:'Sənin şahmat hekayən', player:'OYUNÇU', member:'ÜZVLÜK İLİ', options:'Profil menyusu', settings:'Ayarlar', signout:'Çıxış', rating:'REYTİNQ MƏRKƏZİ', current:'Cari reytinq', history:'Reytinq tarixi daha sonra gələcək', next:'NÖVBƏTİ GƏDİŞİN', first:'Hər oyun ilk gedişlə başlayır.', again:'Hər oyunla şahmat hekayəni böyüt.', playFirst:'İlk oyununu oyna', playAgain:'Yenidən oyna', performance:'NƏTİCƏLƏR', last:'Son 10 oyun', games:'OYUN', recent:'SON OYUNLAR', all:'Hamısı', less:'Az göstər', empty:'Hələ oyun yoxdur', emptyInfo:'Son oyunların burada görünəcək.', vs:'qarşı', achievements:'NAİLİYYƏTLƏR', achievementsInfo:'Nailiyyətlər bölməsi hazırlanır.', tagline:'HƏR ŞEY BİR GEDİŞLƏ BAŞLAYIR', win:'QƏLƏBƏ', draw:'HEÇ-HEÇƏ', loss:'MƏĞLUBİYYƏT' },
  de: { passport:'SPIELERPASS', subtitle:'Deine Schachidentität', player:'SPIELER', member:'MITGLIED SEIT', options:'Profilmenü', settings:'Einstellungen', signout:'Abmelden', rating:'WERTUNGSZENTRUM', current:'Aktuelle Wertung', history:'Wertungsverlauf folgt später', next:'DEIN NÄCHSTER ZUG', first:'Jede Partie beginnt mit einem Zug.', again:'Spiele weiter, Partie für Partie.', playFirst:'Erste Partie spielen', playAgain:'Weitere Partie spielen', performance:'ERGEBNISSE', last:'Letzte 10 Partien', games:'PARTIEN', recent:'LETZTE PARTIEN', all:'Alle anzeigen', less:'Weniger', empty:'Noch keine Partien', emptyInfo:'Deine Ergebnisse erscheinen hier.', vs:'gegen', achievements:'ERFOLGE', achievementsInfo:'Erfolge sind in Entwicklung.', tagline:'FÜR DEINEN NÄCHSTEN ZUG', win:'SIEG', draw:'REMIS', loss:'NIEDERLAGE' },
  tr: { passport:'OYUNCU PASAPORTU', subtitle:'Satranç hikâyen', player:'OYUNCU', member:'ÜYELİK YILI', options:'Profil menüsü', settings:'Ayarlar', signout:'Çıkış yap', rating:'PUAN MERKEZİ', current:'Güncel puan', history:'Puan geçmişi daha sonra gelecek', next:'SONRAKİ HAMLE', first:'Her oyun ilk hamleyle başlar.', again:'Her oyunla hikâyeni büyüt.', playFirst:'İlk oyununu oyna', playAgain:'Yeniden oyna', performance:'SONUÇLAR', last:'Son 10 oyun', games:'OYUN', recent:'SON OYUNLAR', all:'Tümünü gör', less:'Daha az', empty:'Henüz oyun yok', emptyInfo:'Son maçların burada görünecek.', vs:'rakip', achievements:'BAŞARILAR', achievementsInfo:'Başarı sistemi geliştiriliyor.', tagline:'HER ŞEY BİR HAMLEYLE BAŞLAR', win:'GALİBİYET', draw:'BERABERE', loss:'MAĞLUBİYET' },
  ua: { passport:'ПАСПОРТ ГРАВЦЯ', subtitle:'Твоя шахова історія', player:'ГРАВЕЦЬ', member:'У ГРІ З', options:'Меню профілю', settings:'Налаштування', signout:'Вийти', rating:'ЦЕНТР РЕЙТИНГУ', current:'Поточний рейтинг', history:'Історія рейтингу з’явиться пізніше', next:'ТВІЙ НАСТУПНИЙ ХІД', first:'Кожна партія починається з першого ходу.', again:'Створюй свою історію — партія за партією.', playFirst:'Зіграти першу партію', playAgain:'Грати ще', performance:'РЕЗУЛЬТАТИ', last:'Останні 10 партій', games:'ПАРТІЙ', recent:'ОСТАННІ ПАРТІЇ', all:'Показати всі', less:'Згорнути', empty:'Партій поки немає', emptyInfo:'Тут з’являться результати ігор.', vs:'проти', achievements:'ДОСЯГНЕННЯ', achievementsInfo:'Система досягнень розробляється.', tagline:'УСЕ ПОЧИНАЄТЬСЯ З ХОДУ', win:'ПЕРЕМОГА', draw:'НІЧИЯ', loss:'ПОРАЗКА' },
} as const;

const startingRating = {
  en: 'Starting rating', ru: 'Стартовый рейтинг', az: 'Başlanğıc reytinqi',
  de: 'Startwertung', tr: 'Başlangıç puanı', ua: 'Початковий рейтинг',
} as const;

type PassportLanguage = keyof typeof i18n;
const passportTitles: Record<PassportLanguage, string> = {
  ru: 'Паспорт игрока', ua: 'Паспорт гравця', en: 'Player passport',
  de: 'Spielerpass', az: 'Oyunçu pasportu', tr: 'Oyuncu pasaportu',
};
const modeNames: Record<PassportLanguage, Record<Mode, string>> = {
  ru: { blitz: 'Блиц', rapid: 'Рапид', bullet: 'Пуля' },
  ua: { blitz: 'Бліц', rapid: 'Рапід', bullet: 'Куля' },
  de: { blitz: 'Blitz', rapid: 'Schnellschach', bullet: 'Bullet' },
  az: { blitz: 'Blits', rapid: 'Rapid', bullet: 'Bullet' },
  tr: { blitz: 'Yıldırım', rapid: 'Hızlı', bullet: 'Bullet' },
  en: { blitz: 'Blitz', rapid: 'Rapid', bullet: 'Bullet' },
};

function passportModeName(language: PassportLanguage, mode: Mode) {
  return (modeNames[language] ?? modeNames.en)[mode];
}

const eastSlavicGameCounts = {
  ru: { one: 'Последняя партия', few: 'Последние {n} партии', many: 'Последние {n} партий' },
  ua: { one: 'Остання партія', few: 'Останні {n} партії', many: 'Останніх {n} партій' },
} as const;

function passportRecentCount(language: PassportLanguage, count: number) {
  if (count >= 10) return (i18n[language] ?? i18n.en).last;
  if (language === 'ru' || language === 'ua') {
    const category = new Intl.PluralRules(language === 'ua' ? 'uk' : 'ru').select(count);
    const forms = eastSlavicGameCounts[language];
    return (category === 'one' ? forms.one : category === 'few' ? forms.few : forms.many).replace('{n}', String(count));
  }
  if (language === 'de') return count === 1 ? 'Letzte Partie' : `Letzte ${count} Partien`;
  if (language === 'az') return `Son ${count} oyun`;
  if (language === 'tr') return `Son ${count} oyun`;
  return count === 1 ? 'Last game' : `Last ${count} games`;
}

const resultBadges = {
  win: { score: '1', colors: 'bg-[#235340] text-[#a7edc1]' },
  draw: { score: '½', colors: 'bg-[#3a423d] text-[#e8f0e9]' },
  loss: { score: '0', colors: 'bg-[#522f36] text-[#ffc2cb]' },
} as const;

function passportForm(games: readonly RecentGame[]) {
  // The matches query is newest first. Show the newest ten in reading order.
  return games.slice(0, 10).reverse();
}

function passportScore(result: PlayerMatchResult) {
  return resultBadges[result].score;
}

function passportDate(playedAt: string | undefined, language: string, fallback: string) {
  if (!playedAt || Number.isNaN(Date.parse(playedAt))) return fallback;
  const locale = Object.hasOwn(i18n, language) ? (language === 'ua' ? 'uk' : language) : 'en';
  return new Intl.DateTimeFormat(locale).format(new Date(playedAt));
}

const modes = [
  { id: 'blitz' as const, text:'BLITZ', Icon:Zap, color:'text-amber-300' },
  { id: 'rapid' as const, text:'RAPID', Icon:Target, color:'text-cyan-300' },
  { id: 'bullet' as const, text:'BULLET', Icon:Swords, color:'text-rose-300' },
];

function PassportColumn({ desktop, className, children }: { desktop: boolean; className: string; children: ReactNode }) {
  return desktop ? <div className={className}>{children}</div> : children;
}

export default function MobilePlayerPassport({ desktop = false, desktopColumn = false, surfaceD = false, mobileV2 = false, username, role, countryCode, joinedAt, ratings, ratingsVerified = true, performance, recentGames, onPlay, onSettings, onSignOut }: Props) {
  const { language, setLanguage, t } = useLanguage();
  const words = i18n[language] || i18n.en;
  const v2 = mobileV2 && !desktop;
  const NameHeading = v2 ? 'h2' : 'h1';
  const resultLabel = (result: PlayerMatchResult) => words[result].toLocaleLowerCase(language === 'ua' ? 'uk' : language);
  const [mode, setMode] = useState<Mode>('blitz');
  const rating = ratings[mode];
  const ratingLabel = !v2 ? words.current : !ratingsVerified ? '\u00a0'
    : rating === null ? (startingRating[language] ?? startingRating.en) : words.current;
  const [menuOpen, setMenuOpen] = useState(false);
  const [languagePointerFocus, setLanguagePointerFocus] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const recentLabel = v2 ? passportRecentCount(language, recentGames.length) : words.last;
  const selected = modes.find(item => item.id === mode) || modes[0];
  const total = performance.wins + performance.draws + performance.losses;
  const joinedYear = joinedAt && !Number.isNaN(Date.parse(joinedAt)) ? new Date(joinedAt).getFullYear() : null;
  const name = displayPlayerName(username, 'Guest');
  const results = [
    { label:t('profile.wins'), amount:performance.wins, color:'text-emerald-300' },
    { label:t('profile.draws'), amount:performance.draws, color:'text-neutral-300' },
    { label:t('profile.losses'), amount:performance.losses, color:'text-rose-300' },
  ];

  const heading = v2 && <div className="passport-heading px-1">
    <h1>{passportTitles[language] ?? passportTitles.en}</h1>
    <div className="passport-heading-ornament" aria-hidden="true"><span/><span/><span/></div>
  </div>;

  return (
    <div data-profile-v2={v2 ? '' : undefined} data-surface={surfaceD && (desktop || desktopColumn) ? 'd' : undefined} className={desktop ? 'desktop-player-passport w-full min-w-0 shrink-0 mx-auto text-white' : desktopColumn ? 'passport-desktop-column min-w-0 shrink-0 mx-auto pt-4 pb-4 text-white' : 'md:hidden w-full max-w-[620px] shrink-0 mx-auto px-3 pt-3 pb-8 text-white'}>
      <header className="flex items-center justify-between gap-3 mb-3 px-1">
        {desktopColumn ? heading : <div className="min-w-0 flex items-center gap-3">
          <div className={(v2 ? 'w-11 h-11' : 'w-10 h-10') + ' rounded-[14px] bg-[#16352f] border border-[#72ccb5]/30 flex items-center justify-center text-[#88dcc5]' + (v2 ? ' passport-crown-tile' : '')}>{v2 ? <span className="passport-king relative block" aria-hidden="true">
            <img src="/brand/sidebar-king.svg" alt="" width="38" height="76" className="absolute inset-0 h-full w-full object-fill" />
            <span className="sidebar-king-sheen pointer-events-none absolute inset-0" />
          </span> : <Crown size={22}/>}</div>
          {!v2 && <div className="min-w-0">
            <p className="font-extrabold tracking-[0.10em] text-[12px]">{words.passport}</p>
            <p className="text-[11px] mt-0.5 text-[#9aafa5]">{words.subtitle}</p>
          </div>}
        </div>}
        <div className={desktop ? 'contents' : 'flex shrink-0 items-center gap-2'}>
          {!desktop && !desktopColumn && (
            <label className={'passport-language-control relative flex h-11 min-w-11 items-center justify-center gap-1 rounded-xl border border-white/10 bg-[#17201d] px-2 text-[12px] font-bold text-[#d2ded7] ' +
              (v2 ? 'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-teal-300' : 'focus-within:ring-2 focus-within:ring-teal-300')}
              data-pointer-focus={v2 && languagePointerFocus ? '' : undefined}
              onPointerDown={v2 ? () => setLanguagePointerFocus(true) : undefined}
              onKeyDown={v2 ? () => setLanguagePointerFocus(false) : undefined}
              onBlur={v2 ? () => setLanguagePointerFocus(false) : undefined}>
              <span aria-hidden="true">{language.toUpperCase()}</span>
              <ChevronDown size={14} aria-hidden="true"/>
              <select aria-label={t('settings.changeLanguage')} value={language} onFocus={() => setMenuOpen(false)} onChange={event => {
                const option = languageOptions.find(item => item.id === event.target.value);
                if (option) setLanguage(option.id);
              }} className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
                {languageOptions.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </select>
            </label>
          )}
        <div className="relative shrink-0">
          <button type="button" aria-label={words.options} aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(value => !value)} className="w-11 h-11 rounded-xl border border-white/10 bg-[#17201d] text-[#d2ded7] flex items-center justify-center focus-visible:ring-2 focus-visible:ring-teal-300"><MoreHorizontal size={22}/></button>
          {menuOpen && (
            <div role="menu" className="absolute z-40 right-0 top-12 bg-[#1b2421] border border-white/15 w-44 p-1.5 rounded-xl shadow-xl">
              <button role="menuitem" type="button" onClick={() => {setMenuOpen(false);onSettings();}} className="flex items-center gap-3 w-full min-h-11 px-3 rounded-lg text-sm text-left hover:bg-white/10"><Settings size={16}/>{words.settings}</button>
              <button role="menuitem" type="button" onClick={() => {setMenuOpen(false);void onSignOut();}} className="flex items-center gap-3 w-full min-h-11 px-3 rounded-lg text-sm text-rose-300 text-left hover:bg-rose-500/10"><LogOut size={16}/>{words.signout}</button>
            </div>
          )}
        </div>
        </div>
      </header>
      {!desktopColumn && heading}
      <PassportColumn desktop={desktopColumn} className="passport-desktop-overview">
      <section className="passport-identity relative rounded-[23px] bg-[#141e1a] border border-[#78c3ac]/25 overflow-hidden mb-3 shadow-[0_14px_38px_-24px_rgba(0,0,0,.95)]">
        <div className="absolute inset-0 pointer-events-none" style={{backgroundImage:'radial-gradient(ellipse at 100% 0%,rgba(44,142,120,.25),transparent 62%)'}}/>
        <div className="relative p-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative shrink-0">
              <div className="w-[66px] h-[66px] rounded-[19px] flex items-center justify-center bg-gradient-to-br from-[#364b42] via-[#25322d] to-[#171e1b] border border-white/15 text-[29px] font-black text-[#eadbbd]">{name.charAt(0).toLocaleUpperCase()}</div>
              <span className="absolute -right-1 -bottom-1 bg-[#24604c] border-[3px] border-[#141e1a] rounded-lg w-7 h-7 flex items-center justify-center text-[#b5f5d9]"><Shield size={13}/></span>
            </div>
            <div className="flex-1 min-w-0">
              <NameHeading title={name} className="font-extrabold tracking-tight text-[19px] leading-[1.25] line-clamp-2 break-all">{name}</NameHeading>
              <span className={'mt-2 max-w-full inline-flex items-center truncate px-2.5 py-1 rounded-md bg-[#c6a46a]/10 border border-[#c6a46a]/25 text-[#e4c78a] text-[10px] font-extrabold tracking-[0.09em] uppercase' + (v2 ? ' passport-role-badge' : '')}>{role && role.toLowerCase() !== 'player' ? role : words.player}</span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 mt-3">
            {countryCode && <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#c1d4c9] bg-white/[0.045] border border-white/10 rounded-full px-2.5 py-1.5"><MapPin size={12} className="text-teal-300"/>{countryCode.toUpperCase()}</span>}
            {joinedYear && <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#c1d4c9] bg-white/[0.045] border border-white/10 rounded-full px-2.5 py-1.5"><Calendar size={12} className={v2 ? 'passport-calendar-icon' : 'text-amber-300'}/>{words.member} {joinedYear}</span>}
          </div>
        </div>
        <div className={'h-[2px] bg-gradient-to-r from-[#d4b56c] via-[#67ccb1] to-transparent' + (v2 ? ' passport-identity-line' : '')}/>
      </section>
      <section aria-label={words.rating} className="passport-rating rounded-[22px] p-3.5 bg-[#111a17] border border-white/[0.09] mb-3">
        <h2 className="flex items-center gap-2 text-[12px] font-extrabold tracking-[0.1em] text-[#e6eee8] mb-2.5"><Activity size={16} className="text-[#75d3b4]"/>{words.rating}</h2>
        <div className="grid grid-cols-3 gap-1.5 p-1.5 rounded-xl bg-[#0c1210] border border-white/[0.06]" role="group" aria-label={words.rating}>
          {modes.map(({id,text,Icon}) => (
            <button key={id} type="button" aria-pressed={mode===id} onClick={() => setMode(id)} className={'min-w-0 min-h-11 rounded-[10px] flex items-center justify-center gap-1 font-bold text-[11px] transition-colors focus-visible:ring-2 focus-visible:ring-cyan-300 ' + (mode===id ? 'border border-[#68c5a9]/35 bg-[#25463a] text-[#b4f6d9]' : 'border border-transparent text-[#91a69b] hover:text-white')}><Icon size={14}/>{v2 ? <span>{passportModeName(language, id)}</span> : text}</button>
          ))}
        </div>
        <div className="flex items-end justify-between mt-2.5">
          <div><p className="text-[11px] text-[#a7b9ad]">{ratingLabel}</p><div className="text-[42px] font-extrabold tracking-[-0.06em] tabular-nums leading-tight">{rating ?? 1200}</div></div>
          {!v2 && <div className="mb-2 flex items-center gap-1.5"><selected.Icon size={15} className={selected.color}/><span className="text-[11px] text-[#c1d4c9] font-extrabold">{selected.text}</span></div>}
        </div>
        {!v2 && (
          <div className="text-[11px] text-[#7f968a] mt-2.5 pt-2 border-t border-white/[0.06]">{words.history}</div>
        )}
      </section>
      <section className="passport-next rounded-[22px] bg-gradient-to-br from-[#1e4336] via-[#164131] to-[#12352b] border border-[#86d6b6]/30 p-3.5 mb-3">
        <h2 className="flex items-center gap-2 text-[12px] font-extrabold tracking-[0.1em] text-[#c1f2db]"><Crown size={15}/>{words.next}</h2>
        <p className="mt-1.5 mb-2.5 text-[15px] font-bold leading-snug">{recentGames.length===0 ? words.first : words.again}</p>
        <button type="button" onClick={onPlay} className="min-h-12 w-full rounded-xl bg-[#c8eedc] text-[#102a20] font-extrabold text-[13px] flex items-center justify-center gap-2 transition-transform active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-white"><Play size={16} fill="currentColor"/>{recentGames.length===0 ? words.playFirst : words.playAgain}<ArrowRight size={16}/></button>
      </section>
      </PassportColumn>
      <PassportColumn desktop={desktopColumn} className="passport-desktop-results">
      <section className="passport-performance rounded-[22px] p-3.5 bg-[#111a17] border border-white/[0.09] mb-3">
        <div className="flex justify-between items-center gap-2 mb-3">
          <div><h2 className="text-[12px] font-extrabold tracking-[0.1em] flex items-center gap-2"><Activity size={16} className="text-teal-300"/>{words.performance}</h2><p className="text-[11px] text-[#98aea2] mt-1">{recentLabel}</p></div>
          {!v2 && <div className="rounded-full border border-white/10 bg-white/[0.05] px-2 py-1 text-[11px] text-[#c5d9cb] font-bold tabular-nums">{total} {words.games}</div>}
        </div>
        <div className="grid grid-cols-3 gap-2">
          {results.map((item) => (
            <div key={item.label} className="text-center min-w-0 rounded-xl bg-[#0b120e] border border-white/[0.06] p-2">
              <div className={'truncate text-[11px] font-semibold ' + item.color}>{item.label}</div>
              <div className="text-[23px] text-white font-extrabold tabular-nums mt-1">{item.amount}</div>
            </div>
          ))}
        </div>
        <div className="h-2 w-full rounded-full overflow-hidden bg-[#29322d] mt-3 flex" aria-label={words.performance}>
          {total>0 && <>
            <div style={{width:String((performance.wins/total)*100)+'%'}} className="bg-[#66ca99]"/>
            <div style={{width:String((performance.draws/total)*100)+'%'}} className="bg-[#acbab1]"/>
            <div style={{width:String((performance.losses/total)*100)+'%'}} className="bg-[#eb8b9a]"/>
          </>}
        </div>
        {v2 && recentGames.length > 0 && (
          <div className="passport-form mt-3" role="group" aria-label={recentLabel}>
            {passportForm(recentGames).map((game, i) => (
              <span key={i} role="img" aria-label={resultLabel(game.result)} className={resultBadges[game.result].colors}>
                {passportScore(game.result)}
              </span>
            ))}
          </div>
        )}
        <div className="flex justify-between mt-2 text-[11px] font-semibold"><span className="text-[#9db1a3]">{t('profile.winRate')}</span><span className="tabular-nums text-white">{total>0 ? performance.rate : 0}%</span></div>
      </section>
      <section className="passport-recent mb-3">
        <div className="flex items-center justify-between px-1 mb-2">
          <h2 className="flex items-center gap-2 text-[12px] tracking-[0.10em] font-extrabold"><Swords size={16} className="text-[#c8d9ce]"/>{words.recent}</h2>
          {recentGames.length>3 && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(value=>!value)} className="min-h-11 flex items-center gap-1 text-[12px] font-bold text-[#84dbbc]">{expanded?words.less:words.all}<ChevronDown size={15} className={expanded?'rotate-180':''}/></button>}
        </div>
        {recentGames.length===0 ? (
          <div className="flex gap-3 items-center p-3.5 rounded-[18px] border border-dashed border-white/15 bg-[#131b17]">
            <div className="w-10 h-10 shrink-0 rounded-xl bg-white/[0.04] flex items-center justify-center"><Swords size={18} className="text-[#8aa398]"/></div>
            <div><p className="font-bold text-[13px]">{words.empty}</p><p className="text-[11px] text-[#9aada0] mt-1">{words.emptyInfo}</p></div>
          </div>
        ) : (
          <div className="space-y-2">
            {(expanded?recentGames:recentGames.slice(0,3)).map((game,i)=>(
              <div key={i} className="min-w-0 flex items-center gap-3 p-3 bg-[#151e19] border border-white/[0.075] rounded-[16px]">
                <span role={v2 ? 'img' : undefined} aria-label={v2 ? resultLabel(game.result) : undefined} title={v2 ? resultLabel(game.result) : undefined}
                  className={'shrink-0 w-[52px] min-h-10 rounded-xl flex items-center justify-center text-[9px] font-extrabold ' + resultBadges[game.result].colors}>
                  {v2 ? passportScore(game.result) : words[game.result]}
                </span>
                {v2 && game.side && <span role="img" aria-label={t(game.side === 'white' ? 'game.white' : 'game.black')}
                  className="passport-side-pawn grid size-[20px] shrink-0 place-items-center" data-side={game.side}>
                  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                    <circle cx="8" cy="3.6" r="2.25"/>
                    <path d="M5 6.4h6v1.7H9.7c.15 1.65 1 2.85 2 3.65v1.02H13v1.73H3v-1.73h1.3v-1.02c1-.8 1.85-2 2-3.65H5z" strokeLinejoin="round"/>
                  </svg>
                </span>}
                <div className="flex-1 min-w-0"><p className="truncate font-bold text-[13px]" title={displayPlayerName(game.opp)}>{words.vs} {displayPlayerName(game.opp)}</p><p className="text-[11px] text-[#9db1a6] mt-1">{v2 ? passportDate(game.playedAt, language, game.date) : game.date}</p></div>
                <span className="shrink-0 px-2 py-1.5 rounded-lg bg-white/[0.05] border border-white/[0.06] font-semibold text-[11px] text-[#dce7dd]">{game.type}</span>
              </div>
            ))}
          </div>
        )}
      </section>
      </PassportColumn>
      {!v2 && <section className="passport-achievements flex items-center gap-3 p-3.5 bg-[#111916] border border-white/[0.085] rounded-[18px] mb-4">
        <div className="shrink-0 w-10 h-10 rounded-xl bg-[#8e6d33]/15 border border-[#d4b36a]/20 flex items-center justify-center"><Trophy size={20} className="text-[#dec482]"/></div>
        <div className="flex-1 min-w-0"><h2 className="text-[12px] font-extrabold tracking-[0.09em]">{words.achievements}</h2><p className="mt-1 text-[11px] leading-5 text-[#9fb0a6]">{words.achievementsInfo}</p></div><Lock size={15} className="shrink-0 text-[#7c9788]"/>
      </section>}
      <footer className="text-center text-[10px] font-bold tracking-[0.1em] text-[#708679] pb-2">{words.tagline}{v2 ? <> · <span className="passport-footer-brand">CHESSAZ.DE</span></> : ' · CHESSAZ.DE'}</footer>
    </div>
  );
}
