import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import type { MoveClass, Score } from '../core/types';
import { CLASS_LABEL, CLASS_SYMBOL } from '../core/explain';
import { formatScore, winPct } from '../core/score';

export const CLASS_COLOR: Record<MoveClass, string> = {
  brilliant: '#2cc4b0', great: '#6ea3d8', best: '#86b84f', excellent: '#a5c25e', good: '#a3b39b',
  book: '#cfa27a', inaccuracy: '#f0c43c', mistake: '#f0954a', blunder: '#ea5545',
};

export function ClassBadge({ cls, size = 18 }: { cls: MoveClass; size?: number }) {
  const s = CLASS_SYMBOL[cls];
  return (
    <span
      role="img" aria-label={CLASS_LABEL[cls]} title={CLASS_LABEL[cls]}
      className="inline-grid shrink-0 place-items-center rounded-full font-extrabold leading-none text-accent-ink"
      style={{ background: CLASS_COLOR[cls], width: size, height: size, fontSize: size * (s.length > 1 ? 0.56 : 0.64), letterSpacing: s.length > 1 ? '-0.04em' : 0 }}
    >{s}</span>
  );
}

/** White-on-light / black-on-dark score chip, coloured by who is ahead. */
export function EvalChip({ score, className = '' }: { score: Score; className?: string }) {
  const white = winPct(score) >= 50;
  return (
    <span className={`inline-block min-w-13 rounded px-1.5 py-0.5 text-center text-xs font-semibold ${white ? 'bg-[#e9ebe5] text-[#1b1d1a]' : 'bg-[#0f110f] text-[#e9ebe5] ring-1 ring-inset ring-line'} ${className}`}>
      {formatScore(score)}
    </span>
  );
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref} aria-label={title}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onMouseDown={(e) => { if (e.target === ref.current) onClose(); }}
      className={`m-auto w-[calc(100vw-2rem)] ${wide ? 'max-w-2xl' : 'max-w-md'} max-h-[90dvh] overflow-hidden rounded-xl bg-panel text-ink shadow-2xl backdrop:bg-black/65`}
    >
      <div className="flex max-h-[90dvh] flex-col">
        <header className="flex items-center justify-between px-5 pt-4 pb-3">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button className="rounded-md p-1.5 text-dim hover:bg-raised hover:text-ink" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </header>
        <div className="scroll overflow-y-auto px-5 pb-5">{children}</div>
      </div>
    </dialog>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="px-6 py-12 text-center text-sm leading-relaxed text-dim">{children}</div>;
}
