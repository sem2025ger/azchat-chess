import { useDesktop } from '../components/schachTreff/useDesktop';
import { translateSectionCopy } from '../i18n/sectionCopy';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, ArrowUpRight, CalendarDays, ChevronDown, Radio, ShieldCheck, MapPin, Trophy, Users, MessageSquare, Search } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../services/supabase';
import '@fontsource/bodoni-moda/latin-600.css';
import '@fontsource/bodoni-moda/latin-ext-600.css';
import '@fontsource/bodoni-moda/latin-700.css';
import '@fontsource/bodoni-moda/latin-ext-700.css';
import './RegionOverview.css';
import { useLanguage } from '../context/LanguageContext';
import { useRegionalCopy } from '../i18n/regionalCopy';
import { BochumNews, NewsFeed } from '../components/nrw/NewsPanels';
import { TodayStrip } from '../components/nrw/TodayStrip';
import { isCategory, isDate, isRegion, type News, type NewsState } from '../components/nrw/newsData';
const regionText: Record<string,Record<'en'|'de'|'az'|'tr'|'ua'|'ru',string>> = {
 "Turniere & Termine": {"de": "Turniere & Termine", "en": "Tournaments & dates", "az": "Turnirlər və tarixlər", "tr": "Turnuvalar ve tarihler", "ua": "Турніри та дати", "ru": "Турниры и даты"},
 "Ligen & Mannschaften": {"de": "Ligen & Mannschaften", "en": "Leagues & teams", "az": "Liqalar və komandalar", "tr": "Ligler ve takımlar", "ua": "Ліги та команди", "ru": "Лиги и команды"},
 "Vereine & Training": {"de": "Vereine & Training", "en": "Clubs & training", "az": "Klublar və məşqlər", "tr": "Kulüpler ve antrenman", "ua": "Клуби та тренування", "ru": "Клубы и тренировки"},
 "Die nächsten eingetragenen Turniere.": {"de": "Die nächsten eingetragenen Turniere.", "en": "Upcoming tournaments listed by clubs.", "az": "Klubların əlavə etdiyi qarşıdakı turnirlər.", "tr": "Kulüplerin eklediği yaklaşan turnuvalar.", "ua": "Найближчі турніри, додані клубами.", "ru": "Ближайшие турниры, добавленные клубами."},
 "Platzierungen und Mannschaftspunkte.": {"de": "Platzierungen und Mannschaftspunkte.", "en": "Standings and team points.", "az": "Sıralama və komanda xalları.", "tr": "Sıralama ve takım puanları.", "ua": "Місця та командні очки.", "ru": "Места в таблице и командные очки."},
 "Vereinsprofile, Kontakte und Trainingszeiten.": {"de": "Vereinsprofile, Kontakte und Trainingszeiten.", "en": "Club profiles, contacts and training times.", "az": "Klub profilləri, əlaqə və məşq vaxtları.", "tr": "Kulüp profilleri, iletişim ve antrenman saatleri.", "ua": "Профілі клубів, контакти та розклад тренувань.", "ru": "Профили клубов, контакты и расписание тренировок."},
 "Alle Termine": {"de": "Alle Termine", "en": "All dates", "az": "Bütün tədbirlər", "tr": "Tüm etkinlikler", "ua": "Усі події", "ru": "Все события"},
 "Tabellen ansehen": {"de": "Tabellen ansehen", "en": "View standings", "az": "Cədvəllərə bax", "tr": "Puan tabloları", "ua": "Переглянути таблиці", "ru": "Смотреть таблицы"},
 "Alle Vereine": {"de": "Alle Vereine", "en": "All clubs", "az": "Bütün klublar", "tr": "Tüm kulüpler", "ua": "Усі клуби", "ru": "Все клубы"},
 "Alle Nachrichten": {"de": "Alle Nachrichten", "en": "All news", "az": "Bütün xəbərlər", "tr": "Tüm haberler", "ua": "Усі новини", "ru": "Все новости"},
 "Anmelden": {"de": "Anmelden", "en": "Sign in", "az": "Daxil ol", "tr": "Giriş yap", "ua": "Увійти", "ru": "Войти"},
 "Datenquelle": {"de": "Datenquelle", "en": "Data source", "az": "Məlumat mənbəyi", "tr": "Veri kaynağı", "ua": "Джерело даних", "ru": "Источник данных"},
 "Spieler suchen": {"de": "Spieler suchen", "en": "Find players", "az": "Oyunçu axtar", "tr": "Oyuncu ara", "ua": "Знайти гравців", "ru": "Поиск игроков"},
 "Gegnervorbereitung": {"de": "Gegnervorbereitung", "en": "Opponent preparation", "az": "Rəqibə hazırlıq", "tr": "Rakibe hazırlık", "ua": "Підготовка до суперника", "ru": "Подготовка к сопернику"},
 "Nachrichten aus den Vereinen": {"de": "Nachrichten aus den Vereinen", "en": "Club news", "az": "Klub xəbərləri", "tr": "Kulüp haberleri", "ua": "Новини клубів", "ru": "Новости клубов"},
 "Vereinsangaben aus NRW · von Vereinen gepflegt.": {"de": "Vereinsangaben aus NRW · von Vereinen gepflegt.", "en": "NRW club information · maintained by clubs.", "az": "NRW klub məlumatları · klublar yeniləyir.", "tr": "NRW kulüp bilgileri · kulüplerce güncellenir.", "ua": "Дані клубів NRW · оновлюються клубами.", "ru": "Сведения о клубах NRW · обновляются клубами."},
  "Verein": {"de": "Verein", "en": "Club", "az": "Klub", "tr": "Kulüp", "ua": "Клуб", "ru": "Клуб"},

"Turniere": { en:"Tournaments", de:"Turniere", az:"Turnirlər", tr:"Turnuvalar", ua:"Турніри", ru:"Турниры" },
"Ligen": { en:"Leagues", de:"Ligen", az:"Liqalar", tr:"Ligler", ua:"Ліги", ru:"Лиги" },
"Vereine": { en:"Clubs", de:"Vereine", az:"Klublar", tr:"Kulüpler", ua:"Клуби", ru:"Клубы" },
"Nachrichten": { en:"News", de:"Nachrichten", az:"Xəbərlər", tr:"Haberler", ua:"Новини", ru:"Новости" },
"Live-Übertragungen": { en:"Live broadcasts", de:"Live-Übertragungen", az:"Canlı yayımlar", tr:"Canlı yayınlar", ua:"Прямі трансляції", ru:"Прямые трансляции" },
"Details ansehen": { en:"View details", de:"Details ansehen", az:"Ətraflı bax", tr:"Detayları gör", ua:"Докладніше", ru:"Подробнее" },
"Termine werden geladen …": { en:"Loading events…", de:"Termine werden geladen …", az:"Tədbirlər yüklənir…", tr:"Etkinlikler yükleniyor…", ua:"Завантаження подій…", ru:"Загрузка событий…" },
"Tabellen werden geladen …": { en:"Loading standings…", de:"Tabellen werden geladen …", az:"Cədvəllər yüklənir…", tr:"Tablolar yükleniyor…", ua:"Завантаження таблиць…", ru:"Загрузка таблиц…" },
"Vereine werden geladen …": { en:"Loading clubs…", de:"Vereine werden geladen …", az:"Klublar yüklənir…", tr:"Kulüpler yükleniyor…", ua:"Завантаження клубів…", ru:"Загрузка клубов…" },
"Nachrichten werden geladen …": { en:"Loading news…", de:"Nachrichten werden geladen …", az:"Xəbərlər yüklənir…", tr:"Haberler yükleniyor…", ua:"Завантаження новин…", ru:"Загрузка новостей…" },
"Region nicht verfügbar": { en:"Region unavailable", de:"Region nicht verfügbar", az:"Region əlçatan deyil", tr:"Bölge kullanılamıyor", ua:"Регіон недоступний", ru:"Регион недоступен" },
"Zurück zu Schach-Treff": { en:"Back to Schach-Treff", de:"Zurück zu Schach-Treff", az:"Schach-Treff-ə qayıt", tr:"Schach-Treff’e dön", ua:"Назад до Schach-Treff", ru:"Назад в Schach-Treff" },
"Regional es Schach": { en:"Regional chess", de:"Regional es Schach", az:"Regional şahmat", tr:"Bölgesel satranç", ua:"Регіональні шахи", ru:"Региональные шахматы" },
"Schach in Nordrhein-Westfalen": { en:"Chess in North Rhine-Westphalia", de:"Schach in Nordrhein-Westfalen", az:"Şimali Reyn-Vestfaliyada şahmat", tr:"Kuzey Ren-Vestfalya’da satranç", ua:"Шахи в Північному Рейні-Вестфалії", ru:"Шахматы в Северном Рейне — Вестфалии" },
"Turniere, Mannschaften, Vereine und Meldungen auf einen Blick.": { en:"Tournaments, teams, clubs and news at a glance.", de:"Turniere, Mannschaften, Vereine und Meldungen auf einen Blick.", az:"Turnirlər, komandalar, klublar və xəbərlər bir baxışda.", tr:"Turnuvalar, takımlar, kulüpler ve haberler bir arada.", ua:"Турніри, команди, клуби та новини в одному місці.", ru:"Турниры, команды, клубы и новости в одном месте." },
"Alle NRW-Themen": { en:"All NRW topics", de:"Alle NRW-Themen", az:"Bütün NRW mövzuları", tr:"Tüm NRW konuları", ua:"Усі теми NRW", ru:"Все темы NRW" },
"Stadt": { en:"City", de:"Stadt", az:"Şəhər", tr:"Şehir", ua:"Місто", ru:"Город" },
"Alle Städte in NRW": { en:"All NRW cities", de:"Alle Städte in NRW", az:"NRW-nin bütün şəhərləri", tr:"NRW’deki tüm şehirler", ua:"Усі міста NRW", ru:"Все города NRW" },
"Keine aktuellen Meldungen verfügbar.": { en:"No current news available.", de:"Keine aktuellen Meldungen verfügbar.", az:"Hazırda xəbər yoxdur.", tr:"Güncel haber yok.", ua:"Немає актуальних новин.", ru:"Актуальных новостей нет." },
"Mein Spieltag": { en:"My matchday", de:"Mein Spieltag", az:"Mənim oyun günüm", tr:"Maç günüm", ua:"Мій ігровий день", ru:"Мой игровой день" },
"Spieler": { en:"Players", de:"Spieler", az:"Oyunçular", tr:"Oyuncular", ua:"Гравці", ru:"Игроки" },
"Vorbereitung": { en:"Preparation", de:"Vorbereitung", az:"Hazırlıq", tr:"Hazırlık", ua:"Підготовка", ru:"Подготовка" },
"Regionales Schach": { en:"Regional chess", de:"Regionales Schach", az:"Regional şahmat", tr:"Bölgesel satranç", ua:"Регіональні шахи", ru:"Региональные шахматы" },
 "Weitere Regionen werden erst nach der Freigabe ihrer Datenquellen aktiviert.": { en:"Other regions will be enabled once their data sources are approved.", de:"Weitere Regionen werden erst nach der Freigabe ihrer Datenquellen aktiviert.", az:"Digər regionlar məlumat mənbələri təsdiq olunduqdan sonra aktiv olacaq.", tr:"Diğer bölgeler veri kaynakları onaylandıktan sonra açılacak.", ua:"Інші регіони з’являться після перевірки джерел даних.", ru:"Другие регионы появятся после проверки источников данных." },
 "Einige Vereinsangaben sind derzeit nicht verfügbar.": { en:"Some club information is currently unavailable.", de:"Einige Vereinsangaben sind derzeit nicht verfügbar.", az:"Bəzi klub məlumatları hazırda əlçatan deyil.", tr:"Bazı kulüp bilgileri şu an kullanılamıyor.", ua:"Деякі дані клубів зараз недоступні.", ru:"Некоторые сведения о клубах сейчас недоступны." },
 "NRW-Daten können derzeit nicht geladen werden.": { en:"NRW data could not be loaded.", de:"NRW-Daten können derzeit nicht geladen werden.", az:"NRW məlumatlarını yükləmək mümkün deyil.", tr:"NRW verileri yüklenemiyor.", ua:"Не вдалося завантажити дані NRW.", ru:"Не удалось загрузить данные NRW." },
 "Turnierkalender nach Anmeldung verfügbar.": { en:"Sign in to see the tournament calendar.", de:"Turnierkalender nach Anmeldung verfügbar.", az:"Turnir təqvimi üçün daxil olun.", tr:"Turnuva takvimi için giriş yapın.", ua:"Увійдіть, щоб переглянути календар турнірів.", ru:"Войдите, чтобы увидеть календарь турниров." },
 "Keine bestätigten kommenden Termine eingetragen.": { en:"No confirmed upcoming events.", de:"Keine bestätigten kommenden Termine eingetragen.", az:"Təsdiqlənmiş qarşıdakı tədbir yoxdur.", tr:"Onaylı yaklaşan etkinlik yok.", ua:"Немає підтверджених майбутніх подій.", ru:"Нет подтверждённых предстоящих событий." },
 "Vereinsliga-Daten nach Anmeldung verfügbar.": { en:"Sign in to see club league data.", de:"Vereinsliga-Daten nach Anmeldung verfügbar.", az:"Klub liqası məlumatları üçün daxil olun.", tr:"Kulüp ligi verileri için giriş yapın.", ua:"Увійдіть для перегляду клубних ліг.", ru:"Войдите, чтобы увидеть клубные лиги." },
 "Noch keine Tabellen eingetragen.": { en:"No standings entered yet.", de:"Noch keine Tabellen eingetragen.", az:"Hələ cədvəl yoxdur.", tr:"Henüz puan tablosu yok.", ua:"Турнірних таблиць ще немає.", ru:"Таблицы пока не добавлены." },
 "chessaz.de ist ein unabhängiges Projekt und keine offizielle Website der Schachverbände.": { en:"chessaz.de is an independent project and not an official website of the chess federations.", de:"chessaz.de ist ein unabhängiges Projekt und keine offizielle Website der Schachverbände.", az:"chessaz.de müstəqil layihədir, şahmat federasiyalarının rəsmi saytı deyil.", tr:"chessaz.de bağımsız bir projedir, satranç federasyonlarının resmî sitesi değildir.", ua:"chessaz.de — незалежний проєкт, а не офіційний сайт шахових федерацій.", ru:"chessaz.de — независимый проект, а не официальный сайт шахматных союзов." },
 "Von Vereinen gepflegt · keine offizielle Live-Tabelle.": { en:"Club-maintained · not official live standings.", de:"Von Vereinen gepflegt · keine offizielle Live-Tabelle.", az:"Klublar tərəfindən yenilənir · rəsmi canlı cədvəl deyil.", tr:"Kulüplerce güncellenir · resmi canlı tablo değil.", ua:"Оновлюється клубами · не офіційна онлайн-таблиця.", ru:"Обновляется клубами · не официальная онлайн-таблица." },
 "Keine veröffentlichten Vereine für diese Auswahl.": { en:"No published clubs match this selection.", de:"Keine veröffentlichten Vereine für diese Auswahl.", az:"Bu seçimə uyğun dərc edilmiş klub yoxdur.", tr:"Bu seçime uygun yayımlanmış kulüp yok.", ua:"За цим фільтром немає опублікованих клубів.", ru:"По этому фильтру опубликованных клубов нет." },
 "Standort nicht ermittelt · Auswahl nach Stadt.": { en:"Location not detected · filter by city.", de:"Standort nicht ermittelt · Auswahl nach Stadt.", az:"Məkan müəyyən edilməyib · şəhərə görə seçin.", tr:"Konum algılanmadı · şehre göre seçin.", ua:"Місце не визначено · вибір за містом.", ru:"Местоположение не определено · выбор по городу." },
 "Nachrichten derzeit nicht verfügbar.": { en:"News currently unavailable.", de:"Nachrichten derzeit nicht verfügbar.", az:"Xəbərlər hazırda əlçatan deyil.", tr:"Haberler şu anda kullanılamıyor.", ua:"Новини наразі недоступні.", ru:"Новости сейчас недоступны." },
 "Schachbezirk Bochum · externe Quelle": { en:"Bochum chess district · external source", de:"Schachbezirk Bochum · externe Quelle", az:"Bochum şahmat bölgəsi · xarici mənbə", tr:"Bochum satranç bölgesi · dış kaynak", ua:"Шаховий округ Бохум · зовнішнє джерело", ru:"Шахматный округ Бохума · внешний источник" },
 "Derzeit keine für NRW verifizierte Live-Übertragung eingebunden.": { en:"No verified NRW live broadcasts are connected yet.", de:"Derzeit keine für NRW verifizierte Live-Übertragung eingebunden.", az:"Hələ NRW üçün təsdiqlənmiş canlı yayım yoxdur.", tr:"Henüz doğrulanmış NRW canlı yayını bağlı değil.", ua:"Поки немає підтверджених трансляцій NRW.", ru:"Пока нет подтверждённых трансляций NRW." },
 "Öffentliche Übertragungen bei Lichess": { en:"Public broadcasts on Lichess", de:"Öffentliche Übertragungen bei Lichess", az:"Lichess-də açıq yayımlar", tr:"Lichess'teki herkese açık yayınlar", ua:"Відкриті трансляції на Lichess", ru:"Открытые трансляции на Lichess" },
 "Lichess-Übersicht ist weltweit und nicht nach NRW gefiltert.": { en:"Lichess listings are worldwide and are not NRW-filtered.", de:"Lichess-Übersicht ist weltweit und nicht nach NRW gefiltert.", az:"Lichess siyahısı qlobaldır və NRW-yə görə süzülmür.", tr:"Lichess listesi küreseldir, NRW filtresi yoktur.", ua:"Список Lichess міжнародний і не фільтрується за NRW.", ru:"Список Lichess глобальный и не фильтруется по NRW." },
 "Schach-Treff Deutschland": { en:"Schach-Treff Germany", de:"Schach-Treff Deutschland", az:"Schach-Treff Almaniya", tr:"Schach-Treff Almanya", ua:"Schach-Treff Німеччина", ru:"Schach-Treff Германия" },

 "NRW": {de:"NRW",en:"NRW",az:"NRW",tr:"NRW",ua:"NRW",ru:"NRW"},
 "Deutschland": {de:"Deutschland",en:"Germany",az:"Almaniya",tr:"Almanya",ua:"Німеччина",ru:"Германия"},
 "Schach in Deutschland": {de:"Schach in Deutschland",en:"Chess in Germany",az:"Almaniyada şahmat",tr:"Almanya’da satranç",ua:"Шахи в Німеччині",ru:"Шахматы в Германии"},
 "Quellen:": {de:"Quellen:",en:"Sources:",az:"Mənbələr:",tr:"Kaynaklar:",ua:"Джерела:",ru:"Источники:"},
 "Schach-Nachrichten aus NRW": {de:"Schach-Nachrichten aus NRW",en:"Chess news from NRW",az:"NRW şahmat xəbərləri",tr:"NRW satranç haberleri",ua:"Шахові новини NRW",ru:"Шахматные новости NRW"},
 "Landesverband & Fachmedien": {de:"Landesverband & Fachmedien",en:"State federation & chess media",az:"Əyalət federasiyası və şahmat mediası",tr:"Eyalet federasyonu ve satranç medyası",ua:"Федерація землі та шахові медіа",ru:"Федерация земли и шахматные СМИ"},
 "Regionale Schachverbände": {de:"Regionale Schachverbände",en:"Regional chess federations",az:"Regional şahmat federasiyaları",tr:"Bölgesel satranç federasyonları",ua:"Регіональні шахові федерації",ru:"Региональные шахматные федерации"},
 "Unsere Stadt": {"de": "Unsere Stadt", "en": "Our city", "az": "Bizim şəhər", "tr": "Bizim şehir", "ua": "Наше місто", "ru": "Наш город"},
 "Schach in Bochum": {"de": "Schach in Bochum", "en": "Chess in Bochum", "az": "Bochumda şahmat", "tr": "Bochum'da satranç", "ua": "Шахи в Бохумі", "ru": "Шахматы в Бохуме"},
 "Schachleben in Bochum": {"de": "Schachleben in Bochum", "en": "Chess life in Bochum", "az": "Bochumda şahmat həyatı", "tr": "Bochum'da satranç hayatı", "ua": "Шахове життя Бохума", "ru": "Шахматная жизнь Бохума"},
 "15 Bezirksvereine mit Webseiten und Vorstandskontakten": {"de": "15 Bezirksvereine mit Webseiten und Vorstandskontakten", "en": "15 district clubs with websites and committee contacts", "az": "15 rayon klubu, saytları və rəhbərliyin əlaqə məlumatları", "tr": "15 bölge kulübünün siteleri ve yönetim iletişim bilgileri", "ua": "15 клубів округу, їхні сайти й контакти керівництва", "ru": "15 клубов округа, их сайты и контакты руководства"},
 "Vereinsnews, Mannschaften und Spielabende": {"de": "Vereinsnews, Mannschaften und Spielabende", "en": "Club news, teams and chess evenings", "az": "Klub xəbərləri, komandalar və şahmat axşamları", "tr": "Kulüp haberleri, takımlar ve satranç akşamları", "ua": "Новини клубу, команди та шахові вечори", "ru": "Новости клуба, команды и шахматные вечера"},
 "Turnierkalender, Vereinsabende und Spielberichte": {"de": "Turnierkalender, Vereinsabende und Spielberichte", "en": "Tournament calendar, club nights and match reports", "az": "Turnir təqvimi, klub axşamları və oyun hesabatları", "tr": "Turnuva takvimi, kulüp akşamları ve maç raporları", "ua": "Календар турнірів, клубні вечори та звіти про матчі", "ru": "Календарь турниров, клубные вечера и отчёты о матчах"},
 "Offene Spielabende in Bochum-Weitmar": {"de": "Offene Spielabende in Bochum-Weitmar", "en": "Open chess evenings in Bochum-Weitmar", "az": "Bochum-Weitmarda açıq şahmat axşamları", "tr": "Bochum-Weitmar'da herkese açık satranç akşamları", "ua": "Відкриті шахові вечори в Бохумі-Вайтмарі", "ru": "Открытые шахматные вечера в Бохуме-Вайтмаре"},
 "Stadtmeisterschaft, Vereinsturniere und Mannschaften": {"de": "Stadtmeisterschaft, Vereinsturniere und Mannschaften", "en": "City championship, club tournaments and teams", "az": "Şəhər çempionatı, klub turnirləri və komandalar", "tr": "Şehir şampiyonası, kulüp turnuvaları ve takımlar", "ua": "Чемпіонат міста, клубні турніри та команди", "ru": "Чемпионат города, клубные турниры и команды"},
 "Offenes Jugendtraining freitags ab 17 Uhr": {"de": "Offenes Jugendtraining freitags ab 17 Uhr", "en": "Open youth training on Fridays from 5 pm", "az": "Cümə günləri saat 17:00-dan açıq gənclər məşqi", "tr": "Cuma günleri 17.00'den itibaren açık gençlik antrenmanı", "ua": "Відкриті тренування для молоді щоп’ятниці з 17:00", "ru": "Открытые тренировки для молодёжи по пятницам с 17:00"},
 "Mannschaften, Spielpläne und Spielberichte": {"de": "Mannschaften, Spielpläne und Spielberichte", "en": "Teams, match schedules and match reports", "az": "Komandalar, oyun cədvəlləri və oyun hesabatları", "tr": "Takımlar, maç takvimleri ve maç raporları", "ua": "Команди, розклад матчів і звіти про ігри", "ru": "Команды, расписание матчей и отчёты об играх"},
 "Städtischer Verweis auf Vereine mit Schachlokalen": {"de": "Städtischer Verweis auf Vereine mit Schachlokalen", "en": "City page pointing to clubs with chess venues", "az": "Şəhərin şahmat məkanı olan klublara keçidi", "tr": "Belediyeden oyun mekânı olan satranç kulüplerine bağlantı", "ua": "Посилання міста на клуби з приміщеннями для гри", "ru": "Городская ссылка на клубы с местами для игры в шахматы"},
 "Neue Meldungen heute: {count}": {de:"Neue Meldungen heute: {count}", en:"New today: {count}", az:"Bu gün yeni xəbərlər: {count}", tr:"Bugün yeni haberler: {count}", ua:"Нових за сьогодні: {count}", ru:"Новых за сегодня: {count}"},
 "Heute keine neuen Meldungen": {de:"Heute keine neuen Meldungen", en:"No new stories today", az:"Bu gün yeni xəbər yoxdur", tr:"Bugün yeni haber yok", ua:"Сьогодні нових повідомлень немає", ru:"Сегодня новых публикаций нет"},
 "Nachrichten werden aktualisiert …": {de:"Nachrichten werden aktualisiert …", en:"Refreshing news…", az:"Xəbərlər yenilənir…", tr:"Haberler güncelleniyor…", ua:"Новини оновлюються…", ru:"Новости обновляются…"},
 "Nachrichten konnten nicht aktualisiert werden.": {de:"Nachrichten konnten nicht aktualisiert werden.", en:"Could not refresh the news.", az:"Xəbərləri yeniləmək mümkün olmadı.", tr:"Haberler güncellenemedi.", ua:"Не вдалося оновити новини.", ru:"Не удалось обновить новости."},
 "Stand {time} · {count} Quellen": {"de": "Stand {time} · {count} Quellen", "en": "Updated at {time} · {count} sources", "az": "Yenilənib {time} · {count} mənbə", "tr": "Güncelleme {time} · {count} kaynak", "ua": "Оновлено о {time} · джерел {count}", "ru": "Обновлено в {time} · источников {count}"},
 "Nach Region filtern": {"de": "Nach Region filtern", "en": "Filter by region", "az": "Bölgə üzrə süzgəc", "tr": "Bölgeye göre filtrele", "ua": "Фільтр за регіоном", "ru": "Фильтр по региону"},
 "Nach Kategorie filtern": {"de": "Nach Kategorie filtern", "en": "Filter by category", "az": "Kateqoriya üzrə süzgəc", "tr": "Kategoriye göre filtrele", "ua": "Фільтр за категорією", "ru": "Фильтр по категории"},
 "Nachrichtenkategorien": {"de": "Nachrichtenkategorien", "en": "News categories", "az": "Xəbər kateqoriyaları", "tr": "Haber kategorileri", "ua": "Категорії новин", "ru": "Категории новостей"},
 "Alle": {"de": "Alle", "en": "All", "az": "Hamısı", "tr": "Tümü", "ua": "Усі", "ru": "Все"},
 "Landesverband": {"de": "Landesverband", "en": "State federation", "az": "Əyalət federasiyası", "tr": "Eyalet federasyonu", "ua": "Федерація землі", "ru": "Федерация земли"},
 "Jugend & Schule": {"de": "Jugend & Schule", "en": "Youth & schools", "az": "Gənclər və məktəblər", "tr": "Gençlik ve okullar", "ua": "Молодь і школи", "ru": "Молодёжь и школы"},
 "Regionen": {"de": "Regionen", "en": "Regions", "az": "Bölgələr", "tr": "Bölgeler", "ua": "Регіони", "ru": "Регионы"},
 "Nordrhein-Westfalen": {"de": "Nordrhein-Westfalen", "en": "North Rhine-Westphalia", "az": "Şimali Reyn-Vestfaliya", "tr": "Kuzey Ren-Vestfalya", "ua": "Північний Рейн-Вестфалія", "ru": "Северный Рейн-Вестфалия"},
 "Ruhrgebiet": {"de": "Ruhrgebiet", "en": "Ruhr region", "az": "Rur bölgəsi", "tr": "Ruhr Bölgesi", "ua": "Рурський регіон", "ru": "Рурский регион"},
 "Niederrhein": {"de": "Niederrhein", "en": "Lower Rhine", "az": "Aşağı Reyn", "tr": "Aşağı Ren", "ua": "Нижній Рейн", "ru": "Нижний Рейн"},
 "Mittelrhein": {"de": "Mittelrhein", "en": "Middle Rhine", "az": "Orta Reyn", "tr": "Orta Ren", "ua": "Середній Рейн", "ru": "Средний Рейн"},
 "Ostwestfalen-Lippe": {"de": "Ostwestfalen-Lippe", "en": "East Westphalia-Lippe", "az": "Şərqi Vestfaliya-Lippe", "tr": "Doğu Vestfalya-Lippe", "ua": "Східна Вестфалія-Ліппе", "ru": "Восточная Вестфалия-Липпе"},
 "Münsterland": {"de": "Münsterland", "en": "Münsterland", "az": "Münsterland", "tr": "Münsterland", "ua": "Мюнстерланд", "ru": "Мюнстерланд"},
 "Südwestfalen": {"de": "Südwestfalen", "en": "South Westphalia", "az": "Cənubi Vestfaliya", "tr": "Güney Vestfalya", "ua": "Південна Вестфалія", "ru": "Южная Вестфалия"},
 "Bochum": {"de": "Bochum", "en": "Bochum", "az": "Bochum", "tr": "Bochum", "ua": "Бохум", "ru": "Бохум"},
 "Zu den Quellen": {"de": "Zu den Quellen", "en": "View sources", "az": "Mənbələrə bax", "tr": "Kaynakları gör", "ua": "Переглянути джерела", "ru": "Смотреть источники"},
 "Weniger anzeigen": {"de": "Weniger anzeigen", "en": "Collapse", "az": "Daha az göstər", "tr": "Daha az göster", "ua": "Згорнути", "ru": "Свернуть"},
 "Alle Seiten ({count})": {"de": "Alle Seiten ({count})", "en": "All websites ({count})", "az": "Bütün saytlar ({count})", "tr": "Tüm siteler ({count})", "ua": "Усі сайти ({count})", "ru": "Все сайты ({count})"},
 "map.niederrhein": {"de": "Niederrhein", "en": "Lower Rhine", "az": "Aşağı Reyn", "tr": "Aşağı Ren", "ua": "Н. Рейн", "ru": "Н. Рейн"},
 "map.muensterland": {"de": "Münsterland", "en": "Münsterland", "az": "Münsterland", "tr": "Münsterland", "ua": "Мюнстерланд", "ru": "Мюнстерланд"},
 "map.owl": {"de": "OWL", "en": "OWL", "az": "OWL", "tr": "OWL", "ua": "OWL", "ru": "OWL"},
 "map.ruhrgebiet": {"de": "Ruhr", "en": "Ruhr", "az": "Rur", "tr": "Ruhr", "ua": "Рур", "ru": "Рур"},
 "map.mittelrhein": {"de": "Mittelrhein", "en": "Mid. Rhine", "az": "Orta Reyn", "tr": "Orta Ren", "ua": "Сер. Рейн", "ru": "Ср. Рейн"},
 "map.suedwestfalen": {"de": "Südwestfalen", "en": "S. Westphalia", "az": "C. Vestfaliya", "tr": "G. Vestfalya", "ua": "Пд. Вестфалія", "ru": "Ю. Вестфалия"},
 "NRW-Regionenkarte": {"de": "NRW-Regionenkarte", "en": "Map of NRW regions", "az": "NRW bölgələrinin xəritəsi", "tr": "NRW bölgeleri haritası", "ua": "Карта регіонів NRW", "ru": "Карта регионов NRW"},
 "Schematische Darstellung": {"de": "schematisch", "en": "schematic", "az": "sxematik", "tr": "şematik", "ua": "схематично", "ru": "схематично"},
 "{region} · {count} Meldungen": {"de": "{region} · {count} Meldungen", "en": "{region} · {count} stories", "az": "{region} · {count} xəbər", "tr": "{region} · {count} haber", "ua": "{region} · новини ({count})", "ru": "{region} · новости ({count})"},
 "{count} weitere anzeigen": {"de": "{count} weitere anzeigen", "en": "Show {count} more", "az": "Daha {count} göstər", "tr": "{count} tane daha göster", "ua": "Показати ще {count}", "ru": "Показать ещё {count}"},
 "Alle Bochumer Nachrichten": {"de": "Alle Bochumer Nachrichten", "en": "All Bochum news", "az": "Bochumun bütün xəbərləri", "tr": "Tüm Bochum haberleri", "ua": "Усі новини Бохума", "ru": "Все новости Бохума"},
 "Hauptquellen": {"de": "Hauptquellen", "en": "Main sources", "az": "Əsas mənbələr", "tr": "Ana kaynaklar", "ua": "Основні джерела", "ru": "Основные источники"},
 "Alle Quellen ({count})": {"de": "Alle Quellen ({count})", "en": "All sources ({count})", "az": "Bütün mənbələr ({count})", "tr": "Tüm kaynaklar ({count})", "ua": "Усі джерела ({count})", "ru": "Все источники ({count})"},
 "Quellen ausblenden": {"de": "Quellen ausblenden", "en": "Hide sources", "az": "Mənbələri gizlət", "tr": "Kaynakları gizle", "ua": "Приховати джерела", "ru": "Скрыть источники"},
 "Schlagzeilen und Links aus öffentlichen RSS-Feeds der Organisationen. Vollständige Texte auf den Seiten der Quellen.": {"de": "Schlagzeilen und Links aus öffentlichen RSS-Feeds der Organisationen. Vollständige Texte auf den Seiten der Quellen.", "en": "Headlines and links from the organizations' public RSS feeds. Full text on the source website.", "az": "Başlıqlar və keçidlər təşkilatların açıq RSS lentlərindən götürülür. Tam mətnlər mənbələrin saytlarındadır.", "tr": "Başlıklar ve bağlantılar kuruluşların herkese açık RSS akışlarından alınır. Tam metinler kaynak sitelerindedir.", "ua": "Заголовки й посилання з відкритих RSS-стрічок організацій. Повні тексти на сайтах джерел.", "ru": "Заголовки и ссылки из открытых RSS-лент организаций. Полные тексты на сайтах источников."},
 "MP": { en:"Match pts", de:"MP", az:"Matç xalı", tr:"Maç puanı", ua:"Матч. очки", ru:"Матч. очки" },
};

import '../styles/sections.css';


type Club = { id:string; slug:string; name:string; city:string };
type Event = { id:string;club_id:string;title:string;starts_at:string;venue:string|null };
type League = { id:string;club_id:string;season:string;league:string;team:string;place:number;played:number;match_points:number };
type Section = 'turniere'|'ligen'|'vereine'|'news'|'live';
const sections: Section[] = ['turniere','ligen','vereine','news','live'];
const sectionLabels: Record<Section,string> = {
 turniere:'Turniere & Termine',ligen:'Ligen & Mannschaften',vereine:'Vereine & Training',news:'Nachrichten',live:'Live-Übertragungen',
};
const sectionDescriptions: Partial<Record<Section,string>> = {
 turniere:'Die nächsten eingetragenen Turniere.',
 ligen:'Platzierungen und Mannschaftspunkte.',
 vereine:'Vereinsprofile, Kontakte und Trainingszeiten.',
};
const server=import.meta.env.VITE_SERVER_URL || '';
const NRW_EXTERNAL_URLS = {
 germanyNewsSources: [
  {name:'Deutscher Schachbund',url:'https://www.schachbund.de/'},
  {name:'Perlen vom Bodensee',url:'https://perlenvombodensee.de/'},
 ],
 official: {
  calendar: 'https://www.schachbund.de/index.php/turnierdatenbank-nordrhein-westfalen.html',
  bundesliga: 'https://www.schachbundesliga.de/',
  nrwLeagues: 'https://ergebnisdienst.schachbund.de/bedh.php?liga=olnr',
  ruhrLeagues: 'https://ergebnisdienst.svr-schach.de/',
  clubFinder: 'https://www.schachbund.de/vereinsfinder.html',
 },
 liveBroadcasts: 'https://lichess.org/broadcast',
 bochumDirectory: [
  {name:'Schachbezirk Bochum',url:'https://sbboblog.wordpress.com/die-vereine/',description:'15 Bezirksvereine mit Webseiten und Vorstandskontakten'},
  {name:'Bochumer Schachverein 02',url:'https://bochumersv02.de/',description:'Vereinsnews, Mannschaften und Spielabende'},
  {name:'SC Gerthe 46 – Werne',url:'https://www.sc-gerthe-46werne.de/',description:'Turnierkalender, Vereinsabende und Spielberichte'},
  {name:'SG Bochum 31',url:'https://sgbochum31.info/',description:'Offene Spielabende in Bochum-Weitmar'},
  {name:'SV Günnigfeld 1922',url:'https://www.sv-guennigfeld1922.de/',description:'Stadtmeisterschaft, Vereinsturniere und Mannschaften'},
  {name:'SV Linden-Dahlhausen 1922',url:'https://svlinden.de/',description:'Offenes Jugendtraining freitags ab 17 Uhr'},
  {name:'SV Wattenscheid 1930',url:'https://www.schachverein-wattenscheid.de/',description:'Mannschaften, Spielpläne und Spielberichte'},
  {name:'Stadt Bochum',url:'https://www.bochum.de/Referat-fuer-Sport-und-Bewegung/Private-Sondersport--und-Vereinsanlagen/Schachlokale-mit-Verein',description:'Städtischer Verweis auf Vereine mit Schachlokalen'},
 ],
 newsSources: {
  statewide: [
   {name:'Schachbund NRW',url:'https://schach-nrw.de/'},
   {name:'Schachjugend NRW',url:'https://www.sjnrw.de/news/news.html'},
   {name:'Schulschach NRW',url:'https://schulschach-nrw.org/news'},
   {name:'DSB · Landesmeldungen',url:'https://www.schachbund.de/nachrichten-der-lv.html'},
   {name:'Schach-Bundesliga',url:'https://www.schachbundesliga.de/'},
   {name:'ChessBase',url:'https://de.chessbase.com/'},
  ],
  regional: [
   {name:'Ruhrgebiet',url:'https://svr-schach.de/'},
   {name:'Niederrhein',url:'https://www.nsv1901.de/'},
   {name:'Mittelrhein · Ergebnisse',url:'https://ergebnisportal.sv-mittelrhein.de/'},
   {name:'Ostwestfalen-Lippe',url:'https://schachverband-owl.de/'},
   {name:'Münsterland',url:'https://www.svmuensterland.de/'},
   {name:'Südwestfalen',url:'https://schach-swf.de/'},
  ],
 },
} as const;
const eventTime=(value:string,language:string)=>new Intl.DateTimeFormat(({en:'en-GB',de:'de-DE',az:'az-AZ',tr:'tr-TR',ua:'uk-UA',ru:'ru-RU'} as Record<string,string>)[language]||'de-DE',{
 dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Berlin',
}).format(new Date(value));
const httpsLink=(value:unknown)=>{
 if(typeof value!=='string')return null;
 try {const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password?url.href:null;}catch{return null;}
};
const regionalClubs=(items:Club[])=>items.filter(c=>c.id&&c.slug&&c.name&&c.city);

function Tile({section,icon,children,count}:{section:Section;icon:ReactNode;children:ReactNode;count?:string}){
 const {language}=useLanguage(); const tr=(x:string)=>regionText[x]?.[language]||translateSectionCopy(x,language);
 return <section className={'nrw-card nrw-card--'+section} aria-labelledby={'nrw-'+section}>
  <div className="nrw-card-head"><span className="nrw-card-icon" aria-hidden="true">{icon}</span>
   <h2 id={'nrw-'+section}>{tr(sectionLabels[section])}</h2>
   {count && <span className="nrw-count">{count}</span>}
  </div>
  {sectionDescriptions[section]&&<p className="nrw-card-subtitle">{tr(sectionDescriptions[section]!)}</p>}
  <div className="nrw-card-content">{children}</div>
 </section>;
}
function RegionDetails(){
 const {language}=useLanguage();const regional=useRegionalCopy();const tr=(x:string)=>regionText[x]?.[language]||regional(x);
 const {regionId,section}=useParams();
 const {user}=useAuth();
 const [clubs,setClubs]=useState<Club[]>([]);
 const [events,setEvents]=useState<Event[]>([]);
 const [leagues,setLeagues]=useState<League[]>([]);
 const [selectedClub,setSelectedClub]=useState<string|null>(null);
 const [city,setCity]=useState('');
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 const [sectionFailures,setSectionFailures]=useState({turniere:false,ligen:false,vereine:false});
 const validRegion=regionId==='nrw';
 const detail=section as Section;
 const newsState = useClubNews(validRegion && detail === 'news', tr('Schachbezirk Bochum · externe Quelle'));
 useEffect(()=>{
  if(!validRegion||detail==='news'||detail==='live')return;
  let active=true;
  const abort=new AbortController();
  const signal=AbortSignal.any([abort.signal,AbortSignal.timeout(15000)]);
  const load=async()=>{
   setLoading(true);setError('');setSectionFailures({turniere:false,ligen:false,vereine:false});
   // Public directory is authoritative for this region. All secondary rows are
   // constrained to published NRW club IDs; no global or cross-region fallback.
   try {
    const base=await supabase.from('clubs_nrw').select('id,slug,name,city').eq('published',true).order('name').abortSignal(signal);
    if(base.error)throw base.error;
    const published=regionalClubs((base.data||[]) as Club[]);
    if(!active)return;
    setClubs(published);
    setEvents([]);setLeagues([]);setSelectedClub(null);
    if(!user||!published.length)return;
    const ids=published.map(c=>c.id);
    const [calendar,rows,membership]=await Promise.all([
     supabase.from('clubs_nrw_calendar').select('id,club_id,title,starts_at,venue')
      .in('club_id',ids).gte('starts_at',new Date().toISOString()).order('starts_at').limit(80).abortSignal(signal),
     supabase.from('clubs_nrw_league_rows').select('id,club_id,season,league,team,place,played,match_points')
      .in('club_id',ids).order('season',{ascending:false}).limit(80).abortSignal(signal),
     supabase.from('clubs_nrw_members').select('club_id').eq('user_id',user.id).abortSignal(signal).maybeSingle(),
    ]);
    if(!active)return;
    if(calendar.error||rows.error){
     setSectionFailures({turniere:!!calendar.error,ligen:!!rows.error,vereine:false});
     setError('Einige Vereinsangaben sind derzeit nicht verfügbar.');
    }
    setEvents(calendar.error?[]:(calendar.data||[]) as Event[]);
    setLeagues(rows.error?[]:(rows.data||[]) as League[]);
    if(!membership.error)setSelectedClub(membership.data?.club_id||null);
   }catch {if(active){setSectionFailures({turniere:true,ligen:true,vereine:true});setError('NRW-Daten können derzeit nicht geladen werden.');}}
   finally{if(active)setLoading(false);}
  };
  void load();
  return ()=>{active=false;abort.abort();};
 },[user?.id,validRegion,detail]);
 const cities=useMemo(()=>[...new Set(clubs.map(c=>c.city))].sort((a,b)=>a.localeCompare(b,'de')),[clubs]);
 const visibleClubs=useMemo(()=>clubs.filter(c=>!city||c.city===city),[city,clubs]);
 const featuredLeagues=useMemo(()=>{
  const own=leagues.filter(r=>r.club_id===selectedClub);
  return own.length?own:leagues;
 },[leagues,selectedClub]);
 const clubName=(id:string)=>clubs.find(c=>c.id===id)?.name||tr('Verein');
 const signIn=(target:Section)=><Link className="nrw-inline nrw-signin" to={'/profile?returnTo='+encodeURIComponent('/region/nrw/'+target)}>{tr('Anmelden')}<ArrowUpRight aria-hidden="true" size={15}/></Link>;
 if(!validRegion)return <section className="nrw-shell"><h1>{tr("Region nicht verfügbar")}</h1><p>{tr("Weitere Regionen werden erst nach der Freigabe ihrer Datenquellen aktiviert.")}</p><Link to="/chat">{tr("Zurück zu Schach-Treff")}</Link></section>;
 const unavailable=<p className="nrw-muted">{tr('Einige Vereinsangaben sind derzeit nicht verfügbar.')}</p>;
 const content:Record<Exclude<Section, 'news'>,ReactNode>={
  turniere:<>{loading?<p className="nrw-muted" role="status">{tr('Termine werden geladen …')}</p>:!user?<><p className="nrw-muted">{tr('Turnierkalender nach Anmeldung verfügbar.')}</p>{signIn('turniere')}</>:sectionFailures.turniere?unavailable:events.length?<ul className="nrw-items">{events.slice(0,40).map(e=><li key={e.id}><time dateTime={e.starts_at}>{eventTime(e.starts_at,language)}</time><strong>{e.title}</strong><small>{clubName(e.club_id)}{e.venue?' · '+e.venue:''}</small></li>)}</ul>:<p className="nrw-muted">{tr('Keine bestätigten kommenden Termine eingetragen.')}</p>}</>,
  ligen:<>{loading?<p className="nrw-muted" role="status">{tr('Tabellen werden geladen …')}</p>:!user?<><p className="nrw-muted">{tr('Vereinsliga-Daten nach Anmeldung verfügbar.')}</p>{signIn('ligen')}</>:sectionFailures.ligen?unavailable:featuredLeagues.length?<ul className="nrw-items">{featuredLeagues.slice(0,40).map(r=><li key={r.id}><span className="nrw-league-meta">{r.season} · {r.league}</span><strong>{r.place}. {r.team}</strong><small>{clubName(r.club_id)}</small><span className="nrw-score">{r.match_points} {tr('MP')}<span> · {r.played} {tr('Spiele')}</span></span></li>)}</ul>:<p className="nrw-muted">{tr('Noch keine Tabellen eingetragen.')}</p>}<details className="section-info"><summary>{tr('Datenquelle')}</summary><small className="nrw-source">{tr('Von Vereinen gepflegt · keine offizielle Live-Tabelle.')}</small></details>{import.meta.env.VITE_SPIELTAG_ENABLED==='true'&&<Link className="nrw-inline" to="/spieltag">{tr('Mein Spieltag')} <ArrowUpRight aria-hidden="true" size={14}/></Link>}</>,
  vereine:<><label className="nrw-select">{tr('Stadt')} <select value={city} onChange={e=>setCity(e.target.value)}><option value="">{tr('Alle Städte in NRW')}</option>{cities.map(c=><option key={c}>{c}</option>)}</select></label>{loading?<p className="nrw-muted" role="status">{tr('Vereine werden geladen …')}</p>:sectionFailures.vereine?unavailable:visibleClubs.length?<ul className="nrw-items">{visibleClubs.slice(0,100).map(c=><li key={c.id}><Link to={'/clubs-nrw/'+encodeURIComponent(c.slug)}><strong>{c.name}</strong><small>{c.city}</small></Link></li>)}</ul>:<p className="nrw-muted">{tr('Keine veröffentlichten Vereine für diese Auswahl.')}</p>}{detail==='vereine'&&<Link className="nrw-inline" to="/clubs-nrw">{tr('Alle Vereine')} <ArrowUpRight aria-hidden="true" size={14}/></Link>}</>,
  live:<><p className="nrw-muted">{tr('Derzeit keine für NRW verifizierte Live-Übertragung eingebunden.')}</p><ExternalLink className="nrw-inline" href={NRW_EXTERNAL_URLS.liveBroadcasts}>{tr('Öffentliche Übertragungen bei Lichess')}</ExternalLink><details className="section-info"><summary>{tr('Info')}</summary><small className="nrw-source">{tr('Lichess-Übersicht ist weltweit und nicht nach NRW gefiltert.')}</small></details></>,

 };
 return <div className="nrw-shell" lang={language === "ua" ? "uk" : language} data-region-overview="nrw">
  <header className="nrw-header">
   <div className="nrw-header-top"><span className="nrw-kicker"><MapPin size={14} aria-hidden="true"/> {tr("Regionales Schach")}</span><span className="nrw-region-code" aria-current="page">NRW</span></div>
   <h1>{tr("Schach in Nordrhein-Westfalen")}</h1>
   <p>{tr("Turniere, Mannschaften, Vereine und Meldungen auf einen Blick.")}</p>
   <div className="nrw-links">{import.meta.env.VITE_VORBEREITUNG_ENABLED==='true'&&<Link to="/vorbereitung"><ShieldCheck size={15} aria-hidden="true"/> {tr("Gegnervorbereitung")}</Link>}</div>
  </header>
  {detail&&<div className="nrw-back"><Link to="/region/nrw"><ArrowLeft size={16} aria-hidden="true"/> {tr("Alle NRW-Themen")}</Link><span>{tr(sectionLabels[detail])}</span></div>}
  {error&&<p className="nrw-error" role="alert">{tr(error)}</p>}
   <div className="nrw-content">
    <div className="nrw-grid nrw-grid--detail">
    {detail==='turniere'&&<Tile section="turniere" icon={<CalendarDays size={19}/>} count={events.length?String(events.length):undefined}>{content.turniere}</Tile>}
    {detail==='ligen'&&<Tile section="ligen" icon={<Trophy size={19}/>} count={featuredLeagues.length?String(featuredLeagues.length):undefined}>{content.ligen}</Tile>}
    {detail==='vereine'&&<Tile section="vereine" icon={<Users size={19}/>} count={visibleClubs.length?String(visibleClubs.length):undefined}>{content.vereine}</Tile>}
    {detail==='news'&&<RegionalNewsFeed state={newsState} language={language} tr={tr} detail/>}
    {detail==='live'&&<Tile section="live" icon={<Radio size={19}/>}>{content.live}</Tile>}
   </div>
     {detail==='news'&&<NrwNewsSources tr={tr}/>}
     <footer className="nrw-footer"><span>{tr('Vereinsangaben aus NRW · von Vereinen gepflegt.')}</span><Link to="/chat"><MessageSquare size={16} aria-hidden="true"/>{tr('Schach-Treff Deutschland')}<ArrowUpRight size={14} aria-hidden="true"/></Link></footer>
   </div>
 </div>;
}


function ExternalLink({href,children,className}:{href:string;children:ReactNode;className?:string}){
 return <a className={className} href={href} target="_blank" rel="noopener noreferrer">
  {children}<ArrowUpRight aria-hidden="true" size={15}/>
 </a>;
}

type NewsScope = 'nrw' | 'germany';
const germanyFeedEnabled = import.meta.env.VITE_NRW_GERMANY_FEED_ENABLED === 'true';

function NewsScopeSwitch({ scope, onSelect, tr, layoutV3, header }: {
 scope: NewsScope; onSelect: (scope: NewsScope) => void; tr: (value: string) => string; layoutV3?: boolean; header?: boolean;
}) {
 return <div className={'nrw-news-filters' + (layoutV3 ? ' nrw-v3-news-tabs' : '') + (header ? ' nrw-v3-header-tabs' : '')} role="group" aria-label={tr('Nachrichten')}>
  <button type="button" aria-pressed={scope === 'nrw'} onClick={() => onSelect('nrw')}>{tr('NRW')}</button>
  <button type="button" aria-pressed={scope === 'germany'} onClick={() => onSelect('germany')}>{layoutV3 && <span className="nrw-v3-germany-mark" aria-hidden="true"/>}{tr('Deutschland')}</button>
 </div>;
}

// headerScope: the switch sits in the page header, so the news heading names the selected region.
function RegionalNewsFeed({ state, language, tr, detail, layoutV3, headerScope }: Omit<Parameters<typeof NewsFeed>[0], 'tabs' | 'v3Tabs' | 'v3Sources' | 'scope'> & { headerScope?: NewsScope }) {
 const [selected, setSelected] = useState<NewsScope>('nrw');
 const scope = headerScope ?? selected;
 const germany = germanyFeedEnabled && scope === 'germany';
 const germanyState = useClubNews(germany, '', true);
 const tabs = germanyFeedEnabled && !headerScope && <NewsScopeSwitch scope={scope} onSelect={setSelected} tr={tr} layoutV3={layoutV3}/>;
 const sources = germany && <small id="nrw-germany-sources">{tr('Quellen:')}{' '}
   {NRW_EXTERNAL_URLS.germanyNewsSources.map(({ name, url }, index) =>
    <span key={url}>{index > 0 && ', '}<ExternalLink href={url}>{name}</ExternalLink></span>)}
  </small>;
 return <NewsFeed state={germany ? germanyState : state} language={language} tr={tr} detail={detail} germany={germany}
  tabs={!layoutV3 && germanyFeedEnabled ? <>{tabs}{sources}</> : undefined} v3Tabs={tabs} v3Sources={sources} layoutV3={layoutV3}
  scope={headerScope && tr(germany ? 'Deutschland' : 'NRW')}/>;
}

type NewsPayload = Pick<NewsState, 'news' | 'updatedAt' | 'sourcesOk' | 'now'>;
const NEWS_CACHE_MS = 24 * 60 * 60_000;
const emptyNews = (): NewsPayload => ({ news: [], updatedAt: null, sourcesOk: null, now: Date.now() });
const newsCacheKey = (germany: boolean) => 'chessaz-public-news-v1:' + server + ':' + (germany ? 'de' : 'nrw');

function parseNewsPayload(data: unknown, germany: boolean) {
 if (!data || typeof data !== 'object') throw new Error('Invalid news response');
 const body = data as Record<string, unknown>;
 const hasRefreshStatus = typeof body.refreshPending === 'boolean' && typeof body.refreshFailed === 'boolean';
 const updatedAt = isDate(body.updatedAt) ? body.updatedAt : null;
 const aggregated = Boolean(updatedAt || hasRefreshStatus);
 if (germany && !aggregated) throw new Error('Germany news unavailable');
 const news: News[] = [];
 const urls = new Set<string>();
 for (const item of Array.isArray(body.items) ? body.items : []) {
  const url = httpsLink(item?.url);
  if (!url || urls.has(url) || typeof item?.title !== 'string' || !item.title.trim()) continue;
  if (aggregated) {
   const validScope = germany ? item.region === 'de' && item.category === 'deutschland'
    : isRegion(item.region) && isCategory(item.category);
   if (!validScope || typeof item.source !== 'string' || typeof item.shortName !== 'string') continue;
  }
  urls.add(url);
  news.push({
   title: item.title, url, source: aggregated ? item.source : '', shortName: aggregated ? item.shortName : '',
   region: aggregated ? item.region : 'bochum', category: aggregated ? item.category : 'region',
   publishedAt: isDate(item.publishedAt) ? item.publishedAt : null,
  });
  if (news.length === 30) break;
 }
 const payload: NewsPayload = {
  news, updatedAt,
  sourcesOk: typeof body.sourcesOk === 'number' && Number.isSafeInteger(body.sourcesOk) && body.sourcesOk >= 0 ? body.sourcesOk : null,
  now: Date.now(),
 };
 return { payload, hasRefreshStatus, refreshPending: body.refreshPending === true, refreshFailed: body.refreshFailed === true };
}

const withinNewsCacheAge = (payload: NewsPayload) => {
 const checked = payload.updatedAt ? Date.parse(payload.updatedAt) : NaN;
 return Number.isFinite(checked) && checked <= Date.now() && Date.now() - checked < NEWS_CACHE_MS;
};

// Only public RSS headline metadata is cached, separately for NRW/Germany
// and per API origin. No session, member, club or private player data.
function readNewsCache(germany: boolean): NewsPayload | undefined {
 try {
  const saved = sessionStorage.getItem(newsCacheKey(germany));
  if (!saved || saved.length > 100_000) return undefined;
  const { payload, hasRefreshStatus } = parseNewsPayload(JSON.parse(saved), germany);
  if (hasRefreshStatus && withinNewsCacheAge(payload) && payload.news.length) return payload;
 } catch { /* Storage is optional. */ }
}

function rememberNews(payload: NewsPayload, germany: boolean, refreshFailed: boolean) {
 try {
  if (!payload.news.length || !withinNewsCacheAge(payload)) {
   if (!refreshFailed) sessionStorage.removeItem(newsCacheKey(germany));
   return;
  }
  sessionStorage.setItem(newsCacheKey(germany), JSON.stringify({
   items: payload.news, updatedAt: payload.updatedAt, sourcesOk: payload.sourcesOk,
   refreshPending: false, refreshFailed,
  }));
 } catch { /* Storage is optional. */ }
}

function useClubNews(enabled: boolean, legacyName: string, germany = false): NewsState {
 const [payload, setPayload] = useState<NewsPayload>(() => server && window.matchMedia('(min-width: 1024px)').matches
  ? readNewsCache(germany) ?? emptyNews() : emptyNews());
 const [newsLoading, setNewsLoading] = useState(enabled && Boolean(server) && !payload.news.length);
 const [newsError, setNewsError] = useState(enabled && !server);
 const [newsRefreshing, setNewsRefreshing] = useState(Boolean(payload.news.length));

 useEffect(() => {
  if (!enabled || !server) return;
  const abort = new AbortController();
  const desktop = window.matchMedia('(min-width: 1024px)');
  const refreshMs = 15 * 60_000;
  const retryMs = 60_000;
  let nextCheck = 0;
  let pending = false;
  let timer: number | undefined;
  let quickRetries = 0;
  const load = () => {
   pending = true;
   window.clearTimeout(timer);
   const fast = desktop.matches;
   if (fast) {
    setNewsRefreshing(true);
    setPayload(previous => previous.updatedAt && !withinNewsCacheAge(previous) ? emptyNews() : previous);
   }
   void fetch(server + (germany ? '/api/clubs-nrw/germany-news' : '/api/clubs-nrw/news') + (fast ? '?refresh=background' : ''), {
    signal: AbortSignal.any([abort.signal, AbortSignal.timeout(12000)]),
    headers: { Accept: 'application/json' },
    ...(fast ? { cache: 'no-store' as const } : {}),
   }).then(async response => {
    if (!response.ok) throw new Error('Club news unavailable');
    const data = await response.json();
    if (abort.signal.aborted) return;
    const parsed = parseNewsPayload(data, germany);
    const next = parsed.payload;
    const managed = fast && parsed.hasRefreshStatus;
    const refreshing = managed && parsed.refreshPending;
    const failed = managed && parsed.refreshFailed;
    setNewsError(failed);
    setNewsRefreshing(refreshing);
    if (failed && !next.news.length && !next.sourcesOk) {
     // A source outage must not wipe a recent successful browser snapshot.
     setPayload(previous => withinNewsCacheAge(previous) ? { ...previous, now: Date.now() } : next);
    } else {
     setPayload(next);
     if (managed && !refreshing) rememberNews(next, germany, failed);
    }
    // A cached server response is not a completed refresh. Recheck promptly
    // twice, then fall back to the bounded one-minute retry cadence.
    nextCheck = Date.now() + (refreshing ? (quickRetries++ < 2 ? 5_000 : retryMs) : failed ? retryMs : refreshMs);
    if (!refreshing) quickRetries = 0;
   }).catch(() => {
    if (!abort.signal.aborted) {
     setNewsError(true);
     setNewsRefreshing(false);
     setPayload(previous => fast && previous.updatedAt && !withinNewsCacheAge(previous) ? emptyNews() : { ...previous, now: Date.now() });
    }
    quickRetries = 0;
    nextCheck = Date.now() + retryMs;
   }).finally(() => {
    pending = false;
    if (!abort.signal.aborted) {
     setNewsLoading(false);
     if (desktop.matches) timer = window.setTimeout(refresh, Math.max(0, nextCheck - Date.now()));
    }
   });
  };
  const refresh = () => {
   // A phone has no timer: it checks when the reader comes back to a page that was left open.
   if (document.visibilityState === 'visible' && !pending && Date.now() >= nextCheck) load();
  };
  load();
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('focus', refresh);
  desktop.addEventListener('change', refresh);
  return () => {
   abort.abort();
   window.clearTimeout(timer);
   document.removeEventListener('visibilitychange', refresh);
   window.removeEventListener('focus', refresh);
   desktop.removeEventListener('change', refresh);
  };
 }, [enabled, germany]);

 const news = payload.updatedAt ? payload.news : payload.news.map(item => ({ ...item, source: legacyName, shortName: legacyName }));
 if (germany && enabled) {
  return { ...payload, news, newsRefreshing, newsLoading: Boolean(server && !payload.updatedAt && !newsError), newsError: !server || newsError };
 }
 return { ...payload, news, newsLoading: newsLoading || newsRefreshing && !news.length, newsError, newsRefreshing };
}

const NRW_NEWS_SOURCE_GROUPS = [
 {title:'Landesverband & Fachmedien',sources:NRW_EXTERNAL_URLS.newsSources.statewide},
 {title:'Regionale Schachverbände',sources:NRW_EXTERNAL_URLS.newsSources.regional},
] as const;
const keySources = NRW_EXTERNAL_URLS.newsSources.statewide.filter(({name}) =>
 ['Schachbund NRW', 'Schachjugend NRW', 'Schulschach NRW', 'ChessBase'].includes(name),
);
const sourceCount = NRW_NEWS_SOURCE_GROUPS.reduce((count, group) => count + group.sources.length, 0);

function NrwNewsSources({tr}:{tr:(value:string)=>string}){
 const [expanded, setExpanded] = useState(false);
 return <section className="nrw-news-sources" id="nrw-main-sources" aria-labelledby="nrw-sources-title">
  <div className="nrw-sources-heading">
   <h2 id="nrw-sources-title">{tr('Hauptquellen')}</h2>
   <button type="button" aria-expanded={expanded} aria-controls="nrw-source-directory" onClick={() => setExpanded(!expanded)}>
    {expanded ? tr('Quellen ausblenden') : tr('Alle Quellen ({count})').replace('{count}', String(sourceCount))}
    <ChevronDown size={15} aria-hidden="true"/>
   </button>
  </div>
  {expanded ? <div className="nrw-news-source-groups" id="nrw-source-directory">
   {NRW_NEWS_SOURCE_GROUPS.map(group => <div key={group.title}>
    <h3>{tr(group.title)}</h3>
    <div className="nrw-news-source-list">
     {group.sources.map(({name,url}) => <ExternalLink key={url} href={url} className="nrw-news-source-link">{name}</ExternalLink>)}
    </div>
   </div>)}
  </div> : <div className="nrw-news-source-list" id="nrw-source-directory">
   {keySources.map(({name,url}) => <ExternalLink key={url} href={url} className="nrw-news-source-link">{name}</ExternalLink>)}
  </div>}
 </section>;
}

const v3MainSources = [
 ...NRW_EXTERNAL_URLS.newsSources.statewide,
 NRW_EXTERNAL_URLS.germanyNewsSources[1],
 NRW_EXTERNAL_URLS.bochumDirectory[0],
];
const v3SourceGroups = [
 { title: 'Regionale Schachverbände', sources: NRW_EXTERNAL_URLS.newsSources.regional },
 { title: 'Bochumer Vereine', sources: NRW_EXTERNAL_URLS.bochumDirectory.slice(1) },
];
const v3SourceCount = v3MainSources.length + v3SourceGroups.reduce((count, group) => count + group.sources.length, 0);
const normalizeSourceSearch = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

function NrwNewsSourcesV3({tr}:{tr:(value:string)=>string}){
 const [expanded, setExpanded] = useState(false);
 const [search, setSearch] = useState('');
 const query = normalizeSourceSearch(search);
 const open = expanded || Boolean(query);
 const matches = (sources: readonly {name:string;url:string}[]) => sources.filter(
  ({name}) => normalizeSourceSearch(name).includes(query),
 );
 const main = matches(v3MainSources);
 const groups = v3SourceGroups.map(({title,sources}) => ({title,sources:matches(sources)}));
 const hasMatches = main.length > 0 || groups.some(({sources}) => sources.length > 0);
 const searchLabel = tr('Website finden, z. B. Gerthe');
 const chips = (sources: readonly {name:string;url:string}[]) => <ul className="nrw-v3-sources-grid">
  {sources.map(({name,url}) => <li key={url}>
   <ExternalLink href={url} className="nrw-v3-source-chip"><span>{name}</span></ExternalLink>
  </li>)}
 </ul>;
 return <section className="nrw-news-sources nrw-v3-sources" id="nrw-main-sources" aria-labelledby="nrw-sources-title">
  <div className="nrw-sources-heading nrw-v3-sources-head">
   <div>
    <h2 id="nrw-sources-title">{tr('Hauptquellen')}</h2>
    <p className="nrw-v3-sources-subtitle">{tr('Alle Seiten an einem Ort: Verbände, Medien, Bochumer Vereine')}</p>
   </div>
   <div className="nrw-v3-sources-controls">
    <div className="nrw-v3-sources-search">
     <Search size={16} aria-hidden="true"/>
     <input type="search" aria-label={searchLabel} placeholder={searchLabel}
     value={search} onChange={event => setSearch(event.currentTarget.value)}
     onKeyDown={event => {
      if (event.key === 'Escape' && search) {
       event.preventDefault();
       setSearch('');
      }
     }}/>
    </div>
    <button type="button" aria-expanded={open} aria-controls="nrw-v3-source-directory"
     onClick={() => { if (open) setSearch(''); setExpanded(!open); }}>
     {open ? tr('Quellen ausblenden') : tr('Alle Quellen ({count})').replace('{count}', String(v3SourceCount))}
     <ChevronDown size={15} aria-hidden="true"/>
    </button>
   </div>
  </div>
  {main.length > 0 && <div><p className="nrw-v3-sources-label">{tr('Wichtigste')}</p>{chips(main)}</div>}
  <div id="nrw-v3-source-directory" hidden={!open}>
   {open && groups.filter(({sources}) => sources.length > 0).map(({title,sources}) =>
    <section className="nrw-v3-sources-group" key={title}>
     <h3>{tr(title)}</h3>
     {chips(sources)}
    </section>)}
  </div>
  {!hasMatches && <p className="nrw-v3-no-sites" role="status">{tr('Keine Websites gefunden')}</p>}
 </section>;
}

const officialCards = [
 {section:'turniere',Icon:CalendarDays,description:'Offizieller NRW-Turnierkalender des Deutschen Schachbunds.',
  links:[{label:'NRW-Kalender öffnen',href:NRW_EXTERNAL_URLS.official.calendar}]},
 {section:'ligen',Icon:Trophy,description:'Tabellen und Spielergebnisse auf den offiziellen Portalen.',
  links:[
   {label:'Schach-Bundesliga',href:NRW_EXTERNAL_URLS.official.bundesliga},
   {label:'NRW-Ligen',href:NRW_EXTERNAL_URLS.official.nrwLeagues},
   {label:'Ruhr-Ligen',href:NRW_EXTERNAL_URLS.official.ruhrLeagues},
  ]},
 {section:'vereine',Icon:Users,description:'Verein in der Nähe finden. Trainingszeiten und Kontakte stehen auf der Vereinswebsite.',
  links:[{label:'Verein finden',href:NRW_EXTERNAL_URLS.official.clubFinder}]},
] as const;

function NrwLanding(){
 const {language}=useLanguage();
 const regional=useRegionalCopy();
 const tr=(value:string)=>regionText[value]?.[language]||regional(value);
 const newsState = useClubNews(true, tr('Schachbezirk Bochum · externe Quelle'));
 const layoutV3 = import.meta.env.VITE_NRW_LAYOUT_V3 === 'true';
 // Desktop: the switch complements the page title. Smaller screens keep it beside the news.
 const headerSwitch = useDesktop() && layoutV3 && germanyFeedEnabled;
 const [scope, setScope] = useState<NewsScope>('nrw');

 return <div className="nrw-shell nrw-overview" lang={language==='ua'?'uk':language} data-region-overview="nrw" data-layout={layoutV3 ? 'v3' : undefined}>
  <header className="nrw-header">
   <h1>{tr('Schach in Nordrhein-Westfalen')}</h1>
   <p>{tr('Turniere, Mannschaften, Vereine und News an einem Ort')}</p>
   {headerSwitch && <NewsScopeSwitch scope={scope} onSelect={setScope} tr={tr} layoutV3 header/>}
  </header>

  {layoutV3 && <TodayStrip state={newsState} language={language} tr={tr}
   bundesligaUrl={NRW_EXTERNAL_URLS.official.bundesliga} calendarUrl={NRW_EXTERNAL_URLS.official.calendar}
   bochumDistrict={NRW_EXTERNAL_URLS.bochumDirectory[0]}/>}

  <div className="nrw-news-grid">
   <RegionalNewsFeed state={newsState} language={language} tr={tr} layoutV3={layoutV3} headerScope={headerSwitch ? scope : undefined}/>
   <BochumNews state={newsState} language={language} tr={tr} directory={NRW_EXTERNAL_URLS.bochumDirectory}/>
  </div>

  <div className="nrw-grid">
   {officialCards.map(({section,Icon,description,links})=><section key={section} className="nrw-card" aria-labelledby={'nrw-'+section}>
    <div className="nrw-card-head">
     {!layoutV3 && <Icon aria-hidden="true" size={19} className="nrw-card-icon"/>}
     <h2 id={'nrw-'+section}>{tr(sectionLabels[section])}</h2>
    </div>
    <p className="nrw-card-subtitle">{tr(description)}</p>
    <div className={layoutV3 ? 'nrw-official-links nrw-v3-inline-links' : 'nrw-official-links'}>
     {links.map(({label,href})=><ExternalLink key={href} href={href}>{tr(label)}</ExternalLink>)}
    </div>
   </section>)}
  </div>

  {layoutV3 ? <NrwNewsSourcesV3 tr={tr}/> : <NrwNewsSources tr={tr}/>}
  <footer className="nrw-news-disclosure">
   <span>{tr('Schlagzeilen und Links aus öffentlichen RSS-Feeds der Organisationen. Vollständige Texte auf den Seiten der Quellen.')} {tr('chessaz.de ist ein unabhängiges Projekt und keine offizielle Website der Schachverbände.')}</span>
   <Link to="/region/nrw/live">{layoutV3 && <span className="nrw-v3-live-dot" aria-hidden="true"/>}{tr('Live-Übertragungen')}<ArrowRight aria-hidden="true" size={15}/></Link>
  </footer>
 </div>;
}

export default function RegionOverview(){
 const {regionId,section}=useParams();
 return regionId==='nrw'&&!sections.includes(section as Section)
  ? <NrwLanding/>
  : <RegionDetails key={section}/>;
}
