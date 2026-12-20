import type { Language } from '../translations';
const en = {
  share:'Copy PGN', compare:'Compare', plies:'plies', start:'Play from here', title:'Play computer', side:'Your pieces', level:'Computer level', play:'Start', stop:'Return to analysis', retry:'Try again', save:'Save variation', variations:'My variations', empty:'No saved variations', white:'White', black:'Black', thinking:'Computer is thinking…', ended:'Position finished', error:'Computer unavailable. Try again.', load:'Open', delete:'Delete', branch:'Variation', notAvailable:'Choose a playable position',
  yourMove:'Your move', saved:'Variation saved', link:'Share', linkCopied:'Link copied', pgnCopied:'PGN copied', copyFailed:'Copy failed', evaluation:'Evaluation', delta:'vs. start', critical:'Critical move', evaluating:'Evaluating…', evalError:'Evaluation unavailable. Try again.', shared:'Shared variation opened', sharedInvalid:'Shared link is invalid', sameRoot:'Same starting position', compareHint:'Save two or more variations from the same position to compare them.', noMistake:'No serious mistake', tab:'Training',
};
export const multiverseCopy: Record<Language, typeof en> = {
en,
ru:{share:'Копировать PGN',compare:'Сравнить',plies:'полуходов',start:'Играть отсюда',title:'Игра с компьютером',side:'Ваши фигуры',level:'Уровень компьютера',play:'Начать',stop:'Вернуться к анализу',retry:'Попробовать снова',save:'Сохранить вариант',variations:'Мои варианты',empty:'Сохранённых вариантов нет',white:'Белые',black:'Чёрные',thinking:'Компьютер думает…',ended:'Позиция завершена',error:'Компьютер недоступен. Повторите попытку.',load:'Открыть',delete:'Удалить',branch:'Вариант',notAvailable:'Выберите игровую позицию',
  yourMove:'Ваш ход',saved:'Вариант сохранён',link:'Поделиться',linkCopied:'Ссылка скопирована',pgnCopied:'PGN скопирован',copyFailed:'Не удалось скопировать',evaluation:'Оценка',delta:'к началу',critical:'Критический ход',evaluating:'Оцениваем…',evalError:'Оценка недоступна. Повторите попытку.',shared:'Открыт вариант по ссылке',sharedInvalid:'Ссылка недействительна',sameRoot:'Одна начальная позиция',compareHint:'Сохраните два и более варианта из одной позиции, чтобы сравнить их.',noMistake:'Серьёзных ошибок нет',tab:'Тренировка'},
de:{share:'PGN kopieren',compare:'Vergleichen',plies:'Halbzüge',start:'Ab hier spielen',title:'Gegen Computer spielen',side:'Deine Figuren',level:'Computerstärke',play:'Starten',stop:'Zurück zur Analyse',retry:'Erneut versuchen',save:'Variante speichern',variations:'Meine Varianten',empty:'Noch keine gespeicherten Varianten',white:'Weiß',black:'Schwarz',thinking:'Computer denkt…',ended:'Stellung beendet',error:'Computer nicht verfügbar. Erneut versuchen.',load:'Öffnen',delete:'Löschen',branch:'Variante',notAvailable:'Spielbare Stellung wählen',
  yourMove:'Du bist am Zug',saved:'Variante gespeichert',link:'Teilen',linkCopied:'Link kopiert',pgnCopied:'PGN kopiert',copyFailed:'Kopieren fehlgeschlagen',evaluation:'Bewertung',delta:'zum Start',critical:'Kritischer Zug',evaluating:'Bewertung läuft…',evalError:'Bewertung nicht verfügbar. Erneut versuchen.',shared:'Geteilte Variante geöffnet',sharedInvalid:'Geteilter Link ist ungültig',sameRoot:'Gleiche Ausgangsstellung',compareHint:'Speichere zwei oder mehr Varianten aus derselben Stellung, um sie zu vergleichen.',noMistake:'Kein grober Fehler',tab:'Training'},
az:{share:'PGN-ni köçür',compare:'Müqayisə et',plies:'yarımgediş',start:'Buradan oyna',title:'Kompüterlə oyun',side:'Sizin fiqurlarınız',level:'Kompüterin səviyyəsi',play:'Başla',stop:'Təhlilə qayıt',retry:'Yenidən sına',save:'Variantı saxla',variations:'Variantlarım',empty:'Saxlanmış variant yoxdur',white:'Ağlar',black:'Qaralar',thinking:'Kompüter düşünür…',ended:'Mövqe başa çatıb',error:'Kompüter əlçatan deyil. Yenidən yoxlayın.',load:'Aç',delete:'Sil',branch:'Variant',notAvailable:'Oynanıla bilən mövqe seçin',
  yourMove:'Sizin gedişiniz',saved:'Variant saxlanıldı',link:'Paylaş',linkCopied:'Keçid kopyalandı',pgnCopied:'PGN kopyalandı',copyFailed:'Kopyalamaq alınmadı',evaluation:'Qiymət',delta:'başlanğıca görə',critical:'Kritik gediş',evaluating:'Qiymətləndirilir…',evalError:'Qiymət əlçatan deyil. Yenidən yoxlayın.',shared:'Paylaşılan variant açıldı',sharedInvalid:'Paylaşılan keçid etibarsızdır',sameRoot:'Eyni başlanğıc mövqeyi',compareHint:'Müqayisə üçün eyni mövqedən iki və ya daha çox variant saxlayın.',noMistake:'Ciddi səhv yoxdur',tab:'Məşq'},
tr:{share:'PGN kopyala',compare:'Karşılaştır',plies:'yarım hamle',start:'Buradan oyna',title:'Bilgisayara karşı oyun',side:'Taşlarınız',level:'Bilgisayar seviyesi',play:'Başla',stop:'Analize dön',retry:'Tekrar dene',save:'Varyantı kaydet',variations:'Varyantlarım',empty:'Kayıtlı varyant yok',white:'Beyaz',black:'Siyah',thinking:'Bilgisayar düşünüyor…',ended:'Konum sona erdi',error:'Bilgisayar kullanılamıyor. Tekrar deneyin.',load:'Aç',delete:'Sil',branch:'Varyant',notAvailable:'Oynanabilir konum seçin',
  yourMove:'Sıra sizde',saved:'Varyant kaydedildi',link:'Paylaş',linkCopied:'Bağlantı kopyalandı',pgnCopied:'PGN kopyalandı',copyFailed:'Kopyalanamadı',evaluation:'Değerlendirme',delta:'başlangıca göre',critical:'Kritik hamle',evaluating:'Değerlendiriliyor…',evalError:'Değerlendirme kullanılamıyor. Tekrar deneyin.',shared:'Paylaşılan varyant açıldı',sharedInvalid:'Paylaşılan bağlantı geçersiz',sameRoot:'Aynı başlangıç konumu',compareHint:'Karşılaştırmak için aynı konumdan iki veya daha fazla varyant kaydedin.',noMistake:'Ciddi hata yok',tab:'Antrenman'},
ua:{share:'Копіювати PGN',compare:'Порівняти',plies:'півходів',start:'Грати звідси',title:'Гра з комп’ютером',side:'Ваші фігури',level:'Рівень комп’ютера',play:'Почати',stop:'Повернутися до аналізу',retry:'Спробувати знову',save:'Зберегти варіант',variations:'Мої варіанти',empty:'Збережених варіантів немає',white:'Білі',black:'Чорні',thinking:'Комп’ютер думає…',ended:'Позицію завершено',error:'Комп’ютер недоступний. Спробуйте знову.',load:'Відкрити',delete:'Видалити',branch:'Варіант',notAvailable:'Оберіть ігрову позицію',
  yourMove:'Ваш хід',saved:'Варіант збережено',link:'Поділитися',linkCopied:'Посилання скопійовано',pgnCopied:'PGN скопійовано',copyFailed:'Не вдалося скопіювати',evaluation:'Оцінка',delta:'до початку',critical:'Критичний хід',evaluating:'Оцінюємо…',evalError:'Оцінка недоступна. Спробуйте знову.',shared:'Відкрито варіант за посиланням',sharedInvalid:'Посилання недійсне',sameRoot:'Однакова початкова позиція',compareHint:'Збережіть два або більше варіантів з однієї позиції, щоб порівняти їх.',noMistake:'Серйозних помилок немає',tab:'Тренування'}
};

const samePosition: Record<Language, Partial<Record<Intl.LDMLPluralRule, string>> & { other: string }> = {
  en: { one: '{count} variation from the same position', other: '{count} variations from the same position' },
  de: { one: '{count} Variante aus derselben Stellung', other: '{count} Varianten aus derselben Stellung' },
  ru: { one: '{count} вариант из одной позиции', few: '{count} варианта из одной позиции', other: '{count} вариантов из одной позиции' },
  az: { other: 'Eyni mövqedən {count} variant' },
  tr: { other: 'Aynı konumdan {count} varyant' },
  ua: { one: '{count} варіант з однієї позиції', few: '{count} варіанти з однієї позиції', other: '{count} варіантів з однієї позиції' },
};

export function samePositionVariationCount(language: Language, count: number) {
  const category = new Intl.PluralRules(language === 'ua' ? 'uk' : language).select(count);
  const copy = samePosition[language];
  return (copy[category] ?? copy.other).replace('{count}', String(count));
}

const computerEn = {
  title: 'Play the computer', launcher: 'Play the computer', redo: 'Restore the last undone move', moves: 'Practice moves', fromPosition: 'Continue the game after {move}', fromStart: 'Play from the current position',
  asWhite: 'White', asBlack: 'Black', whiteTurn: 'white', blackTurn: 'black', strength: 'Computer strength',
  beginner: 'Beginner', amateur: 'Amateur', club: 'Club', strong: 'Strong', max: 'Maximum',
  rating: 'Approximate playing strength', noLimit: 'Full engine strength', start: 'Start game',
  firstMove: 'Make your first move', takeback: 'Take back move', restart: 'Start over', takebackShort: 'Undo move', backShort: 'Back', redoShort: 'Forward', restartShort: 'Start over', saveShort: 'Save', finish: 'Finish and evaluate', finishShort: 'Finish', thinkingShort: 'Thinking…',
  storageFull: 'Storage is full. Delete a saved variation before adding another.', alreadySaved: 'This variation is already saved',
  accuracyUnavailable: 'Accuracy unavailable.',
  newGame: 'New game', openInAnalysis: 'Open in analysis', resultMoves: 'Game moves',
  accuracy: 'Your accuracy', computer: 'Computer', takebackCount: 'Moves taken back: {count}',
  drillStart: "Review mistakes ({count})", drillTitle: "Mistake {index} of {count}", drillPrompt: "You played {move}: {severity}. Find a better move.",
  drillBlunder: "blunder", drillMistake: "mistake", drillChecking: "Checking…",
  drillCorrect: "Good move!", drillWrong: "Not the best move. Try again.", drillRevealed: "Solution shown.",
  drillError: "Could not check the move. You can show it or skip.", drillReveal: "Show move", drillSkip: "Skip",
  drillNext: "Next", drillSummary: "Review complete: solved {solved} of {count}", drillBack: "Back to result",
} as const;
type ComputerCopy = { [K in keyof typeof computerEn]: string } & { titleSuffix?: string };
export const computerPlayCopy: Record<Language, ComputerCopy> = {
  en: computerEn,
  ru: {
    title: 'Игра с компьютером', launcher: 'Играть с компьютером', redo: 'Вернуть отменённый ход', moves: 'Ходы тренировки', fromPosition: 'Продолжить партию из позиции после {move}', fromStart: 'Играть с текущей позиции',
    asWhite: 'Белыми', asBlack: 'Чёрными', whiteTurn: 'белые', blackTurn: 'чёрные', strength: 'Сила компьютера',
    beginner: 'Новичок', amateur: 'Любитель', club: 'Клубный', strong: 'Сильный', max: 'Максимум',
    rating: 'Примерная сила игры', noLimit: 'Полная сила движка', start: 'Начать игру',
    firstMove: 'Сделайте первый ход', takeback: 'Взять ход назад', restart: 'Начать заново', takebackShort: 'Ход назад', backShort: 'Назад', redoShort: 'Вперёд', restartShort: 'Заново', saveShort: 'Сохранить', finish: 'Завершить и оценить', finishShort: 'Завершить', thinkingShort: 'Думает…',
    newGame: 'Новая партия', openInAnalysis: 'Открыть в анализе', resultMoves: 'Ходы партии',
    storageFull: 'Хранилище заполнено. Чтобы добавить вариант, удалите один из сохранённых.', alreadySaved: 'Этот вариант уже сохранён',
    accuracyUnavailable: 'Не удалось рассчитать точность.',
    accuracy: 'Ваша точность', computer: 'Компьютер', takebackCount: 'Ходов взято назад: {count}',
    drillStart: "Разобрать ошибки ({count})", drillTitle: "Ошибка {index} из {count}", drillPrompt: "Вы сыграли {move} — {severity}. Найдите ход лучше.",
    drillBlunder: "зевок", drillMistake: "ошибка", drillChecking: "Проверяем…",
    drillCorrect: "Хороший ход!", drillWrong: "Не лучший ход — попробуйте ещё", drillRevealed: "Решение показано.",
    drillError: "Не удалось проверить ход. Можно показать решение или пропустить.", drillReveal: "Показать ход", drillSkip: "Пропустить",
    drillNext: "Дальше", drillSummary: "Разбор окончен: найдено {solved} из {count}", drillBack: "К результату",
  },
  de: {
    title: 'Gegen den Computer', titleSuffix: ' spielen', launcher: 'Gegen den Computer', redo: 'Zurückgenommenen Zug wiederherstellen', moves: 'Übungszüge', fromPosition: 'Partie nach {move} fortsetzen', fromStart: 'Ab der aktuellen Stellung spielen',
    asWhite: 'Weiß', asBlack: 'Schwarz', whiteTurn: 'Weiß', blackTurn: 'Schwarz', strength: 'Computerstärke',
    beginner: 'Anfänger', amateur: 'Amateur', club: 'Verein', strong: 'Stark', max: 'Maximum',
    rating: 'Ungefähre Spielstärke', noLimit: 'Volle Engine-Stärke', start: 'Partie starten',
    firstMove: 'Mach deinen ersten Zug', takeback: 'Zug zurücknehmen', restart: 'Neu starten', takebackShort: 'Zug zurück', backShort: 'Zurück', redoShort: 'Vor', restartShort: 'Neustart', saveShort: 'Speichern', finish: 'Beenden und bewerten', finishShort: 'Beenden', thinkingShort: 'Denkt nach…',
    newGame: 'Neue Partie', openInAnalysis: 'In der Analyse öffnen', resultMoves: 'Züge der Partie',
    storageFull: 'Speicher voll. Lösche eine gespeicherte Variante, um eine neue hinzuzufügen.', alreadySaved: 'Diese Variante ist bereits gespeichert',
    accuracyUnavailable: 'Genauigkeit nicht verfügbar.',
    accuracy: 'Deine Genauigkeit', computer: 'Computer', takebackCount: 'Zurückgenommene Züge: {count}',
    drillStart: "Fehler ansehen ({count})", drillTitle: "Fehler {index} von {count}", drillPrompt: "Du hast {move} gespielt: {severity}. Finde einen besseren Zug.",
    drillBlunder: "grober Fehler", drillMistake: "Fehler", drillChecking: "Wird geprüft…",
    drillCorrect: "Guter Zug!", drillWrong: "Nicht der beste Zug. Versuch es noch einmal.", drillRevealed: "Lösung angezeigt.",
    drillError: "Der Zug konnte nicht geprüft werden. Zeig die Lösung an oder überspringe die Stellung.", drillReveal: "Zug zeigen", drillSkip: "Überspringen",
    drillNext: "Weiter", drillSummary: "Auswertung beendet: {solved} von {count} gelöst", drillBack: "Zum Ergebnis",
  },
  az: {
    title: 'Kompüterlə oyun', launcher: 'Kompüterlə oyna', redo: 'Geri alınmış gedişi bərpa et', moves: 'Məşq gedişləri', fromPosition: 'Partiyanı {move} gedişindən sonrakı mövqedən davam etdirin', fromStart: 'Cari mövqedən oynayın',
    asWhite: 'Ağlarla', asBlack: 'Qaralarla', whiteTurn: 'ağlar', blackTurn: 'qaralar', strength: 'Kompüterin gücü',
    beginner: 'Başlanğıc', amateur: 'Həvəskar', club: 'Klub', strong: 'Güclü', max: 'Maksimum',
    rating: 'Təxmini oyun gücü', noLimit: 'Mühərrikin tam gücü', start: 'Oyuna başla',
    firstMove: 'İlk gedişinizi edin', takeback: 'Gedişi geri al', restart: 'Yenidən başla', takebackShort: 'Geri al', backShort: 'Geri', redoShort: 'İrəli', restartShort: 'Yenidən', saveShort: 'Saxla', finish: 'Bitir və qiymətləndir', finishShort: 'Bitir', thinkingShort: 'Düşünür…',
    newGame: 'Yeni oyun', openInAnalysis: 'Analizdə aç', resultMoves: 'Oyunun gedişləri',
    storageFull: 'Yaddaş doludur. Yeni variant əlavə etmək üçün saxlanmış variantlardan birini silin.', alreadySaved: 'Bu variant artıq saxlanılıb',
    accuracyUnavailable: 'Dəqiqliyi hesablamaq alınmadı.',
    accuracy: 'Dəqiqliyiniz', computer: 'Kompüter', takebackCount: 'Geri alınan gedişlər: {count}',
    drillStart: "Səhvləri təhlil et ({count})", drillTitle: "Səhv {index} / {count}", drillPrompt: "{move} oynadınız: {severity}. Daha yaxşı gediş tapın.",
    drillBlunder: "kobud səhv", drillMistake: "səhv", drillChecking: "Yoxlanılır…",
    drillCorrect: "Yaxşı gedişdir!", drillWrong: "Ən yaxşı gediş deyil. Yenidən cəhd edin.", drillRevealed: "Həll göstərildi.",
    drillError: "Gedişi yoxlamaq alınmadı. Həlli göstərə və ya keçə bilərsiniz.", drillReveal: "Gedişi göstər", drillSkip: "Keç",
    drillNext: "Növbəti", drillSummary: "Təhlil bitdi: {count} gedişdən {solved} tapıldı", drillBack: "Nəticəyə qayıt",
  },
  tr: {
    title: 'Bilgisayara karşı oyna', launcher: 'Bilgisayara karşı oyna', redo: 'Geri alınan hamleyi yeniden oyna', moves: 'Antrenman hamleleri', fromPosition: 'Partiye {move} hamlesi sonrasındaki konumdan devam et', fromStart: 'Mevcut konumdan oyna',
    asWhite: 'Beyazla', asBlack: 'Siyahla', whiteTurn: 'beyaz', blackTurn: 'siyah', strength: 'Bilgisayar gücü',
    beginner: 'Başlangıç', amateur: 'Amatör', club: 'Kulüp', strong: 'Güçlü', max: 'Maksimum',
    rating: 'Yaklaşık oyun gücü', noLimit: 'Motorun tam gücü', start: 'Oyunu başlat',
    firstMove: 'İlk hamleni yap', takeback: 'Hamleyi geri al', restart: 'Yeniden başla', takebackShort: 'Geri al', backShort: 'Geri', redoShort: 'İleri', restartShort: 'Yeniden', saveShort: 'Kaydet', finish: 'Bitir ve değerlendir', finishShort: 'Bitir', thinkingShort: 'Düşünüyor…',
    newGame: 'Yeni oyun', openInAnalysis: 'Analizde aç', resultMoves: 'Oyunun hamleleri',
    storageFull: 'Depolama alanı dolu. Yeni bir varyant eklemek için kayıtlı varyantlardan birini sil.', alreadySaved: 'Bu varyant zaten kayıtlı',
    accuracyUnavailable: 'Doğruluk hesaplanamadı.',
    accuracy: 'Doğruluğun', computer: 'Bilgisayar', takebackCount: 'Geri alınan hamleler: {count}',
    drillStart: "Hataları incele ({count})", drillTitle: "Hata {index} / {count}", drillPrompt: "{move} oynadınız: {severity}. Daha iyi bir hamle bulun.",
    drillBlunder: "büyük hata", drillMistake: "hata", drillChecking: "Kontrol ediliyor…",
    drillCorrect: "İyi hamle!", drillWrong: "En iyi hamle değil. Tekrar deneyin.", drillRevealed: "Çözüm gösterildi.",
    drillError: "Hamle kontrol edilemedi. Çözümü gösterebilir veya atlayabilirsiniz.", drillReveal: "Hamleyi göster", drillSkip: "Atla",
    drillNext: "Sonraki", drillSummary: "İnceleme tamamlandı: {count} hamleden {solved} tanesi bulundu", drillBack: "Sonuca dön",
  },
  ua: {
    title: 'Гра з комп’ютером', launcher: 'Грати з комп’ютером', redo: 'Повернути скасований хід', moves: 'Ходи тренування', fromPosition: 'Продовжити партію з позиції після {move}', fromStart: 'Грати з поточної позиції',
    asWhite: 'Білими', asBlack: 'Чорними', whiteTurn: 'білі', blackTurn: 'чорні', strength: 'Сила комп’ютера',
    beginner: 'Початківець', amateur: 'Любитель', club: 'Клубний', strong: 'Сильний', max: 'Максимум',
    rating: 'Приблизна сила гри', noLimit: 'Повна сила рушія', start: 'Почати гру',
    firstMove: 'Зробіть перший хід', takeback: 'Узяти хід назад', restart: 'Почати заново', takebackShort: 'Хід назад', backShort: 'Назад', redoShort: 'Уперед', restartShort: 'Заново', saveShort: 'Зберегти', finish: 'Завершити й оцінити', finishShort: 'Завершити', thinkingShort: 'Думає…',
    newGame: 'Нова партія', openInAnalysis: 'Відкрити в аналізі', resultMoves: 'Ходи партії',
    storageFull: 'Сховище заповнене. Щоб додати варіант, видаліть один зі збережених.', alreadySaved: 'Цей варіант уже збережено',
    accuracyUnavailable: 'Не вдалося розрахувати точність.',
    accuracy: 'Ваша точність', computer: 'Комп’ютер', takebackCount: 'Ходів узято назад: {count}',
    drillStart: "Розібрати помилки ({count})", drillTitle: "Помилка {index} з {count}", drillPrompt: "Ви зіграли {move} — {severity}. Знайдіть кращий хід.",
    drillBlunder: "груба помилка", drillMistake: "помилка", drillChecking: "Перевіряємо…",
    drillCorrect: "Гарний хід!", drillWrong: "Не найкращий хід. Спробуйте ще раз.", drillRevealed: "Розв’язок показано.",
    drillError: "Не вдалося перевірити хід. Можна показати розв’язок або пропустити.", drillReveal: "Показати хід", drillSkip: "Пропустити",
    drillNext: "Далі", drillSummary: "Розбір завершено: знайдено {solved} з {count}", drillBack: "До результату",
  },
};
