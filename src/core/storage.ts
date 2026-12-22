import type { Game, GameReview } from './types';

/** Local storage with quiet failure: private windows and full disks must not break analysis. */
const P = 'chess-analyzer:';
export function read<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(P + key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch { return fallback; }
}
export function write(key: string, v: unknown): boolean {
  try { localStorage.setItem(P + key, JSON.stringify(v)); return true; } catch { return false; }
}
const drop = (key: string) => { try { localStorage.removeItem(P + key); } catch { /* unavailable */ } };

export interface SavedGame { game: Game; savedAt: number; accuracy: [number | null, number | null] | null }
const MAX_GAMES = 40;

export const listGames = () => read<SavedGame[]>('games', []);

export function saveGame(game: Game, review: GameReview | null): void {
  const old = listGames();
  const prev = old.find((g) => g.game.id === game.id);
  const entry: SavedGame = {
    game, savedAt: Date.now(),
    accuracy: review ? [review.white.accuracy, review.black.accuracy] : prev?.accuracy ?? null,
  };
  const next = [entry, ...old.filter((g) => g.game.id !== game.id)];
  next.slice(MAX_GAMES).forEach((g) => dropAnalyses(g.game.id));
  write('games', next.slice(0, MAX_GAMES));
}

export function deleteGame(id: string): void {
  write('games', listGames().filter((g) => g.game.id !== id));
  dropAnalyses(id);
}

function dropAnalyses(id: string): void {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(`${P}analysis:${id}:`)) localStorage.removeItem(k);
  } catch { /* unavailable */ }
}

const key = (id: string, depth: number, multiPv: number) => `analysis:${id}:${depth}:${multiPv}`;
type Positions = GameReview['positions'];

export const loadAnalysis = (id: string, depth: number, multiPv: number) => read<Positions | null>(key(id, depth, multiPv), null);

/** Only raw engine output is cached; labels are recomputed, so rule changes apply to old games. */
export function saveAnalysis(id: string, depth: number, multiPv: number, p: Positions): void {
  if (write(key(id, depth, multiPv), p)) return;
  // Storage is full: drop the oldest games' analyses and try again.
  for (const g of listGames().reverse()) {
    if (g.game.id === id) continue;
    dropAnalyses(g.game.id);
    if (write(key(id, depth, multiPv), p)) return;
  }
  drop(key(id, depth, multiPv));
}
