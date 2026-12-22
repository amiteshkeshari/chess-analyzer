import type { Score } from '../core/types';
import { formatScore, winPct } from '../core/score';

export function EvalBar({ score, flipped }: { score: Score | null; flipped: boolean }) {
  const w = score ? winPct(score) : 50;
  const whiteAhead = w >= 50;
  const label = !score ? '' : score.k === 'cp' ? Math.abs(score.v / 100).toFixed(1) : formatScore(score).replace('-M', 'M');
  // The number sits at the leading side's end of the bar.
  const atBottom = whiteAhead !== flipped;
  return (
    <div
      role="img" aria-label={score ? `Evaluation ${formatScore(score)}` : 'No evaluation yet'} data-testid="evalbar"
      className="relative w-6 shrink-0 overflow-hidden rounded bg-[#0f110f] ring-1 ring-inset ring-line sm:w-8"
    >
      <div
        className="absolute inset-x-0 bg-[#e9ebe5] transition-[height] duration-500 ease-out"
        style={{ height: `${w}%`, [flipped ? 'top' : 'bottom']: 0 }}
      />
      <div className="absolute inset-x-0 top-1/2 h-px bg-accent" />
      <span className={`absolute inset-x-0 text-center text-[10px] font-bold sm:text-[11px] ${atBottom ? 'bottom-1' : 'top-1'} ${whiteAhead ? 'text-[#1b1d1a]' : 'text-[#e9ebe5]'}`}>{label}</span>
    </div>
  );
}
