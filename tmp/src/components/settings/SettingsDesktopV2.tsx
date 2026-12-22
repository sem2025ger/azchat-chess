import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Chess } from 'chess.js';
import { Check, ChevronLeft, ChevronRight, Globe, Grid2X2, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import ChessBoard from '../ChessBoard';
import { useLanguage } from '../../context/LanguageContext';
import { useThemeContext, type SoundTheme } from '../../context/ThemeContext';
import { BOARD_THEMES, BOARD_THEME_DETAILS, pieceAssetSrc, type BoardTheme, type PieceTheme } from '../../lib/chessThemes';
import { languageOptions } from '../../translations';
import { playChessSound } from '../../utils/chessSounds';
import { trySettingsPreviewMove } from '../../utils/settingsPreviewMove';
import './SettingsDesktopV2.css';

type Tab = 'board' | 'sound' | 'language';
export type SettingsPreset = { name: string; board: BoardTheme; pieces: PieceTheme };

type Props = {
  presets: SettingsPreset[];
  presetsLabel: string;
  pieces: { id: PieceTheme; name: string }[];
  sounds: { id: SoundTheme; label: string }[];
  onSound: (theme: SoundTheme) => void;
  onReset: () => void;
  saved: boolean;
};

const copy = {
  ru: { board: 'Доска и фигуры', sound: 'Звук', language: 'Язык', color: 'Цвет доски', listen: 'Нажмите, чтобы послушать' },
  en: { board: 'Board & pieces', sound: 'Sound', language: 'Language', color: 'Board colour', listen: 'Click to listen' },
  de: { board: 'Brett & Figuren', sound: 'Ton', language: 'Sprache', color: 'Brettfarbe', listen: 'Zum Anhören anklicken' },
  az: { board: 'Lövhə və fiqurlar', sound: 'Səs', language: 'Dil', color: 'Lövhənin rəngi', listen: 'Dinləmək üçün klikləyin' },
  tr: { board: 'Tahta ve taşlar', sound: 'Ses', language: 'Dil', color: 'Tahta rengi', listen: 'Dinlemek için tıklayın' },
  ua: { board: 'Дошка та фігури', sound: 'Звук', language: 'Мова', color: 'Колір дошки', listen: 'Натисніть, щоб послухати' },
};
const tabs: Tab[] = ['board', 'sound', 'language'];
const tabIcons = { board: Grid2X2, sound: Volume2, language: Globe };

/** A 4 x 2 crop of a real board in the given theme, with the current pieces. */
function MiniBoard({ theme, pieces }: { theme: BoardTheme; pieces: PieceTheme }) {
  const { light, dark } = BOARD_THEMES[theme];
  return <span className="settings-v2-mini" aria-hidden="true">
    {[light, dark, light, dark, dark, light, dark, light].map((color, square) => <span key={square} className={color}>
      {square === 2 && <img src={pieceAssetSrc(pieces, 'bN')} alt="" />}
      {square === 5 && <img src={pieceAssetSrc(pieces, 'wK')} alt="" />}
    </span>)}
  </span>;
}

function Option({ selected, onClick, className, children }: { selected: boolean; onClick: () => void; className: string; children: ReactNode }) {
  return <button type="button" aria-pressed={selected} onClick={onClick} className={`settings-v2-option ${className}`}>
    {children}
    {selected && <Check className="settings-v2-check" size={13} strokeWidth={3} aria-hidden="true" />}
  </button>;
}

function PreviewBoard() {
  const { boardTheme, sound } = useThemeContext();
  const { t } = useLanguage();
  const [{ moves, index }, setReview] = useState<{ moves: string[]; index: number }>({ moves: [], index: 0 });
  const game = useMemo(() => {
    const position = new Chess();
    for (const move of moves.slice(0, index)) position.move(move);
    return position;
  }, [moves, index]);
  const onMove = (from: string, to: string, promotion = 'q') => {
    const result = trySettingsPreviewMove(game, from, to, promotion);
    const san = result?.game.history().at(-1);
    if (!result || !san) return false;
    setReview({ moves: [...moves.slice(0, index), san], index: index + 1 });
    // Runs inside the user's gesture, so the browser lets the sound play.
    void playChessSound(result.sound, sound);
    return true;
  };
  const arrow = `settings-v2-arrow ${BOARD_THEMES[boardTheme]?.dark ?? ''}`;
  return <div className="settings-v2-preview">
    <div className="settings-v2-board">
      <ChessBoard game={game} onMove={onMove} externalCoordinatesOnDesktop className="settings-v2-board-surface border-none bg-transparent shadow-none" />
    </div>
    <nav className="settings-v2-arrows" aria-label={t('home.board.moveNavigation')}>
      <button type="button" className={arrow} disabled={index === 0} onClick={() => setReview({ moves, index: index - 1 })}
        aria-label={t('home.board.previousMove')} title={t('home.board.previousMove')}><ChevronLeft size={20} strokeWidth={2.5} aria-hidden="true" /></button>
      <button type="button" className={arrow} disabled={index === moves.length} onClick={() => setReview({ moves, index: index + 1 })}
        aria-label={t('home.board.nextMove')} title={t('home.board.nextMove')}><ChevronRight size={20} strokeWidth={2.5} aria-hidden="true" /></button>
    </nav>
  </div>;
}

export default function SettingsDesktopV2({ presets, presetsLabel, pieces, sounds, onSound, onReset, saved }: Props) {
  const { boardTheme, setBoardTheme, pieceTheme, setPieceTheme, sound } = useThemeContext();
  const { language, setLanguage, t } = useLanguage();
  const [tab, setTab] = useState<Tab>('board');
  const tabRefs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  const text = copy[language] ?? copy.en;

  const onTabKey = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = tabs[(tabs.indexOf(tab) + step + tabs.length) % tabs.length];
    setTab(next);
    tabRefs.current[next]?.focus();
  };

  return <div className="settings-v2">
    <h1 className="sr-only">{t('settings.title')}</h1>
    <PreviewBoard />
    <section className="settings-v2-panel">
      <div className="settings-v2-tabs" role="tablist" aria-label={t('settings.title')} onKeyDown={onTabKey}>
        {tabs.map(id => {
          const Icon = tabIcons[id];
          return <button key={id} ref={node => { tabRefs.current[id] = node; }} type="button" role="tab" id={`settings-v2-tab-${id}`}
            aria-selected={tab === id} aria-controls="settings-v2-content" tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)}>
            <Icon size={17} aria-hidden="true" /><span>{text[id]}</span>
          </button>;
        })}
      </div>

      <div className="settings-v2-content" id="settings-v2-content" role="tabpanel" aria-labelledby={`settings-v2-tab-${tab}`}>
        {tab === 'board' && <>
          <h2><span>{presetsLabel}</span></h2>
          <div className="settings-v2-grid is-presets">
            {presets.map(preset => {
              const { light, dark } = BOARD_THEMES[preset.board];
              return <Option key={preset.name} className="is-preset" selected={boardTheme === preset.board && pieceTheme === preset.pieces}
                onClick={() => { setBoardTheme(preset.board); setPieceTheme(preset.pieces); }}>
                <span className="settings-v2-swatch" aria-hidden="true">{[light, dark, dark, light].map((color, i) => <span key={i} className={color} />)}</span>
                <span>{preset.name}</span>
              </Option>;
            })}
          </div>
          <h2><span>{text.color}</span></h2>
          <div className="settings-v2-grid is-colors">
            {BOARD_THEME_DETAILS.map(theme => <Option key={theme.id} className="is-color" selected={boardTheme === theme.id} onClick={() => setBoardTheme(theme.id)}>
              <MiniBoard theme={theme.id} pieces={pieceTheme} />
              <span>{theme.name}</span>
            </Option>)}
          </div>
          <h2><span>{t('settings.pieceStyles')}</span></h2>
          <div className="settings-v2-grid is-pieces">
            {pieces.map(piece => <Option key={piece.id} className="is-piece" selected={pieceTheme === piece.id} onClick={() => setPieceTheme(piece.id)}>
              <span className="settings-v2-piece-row" aria-hidden="true">
                {['wK', 'wQ', 'wN', 'bR', 'bB', 'bP'].map(code => <img key={code} src={pieceAssetSrc(piece.id, code)} alt="" />)}
              </span>
              <span>{piece.name}</span>
            </Option>)}
          </div>
        </>}

        {tab === 'sound' && <>
          <h2><span>{t('settings.soundThemes')}</span></h2>
          <p>{text.listen}</p>
          <div className="settings-v2-grid is-wide">
            {sounds.map(item => {
              const Icon = item.id === 'Muted / Off' ? VolumeX : Volume2;
              return <Option key={item.id} className="is-row" selected={sound === item.id} onClick={() => onSound(item.id)}>
                <span className="settings-v2-badge" aria-hidden="true"><Icon size={19} /></span><span>{item.label}</span>
              </Option>;
            })}
          </div>
        </>}

        {tab === 'language' && <>
          <h2><span>{t('settings.changeLanguage')}</span></h2>
          <div className="settings-v2-grid is-wide">
            {languageOptions.map(option => <Option key={option.id} className="is-row" selected={language === option.id} onClick={() => setLanguage(option.id)}>
              <span className="settings-v2-badge" aria-hidden="true">{option.id.toUpperCase()}</span>
              <span>{option.id === 'az' ? 'Azərbaycan dili' : option.name}</span>
            </Option>)}
          </div>
        </>}
      </div>

      <footer className="settings-v2-footer">
        <button type="button" className="settings-v2-reset" onClick={onReset}><RotateCcw size={15} aria-hidden="true" />{t('settings.reset')}</button>
        <span role="status">{saved && <><Check size={15} aria-hidden="true" />{t('settings.saved')}</>}</span>
      </footer>
    </section>
  </div>;
}
