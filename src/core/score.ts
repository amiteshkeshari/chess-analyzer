import type { Color, Score } from './types';

/**
 * Win probability (0-100) for White. Logistic curve fitted by Lichess on real
 * games; a mate counts as certain. Centipawns are capped at +/-1000 because
 * beyond that extra material no longer changes the result.
 */
export function winPct(s: Score): number {
  if (s.k === 'over') return s.winner === null ? 50 : s.winner === 'w' ? 100 : 0;
  if (s.k === 'mate') return s.v > 0 ? 100 : 0;
  const cp = Math.max(-1000, Math.min(1000, s.v));
  return 100 / (1 + Math.exp(-0.00368208 * cp));
}

export const winPctFor = (s: Score, c: Color) => (c === 'w' ? winPct(s) : 100 - winPct(s));

/** Mate distance if `c` is the side delivering it, otherwise null. */
export const mateFor = (s: Score, c: Color): number | null =>
  s.k === 'mate' && s.v > 0 === (c === 'w') ? Math.abs(s.v) : null;

/** Centipawns from `c`'s side; mates map far outside the normal range. */
export function cpFor(s: Score, c: Color): number {
  const sign = c === 'w' ? 1 : -1;
  if (s.k === 'cp') return s.v * sign;
  if (s.k === 'mate') return sign * Math.sign(s.v) * (100_000 - Math.abs(s.v));
  return s.winner === null ? 0 : s.winner === c ? 100_000 : -100_000;
}

export function formatScore(s: Score): string {
  if (s.k === 'over') return s.winner === null ? '½-½' : s.winner === 'w' ? '1-0' : '0-1';
  if (s.k === 'mate') return `${s.v < 0 ? '-' : ''}M${Math.abs(s.v)}`;
  const p = s.v / 100;
  if (Math.abs(p) < 0.005) return '0.00';
  return `${p > 0 ? '+' : ''}${p.toFixed(2)}`;
}

export const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');
export const colorName = (c: Color) => (c === 'w' ? 'White' : 'Black');
