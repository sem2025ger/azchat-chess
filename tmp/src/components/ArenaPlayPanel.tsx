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
const timeIcons = { Bullet: Rocket, Blitz: Zap, Rapid: Timer };
const groupLabels = {
  ru: ['Пуля', 'Блиц', 'Рапид'], ua: ['Куля', 'Бліц', 'Рапід'],
  de: ['Bullet', 'Blitz', 'Schnellschach'], en: ['Bullet', 'Blitz', 'Rapid'],
  az: ['Bullet', 'Blits', 'Rapid'], tr: ['Bullet', 'Yıldırım', 'Hızlı'],
};
const groupNames = Object.keys(timeGroups) as Array<keyof typeof timeGroups>;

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
  const category = groupNames.find(name => timeGroups[name].includes(timeControl)) ?? 'Blitz';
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
  const groupLabel = (name: keyof typeof timeGroups) => groupLabels[language][groupNames.indexOf(name)];
  const timeLabel = (value: string) => value.replace('min.', language === 'ru' || language === 'ua' ? 'мин.' : language === 'az' || language === 'tr' ? 'dəq.' : 'min.').replace(' | ', ' + ');
  const TimeIcon = timeIcons[category];
  return (
    <section className="arena-play-panel" aria-label={t('play.startGameDesktop')}>
      <div className="arena-panel-main">
        <div className="arena-time-picker">
          <button ref={timeButton} className="arena-selected-time" type="button" aria-haspopup="dialog" aria-expanded={expanded}
            aria-controls={expanded ? 'arena-time-options' : undefined}
            onClick={() => setExpanded(true)} aria-label={`${t('invite.chooseTime')}: ${timeLabel(timeControl)} (${groupLabel(category)})`}>
            <TimeIcon className="arena-time-emblem" size={19} aria-hidden="true" />
            <span className="arena-time-summary"><span className="arena-time-value">{timeLabel(timeControl)}</span> <small>({groupLabel(category)})</small></span>
            <ChevronDown className={expanded ? 'arena-time-chevron is-expanded' : 'arena-time-chevron'} size={18} aria-hidden="true" />
          </button>
          <div className="arena-quick-times" role="group" aria-label={t('invite.chooseTime')}>
            {quickTimes.map(value => <button key={value} type="button" aria-pressed={timeControl === value} onClick={() => onTimeChange(value)}>{timeLabel(value)}</button>)}
          </div>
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
            {groupNames.map(name => {
              const Icon = timeIcons[name];
              return <div key={name} className="arena-time-group" role="group" aria-labelledby={`arena-time-${name}`}>
                <h3 id={`arena-time-${name}`}><Icon size={17} aria-hidden="true" />{groupLabel(name)}</h3>
                <div className="arena-time-options">{timeGroups[name].map(value => (
                  <button type="button" key={value} aria-pressed={timeControl === value}
                    onClick={() => { onTimeChange(value); setExpanded(false); }}>{timeLabel(value)}</button>
                ))}</div>
              </div>;
            })}
          </dialog>, document.body
        )}
        <OnlineLobby timeControl={timeControl} />
        <button type="button" className="arena-start-game" onClick={onStart}>
          <span>{t('play.startGameDesktop')}</span>
        </button>
      </div>
      <div className="arena-panel-footer">
        <button type="button" onClick={onFriend}><Users size={19} aria-hidden="true" />{t('play.friend')}</button>
      </div>
    </section>
  );
}
