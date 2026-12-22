import { readFileSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { nodeEngine } from './node-engine';
import { SeenSet, expected, nextRating, parseChunk, targetRating, THEME_GROUPS, THEME_LABEL, type Tactic } from '../src/core/tactics-trainer';
import { play } from '../src/core/game';
import { winPctFor } from '../src/core/score';
import type { StockfishEngine } from '../src/engine/StockfishEngine';

const index = JSON.parse(readFileSync('public/puzzles/index.json', 'utf8'));
const chunk = (k: string) => parseChunk(readFileSync(`public/puzzles/${k}.csv`, 'utf8'), index.themes);

describe('trainer rules', () => {
  it('rating follows results and never leaves its range', () => {
    expect(nextRating(800, 800, true, 0)).toBe(824);
    expect(nextRating(800, 800, false, 0)).toBe(776);
    expect(nextRating(800, 800, true, 100)).toBe(808);
    expect(nextRating(400, 400, false, 0)).toBe(400);
    expect(nextRating(800, 1200, true, 0)).toBeGreaterThan(nextRating(800, 600, true, 0));
  });
  it('a simulated player ends up near their true level', () => {
    let seed = 5, r = 800, sum = 0;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 600; i++) {
      const p = targetRating(r, 'normal');
      r = nextRating(r, p, rnd() < expected(1500, p), i);
      if (i >= 300) sum += r;
    }
    expect(Math.abs(sum / 300 - 1500)).toBeLessThan(80);
  });
  it('remembers used puzzles', () => {
    const s = new SeenSet();
    [0, 7, 8, 999].forEach((i) => s.add(i));
    const t = new SeenSet(s.toString());
    expect([0, 1, 7, 8, 9, 998, 999].map((i) => t.has(i))).toEqual([true, false, true, true, false, false, true]);
  });
});

describe('puzzle files', () => {
  it('index matches the files, and every theme in the menu exists', () => {
    const files = readdirSync('public/puzzles').filter((f) => f.endsWith('.csv'));
    expect(files.length).toBe(Object.values(index.bands as Record<string, number>).reduce((n, c) => n + Math.ceil(c / 1000), 0));
    for (const t of THEME_GROUPS.flatMap(([, x]) => x)) { expect(index.themes).toContain(t); expect(THEME_LABEL[t]).toBeTruthy(); }
  });
  it('puzzles sit in the right band and end with the solver', () => {
    for (const p of chunk('800-0')) {
      expect(p.rating).toBeGreaterThanOrEqual(800);
      expect(p.rating).toBeLessThan(900);
      expect(p.moves.length % 2).toBe(0);
    }
  });
});

describe('Stockfish agrees with the solutions', () => {
  let pool: StockfishEngine[];
  beforeAll(() => { pool = [nodeEngine(), nodeEngine()]; });
  afterAll(() => pool.forEach((e) => e.close()));
  it('sample across all levels', async () => {
    const per = Number(process.env.PER_BAND ?? 2);
    const todo: Tactic[] = [];
    for (let b = 500; b <= 2600; b += 100) todo.push(...chunk(`${b}-1`).slice(0, per));
    let bad = 0;
    const total = todo.length;
    await Promise.all(pool.map(async (e) => {
      for (let t = todo.pop(); t; t = todo.pop()) {
        const fen = play(t.fen, t.moves[0])!.after;
        const after = play(fen, t.moves[1])!;
        const base = { depth: 16, multiPv: 1 };
        const a = await e.analyze({ ...base, startFen: fen, moves: [], fen });
        const b = await e.analyze({ ...base, startFen: fen, moves: [t.moves[1]], fen: after.after });
        const loss = a.lines[0]?.pv[0] === t.moves[1] ? 0 : winPctFor(a.score, after.color) - winPctFor(b.score, after.color);
        if (loss > 10) { bad++; if (process.env.PER_BAND) console.log(t.id, t.rating, t.moves[1], loss.toFixed(0)); }
      }
    }));
    if (process.env.PER_BAND) console.log(`${total - bad} of ${total} agree`);
    expect(bad / total).toBeLessThan(0.05);
  });
});
