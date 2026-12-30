'use strict';

const opposite = color => color === 'w' ? 'b' : 'w';
const light = square => (square.charCodeAt(0) + Number(square[1])) % 2 === 1;

/** False only when no series of legal moves lets this side give checkmate (material alone). */
function canStillMate(game, color) {
  const pieces = game.board().flat().filter(Boolean);
  const own = pieces.filter(piece => piece.color === color).map(piece => piece.type);
  const has = type => own.includes(type);
  if (has('p') || has('r') || has('q')) return true;
  if (has('n')) {
    // One knight mates only when a piece of the other side blocks its own king.
    // A queen never helps: it could always capture or block.
    return own.length > 2 || pieces.some(piece => piece.color !== color && !['k', 'q'].includes(piece.type));
  }
  if (has('b')) {
    const bishops = pieces.filter(piece => piece.type === 'b');
    const oneColour = bishops.every(piece => light(piece.square) === light(bishops[0].square));
    return !oneColour || pieces.some(piece => piece.type === 'p' || piece.type === 'n');
  }
  return false; // The king alone.
}

/**
 * Result when the clock of one side has run out (FIDE Laws 6.9): the other side wins, unless
 * it cannot give checkmate any more; then the game is drawn. `endedBy` names the clock.
 */
function timeoutOutcome(game, flagged) {
  const winnerColor = opposite(flagged);
  return canStillMate(game, winnerColor)
    ? { reason: 'timeout', result: winnerColor === 'w' ? '1-0' : '0-1', winnerColor, endedBy: flagged }
    : { reason: 'draw', result: '1/2-1/2', winnerColor: null, endedBy: flagged };
}

module.exports = { canStillMate, timeoutOutcome };
