import type { Game, GameReview } from './types';
import { mateFor, winPctFor } from './score';
import { MOTIF_LABEL, motifsOf } from './tactics';
import { lineToPlies } from './game';

export interface Puzzle {
  id: string;
  ply: number;
  fen: string;
  solution: string[]; // UCI line, first move is the answer
  /** Other first moves the engine rates practically as strong. */
  accepted: string[];
  played: string;
  theme: string;
  color: 'w' | 'b';
}

/**
 * Positions where a player missed something and the engine sees one clearly
 * best answer (at least 10 win-chance points ahead of the runner-up).
 */
export function extractPuzzles(game: Game, review: GameReview): Puzzle[] {
  const out: Puzzle[] = [];
  game.plies.forEach((p, i) => {
    const r = review.moves[i];
    if (r.isBest || (r.loss < 10 && !(r.missedMate !== null && r.missedMate <= 4))) return;
    const { lines } = review.positions[i];
    if (lines.length < 2) return;
    const w = lines.map((l) => winPctFor(l.score, p.color));
    const mate = mateFor(lines[0].score, p.color);
    if (w[0] - w[1] < 10 && !(mate !== null && mateFor(lines[1].score, p.color) === null)) return;
    const [best] = lineToPlies(p.before, lines[0].pv, 1);
    if (!best) return;
    const motif = motifsOf(best)[0];
    out.push({
      id: `${game.id}-${i}`, ply: i, fen: p.before, color: p.color, played: p.san,
      solution: lines[0].pv.slice(0, 9),
      accepted: lines.filter((_, k) => w[0] - w[k] < 2 && (mate === null || mateFor(lines[k].score, p.color) !== null)).map((l) => l.pv[0]),
      theme: mate !== null ? `Mate in ${mate}` : motif ? MOTIF_LABEL[motif.kind] : w[0] >= 62 ? 'Find the winning move' : 'Find the saving move',
    });
  });
  return out;
}
