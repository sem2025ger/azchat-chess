import { useRef, useState, useSyncExternalStore } from 'react';
import { ChevronDown, Rocket, Timer, Users, Zap } from 'lucide-react';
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
  const category = groupNames.find(name => timeGroups[name].includes(timeControl)) ?? 'Blitz';
  const collapsePicker = () => {
    setExpanded(false);
    timeButton.current?.focus();
  };
  const groupLabel = (name: keyof typeof timeGroups) => groupLabels[language][groupNames.indexOf(name)];
  const timeLabel = (value: string) => value.replace('min.', language === 'ru' || language === 'ua' ? 'мин.' : language === 'az' || language === 'tr' ? 'dəq.' : 'min.').replace(' | ', ' + ');
  const TimeIcon = timeIcons[category];
  return (
    <section className="arena-play-panel" aria-label={t('play.startGameDesktop')}>
      <div className="arena-panel-main">
        <div className="arena-time-picker" onKeyDown={event => {
          if (expanded && event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            collapsePicker();
          }
        }}>
          <button ref={timeButton} className="arena-selected-time" type="button" aria-expanded={expanded}
            aria-controls="arena-time-options"
            onClick={() => setExpanded(open => !open)} aria-label={`${t('invite.chooseTime')}: ${timeLabel(timeControl)} (${groupLabel(category)})`}>
            <TimeIcon className="arena-time-emblem" size={19} aria-hidden="true" />
            <span className="arena-time-summary"><span className="arena-time-value">{timeLabel(timeControl)}</span> <small>({groupLabel(category)})</small></span>
            <ChevronDown className={expanded ? 'arena-time-chevron is-expanded' : 'arena-time-chevron'} size={18} aria-hidden="true" />
          </button>
          <div id="arena-time-options" className="arena-time-disclosure" data-expanded={expanded} inert={!expanded}>
            <div className="arena-time-clip">
              <div className="arena-time-sheet">
                {groupNames.map(name => {
                  const Icon = timeIcons[name];
                  return <div key={name} className="arena-time-group" role="group" aria-labelledby={`arena-time-${name}`}>
                    <h3 id={`arena-time-${name}`}><Icon size={17} aria-hidden="true" />{groupLabel(name)}</h3>
                    <div className="arena-time-options">{timeGroups[name].map(value => (
                      <button type="button" key={value} aria-pressed={timeControl === value}
                        onClick={() => { onTimeChange(value); collapsePicker(); }}>{timeLabel(value)}</button>
                    ))}</div>
                  </div>;
                })}
              </div>
            </div>
          </div>
          <div className="arena-quick-times" role="group" aria-label={t('invite.chooseTime')}>
            {quickTimes.map(value => <button key={value} type="button" aria-pressed={timeControl === value} onClick={() => onTimeChange(value)}>{timeLabel(value)}</button>)}
          </div>
        </div>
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
