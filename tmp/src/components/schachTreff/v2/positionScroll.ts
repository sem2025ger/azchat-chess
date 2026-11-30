/** Keep the newest position and its controls together when following a conversation. */
export function positionScrollTop(scroller: HTMLElement, message: Element, position: Element): number {
  const viewportTop = scroller.getBoundingClientRect().top + scroller.clientTop;
  const viewportHeight = scroller.clientHeight;
  const messageBounds = message.getBoundingClientRect();
  const positionBounds = position.getBoundingClientRect();
  const inset = 4;
  // Long comments can scroll separately. On very short screens, start at the board.
  const cardTop = Math.max(messageBounds.top - inset, positionBounds.bottom - viewportHeight + inset);
  const boardTop = position.querySelector('.st2-board')?.getBoundingClientRect().top ?? positionBounds.top;
  const top = Math.min(boardTop - inset, cardTop);
  const bottom = scroller.scrollHeight - viewportHeight;
  return Math.max(0, Math.min(bottom, scroller.scrollTop + top - viewportTop));
}
