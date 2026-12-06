/** Keep the newest position and its controls together when following a conversation. */
export function positionScrollTop(scroller: HTMLElement, message: Element, position: Element, wholeHeading = false): number {
  const viewportTop = scroller.getBoundingClientRect().top + scroller.clientTop;
  const viewportHeight = scroller.clientHeight;
  const messageBounds = message.getBoundingClientRect();
  const positionBounds = position.getBoundingClientRect();
  const inset = 4;
  // Long comments can scroll separately. On very short screens, start at the board.
  const cardTop = Math.max(messageBounds.top - inset, positionBounds.bottom - viewportHeight + inset);
  const board = position.querySelector('.st2-board');
  const boardBounds = board?.getBoundingClientRect();
  const boardTop = boardBounds?.top ?? positionBounds.top;
  let top = Math.min(boardTop - inset, cardTop);
  if (wholeHeading && scroller.closest('[data-st-keyboard]') &&
      positionBounds.height <= viewportHeight && cardTop > messageBounds.top - inset) {
    // Keep the move or comment above the board when only the author row
    // needs to scroll away. Never stop halfway through that text.
    const body = message.querySelector(':scope > p')?.getBoundingClientRect();
    top = body && positionBounds.bottom - body.top <= viewportHeight ? body.top : positionBounds.top;
  } else if (wholeHeading && cardTop > messageBounds.top - inset) {
    // When the whole card cannot fit, show the complete heading with the
    // board if possible; otherwise start at the board, not halfway through
    // the author's name. Controls remain reachable in the same scroll area.
    const boardBottom = Math.max(boardBounds?.bottom ?? positionBounds.bottom,
      ...Array.from(position.querySelectorAll('.st2-file'), label => label.getBoundingClientRect().bottom));
    top = boardBottom - messageBounds.top + 2 * inset <= viewportHeight
      ? messageBounds.top - inset
      : boardTop;
  }
  const bottom = scroller.scrollHeight - viewportHeight;
  return Math.max(0, Math.min(bottom, scroller.scrollTop + top - viewportTop));
}

/** Keep the position card and the content below it in view when both fit. */
export function positionWithTailScrollTop(scroller: HTMLElement, message: Element, position: Element, tail: Element): number | undefined {
  const viewTop = scroller.getBoundingClientRect().top + scroller.clientTop;
  const height = scroller.clientHeight;
  const earliestTop = tail.getBoundingClientRect().bottom - height;
  const positionTop = position.getBoundingClientRect().top;
  if (positionTop < earliestTop) return;
  const bodyTop = message.querySelector(':scope > p')?.getBoundingClientRect().top ?? positionTop;
  const headingTop = message.getBoundingClientRect().top;
  const top = headingTop >= earliestTop ? headingTop : bodyTop >= earliestTop ? bodyTop : positionTop;
  return Math.max(0, Math.min(scroller.scrollHeight - height, scroller.scrollTop + top - viewTop));
}

/** Fit a readable, noninteractive board with the actual text tail, including wrapped replies. */
export function fitPositionTailBoard(scroller: HTMLElement, message: HTMLElement, position: Element, tail: Element): void {
  const property = '--st-thread-tail-board-limit';
  // Measure the normal responsive board first so the limit can grow again
  // after closing the keyboard or changing the viewport.
  message.style.removeProperty(property);
  // Keep the viewport-based CSS width stable while the keyboard is open.
  // Text replies may scroll the board away; the position jump brings it back.
  if (scroller.closest('[data-st-keyboard]')) return;
  const board = position.querySelector('.st2-board')?.getBoundingClientRect();
  if (!board?.width) return;
  const chromeAndTail = tail.getBoundingClientRect().bottom - position.getBoundingClientRect().top - board.height;
  const budget = Math.floor(scroller.clientHeight - chromeAndTail - 2);
  // Do not turn a long conversation into a tiny board. If even the readable
  // minimum cannot fit, keep the normal board and follow the newest reply.
  const minimum = 200;
  if (budget >= minimum && budget < board.width) message.style.setProperty(property, `${budget}px`);
}

/** The most recent shared position, never a board outside this thread. */
export function latestThreadBoard(scroller: HTMLElement): Element | undefined {
  return Array.from(scroller.querySelectorAll('.st2-position .st2-board')).at(-1);
}

function threadBoardBounds(board: Element) {
  const rect = board.getBoundingClientRect();
  return { top: rect.top, bottom: Math.max(rect.bottom,
    ...Array.from(board.querySelectorAll('.st2-file'), label => label.getBoundingClientRect().bottom)) };
}

export function threadBoardVisible(scroller: HTMLElement, board: Element): boolean {
  const viewTop = scroller.getBoundingClientRect().top + scroller.clientTop;
  const bounds = threadBoardBounds(board);
  return bounds.top >= viewTop - 1 && bounds.bottom <= viewTop + scroller.clientHeight + 1;
}

export function threadBoardAtCenter(scroller: HTMLElement): Element | null {
  const view = scroller.getBoundingClientRect();
  const x = view.left + scroller.clientLeft + scroller.clientWidth / 2;
  const y = view.top + scroller.clientTop + scroller.clientHeight / 2;
  const board = scroller.ownerDocument.elementFromPoint(x, y)?.closest('.st2-board');
  return board && scroller.contains(board) ? board : null;
}

function threadBoardScrollTop(scroller: HTMLElement, board: Element, actions?: Element | null): number {
  const viewTop = scroller.getBoundingClientRect().top + scroller.clientTop;
  const bounds = threadBoardBounds(board);
  const offset = Math.max(0, (scroller.clientHeight - (bounds.bottom - bounds.top)) / 2);
  let target = scroller.scrollTop + bounds.top - viewTop - offset;
  const actionsBottom = actions?.getBoundingClientRect().bottom;
  if (actionsBottom !== undefined && actionsBottom - bounds.top <= scroller.clientHeight) {
    const actionsTarget = scroller.scrollTop + actionsBottom - viewTop - scroller.clientHeight;
    target = Math.max(target, Math.ceil(actionsTarget));
  }
  return Math.max(0, Math.min(scroller.scrollHeight - scroller.clientHeight, target));
}

export function threadBoardJumpDirection(scroller: HTMLElement, board: Element, actions?: Element | null): 'up' | 'down' | null {
  if (threadBoardVisible(scroller, board)) return null;
  const movement = threadBoardScrollTop(scroller, board, actions) - scroller.scrollTop;
  if (Math.abs(movement) <= 1) return null;
  return movement > 0 ? 'down' : 'up';
}

/** Center the board and keep its actions in view when both fit. */
export function centerThreadBoard(scroller: HTMLElement, board: Element, actions?: Element | null): void {
  scroller.scrollTop = threadBoardScrollTop(scroller, board, actions);
}
