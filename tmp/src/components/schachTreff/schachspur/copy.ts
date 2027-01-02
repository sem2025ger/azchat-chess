import { useOptionalLanguage } from '../../../context/LanguageContext';
import type { Language } from '../../../translations';

export const schachspurEnabled = import.meta.env.VITE_SCHACHSPUR === 'true';
const keys = ['title','myGames','today','total','visible','wins','draws','losses','date','opponent','color','result','control','white','black','empty','hidden','unavailable','retry','previous','next','back','expand','restore','hideGames','gameUnavailable','loading'] as const;
type Copy = Record<(typeof keys)[number], string>;
const rows: Record<Language, readonly string[]> = {
  de: ['Schachhistorie','Meine Partien','Partien heute','Alle Partien','Sichtbare Partien','Siege','Remis','Niederlagen','Datum','Gegner','Farbe','Ergebnis','Bedenkzeit','Weiß','Schwarz','Noch keine Partien','Dieser Spieler verbirgt seine Partien.','Partien nicht verfügbar.','Erneut versuchen','Vorherige Seite','Nächste Seite','Zur Liste','Vollbild','Fenster verkleinern','Meine Partien vor anderen Spielern verbergen','Partie nicht verfügbar.','Wird geladen…'],
  en: ['Chess history','My games','Games today','All games','Visible games','Wins','Draws','Losses','Date','Opponent','Colour','Result','Time control','White','Black','No games yet','This player hides their games.','Games not available.','Retry','Previous page','Next page','Back to list','Full screen','Exit full screen','Hide my games from other players','Game not available.','Loading…'],
  az: ['Şahmat tarixçəsi','Oyunlarım','Bu gün oyunlar','Bütün oyunlar','Görünən oyunlar','Qələbələr','Heç-heçələr','Məğlubiyyətlər','Tarix','Rəqib','Rəng','Nəticə','Vaxt nəzarəti','Ağ','Qara','Hələ oyun yoxdur','Bu oyunçu oyunlarını gizlədir.','Oyunlar əlçatan deyil.','Yenidən cəhd et','Əvvəlki səhifə','Növbəti səhifə','Siyahıya qayıt','Tam ekran','Tam ekrandan çıx','Oyunlarımı digər oyunçulardan gizlət','Oyun əlçatan deyil.','Yüklənir…'],
  tr: ['Satranç geçmişi','Oyunlarım','Bugünkü oyunlar','Tüm oyunlar','Görülebilen oyunlar','Galibiyetler','Beraberlikler','Mağlubiyetler','Tarih','Rakip','Renk','Sonuç','Zaman kontrolü','Beyaz','Siyah','Henüz oyun yok','Bu oyuncu oyunlarını gizliyor.','Oyunlar kullanılamıyor.','Tekrar dene','Önceki sayfa','Sonraki sayfa','Listeye dön','Tam ekran','Tam ekrandan çık','Oyunlarımı diğer oyunculardan gizle','Oyun kullanılamıyor.','Yükleniyor…'],
  ua: ['Шахова історія','Мої партії','Партії сьогодні','Усі партії','Доступні партії','Перемоги','Нічиї','Поразки','Дата','Суперник','Колір','Результат','Контроль часу','Білі','Чорні','Ще немає партій','Цей гравець приховує свої партії.','Партії недоступні.','Повторити спробу','Попередня сторінка','Наступна сторінка','До списку','На весь екран','Вийти з повноекранного режиму','Приховати мої партії від інших гравців','Партія недоступна.','Завантаження…'],
  ru: ['Шахматная история','Мои партии','Партий сегодня','Все партии','Доступные партии','Победы','Ничьи','Поражения','Дата','Соперник','Цвет','Результат','Контроль времени','Белые','Чёрные','Пока нет партий','Этот игрок скрывает свои партии.','Партии недоступны.','Повторить попытку','Предыдущая страница','Следующая страница','К списку','На весь экран','Выйти из полноэкранного режима','Скрыть мои партии от других игроков','Партия недоступна.','Загрузка…'],
};
export function useSchachspurCopy(): Copy {
  const language = useOptionalLanguage()?.language ?? 'de';
  return Object.fromEntries(keys.map((key,i) => [key, rows[language][i]])) as Copy;
}
