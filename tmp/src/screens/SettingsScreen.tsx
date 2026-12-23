import { useState, useEffect, useRef, useCallback } from 'react';
import { Chess } from 'chess.js';
import { trySettingsPreviewMove } from '../utils/settingsPreviewMove';
import { useThemeContext, type BackgroundTheme, type SoundTheme } from '../context/ThemeContext';
import { playChessSound, preloadChessSounds, setChessSoundMuted } from '../utils/chessSounds';
import { premiumInterfaceThemes } from '../lib/interfaceThemes';
import { BOARD_THEMES, BOARD_THEME_DETAILS, PIECE_STYLES, pieceAssetSrc, type BoardTheme } from '../lib/chessThemes';
import { useLanguage } from '../context/LanguageContext';
import { languageOptions } from '../translations';
import { useNavigate } from 'react-router-dom';
import ChessBoard from '../components/ChessBoard';
import SettingsDesktopV2, { type SettingsPreset } from '../components/settings/SettingsDesktopV2';
import SettingsCommandCenter from '../components/settings/SettingsCommandCenter';
import './SettingsTypography.css';
import { 
  Palette, Globe, Sparkles, Check, Monitor, Volume2, 
  ChevronRight, ArrowLeft, Clock, Grid2X2, RotateCcw, Layout as LayoutIcon
} from 'lucide-react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cx(...inputs: (string | undefined | null | false)[]) {
  return twMerge(clsx(inputs));
}

type SubView = 'main' | 'board' | 'pieces' | 'background' | 'sound' | 'language' | 'presets' | 'time';

const mobileSoundLabels: Record<SoundTheme, string> = {
  Default: 'settings.soundDefault', Soft: 'settings.soundSoft',
  'Soft Full': 'settings.soundSoftFull', 'Soft Deep': 'settings.soundSoftDeep', 'Soft Smooth': 'settings.soundSoftSmooth',
  Classic: 'settings.soundClassic',
  Wood: 'settings.soundWood', 'Wood Soft': 'settings.soundWoodSoft', 'Wood Crisp': 'settings.soundWoodCrisp', Crystal: 'settings.soundCrystal', 'Muted / Off': 'settings.soundMuted',
};

// Offered by desktop Settings v2 only. Other layouts list one of these only while it is the saved choice.
const V2_ONLY_CHOICES = new Set<BoardTheme | SoundTheme>(['Deep Blue', 'Soft Full', 'Soft Deep', 'Soft Smooth', 'Wood Soft', 'Wood Crisp']);

function BoardSwatch({ theme }: { theme: keyof typeof BOARD_THEMES }) {
  const { light, dark } = BOARD_THEMES[theme] ?? BOARD_THEMES['Classic Wood'];
  return <span aria-hidden="true" className="settings-board-swatch">
    {[light, dark, dark, light].map((color, i) => <span key={i} className={color} />)}
  </span>;
}

export default function SettingsScreen() {
  const {
    boardTheme, setBoardTheme,
    pieceTheme, setPieceTheme,
    sound: soundTheme, setSound: setSoundTheme,
    background: savedBackground, setBackground, specialThemesEnabled,
    confirmMobileMoves, setConfirmMobileMoves
  } = useThemeContext();
  const { language, setLanguage, t } = useLanguage();
  const navigate = useNavigate();
  const [phone, setIsMobile] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches
  );
  const [desktopHub, setDesktopHub] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches
  );
  const fixedDesktopTheme = desktopHub && import.meta.env.VITE_SURFACES_D === 'true';
  // Needs palette D as well: v2 has no interface-theme choice because D fixes the desktop theme.
  const settingsV2 = fixedDesktopTheme && import.meta.env.VITE_SETTINGS_DESKTOP_V2 === 'true';
  const background = fixedDesktopTheme ? 'Soft Graphite' : savedBackground;
  const isMobile = phone || desktopHub;
  const [activeSubView, setActiveSubView] = useState<SubView>('main');
  const [desktopSelection, setDesktopSelection] = useState<Exclude<SubView, 'main'>>('board');
  const desktopListRef = useRef<HTMLDivElement>(null);
  const desktopDetailRef = useRef<HTMLDivElement>(null);
  const focusDesktopRow = () => desktopListRef.current?.querySelector<HTMLButtonElement>('[aria-current=true]')?.focus();
  useEffect(() => {
    if (desktopHub && desktopDetailRef.current) desktopDetailRef.current.scrollTop = 0;
  }, [desktopHub, desktopSelection]);
  const mobileViewRef = useRef<HTMLDivElement>(null);
  const previousSubView = useRef<SubView>('main');
  useEffect(() => {
    const previous = previousSubView.current;
    previousSubView.current = activeSubView;
    if (!isMobile || previous === activeSubView) return;
    const view = mobileViewRef.current;
    if (activeSubView === 'main') {
      view?.querySelector<HTMLButtonElement>(`[data-settings-link="${previous}"]`)?.focus();
    } else if (view) {
      view.scrollTop = 0;
      view.querySelector<HTMLButtonElement>('.settings-spoke-back')?.focus({ preventScroll: true });
    }
  }, [activeSubView, isMobile]);
  const [previewGame, setPreviewGame] = useState(() => new Chess());

  const [showSaved, setShowSaved] = useState(false);
  const isFirstRender = useRef(true);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 767px)');
    const desktop = window.matchMedia('(min-width: 1024px)');
    const update = () => {
      setIsMobile(media.matches);
      setDesktopHub(desktop.matches);
    };
    media.addEventListener('change', update);
    desktop.addEventListener('change', update);
    update();
    return () => {
      media.removeEventListener('change', update);
      desktop.removeEventListener('change', update);
    };
  }, []);

  const triggerSaved = () => {
    if (savedTimerRef.current) {
      clearTimeout(savedTimerRef.current);
    }

    setShowSaved(true);

    savedTimerRef.current = setTimeout(() => {
      setShowSaved(false);
      savedTimerRef.current = null;
    }, 2000);
  };

  useEffect(() => {
    return () => {
      if (savedTimerRef.current) {
        clearTimeout(savedTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    triggerSaved();
  }, [boardTheme, pieceTheme, savedBackground, soundTheme]);

  useEffect(() => {
    preloadChessSounds();
  }, []);

  useEffect(() => {
    setChessSoundMuted(soundTheme === 'Muted / Off');
  }, [soundTheme]);

  const handleRestoreDefaults = () => {
    setBoardTheme('Classic Wood');
    setPieceTheme('neo');
    setSoundTheme('Soft');
    // Keep Restore Defaults consistent with the approved initial interface theme.
    setBackground('Soft Graphite');
    setConfirmMobileMoves(false);
    triggerSaved();
  };

  const handlePreviewMove = useCallback((from: string, to: string, promotion = 'q') => {
    const result = trySettingsPreviewMove(previewGame, from, to, promotion);
    if (!result) return false;
    setPreviewGame(result.game);
    // Called in the originating pointer/click gesture, allowing AudioContext resume.
    void playChessSound(result.sound, soundTheme);
    return true;
  }, [previewGame, soundTheme]);

  const handleSoundThemeSelect = (theme: SoundTheme) => {
    const muted = theme === 'Muted / Off';

    setChessSoundMuted(muted);
    setSoundTheme(theme);

    if (!muted) {
      void playChessSound('move', theme);
    }
  };

  const boardThemes = BOARD_THEME_DETAILS.filter(({ id }) => settingsV2 || id === boardTheme || !V2_ONLY_CHOICES.has(id));
  const soundThemes = (Object.keys(mobileSoundLabels) as SoundTheme[])
    .filter(id => settingsV2 || id === soundTheme || !V2_ONLY_CHOICES.has(id));
  const pieceStyles = PIECE_STYLES.filter((style) => style.id === 'neo' || style.id === 'tournament');

  const bgThemes: { id: BackgroundTheme; name: string; class: string }[] = [
    { id: 'Void Black', name: 'Void Black', class: 'bg-[#161512]' },
    { id: 'Deep Space', name: 'Deep Space', class: 'bg-gradient-to-br from-[#1a1c2c] to-black' },
    { id: 'Velvet Gold', name: 'Velvet Gold', class: 'bg-gradient-to-br from-[#2f2210] to-[#0e0a04]' },
    { id: 'Champagne Light', name: 'Champagne Light', class: 'bg-gradient-to-br from-[#f2efe9] to-[#e4dfd4]' },
    { id: 'Coffee Brown', name: 'Coffee Brown', class: 'bg-gradient-to-br from-[#4e342e] to-[#261612]' },
    { id: 'Walnut Dark', name: 'Walnut Dark', class: 'bg-gradient-to-br from-[#432d20] to-[#170e0a]' },
    { id: 'Emerald Night', name: 'Emerald Night', class: 'bg-gradient-to-br from-[#064e3b] to-[#011a14]' },
    { id: 'Royal Blue', name: 'Royal Blue', class: 'bg-gradient-to-br from-[#1e3a8a] to-[#0a0f24]' },
    { id: 'Royal Violet', name: 'Royal Violet', class: 'bg-gradient-to-br from-[#4c1d95] to-[#170833]' },
    { id: 'Obsidian Gold', name: 'Obsidian Gold', class: 'bg-gradient-to-br from-[#1f1a10] to-[#0a0a0a]' },
    ...premiumInterfaceThemes,
  ];

  const premiumBackground = (fixedDesktopTheme || specialThemesEnabled) ? premiumInterfaceThemes.find(theme => theme.id === background) : undefined;

  const presets = [
    { name: 'Classical Pro', board: 'Classic Green', pieces: 'tournament' },
    { name: 'Modern Dark', board: 'Premium Gold', pieces: 'neo' },
    { name: 'Nature Wood', board: 'Classic Wood', pieces: 'tournament' },
  ] satisfies SettingsPreset[];

  const mobileCopy: Record<string, { presets: string; soundGame: string; inPlay: string; confirm: string; hint: string }> = {
    ru: { presets: 'Готовые стили', soundGame: 'Звук и игра', inPlay: 'Настроить в игре', confirm: 'Подтверждать ход', hint: 'Защита от случайного касания' },
    en: { presets: 'Style Presets', soundGame: 'Sound & Game', inPlay: 'Set in Play', confirm: 'Confirm moves', hint: 'Protect against accidental taps' },
    de: { presets: 'Designvorlagen', soundGame: 'Ton und Spiel', inPlay: 'Im Spiel einstellen', confirm: 'Züge bestätigen', hint: 'Schutz vor versehentlichem Tippen' },
    az: { presets: 'Hazır üslublar', soundGame: 'Səs və oyun', inPlay: 'Oyunda tənzimlə', confirm: 'Gedişi təsdiqlə', hint: 'Təsadüfi toxunmanın qarşısını alır' },
    tr: { presets: 'Hazır stiller', soundGame: 'Ses ve oyun', inPlay: 'Oyunda ayarla', confirm: 'Hamleyi onayla', hint: 'Yanlış dokunuşları önler' },
    ua: { presets: 'Готові стилі', soundGame: 'Звук та гра', inPlay: 'Налаштувати у грі', confirm: 'Підтверджувати хід', hint: 'Захист від випадкових торкань' },
  };
  const mobileLabels = mobileCopy[language] || mobileCopy.en;

  const languageName = (code: string, name: string) => isMobile && code === 'az' ? 'Azərbaycan dili' : name;
  const pieceName = (id: string) => id === 'neo' ? 'Merida Flat' : id === 'tournament' ? 'Merida Classic' : PIECE_STYLES.find(style => style.id === id)?.name ?? id;
  const subViewHeader = (title: string, showBack = true) => <SubViewHeader title={title} onBack={showBack ? (desktopHub ? focusDesktopRow : () => setActiveSubView('main')) : undefined} backLabel={isMobile ? t('settings.backToSettings') : undefined} />;

  const openSettingsView = (view: Exclude<SubView, 'main'>) => {
    if (desktopHub) setDesktopSelection(view);
    else setActiveSubView(view);
  };
  const selectedRow = (view: SubView) => desktopHub && desktopSelection === view ? true : undefined;

  const renderMobileView = (view: SubView = activeSubView) => {
    switch (view) {
      case 'board':
        return (
          <div className={cx("settings-spoke animate-fade-in", !isMobile && "space-y-6")}>
            {subViewHeader(t('settings.boardAppearance'), !desktopHub)}
            <div className="settings-choices flex flex-col gap-2 px-2">
              {boardThemes.map((theme) => (
                <button
                  key={theme.id}
                  aria-pressed={isMobile ? boardTheme === theme.id : undefined}
                  onClick={() => setBoardTheme(theme.id as any)}
                  className={cx(
                    "flex items-center justify-between p-4 rounded-2xl border transition-all",
                    boardTheme === theme.id ? "bg-chess-gold/10 border-chess-gold/40 text-chess-gold" : "bg-white/[0.03] border-white/5 text-neutral-400"
                  )}
                >
                  <span className="settings-choice-text font-black uppercase tracking-widest text-sm">
                    {isMobile && <BoardSwatch theme={theme.id} />}{theme.name}
                  </span>
                  {boardTheme === theme.id && <Check size={18} className="text-chess-gold" />}
                </button>
              ))}
            </div>
          </div>
        );
      case 'pieces':
        return (
          <div className={cx("settings-spoke animate-fade-in", !isMobile && "space-y-6")}>
            {subViewHeader(t('settings.pieceStyles'))}
            <div className="settings-piece-choices grid grid-cols-2 gap-3 px-2">
              {pieceStyles.map((style) => (
                <SelectionCard 
                  key={style.id}
                  active={pieceTheme === style.id}
                  onClick={() => setPieceTheme(style.id as any)}
                  exposeSelection={isMobile}
                  title={style.id === 'neo' ? 'Merida Flat' : style.id === 'tournament' ? 'Merida Classic' : style.name}
                  preview={
                    <div className="flex justify-center gap-1">
                      <img src={pieceAssetSrc(style.id, 'wK')} alt={isMobile ? "" : style.name} className="w-8 h-8 object-contain" />
                      <img src={pieceAssetSrc(style.id, 'wQ')} alt={isMobile ? "" : style.name} className="w-8 h-8 object-contain" />
                      <img src={pieceAssetSrc(style.id, 'wN')} alt={isMobile ? "" : style.name} className="w-8 h-8 object-contain" />
                    </div>
                  }
                />
              ))}
            </div>
          </div>
        );
      case 'background':
        return (
          <div className={cx("settings-spoke animate-fade-in", !isMobile && "space-y-6")}>
            {subViewHeader(t('settings.interfaceTheme'))}
            <div className="settings-choices flex flex-col gap-2 px-2">
              {bgThemes.map((bg) => (
                <button
                  key={bg.id}
                  aria-pressed={background === bg.id}
                  onClick={() => setBackground(bg.id)}
                  className={cx(
                    "flex items-center justify-between p-4 rounded-2xl border transition-all",
                    background === bg.id ? "bg-purple-500/10 border-purple-500/40 text-purple-300" : "bg-white/[0.03] border-white/5 text-neutral-400"
                  )}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span aria-hidden="true" className={cx('h-7 w-7 shrink-0 rounded-lg border border-white/25', bg.class)} />
                    <span className="font-black uppercase tracking-widest text-sm">{bg.name}</span>
                  </span>
                  {background === bg.id && <Check size={18} className="text-purple-400" />}
                </button>
              ))}
            </div>
          </div>
        );
      case 'sound':
        return (
          <div className={cx("settings-spoke animate-fade-in", !isMobile && "space-y-6")}>
            {subViewHeader(t('settings.soundThemes'))}
            <div className="settings-choices flex flex-col gap-2 px-2">
              {soundThemes.map((s) => (
                <button
                  key={s}
                  aria-pressed={isMobile ? soundTheme === s : undefined}
                  onClick={() => handleSoundThemeSelect(s)}
                  className={cx(
                    "flex items-center justify-between p-5 rounded-2xl border transition-all",
                    soundTheme === s ? "bg-white/10 border-white/20 text-white" : "bg-white/[0.03] border-white/5 text-neutral-400"
                  )}
                >
                  <span className="font-black uppercase tracking-widest text-sm">{isMobile ? t(mobileSoundLabels[s]) : s}</span>
                  {soundTheme === s && <Check size={18} className="text-chess-gold" />}
                </button>
              ))}
            </div>
          </div>
        );
      case 'language':
        return (
          <div className={cx("settings-spoke animate-fade-in", !isMobile && "space-y-6")}>
            {subViewHeader(t('settings.changeLanguage'))}
            <div className="settings-choices flex flex-col gap-2 px-2">
              {languageOptions.map((lang) => (
                <button
                  key={lang.id}
                  aria-pressed={isMobile ? language === lang.id : undefined}
                  onClick={() => setLanguage(lang.id)}
                  className={cx(
                    "flex items-center gap-4 p-5 rounded-2xl border transition-all",
                    language === lang.id ? "bg-white/10 border-white/20 text-white" : "bg-white/[0.03] border-white/5 text-neutral-400"
                  )}
                >
                  <span className="text-2xl">{lang.flag}</span>
                  <span className="font-black uppercase tracking-widest text-sm flex-1 text-left">{languageName(lang.id, lang.name)}</span>
                  {language === lang.id && <Check size={18} className="text-chess-gold" />}
                </button>
              ))}
            </div>
          </div>
        );
      case 'presets':
        return (
          <div className={cx("settings-spoke animate-fade-in", !isMobile && "space-y-6")}>
            {subViewHeader(mobileLabels.presets)}
            <div className="settings-choices flex flex-col gap-3 px-2">
              {presets.map((p) => (
                <button
                  key={p.name}
                  aria-pressed={isMobile ? boardTheme === p.board && pieceTheme === p.pieces : undefined}
                  onClick={() => {
                    const b = boardThemes.find(bt => bt.name === p.board)?.id;
                    if (b) setBoardTheme(b as any);
                    setPieceTheme(p.pieces as any);
                  }}
                  className={cx(
                    "p-5 rounded-3xl bg-white/[0.03] border border-white/10 text-left flex items-center justify-between group",
                    boardTheme === p.board && pieceTheme === p.pieces ? "border-chess-gold bg-chess-gold/5" : ""
                  )}
                >
                  <div className="flex flex-col gap-1">
                    <span className="text-xs font-black text-white uppercase tracking-widest">{p.name}</span>
                    <span className="text-[0.75rem] text-neutral-500 font-bold uppercase">{p.board} + {isMobile ? pieceName(p.pieces) : p.pieces}</span>
                  </div>
                  <Sparkles size={18} className="text-neutral-700 group-hover:text-chess-gold transition-colors" />
                </button>
              ))}
            </div>
          </div>
        );
      case 'time':
        return (
          <div className="settings-spoke">
            {subViewHeader(t('play.timeControl'))}
            <p className="text-sm text-slate-300">{mobileLabels.inPlay}</p>
          </div>
        );
      default:
        return (
            <div className={cx("settings-hub animate-fade-in px-2 pt-4", !isMobile && "space-y-4")}>
              <div className={cx("settings-hub-section", !isMobile && "space-y-3")}>
                {isMobile && <h2 className="settings-mobile-section-heading px-2">{t('settings.appearance')}</h2>}
                <div className="settings-hub-frame p-[1px] rounded-[2.5rem] settings-section-frame shadow-2xl">
                  <div className={cx("settings-mobile-card rounded-[calc(2.5rem-1px)] p-1.5 h-full", !isMobile && "space-y-1")}>
                  <HubLink 
                    section="board" current={selectedRow('board')} icon={isMobile ? <Grid2X2 size={18} /> : <Palette size={18} />}
                    title={t('settings.boardAppearance')} 
                    value={boardTheme} 
                    onClick={() => openSettingsView('board')}
                    preview={isMobile ? <BoardSwatch theme={boardTheme} /> : <div className={cx("w-6 h-6 rounded-md", boardThemes.find(t => t.id === boardTheme)?.color)} />}
                  />
                  <HubLink 
                    section="pieces" current={selectedRow('pieces')} icon={isMobile ? <span className="settings-knight-icon" /> : <Monitor size={18} />}
                    title={t('settings.pieceStyles')} 
                    value={isMobile ? pieceName(pieceTheme) : pieceTheme.toUpperCase()}
                    onClick={() => openSettingsView('pieces')}
                    preview={<img src={pieceAssetSrc(pieceTheme, 'wK')} alt={isMobile ? "" : "Piece"} className="w-6 h-6 object-contain" />}
                  />
                  {!fixedDesktopTheme && <HubLink
                    section="background" current={selectedRow('background')} icon={<LayoutIcon size={18} />}
                    title={t('settings.interfaceTheme')} 
                    value={background} 
                    onClick={() => openSettingsView('background')}
                    preview={<div className={cx("w-6 h-6 rounded-md border border-white/10", bgThemes.find(t => t.id === background)?.class)} />}
                  />}
                  <HubLink section="presets" current={selectedRow('presets')} icon={<Sparkles size={18} />} title={mobileLabels.presets} onClick={() => openSettingsView('presets')} />
                  </div>
                </div>
              </div>

              <div className={cx("settings-hub-section", !isMobile && "space-y-3")}>
                <h2 className="settings-mobile-section-heading px-2">{mobileLabels.soundGame}</h2>
                <div className="settings-hub-frame p-[1px] rounded-[2.5rem] settings-section-frame shadow-2xl">
                  <div className={cx("settings-mobile-card rounded-[calc(2.5rem-1px)] p-1.5 h-full", !isMobile && "space-y-1")}>
                  <HubLink section="sound" current={selectedRow('sound')} icon={<Volume2 size={18} />} title={t('settings.soundThemes')} value={isMobile ? t(mobileSoundLabels[soundTheme] ?? mobileSoundLabels.Default) : soundTheme.toUpperCase()} onClick={() => openSettingsView('sound')} />
                  <HubLink section={desktopHub ? 'time' : undefined} current={selectedRow('time')} icon={<Clock size={18} />} title={t('play.timeControl')} value={mobileLabels.inPlay} onClick={() => desktopHub ? openSettingsView('time') : navigate('/play')} />
                  <HubLink section="language" current={selectedRow('language')} icon={<Globe size={18} />} title={t('settings.changeLanguage')} value={isMobile ? languageName(language, languageOptions.find(option => option.id === language)?.name ?? language) : language.toUpperCase()} onClick={() => openSettingsView('language')} />
                  <div className={cx("settings-confirm-row", !isMobile && "mx-2 my-2")}>
                    <button type="button" className="settings-mobile-confirm" role="switch" aria-checked={confirmMobileMoves} aria-label={mobileLabels.confirm} aria-describedby={isMobile ? "settings-move-hint" : undefined} onClick={() => setConfirmMobileMoves(!confirmMobileMoves)}>
                      <span className="flex min-w-0 flex-col gap-1">
                        <span className="settings-row-label text-sm font-semibold text-slate-100">{mobileLabels.confirm}</span>
                        <span id={isMobile ? "settings-move-hint" : undefined} className="settings-row-hint text-xs leading-snug text-slate-300">{mobileLabels.hint}</span>
                      </span>
                      <span className="settings-mobile-toggle" aria-hidden="true"><span /></span>
                    </button>
                  </div>
                  </div>
                </div>
              </div>

            <button 
              onClick={handleRestoreDefaults}
              title={isMobile ? t('settings.restoreDefaults') : undefined}
              className="settings-restore-defaults w-full py-5 rounded-3xl bg-white/5 text-neutral-500 font-black text-xs uppercase tracking-[0.3em] italic hover:text-white transition-all shadow-xl active:scale-95"
            >
              {isMobile ? <><RotateCcw size={16} aria-hidden="true" />{t('settings.reset')}</> : t('settings.restoreDefaults')}
            </button>
          </div>
        );
    }
  };

  if (settingsV2) {
    return (
      <div className="settings-v2-canvas">
        <SettingsDesktopV2
          presets={presets}
          presetsLabel={mobileLabels.presets}
          pieces={pieceStyles.map(style => ({ id: style.id, name: pieceName(style.id) }))}
          sounds={soundThemes.map(id => ({ id, label: t(mobileSoundLabels[id]) }))}
          onSound={handleSoundThemeSelect}
          onReset={handleRestoreDefaults}
          saved={showSaved}
        />
      </div>
    );
  }

  if (desktopHub) {
    return (
      <div data-settings-desktop-shared data-surface={fixedDesktopTheme ? 'd' : undefined} data-settings-mobile={specialThemesEnabled && background === 'Champagne Light' ? 'light' : 'dark'} data-premium-theme={premiumBackground?.id} style={premiumBackground ? { background: premiumBackground.gradient } : undefined} className="settings-fixed-workspace min-h-0 h-full w-full flex flex-col items-center overflow-hidden">
        <div className="settings-mobile-view settings-desktop-master-detail" onKeyDown={(event) => {
          if (event.key === 'Escape' && desktopDetailRef.current?.contains(event.target as Node)) {
            event.preventDefault();
            focusDesktopRow();
          }
        }}>
          <div ref={desktopListRef} className="settings-desktop-list">{renderMobileView('main')}</div>
          <div ref={desktopDetailRef} className="settings-desktop-detail" data-settings-board-preview={desktopSelection === 'board' || desktopSelection === 'pieces' || desktopSelection === 'presets' ? true : undefined}>
            {renderMobileView(desktopSelection)}
            {(desktopSelection === 'board' || desktopSelection === 'pieces' || desktopSelection === 'presets') && (
              <div className="settings-desktop-board-preview">
                <ChessBoard game={previewGame} onMove={handlePreviewMove} externalCoordinatesOnDesktop className="!border-none !bg-transparent !shadow-none ring-0" />
              </div>
            )}
          </div>
          <div role="status" className="sr-only">{showSaved && `${t('settings.saved')} ✓`}</div>
        </div>
      </div>
    );
  }

  return (
    <div data-settings-mobile={isMobile ? (specialThemesEnabled && background === 'Champagne Light' ? 'light' : 'dark') : undefined} data-premium-theme={premiumBackground?.id} style={premiumBackground ? { background: premiumBackground.gradient } : undefined} className="settings-fixed-workspace min-h-0 h-full w-full bg-transparent flex flex-col items-center relative overflow-hidden pt-0 px-2 pb-2 md:px-5 md:pb-2 md:pt-1">
      {/* Desktop theme canvas stays neutral; decorative mobile overlays are preserved. */}
      <div className="settings-mobile-decor absolute top-0 right-1/4 w-[600px] h-[600px] bg-chess-gold/5 blur-[120px] rounded-full pointer-events-none" />
      <div className="settings-mobile-decor absolute bottom-0 left-1/4 w-[600px] h-[600px] bg-chess-active/5 blur-[120px] rounded-full pointer-events-none" />

      <div className="settings-fixed-inner w-full max-w-[85rem] z-10 flex flex-col min-h-0 h-full justify-start">
        {!isMobile && <SettingsCommandCenter language={language} />}
                {/* Desktop View: Unified Grid */}
        <div className="settings-desktop-grid hidden lg:grid grid-cols-12 gap-3 xl:gap-5 items-stretch flex-1 min-h-0">
          <div className="settings-options-column col-span-7 flex flex-col justify-between gap-2 xl:gap-3 pr-0 xl:pr-2 min-h-0 h-full">
            {/* Row 1: Board Appearance */}
            <div id="settings-section-board" className="p-[1px] rounded-[2rem] settings-section-frame shadow-xl">
              <section className="settings-preview-matched-surface bg-neutral-900/90 backdrop-blur-3xl rounded-[calc(2rem-1px)] p-4 relative h-full">
                <h2 className="text-sm xl:text-base font-black text-white mb-3 flex items-center gap-3 italic uppercase tracking-tighter">
                  <Palette size={16} className="text-chess-gold" /> {t('settings.boardAppearance')}
                </h2>
                <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-2">
                  {boardThemes.map((theme) => {
                    const colors = BOARD_THEMES[theme.id as keyof typeof BOARD_THEMES];
                    return (
                      <button key={theme.id} onClick={() => setBoardTheme(theme.id as any)} className={cx("flex flex-col items-center gap-1.5 px-2 py-2 rounded-xl border transition-all active:scale-95", boardTheme === theme.id ? "bg-chess-gold/15 border-chess-gold/50 shadow-[0_0_18px_rgba(223,176,98,0.12)]" : "bg-black/20 border-white/5 hover:border-white/15")}>
                        <div className="w-6 h-6 grid grid-cols-2 grid-rows-2 rounded border border-white/10 overflow-hidden shrink-0">
                          <div className={colors?.light || 'bg-white'} />
                          <div className={colors?.dark || 'bg-black'} />
                          <div className={colors?.dark || 'bg-black'} />
                          <div className={colors?.light || 'bg-white'} />
                        </div>
                        <span className={cx("text-[0.7rem] font-black uppercase tracking-[0.1em] text-center whitespace-nowrap leading-tight", boardTheme === theme.id ? "text-chess-gold" : "text-neutral-500 hover:text-neutral-300")}>{theme.name}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>

            {/* Row 2: Piece Styles and Sound Themes */}
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 xl:gap-4">
              {/* Piece Styles */}
              <div id="settings-section-pieces" className="p-[1px] rounded-[2rem] settings-section-frame shadow-xl">
                <section className="settings-preview-matched-surface bg-neutral-900/90 backdrop-blur-3xl rounded-[calc(2rem-1px)] p-4 relative h-full">
                  <h2 className="text-sm xl:text-base font-black text-white mb-3 flex items-center gap-3 italic uppercase tracking-tighter">
                    <Monitor size={16} className="text-chess-active" /> {t('settings.pieceStyles')}
                  </h2>
                  <div className="grid grid-cols-3 gap-2">
                    {pieceStyles.map((style) => (
                      <button key={style.id} onClick={() => setPieceTheme(style.id as any)} className={cx("flex flex-col items-center gap-1.5 p-1.5 rounded-xl border transition-all active:scale-95", pieceTheme === style.id ? "bg-chess-active/10 border-chess-active/40" : "bg-black/20 border-white/5 hover:border-white/20")}>
                        <div className="flex gap-0.5 justify-center">
                          <img src={pieceAssetSrc(style.id, 'wK')} alt={style.name} className="w-5 h-5 object-contain" />
                          <img src={pieceAssetSrc(style.id, 'wN')} alt={style.name} className="w-5 h-5 object-contain" />
                        </div>
                        <span className="text-[0.6rem] font-black uppercase text-neutral-500 text-center leading-tight">{style.name}</span>
                      </button>
                    ))}
                  </div>
                </section>
              </div>

              {/* Sound Themes */}
              <div id="settings-section-sound" className="p-[1px] rounded-[2rem] settings-section-frame shadow-xl">
                <section className="settings-preview-matched-surface bg-neutral-900/90 backdrop-blur-3xl rounded-[calc(2rem-1px)] p-4 relative h-full flex flex-col">
                  <h2 className="text-sm xl:text-base font-black text-white mb-3 flex items-center gap-3 italic uppercase tracking-tighter">
                    <Volume2 size={16} className="text-neutral-400" /> {t('settings.soundThemes')}
                  </h2>
                  <div className="grid grid-cols-2 gap-2 flex-1 content-start">
                    {['Default', 'Soft', 'Classic', 'Wood', 'Crystal', 'Muted / Off'].map(s => (
                      <button key={s} onClick={() => handleSoundThemeSelect(s as any)} className={cx("px-2 py-2 rounded-xl border text-[0.7rem] font-black uppercase tracking-[0.1em] transition-all active:scale-95", soundTheme === s ? "bg-white/10 border-white/20 text-white" : "bg-black/20 border-white/5 text-neutral-600 hover:border-white/15 hover:text-neutral-400")}>{s}</button>
                    ))}
                  </div>
                </section>
              </div>
            </div>

            {/* Row 3: Background Theme */}
            <div id="settings-section-background" className="p-[1px] rounded-[2rem] settings-section-frame shadow-xl">
              <section className="settings-preview-matched-surface bg-neutral-900/90 backdrop-blur-3xl rounded-[calc(2rem-1px)] p-4 relative h-full">
                <h2 className="text-sm xl:text-base font-black text-white mb-3 flex items-center gap-3 italic uppercase tracking-tighter">
                  <LayoutIcon size={16} className="text-purple-400" /> {t('settings.interfaceTheme')}
                </h2>
                <div className="settings-background-options grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2 custom-scrollbar">
                  {bgThemes.map((bg) => (
                    <button key={bg.id} aria-pressed={background === bg.id} onClick={() => setBackground(bg.id)} className={cx("min-w-0 px-1.5 py-1.5 rounded-xl border text-[0.65rem] font-black uppercase tracking-[0.1em] active:scale-95 leading-tight", background === bg.id ? "bg-purple-500/15 border-purple-500/50 text-purple-300" : "bg-black/20 border-white/5 text-neutral-500 hover:bg-black/40 hover:text-neutral-300")}>
                      {bg.name}
                    </button>
                  ))}
                </div>
              </section>
            </div>
          </div>

          <div className="settings-preview-column col-span-5 relative h-full min-h-0">
            <div className="p-[1px] rounded-[2.5rem] settings-section-frame shadow-2xl h-full">
              <div className="settings-preview-matched-surface bg-neutral-900/90 backdrop-blur-3xl rounded-[calc(2.5rem-1px)] p-4 xl:p-5 flex flex-col items-center gap-3 xl:gap-4 h-full">
                <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 min-h-[44px] w-full shrink-0 px-3">
                  <span className={cx("max-w-[80px] text-[0.6rem] font-black text-emerald-400 uppercase tracking-wider leading-tight transition-opacity duration-300", showSaved ? "opacity-100" : "opacity-0")}>
                    {t('settings.saved')} ✓
                  </span>
                  <span className="settings-preview-title min-w-0 break-words text-center text-[0.75rem] xl:text-[0.85rem] font-black uppercase tracking-[0.15em] italic text-transparent bg-clip-text bg-gradient-to-r from-amber-200 via-purple-300 to-cyan-300">{t('settings.livePreview')}</span>
                  <button
                    type="button"
                    aria-controls="settings-preview-board"
                    title={t('settings.resetPreviewPosition')}
                    onClick={() => setPreviewGame(new Chess())}
                    className="settings-preview-refresh inline-flex items-center gap-1 px-2 py-1.5 rounded-xl border text-[0.65rem] font-bold"
                  >
                    <RotateCcw size={14} aria-hidden="true" className="shrink-0" />
                    {t('settings.refreshPreview')}
                  </button>
                </div>
                <div className="settings-preview-stage w-full flex-1 min-h-0 flex items-center justify-center">
                  <div id="settings-preview-board" className="settings-preview-board">
                    <ChessBoard game={previewGame} onMove={handlePreviewMove} externalCoordinatesOnDesktop className="!border-none !bg-transparent !shadow-none ring-0" />
                  </div>
                </div>
                <div className="w-full space-y-1.5 shrink-0">
                  <PreviewStat label={t('settings.boardTheme')} value={boardTheme} icon={<Palette size={14} className="xl:w-4 xl:h-4" />} />
                  <PreviewStat label={t('settings.pieceSet')} value={pieceTheme.toUpperCase()} icon={<Monitor size={14} className="xl:w-4 xl:h-4" />} />
                  <PreviewStat label={t('settings.appTheme')} value={background} icon={<LayoutIcon size={14} className="xl:w-4 xl:h-4" />} />
                </div>
                <button 
                  onClick={handleRestoreDefaults}
                  className="settings-restore-defaults w-[calc(100%-2rem)] shrink-0 px-2 py-2 xl:py-2.5 rounded-2xl bg-white/5 text-neutral-500 font-black text-[0.75rem] xl:text-[0.8rem] uppercase tracking-[0.3em] italic hover:text-white hover:bg-white/10 transition-all active:scale-95 border border-transparent hover:border-white/10"
                >
                  {t('settings.restoreDefaults')}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Mobile View: Hub and Spoke */}
        <div ref={mobileViewRef} className="settings-mobile-view lg:hidden w-full min-h-0 flex flex-col mt-2 overflow-y-auto">
          {renderMobileView()}
          {isMobile && <div role="status" className="sr-only">{showSaved && `${t('settings.saved')} ✓`}</div>}
        </div>
      </div>
    </div>
  );
}

function HubLink({ icon, title, value, onClick, preview, section, current }: { section?: SubView; current?: boolean; icon: any; title: string; value?: string; onClick: () => void; preview?: React.ReactNode }) {
  return (
    <button type="button" data-settings-link={section} aria-current={current} onClick={onClick} className="settings-hub-link w-full flex items-center gap-4 p-4 hover:bg-white/[0.04] transition-all group rounded-2xl active:scale-[0.98]">
      <div aria-hidden="true" className="settings-row-icon w-9 h-9 rounded-2xl bg-white/5 flex items-center justify-center text-neutral-400 group-hover:text-white transition-colors border border-white/5 shadow-inner">
        {icon}
      </div>
      <div className="settings-row-copy flex-1 flex flex-col items-start overflow-hidden text-left">
        <span className="settings-row-label text-sm font-black text-white italic tracking-tight">{title}</span>
        {value && <span className="settings-row-value text-[0.75rem] font-semibold text-chess-gold uppercase tracking-widest mt-0.5 opacity-60 truncate w-full">{value}</span>}
      </div>
      {preview && <div className="settings-row-preview shrink-0">{preview}</div>}
      <ChevronRight size={16} aria-hidden="true" className="settings-row-chevron text-neutral-700 group-hover:text-white transition-all transform group-hover:translate-x-1" />
    </button>
  );
}

function SubViewHeader({ title, onBack, backLabel }: { title: string; onBack?: () => void; backLabel?: string }) {
  return (
    <div className="settings-spoke-header flex items-center gap-4 px-2 mb-2">
      {onBack && <button type="button" aria-label={backLabel} onClick={onBack} className="settings-spoke-back w-10 h-10 rounded-full bg-white/5 flex items-center justify-center text-white border border-white/10 active:scale-90 transition-all">
        <ArrowLeft size={20} />
      </button>}
      <h2 className="text-xl font-black text-white italic tracking-tighter uppercase">{title}</h2>
    </div>
  );
}

function SelectionCard({ active, onClick, title, preview, exposeSelection }: { exposeSelection?: boolean; active: boolean; onClick: () => void; title: string; preview: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={exposeSelection ? active : undefined} onClick={onClick} className={cx("flex flex-col items-center gap-3 p-3 rounded-[2rem] border transition-all duration-500 relative overflow-hidden shadow-xl active:scale-95 group", active ? "bg-white/10 border-white/20 ring-2 ring-white/10" : "bg-black/20 border-white/5")}>
      <div className="settings-piece-preview w-full aspect-video flex items-center justify-center bg-black/40 rounded-2xl p-2 relative overflow-hidden group-hover:scale-105 transition-transform">
        {preview}
      </div>
      <span className={cx("text-[0.75rem] font-black uppercase tracking-widest italic text-center", active ? "text-white" : "text-neutral-500")}>{title}</span>
      {active && <div className="settings-selection-mark absolute top-4 right-4 text-chess-active"><Check size={16} strokeWidth={4} /></div>}
    </button>
  );
}

function PreviewStat({ label, value, icon }: { label: string; value: string; icon: any }) {
  return (
    <div className="settings-preview-stat flex items-center justify-between gap-3 px-3 py-2 bg-white/[0.03] rounded-2xl border border-white/5 shadow-inner">
      <div className="flex flex-col min-w-0 flex-1">
        <span className="text-[0.65rem] font-black text-neutral-600 uppercase tracking-widest italic leading-none mb-0.5">{label}</span>
        <span className="text-sm leading-snug font-black text-white break-words">{value}</span>
      </div>
      <div className="text-neutral-700 shrink-0">{icon}</div>
    </div>
  );
}
