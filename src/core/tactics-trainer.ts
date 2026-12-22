/** Rules of the tactics trainer: parsing, rating, and choosing the next puzzle. No UI, no storage. */

export interface Tactic { id: string; fen: string; moves: string[]; rating: number; themes: string[] }

export function parseChunk(text: string, themes: string[]): Tactic[] {
  return text.split('\n').filter(Boolean).map((l) => {
    const [id, fen, moves, rating, th] = l.split(',');
    return { id, fen, moves: moves.split(' '), rating: Number(rating), themes: th ? th.split('.').map((c) => themes[parseInt(c, 36)]).filter(Boolean) : [] };
  });
}

export const MIN_RATING = 400;
export const MAX_RATING = 3000;
export const START_RATING = 800;

/** Chance that a player solves a puzzle, from the two ratings (Elo). */
export const expected = (player: number, puzzle: number) => 1 / (1 + 10 ** ((puzzle - player) / 400));

/** Elo update. Early results move the rating more, so it finds your level quickly. */
export function nextRating(player: number, puzzle: number, solved: boolean, played: number): number {
  const k = played < 20 ? 48 : played < 60 ? 28 : 16;
  const delta = k * ((solved ? 1 : 0) - expected(player, puzzle));
  // At least one point either way, so every result counts.
  const step = solved ? Math.max(1, Math.round(delta)) : Math.min(-1, Math.round(delta));
  return Math.max(MIN_RATING, Math.min(MAX_RATING, player + step));
}

export type Level = 'easier' | 'normal' | 'harder';
/** Normal sits a little below your rating: about 60% solved keeps it instructive. */
const OFFSET: Record<Level, number> = { easier: -250, normal: -60, harder: 150 };
export const targetRating = (player: number, level: Level) => Math.max(MIN_RATING, Math.min(2850, player + OFFSET[level]));

export const inTheme = (t: Tactic, theme: string) => !theme || t.themes.includes(theme);

export interface Progress { played: number; solved: number }

/** Marks which of a file's 1,000 puzzles were used, as a compact string. */
export class SeenSet {
  private bits: Uint8Array;
  constructor(saved = '') {
    this.bits = new Uint8Array(125);
    try { [...atob(saved)].slice(0, 125).forEach((c, i) => { this.bits[i] = c.charCodeAt(0); }); } catch { /* start fresh */ }
  }
  has(i: number) { return (this.bits[i >> 3] & (1 << (i & 7))) !== 0; }
  add(i: number) { this.bits[i >> 3] |= 1 << (i & 7); }
  toString() { return btoa(String.fromCharCode(...this.bits)); }
}

export const THEME_LABEL: Record<string, string> = {
  mateIn1: 'Mate in 1', mateIn2: 'Mate in 2', mateIn3: 'Mate in 3', mateIn4: 'Mate in 4', mateIn5: 'Mate in 5+', backRankMate: 'Back-rank mate', smotheredMate: 'Smothered mate',
  fork: 'Fork', pin: 'Pin', skewer: 'Skewer', discoveredAttack: 'Discovered attack', discoveredCheck: 'Discovered check', doubleCheck: 'Double check',
  hangingPiece: 'Hanging piece', trappedPiece: 'Trapped piece', sacrifice: 'Sacrifice', deflection: 'Deflection', attraction: 'Attraction',
  capturingDefender: 'Capture the defender', intermezzo: 'In-between move', clearance: 'Clearance', interference: 'Interference', xRayAttack: 'X-ray attack',
  quietMove: 'Quiet move', defensiveMove: 'Defensive move', zugzwang: 'Zugzwang', kingsideAttack: 'Kingside attack', queensideAttack: 'Queenside attack',
  exposedKing: 'Exposed king', attackingF2F7: 'Attack on f2 or f7', advancedPawn: 'Advanced pawn', promotion: 'Promotion', underPromotion: 'Underpromotion', enPassant: 'En passant', castling: 'Castling',
  pawnEndgame: 'Pawn endgame', rookEndgame: 'Rook endgame', queenEndgame: 'Queen endgame', bishopEndgame: 'Bishop endgame', knightEndgame: 'Knight endgame', queenRookEndgame: 'Queen and rook endgame',
};
export const THEME_GROUPS: [string, string[]][] = [
  ['Checkmates', ['mateIn1', 'mateIn2', 'mateIn3', 'backRankMate', 'smotheredMate']],
  ['Winning material', ['fork', 'pin', 'skewer', 'discoveredAttack', 'doubleCheck', 'hangingPiece', 'trappedPiece', 'capturingDefender']],
  ['Forcing ideas', ['sacrifice', 'deflection', 'attraction', 'intermezzo', 'clearance', 'interference', 'quietMove', 'zugzwang']],
  ['Attack and defense', ['kingsideAttack', 'exposedKing', 'attackingF2F7', 'defensiveMove', 'promotion']],
  ['Endgames', ['pawnEndgame', 'rookEndgame', 'queenEndgame', 'bishopEndgame', 'knightEndgame']],
];
