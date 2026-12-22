import type { EngineLine, PositionAnalysis, Score } from '../core/types';

export interface InfoLine { depth: number; multipv: number; score: Score; pv: string[]; nps: number }

/** Parses a UCI `info` line. Scores are converted to White's point of view. */
export function parseInfo(line: string, whiteToMove: boolean): InfoLine | null {
  if (!line.startsWith('info ') || !line.includes(' pv ') || /\b(lower|upper)bound\b/.test(line)) return null;
  const depth = /\bdepth (\d+)/.exec(line);
  const score = /\bscore (cp|mate) (-?\d+)/.exec(line);
  if (!depth || !score) return null;
  const v = Number(score[2]) * (whiteToMove ? 1 : -1);
  return {
    depth: Number(depth[1]),
    multipv: Number(/\bmultipv (\d+)/.exec(line)?.[1] ?? 1),
    score: { k: score[1] as 'cp' | 'mate', v: v === 0 ? 0 : v },
    pv: line.slice(line.indexOf(' pv ') + 4).trim().split(/\s+/),
    nps: Number(/\bnps (\d+)/.exec(line)?.[1] ?? 0),
  };
}

/** Collects `info` lines and exposes the deepest iteration that has every line. */
export class LineCollector {
  private byDepth = new Map<number, EngineLine[]>();
  private best = 0;
  constructor(private want: number) {}

  add(i: InfoLine): boolean {
    const lines = this.byDepth.get(i.depth) ?? [];
    lines[i.multipv - 1] = { score: i.score, pv: i.pv };
    this.byDepth.set(i.depth, lines);
    if (lines.filter(Boolean).length < this.want || i.depth < this.best) return false;
    this.best = i.depth;
    return true;
  }

  result(): PositionAnalysis | null {
    const lines = this.byDepth.get(this.best) ?? [...this.byDepth.values()].at(-1)?.filter(Boolean);
    return lines?.length ? { depth: this.best, lines: lines.slice(), score: lines[0].score } : null;
  }
}
