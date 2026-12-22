import type { Game, GameReview, MoveClass, Score } from './types';
import { START, endState, lineToPlies, moveNumber } from './game';
import { CLASS_LABEL, explainMove } from './explain';

const NAG: Partial<Record<MoveClass, string>> = { brilliant: '$3', great: '$1', inaccuracy: '$6', mistake: '$2', blunder: '$4' };

/** Standard [%eval] tag understood by Lichess, ChessBase and others. */
const evalTag = (s: Score) => (s.k === 'cp' ? `[%eval ${(s.v / 100).toFixed(2)}] ` : s.k === 'mate' ? `[%eval #${s.v}] ` : '');
const clean = (s: string) => s.replace(/[{}]/g, '');

export function toPgn(game: Game, review: GameReview | null, opts: { explain?: boolean } = {}): string {
  const h: Record<string, string> = {
    Event: '?', Site: '?', Date: '????.??.??', Round: '?', White: '?', Black: '?', ...game.headers, Result: endState(game).result,
  };
  if (game.startFen !== START) Object.assign(h, { SetUp: '1', FEN: game.startFen });
  if (review) {
    if (review.opening) Object.assign(h, { ECO: review.opening.eco, Opening: review.opening.name });
    if (review.white.accuracy !== null) h.WhiteAccuracy = review.white.accuracy.toFixed(1);
    if (review.black.accuracy !== null) h.BlackAccuracy = review.black.accuracy.toFixed(1);
    h.Annotator = `Stockfish 19 lite, depth ${review.depth}`;
  }
  const tags = Object.entries(h).map(([k, v]) => `[${k} "${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`).join('\n');
  const out: string[] = [];
  let needNumber = true;
  game.plies.forEach((p, i) => {
    const num = moveNumber(p).replace('…', '...');
    out.push(p.color === 'w' || needNumber ? `${num} ${p.san}` : p.san);
    needNumber = false;
    if (!review) return;
    const r = review.moves[i];
    if (NAG[r.cls]) out.push(NAG[r.cls]!);
    let text = `${evalTag(review.positions[i + 1].score)}${CLASS_LABEL[r.cls]}.`;
    const flagged = r.loss >= 5 || r.missedMate !== null;
    if (opts.explain && (flagged || r.cls === 'brilliant' || r.cls === 'great')) {
      const e = explainMove(game, review, i);
      text += ` ${[...e.why, ...e.missed].join(' ')}`;
    }
    out.push(`{ ${clean(text)} }`);
    if (flagged && !r.isBest) {
      const line = lineToPlies(p.before, review.positions[i].lines[0]?.pv ?? [], 6);
      if (line.length) {
        out.push(`( ${line.map((q, k) => (q.color === 'w' || k === 0 ? `${moveNumber(q).replace('…', '...')} ${q.san}` : q.san)).join(' ')} )`);
      }
    }
    needNumber = true;
  });
  out.push(h.Result);
  // Wrap at 80 columns, as the PGN standard recommends.
  const lines: string[] = [''];
  for (const w of out.join(' ').split(' ')) {
    const last = lines[lines.length - 1];
    if (last && last.length + w.length + 1 > 80) lines.push(w);
    else lines[lines.length - 1] = last ? `${last} ${w}` : w;
  }
  return `${tags}\n\n${lines.join('\n')}\n`;
}
