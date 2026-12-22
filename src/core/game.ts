import { Chess, DEFAULT_POSITION, validateFen } from 'chess.js';
import type { Color, Game, Ply } from './types';
import { inCheck, parseBoard, pieces } from './board';
import { other } from './score';

export const START = DEFAULT_POSITION;

export class ImportError extends Error {}

export const splitUci = (uci: string) => ({
  from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] as 'q' | 'r' | 'b' | 'n' | undefined,
});

/** Applies a UCI move; returns null when it is not legal. */
export function play(fen: string, uci: string): Ply | null {
  try {
    const m = new Chess(fen).move(splitUci(uci));
    return { san: m.san, uci: m.lan, color: m.color, before: m.before, after: m.after };
  } catch {
    return null;
  }
}

/** Converts a UCI line to SAN, stopping at the first move that does not fit. */
export function lineToPlies(fen: string, pv: string[], max = 40): Ply[] {
  const out: Ply[] = [];
  let cur = fen;
  for (const u of pv.slice(0, max)) {
    const p = play(cur, u);
    if (!p) break;
    out.push(p);
    cur = p.after;
  }
  return out;
}

export function moveNumber(p: Ply): string {
  const n = p.before.split(' ')[5];
  return p.color === 'w' ? `${n}.` : `${n}…`;
}

/** "12. Nf3 Nc6 13. Bb5" for a list of plies. */
export function formatLine(plies: Ply[]): string {
  return plies.map((p, i) => (p.color === 'w' || i === 0 ? `${moveNumber(p)} ${p.san}` : p.san)).join(' ');
}

export function hashId(s: string): string {
  let a = 0x811c9dc5, b = 5381;
  for (let i = 0; i < s.length; i++) {
    a = Math.imul(a ^ s.charCodeAt(i), 16777619);
    b = (Math.imul(b, 33) + s.charCodeAt(i)) | 0;
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

export const makeGame = (startFen: string, plies: Ply[], headers: Record<string, string> = {}): Game => ({
  id: hashId(startFen + plies.map((p) => p.uci).join(' ')),
  startFen, plies, headers,
});

/** Validates a FEN beyond syntax, so the engine never receives an impossible position. */
export function checkFen(input: string): string {
  let fen = input.trim().replace(/\s+/g, ' ');
  if (!fen) throw new ImportError('Enter a FEN first.');
  const parts = fen.split(' ');
  if (parts.length < 6) fen = [...parts, ...['w', '-', '-', '0', '1'].slice(parts.length - 1)].join(' ');
  const v = validateFen(fen);
  if (!v.ok) throw new ImportError(`That FEN is not valid: ${(v.error ?? '').replace(/^Invalid FEN: /, '')}.`);
  const b = parseBoard(fen);
  for (const c of ['w', 'b'] as Color[]) {
    if (pieces(b, c).length > 16) throw new ImportError('That FEN is not valid: a side has more than 16 pieces.');
    if (pieces(b, c).filter((s) => b[s]!.type === 'p').length > 8) throw new ImportError('That FEN is not valid: a side has more than 8 pawns.');
  }
  const turn = fen.split(' ')[1] as Color;
  if (inCheck(b, other(turn))) throw new ImportError('That position is impossible: the side that just moved is still in check.');
  return new Chess(fen).fen();
}

/** Splits a file into single games. A new game starts at a tag block that follows moves. */
export function splitPgn(text: string): string[] {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const games: string[][] = [[]];
  let sawMoves = false;
  let depth = 0; // inside a { comment }
  for (const line of lines) {
    if (depth === 0 && /^\s*\[\s*\w+\s+"/.test(line) && sawMoves) {
      games.push([]);
      sawMoves = false;
    }
    if (depth > 0 || !/^\s*(\[\s*\w+\s+".*|%.*)?$/.test(line)) sawMoves = true;
    for (const ch of line) {
      if (ch === '{') depth = 1;
      else if (ch === '}') depth = 0;
    }
    games[games.length - 1].push(line);
  }
  return games.map((g) => g.join('\n').trim()).filter(Boolean);
}

export function parsePgn(pgn: string): Game {
  const text = pgn.trim();
  if (!text) throw new ImportError('There is no PGN text to read.');
  const variant = /\[\s*Variant\s+"([^"]+)"/i.exec(text)?.[1];
  if (variant && !/^(standard|chess|from position)$/i.test(variant)) {
    throw new ImportError(`This is a ${variant} game. Only standard chess is supported.`);
  }
  const fen = /\[\s*FEN\s+"([^"]+)"/i.exec(text)?.[1];
  const startFen = fen ? checkFen(fen) : START;
  const g = new Chess();
  try {
    g.loadPgn(text, { strict: false });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const bad = /Invalid move in PGN: (.+)/.exec(msg)?.[1];
    throw new ImportError(bad
      ? `"${bad}" is not a legal move at that point in the game. Check the notation around it.`
      : 'This text could not be read as PGN. Check for missing brackets, quotes or move text.');
  }
  const plies = g.history({ verbose: true }).map((m): Ply => ({
    san: m.san, uci: m.lan, color: m.color, before: m.before, after: m.after,
  }));
  if (!plies.length) throw new ImportError('No moves were found in this PGN.');
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(g.getHeaders())) if (v && v !== '?' && v !== '????.??.??') headers[k] = v;
  return makeGame(startFen, plies, headers);
}

export interface EndState { result: string; text: string; over: boolean }

/** Result from the board if the game ended there, else from the PGN Result tag. */
export function endState(game: Game): EndState {
  const g = new Chess(game.startFen);
  for (const p of game.plies) g.move(splitUci(p.uci));
  if (g.isCheckmate()) {
    const w = g.turn() === 'b';
    return { result: w ? '1-0' : '0-1', text: `${w ? 'White' : 'Black'} won by checkmate`, over: true };
  }
  if (g.isStalemate()) return { result: '1/2-1/2', text: 'Draw by stalemate', over: true };
  if (g.isInsufficientMaterial()) return { result: '1/2-1/2', text: 'Draw by insufficient material', over: true };
  const tag = game.headers.Result;
  if (tag === '1-0' || tag === '0-1') {
    const w = tag === '1-0';
    const why = /time/i.test(game.headers.Termination ?? '') ? ' on time'
      : /resign/i.test(game.headers.Termination ?? '') ? ' by resignation' : '';
    return { result: tag, text: `${w ? 'White' : 'Black'} won${why}`, over: true };
  }
  const rep = g.isThreefoldRepetition() ? 'threefold repetition' : g.isDrawByFiftyMoves() ? 'the fifty-move rule' : '';
  if (tag === '1/2-1/2' || rep) return { result: '1/2-1/2', text: rep ? `Draw by ${rep}` : 'Draw', over: true };
  return { result: '*', text: 'Game in progress', over: false };
}

/** Terminal score for positions where the game is over by the rules, else null. */
export function terminal(fen: string): 'checkmate' | 'draw' | null {
  const g = new Chess(fen);
  if (g.isCheckmate()) return 'checkmate';
  if (g.isStalemate() || g.isInsufficientMaterial()) return 'draw';
  return null;
}

export const turnOf = (fen: string) => fen.split(' ')[1] as Color;

export function legalDests(fen: string): Map<string, string[]> {
  const d = new Map<string, string[]>();
  for (const m of new Chess(fen).moves({ verbose: true })) {
    const list = d.get(m.from) ?? [];
    if (!list.includes(m.to)) list.push(m.to);
    d.set(m.from, list);
  }
  return d;
}

export function legalUcis(fen: string): string[] {
  return new Chess(fen).moves({ verbose: true }).map((m) => m.lan);
}
