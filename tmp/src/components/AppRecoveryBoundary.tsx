import { Component, type ReactNode } from 'react';

const recoveryCopy = {
  az: ['Səhifə açılmadı.', 'Yenidən yüklə'],
  de: ['Die Seite konnte nicht geladen werden.', 'Neu laden'],
  en: ['The page couldn’t load.', 'Reload'],
  ru: ['Страница не загрузилась.', 'Перезагрузить'],
  tr: ['Sayfa yüklenemedi.', 'Yeniden yükle'],
  ua: ['Не вдалося завантажити сторінку.', 'Перезавантажити'],
} as const;

function currentRecoveryCopy() {
  try {
    const language = localStorage.getItem('app-language') ?? 'az';
    if (Object.hasOwn(recoveryCopy, language)) return recoveryCopy[language as keyof typeof recoveryCopy];
  } catch { /* Recovery must also work if storage is unavailable. */ }
  return recoveryCopy.az;
}

// A tab that was open during a release asks for files of the previous version, which are gone (each browser words it differently).
const MISSING_FILE = /dynamically imported module|importing a module script failed|unable to preload css/i;
const RELOADED_AT = 'chessaz.reloaded-for-new-version';

/** True once a minute at most, so a file that stays missing ends in the message and never in a reload loop. */
function mayReload(error: unknown) {
  if (!MISSING_FILE.test(error instanceof Error ? error.message : '')) return false;
  try {
    return Date.now() - Number(sessionStorage.getItem(RELOADED_AT) ?? 0) > 60_000;
  } catch { return false; }
}

type RecoveryState = { failed: boolean; reloading: boolean };

export default class AppRecoveryBoundary extends Component<{ children: ReactNode }, RecoveryState> {
  state: RecoveryState = { failed: false, reloading: false };

  static getDerivedStateFromError(error: unknown): RecoveryState {
    return { failed: true, reloading: mayReload(error) };
  }

  componentDidCatch() {
    if (!this.state.reloading) return;
    try { sessionStorage.setItem(RELOADED_AT, String(Date.now())); }
    catch { this.setState({ reloading: false }); return; }
    window.location.reload();
  }

  render() {
    if (!this.state.failed) return this.props.children;
    if (this.state.reloading) return null;
    const [message, reload] = currentRecoveryCopy();
    return (
      <main className="app-boot-state" data-app-recovery>
        <p role="alert">{message}</p>
        <button type="button" onClick={() => window.location.reload()}>{reload}</button>
      </main>
    );
  }
}
