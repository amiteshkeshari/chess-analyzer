import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { nodeEngine } from './node-engine';
import { analyzeGame } from '../src/engine/analyzeGame';
import { Aborted, type StockfishEngine } from '../src/engine/StockfishEngine';
import { buildReview } from '../src/core/review';
import { loadBook } from '../src/core/openings';
import { parsePgn, START } from '../src/core/game';
import { explainMove } from '../src/core/explain';
import { extractPuzzles } from '../src/core/puzzles';
import { toPgn } from '../src/core/exportPgn';
import { formatScore } from '../src/core/score';
import type { PositionAnalysis } from '../src/core/types';
import { SAMPLES } from '../src/data/samples';

let pool: StockfishEngine[];
beforeAll(async () => { await loadBook(); pool = [nodeEngine(), nodeEngine()]; });
afterAll(() => pool.forEach((e) => e.close()));

const run = async (pgn: string, depth = 12) => {
  const g = parsePgn(pgn);
  const pos = await analyzeGame(g, pool, { depth, multiPv: 3, signal: new AbortController().signal });
  return { g, r: buildReview(g, pos, depth, 3) };
};
const show = ({ g, r }: Awaited<ReturnType<typeof run>>) => {
  if (!process.env.SHOW) return;
  console.log(`${r.opening?.eco} ${r.opening?.name}  W ${r.white.accuracy?.toFixed(1)}  B ${r.black.accuracy?.toFixed(1)}`);
  g.plies.forEach((p, i) => {
    const e = explainMove(g, r, i);
    console.log(`${p.before.split(' ')[5]}${p.color} ${p.san.padEnd(7)} ${formatScore(r.positions[i + 1].score).padEnd(6)} ${r.moves[i].cls.padEnd(10)} -${r.moves[i].loss.toFixed(1).padEnd(5)}| ${[...e.why, '//', ...e.missed].join(' ')}`);
  });
};

describe('real Stockfish analysis', () => {
  it('reviews the Opera Game', async () => {
    const x = await run(SAMPLES[0].pgn, 14);
    show(x);
    const cls = (san: string) => x.r.moves[x.g.plies.findIndex((p) => p.san === san)].cls;
    expect(x.r.opening?.eco).toBe('C41');
    expect(cls('Qb8+')).toBe('brilliant');
    expect(cls('Nxd7')).not.toBe('best'); // it allows Qb8+ and mate; a shallow search alone misses that
    expect(x.r.white.accuracy!).toBeGreaterThan(x.r.black.accuracy!);
    expect(x.r.positions.at(-1)!.score).toEqual({ k: 'over', winner: 'w' });
  });
  it('reviews the Game of the Century', async () => {
    const x = await run(SAMPLES[1].pgn, 14);
    show(x);
    expect(x.r.moves[x.g.plies.findIndex((p) => p.san === 'Be6')].cls).toBe('brilliant');
    expect(x.r.black.accuracy!).toBeGreaterThan(x.r.white.accuracy!);
  });
  it('flags blunders, missed mates and allowed mates', async () => {
    const a = await run('1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7#');
    show(a);
    expect(a.r.moves[5].cls).toBe('blunder');
    expect(explainMove(a.g, a.r, 5).why[0]).toMatch(/checkmate in 1/);
    const b = await run('1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qf3 d6');
    expect(b.r.moves[6]).toMatchObject({ cls: 'blunder', missedMate: 1, missedWin: true });
    expect(extractPuzzles(b.g, b.r)[0]).toMatchObject({ theme: 'Mate in 1', accepted: ['h5f7'] });
  });
  it('is reproducible across worker counts', async () => {
    const g = parsePgn('1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. h4 h5');
    const o = { depth: 10, multiPv: 3, signal: new AbortController().signal };
    const a = await analyzeGame(g, pool, o), b = await analyzeGame(g, pool.slice(0, 1), o);
    expect(a).toEqual(b);
  });
  it('stops at once and can be used again', async () => {
    const c = new AbortController();
    const g = parsePgn(SAMPLES[1].pgn);
    const p = analyzeGame(g, pool, { depth: 30, multiPv: 3, signal: c.signal });
    setTimeout(() => c.abort(), 300);
    const t = Date.now();
    await expect(p).rejects.toBeInstanceOf(Aborted);
    expect(Date.now() - t).toBeLessThan(2000);
    const a = await pool[0].analyze({ startFen: START, moves: [], fen: START, depth: 8, multiPv: 2 });
    expect(a.lines).toHaveLength(2);
  });
  it('sees repetition through the move history', async () => {
    const g = parsePgn('1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 *');
    const [e] = pool;
    const fen = g.plies.at(-1)!.after;
    const base = { fen, depth: 10, multiPv: 20 };
    const home = (a: PositionAnalysis) => Math.abs((a.lines.find((l) => l.pv[0] === 'f6g8')!.score as { v: number }).v);
    const withHistory = await e.analyze({ ...base, startFen: g.startFen, moves: g.plies.map((p) => p.uci) });
    const without = await e.analyze({ ...base, startFen: fen, moves: [] });
    expect(home(withHistory)).toBeLessThanOrEqual(2); // Ng8 repeats for the third time
    expect(home(without)).toBeGreaterThan(5);
  });
  it('exports annotated PGN that imports again', async () => {
    const x = await run('1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qf3 d6 5. h3 Nd4 *');
    const pgn = toPgn(x.g, x.r, { explain: true });
    if (process.env.SHOW) console.log(pgn);
    expect(pgn).toMatch(/\$4/);
    expect(pgn).toMatch(/\[%eval/);
    expect(parsePgn(pgn).plies.map((p) => p.uci)).toEqual(x.g.plies.map((p) => p.uci));
  });
});
