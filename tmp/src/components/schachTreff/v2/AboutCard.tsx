import type { ReactNode } from 'react';
import { useOptionalLanguage } from '../../../context/LanguageContext';
import type { Language } from '../../../translations';

type Copy = { treff: string; world: string; items: [string, string, string, string, string]; rules: string };

const copy: Record<Language, Copy> = {
  de: {
    treff: 'Der Schach-Treff auf Chessaz.de ist der Treffpunkt für deutschsprachige Schachspieler: im Verein, im Turnier und in der Freizeit.',
    world: 'Der World Chat auf Chessaz.de ist eine offene Schachgemeinschaft für Spieler aus aller Welt.',
    items: ['Spielen und besser werden', 'Partien besprechen', 'Stellungen teilen', 'Gegner finden', 'Freunde finden'],
    rules: 'Respektvoll, sachlich und ohne Werbung.',
  },
  en: {
    treff: 'Schach-Treff on Chessaz.de is the meeting place for German-speaking chess players: club members, tournament players and enthusiasts.',
    world: 'World Chat on Chessaz.de is an open chess community for players from around the world.',
    items: ['Play and improve', 'Discuss games', 'Share positions', 'Find opponents', 'Make friends'],
    rules: 'Please keep it respectful, on topic and free of advertising.',
  },
  ru: {
    treff: 'Schach-Treff на Chessaz.de — место встречи немецкоязычных шахматистов: клубных игроков, участников турниров и любителей.',
    world: 'Мировой чат на Chessaz.de — открытое шахматное сообщество для игроков со всего мира.',
    items: ['Играйте и совершенствуйтесь', 'Обсуждайте партии', 'Делитесь позициями', 'Находите соперников', 'Заводите друзей'],
    rules: 'Общайтесь уважительно, по делу и без рекламы.',
  },
  ua: {
    treff: 'Schach-Treff на Chessaz.de — місце зустрічі німецькомовних шахістів: клубних гравців, учасників турнірів і любителів.',
    world: 'Світовий чат на Chessaz.de — відкрита шахова спільнота для гравців з усього світу.',
    items: ['Грайте й удосконалюйтеся', 'Обговорюйте партії', 'Діліться позиціями', 'Знаходьте суперників', 'Заводьте друзів'],
    rules: 'Спілкуйтеся з повагою, по суті й без реклами.',
  },
  az: {
    treff: 'Chessaz.de saytında Schach-Treff almandilli şahmatçıların görüş yeridir: klub üzvləri, turnir iştirakçıları və həvəskarlar üçün.',
    world: 'Chessaz.de saytında Dünya söhbəti dünyanın hər yerindən olan şahmatçılar üçün açıq icmadır.',
    items: ['Oynayın və təkmilləşin', 'Partiyaları müzakirə edin', 'Mövqeləri paylaşın', 'Rəqib tapın', 'Dost qazanın'],
    rules: 'Hörmətlə, mövzu üzrə və reklamsız yazın.',
  },
  tr: {
    treff: 'Chessaz.de üzerindeki Schach-Treff, Almanca konuşan satranççıların buluşma yeridir: kulüp oyuncuları, turnuva oyuncuları ve satranç severler için.',
    world: 'Chessaz.de üzerindeki Dünya Sohbeti, dünyanın her yerinden oyunculara açık bir satranç topluluğudur.',
    items: ['Oynayın ve gelişin', 'Partileri tartışın', 'Konumları paylaşın', 'Rakip bulun', 'Arkadaş edinin'],
    rules: 'Lütfen saygılı, konuya uygun ve reklamsız yazın.',
  },
};

// Same 16 px line drawings as the welcome line above the chat.
const drawings: ReactNode[] = [
  <><rect x="2.5" y="2.5" width="11" height="11" rx="1.5" /><path d="M2.5 2.5H8V8H2.5zM8 8h5.5v5.5H8z" fill="currentColor" stroke="none" opacity=".55" /></>,
  <path d="M2.5 3.5h11v7.5H7.5L4.5 13.5V11h-2z" />,
  <><circle cx="4" cy="8" r="1.8" /><circle cx="12" cy="3.8" r="1.8" /><circle cx="12" cy="12.2" r="1.8" /><path d="m5.6 7.2 4.8-2.6M5.6 8.8l4.8 2.6" /></>,
  <><circle cx="7" cy="7" r="4.3" /><path d="m10.2 10.2 3.3 3.3" /></>,
  <><circle cx="6" cy="5.8" r="2.2" /><path d="M2.3 13c.4-2.2 1.9-3.4 3.7-3.4s3.3 1.2 3.7 3.4" /><circle cx="11.2" cy="6.3" r="1.8" /><path d="M10.8 9.7c1.6 0 2.8 1 3.1 2.8" /></>,
];

/** Sets the site name in the same type and colours as the Home wordmark. */
function BrandText({ text }: { text: string }) {
  const [before, after] = text.split('Chessaz.de');
  return <>{before}<span className="st-brand-wordmark">Chessaz<span>.de</span></span>{after}</>;
}

/** "About" of Schach-Treff and World Chat: what the room is, what people do here, and the one house rule. */
export default function AboutCard({ worldChat }: { worldChat: boolean }) {
  const language = useOptionalLanguage()?.language ?? 'de';
  const text = copy[language as Language] ?? copy.de;
  return <div className="st2-about">
    <p className="st2-about-lead"><BrandText text={worldChat ? text.world : text.treff} /></p>
    <ul>{text.items.map((item, i) => <li key={item}>
      <svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{drawings[i]}</svg>
      <span>{item}</span>
    </li>)}</ul>
    <p className="st2-about-rules">{text.rules}</p>
  </div>;
}
