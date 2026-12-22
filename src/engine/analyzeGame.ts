import type { Game, PositionAnalysis } from '../core/types';
import { winPctFor } from '../core/score';
import type { Job, StockfishEngine } from './StockfishEngine';

export interface GameAnalysisOptions {
  depth: number;
  multiPv: number;
  signal: AbortSignal;
  /** Positions already analyzed at these settings (used to resume after Stop). */
  known?: (PositionAnalysis | undefined)[];
  onPosition?: (index: number, a: PositionAnalysis) => void;
}

/** Extra depth for the two rounds of second looks. */
const RECHECK = [4, 6];

/**
 * Two neighbouring searches contradict each other when the engine's own first
 * choice suddenly loses a lot, or a move turns out much better than the "best"
 * one. It happens when a fixed-depth search prunes a queen sacrifice, say.
 */
function contradicts(game: Game, pos: PositionAnalysis[], i: number): boolean {
  const p = game.plies[i];
  const best = winPctFor(pos[i].score, p.color), played = winPctFor(pos[i + 1].score, p.color);
  return played - best >= 8 || (pos[i].lines[0]?.pv[0] === p.uci && best - played >= 8);
}

/** Spreads the positions of a game over a pool of engines, in game order. */
export async function analyzeGame(game: Game, pool: StockfishEngine[], o: GameAnalysisOptions): Promise<PositionAnalysis[]> {
  const fens = [game.startFen, ...game.plies.map((p) => p.after)];
  const ucis = game.plies.map((p) => p.uci);
  const out: (PositionAnalysis | undefined)[] = fens.map((_, i) => o.known?.[i]);

  const runAll = async (todo: number[], depth: number) => {
    let next = 0;
    await Promise.all(pool.map(async (engine) => {
      while (next < todo.length) {
        const i = todo[next++];
        const job: Job = { startFen: game.startFen, moves: ucis.slice(0, i), fen: fens[i], depth, multiPv: o.multiPv };
        const a = await engine.analyze(job, o.signal);
        out[i] = { ...a, lines: a.lines.map((l) => ({ score: l.score, pv: l.pv.slice(0, 12) })) };
        o.onPosition?.(i, out[i]!);
      }
    }));
  };

  await runAll(fens.map((_, i) => i).filter((i) => !out[i]), o.depth);
  for (const [round, extra] of RECHECK.entries()) {
    const all = out as PositionAnalysis[];
    const todo = new Set<number>();
    game.plies.forEach((_, i) => {
      if (!contradicts(game, all, i)) return;
      todo.add(i);
      if (round > 0) todo.add(i + 1);
    });
    const depth = o.depth + extra;
    await runAll([...todo].filter((i) => all[i].lines.length > 0 && all[i].depth < depth), depth);
  }
  return out as PositionAnalysis[];
}
