import type { Color, Game, GameReview, MoveClass, Ply } from './types';
import { colorName, cpFor, formatScore, mateFor, other, winPctFor } from './score';
import { formatLine, lineToPlies } from './game';
import { hangingPieces, materialDiff, parseBoard, describe, sqName, exchange, sqIndex, PIECE_NAME } from './board';
import { motifsOf, type Motif } from './tactics';
import { positionalCost, quietIdeas } from './positional';
import { bookMoves } from './openings';
import { play } from './game';

export const CLASS_LABEL: Record<MoveClass, string> = {
  brilliant: 'Brilliant', great: 'Great', best: 'Best', excellent: 'Excellent', good: 'Good',
  book: 'Book', inaccuracy: 'Inaccuracy', mistake: 'Mistake', blunder: 'Blunder',
};
export const CLASS_SYMBOL: Record<MoveClass, string> = {
  brilliant: '!!', great: '!', best: '★', excellent: '+', good: '✓', book: '≡', inaccuracy: '?!', mistake: '?', blunder: '??',
};

const ARTICLE: Record<MoveClass, string> = {
  brilliant: 'is a brilliant move', great: 'is a great move', best: 'is the best move', excellent: 'is an excellent move',
  good: 'is a good move', book: 'is a book move', inaccuracy: 'is an inaccuracy', mistake: 'is a mistake', blunder: 'is a blunder',
};

export interface Explanation {
  headline: string;
  /** Why the played move was good or bad. */
  why: string[];
  /** What a better move would have done. */
  missed: string[];
  /** Squares worth highlighting. */
  motifs: Motif[];
  bestSan: string | null;
  bestLine: string;
  /** Engine's continuation after the played move. */
  playedLine: string;
}

/** Standing of `c` in words, from win probability. */
export function standing(w: number): string {
  if (w >= 95) return 'completely winning';
  if (w >= 80) return 'winning';
  if (w >= 62) return 'better';
  if (w > 38) return 'about equal';
  if (w > 20) return 'worse';
  if (w > 5) return 'losing';
  return 'completely lost';
}

/** Material change for `c` along an engine line, measured once the captures settle. */
export function materialSwing(start: string, plies: Ply[], c: Color): number {
  if (!plies.length) return 0;
  let end = Math.min(8, plies.length);
  while (end < plies.length && plies[end - 1].san.includes('x')) end++;
  // If the known line breaks off mid-exchange, step back to the last quiet point.
  if (end === plies.length && plies[end - 1].san.includes('x')) {
    const last = plies[end - 1];
    const sq = sqIndex(last.uci.slice(2, 4));
    if (exchange(parseBoard(last.after), sq, other(last.color)) > 0) end--;
  }
  const after = end > 0 ? plies[end - 1].after : start;
  return materialDiff(parseBoard(after), c) - materialDiff(parseBoard(start), c);
}

function amount(n: number): string {
  const v = Math.abs(n);
  if (v >= 9) return 'a queen or its equivalent';
  if (v >= 5) return 'a rook or its equivalent';
  if (v >= 3) return 'a piece';
  if (v >= 2) return 'about two pawns of material';
  return 'a pawn';
}

export function explainMove(game: Game, review: GameReview, i: number): Explanation {
  const ply = game.plies[i];
  const r = review.moves[i];
  const me = ply.color, foe = other(me);
  const before = review.positions[i], after = review.positions[i + 1];
  const bestPlies = lineToPlies(ply.before, before.lines[0]?.pv ?? [], 12);
  const best = bestPlies[0] ?? null;
  const reply = lineToPlies(ply.after, after.lines[0]?.pv ?? [], 12);
  const prev = game.plies[i - 1];
  const recapture = !!prev && prev.san.includes('x') && ply.san.includes('x') && prev.uci.slice(2, 4) === ply.uci.slice(2, 4);
  const motifs = motifsOf(ply).filter((m) => !(recapture && m.kind === 'wins-piece'));
  const wB = winPctFor(before.score, me), wA = winPctFor(after.score, me);
  const sB = standing(wB), sA = standing(wA);
  const why: string[] = [];
  const missed: string[] = [];
  const bad = r.cls === 'inaccuracy' || r.cls === 'mistake' || r.cls === 'blunder';

  let headline = `${ply.san} ${ARTICLE[r.cls]}`;
  if (bad && sA !== sB) headline += `. ${colorName(me)} goes from ${sB} to ${sA}`;
  headline += '.';

  if (after.score.k === 'over') {
    why.push(after.score.winner ? 'Checkmate. The game is over.' : 'The game is drawn in this position.');
  } else if (bad) {
    const mate = mateFor(after.score, foe);
    const swing = materialSwing(ply.before, [ply, ...reply], me);
    const hung = hangingPieces(parseBoard(ply.after), me).filter((h) => h.loss >= 2);
    const first = reply[0];
    if (mate !== null) {
      why.push(`It allows ${colorName(foe)} to force checkmate in ${mate}${first ? `, starting with ${first.san}` : ''}.`);
    } else if (first) {
      const tactic = motifsOf(first).filter((m) => m.kind !== 'back-rank' && m.kind !== 'pin')[0];
      if (hung.length && first.uci.slice(2, 4) === sqName(hung[0].sq)) {
        why.push(`It leaves the ${describe(parseBoard(ply.after), hung[0].sq)} open to capture, and ${first.san} takes advantage.`);
      } else if (tactic) {
        why.push(`${colorName(foe)} can reply ${first.san}, which ${tactic.text}.`);
      }
      if (swing <= -1) why.push(`With best play ${colorName(me)} ends up losing ${amount(swing)}.`);
      else if (!why.length) {
        const cost = best && r.cls === 'inaccuracy' ? positionalCost(ply.after, best.after, me) : null;
        why.push(cost ? `No material is lost, but ${cost}.`
          : wA < 38 ? `Nothing is lost at once, but ${first.san} is a strong reply that leaves ${colorName(me)} ${sA}.`
            : `Nothing is lost at once, but after ${first.san} most of the advantage is gone.`);
      }
    }
  } else {
    if (r.cls === 'book') why.push('It is a well-known opening move, played many times before.');
    if (r.cls === 'brilliant') why.push(`${colorName(me)} offers material on purpose. If ${colorName(foe)} takes it, the follow-up is worth more than what was given up.`);
    if (r.cls === 'great') why.push(`It was the only move that keeps ${colorName(me)} ${sA}. Everything else was clearly weaker.`);
    const mate = mateFor(after.score, me);
    if (mate !== null) why.push(`It leads to a forced checkmate in ${mate}.`);
    const good = motifs.filter((m) => m.kind !== 'mate');
    const doomed = mateFor(after.score, foe);
    if (doomed !== null) why.push(`${colorName(foe)} still has a forced checkmate in ${doomed}.`);
    if (recapture) why.push(`It recaptures on ${ply.uci.slice(2, 4)}.`);
    if (doomed === null && good.length) why.push(`It ${good.slice(0, 2).map((m) => m.text).join(' and ')}.`);
    else if (doomed === null && prev?.san.endsWith('+')) why.push('It gets out of check.');
    else if (doomed === null && !recapture) {
      const ideas = quietIdeas(ply.before, ply.after, me, ply.uci, ply.san);
      if (ideas.length) why.push(`It ${ideas.slice(0, 2).join(' and ')}.`);
    }
    if (!why.length) {
      const threat = i > 0 ? hangingPieces(parseBoard(ply.before), me)[0] : undefined;
      const still = threat && hangingPieces(parseBoard(ply.after), me).length > 0;
      if (threat && !still) why.push(`It deals with the threat to the ${PIECE_NAME[parseBoard(ply.before)[threat.sq]!.type]}.`);
      else why.push(sA === 'about equal' ? 'It keeps the position balanced.'
        : wA < 38 ? `${colorName(me)} is already ${sA}, and ${r.isBest ? 'nothing was better' : 'little could be done'}.`
          : r.cls === 'good' ? `${colorName(me)} is still ${sA}.` : `It keeps ${colorName(me)} ${sA}.`);
    }
  }

  if (!r.isBest && best && r.cls !== 'book') {
    const mate = mateFor(before.score, me);
    const tactic = motifsOf(best);
    const gain = materialSwing(ply.before, bestPlies, me);
    const mine = materialSwing(ply.before, [ply, ...reply], me);
    if (r.missedMate !== null && mate !== null) {
      missed.push(mate === 1 ? `${best.san} was checkmate.` : `${best.san} forced checkmate in ${mate}: ${formatLine(bestPlies.slice(0, Math.min(2 * mate - 1, 9)))}.`);
    } else if (bad || r.cls === 'good') {
      if (tactic.length) missed.push(`${best.san} was better because it ${tactic.slice(0, 2).map((m) => m.text).join(' and ')}.`);
      else {
        const ideas = quietIdeas(ply.before, best.after, me, best.uci, best.san);
        missed.push(mateFor(after.score, foe) !== null && mateFor(before.score, foe) === null ? `${best.san} would have stopped the mate.`
          : ideas.length ? `${best.san} was stronger. It ${ideas[0]}.` : `${best.san} was stronger and keeps ${colorName(me)} ${sB}.`);
      }
      if (gain - mine >= 1 && gain >= 1) missed.push(`The best line wins ${amount(gain)}.`);
    }
    if (r.missedWin && r.missedMate === null) missed.push(`This was a missed win: the position was worth ${formatScore(before.score)}.`);
  }

  const bookPlies = review.opening?.bookPlies ?? 0;
  if (review.opening && i === bookPlies) {
    const alts = bookMoves(ply.before, (u) => play(ply.before, u)?.after ?? null).slice(0, 3).map((m) => m.san);
    if (alts.length) missed.push(`First move outside opening theory. The book continues ${alts.join(' or ')}.`);
  }
  return {
    headline, why, missed, motifs,
    bestSan: best?.san ?? null,
    bestLine: formatLine(bestPlies.slice(0, 8)),
    playedLine: formatLine(reply.slice(0, 8)),
  };
}

/** Eval swing of a move from the mover's side, in pawns; null when a mate is involved. */
export function evalSwing(review: GameReview, i: number, c: Color): number | null {
  const a = review.positions[i].score, b = review.positions[i + 1].score;
  return a.k === 'cp' && b.k === 'cp' ? (cpFor(b, c) - cpFor(a, c)) / 100 : null;
}
