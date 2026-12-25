// The only awaited face is the tiny, inlined wordmark. Keep mobile startup
// synchronous; a failed/slow font must never block the application.
export function prepareSidebarMark(): Promise<void> | null {
  if (!window.matchMedia('(min-width: 768px)').matches || !document.fonts?.load) return null;
  return new Promise(resolve => {
    const timer = window.setTimeout(resolve, 100);
    const finish = () => {
      window.clearTimeout(timer);
      resolve();
    };
    try {
      void document.fonts.load('900 1em "ChessAZ Sidebar Mark"', 'Chessaz.de').then(finish, finish);
    } catch {
      finish();
    }
  });
}
