export const REVIEW_BOARD_GUTTER = 16;
export const REVIEW_TOP_CLEARANCE = 16;

/** Match Home's field and height. Only loaded game names need extra top clearance. */
export function reviewLayout(width: number, height: number, homeField: number, homeTop: number, compact = false, hasPlayerNames = false, homeFieldLeft?: number) {
  const scale = Math.max(0, Math.min(1, width / 1560, height / 880));
  const boardInset = REVIEW_BOARD_GUTTER + 1; // The playing field has a one-pixel border.
  const sideInsets = (40 + (compact ? 20 : 55)) * scale;
  const evaluationSpace = 54 * scale;
  const columnGap = 19 * scale;
  const preferredPanelWidth = Math.max(335, 630 * scale);
  const topLabel = Math.max(18, 24 * scale);
  const minimumTopInset = hasPlayerNames ? topLabel + REVIEW_TOP_CLEARANCE : 0;
  const preferredTopInset = Math.max(minimumTopInset, homeTop - boardInset);
  const bottomSpace = 36 * scale + 12;
  const boardSize = Math.max(0, Math.min(
    homeField + 2 * boardInset,
    width - sideInsets - evaluationSpace - columnGap - 335,
    height - preferredTopInset - bottomSpace,
  ));
  const topInset = preferredTopInset;
  const boardColumn = boardSize + evaluationSpace;
  const panelWidth = Math.min(preferredPanelWidth, width - sideInsets - boardColumn - columnGap);
  // Keep the entire board/panel group as close as space allows to Home's field x.
  // On narrow desktop windows the panel requires a minimum width, so clamp safely.
  const rightInset = (compact ? 20 : 37) * scale;
  const maxLeftInset = Math.max(0, width - boardColumn - columnGap - panelWidth - rightInset);
  const boardFieldOffset = 54 * scale + REVIEW_BOARD_GUTTER;
  const leftInset = homeFieldLeft === undefined
    ? 40 * scale
    : Math.max(0, Math.min(maxLeftInset, homeFieldLeft - boardFieldOffset));
  return { scale, boardSize, boardColumn, panelWidth, columnGap, topLabel, topInset, leftInset };
}

/** Reads the Home guide of a desktop workspace (its hidden ::before) and places the board and the panel of Analysis in it. */
export function measureReviewLayout(workspace: HTMLElement, height: number, hasPlayerNames = false) {
  const reference = getComputedStyle(workspace, '::before');
  const homeFrame = parseFloat(reference.width);
  const homeInset = parseFloat(reference.paddingLeft);
  const wide = window.matchMedia('(min-width: 1280px)').matches;
  // Home centers the frame together with its 51px controls and 12px gap, above 6px of bottom padding.
  const homeTop = homeInset + (wide
    ? (height - 6 - homeFrame - 63) / 2
    : parseFloat(getComputedStyle(document.documentElement).fontSize) / 2);
  const compact = window.matchMedia('(max-width: 1279px)').matches;
  // Reproduce Home's centered desktop grid position, not only its board width.
  const gridWidth = Math.min(workspace.clientWidth, 85 * parseFloat(getComputedStyle(document.documentElement).fontSize));
  const gridGap = Math.min(32, Math.max(24, window.innerWidth * .022));
  const firstTrack = .6 * (gridWidth - 56 - gridGap);
  const homeColumn = Math.min(646, window.innerHeight - 92, firstTrack - 12);
  const homeShift = Math.min(18, Math.max(0, (firstTrack - Math.min(646, window.innerHeight - 92)) / 2));
  const homeFieldLeft = wide
    ? (workspace.clientWidth - gridWidth) / 2 + 28 + (firstTrack - homeColumn) / 2 + 12 + homeShift
    : undefined;
  return reviewLayout(workspace.clientWidth, height, homeFrame - 2 * homeInset, homeTop, compact, hasPlayerNames, homeFieldLeft);
}
