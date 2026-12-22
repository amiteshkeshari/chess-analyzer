import { useMemo } from 'react';
import { Check, Lightbulb } from 'lucide-react';
import { useApp } from '../store/useApp';
import { extractPuzzles } from '../core/puzzles';
import { formatLine, lineToPlies, moveNumber } from '../core/game';
import { Empty } from './ui';

export function PuzzlesTab() {
  const { game, review, puzzle, solved, startPuzzle, patchPuzzle, go, set } = useApp();
  const list = useMemo(() => (review ? extractPuzzles(game, review) : []), [game, review]);
  if (!review) return <Empty>Analyze a game first. Every position where a player missed one clearly best move becomes a puzzle.</Empty>;
  if (!list.length) return <Empty>No puzzles in this game: nobody missed a single clearly best move.</Empty>;
  const cur = puzzle?.puzzle;
  const nextOne = cur ? list[(list.findIndex((p) => p.id === cur.id) + 1) % list.length] : null;
  return (
    <div className="space-y-4 p-4" data-testid="puzzles">
      {puzzle && cur && (
        <div className="rounded-lg bg-raised p-4">
          <p className="font-semibold">{cur.color === 'w' ? 'White' : 'Black'} to move. Find the best move.</p>
          <div aria-live="polite" className="mt-1 min-h-5 text-sm">
            {puzzle.state === 'solving' && <p className="text-dim">In the game, {cur.played} was played here.</p>}
            {puzzle.state === 'wrong' && <p className="text-mistake">Not the best move. Try again.</p>}
            {(puzzle.state === 'solved' || puzzle.state === 'shown') && (
              <p><span className={puzzle.state === 'solved' ? 'text-accent' : ''}>{puzzle.state === 'solved' ? 'Correct. ' : 'Solution: '}</span>{formatLine(lineToPlies(cur.fen, cur.solution, 7))}</p>
            )}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {puzzle.state === 'solving' || puzzle.state === 'wrong' ? (
              <>
                <button className="btn bg-panel" onClick={() => patchPuzzle({ hint: true })} disabled={puzzle.hint}><Lightbulb size={15} /> Hint</button>
                <button className="btn bg-panel" onClick={() => patchPuzzle({ state: 'shown' })}>Show solution</button>
              </>
            ) : list.length > 1 && <button className="btn-primary" onClick={() => startPuzzle(nextOne)}>Next puzzle</button>}
            <button className="btn bg-panel" onClick={() => { go(cur.ply + 1); set({ tab: 'moves' }); }}>See it in the game</button>
          </div>
        </div>
      )}
      <ul className="space-y-1">
        {list.map((p, i) => (
          <li key={p.id}>
            <button className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm hover:bg-raised ${cur?.id === p.id ? 'bg-raised' : ''}`} onClick={() => startPuzzle(p)}>
              <span className="w-5 text-dim">{i + 1}</span>
              <span className={`size-3 rounded-sm ring-1 ring-line ${p.color === 'w' ? 'bg-[#e9ebe5]' : 'bg-[#0f110f]'}`} />
              <span className="flex-1 font-medium">{solved.includes(p.id) || cur?.id === p.id && (puzzle!.state === 'shown') ? p.theme : `${p.color === 'w' ? 'White' : 'Black'} to move`}</span>
              <span className="text-dim">Move {moveNumber(game.plies[p.ply]).replace(/[.…]/g, '')}</span>
              {solved.includes(p.id) && <Check size={16} className="text-accent" aria-label="Solved" />}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
