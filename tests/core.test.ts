import { beforeAll, describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { checkFen, endState, legalDests, legalUcis, makeGame, parsePgn, play, splitPgn, START, terminal } from '../src/core/game';
import { exchange, hangingPieces, inCheck, material, parseBoard, sqIndex } from '../src/core/board';
import { backRankWeak, positionAlerts, lineTactics, mateThreat, motifsOf } from '../src/core/tactics';
import { winPct, formatScore } from '../src/core/score';
import { moveAccuracy } from '../src/core/accuracy';
import { sacrificeValue } from '../src/core/classify';
import { bookMoves, identifyOpening, loadBook } from '../src/core/openings';
import { analyzePosition, outposts, pawnStructure, fileControl, quietIdeas } from '../src/core/positional';
import { LineCollector, parseInfo } from '../src/engine/uci';
import { SAMPLES } from '../src/data/samples';

const game = (moves: string) => parsePgn(moves);
const kinds = (fen: string, uci: string) => motifsOf(play(fen, uci)!).map((m) => m.kind);

beforeAll(loadBook);

describe('rules', () => {
  it('castles both sides', () => {
    const f = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
    expect(play(f, 'e1g1')!.san).toBe('O-O');
    expect(play(f, 'e1c1')!.san).toBe('O-O-O');
    expect(play('r3k2r/8/8/8/8/5r2/8/R3K2R w KQkq - 0 1', 'e1g1')).toBeNull(); // through check
  });
  it('captures en passant only right away', () => {
    const f = '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2';
    expect(play(f, 'e5d6')!.after.split(' ')[0]).toBe('4k3/8/3P4/8/8/8/8/4K3');
    expect(play(f.replace('d6', '-'), 'e5d6')).toBeNull();
  });
  it('promotes to every piece', () => {
    for (const p of 'qrbn') expect(play('7k/P7/8/8/8/8/8/K7 w - - 0 1', `a7a8${p}`)!.san).toMatch(new RegExp(`a8=${p.toUpperCase()}`));
    expect(play('7k/P7/8/8/8/8/8/K7 w - - 0 1', 'a7a8')).toBeNull();
  });
  it('matches known perft counts', () => {
    const perft = (g: Chess, d: number): number => {
      if (!d) return 1;
      let n = 0;
      for (const m of g.moves()) { g.move(m); n += perft(g, d - 1); g.undo(); }
      return n;
    };
    expect(perft(new Chess(), 3)).toBe(8902);
    expect(perft(new Chess('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1'), 2)).toBe(2039);
    expect(perft(new Chess('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1'), 3)).toBe(2812);
  });
  it('recognizes how games end', () => {
    expect(endState(game('1. f3 e5 2. g4 Qh4#')).text).toBe('Black won by checkmate');
    expect(terminal('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')).toBe('draw');
    expect(terminal('7k/8/6K1/8/8/8/8/8 b - - 0 1')).toBe('draw');
    expect(endState(game('1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8')).text).toMatch(/threefold/);
    expect(endState(makeGame('7k/8/6K1/8/8/8/8/5Q2 w - - 0 1', [play('7k/8/6K1/8/8/8/8/5Q2 w - - 0 1', 'f1f7')!])).text).toMatch(/stalemate/);
  });
  it('gives destinations for the board', () => {
    expect(legalDests(START).size).toBe(10);
    expect(legalUcis(START)).toHaveLength(20);
  });
});

describe('import', () => {
  it('reads comments, NAGs, variations, clocks and CRLF', () => {
    const g = game('[White "A"]\r\n[Black "B"]\r\n[Result "1-0"]\r\n\r\n1. e4 {[%clk 0:03:00]} e5 $1 (1... c5 2. Nf3 (2. c3 d5) d6) 2. Nf3 ; line comment\r\nNc6 3. Bb5 1-0');
    expect(g.plies.map((p) => p.san)).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5']);
    expect(g.headers.White).toBe('A');
  });
  it('accepts bare move text and sloppy notation', () => {
    expect(game('e4 e5 Nf3 Nc6').plies).toHaveLength(4);
    expect(game('1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.0-0').plies).toHaveLength(7);
  });
  it('splits files with several games', () => {
    const all = SAMPLES.map((s) => s.pgn).join('\n\n');
    expect(splitPgn(all)).toHaveLength(3);
    expect(splitPgn(all).map((p) => game(p).plies.length)).toEqual([33, 82, 45]);
    expect(splitPgn('1. e4 { a comment\n[Fake "tag"]\nends } e5')).toHaveLength(1);
  });
  it('starts from a FEN tag', () => {
    const g = game('[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/4P3/4K3 b - - 0 10"]\n\n10... Kd7 11. e4 *');
    expect(g.plies.map((p) => p.san)).toEqual(['Kd7', 'e4']);
  });
  it('explains bad input', () => {
    expect(() => game('')).toThrow(/no PGN/);
    expect(() => game('hello there')).toThrow();
    expect(() => game('1. e4 e5 2. Ke3')).toThrow(/Ke3/);
    expect(() => game('[Variant "Atomic"]\n\n1. e4 *')).toThrow(/Atomic/);
    expect(() => checkFen('not a fen')).toThrow(/not valid/);
    expect(() => checkFen('8/8/8/8/8/8/8/4K3 w - - 0 1')).toThrow(/not valid/);
    expect(() => checkFen('4k3/4R3/8/8/8/8/8/4K3 w - - 0 1')).toThrow(/still in check/);
    expect(checkFen('4k3/8/8/8/8/8/4P3/4K3 w')).toBe('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1');
  });
});

describe('exchanges and tactics', () => {
  it('counts exchanges', () => {
    expect(exchange(parseBoard('4k3/8/2p5/3n4/8/8/8/3RK3 w - - 0 1'), sqIndex('d5'), 'w')).toBe(0); // rook for knight: declined
    expect(exchange(parseBoard('4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1'), sqIndex('d5'), 'w')).toBe(3);
    // The defender on e6 is pinned, so the pawn on d5 is really free.
    expect(exchange(parseBoard('4k3/8/4b3/3p4/8/8/8/3QR1K1 w - - 0 1'), sqIndex('d5'), 'w')).toBe(1);
  });
  it('finds hanging pieces', () => expect(hangingPieces(parseBoard('4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1'), 'b')).toEqual([{ sq: 35, loss: 3 }]));
  it('fork', () => expect(kinds('r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1', 'b5c7')).toContain('fork'));
  it('no fork if the piece just gets taken', () => expect(kinds('r2qk3/8/8/1N6/8/8/8/4K3 w - - 0 1', 'b5c7')).not.toContain('fork'));
  it('pin', () => expect(kinds('4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1', 'f1b5')).toContain('pin'));
  it('skewer', () => expect(kinds('4q3/8/8/4k3/8/8/8/R5K1 w - - 0 1', 'a1e1')).toContain('skewer'));
  it('discovered check and attack', () => {
    expect(kinds('4k3/8/8/8/4N3/8/8/4R1K1 w - - 0 1', 'e4c5')).toContain('discovered-check');
    expect(kinds('4q1k1/8/8/8/4N3/8/8/4R1K1 w - - 0 1', 'e4c5')).toContain('discovered-attack');
  });
  it('double check', () => expect(kinds('4k3/8/8/8/4N3/8/8/4R1K1 w - - 0 1', 'e4f6')).toContain('double-check'));
  it('mate threat', () => {
    expect(mateThreat('6k1/5ppp/8/8/8/8/5PPP/R5K1 b - - 0 1', 'w')).toBe('Ra8#');
    expect(kinds('6k1/5ppp/8/8/8/8/5PPP/R4K2 w - - 0 1', 'a1a8')).toEqual(['mate']);
  });
  it('back rank', () => {
    expect(backRankWeak(parseBoard('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1'), 'b')).toBe(true);
    expect(backRankWeak(parseBoard('6k1/5pp1/7p/8/8/8/8/R5K1 w - - 0 1'), 'b')).toBe(false);
  });
  it('lists absolute pins', () => expect(lineTactics(parseBoard('4k3/8/2n5/1B6/8/8/8/4K3 b - - 0 1'), 'w')[0]).toMatchObject({ kind: 'pin', absolute: true }));
  it('tells a sacrifice from a trade', () => {
    expect(sacrificeValue(play('r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 0 1', 'c4f7')!)).toBe(2);
    expect(sacrificeValue(play('4k3/8/2p5/3n4/8/2N5/8/4K3 w - - 0 1', 'c3d5')!)).toBe(0);
  });
});

describe('positional', () => {
  it('pawns', () => {
    const p = pawnStructure(parseBoard('4k3/5p2/8/3P4/8/P7/P7/4K3 w - - 0 1'), 'w');
    expect(p.doubled).toEqual([0]);
    expect(p.isolated).toHaveLength(3);
    expect(p.passed).toContain(sqIndex('d5'));
  });
  it('outposts', () => {
    expect(outposts(parseBoard('4k3/ppp5/8/3N4/4P3/8/8/4K3 w - - 0 1'), 'w')).toEqual([]);
    expect(outposts(parseBoard('4k3/pp6/8/3N4/4P3/8/8/4K3 w - - 0 1'), 'w')).toEqual([35]);
  });
  it('open files', () => expect(fileControl(parseBoard('4k3/ppp2ppp/8/8/8/8/PPP2PPP/4K3 w - - 0 1')).open).toEqual([3, 4]));
});

describe('scores', () => {
  it('win chance is symmetric and capped', () => {
    expect(winPct({ k: 'cp', v: 0 })).toBe(50);
    expect(winPct({ k: 'cp', v: 150 }) + winPct({ k: 'cp', v: -150 })).toBeCloseTo(100);
    expect(winPct({ k: 'cp', v: 3000 })).toBe(winPct({ k: 'cp', v: 1000 }));
    expect(winPct({ k: 'mate', v: -3 })).toBe(0);
  });
  it('accuracy curve', () => {
    expect(moveAccuracy(0)).toBeCloseTo(100, 1);
    expect(moveAccuracy(20)).toBeLessThan(45);
    expect(moveAccuracy(100)).toBe(0);
  });
  it('formats', () => expect([formatScore({ k: 'cp', v: -120 }), formatScore({ k: 'mate', v: -2 })]).toEqual(['-1.20', '-M2']));
});

describe('uci', () => {
  it('flips Black scores and skips bounds', () => {
    expect(parseInfo('info depth 10 seldepth 12 multipv 2 score cp 35 nodes 1 nps 5 time 1 pv e7e5 g1f3', false))
      .toMatchObject({ depth: 10, multipv: 2, score: { k: 'cp', v: -35 }, pv: ['e7e5', 'g1f3'] });
    expect(parseInfo('info depth 10 multipv 1 score cp 35 lowerbound nodes 1 pv e7e5', false)).toBeNull();
  });
  it('only reports complete depths', () => {
    const c = new LineCollector(2);
    const mk = (depth: number, multipv: number, v: number) => ({ depth, multipv, score: { k: 'cp', v } as const, pv: ['e2e4'], nps: 0 });
    expect(c.add(mk(1, 1, 10))).toBe(false);
    expect(c.add(mk(1, 2, 5))).toBe(true);
    c.add(mk(2, 1, 99));
    expect(c.result()).toMatchObject({ depth: 1, score: { v: 10 } });
  });
});

describe('openings', () => {
  it('names openings and finds the first new move', () => {
    expect(identifyOpening(game('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6'))).toMatchObject({ eco: 'C70', bookPlies: 6 });
    const o = identifyOpening(game('1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. Rg1 h5'))!;
    expect(o.name).toMatch(/Najdorf/);
  });
  it('recognizes transpositions', () => {
    const a = identifyOpening(game('1. d4 d5 2. c4 e6 3. Nc3 Nf6'))!, b = identifyOpening(game('1. c4 Nf6 2. Nc3 e6 3. d4 d5'))!;
    expect(a.eco).toBe(b.eco);
  });
  it('lists continuations', () => {
    const m = bookMoves(START, (u) => play(START, u)?.after ?? null);
    expect(m.length).toBe(20);
    expect(m[0].san).toBe('e4');
  });
});

describe('random games', () => {
  it('detectors never crash and agree with chess.js about checks', () => {
    let seed = 7;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
    let promotions = 0, enPassant = 0;
    for (let k = 0; k < 25; k++) {
      const g = new Chess();
      while (!g.isGameOver() && g.history().length < 160) {
        const ms = g.moves();
        const m = g.move(ms[rnd(ms.length)]);
        if (m.promotion) promotions++;
        if (m.isEnPassant()) enPassant++;
        const p = play(m.before, m.lan)!;
        expect(p.after).toBe(m.after);
        expect(inCheck(parseBoard(m.after), g.turn())).toBe(g.isCheck());
        motifsOf(p); positionAlerts(p.after); quietIdeas(p.before, p.after, p.color, p.uci, p.san);
        for (const f of analyzePosition(p.after)) expect(Number.isFinite(f.white + f.black)).toBe(true);
        expect(material(parseBoard(p.after), 'w')).toBeGreaterThanOrEqual(0);
      }
      if (g.history().length) expect(parsePgn(g.pgn()).plies).toHaveLength(g.history().length);
    }
    expect(promotions + enPassant).toBeGreaterThan(3);
  });
});
