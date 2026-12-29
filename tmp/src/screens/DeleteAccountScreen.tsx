import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { signInAgain } from '../services/supabase';
import { useLanguage } from '../context/LanguageContext';
import type { Language } from '../translations';
import './LegalScreen.css';

type Failure = 'confirmation_mismatch' | 'active_game' | 'active_tournament' | 'manual_review' | 'password_required' | 'failed';
type Copy = { title: string; intro: string; removed: string; kept: string; final: string; confirm: string; submit: string; busy: string; done: string; pending: string; home: string; signIn: string; signInLink: string; password: string; passwordHint: string } & Record<Failure, string>;

const texts: Record<Language, Copy> = {
  de: { title: 'Konto löschen', intro: 'Hier kannst du dein Konto endgültig löschen.',
    removed: 'Gelöscht werden: E-Mail-Adresse, Passwort, Benutzername, Wertungszahlen, deine Nachrichten und Sprachaufnahmen, Reaktionen und Mitgliedschaften.',
    kept: 'Deine beendeten Partien bleiben für deine Gegner erhalten. Statt deines Namens steht dort „Geloescht“ mit einer zufälligen Nummer. Namen von Räumen und Turnieren, die du angelegt hast, bleiben ebenfalls; ändere sie vorher, wenn dein Name darin steht.',
    final: 'Das lässt sich nicht rückgängig machen.', confirm: 'Gib zur Bestätigung deinen Benutzernamen ein:', submit: 'Konto endgültig löschen', busy: 'Wird gelöscht …',
    done: 'Dein Konto ist gelöscht.', home: 'Zur Startseite', signIn: 'Melde dich an, um dein Konto zu löschen.', signInLink: 'Anmelden',
    confirmation_mismatch: 'Der Benutzername stimmt nicht.', active_game: 'Du hast noch eine laufende Partie oder suchst gerade einen Gegner. Beende das zuerst.', active_tournament: 'Du leitest noch ein laufendes Turnier. Beende es zuerst.',
    manual_review: 'Dieses Konto können wir nur von Hand löschen. Bitte schreib uns, die Adresse steht im Impressum.', failed: 'Das hat nicht geklappt. Bitte versuche es noch einmal.',
    password: 'Gib dein aktuelles Passwort ein:', passwordHint: 'Kein Passwort oder vergessen? Melde dich ab und setze es im Profil neu.', password_required: 'Das Passwort stimmt nicht.', pending: 'Dein Konto ist geschlossen. Die restlichen Daten werden in Kürze automatisch gelöscht, du musst nichts mehr tun.' },
  en: { title: 'Delete account', intro: 'You can permanently delete your account here.',
    removed: 'We delete your e-mail address, password, username, ratings, your messages and voice recordings, reactions and memberships.',
    kept: 'Your finished games stay available to your opponents. They show “Geloescht” (deleted) with a random number instead of your name. The names of rooms and tournaments you created also stay; change them first if they contain your name.',
    final: 'This cannot be undone.', confirm: 'Type your username to confirm:', submit: 'Delete account permanently', busy: 'Deleting…',
    done: 'Your account has been deleted.', home: 'Go to the start page', signIn: 'Sign in to delete your account.', signInLink: 'Sign in',
    confirmation_mismatch: 'The username does not match.', active_game: 'You still have a game in progress or are looking for an opponent. Finish that first.', active_tournament: 'You still run an open tournament. Finish it first.',
    manual_review: 'We can only delete this account by hand. Please write to us, the address is in the Impressum.', failed: 'That did not work. Please try again.',
    password: 'Enter your current password:', passwordHint: 'No password or forgotten? Sign out and set a new one in your profile.', password_required: 'The password is not correct.', pending: 'Your account is closed. The remaining data will be deleted automatically shortly, there is nothing more to do.' },
  az: { title: 'Hesabı sil', intro: 'Burada hesabınızı həmişəlik silə bilərsiniz.',
    removed: 'Silinir: e-poçt ünvanı, parol, istifadəçi adı, reytinqlər, mesajlarınız və səs yazılarınız, reaksiyalar və üzvlüklər.',
    kept: 'Bitmiş partiyalarınız rəqibləriniz üçün qalır. Adınızın yerində təsadüfi nömrə ilə “Geloescht” (silinib) yazılır. Yaratdığınız otaq və turnirlərin adları da qalır; içində adınız varsa, əvvəlcə dəyişin.',
    final: 'Bunu geri qaytarmaq mümkün deyil.', confirm: 'Təsdiq üçün istifadəçi adınızı yazın:', submit: 'Hesabı həmişəlik sil', busy: 'Silinir…',
    done: 'Hesabınız silindi.', home: 'Ana səhifəyə', signIn: 'Hesabı silmək üçün daxil olun.', signInLink: 'Daxil ol',
    confirmation_mismatch: 'İstifadəçi adı uyğun gəlmir.', active_game: 'Davam edən partiyanız var və ya rəqib axtarırsınız. Əvvəlcə onu bitirin.', active_tournament: 'Davam edən turniri idarə edirsiniz. Əvvəlcə onu bitirin.',
    manual_review: 'Bu hesabı yalnız əl ilə silə bilərik. Bizə yazın, ünvan Impressum bölməsindədir.', failed: 'Alınmadı. Yenidən cəhd edin.',
    password: 'Hazırkı parolunuzu yazın:', passwordHint: 'Parol yoxdur və ya unutmusunuz? Hesabdan çıxın və profildə yenisini təyin edin.', password_required: 'Parol düzgün deyil.', pending: 'Hesabınız bağlandı. Qalan məlumatlar tezliklə avtomatik silinəcək, başqa heç nə etmək lazım deyil.' },
  tr: { title: 'Hesabı sil', intro: 'Hesabınızı buradan kalıcı olarak silebilirsiniz.',
    removed: 'Silinenler: e-posta adresi, parola, kullanıcı adı, puanlar, mesajlarınız ve ses kayıtlarınız, tepkiler ve üyelikler.',
    kept: 'Biten oyunlarınız rakipleriniz için kalır. Adınızın yerinde rastgele bir numarayla “Geloescht” (silindi) yazar. Oluşturduğunuz oda ve turnuvaların adları da kalır; içinde adınız varsa önce değiştirin.',
    final: 'Bu işlem geri alınamaz.', confirm: 'Onaylamak için kullanıcı adınızı yazın:', submit: 'Hesabı kalıcı olarak sil', busy: 'Siliniyor…',
    done: 'Hesabınız silindi.', home: 'Ana sayfaya git', signIn: 'Hesabınızı silmek için giriş yapın.', signInLink: 'Giriş yap',
    confirmation_mismatch: 'Kullanıcı adı eşleşmiyor.', active_game: 'Devam eden bir oyununuz var ya da rakip arıyorsunuz. Önce onu bitirin.', active_tournament: 'Devam eden bir turnuvayı yönetiyorsunuz. Önce onu bitirin.',
    manual_review: 'Bu hesabı yalnızca elle silebiliriz. Lütfen bize yazın, adres Impressum sayfasındadır.', failed: 'Olmadı. Lütfen tekrar deneyin.',
    password: 'Mevcut parolanızı girin:', passwordHint: 'Parolanız yok mu ya da unuttunuz mu? Çıkış yapıp profilde yenisini belirleyin.', password_required: 'Parola doğru değil.', pending: 'Hesabınız kapatıldı. Kalan veriler kısa süre içinde otomatik olarak silinecek, başka bir şey yapmanız gerekmiyor.' },
  ua: { title: 'Видалити акаунт', intro: 'Тут можна назавжди видалити свій акаунт.',
    removed: 'Буде видалено: електронну адресу, пароль, ім’я користувача, рейтинги, ваші повідомлення й голосові записи, реакції та участь у групах.',
    kept: 'Завершені партії залишаться у ваших суперників. Замість вашого імені там буде «Geloescht» (видалено) з випадковим номером. Назви створених вами кімнат і турнірів теж залишаться; якщо в них є ваше ім’я, спочатку змініть їх.',
    final: 'Скасувати це неможливо.', confirm: 'Для підтвердження введіть своє ім’я користувача:', submit: 'Видалити акаунт назавжди', busy: 'Видаляємо…',
    done: 'Ваш акаунт видалено.', home: 'На головну', signIn: 'Увійдіть, щоб видалити акаунт.', signInLink: 'Увійти',
    confirmation_mismatch: 'Ім’я користувача не збігається.', active_game: 'У вас ще триває партія або пошук суперника. Спочатку завершіть це.', active_tournament: 'Ви ще проводите турнір. Спочатку завершіть його.',
    manual_review: 'Цей акаунт можна видалити лише вручну. Напишіть нам, адреса є в розділі Impressum.', failed: 'Не вдалося. Спробуйте ще раз.',
    password: 'Введіть свій поточний пароль:', passwordHint: 'Немає пароля або забули його? Вийдіть з акаунта й задайте новий у профілі.', password_required: 'Неправильний пароль.', pending: 'Ваш акаунт закрито. Решту даних буде невдовзі видалено автоматично, більше нічого робити не потрібно.' },
  ru: { title: 'Удалить аккаунт', intro: 'Здесь можно навсегда удалить свой аккаунт.',
    removed: 'Будут удалены: электронная почта, пароль, имя пользователя, рейтинги, ваши сообщения и голосовые записи, реакции и участие в группах.',
    kept: 'Завершённые партии останутся у ваших соперников. Вместо вашего имени там будет «Geloescht» (удалено) со случайным номером. Названия созданных вами комнат и турниров тоже останутся; если в них есть ваше имя, сначала измените их.',
    final: 'Отменить это нельзя.', confirm: 'Для подтверждения введите своё имя пользователя:', submit: 'Удалить аккаунт навсегда', busy: 'Удаляем…',
    done: 'Ваш аккаунт удалён.', home: 'На главную', signIn: 'Войдите, чтобы удалить аккаунт.', signInLink: 'Войти',
    confirmation_mismatch: 'Имя пользователя не совпадает.', active_game: 'У вас ещё идёт партия или поиск соперника. Сначала завершите это.', active_tournament: 'Вы ещё проводите турнир. Сначала завершите его.',
    manual_review: 'Этот аккаунт можно удалить только вручную. Напишите нам, адрес есть в разделе Impressum.', failed: 'Не получилось. Попробуйте ещё раз.',
    password: 'Введите свой текущий пароль:', passwordHint: 'Нет пароля или забыли его? Выйдите из аккаунта и задайте новый в профиле.', password_required: 'Неверный пароль.', pending: 'Ваш аккаунт закрыт. Остальные данные скоро удалятся автоматически, больше ничего делать не нужно.' },
};
const known: readonly Failure[] = ['confirmation_mismatch', 'active_game', 'active_tournament', 'manual_review', 'password_required'];

export default function DeleteAccountScreen() {
  const { language } = useLanguage();
  const { session, user, profile, isLoading, signOut } = useAuth();
  const [typed, setTyped] = useState('');
  const [password, setPassword] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'pending' | Failure>('idle');
  const text = texts[language], username = profile?.username ?? '';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!session || !user?.email || state === 'busy') return;
    if (typed.trim() !== username) { setState('confirmation_mismatch'); return; }
    setState('busy');
    let fresh: Awaited<ReturnType<typeof signInAgain>> = null;
    try {
      // The server accepts only a sign-in with the password from the last minutes.
      fresh = await signInAgain(user.email, password);
      if (!fresh) { setState('password_required'); return; }
      const response = await fetch(new URL('/api/account/delete', import.meta.env.VITE_SERVER_URL), {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + fresh.token },
        body: JSON.stringify({ confirm: username }), signal: AbortSignal.timeout(60000),
      });
      const answer = await response.json().catch(() => null) as { deleted?: boolean; pending?: boolean; code?: string } | null;
      if (response.ok && answer?.deleted === true) {
        fresh = null;
        setPassword('');
        setState(answer.pending ? 'pending' : 'done');
        await signOut().catch(() => {});
        return;
      }
      setState(known.find(code => code === answer?.code) ?? 'failed');
    } catch {
      setState('failed');
    } finally {
      await fresh?.end();
    }
  };

  return <article className="legal-page" data-delete-account={state}>
    <h1>{text.title}</h1>
    {state === 'done' || state === 'pending' ? <><p role="status">{text[state]}</p><p><Link to="/home">{text.home}</Link></p></>
      : isLoading ? null
      : !session || !profile ? <p>{text.signIn} <Link to="/profile">{text.signInLink}</Link></p>
      : <>
        <p>{text.intro}</p>
        <p>{text.removed}</p>
        <p>{text.kept}</p>
        <p><strong>{text.final}</strong></p>
        <form onSubmit={submit}>
          <label htmlFor="delete-account-name">{text.confirm} <strong>{username}</strong></label>
          <input id="delete-account-name" value={typed} onChange={event => { setTyped(event.target.value); if (state !== 'busy') setState('idle'); }}
            autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} disabled={state === 'busy'} />
          <label htmlFor="delete-account-password">{text.password}</label>
          <input id="delete-account-password" type="password" value={password} onChange={event => { setPassword(event.target.value); if (state !== 'busy') setState('idle'); }}
            autoComplete="current-password" disabled={state === 'busy'} />
          <p>{text.passwordHint}</p>
          <button type="submit" disabled={state === 'busy' || !typed.trim() || !password}>{state === 'busy' ? text.busy : text.submit}</button>
        </form>
        {state !== 'idle' && state !== 'busy' && <p role="alert">{text[state]}</p>}
      </>}
  </article>;
}
