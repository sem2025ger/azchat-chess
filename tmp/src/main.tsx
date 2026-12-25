import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import type { RootOptions } from 'react-dom/client'
import '@fontsource/inter/300.css'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/inter/800.css'
import '@fontsource/inter/900.css'
import '@fontsource/cormorant-garamond/cyrillic-600.css'
import '@fontsource/cormorant-garamond/latin-ext-600.css'
import '@fontsource/cormorant-garamond/latin-600.css'
import './styles/criticalSidebarMark.css'
import './index.css'
import App from './App.tsx'
import AppRecoveryBoundary from './components/AppRecoveryBoundary.tsx'
import { prepareSidebarMark } from './utils/prepareSidebarMark.ts'

// Preserve the recovery intent if the auth provider falls back to its Site URL.
// Route before React/Supabase mounts so URL fragments cannot be consumed first.
const incomingFragment = new URLSearchParams(window.location.hash.replace(/^#/, ''));
const incomingQuery = new URLSearchParams(window.location.search);
if (window.location.pathname !== '/update-password' &&
  (incomingFragment.get('type') === 'recovery' || incomingQuery.get('type') === 'recovery')) {
  window.history.replaceState(null, '', '/update-password' + window.location.search + window.location.hash);
}

// QA preview HTML marks entry CSS as nonblocking so the static boot UI can paint.
const qaEntryStyles = Array.from(document.querySelectorAll<HTMLLinkElement>('link[data-qa-boot-style]'));
function hasReadableQaSheet(link: HTMLLinkElement): boolean {
  if (!link.sheet) return false;
  try {
    // These QA assets are same-origin. A failed request can still leave an unreadable sheet.
    void link.sheet.cssRules;
    return true;
  } catch {
    return false;
  }
}
const qaStylesReady = qaEntryStyles.length ? Promise.all(qaEntryStyles.map(link => new Promise<boolean>(resolve => {
  if (link.sheet) { resolve(hasReadableQaSheet(link)); return; }
  link.addEventListener('load', () => resolve(hasReadableQaSheet(link)), { once: true });
  link.addEventListener('error', () => resolve(false), { once: true });
}))) : null;

function render(options?: RootOptions) {
  if (qaStylesReady) {
    // Don't show an unstyled app on a failed stylesheet; static boot offers reload.
    void qaStylesReady.then(results => {
      if (!results.every(Boolean)) return;
      qaEntryStyles.forEach(link => { link.media = 'all'; });
      mount(options);
    });
  } else mount(options);
}

function mount(options?: RootOptions) {
  const renderApp = () => createRoot(document.getElementById('root')!, options).render(
    <StrictMode>
      <AppRecoveryBoundary><App /></AppRecoveryBoundary>
    </StrictMode>,
  )
  const ready = import.meta.env.VITE_MAINTENANCE_MODE === 'true' ? null : prepareSidebarMark();
  if (ready) void ready.then(renderApp);
  else renderApp();
}

if (import.meta.env.VITE_SENTRY_DSN?.trim()) {
  // A slow or stalled optional monitoring chunk must not prevent ChessAZ from mounting.
  let fallbackTimer: ReturnType<typeof setTimeout>;
  const fallback = new Promise<undefined>(resolve => {
    fallbackTimer = setTimeout(() => resolve(undefined), 1500);
  });
  const monitoring = import('./monitoring/sentry.ts')
    .then(({ initializeFrontendMonitoring }) => initializeFrontendMonitoring(import.meta.env))
    .catch(() => undefined);
  void Promise.race([monitoring, fallback]).then(options => {
    clearTimeout(fallbackTimer);
    render(options);
  });
} else {
  render()
}
