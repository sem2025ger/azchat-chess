/**
 * Shared soft-keyboard detection for the chat and Neo composers.
 * Focus alone is not a keyboard; require the visible viewport to shrink.
 * Each caller owns its layout and cleanup. Ignore pinch zoom.
 */
export function observeEditingViewport(
  isEditing: (active: HTMLInputElement | HTMLTextAreaElement) => boolean,
  onViewport: (height: number, keyboard: boolean) => void,
): () => void {
  const viewport = window.visualViewport;
  let frame = 0;
  let fullHeight = 0;
  let lastWidth = window.innerWidth;
  const update = () => {
    if (viewport && Math.abs(viewport.scale - 1) >= .01) return;
    const height = Math.floor(Math.min(window.innerHeight, viewport?.height ?? window.innerHeight));
    if (height <= 0) return;
    const active = document.activeElement;
    const editing = (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) && isEditing(active);
    if (!editing || lastWidth !== window.innerWidth || !fullHeight) fullHeight = height;
    lastWidth = window.innerWidth;
    const keyboard = editing && Math.max(fullHeight, window.innerHeight) - height >= 120;
    onViewport(height, keyboard);
  };
  const schedule = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(update);
  };
  update();
  window.addEventListener('resize', schedule);
  viewport?.addEventListener('resize', schedule);
  viewport?.addEventListener('scroll', schedule);
  window.addEventListener('focusin', schedule);
  window.addEventListener('focusout', schedule);
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener('resize', schedule);
    viewport?.removeEventListener('resize', schedule);
    viewport?.removeEventListener('scroll', schedule);
    window.removeEventListener('focusin', schedule);
    window.removeEventListener('focusout', schedule);
  };
}
