import { create } from 'zustand';
import type { Ply } from '../core/types';
import { play } from '../core/game';
import { read, write } from '../core/storage';
import { START_RATING, SeenSet, inTheme, nextRating, parseChunk, targetRating, type Level, type Progress, type Tactic } from '../core/tactics-trainer';

interface Index { build: string; total: number; themes: string[]; bands: Record<string, number> }

export interface Saved {
  rating: number;
  peak: number;
  played: number;
  solved: number;
  streak: number;
  bestStreak: number;
  history: number[];
  themes: Record<string, Progress>;
  /** Failed puzzles waiting to be solved again, oldest first. */
  misses: Tactic[];
  level: Level;
  theme: string;
  auto: boolean;
}
const FRESH: Saved = {
  rating: START_RATING, peak: START_RATING, played: 0, solved: 0, streak: 0, bestStreak: 0,
  history: [START_RATING], themes: {}, misses: [], level: 'normal', theme: '', auto: false,
};

export type Phase = 'loading' | 'intro' | 'solve' | 'reply' | 'done' | 'error' | 'empty';

interface State {
  saved: Saved;
  phase: Phase;
  error: string | null;
  tactic: Tactic | null;
  /** Whole line including the opponent's setup move. */
  line: Ply[];
  /** Moves of `line` on the board. */
  pos: number;
  /** Set at the first wrong move, hint or shown solution; decides the rating change. */
  failed: boolean;
  wrong: boolean;
  hint: boolean;
  shown: boolean;
  change: number | null;
  reviewing: boolean;
  next(): Promise<void>;
  start(): void;
  move(uci: string): void;
  getHint(): void;
  showSolution(): void;
  browse(pos: number): void;
  setReviewing(on: boolean): void;
  patch(s: Partial<Pick<Saved, 'level' | 'theme' | 'auto'>>): void;
  resetTo(rating: number): void;
}

let index: Index | null = null;
const chunks = new Map<string, Tactic[]>();
let seen: Record<string, string> = {};
let token = 0; // cancels timers and loads of a puzzle that is no longer shown

async function getIndex(): Promise<Index> {
  if (index) return index;
  const r = await fetch('puzzles/index.json');
  if (!r.ok) throw new Error('The puzzle files are missing.');
  index = (await r.json()) as Index;
  const s = read<{ build: string; seen: Record<string, string> }>('tactics-seen', { build: '', seen: {} });
  seen = s.build === index.build ? s.seen : {};
  return index;
}

async function getChunk(ix: Index, key: string): Promise<Tactic[]> {
  const hit = chunks.get(key);
  if (hit) return hit;
  const r = await fetch(`puzzles/${key}.csv`);
  if (!r.ok) throw new Error('A puzzle file could not be loaded.');
  const list = parseChunk(await r.text(), ix.themes);
  if (chunks.size > 30) chunks.delete(chunks.keys().next().value!);
  chunks.set(key, list);
  return list;
}

/** Unused puzzle near the target rating, widening the search one band at a time. */
async function pick(target: number, theme: string): Promise<Tactic | null> {
  const ix = await getIndex();
  const bands = Object.keys(ix.bands).map(Number).sort((a, b) => Math.abs(a + 50 - target) - Math.abs(b + 50 - target));
  for (const band of bands) {
    const files = Math.ceil(ix.bands[band] / 1000);
    for (let f = 0; f < files; f++) {
      const key = `${band}-${f}`;
      const used = new SeenSet(seen[key]);
      const list = await getChunk(ix, key);
      const free = list.map((_, i) => i).filter((i) => !used.has(i) && inTheme(list[i], theme));
      if (!free.length) continue;
      // Closest dozen, then a random one of them.
      const near = free.sort((a, b) => Math.abs(list[a].rating - target) - Math.abs(list[b].rating - target)).slice(0, 12);
      const i = near[Math.floor(Math.random() * near.length)];
      used.add(i);
      seen[key] = used.toString();
      write('tactics-seen', { build: ix.build, seen });
      return list[i];
    }
  }
  return null;
}

export const useTactics = create<State>((set, get) => {
  const save = (s: Partial<Saved>) => {
    const saved = { ...get().saved, ...s };
    set({ saved });
    write('tactics', saved);
  };
  const later = (ms: number, f: () => void) => { const t = token; setTimeout(() => { if (t === token) f(); }, ms); };

  const show = (tactic: Tactic) => {
    token++;
    const line: Ply[] = [];
    let fen = tactic.fen;
    for (const m of tactic.moves) {
      const p = play(fen, m);
      if (!p) break;
      line.push(p);
      fen = p.after;
    }
    set({ tactic, line, pos: 0, phase: 'intro', failed: false, wrong: false, hint: false, shown: false, change: null, error: null });
    later(550, () => set({ pos: 1, phase: 'solve' }));
  };

  /** Rates the puzzle once, at the first mistake or on completion. */
  const rate = (ok: boolean) => {
    const { saved, tactic, change, reviewing } = get();
    if (!tactic || change !== null) return;
    if (reviewing) {
      // Repeats do not change the rating; a clean solve clears the puzzle, a miss sends it to the back.
      const rest = saved.misses.filter((t) => t.id !== tactic.id);
      save({ misses: ok ? rest : [...rest, tactic] });
      set({ change: 0 });
      return;
    }
    const rating = nextRating(saved.rating, tactic.rating, ok, saved.played);
    const themes = { ...saved.themes };
    for (const t of tactic.themes) {
      const p = themes[t] ?? { played: 0, solved: 0 };
      themes[t] = { played: p.played + 1, solved: p.solved + (ok ? 1 : 0) };
    }
    const streak = ok ? saved.streak + 1 : 0;
    save({
      rating, themes, streak,
      peak: Math.max(saved.peak, rating), played: saved.played + 1, solved: saved.solved + (ok ? 1 : 0),
      bestStreak: Math.max(saved.bestStreak, streak), history: [...saved.history, rating].slice(-300),
      misses: ok ? saved.misses : [...saved.misses.filter((t) => t.id !== tactic.id), tactic].slice(-200),
    });
    set({ change: rating - saved.rating });
  };
  const fail = () => { if (!get().failed) { set({ failed: true }); rate(false); } };

  const finish = () => {
    const { failed, saved } = get();
    set({ phase: 'done', wrong: false });
    if (!failed) {
      rate(true);
      if (saved.auto) later(1100, () => void get().next());
    }
  };

  return {
    saved: { ...FRESH, ...read<Partial<Saved>>('tactics', {}) },
    phase: 'loading', error: null, tactic: null, line: [], pos: 0,
    failed: false, wrong: false, hint: false, shown: false, change: null, reviewing: false,

    start() { if (!get().tactic) void get().next(); },
    async next() {
      const t = ++token;
      const { saved, reviewing, tactic } = get();
      if (reviewing) {
        const m = saved.misses.find((x) => x.id !== tactic?.id) ?? saved.misses[0];
        if (m) show(m); else set({ phase: 'empty', tactic: null, line: [], pos: 0 });
        return;
      }
      if (!tactic) set({ phase: 'loading' });
      try {
        const p = await pick(targetRating(saved.rating, saved.level), saved.theme);
        if (t !== token) return;
        if (p) show(p); else set({ phase: 'empty', tactic: null, line: [], pos: 0 });
      } catch (e) {
        if (t === token) set({ phase: 'error', tactic: null, line: [], pos: 0, error: e instanceof Error ? e.message : String(e) });
      }
    },
    move(uci) {
      const { phase, line, pos } = get();
      if (phase !== 'solve') return;
      const want = line[pos];
      const mine = play(want.before, uci);
      if (!mine) return;
      // Any checkmate solves the puzzle, even if the original game had another one.
      const mate = mine.san.endsWith('#');
      if (mine.uci !== want.uci && !mate) { set({ wrong: true }); fail(); return; }
      const rest = mine.uci === want.uci ? line : [...line.slice(0, pos), mine];
      set({ line: rest, pos: pos + 1, wrong: false, hint: false });
      if (pos + 1 >= rest.length) { finish(); return; }
      set({ phase: 'reply' });
      later(420, () => set({ pos: pos + 2, phase: 'solve' }));
    },
    getHint() { if (get().phase === 'solve') { set({ hint: true }); fail(); } },
    showSolution() {
      const { phase, pos } = get();
      if (phase !== 'solve' && phase !== 'reply') return;
      fail();
      token++;
      set({ shown: true, wrong: false, hint: false, phase: 'done', pos: Math.max(1, phase === 'reply' ? pos + 1 : pos) });
      const step = () => { const s = get(); if (s.pos < s.line.length) { set({ pos: s.pos + 1 }); later(750, step); } };
      later(250, step);
    },
    browse(pos) { if (get().phase === 'done') { token++; set({ pos: Math.max(0, Math.min(get().line.length, pos)) }); } },
    setReviewing(on) { set({ reviewing: on, tactic: null }); void get().next(); },
    patch(s) {
      const changed = 'theme' in s || 'level' in s;
      save(s);
      // An untouched puzzle is swapped for one that fits; a started or finished one stays.
      if (changed && (get().pos <= 1 && get().change === null || !get().tactic) && !get().reviewing) void get().next();
    },
    resetTo(rating) {
      const { level, theme, auto } = get().saved;
      save({ ...FRESH, rating, peak: rating, history: [rating], level, theme, auto });
      set({ reviewing: false, tactic: null });
      void get().next();
    },
  };
});
