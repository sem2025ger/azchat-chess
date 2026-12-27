import { Fragment } from 'react';
import './notation.css';

type Side = 'w' | 'b';

/** A whole move, so that a word such as "Bauer" in a comment stays a word. */
const MOVE = /^(?:[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|(?:[a-h]x)?[a-h][1-8](?:=[QRBN])?|O-O(?:-O)?)[+#]?[!?]{0,2}[),.;:]?$/;

/** Splits "1. e4 e5 2. Nf3" into words; a move number says whose move follows, otherwise the moves alternate from `side`. */
function readMoves(text: string, side: Side) {
  let turn = side;
  return text.split(/(\s+)/).map(word => {
    const [, number = '', dots = '', san] = word.match(/^(?:(\d+)(\.\.\.|…|\.))?(.*)$/s)!;
    if (number) turn = dots === '.' ? 'w' : 'b';
    if (!MOVE.test(san)) return { before: word, parts: [], mover: turn };
    const mover = turn;
    turn = turn === 'w' ? 'b' : 'w';
    return { before: number + dots, parts: san.split(/(^[KQRBN]|=[QRBN])/), mover };
  });
}

/**
 * Moves with piece figurines. The letter stays in the page ("Nf3"), so copying, screen readers and
 * searches keep the plain notation; notation.css draws the piece in its place.
 * One wrapper keeps the piece and its square together inside buttons laid out as a grid or a row.
 */
export default function Notation({ text, side = 'w' }: { text: string; side?: Side }) {
  return <span className="san-line">{readMoves(text, side).map(({ before, parts, mover }, index) => <Fragment key={index}>{before}{parts.map((part, i) => {
    const piece = /^=?([KQRBN])$/.exec(part)?.[1];
    return piece
      ? <Fragment key={i}>{part[0] === '=' && '='}<span className="san-piece" data-side={mover} data-piece={piece}>{piece}</span></Fragment>
      : part;
  })}</Fragment>)}</span>;
}
