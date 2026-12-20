import { useV2Copy } from './copy';

const icon = {
  width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none',
  stroke: '#D8BC8F', strokeWidth: 1.5, 'aria-hidden': true, focusable: 'false',
} as const;

export default function WelcomeLine() {
  const { welcomeMotto, welcomePlay, welcomeTalk, welcomeFriends } = useV2Copy();

  return <section className="st2-welcome" aria-label={welcomeMotto}>
    <p className="st2-welcome-motto">{welcomeMotto}</p>
    <ul className="st2-welcome-items">
      <li><svg {...icon}>
        <rect x="2.5" y="2.5" width="11" height="11" rx="1.5" />
        <rect x="2.5" y="2.5" width="5.5" height="5.5" fill="#D8BC8F" stroke="none" opacity=".6" />
        <rect x="8" y="8" width="5.5" height="5.5" fill="#D8BC8F" stroke="none" opacity=".6" />
      </svg>{welcomePlay}</li>
      <li><svg {...icon}>
        <path d="M2.5 3.5h11v7.5H7.5L4.5 13.5V11h-2z" strokeLinejoin="round" />
      </svg>{welcomeTalk}</li>
      <li><svg {...icon} strokeLinecap="round">
        <circle cx="6" cy="5.8" r="2.2" />
        <path d="M2.3 13c.4-2.2 1.9-3.4 3.7-3.4s3.3 1.2 3.7 3.4" />
        <circle cx="11.2" cy="6.3" r="1.8" />
        <path d="M10.8 9.7c1.6 0 2.8 1 3.1 2.8" />
      </svg>{welcomeFriends}</li>
    </ul>
  </section>;
}
