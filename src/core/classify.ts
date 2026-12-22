import type { Color, MoveClass, MoveReview, Ply, PositionAnalysis } from './types';
import { cpFor, mateFor, other, winPctFor } from './score';
import { VALUE, hangingPieces, parseBoard, sqIndex, sqName } from './board';
import { legalUcis, play } from './game';
import { moveAccuracy } from './accuracy';

/** Win-probability points a move may lose and still earn each label. */
export const THRESHOLDS = { excellent: 2, good: 5, inaccuracy: 10, mistake: 20 } as const;

/** Net material (in pawns) the opponent can take after a move, minus what the move itself captured. */
export function materialOffered(p: Ply): number {
  const before = parseBoard(p.before);
  const after = parseBoard(p.after);
  const target = before[sqIndex(p.uci.slice(2, 4))];
  const gained = (target ? VALUE[target.type] : 0) + (p.uci[4] ? VALUE[p.uci[4] as 'q'] - 1 : 0);
  const loss = hangingPieces(after, p.color).filter((h) => after[h.sq]!.type !== 'p')[0]?.loss ?? 0;
  return loss - gained;
}

/**
 * A sacrifice is a move after which the opponent can really win at least two
 * pawns' worth of material (a piece for a pawn, or the exchange), when another
 * legal move would have avoided that. Losing a piece that was already doomed
 * is not a sacrifice.
 */
export function sacrificeValue(p: Ply): number {
  const offered = materialOffered(p);
  if (offered < 2) return 0;
  for (const u of legalUcis(p.before)) {
    if (u === p.uci) continue;
    const alt = play(p.before, u);
    if (alt && materialOffered(alt) <= offered - 2) return offered;
  }
  return 0;
}

export interface ClassifyInput {
  ply: Ply;
  prev: Ply | null;
  before: PositionAnalysis;
  after: PositionAnalysis;
  inBook: boolean;
}

export function classifyMove({ ply, prev, before, after, inBook }: ClassifyInput): MoveReview {
  const me: Color = ply.color;
  const best = before.lines[0];
  const isTop = best?.pv[0] === ply.uci;
  const wBest = winPctFor(before.score, me);
  const wPlayed = winPctFor(after.score, me);
  // The engine's own first choice loses nothing by definition; any difference
  // is only the next search looking one move further.
  const loss = isTop ? 0 : Math.max(0, wBest - wPlayed);

  const hadMate = mateFor(before.score, me);
  const stillMating = mateFor(after.score, me) !== null || (after.score.k === 'over' && after.score.winner === me);
  const missedMate = hadMate !== null && !stillMating && !isTop ? hadMate : null;
  const missedWin = !isTop && ((missedMate !== null && missedMate <= 8) || (wBest >= 75 && wPlayed < 60));

  const legal = legalUcis(ply.before).length;
  const sameAsBest = isTop || ply.san.endsWith('#') || (before.score.k === after.score.k && before.score.k === 'cp'
    && cpFor(before.score, me) - cpFor(after.score, me) <= 5);

  const done = (cls: MoveClass, reason: string, sacrifice = 0): MoveReview => ({
    cls, loss, accuracy: moveAccuracy(loss), isBest: isTop, missedWin, missedMate, sacrifice, reason,
  });

  // Mistakes first, so a bad move can never collect a good label.
  let bad: MoveClass | null = loss >= THRESHOLDS.mistake ? 'blunder'
    : loss >= THRESHOLDS.inaccuracy ? 'mistake' : loss >= THRESHOLDS.good ? 'inaccuracy' : null;
  if (!bad && missedMate !== null && missedMate <= 5) bad = 'inaccuracy';
  if (bad && !(inBook && loss < THRESHOLDS.inaccuracy)) {
    return done(bad, missedMate !== null && loss < THRESHOLDS.good
      ? `Let a forced mate in ${missedMate} go, although the position is still winning.`
      : `Win chance fell by ${loss.toFixed(1)} points compared with the best move.`);
  }
  if (inBook) return done('book', 'This position is part of known opening theory.');
  if (legal === 1) return done('best', 'This was the only legal move.');

  // What the player would have had without finding this move.
  const alt = before.lines.find((l) => l.pv[0] !== ply.uci);
  const wAlt = alt ? winPctFor(alt.score, me) : null;
  const recapture = !!prev && prev.san.includes('x') && prev.uci.slice(2, 4) === ply.uci.slice(2, 4);

  if (loss < THRESHOLDS.excellent && wPlayed >= 50 && wAlt !== null && wAlt < 95) {
    const sac = sacrificeValue(ply);
    if (sac >= 2) {
      return done('brilliant',
        `Gives up about ${sac} points of material, and the engine confirms it is ${isTop ? 'the best move' : 'as strong as the best move'}.`, sac);
    }
  }

  if (isTop && wAlt !== null && wBest - wAlt >= 10 && wPlayed >= 40 && !recapture && legal >= 3
    && !ply.san.endsWith('#') && !winsFreePiece(ply)) {
    return done('great', `The only strong move here. The next best option was ${(wBest - wAlt).toFixed(0)} points worse in win chance.`);
  }
  if (sameAsBest) return done('best', ply.san.endsWith('#') ? 'Checkmate ends the game.' : isTop ? "This is the engine's first choice." : "Evaluated the same as the engine's first choice.");
  if (loss < THRESHOLDS.excellent) return done('excellent', `Almost as strong as the best move (${loss.toFixed(1)} points of win chance lost).`);
  return done('good', `A solid move, but ${loss.toFixed(1)} points of win chance below the best one.`);
}

/** Taking a piece that was simply left hanging is best, not "great". */
function winsFreePiece(p: Ply): boolean {
  const to = p.uci.slice(2, 4);
  return p.san.includes('x') && hangingPieces(parseBoard(p.before), other(p.color)).some((h) => sqName(h.sq) === to && h.loss >= 3);
}
