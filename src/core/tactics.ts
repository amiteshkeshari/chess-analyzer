/**
 * Pattern detection on real positions. Each detector looks at what a move
 * creates; whether the idea actually works is decided by the engine score,
 * which the explanation layer always checks before praising a tactic.
 */
import { Chess } from 'chess.js';
import type { Color, Ply } from './types';
import { other } from './score';
import {
  PIECE_NAME, VALUE, attackers, attacksFrom, describe, exchange, exchangeFrom, hangingPieces, inCheck,
  kingSq, parseBoard, pieces, ray, raysOf, relRank, sqIndex, sqName, type Squares,
} from './board';

export type MotifKind =
  | 'mate' | 'mate-threat' | 'fork' | 'pin' | 'skewer' | 'discovered-attack' | 'discovered-check' | 'double-check'
  | 'double-attack' | 'wins-piece' | 'back-rank';

export interface Motif {
  kind: MotifKind;
  /** Completes a sentence that starts with the move, e.g. "forks the king on e8 and the rook on a8". */
  text: string;
  squares: string[];
}

export const MOTIF_LABEL: Record<MotifKind, string> = {
  mate: 'Checkmate', 'mate-threat': 'Mate threat', fork: 'Fork', pin: 'Pin', skewer: 'Skewer',
  'discovered-attack': 'Discovered attack', 'discovered-check': 'Discovered check', 'double-check': 'Double check',
  'double-attack': 'Double attack', 'wins-piece': 'Wins material', 'back-rank': 'Back rank',
};

const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

interface LineTactic { kind: 'pin' | 'skewer'; by: number; front: number; back: number; absolute: boolean }

/** All pins and skewers `c` currently has against the opponent. */
export function lineTactics(b: Squares, c: Color): LineTactic[] {
  const out: LineTactic[] = [];
  for (const by of pieces(b, c)) {
    const rays = raysOf(b[by]!.type);
    if (!rays || exchange(b, by, other(c)) > 0) continue; // an attacker that can be won pins nothing
    for (const [df, dr] of rays) {
      const front = ray(b, by, df, dr).at(-1);
      if (front === undefined || b[front]?.color !== other(c)) continue;
      const back = ray(b, front, df, dr).at(-1);
      if (back === undefined || b[back]?.color !== other(c)) continue;
      const vf = VALUE[b[front]!.type], vb = VALUE[b[back]!.type], vs = VALUE[b[by]!.type];
      if (b[back]!.type === 'k') {
        if (vf >= 3) out.push({ kind: 'pin', by, front, back, absolute: true });
      } else if (vb > vf && vf >= 3 && vb > vs) {
        out.push({ kind: 'pin', by, front, back, absolute: false });
      } else if (vf > vb && vb >= 3 && (b[front]!.type === 'k' || vf > vs)) {
        const gone = b.slice();
        gone[front] = null;
        if (exchangeFrom(gone, by, back) > 0) out.push({ kind: 'skewer', by, front, back, absolute: b[front]!.type === 'k' });
      }
    }
  }
  return out;
}

/** King boxed in on its home rank by its own pawns, with no rook or queen guarding it. */
export function backRankWeak(b: Squares, c: Color): boolean {
  const k = kingSq(b, c);
  if (relRank(k, c) !== 0) return false;
  const foe = other(c);
  if (!pieces(b, foe).some((s) => 'rq'.includes(b[s]!.type))) return false;
  if (pieces(b, c).some((s) => 'rq'.includes(b[s]!.type) && relRank(s, c) === 0)) return false;
  const escapes = attacksFrom(b, k).filter((s) => relRank(s, c) === 1);
  return escapes.every((s) => b[s]?.color === c || attackers(b, s, foe).length > 0)
    && escapes.some((s) => b[s]?.color === c && b[s]?.type === 'p');
}

/** Mate in one that `by` could play if it were their move. */
export function mateThreat(fen: string, by: Color): string | null {
  const parts = fen.split(' ');
  if (parts[1] !== by) {
    if (inCheck(parseBoard(fen), other(by))) return null; // must answer the check first
    parts[1] = by;
    parts[3] = '-';
  }
  try {
    return new Chess(parts.join(' ')).moves().find((m) => m.endsWith('#')) ?? null;
  } catch {
    return null;
  }
}

const cache = new Map<string, Motif[]>();

/** Tactical ideas created by a move, strongest first. */
export function motifsOf(p: Ply): Motif[] {
  const key = p.before + p.uci;
  const hit = cache.get(key);
  if (hit) return hit;
  const out = detect(p);
  if (cache.size > 2000) cache.clear();
  cache.set(key, out);
  return out;
}

function detect(p: Ply): Motif[] {
  const me = p.color, foe = other(me);
  const a = parseBoard(p.before), b = parseBoard(p.after);
  const from = sqIndex(p.uci.slice(0, 2)), to = sqIndex(p.uci.slice(2, 4));
  const out: Motif[] = [];
  if (p.san.endsWith('#')) {
    const k = kingSq(b, foe);
    const back = relRank(k, foe) === 0 && relRank(to, foe) === 0 && 'rq'.includes(b[to]!.type);
    return [{ kind: 'mate', text: back ? 'is checkmate on the back rank' : 'is checkmate', squares: [sqName(k)] }];
  }

  const king = kingSq(b, foe);
  const checkers = attackers(b, king, me);
  if (checkers.length > 1) out.push({ kind: 'double-check', text: 'gives double check, so the king must move', squares: [sqName(king)] });
  else if (checkers.length === 1 && checkers[0] !== to && !(b[to]!.type === 'r' && a[from]!.type === 'k')) {
    out.push({ kind: 'discovered-check', text: `uncovers a check from the ${describe(b, checkers[0])}`, squares: [sqName(checkers[0]), sqName(king)] });
  }

  // Winning a loose piece outright.
  const victim = a[to];
  if (victim) {
    const net = exchangeFrom(a, from, to);
    if (net >= 2) {
      const free = attackers(a, to, foe).length === 0;
      out.push({
        kind: 'wins-piece', squares: [sqName(to)],
        text: free ? `takes an undefended ${PIECE_NAME[victim.type]}` : `wins material by taking the ${PIECE_NAME[victim.type]}`,
      });
    }
  }

  const real = (by: number, t: number) => t === king || exchangeFrom(b, by, t) > 0;
  const safe = exchange(b, to, foe) === 0;
  const worth = (t: number) => t === king || VALUE[b[t]!.type] >= 3;
  const hits = attacksFrom(b, to).filter((t) => b[t]?.color === foe && worth(t) && real(to, t));
  let forked = false;
  if (safe && hits.length >= 2) {
    forked = true;
    hits.sort((x, y) => VALUE[b[y]!.type] - VALUE[b[x]!.type]);
    out.push({ kind: 'fork', text: `forks the ${list(hits.map((h) => describe(b, h)))}`, squares: hits.map(sqName) });
  }

  // Lines opened by moving out of the way.
  const discovered = pieces(b, me).filter((s) => s !== to && a[s]?.color === me && raysOf(b[s]!.type)).flatMap((s) => {
    const old = new Set(attacksFrom(a, s));
    return attacksFrom(b, s).filter((t) => !old.has(t) && t !== king && b[t]?.color === foe && worth(t) && real(s, t)).map((t) => ({ s, t }));
  });
  if (discovered.length) {
    const { s, t } = discovered[0];
    out.push({ kind: 'discovered-attack', text: `uncovers an attack by the ${describe(b, s)} on the ${describe(b, t)}`, squares: [sqName(s), sqName(t)] });
  }
  if (!forked && safe) {
    const targets = [...new Set([...hits, ...discovered.map((d) => d.t)])];
    if (hits.length && targets.length >= 2) {
      out.push({ kind: 'double-attack', text: `creates two threats at once, against the ${list(targets.map((t) => describe(b, t)))}`, squares: targets.map(sqName) });
    }
  }

  const old = new Set(lineTactics(a, me).map((t) => `${t.kind}${t.front}-${t.back}`));
  for (const t of lineTactics(b, me).filter((t) => !old.has(`${t.kind}${t.front}-${t.back}`))) {
    if (t.kind === 'skewer' && forked) continue;
    out.push({
      kind: t.kind, squares: [t.by, t.front, t.back].map(sqName),
      text: t.kind === 'pin'
        ? `pins the ${describe(b, t.front)} to the ${PIECE_NAME[b[t.back]!.type]}`
        : `skewers the ${describe(b, t.front)}, with the ${describe(b, t.back)} behind it`,
    });
  }

  if (!checkers.length) {
    const mate = mateThreat(p.after, me);
    if (mate && !mateThreat(p.before, me)) out.push({ kind: 'mate-threat', text: `threatens checkmate with ${mate}`, squares: [] });
  }
  if (backRankWeak(b, foe) && 'rq'.includes(b[to]!.type)
    && attacksFrom(b, to).some((s) => relRank(s, foe) === 0) && !attacksFrom(a, from).some((s) => relRank(s, foe) === 0)) {
    out.push({ kind: 'back-rank', text: "aims at the opponent's weak back rank", squares: [sqName(king)] });
  }
  return out;
}

export interface Alert { side: Color; title: string; text: string; squares: string[] }

/** What is tactically going on in a position, regardless of whose move it is. */
export function positionAlerts(fen: string): Alert[] {
  const b = parseBoard(fen);
  const out: Alert[] = [];
  for (const c of ['w', 'b'] as Color[]) {
    const foe = other(c);
    const mate = mateThreat(fen, foe);
    if (mate) out.push({ side: c, title: 'Checkmate threat', text: `${foe === 'w' ? 'White' : 'Black'} is ready to play ${mate}.`, squares: [sqName(kingSq(b, c))] });
    for (const h of hangingPieces(b, c)) {
      const none = attackers(b, h.sq, c).length === 0;
      out.push({ side: c, title: 'Hanging piece', text: `The ${describe(b, h.sq)} ${none ? 'is attacked and undefended' : 'is attacked and not defended well enough'}.`, squares: [sqName(h.sq)] });
    }
    for (const t of lineTactics(b, foe)) {
      out.push({
        side: c, title: t.kind === 'pin' ? 'Pin' : 'Skewer', squares: [t.by, t.front, t.back].map(sqName),
        text: t.kind === 'pin'
          ? `The ${describe(b, t.front)} is pinned to the ${PIECE_NAME[b[t.back]!.type]} by the ${describe(b, t.by)}.`
          : `The ${describe(b, t.by)} skewers the ${describe(b, t.front)} and the ${describe(b, t.back)}.`,
      });
    }
    if (backRankWeak(b, c)) out.push({ side: c, title: 'Weak back rank', text: 'The king has no escape square and no rook or queen guards the back rank.', squares: [sqName(kingSq(b, c))] });
  }
  return out;
}

