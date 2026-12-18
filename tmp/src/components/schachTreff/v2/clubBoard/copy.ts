const labels: Record<string,string> = {
 en:'Club Board|Participate|Solve together to restore a historic game. Joining makes the club name and progress public. Member names stay private.|Puzzle of the day|Your first solve chooses your club for the month. Other rooms are practice only.|Practice only|Try again|Solved|Remaining|Show all|Close|Winner|Back|Forward|Play|Pause|Today|placed|white|black|king queen rook bishop knight pawn|Unavailable|Collapse|Expand|Promotion|Your solve counts for the club. No extra piece today.|Already solved today',
 de:'Klubbrett|Teilnehmen|Rekonstruiert gemeinsam eine berühmte Partie. Klubname und Fortschritt werden öffentlich. Mitgliedsnamen bleiben privat.|Aufgabe des Tages|Die erste Lösung legt deinen Monatsklub fest. In anderen Räumen übst du nur.|Nur Training|Noch einmal|Gelöst|Übrig|Alle zeigen|Schließen|Sieger|Zurück|Weiter|Abspielen|Pause|Heute|setzte|Weiß|Schwarz|König Dame Turm Läufer Springer Bauer|Nicht verfügbar|Einklappen|Ausklappen|Umwandlung|Deine Teilnahme zählt. Heute keine weitere Figur.|Heute schon gelöst',
 ru:'Доска клуба|Участвовать|Вместе восстановите легендарную партию. Название клуба и прогресс увидят все. Имена участников останутся внутри клуба.|Задача дня|Первое решение закрепит за тобой клуб до конца месяца. В других комнатах можно только тренироваться.|Тренировка|Попробуй ещё раз|Решено|Осталось|Показать все|Закрыть|Победители|Назад|Вперёд|Смотреть|Пауза|Сегодня|ставит|белые|чёрные|король ферзь ладья слон конь пешка|Недоступно|Свернуть|Развернуть|Превращение|Участие зачтено. Сегодня без новой фигуры.|Сегодня уже решено',
 ua:'Дошка клубу|Долучитися|Відтворіть легендарну партію разом. Назву клубу й прогрес бачитимуть усі. Імена залишаться у клубі.|Задача дня|Перше рішення визначає клуб до кінця місяця. В інших кімнатах лише тренування.|Тренування|Спробуй ще|Розв’язано|Залишилось|Показати всі|Закрити|Переможці|Назад|Далі|Відтворити|Пауза|Сьогодні|ставить|білі|чорні|король ферзь тура слон кінь пішак|Недоступно|Згорнути|Розгорнути|Перетворення|Участь зараховано. Сьогодні без нової фігури.|Сьогодні вже розв’язано',
 az:'Klub lövhəsi|Qoşul|Əfsanəvi partiyanı birlikdə bərpa edin. Klubun adı və irəliləyişi hamıya görünəcək. Üzvlərin adları gizli qalacaq.|Günün tapşırığı|İlk həll ayın sonuna qədər klubunu müəyyən edir. Digər otaqlarda yalnız məşq edə bilərsən.|Yalnız məşq|Yenidən sına|Həll edildi|Qalıb|Hamısını göstər|Bağla|Qaliblər|Geri|İrəli|Başlat|Fasilə|Bu gün|yerləşdirdi|ağ|qara|şah vəzir top fil at piyada|Əlçatan deyil|Yığ|Aç|Çevrilmə|İştirakın qeydə alındı. Bu gün əlavə fiqur yoxdur.|Bu gün artıq həll edilib',
 tr:'Kulüp Tahtası|Katıl|Efsanevi bir oyunu birlikte yeniden kurun. Kulüp adı ve ilerleme herkese görünür. Üye adları gizli kalır.|Günün sorusu|İlk çözümün ay sonuna kadar kulübünü belirler. Diğer odalarda yalnızca pratik yaparsın.|Sadece pratik|Tekrar dene|Çözüldü|Kalan|Tümünü göster|Kapat|Kazananlar|Geri|İleri|Oynat|Duraklat|Bugün|yerleştirdi|beyaz|siyah|şah vezir kale fil at piyon|Kullanılamıyor|Daralt|Genişlet|Terfi|Katılımın sayıldı. Bugün fazladan taş yok.|Bugün zaten çözüldü'
};
export const copy=(lang:string)=>(labels[lang]||labels.en).split('|');
export type Piece={square:string;color:string;type:string;name?:string};
export function line(lang:string,body:string,name:string){
 try{
  const p:Piece=JSON.parse(body), t=copy(lang);
  const piece=t[20].split(' ')['kqrbnp'.indexOf(p.type)];
  if(!piece||!/^([a-h][1-8])$/.test(p.square)) return '';
  const color=t[p.color==='w'?18:19];
  if(lang==='ru'||lang==='ua'){
   const feminine=(lang==='ru'?'rp':'r').includes(p.type);
   const forms=lang==='ru'?['белый','белая','чёрный','чёрная']:['білий','біла','чорний','чорна'];
   const adjective=forms[(p.color==='w'?0:2)+Number(feminine)];
   return name+' · '+adjective+' '+piece+' на '+p.square;
  }
  if(lang==='en') return name+' placed the '+color+' '+piece+' on '+p.square;
  if(lang==='de') return name+' setzte '+piece+' ('+color+') auf '+p.square;
  return name+' · '+color+' '+piece+' → '+p.square+' · '+t[17];
 }catch{return ''}
}

const extra: Record<string,string[]> = {
 en:['White to move','Black to move','Placed pieces','Not available yet'],
 de:['Weiß am Zug','Schwarz am Zug','Gesetzte Figuren','Noch nicht verfügbar'],
 ru:['Ход белых','Ход чёрных','Поставленные фигуры','Сезон ещё не начался'],
 ua:['Хід білих','Хід чорних','Виставлені фігури','Сезон ще не розпочався'],
 az:['Gediş ağlarındır','Gediş qaralarındır','Yerləşdirilmiş fiqurlar','Mövsüm hələ başlamayıb'],
 tr:['Hamle beyazda','Hamle siyahta','Yerleştirilen taşlar','Sezon henüz başlamadı']
};
export const boardLabels=(lang:string)=>extra[lang]||extra.en;

const guidance: Record<string, readonly string[]> = {
 en: ['Solve a puzzle and reveal a piece from a historic game.', 'Open your club', 'Solve today’s puzzle', 'Pieces revealed', 'Added today', 'New piece added to your club board.', 'Watch the historic game', 'See the club’s position', 'Choose a piece, then tap its destination square.', 'Club progress'],
 de: ['Löse eine Aufgabe und decke eine Figur aus einer berühmten Partie auf.', 'Eigenen Klub öffnen', 'Aufgabe des Tages lösen', 'Aufgedeckte Figuren', 'Heute hinzugefügt', 'Eine neue Figur ist auf eurem Klubbrett.', 'Historische Partie ansehen', 'Klubstellung ansehen', 'Tippe auf eine Figur und dann auf ihr Zielfeld.', 'Fortschritt der Klubs'],
 ru: ['Решайте задачи и открывайте фигуры из легендарной партии.', 'Открыть свой клуб', 'Решить задачу дня', 'Открыто фигур', 'Добавлено сегодня', 'На доске клуба появилась новая фигура.', 'Смотреть историческую партию', 'Посмотреть позицию клуба', 'Нажми на фигуру, затем на клетку, куда хочешь её поставить.', 'Прогресс клубов'],
 ua: ['Розв’язуйте задачі й відкривайте фігури з легендарної партії.', 'Відкрити свій клуб', 'Розв’язати задачу дня', 'Відкрито фігур', 'Додано сьогодні', 'На дошці клубу з’явилася нова фігура.', 'Переглянути історичну партію', 'Переглянути позицію клубу', 'Торкнися фігури, а потім клітинки, на яку хочеш її поставити.', 'Прогрес клубів'],
 az: ['Tapşırıqları həll edin və əfsanəvi partiyanın fiqurlarını üzə çıxarın.', 'Öz klubunu aç', 'Günün tapşırığını həll et', 'Açılan fiqurlar', 'Bu gün əlavə olundu', 'Klub lövhəsinə yeni fiqur əlavə edildi.', 'Tarixi partiyaya bax', 'Klubun mövqeyinə bax', 'Əvvəl fiqura, sonra onu aparmaq istədiyin xanaya toxun.', 'Klubların irəliləyişi'],
 tr: ['Soruları çöz ve efsanevi bir partinin taşlarını ortaya çıkar.', 'Kendi kulübünü aç', 'Günün sorusunu çöz', 'Açılan taşlar', 'Bugün eklenenler', 'Kulüp tahtasına yeni bir taş eklendi.', 'Tarihi partiyi izle', 'Kulüp konumuna bak', 'Önce taşa, sonra taşımak istediğin kareye dokun.', 'Kulüplerin ilerlemesi'],
};
export const mobileBoardCopy = (lang: string) => guidance[lang] || guidance.en;
