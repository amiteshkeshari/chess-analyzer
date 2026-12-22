# Chess Game Analyzer

Two parts: **Analyze** reviews your games, **Tactics** trains you with rated puzzles.

Import a game and get a full review: accuracy, move labels, best moves, explanations, opening and puzzles. Stockfish 19 (WebAssembly) runs in Web Workers in your browser. Every evaluation comes from it; nothing is simulated.

## Run it

Needs Node.js 20.19+ or 22.12+.

```bash
npm install
npm run dev        # development, http://localhost:5173
```

Production build served by Express:

```bash
npm run build
npm start          # http://localhost:4173
```

Tests:

```bash
npm test           # rules, tactics, accuracy, and real Stockfish analysis (about 2 minutes)
npm run test:e2e   # drives the built app in Chrome (run the build first)
```

## Architecture

```
PGN / FEN / board moves
        |
   core/game.ts          chess.js: legality, SAN, FEN, PGN
        |
   engine/analyzeGame    spreads positions over a pool of Stockfish workers
        |                (fresh hash per position, fixed depth, second look on contradictions)
   core/review.ts        labels + accuracy + opening, a pure function of engine output
        |
   store/useApp.ts       app state, cache in localStorage
        |
   components/           board, evaluation bar, tabs, dialogs
```

| Path | What it does |
| --- | --- |
| `src/core/classify.ts` | Move labels |
| `src/core/accuracy.ts` | Accuracy per move, game and phase |
| `src/core/tactics.ts` | Forks, pins, skewers, discovered and double attacks, hanging pieces, back rank, mate threats |
| `src/core/positional.ts` | Activity, king safety, pawns, center, space, weak squares, files, outposts, coordination |
| `src/core/explain.ts` | Plain-language explanations |
| `src/core/openings.ts` | ECO names, theory deviations, explorer |
| `src/core/puzzles.ts` | Puzzles from missed moves |
| `src/core/exportPgn.ts`, `exportPdf.ts` | Exports |
| `src/engine/` | UCI parser, Stockfish wrapper, worker pool |
| `src/store/`, `src/components/` | State and interface |
| `server/index.mjs` | Serves the build. No other backend is needed |
| `scripts/` | Copies the engine, builds the opening book |

Stack: React, TypeScript, Tailwind CSS, Zustand, Chessground (board), chess.js (rules), Stockfish.js, jsPDF, Vite, Vitest, Express.

## Move labels

Labels use win chance (0-100), not raw centipawns, so losing a pawn counts for more in an even game than in a won one.

| Label | Rule |
| --- | --- |
| Brilliant | A real sacrifice (the opponent can win at least 2 points of material, and another move would have avoided it), at most 2 points of win chance lost, not worse afterwards, and not already winning without it |
| Great | The engine's first choice, and the next best move is at least 10 points worse. Recaptures, free pieces, near-forced moves and mate in one do not count |
| Best | The engine's first choice, an equal evaluation, or the only legal move |
| Excellent / Good | Less than 2 / less than 5 points lost |
| Book | Still in the opening book, and less than 10 points lost |
| Inaccuracy / Mistake / Blunder | 5-10 / 10-20 / 20 or more points lost. Letting a mate in 5 or fewer go is at least an inaccuracy |

A fixed-depth search can overlook a queen sacrifice. When two neighbouring searches contradict each other, the position is searched again 4 and then 6 plies deeper before anything is labelled.

## Accuracy

1. Win chance = `100 / (1 + e^(-0.00368208 * centipawns))`, capped at 10 pawns. Mate is 100 or 0.
2. Loss = win chance after the best move minus win chance after the played move.
3. Move accuracy = `103.1668 * e^(-0.04354 * loss) - 3.1669`, limited to 0-100.
4. Game accuracy = average of a volatility-weighted mean and a harmonic mean.

These are the formulas Lichess publishes. Same game, depth and lines always give the same result.

## Tactics trainer

- 479,932 puzzles from real Lichess games, rated about 400 to 3000, stored in `public/puzzles` and loaded 1,000 at a time. They work offline and do not repeat until used up.
- You start at 800. Solving a puzzle raises your rating (Elo formula) and brings harder ones; a wrong move, hint or shown solution lowers it. Only the first try counts.
- Normal difficulty aims 60 points below your rating, Easier 250 below, Harder 150 above.
- Any checkmate is accepted as a solution. Otherwise the move must match the puzzle's.
- Missed puzzles wait under "Retry misses" until you solve them cleanly. Retries do not change your rating.

The set was filtered for quality: popularity 80+, at least 200 plays, settled rating. For millions more, rebuild it from the whole Lichess database (a download of about 300 MB, Node 22.15+):

```bash
npm run puzzles:full
```

Code: `src/core/tactics-trainer.ts` (rules), `src/store/useTactics.ts` (state), `src/components/TacticsView.tsx` (interface), `scripts/build-puzzles.mjs` (data).

## Limits

- **Chess.com's formulas are private.** Labels and accuracy follow the same ideas but will not match its numbers exactly.
- **Opening explorer has no win rates.** Those need an online games database. The built-in book has 3,865 named lines (8,000 positions) and works offline.
- **Lite engine.** The full Stockfish network is a 99 MB download. The 2 MB version used here is still far stronger than any human.
- **Explanations are rule-based.** Evaluations are the engine's; the reasons given for a quiet move are a best guess from board features.
- **Standard chess only.** Chess960 and other variants are rejected with a message.

## Licenses

Stockfish and Chessground are GPL-3.0, so if you distribute this app it must be under the GPL too. Puzzles: Lichess puzzle database (CC0), taken from the prebuilt selection in github.com/rishidatta-398/Chess-Puzzles. Opening names: lichess-org/chess-openings (CC0). To refresh them, replace the files in `data/openings` and run `npm run build:openings`.
