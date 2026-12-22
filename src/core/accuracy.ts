import type { Color, MoveReview, Ply, PositionAnalysis } from './types';
import { winPct } from './score';
import { material, parseBoard, pieces } from './board';

/**
 * Accuracy of one move from the win probability it gave away. Exponential
 * curve published by Lichess: 0 lost = 100, 5 lost = 80, 10 lost = 64, 20 lost = 40.
 */
export const moveAccuracy = (loss: number) =>
  Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const stdDev = (xs: number[]) => {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};

/**
 * Game accuracy per side: the average of
 *  - a mean weighted by how volatile the position was, so calm moves in a
 *    decided game cannot inflate the score, and
 *  - a harmonic mean, so a few terrible moves are not averaged away.
 */
export function gameAccuracy(plies: Ply[], positions: PositionAnalysis[], moves: MoveReview[], color: Color): number | null {
  const wins = positions.map((p) => winPct(p.score));
  const size = Math.max(2, Math.min(8, Math.floor(plies.length / 10)));
  const weighted: { acc: number; w: number }[] = [];
  plies.forEach((p, i) => {
    if (p.color !== color) return;
    // Window of positions ending just after this move (the first moves share the first window).
    const end = Math.max(size, i + 2);
    const w = Math.max(0.5, Math.min(12, stdDev(wins.slice(Math.max(0, end - size), end))));
    weighted.push({ acc: moves[i].accuracy, w });
  });
  if (!weighted.length) return null;
  const wMean = weighted.reduce((s, x) => s + x.acc * x.w, 0) / weighted.reduce((s, x) => s + x.w, 0);
  const harmonic = weighted.length / weighted.reduce((s, x) => s + 1 / Math.max(1, x.acc), 0);
  return (wMean + harmonic) / 2;
}

export type Phase = 'opening' | 'middlegame' | 'endgame';

/** Opening = book moves or the first ten moves with most pieces on; endgame = little material besides pawns. */
export function phaseOf(ply: Ply, index: number, bookPlies: number): Phase {
  const b = parseBoard(ply.before);
  const heavy = (c: Color) => material(b, c) - pieces(b, c).filter((s) => b[s]!.type === 'p').length;
  if (heavy('w') <= 13 && heavy('b') <= 13) return 'endgame';
  return index < Math.max(20, bookPlies) ? 'opening' : 'middlegame';
}

export function phaseAccuracy(plies: Ply[], moves: MoveReview[], color: Color, bookPlies: number) {
  const by: Record<Phase, number[]> = { opening: [], middlegame: [], endgame: [] };
  plies.forEach((p, i) => { if (p.color === color) by[phaseOf(p, i, bookPlies)].push(moves[i].accuracy); });
  const avg = (x: number[]) => (x.length ? mean(x) : null);
  return { opening: avg(by.opening), middlegame: avg(by.middlegame), endgame: avg(by.endgame) };
}
