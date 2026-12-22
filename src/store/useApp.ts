import { create } from 'zustand';
import type { Game, GameReview, Ply, PositionAnalysis } from '../core/types';
import { START, makeGame, play } from '../core/game';
import { buildReview } from '../core/review';
import { loadBook } from '../core/openings';
import { loadAnalysis, read, saveAnalysis, saveGame, write } from '../core/storage';
import { Aborted, StockfishEngine, workerTransport } from '../engine/StockfishEngine';
import { analyzeGame } from '../engine/analyzeGame';
import type { Puzzle } from '../core/puzzles';

export const MAX_WORKERS = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 2) - 1));

export interface Settings {
  depth: number;
  multiPv: number;
  workers: number;
  live: boolean;
  showArrow: boolean;
  showThreats: boolean;
  showDests: boolean;
  showBadges: boolean;
}
const DEFAULTS: Settings = {
  depth: 14, multiPv: 3, workers: Math.min(4, MAX_WORKERS), live: true,
  showArrow: true, showThreats: true, showDests: true, showBadges: true,
};

export type Tab = 'summary' | 'moves' | 'position' | 'opening' | 'puzzles';
export type Dialog = 'import' | 'settings' | 'export' | null;
export type Status = 'idle' | 'running' | 'stopped' | 'done' | 'error';
export interface PuzzleState { puzzle: Puzzle; state: 'solving' | 'wrong' | 'solved' | 'shown'; hint: boolean }

interface State {
  ready: boolean;
  game: Game;
  /** Number of game moves shown on the board. */
  ply: number;
  /** A side line that starts after `ply` game moves. */
  line: Ply[];
  linePos: number;
  /** Where to go back to when the side line is closed. */
  returnPly: number;
  flipped: boolean;
  settings: Settings;
  view: 'analyze' | 'tactics';
  tab: Tab;
  dialog: Dialog;
  toast: string | null;
  status: Status;
  error: string | null;
  partial: (PositionAnalysis | undefined)[];
  review: GameReview | null;
  puzzle: PuzzleState | null;
  solved: string[];

  init(): Promise<void>;
  load(game: Game, opts?: { analyze?: boolean }): void;
  newGame(): void;
  go(ply: number): void;
  step(d: 1 | -1): void;
  toEnd(): void;
  move(uci: string): void;
  playLine(base: number, plies: Ply[], pos: number): void;
  closeLine(): void;
  keepLine(): void;
  undo(): void;
  analyze(): Promise<void>;
  stop(): void;
  set(s: Partial<Pick<State, 'tab' | 'dialog' | 'flipped' | 'view'>>): void;
  setSettings(s: Partial<Settings>): void;
  notify(text: string): void;
  startPuzzle(p: Puzzle | null): void;
  solvePuzzle(uci: string): void;
  patchPuzzle(p: Partial<PuzzleState>): void;
}

let pool: StockfishEngine[] = [];
let abort: AbortController | null = null;
let toastTimer = 0;
const closePool = () => { pool.forEach((e) => e.close()); pool = []; };

const fresh = { ply: 0, returnPly: 0, line: [], linePos: 0, partial: [], review: null, puzzle: null, status: 'idle' as Status, error: null };

export const useApp = create<State>((set, get) => {
  /** Shows a finished review from cache if this game was analyzed at the current settings. */
  const fromCache = (game: Game): Partial<State> => {
    const { depth, multiPv } = get().settings;
    const pos = game.plies.length ? loadAnalysis(game.id, depth, multiPv) : null;
    if (!pos || pos.length !== game.plies.length + 1) return {};
    return { review: buildReview(game, pos, depth, multiPv), partial: pos, status: 'done' };
  };
  const setGame = (game: Game, extra: Partial<State> = {}) => {
    abort?.abort();
    set({ ...fresh, game, ...extra });
    write('current', game);
  };

  return {
    ready: false,
    game: read<Game>('current', makeGame(START, [])),
    flipped: false,
    settings: { ...DEFAULTS, ...read<Partial<Settings>>('settings', {}) },
    view: 'analyze',
    tab: 'summary',
    dialog: null,
    toast: null,
    solved: read<string[]>('solved', []),
    ...fresh,

    async init() {
      await loadBook();
      set({ ready: true, ...fromCache(get().game) });
    },
    load(game, opts) {
      const old = get();
      if (old.game.plies.length && old.game.id !== game.id) saveGame(old.game, old.review);
      setGame(game, { dialog: null, tab: 'summary', view: 'analyze' });
      set(fromCache(game));
      if (game.plies.length) saveGame(game, get().review);
      if (opts?.analyze && game.plies.length && !get().review) void get().analyze();
    },
    newGame() {
      const { game, review } = get();
      if (game.plies.length) saveGame(game, review);
      setGame(makeGame(START, []), { view: 'analyze', tab: 'moves', dialog: null, flipped: false });
    },
    go(ply) { set({ ply: Math.max(0, Math.min(get().game.plies.length, ply)), line: [], linePos: 0, puzzle: null }); },
    step(d) {
      const { ply, line, linePos, game, puzzle } = get();
      if (puzzle) return;
      if (line.length) {
        if (d > 0) set({ linePos: Math.min(line.length, linePos + 1) });
        else if (linePos > 1) set({ linePos: linePos - 1 });
        else get().closeLine();
      } else set({ ply: Math.max(0, Math.min(game.plies.length, ply + d)) });
    },
    toEnd() {
      const { line, game, puzzle } = get();
      if (puzzle) return;
      if (line.length) set({ linePos: line.length });
      else set({ ply: game.plies.length });
    },
    move(uci) {
      const { game, ply, line, linePos, review, status } = get();
      const fen = currentFen(get());
      const next = play(fen, uci);
      if (!next) return;
      if (!line.length && game.plies[ply]?.uci === next.uci) { set({ ply: ply + 1 }); return; }
      if (!line.length && ply === game.plies.length && !review && status !== 'running') {
        // Entering a game by hand.
        const { Result: _, ...headers } = game.headers;
        const g = makeGame(game.startFen, [...game.plies, next], headers);
        set({ game: g, ply: ply + 1, partial: [], status: 'idle', error: null });
        write('current', g);
        return;
      }
      set({ line: [...line.slice(0, linePos), next], linePos: linePos + 1, ...(line.length ? {} : { returnPly: ply }) });
    },
    playLine(base, plies, pos) { set({ ...(get().line.length ? {} : { returnPly: get().ply }), ply: base, line: plies, linePos: pos, puzzle: null }); },
    closeLine() { if (get().line.length) set({ line: [], linePos: 0, ply: get().returnPly }); },
    keepLine() {
      const { game, ply, line } = get();
      const { Result: _, Termination: __, ...headers } = game.headers;
      const g = makeGame(game.startFen, [...game.plies.slice(0, ply), ...line], headers);
      saveGame(game, get().review);
      setGame(g, { ply: g.plies.length });
      set(fromCache(g));
    },
    undo() {
      const { game } = get();
      const g = makeGame(game.startFen, game.plies.slice(0, -1), game.headers);
      setGame(g, { ply: g.plies.length });
    },
    async analyze() {
      const { game, settings, partial, status } = get();
      if (!game.plies.length || status === 'running') return;
      const ctl = new AbortController();
      abort = ctl;
      const { depth, multiPv, workers } = settings;
      // Resume after Stop; start over when finished or when settings changed.
      const known = status === 'stopped' ? partial.map((p) => (p && (p.lines.length === 0 || p.depth >= depth) ? p : undefined)) : [];
      set({ status: 'running', error: null, review: null, partial: known });
      try {
        await loadBook();
        if (pool.length !== workers) { closePool(); pool = Array.from({ length: workers }, () => new StockfishEngine(workerTransport())); }
        const positions = await analyzeGame(game, pool, {
          depth, multiPv, signal: ctl.signal, known,
          onPosition: (i, a) => {
            if (ctl.signal.aborted) return;
            const p = get().partial.slice();
            p[i] = a;
            set({ partial: p });
          },
        });
        const review = buildReview(game, positions, depth, multiPv);
        saveAnalysis(game.id, depth, multiPv, positions);
        saveGame(game, review);
        set({ status: 'done', review, partial: positions });
      } catch (e) {
        if (ctl.signal.aborted || e instanceof Aborted) return;
        closePool();
        set({ status: 'error', error: e instanceof Error ? e.message : String(e) });
      }
    },
    stop() {
      abort?.abort();
      set({ status: 'stopped' });
    },
    set: (s) => set(s),
    setSettings(s) {
      const settings = { ...get().settings, ...s };
      const engineChanged = ('depth' in s && s.depth !== get().settings.depth) || ('multiPv' in s && s.multiPv !== get().settings.multiPv);
      set({ settings });
      write('settings', settings);
      // Partial results at other settings cannot be mixed in.
      if (engineChanged && get().status === 'stopped') set({ partial: [], status: 'idle' });
    },
    notify(text) {
      clearTimeout(toastTimer);
      set({ toast: text });
      toastTimer = window.setTimeout(() => set({ toast: null }), 2600);
    },
    startPuzzle(p) {
      set({ puzzle: p ? { puzzle: p, state: 'solving', hint: false } : null, line: [], linePos: 0, ...(p ? { flipped: p.color === 'b' } : {}) });
    },
    solvePuzzle(uci) {
      const { puzzle, solved } = get();
      if (!puzzle) return;
      const ok = puzzle.puzzle.accepted.includes(uci);
      set({ puzzle: { ...puzzle, state: ok ? 'solved' : 'wrong' } });
      if (ok && !solved.includes(puzzle.puzzle.id)) {
        const next = [...solved, puzzle.puzzle.id].slice(-500);
        set({ solved: next });
        write('solved', next);
      }
    },
    patchPuzzle(p) { const z = get().puzzle; if (z) set({ puzzle: { ...z, ...p } }); },
  };
});

type Cursor = Pick<State, 'game' | 'ply' | 'line' | 'linePos'>;

export const currentFen = (s: Cursor): string =>
  (s.linePos ? s.line[s.linePos - 1].after : s.ply ? s.game.plies[s.ply - 1].after : s.game.startFen);
export const currentPly = (s: Cursor): Ply | null =>
  (s.linePos ? s.line[s.linePos - 1] : s.game.plies[s.ply - 1] ?? null);
export const currentMoves = (s: Cursor): string[] =>
  [...s.game.plies.slice(0, s.ply), ...s.line.slice(0, s.linePos)].map((p) => p.uci);
