import { ArrowRight, LockKeyhole } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import type { Language } from '../../translations';
import { useMobileClubRoomList } from './ClubRooms';
import './InviteOnlyCard.css';

type Copy = { title: string; text: string; hint: string; world: string; member: string; login: string; rooms: string };
const texts: Record<Language, Copy> = {
  de: { title: 'Zugang auf Einladung', text: 'Der Schach-Treff ist ein geschlossener Club, in dem sich Schachfreunde treffen. Neue Mitglieder kommen auf Einladung dazu.',
    hint: 'Du hast bereits eine Einladung? Öffne einfach den Link, den du erhalten hast.', world: 'Zum World Chat', member: 'Schon Mitglied?', login: 'Anmelden', rooms: 'Deine Vereinschats' },
  en: { title: 'By invitation', text: 'Schach-Treff is a private club where chess friends meet. New members join by invitation.',
    hint: 'Already have an invitation? Simply open the link you received.', world: 'Go to World Chat', member: 'Already a member?', login: 'Sign in', rooms: 'Your club chats' },
  az: { title: 'Giriş dəvətlə', text: 'Schach-Treff şahmat dostlarının görüşdüyü qapalı bir klubdur. Yeni üzvlər dəvətlə qoşulur.',
    hint: 'Artıq dəvətiniz var? Sadəcə aldığınız linki açın.', world: 'Dünya söhbətinə keç', member: 'Artıq üzvsünüz?', login: 'Daxil olun', rooms: 'Klub söhbətləriniz' },
  tr: { title: 'Davetle giriş', text: 'Schach-Treff, satranç dostlarının buluştuğu özel bir kulüptür. Yeni üyeler davetle katılır.',
    hint: 'Zaten bir davetiniz var mı? Aldığınız bağlantıyı açmanız yeterli.', world: 'Dünya Sohbeti’ne git', member: 'Zaten üye misiniz?', login: 'Giriş yapın', rooms: 'Kulüp sohbetleriniz' },
  ua: { title: 'Вхід за запрошенням', text: 'Schach-Treff — закритий клуб, де зустрічаються друзі по шахах. Нові учасники приєднуються за запрошенням.',
    hint: 'Уже маєте запрошення? Просто відкрийте посилання, яке ви отримали.', world: 'Перейти до світового чату', member: 'Уже учасник?', login: 'Увійти', rooms: 'Ваші клубні чати' },
  ru: { title: 'Вход по приглашению', text: 'Schach-Treff — закрытый клуб, где встречаются друзья по шахматам. Новые участники приходят по приглашению.',
    hint: 'Уже есть приглашение? Просто откройте ссылку, которую вы получили.', world: 'Перейти в мировой чат', member: 'Уже участник?', login: 'Войти', rooms: 'Ваши клубные чаты' },
};

/** What someone without an invitation sees. The database gives this visitor nothing about the room. */
export default function InviteOnlyCard() {
  const { language } = useLanguage();
  const { user } = useAuth();
  const { rooms } = useMobileClubRoomList(user?.id ?? null);
  const t = texts[language];
  const [before, after] = t.text.split('Schach-Treff');
  return <section className="st-invite-only" data-invite-only aria-labelledby="st-invite-only-title">
    <div className="st-invite-only-heading">
      <span className="st-invite-only-lock" aria-hidden="true"><LockKeyhole size={20} strokeWidth={1.6} /></span>
      <h2 id="st-invite-only-title">Schach-Treff Club</h2>
    </div>
    <p className="st-invite-only-access">{t.title}</p>
    <p>{before}<strong>Schach-Treff</strong>{after}</p>
    <p className="st-invite-only-hint">{t.hint}</p>
    {import.meta.env.VITE_WORLD_CHAT_ENABLED === 'true' && <Link className="st-invite-only-world" to="/world-chat">{t.world}<ArrowRight size={17} aria-hidden="true" /></Link>}
    {!user && <p className="st-invite-only-login">{t.member} <Link to="/profile?returnTo=%2Fchat">{t.login}</Link></p>}
    {rooms.length > 0 && <nav aria-label={t.rooms}><h3>{t.rooms}</h3>{rooms.map(room => <a key={room.id} href={'/chat?club=' + room.id}>{room.name}</a>)}</nav>}
  </section>;
}
