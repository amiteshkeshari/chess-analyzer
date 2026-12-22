import type { Color, Game, GameReview, MoveClass, MoveReview, PositionAnalysis, SideSummary } from './types';
import { CLASSES } from './types';
import { classifyMove } from './classify';
import { gameAccuracy, phaseAccuracy } from './accuracy';
import { identifyOpening } from './openings';

/** Pure function: the same engine output always gives the same review. */
export function buildReview(game: Game, positions: PositionAnalysis[], depth: number, multiPv: number): GameReview {
  const opening = identifyOpening(game);
  const bookPlies = opening?.bookPlies ?? 0;
  const moves: MoveReview[] = game.plies.map((ply, i) => classifyMove({
    ply, prev: game.plies[i - 1] ?? null, before: positions[i], after: positions[i + 1], inBook: i < bookPlies,
  }));
  const side = (c: Color): SideSummary => {
    const counts = Object.fromEntries(CLASSES.map((k) => [k, 0])) as Record<MoveClass, number>;
    game.plies.forEach((p, i) => { if (p.color === c) counts[moves[i].cls]++; });
    return {
      accuracy: gameAccuracy(game.plies, positions, moves, c),
      counts,
      moves: game.plies.filter((p) => p.color === c).length,
      phases: phaseAccuracy(game.plies, moves, c, bookPlies),
    };
  };
  return { depth, multiPv, positions, moves, white: side('w'), black: side('b'), opening };
}
