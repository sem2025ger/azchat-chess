(() => {
  const page = document.querySelector('[data-app-bootstrap]');
  if (!page) return;

  const label = page.querySelector('p');
  const reload = page.querySelector('button');
  const copy = {
    az: ['Səhifə açılmadı.', 'Yenidən yüklə'],
    de: ['Die Seite konnte nicht geladen werden.', 'Neu laden'],
    en: ['The page couldn’t load.', 'Reload'],
    ru: ['Страница не загрузилась.', 'Перезагрузить'],
    tr: ['Sayfa yüklenemedi.', 'Yeniden yükle'],
    ua: ['Не вдалося завантажити сторінку.', 'Перезавантажити'],
  };
  let language = 'az';
  try { language = localStorage.getItem('app-language') || language; } catch { /* Storage is optional. */ }
  const [message, action] = Object.hasOwn(copy, language) ? copy[language] : copy.az;

  reload.addEventListener('click', () => window.location.reload());
  window.setTimeout(() => {
    if (!page.isConnected) return;
    label.textContent = message;
    reload.textContent = action;
    reload.hidden = false;
  }, 8000);
})();
