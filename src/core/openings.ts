import type { Game, OpeningInfo } from './types';

interface BookData { names: [string, string][]; positions: Record<string, (string | number)[]> }
export interface BookMove { uci: string; san: string; lines: number; name: string | null; eco: string | null }

let data: BookData | null = null;
/** Loaded on demand so the book does not slow down the first paint. */
export async function loadBook(): Promise<void> {
  data ??= (await import('../data/openings.json')).default as unknown as BookData;
}

export const epd = (fen: string) => fen.split(' ').slice(0, 4).join(' ');
export const inBook = (fen: string) => !!data?.positions[epd(fen)];

export function openingName(fen: string): { eco: string; name: string } | null {
  const e = data?.positions[epd(fen)];
  const n = e ? (e[0] as number) : -1;
  return data && n >= 0 ? { eco: data.names[n][0], name: data.names[n][1] } : null;
}

/** Moves the book continues with; `after` gives the position each one leads to. */
export function bookMoves(fen: string, after: (uci: string) => string | null): BookMove[] {
  const e = data?.positions[epd(fen)];
  if (!e) return [];
  const out: BookMove[] = [];
  for (let i = 1; i < e.length; i += 3) {
    const uci = e[i] as string;
    const next = after(uci);
    const nm = next ? openingName(next) : null;
    out.push({ uci, san: e[i + 1] as string, lines: e[i + 2] as number, name: nm?.name ?? null, eco: nm?.eco ?? null });
  }
  return out;
}

/** Deepest named position reached, and how many plies stayed inside the book. */
export function identifyOpening(game: Game): OpeningInfo | null {
  if (!inBook(game.startFen)) return null;
  let bookPlies = 0;
  while (bookPlies < game.plies.length && inBook(game.plies[bookPlies].after)) bookPlies++;
  // A game can leave the book and transpose back, so the name looks at every position.
  for (let i = game.plies.length - 1; i >= 0; i--) {
    const n = openingName(game.plies[i].after);
    if (n) return { ...n, bookPlies };
  }
  return null;
}
