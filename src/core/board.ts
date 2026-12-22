/**
 * Small, fast board used for tactical and positional pattern detection.
 * Legal move generation stays with chess.js; this only answers "what attacks
 * what" and "who wins the exchange on this square".
 */
import type { Color, PieceType } from './types';
import { other } from './score';

export interface Piece { type: PieceType; color: Color }
export type Squares = (Piece | null)[];

export const VALUE: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
export const PIECE_NAME: Record<PieceType, string> = {
  p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king',
};

export const fileOf = (s: number) => s & 7;
export const rankOf = (s: number) => s >> 3;
export const sqName = (s: number) => 'abcdefgh'[fileOf(s)] + (rankOf(s) + 1);
export const sqIndex = (n: string) => (n.charCodeAt(1) - 49) * 8 + (n.charCodeAt(0) - 97);
/** Rank counted from `c`'s own side: 0 = home rank, 7 = promotion rank. */
export const relRank = (s: number, c: Color) => (c === 'w' ? rankOf(s) : 7 - rankOf(s));

export function parseBoard(fen: string): Squares {
  const b: Squares = new Array(64).fill(null);
  fen.split(' ')[0].split('/').forEach((row, i) => {
    let f = 0;
    for (const ch of row) {
      if (ch >= '1' && ch <= '8') { f += Number(ch); continue; }
      const lower = ch.toLowerCase();
      b[(7 - i) * 8 + f++] = { type: lower as PieceType, color: ch === lower ? 'b' : 'w' };
    }
  });
  return b;
}

const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const ALL = [...DIAG, ...ORTH];
const KNIGHT = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];

export const raysOf = (t: PieceType) => (t === 'b' ? DIAG : t === 'r' ? ORTH : t === 'q' ? ALL : null);

const step = (s: number, df: number, dr: number): number => {
  const f = fileOf(s) + df;
  const r = rankOf(s) + dr;
  return f < 0 || f > 7 || r < 0 || r > 7 ? -1 : r * 8 + f;
};

/** Squares along one direction, up to and including the first piece. */
export function ray(b: Squares, from: number, df: number, dr: number): number[] {
  const out: number[] = [];
  for (let s = step(from, df, dr); s >= 0; s = step(s, df, dr)) {
    out.push(s);
    if (b[s]) break;
  }
  return out;
}

/** Every square the piece on `from` attacks (own pieces included, i.e. defended). */
export function attacksFrom(b: Squares, from: number): number[] {
  const p = b[from];
  if (!p) return [];
  const rays = raysOf(p.type);
  if (rays) return rays.flatMap(([df, dr]) => ray(b, from, df, dr));
  const deltas = p.type === 'p' ? (p.color === 'w' ? [[1, 1], [-1, 1]] : [[1, -1], [-1, -1]])
    : p.type === 'n' ? KNIGHT : ALL;
  return deltas.map(([df, dr]) => step(from, df, dr)).filter((s) => s >= 0);
}

export const pieces = (b: Squares, c: Color): number[] => {
  const out: number[] = [];
  for (let s = 0; s < 64; s++) if (b[s]?.color === c) out.push(s);
  return out;
};

export const attackers = (b: Squares, target: number, by: Color): number[] =>
  pieces(b, by).filter((s) => s !== target && attacksFrom(b, s).includes(target));

export const kingSq = (b: Squares, c: Color) => b.findIndex((p) => p?.type === 'k' && p.color === c);
export const inCheck = (b: Squares, c: Color) => attackers(b, kingSq(b, c), other(c)).length > 0;

function applyCapture(b: Squares, from: number, to: number): Squares {
  const n = b.slice();
  const p = b[from]!;
  n[to] = p.type === 'p' && relRank(to, p.color) === 7 ? { type: 'q', color: p.color } : p;
  n[from] = null;
  return n;
}

/**
 * Net material `by` wins by starting a capture sequence on `target`, with both
 * sides using their cheapest legal capturer and free to stop. Pins and checks
 * are respected because every capture must leave the capturer's king safe.
 */
export function exchange(b: Squares, target: number, by: Color): number {
  const victim = b[target];
  if (!victim || victim.color === by) return 0;
  const from = attackers(b, target, by).sort((x, y) => VALUE[b[x]!.type] - VALUE[b[y]!.type]);
  for (const f of from) {
    const next = applyCapture(b, f, target);
    if (inCheck(next, by)) continue;
    return Math.max(0, VALUE[victim.type] - exchange(next, target, other(by)));
  }
  return 0;
}

/** Same, but the first capture must be made by the piece on `from`. Can be negative. */
export function exchangeFrom(b: Squares, from: number, target: number): number {
  const p = b[from];
  const victim = b[target];
  if (!p || !victim || victim.color === p.color) return -Infinity;
  const next = applyCapture(b, from, target);
  if (inCheck(next, p.color)) return -Infinity;
  return VALUE[victim.type] - exchange(next, target, other(p.color));
}

/** Pieces of colour `c` the opponent could win material from, most valuable loss first. */
export function hangingPieces(b: Squares, c: Color): { sq: number; loss: number }[] {
  return pieces(b, c)
    .filter((s) => b[s]!.type !== 'k')
    .map((sq) => ({ sq, loss: exchange(b, sq, other(c)) }))
    .filter((h) => h.loss > 0)
    .sort((x, y) => y.loss - x.loss);
}

export const material = (b: Squares, c: Color) =>
  pieces(b, c).reduce((n, s) => n + (b[s]!.type === 'k' ? 0 : VALUE[b[s]!.type]), 0);

export const materialDiff = (b: Squares, c: Color) => material(b, c) - material(b, other(c));

export const describe = (b: Squares, s: number) => `${PIECE_NAME[b[s]!.type]} on ${sqName(s)}`;
