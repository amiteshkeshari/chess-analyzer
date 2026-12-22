export type Color = 'w' | 'b';
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';

/** Engine score, always from White's point of view. `over` = the game has ended here. */
export type Score =
  | { k: 'cp'; v: number }
  | { k: 'mate'; v: number } // positive: White mates in v; negative: Black mates in |v|
  | { k: 'over'; winner: Color | null };

export interface EngineLine {
  score: Score;
  /** Principal variation in UCI notation. */
  pv: string[];
}

export interface PositionAnalysis {
  depth: number;
  /** Best line first. Empty only when the game is over in this position. */
  lines: EngineLine[];
  score: Score;
}

export interface Ply {
  san: string;
  uci: string;
  color: Color;
  before: string;
  after: string;
}

export interface Game {
  id: string;
  startFen: string;
  headers: Record<string, string>;
  plies: Ply[];
}

export const CLASSES = [
  'brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'blunder',
] as const;
export type MoveClass = (typeof CLASSES)[number];

export interface MoveReview {
  cls: MoveClass;
  /** Win-probability points lost against the best move, 0-100. */
  loss: number;
  /** 0-100. */
  accuracy: number;
  isBest: boolean;
  /** Had a clearly winning position (or a forced mate) and let it go. */
  missedWin: boolean;
  /** Length of a forced mate that was available and not kept. */
  missedMate: number | null;
  /** Net material offered, in pawns, when the move is a real sacrifice. */
  sacrifice: number;
  /** Why the label was given; shown to the user. */
  reason: string;
}

export interface SideSummary {
  accuracy: number | null;
  counts: Record<MoveClass, number>;
  moves: number;
  phases: { opening: number | null; middlegame: number | null; endgame: number | null };
}

export interface OpeningInfo {
  eco: string;
  name: string;
  /** Number of plies that stayed in the book. */
  bookPlies: number;
}

export interface GameReview {
  depth: number;
  multiPv: number;
  positions: PositionAnalysis[]; // plies.length + 1 entries
  moves: MoveReview[];
  white: SideSummary;
  black: SideSummary;
  opening: OpeningInfo | null;
}
