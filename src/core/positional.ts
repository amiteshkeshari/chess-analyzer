/** Rule-based positional features. These are descriptions, not engine scores. */
import type { Color } from './types';
import { other } from './score';
import {
  attackers, attacksFrom, describe, exchange, fileOf, kingSq, parseBoard, pieces, relRank, sqName, type Squares,
} from './board';

export interface Factor {
  key: string;
  label: string;
  /** Raw values, higher is better for that side. */
  white: number;
  black: number;
  notes: { side: Color | null; text: string }[];
  help: string;
}

const FILES = 'abcdefgh';
const pawnsOf = (b: Squares, c: Color) => pieces(b, c).filter((s) => b[s]!.type === 'p');
const join = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

/** Could a pawn of `c` ever defend this square? Pawns only move forward. */
const pawnCanCover = (b: Squares, s: number, c: Color) =>
  pawnsOf(b, c).some((p) => Math.abs(fileOf(p) - fileOf(s)) === 1 && relRank(p, c) < relRank(s, c));

export function pawnStructure(b: Squares, c: Color) {
  const mine = pawnsOf(b, c), foe = pawnsOf(b, other(c));
  const onFile = (f: number) => mine.filter((p) => fileOf(p) === f);
  const doubled = [...Array(8).keys()].filter((f) => onFile(f).length > 1);
  const isolated = mine.filter((p) => !mine.some((q) => Math.abs(fileOf(q) - fileOf(p)) === 1));
  const passed = mine.filter((p) => !foe.some((q) => Math.abs(fileOf(q) - fileOf(p)) <= 1 && relRank(q, c) > relRank(p, c)));
  const backward = mine.filter((p) => {
    if (isolated.includes(p) || relRank(p, c) > 3) return false;
    const stop = p + (c === 'w' ? 8 : -8);
    return !pawnCanCover(b, stop, c) && attackers(b, stop, other(c)).some((s) => b[s]!.type === 'p');
  });
  return { doubled, isolated, passed, backward };
}

export function mobility(b: Squares, c: Color): number {
  const foePawnHits = new Set(pawnsOf(b, other(c)).flatMap((s) => attacksFrom(b, s)));
  return pieces(b, c).filter((s) => 'nbrq'.includes(b[s]!.type))
    .reduce((n, s) => n + attacksFrom(b, s).filter((t) => b[t]?.color !== c && !foePawnHits.has(t)).length, 0);
}

export function kingSafety(b: Squares, c: Color) {
  const k = kingSq(b, c), foe = other(c);
  const files = [fileOf(k) - 1, fileOf(k), fileOf(k) + 1].filter((f) => f >= 0 && f < 8);
  const pawns = pawnsOf(b, c);
  const shield = files.filter((f) => pawns.some((p) => fileOf(p) === f && relRank(p, c) > relRank(k, c) && relRank(p, c) - relRank(k, c) <= 2)).length;
  const open = files.filter((f) => !pawns.some((p) => fileOf(p) === f));
  const zone = new Set([k, ...attacksFrom(b, k)]);
  const attackersNear = pieces(b, foe).filter((s) => 'nbrq'.includes(b[s]!.type) && attacksFrom(b, s).some((t) => zone.has(t)));
  const foeQueen = pieces(b, foe).some((s) => b[s]!.type === 'q');
  const danger = attackersNear.length * 2 + open.length * (foeQueen ? 1.5 : 0.5) + (3 - shield) * (foeQueen ? 1 : 0.3);
  return { shield, open, attackersNear, score: Math.max(0, 12 - danger), foeQueen };
}

const CENTER = [27, 28, 35, 36]; // d4 e4 d5 e5

export const centerControl = (b: Squares, c: Color) =>
  CENTER.reduce((n, s) => n + attackers(b, s, c).length + (b[s]?.color === c ? (b[s]!.type === 'p' ? 2 : 1) : 0), 0);

export function space(b: Squares, c: Color): number {
  let n = 0;
  for (let s = 0; s < 64; s++) {
    if (relRank(s, c) < 3 || b[s]?.type === 'k') continue;
    if (attackers(b, s, c).length > attackers(b, s, other(c)).length) n++;
  }
  return n;
}

export function outposts(b: Squares, c: Color): number[] {
  return pieces(b, c).filter((s) => 'nb'.includes(b[s]!.type) && relRank(s, c) >= 3 && relRank(s, c) <= 5
    && !pawnCanCover(b, s, other(c)) && attackers(b, s, c).some((a) => b[a]!.type === 'p'));
}

/** Holes on `c`'s third and fourth ranks that its pawns can no longer guard and the opponent already eyes. */
export function weakSquares(b: Squares, c: Color): number[] {
  const out: number[] = [];
  for (let s = 0; s < 64; s++) {
    const r = relRank(s, c), f = fileOf(s);
    if (r < 2 || r > 3 || f < 1 || f > 6 || b[s]?.color === c) continue;
    if (!pawnCanCover(b, s, c) && attackers(b, s, other(c)).length > 0) out.push(s);
  }
  return out;
}

export function fileControl(b: Squares) {
  const has = (f: number, c: Color) => pawnsOf(b, c).some((p) => fileOf(p) === f);
  const heavy = (f: number, c: Color) => pieces(b, c).filter((s) => 'rq'.includes(b[s]!.type) && fileOf(s) === f);
  const open = [...Array(8).keys()].filter((f) => !has(f, 'w') && !has(f, 'b'));
  const semi = (c: Color) => [...Array(8).keys()].filter((f) => !has(f, c) && has(f, other(c)));
  return { open, semi, heavy };
}

export function analyzePosition(fen: string): Factor[] {
  const b = parseBoard(fen);
  const sides = ['w', 'b'] as Color[];
  const val = (f: (c: Color) => number) => ({ white: Math.round(f('w') * 10) / 10, black: Math.round(f('b') * 10) / 10 });
  const factors: Factor[] = [];

  const activity: Factor = { key: 'activity', label: 'Piece activity', ...val((c) => mobility(b, c)), notes: [], help: 'Squares the pieces can use without being hit by a pawn.' };
  for (const c of sides) {
    const stuck = pieces(b, c).filter((s) => 'nbr'.includes(b[s]!.type) && attacksFrom(b, s).filter((t) => b[t]?.color !== c).length <= 1);
    if (stuck.length) activity.notes.push({ side: c, text: `Little to do: ${join(stuck.slice(0, 3).map((s) => describe(b, s)))}.` });
  }
  factors.push(activity);

  const king: Factor = { key: 'king', label: 'King safety', ...val((c) => kingSafety(b, c).score), notes: [], help: 'Pawn cover, open files next to the king and enemy pieces nearby.' };
  for (const c of sides) {
    const k = kingSafety(b, c);
    const bits: string[] = [];
    if (k.shield === 3) bits.push('good pawn cover');
    else if (k.shield <= 1 && k.foeQueen) bits.push(k.shield ? 'only one pawn in front of the king' : 'no pawn cover');
    if (k.open.length && k.foeQueen) bits.push(`no own pawn on the ${join(k.open.map((f) => FILES[f]))} file${k.open.length > 1 ? 's' : ''}`);
    if (k.attackersNear.length) bits.push(`${k.attackersNear.length} enemy piece${k.attackersNear.length > 1 ? 's' : ''} aimed at it`);
    if (bits.length) king.notes.push({ side: c, text: `${bits.join(', ').replace(/^./, (x) => x.toUpperCase())}.` });
  }
  factors.push(king);

  const pawnScore = (c: Color) => {
    const p = pawnStructure(b, c);
    return Math.max(0, 8 + p.passed.length * 2 - p.doubled.length * 1.5 - p.isolated.length * 1.5 - p.backward.length);
  };
  const pawns: Factor = { key: 'pawns', label: 'Pawn structure', ...val(pawnScore), notes: [], help: 'Passed pawns count for a side; doubled, isolated and backward pawns against it.' };
  for (const c of sides) {
    const p = pawnStructure(b, c);
    const bits: string[] = [];
    if (p.passed.length) bits.push(`passed pawn${p.passed.length > 1 ? 's' : ''} on ${join(p.passed.map(sqName))}`);
    if (p.doubled.length) bits.push(`doubled pawns on the ${join(p.doubled.map((f) => FILES[f]))} file${p.doubled.length > 1 ? 's' : ''}`);
    if (p.isolated.length) bits.push(`isolated pawn${p.isolated.length > 1 ? 's' : ''} on ${join(p.isolated.map(sqName))}`);
    if (p.backward.length) bits.push(`backward pawn${p.backward.length > 1 ? 's' : ''} on ${join(p.backward.map(sqName))}`);
    pawns.notes.push({ side: c, text: bits.length ? `${bits.join('; ').replace(/^./, (x) => x.toUpperCase())}.` : 'No pawn weaknesses.' });
  }
  factors.push(pawns);

  const center: Factor = { key: 'center', label: 'Center control', ...val((c) => centerControl(b, c)), notes: [], help: 'Pieces and pawns on, or attacking, d4, e4, d5 and e5.' };
  for (const c of sides) {
    const own = CENTER.filter((s) => b[s]?.color === c && b[s]!.type === 'p');
    if (own.length) center.notes.push({ side: c, text: `Central pawn${own.length > 1 ? 's' : ''} on ${join(own.map(sqName))}.` });
  }
  factors.push(center);

  factors.push({ key: 'space', label: 'Space', ...val((c) => space(b, c)), notes: [], help: "Squares from the fourth rank forward that a side controls more than its opponent." });

  const weak: Factor = { key: 'weak', label: 'Weak squares', ...val((c) => Math.max(0, 10 - weakSquares(b, c).length)), notes: [], help: 'Squares in front of a camp that its pawns can no longer protect. A longer bar means fewer holes.' };
  for (const c of sides) {
    const w = weakSquares(b, c);
    if (w.length) weak.notes.push({ side: c, text: `Hole${w.length > 1 ? 's' : ''} on ${join(w.slice(0, 5).map(sqName))}${w.length > 5 ? ' and more' : ''}.` });
  }
  factors.push(weak);

  const fc = fileControl(b);
  const files: Factor = {
    key: 'files', label: 'Open files', notes: [], help: 'Rooks and queens on files without pawns (or without own pawns).',
    ...val((c) => fc.open.reduce((n, f) => n + fc.heavy(f, c).length * 2, 0) + fc.semi(c).reduce((n, f) => n + fc.heavy(f, c).length, 0)),
  };
  files.notes.push({ side: null, text: fc.open.length ? `Open: ${join(fc.open.map((f) => FILES[f]))}.` : 'No fully open files.' });
  for (const c of sides) {
    const held = fc.open.filter((f) => fc.heavy(f, c).length && !fc.heavy(f, other(c)).length);
    if (held.length) files.notes.push({ side: c, text: `Controls the ${join(held.map((f) => FILES[f]))} file${held.length > 1 ? 's' : ''}.` });
  }
  factors.push(files);

  const posts: Factor = { key: 'outposts', label: 'Outposts', ...val((c) => outposts(b, c).length), notes: [], help: 'Knights or bishops supported by a pawn that no enemy pawn can ever chase away.' };
  for (const c of sides) {
    const o = outposts(b, c);
    if (o.length) posts.notes.push({ side: c, text: `Strong ${join(o.map((s) => describe(b, s)))}.` });
  }
  if (!posts.notes.length) posts.notes.push({ side: null, text: 'No outposts right now.' });
  factors.push(posts);

  const coordination = (c: Color) => {
    const men = pieces(b, c).filter((s) => b[s]!.type !== 'k' && b[s]!.type !== 'p');
    if (!men.length) return 0;
    return (10 * men.filter((s) => attackers(b, s, c).length > 0).length) / men.length;
  };
  const coord: Factor = { key: 'coordination', label: 'Coordination', ...val(coordination), notes: [], help: 'Share of pieces that are protected by another piece or pawn.' };
  for (const c of sides) {
    const bits: string[] = [];
    if (pieces(b, c).filter((s) => b[s]!.type === 'b').length === 2 && pieces(b, other(c)).filter((s) => b[s]!.type === 'b').length < 2) bits.push('Has the bishop pair.');
    const rooks = pieces(b, c).filter((s) => b[s]!.type === 'r');
    if (rooks.length === 2 && attacksFrom(b, rooks[0]).includes(rooks[1])) bits.push('Rooks are connected.');
    const loose = pieces(b, c).filter((s) => 'nbrq'.includes(b[s]!.type) && !attackers(b, s, c).length && exchange(b, s, other(c)) === 0);
    if (loose.length) bits.push(`Unprotected: ${join(loose.slice(0, 3).map((s) => describe(b, s)))}.`);
    if (bits.length) coord.notes.push({ side: c, text: bits.join(' ') });
  }
  factors.push(coord);
  return factors;
}

/** Plain-language good points of a quiet move, for explanations. */
export function quietIdeas(before: string, after: string, c: Color, uci: string, san: string): string[] {
  const a = parseBoard(before), b = parseBoard(after);
  const from = uci.slice(0, 2), to = uci.slice(2, 4);
  const toI = (to.charCodeAt(1) - 49) * 8 + to.charCodeAt(0) - 97;
  const fromI = (from.charCodeAt(1) - 49) * 8 + from.charCodeAt(0) - 97;
  const t = b[toI]!.type;
  const out: string[] = [];
  if (san.startsWith('O-O')) return ['brings the king to safety and connects the rooks'];
  if (Number(before.split(' ')[5]) <= 15 && !san.includes('x') && 'nb'.includes(a[fromI]!.type) && relRank(fromI, c) === 0 && relRank(toI, c) > 0) out.push('develops a piece');
  if (outposts(b, c).includes(toI)) out.push('puts a piece on a strong outpost');
  if (t === 'r' && fileOf(fromI) !== fileOf(toI)) {
    const fc = fileControl(b);
    if (fc.open.includes(fileOf(toI))) out.push(`puts the rook on the open ${FILES[fileOf(toI)]} file`);
  }
  if (a[fromI]!.type === 'p') {
    if (pawnStructure(b, c).passed.length > pawnStructure(a, c).passed.length) out.push('creates a passed pawn');
    else if (CENTER.includes(toI)) out.push('claims space in the center');
  }
  if (!out.length && centerControl(b, c) - centerControl(a, c) >= 2) out.push('increases control of the center');
  if (!out.length && mobility(b, c) - mobility(a, c) >= 4) out.push('makes the pieces more active');
  if (!out.length && kingSafety(b, c).score - kingSafety(a, c).score >= 2) out.push('makes the king safer');
  return out;
}

/** What got worse compared with the best move, for explaining quiet inaccuracies. */
export function positionalCost(played: string, best: string, c: Color): string | null {
  const p = parseBoard(played), q = parseBoard(best);
  const checks: [number, string][] = [
    [(kingSafety(q, c).score - kingSafety(p, c).score) / 2, 'it leaves the king less safe'],
    [(mobility(q, c) - mobility(p, c)) / 5, 'it leaves the pieces less active'],
    [(centerControl(q, c) - centerControl(p, c)) / 2, 'it gives up some control of the center'],
    [(mobility(p, other(c)) - mobility(q, other(c))) / 5, "it lets the opponent's pieces become more active"],
    [(pawnStructure(p, c).isolated.length + pawnStructure(p, c).doubled.length) - (pawnStructure(q, c).isolated.length + pawnStructure(q, c).doubled.length), 'it weakens the pawn structure'],
  ];
  const [score, text] = checks.sort((x, y) => y[0] - x[0])[0];
  return score >= 1 ? text : null;
}
