import { useMemo, useRef, useState } from 'react';
import { useApp } from '../store/useApp';
import { formatScore, winPct } from '../core/score';
import { moveNumber } from '../core/game';
import { CLASS_LABEL } from '../core/explain';
import { CLASS_COLOR } from './ui';

const MARKED = ['brilliant', 'great', 'mistake', 'blunder'];

/** White's win chance through the game. Click or drag to jump to a move. */
export function EvalGraph() {
  const { partial, game, ply, review, go, linePos } = useApp();
  const box = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const n = game.plies.length;
  const pts = useMemo(() => {
    const out: [number, number][] = [];
    for (let i = 0; i <= n; i++) if (partial[i]) out.push([(i / Math.max(1, n)) * 100, 100 - winPct(partial[i]!.score)]);
    return out;
  }, [partial, n]);
  if (!n || pts.length < 2) return null;
  const at = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return Math.max(0, Math.min(n, Math.round(((e.clientX - r.left) / r.width) * n)));
  };
  const path = pts.map(([x, y]) => `${x},${y}`).join(' L');
  const h = hover !== null && partial[hover] ? hover : null;
  return (
    <div>
      <div
        ref={box} data-testid="graph" className="relative h-24 cursor-pointer touch-none overflow-hidden rounded-md bg-[#0f110f]"
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); go(at(e)); }}
        onPointerMove={(e) => { const i = at(e); setHover(i); if (e.buttons) go(i); }}
        onPointerLeave={() => setHover(null)}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden="true">
          <path d={`M${pts[0][0]},100 L${path} L${pts.at(-1)![0]},100 Z`} fill="#dfe2da" />
          <line x1="0" x2="100" y1="50" y2="50" stroke="#86b84f" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        </svg>
        {!linePos && <div className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-accent" style={{ left: `${(ply / n) * 100}%` }} />}
        {review?.moves.map((m, i) => MARKED.includes(m.cls) && (
          <span
            key={i} className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-1 ring-[#181a18]"
            style={{ left: `${((i + 1) / n) * 100}%`, top: `${Math.max(5, Math.min(95, 100 - winPct(partial[i + 1]!.score)))}%`, background: CLASS_COLOR[m.cls] }}
          />
        ))}
      </div>
      <p className="mt-1.5 h-4 text-xs text-dim">
        {h !== null
          ? h === 0 ? 'Start' : `${moveNumber(game.plies[h - 1])} ${game.plies[h - 1].san}  ${formatScore(partial[h]!.score)}${review ? `  ${CLASS_LABEL[review.moves[h - 1].cls]}` : ''}`
          : "White's winning chances, move by move"}
      </p>
    </div>
  );
}
