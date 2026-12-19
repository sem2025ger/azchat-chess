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

export default class AppRecoveryBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const [message, reload] = currentRecoveryCopy();
    return (
      <main className="app-boot-state" data-app-recovery>
        <p role="alert">{message}</p>
        <button type="button" onClick={() => window.location.reload()}>{reload}</button>
      </main>
    );
  }
}
