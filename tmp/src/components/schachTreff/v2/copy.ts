import { useOptionalLanguage } from '../../../context/LanguageContext';
import type { Language } from '../../../translations';

type Copy = {
  welcomeMotto: string; welcomePlay: string; welcomeTalk: string; welcomeFriends: string;
  subtitle: string; onlineNow: string; onlineInChat: string; seeking: string; seekUnavailable: string; myClubs: string;
  seek: string; seekHint: string; seekLimit: string; blitz: string; rapid: string;
  members: string; activeNow: string; challenge: string;
  memberCount: (count: number) => string;
  reply: string; thread: string; noReplies: string; replyPlaceholder: string; closeThread: string; jumpToPosition: string; send: string;
  reactionNames: Record<'!!' | '!' | '!?', string>; reactions: string;
  feedbackButton: string; feedbackTitle: string; feedbackPlaceholder: string; feedbackThanks: string;
  feedbackLimit: string; feedbackShort: string; feedbackLogin: string;
  replies: (count: number) => string;
};

const slavic = (one: string, few: string, many: string) => (n: number) => {
  const a = n % 10, b = n % 100;
  const word = a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many;
  return `${n} ${word}`;
};

export const v2Copy: Record<Language, Copy> = {
  de: {
    welcomeMotto: 'Schach verbindet', welcomePlay: 'Spielen', welcomeTalk: 'Reden', welcomeFriends: 'Freunde finden',
    subtitle: 'Für deutschsprachige Schachspieler', onlineNow: 'online',
    onlineInChat: 'Gerade im Chat', seeking: 'Sucht einen Gegner', seekUnavailable: 'Gegnersuche ist zurzeit nicht verfügbar', myClubs: 'Meine Vereine',
    seek: 'Gegner suchen', seekHint: 'Bedenkzeit wählen – die Karte erscheint sofort im Chat.',
    seekLimit: 'Du hast bereits drei offene Herausforderungen.', blitz: 'Blitz', rapid: 'Schnellschach',
    members: 'Mitglieder', activeNow: 'gerade aktiv', challenge: 'Herausfordern',
    memberCount: n => `${n} ${n === 1 ? 'Mitglied' : 'Mitglieder'}`,
    reply: 'Im Thread antworten', thread: 'Thread', noReplies: 'Noch keine Antworten',
    replyPlaceholder: 'Antworten …', closeThread: 'Thread schließen', jumpToPosition: 'Zum Brett', send: 'Senden',
    reactionNames: { '!!': 'Brillant', '!': 'Guter Zug', '!?': 'Interessant' }, reactions: 'Reaktionen',
    feedbackButton: 'Feedback: Ideen und Probleme',
    feedbackTitle: 'Was können wir verbessern? Schreib uns eine Idee oder ein Problem – das sieht nur das {brand}-Team.',
    feedbackPlaceholder: 'Zum Beispiel: Das Brett ist auf dem Handy zu klein',
    feedbackThanks: 'Danke! Deine Nachricht ist beim {brand}-Team angekommen.',
    feedbackLimit: 'Heute sind höchstens zehn Nachrichten möglich.', feedbackShort: 'Bitte schreib mindestens drei Zeichen.',
    feedbackLogin: 'Bitte melde dich an, um uns zu schreiben.',
    replies: n => `${n} ${n === 1 ? 'Antwort' : 'Antworten'}`,
  },
  en: {
    welcomeMotto: 'Chess connects', welcomePlay: 'Play', welcomeTalk: 'Chat', welcomeFriends: 'Make friends',
    subtitle: 'For German-speaking chess players', onlineNow: 'online',
    onlineInChat: 'In chat now', seeking: 'Looking for an opponent', seekUnavailable: 'Opponent search is currently unavailable', myClubs: 'My clubs',
    seek: 'Find opponent', seekHint: 'Choose a time control – the card appears in the chat right away.',
    seekLimit: 'You already have three open challenges.', blitz: 'Blitz', rapid: 'Rapid',
    members: 'Members', activeNow: 'active now', challenge: 'Challenge',
    memberCount: n => `${n} ${n === 1 ? 'member' : 'members'}`,
    reply: 'Reply in thread', thread: 'Thread', noReplies: 'No replies yet',
    replyPlaceholder: 'Reply …', closeThread: 'Close thread', jumpToPosition: 'To board', send: 'Send',
    reactionNames: { '!!': 'Brilliant', '!': 'Good move', '!?': 'Interesting' }, reactions: 'Reactions',
    feedbackButton: 'Feedback: ideas and problems',
    feedbackTitle: 'What can we improve? Write an idea or a problem – only the {brand} team sees it.',
    feedbackPlaceholder: 'For example: the board is too small on my phone',
    feedbackThanks: 'Thank you! The {brand} team has received your message.',
    feedbackLimit: 'You can send at most ten messages per day.', feedbackShort: 'Please write at least three characters.',
    feedbackLogin: 'Please sign in to send feedback.',
    replies: n => `${n} ${n === 1 ? 'reply' : 'replies'}`,
  },
  ru: {
    welcomeMotto: 'Шахматы объединяют', welcomePlay: 'Играйте', welcomeTalk: 'Общайтесь', welcomeFriends: 'Заводите друзей',
    subtitle: 'для немецкоязычных шахматистов', onlineNow: 'в сети',
    onlineInChat: 'Сейчас в чате', seeking: 'Ищет соперника', seekUnavailable: 'Поиск соперника сейчас недоступен', myClubs: 'Мои клубы',
    seek: 'Ищу соперника', seekHint: 'Выберите контроль — карточка сразу появится в чате.',
    seekLimit: 'У вас уже три открытых вызова.', blitz: 'Блиц', rapid: 'Рапид',
    members: 'Участники', activeNow: 'сейчас активен', challenge: 'Вызвать',
    memberCount: slavic('участник', 'участника', 'участников'),
    reply: 'Ответить в ветке', thread: 'Ветка', noReplies: 'Пока нет ответов',
    replyPlaceholder: 'Ваш ответ…', closeThread: 'Закрыть ветку', jumpToPosition: 'К позиции', send: 'Отправить',
    reactionNames: { '!!': 'Блестяще', '!': 'Хороший ход', '!?': 'Интересно' }, reactions: 'Реакции',
    feedbackButton: 'Ваше мнение: идеи и проблемы',
    feedbackTitle: 'Что можно улучшить? Напишите идею или проблему — это видит только команда {brand}',
    feedbackPlaceholder: 'Например: доска на телефоне слишком маленькая',
    feedbackThanks: 'Спасибо! Сообщение получила команда {brand}.',
    feedbackLimit: 'В день можно отправить не больше десяти сообщений.', feedbackShort: 'Напишите хотя бы три символа.',
    feedbackLogin: 'Войдите, чтобы написать нам.',
    replies: slavic('ответ', 'ответа', 'ответов'),
  },
  ua: {
    welcomeMotto: 'Шахи об’єднують', welcomePlay: 'Грайте', welcomeTalk: 'Спілкуйтеся', welcomeFriends: 'Заводьте друзів',
    subtitle: 'для німецькомовних шахістів', onlineNow: 'у мережі',
    onlineInChat: 'Зараз у чаті', seeking: 'Шукає суперника', seekUnavailable: 'Пошук суперника зараз недоступний', myClubs: 'Мої клуби',
    seek: 'Шукаю суперника', seekHint: 'Оберіть контроль — картка одразу з’явиться в чаті.',
    seekLimit: 'У вас уже три відкриті виклики.', blitz: 'Бліц', rapid: 'Рапід',
    members: 'Учасники', activeNow: 'зараз активний', challenge: 'Викликати',
    memberCount: slavic('учасник', 'учасники', 'учасників'),
    reply: 'Відповісти в гілці', thread: 'Гілка', noReplies: 'Поки немає відповідей',
    replyPlaceholder: 'Ваша відповідь…', closeThread: 'Закрити гілку', jumpToPosition: 'До позиції', send: 'Надіслати',
    reactionNames: { '!!': 'Блискуче', '!': 'Добрий хід', '!?': 'Цікаво' }, reactions: 'Реакції',
    feedbackButton: 'Ваша думка: ідеї та проблеми',
    feedbackTitle: 'Що можна покращити? Напишіть ідею або проблему — це бачить лише команда {brand}.',
    feedbackPlaceholder: 'Наприклад: дошка на телефоні замала',
    feedbackThanks: 'Дякуємо! Повідомлення отримала команда {brand}.',
    feedbackLimit: 'За день можна надіслати не більше десяти повідомлень.', feedbackShort: 'Напишіть щонайменше три символи.',
    feedbackLogin: 'Увійдіть, щоб написати нам.',
    replies: slavic('відповідь', 'відповіді', 'відповідей'),
  },
  az: {
    welcomeMotto: 'Şahmat birləşdirir', welcomePlay: 'Oynayın', welcomeTalk: 'Ünsiyyət qurun', welcomeFriends: 'Dost qazanın',
    subtitle: 'almandilli şahmatçılar üçün', onlineNow: 'onlayn',
    onlineInChat: 'Hazırda çatda', seeking: 'Rəqib axtarır', seekUnavailable: 'Rəqib axtarışı hazırda əlçatan deyil', myClubs: 'Klublarım',
    seek: 'Rəqib axtarıram', seekHint: 'Vaxt nəzarətini seçin — kart dərhal söhbətdə görünəcək.',
    seekLimit: 'Artıq üç açıq çağırışınız var.', blitz: 'Blits', rapid: 'Rapid',
    members: 'Üzvlər', activeNow: 'indi aktivdir', challenge: 'Çağır',
    memberCount: n => `${n} üzv`,
    reply: 'Mövzuda cavab ver', thread: 'Mövzu', noReplies: 'Hələ cavab yoxdur',
    replyPlaceholder: 'Cavab yaz…', closeThread: 'Mövzunu bağla', jumpToPosition: 'Mövqeyə', send: 'Göndər',
    reactionNames: { '!!': 'Parlaq', '!': 'Yaxşı gediş', '!?': 'Maraqlı' }, reactions: 'Reaksiyalar',
    feedbackButton: 'Rəyiniz: ideyalar və problemlər',
    feedbackTitle: 'Nəyi yaxşılaşdıra bilərik? İdeya və ya problem yazın — bunu yalnız {brand} komandası görür.',
    feedbackPlaceholder: 'Məsələn: telefonda taxta çox kiçikdir',
    feedbackThanks: 'Təşəkkürlər! Mesajınız {brand} komandasına çatdı.',
    feedbackLimit: 'Gündə ən çox on mesaj göndərmək olar.', feedbackShort: 'Ən azı üç simvol yazın.',
    feedbackLogin: 'Bizə yazmaq üçün daxil olun.',
    replies: n => `${n} cavab`,
  },
  tr: {
    welcomeMotto: 'Satranç birleştirir', welcomePlay: 'Oynayın', welcomeTalk: 'Sohbet edin', welcomeFriends: 'Arkadaş edinin',
    subtitle: 'Almanca konuşan satranççılar için', onlineNow: 'çevrimiçi',
    onlineInChat: 'Şu anda sohbette', seeking: 'Rakip arıyor', seekUnavailable: 'Rakip arama şu anda kullanılamıyor', myClubs: 'Kulüplerim',
    seek: 'Rakip arıyorum', seekHint: 'Süreyi seçin — kart hemen sohbette görünür.',
    seekLimit: 'Zaten üç açık meydan okumanız var.', blitz: 'Blitz', rapid: 'Hızlı',
    members: 'Üyeler', activeNow: 'şu an aktif', challenge: 'Meydan oku',
    memberCount: n => `${n} üye`,
    reply: 'Konuda yanıtla', thread: 'Konu', noReplies: 'Henüz yanıt yok',
    replyPlaceholder: 'Yanıt yaz…', closeThread: 'Konuyu kapat', jumpToPosition: 'Konuma dön', send: 'Gönder',
    reactionNames: { '!!': 'Parlak', '!': 'İyi hamle', '!?': 'İlginç' }, reactions: 'Tepkiler',
    feedbackButton: 'Görüşünüz: fikirler ve sorunlar',
    feedbackTitle: 'Neyi iyileştirebiliriz? Bir fikir veya sorun yazın — bunu yalnızca {brand} ekibi görür.',
    feedbackPlaceholder: 'Örneğin: telefonda tahta çok küçük',
    feedbackThanks: 'Teşekkürler! Mesajınız {brand} ekibine ulaştı.',
    feedbackLimit: 'Günde en fazla on mesaj gönderebilirsiniz.', feedbackShort: 'Lütfen en az üç karakter yazın.',
    feedbackLogin: 'Bize yazmak için giriş yapın.',
    replies: n => `${n} yanıt`,
  },
};

export function useV2Copy(): Copy {
  const language = useOptionalLanguage()?.language || 'de';
  return v2Copy[language as Language] ?? v2Copy.de;
}
