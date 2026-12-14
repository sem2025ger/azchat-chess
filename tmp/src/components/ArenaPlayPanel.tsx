import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Rocket, Timer, Users, X, Zap } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import OnlineLobby from './OnlineLobby';
import MobileArenaPlayPanel from './MobileArenaPlayPanel';
import './ArenaPlayPanel.css';

export type ArenaPlayPanelProps = {
  timeControl: string;
  onTimeChange: (value: string) => void;
  onStart: () => void;
  onFriend: () => void;
};
const timeGroups = {
  Bullet: ['1 min.', '1 | 1', '2 | 1'],
  Blitz: ['3 min.', '3 | 2', '5 min.'],
  Rapid: ['10 min.', '15 | 10', '30 min.'],
};

const quickTimes = ['1 min.', '3 min.', '3 | 2', '5 min.', '10 min.'];
const groupIcons = { Bullet: Rocket, Blitz: Zap, Rapid: Timer };

const mobileQuery = '(max-width: 767px)';
function subscribeToViewport(update: () => void) {
  const query = window.matchMedia(mobileQuery);
  query.addEventListener('change', update);
  return () => query.removeEventListener('change', update);
}
const isMobileViewport = () => window.matchMedia(mobileQuery).matches;

export default function ArenaPlayPanel(props: ArenaPlayPanelProps) {
  const mobile = useSyncExternalStore(subscribeToViewport, isMobileViewport, () => false);
  return mobile ? <MobileArenaPlayPanel {...props} /> : <DesktopArenaPlayPanel {...props} />;
}

function DesktopArenaPlayPanel({ timeControl, onTimeChange, onStart, onFriend }: ArenaPlayPanelProps) {
  const { language, t } = useLanguage();
  const [expanded, setExpanded] = useState(false);
  const timeButton = useRef<HTMLButtonElement>(null);
  const timeDialog = useRef<HTMLDialogElement>(null);
  const category = Object.entries(timeGroups).find(([, values]) => values.includes(timeControl))?.[0] ?? 'Blitz';
  useEffect(() => {
    if (!expanded) return;
    const dialog = timeDialog.current;
    const trigger = timeButton.current;
    dialog?.showModal();
    dialog?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
    return () => {
      dialog?.close();
      trigger?.focus();
    };
  }, [expanded]);
  const groupLabel = (name: string) => name === 'Rapid' && language === 'de' ? 'Schnellschach' : name;
  const text = (ru: string, de: string, en: string, az: string) =>
    language === 'ru' ? ru : language === 'de' ? de : language === 'az' ? az : en;
  const timeLabel = (value: string) => value.replace('min.', language === 'ru' || language === 'ua' ? 'мин.' : language === 'az' || language === 'tr' ? 'dəq.' : 'min.').replace(' | ', ' + ');
  return (
    <section className="arena-play-panel" aria-label={text('Игровая арена', 'Spielarena', 'Play arena', 'Oyun arenası')}>
      <div className="arena-panel-main">
        <button ref={timeButton} type="button" className="arena-selected-time"
          aria-haspopup="dialog" aria-expanded={expanded} aria-controls={expanded ? 'arena-time-options' : undefined}
          aria-label={`${t('invite.chooseTime')}: ${timeLabel(timeControl)}, ${groupLabel(category)}`} onClick={() => setExpanded(true)}>
          <Timer size={19} aria-hidden="true" />
          <span className="arena-time-summary"><span className="arena-time-value">{timeLabel(timeControl)}</span><small>{groupLabel(category)}</small></span>
          <ChevronDown size={16} aria-hidden="true" />
        </button>
        <div className="arena-quick-times" role="group" aria-label={t('invite.chooseTime')}>
          {quickTimes.map(value => (
            <button type="button" key={value} aria-pressed={timeControl === value} onClick={() => onTimeChange(value)}>{timeLabel(value)}</button>
          ))}
        </div>
        {expanded && createPortal(
          <dialog id="arena-time-options" className="arena-time-dialog" ref={timeDialog} aria-labelledby="arena-time-title"
            onCancel={event => { event.preventDefault(); setExpanded(false); }}
            onClick={event => {
              if (event.target !== event.currentTarget) return;
              const bounds = event.currentTarget.getBoundingClientRect();
              if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) setExpanded(false);
            }}>
            <header className="arena-time-heading">
              <h2 id="arena-time-title">{t('invite.chooseTime')}</h2>
              <button type="button" className="arena-time-close" aria-label={t('invite.close')} onClick={() => setExpanded(false)}><X size={20} aria-hidden="true" /></button>
            </header>
            {Object.entries(timeGroups).map(([name, values]) => {
              const Icon = groupIcons[name as keyof typeof groupIcons];
              return <div key={name} className="arena-time-group" role="group" aria-labelledby={`arena-time-${name}`}>
                <h3 id={`arena-time-${name}`}><Icon size={17} aria-hidden="true" />{groupLabel(name)}</h3>
                <div className="arena-time-options">{values.map(value => (
                  <button type="button" key={value} aria-pressed={timeControl === value}
                    onClick={() => { onTimeChange(value); setExpanded(false); }}>{timeLabel(value)}</button>
                ))}</div>
              </div>;
            })}
          </dialog>, document.body
        )}
        <OnlineLobby timeControl={timeControl} />
        <button type="button" className="arena-start-game" onClick={onStart}>
          <span>{t('play.startGame')}</span>
        </button>
      </div>
      <div className="arena-panel-footer">
        <button type="button" onClick={onFriend}><Users size={19} aria-hidden="true" />{text('ИГРАТЬ С ДРУГОМ', 'MIT FREUND', 'PLAY A FRIEND', 'DOSTLA OYNA')}</button>
      </div>
    </section>
  );
}
