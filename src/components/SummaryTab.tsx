import { useState } from 'react';
import { ChevronDown, Download, Play, RotateCcw, Square, Upload } from 'lucide-react';
import { useApp } from '../store/useApp';
import { CLASSES, type MoveClass, type SideSummary } from '../core/types';
import { endState, moveNumber } from '../core/game';
import { CLASS_LABEL } from '../core/explain';
import { openingName } from '../core/openings';
import { ClassBadge, Empty } from './ui';
import { EvalGraph } from './EvalGraph';

export function AnalyzeControls() {
  const { status, analyze, stop, partial, game, settings, review, error } = useApp();
  const total = game.plies.length + 1;
  const done = partial.filter(Boolean).length;
  if (!game.plies.length) return null;
  if (status === 'running') {
    return (
      <div className="rounded-lg bg-raised p-3" data-testid="progress">
        <div className="mb-2 flex items-center justify-between text-sm">
          <span>{done >= total ? 'Double-checking critical positions' : `Analyzing position ${Math.min(done + 1, total)} of ${total}`}</span>
          <button className="btn bg-panel px-2.5 py-1.5" onClick={stop}><Square size={13} /> Stop</button>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-bg"><div className="h-full bg-accent transition-[width] duration-300" style={{ width: `${(done / total) * 100}%` }} /></div>
      </div>
    );
  }
  const stale = review && (review.depth !== settings.depth || review.multiPv !== settings.multiPv);
  if (review && !stale && status !== 'error') return null;
  return (
    <div className="space-y-2">
      {status === 'error' && <p role="alert" className="rounded-md bg-blunder/15 px-3 py-2 text-sm">The engine stopped: {error} Try again, or use fewer engines in Settings.</p>}
      {status === 'stopped' && <p className="text-sm text-dim">Stopped after {done} of {total} positions. Finished positions are kept.</p>}
      {(!review || stale) && (
        <button className="btn-primary w-full py-2.5" onClick={() => void analyze()}>
          {stale || status === 'stopped' ? <RotateCcw size={16} /> : <Play size={16} />}
          {stale ? `Analyze again at depth ${settings.depth}` : status === 'stopped' ? 'Resume analysis' : 'Analyze game'}
        </button>
      )}
    </div>
  );
}

function Accuracy({ name, side, light }: { name: string; side: SideSummary; light: boolean }) {
  return (
    <div className={`rounded-lg p-3 text-center ${light ? 'bg-[#e9ebe5] text-[#1b1d1a]' : 'bg-[#0f110f] ring-1 ring-inset ring-line'}`}>
      <div className="truncate text-xs font-medium opacity-75">{name}</div>
      <div className="text-3xl font-bold">{side.accuracy === null ? '–' : side.accuracy.toFixed(1)}</div>
    </div>
  );
}

export function SummaryTab() {
  const { game, review, set, go } = useApp();
  const [explain, setExplain] = useState(false);
  if (!game.plies.length) {
    return (
      <Empty>
        <p className="mb-4 text-base font-semibold text-ink">Review a game</p>
        <p className="mx-auto mb-5 max-w-xs">Import a PGN, or make the moves on the board. Stockfish runs in your browser, so games never leave this device.</p>
        <button className="btn-primary" onClick={() => set({ dialog: 'import' })}><Upload size={16} /> Import a game</button>
      </Empty>
    );
  }
  const end = endState(game);
  const white = game.headers.White ?? 'White', black = game.headers.Black ?? 'Black';
  const opening = review?.opening ?? [...game.plies].reverse().map((p) => openingName(p.after)).find(Boolean) ?? null;
  const jump = (cls: MoveClass, color: 'w' | 'b') => {
    const at = useApp.getState().ply;
    const hits = game.plies.map((p, i) => (p.color === color && review!.moves[i].cls === cls ? i + 1 : 0)).filter(Boolean);
    if (hits.length) { go(hits.find((h) => h > at) ?? hits[0]); }
  };
  const pct = (x: number | null) => (x === null ? '–' : x.toFixed(0));
  const deviation = review?.opening && review.opening.bookPlies < game.plies.length ? game.plies[review.opening.bookPlies] : null;
  return (
    <div className="space-y-5 p-4">
      <AnalyzeControls />
      <EvalGraph />
      <dl className="space-y-1.5 text-sm">
        <div className="flex gap-3"><dt className="w-20 shrink-0 text-dim">Result</dt><dd><b className="font-semibold">{end.result === '*' ? 'Unfinished' : end.result.replaceAll('1/2', '½')}</b>{end.over && <span className="text-dim"> {end.text}</span>}</dd></div>
        <div className="flex gap-3"><dt className="w-20 shrink-0 text-dim">Opening</dt><dd data-testid="opening">{opening ? <><b className="font-semibold">{opening.eco}</b> {opening.name}</> : 'Not in the opening book'}{deviation && <span className="text-dim">. Left theory with {moveNumber(deviation)} {deviation.san}</span>}</dd></div>
        <div className="flex gap-3"><dt className="w-20 shrink-0 text-dim">Moves</dt><dd>{review ? `${review.moves.length} analyzed (${review.white.moves} White, ${review.black.moves} Black) at depth ${review.depth}` : Math.ceil(game.plies.length / 2)}</dd></div>
      </dl>
      {review && (
        <>
          <div>
            <div className="grid grid-cols-2 gap-2" data-testid="accuracy">
              <Accuracy name={white} side={review.white} light />
              <Accuracy name={black} side={review.black} light={false} />
            </div>
            <button className="mt-2 inline-flex items-center gap-1 text-xs text-dim hover:text-ink" aria-expanded={explain} onClick={() => setExplain(!explain)}>
              How accuracy is calculated <ChevronDown size={13} className={`transition-transform ${explain ? 'rotate-180' : ''}`} />
            </button>
            {explain && (
              <div className="mt-2 space-y-2 rounded-md bg-raised p-3 text-sm leading-relaxed text-dim">
                <p><b className="text-ink">1. Score to win chance.</b> Each engine score becomes a winning percentage: 100 / (1 + e<sup>−0.00368 × centipawns</sup>). A pawn matters a lot in an even game and hardly at all when a queen up.</p>
                <p><b className="text-ink">2. What the move gave away.</b> Win chance after the best move minus win chance after the played move. Nothing lost scores 100, 5 points lost about 80, 10 about 64, 20 about 40.</p>
                <p><b className="text-ink">3. One number per player.</b> The average of two means: one that gives tense positions more weight than quiet ones, and a harmonic mean that stops a few blunders from being hidden by many easy moves.</p>
                <p>The same game at the same depth always gives the same score. The formula is the one Lichess publishes. Chess.com keeps its own private, so its numbers will differ somewhat.</p>
              </div>
            )}
          </div>
          <table className="w-full text-sm" data-testid="counts">
            <thead className="sr-only"><tr><th>White</th><th>Label</th><th>Black</th></tr></thead>
            <tbody>
              {CLASSES.map((c) => (
                <tr key={c}>
                  <td className="w-16 py-0.5 text-center"><Count n={review.white.counts[c]} onClick={() => jump(c, 'w')} label={`Next ${CLASS_LABEL[c]} by White`} /></td>
                  <td className="py-0.5"><span className="flex items-center justify-center gap-2"><ClassBadge cls={c} /><span className="w-20">{CLASS_LABEL[c]}</span></span></td>
                  <td className="w-16 py-0.5 text-center"><Count n={review.black.counts[c]} onClick={() => jump(c, 'b')} label={`Next ${CLASS_LABEL[c]} by Black`} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div>
            <h3 className="mb-2 text-sm font-semibold">Accuracy by phase</h3>
            <div className="space-y-2 text-sm">
              {(['opening', 'middlegame', 'endgame'] as const).map((ph) => {
                const w = review.white.phases[ph], b = review.black.phases[ph];
                if (w === null && b === null) return null;
                return (
                  <div key={ph} className="grid grid-cols-[2rem_1fr_6rem_1fr_2rem] items-center gap-2">
                    <span className="text-right font-semibold">{pct(w)}</span>
                    <span className="flex h-2 justify-end overflow-hidden rounded-full bg-raised"><span className="rounded-full bg-[#e9ebe5]" style={{ width: `${w ?? 0}%` }} /></span>
                    <span className="text-center text-dim capitalize">{ph}</span>
                    <span className="flex h-2 overflow-hidden rounded-full bg-raised"><span className="rounded-full bg-accent" style={{ width: `${b ?? 0}%` }} /></span>
                    <span className="font-semibold">{pct(b)}</span>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="flex gap-2">
            <button className="btn-primary flex-1" onClick={() => { go(1); set({ tab: 'moves' }); }}>Go through the moves</button>
            <button className="btn" onClick={() => set({ dialog: 'export' })}><Download size={16} /> Export</button>
          </div>
        </>
      )}
    </div>
  );
}

function Count({ n, onClick, label }: { n: number; onClick: () => void; label: string }) {
  return n ? <button className="w-full rounded px-2 py-0.5 font-semibold hover:bg-raised" onClick={onClick} aria-label={`${n}. ${label}`}>{n}</button> : <span className="text-dim/60">0</span>;
}
