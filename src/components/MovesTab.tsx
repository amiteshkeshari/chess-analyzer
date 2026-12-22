import { Fragment, useEffect, useMemo, useRef } from 'react';
import { ArrowRight, Loader2, Search } from 'lucide-react';
import { currentFen, useApp } from '../store/useApp';
import type { Shown } from '../store/useLive';
import type { Score } from '../core/types';
import { lineToPlies, moveNumber } from '../core/game';
import { CLASS_LABEL, evalSwing, explainMove } from '../core/explain';
import { formatScore } from '../core/score';
import { MOTIF_LABEL } from '../core/tactics';
import { CLASS_COLOR, ClassBadge, Empty, EvalChip } from './ui';
import { AnalyzeControls } from './SummaryTab';

/** Clickable engine line; every move can be opened on the board. */
function Line({ fen, pv, base, prefix = [] }: { fen: string; pv: string[]; base: number; prefix?: ReturnType<typeof lineToPlies> }) {
  const playLine = useApp((s) => s.playLine);
  const plies = useMemo(() => lineToPlies(fen, pv, 10), [fen, pv]);
  return (
    <span className="leading-relaxed">
      {plies.map((p, i) => (
        <Fragment key={i}>
          {(p.color === 'w' || i === 0) && <span className="text-dim">{moveNumber(p)} </span>}
          <button className={`rounded px-0.5 hover:bg-line ${i === 0 ? 'font-semibold' : ''}`} onClick={() => playLine(base, [...prefix, ...plies], prefix.length + i + 1)}>{p.san}</button>{' '}
        </Fragment>
      ))}
    </span>
  );
}

function Coach() {
  const { game, ply, review, playLine } = useApp();
  const e = useMemo(() => (review && ply > 0 ? explainMove(game, review, ply - 1) : null), [game, review, ply]);
  if (!review || !e) return null;
  const i = ply - 1;
  const p = game.plies[i], r = review.moves[i];
  const before = review.positions[i], after = review.positions[i + 1];
  const swing = evalSwing(review, i, p.color);
  const best = before.lines[0];
  const tags = [...new Set(e.motifs.map((m) => MOTIF_LABEL[m.kind]))];
  return (
    <div className="border-b border-line p-4" data-testid="coach">
      <div className="flex items-start gap-3">
        <ClassBadge cls={r.cls} size={28} />
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-snug">{e.headline}</p>
          <p className="mt-0.5 text-xs text-dim">
            {formatScore(before.score)} <ArrowRight size={11} className="inline" /> {formatScore(after.score)}
            {swing !== null && Math.abs(swing) >= 0.1 && !r.isBest && ` (${swing > 0 ? '+' : ''}${swing.toFixed(1)} for ${p.color === 'w' ? 'White' : 'Black'})`}
            {', accuracy '}{r.accuracy.toFixed(0)}
          </p>
        </div>
      </div>
      <div className="mt-3 space-y-1.5 text-sm leading-relaxed">
        {e.why.map((t, k) => <p key={k}>{t}</p>)}
        {e.missed.map((t, k) => <p key={`m${k}`}>{t}</p>)}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-dim">Why this label: {r.reason}{tags.length > 0 && ` Themes: ${tags.join(', ').toLowerCase()}.`}</p>
      {!r.isBest && best && (
        <div className="mt-3 space-y-2 text-sm">
          <div className="grid grid-cols-[4.5rem_auto_1fr] items-baseline gap-x-2 gap-y-1.5">
            <span className="text-dim">{r.loss > 0 ? 'Best' : 'Engine'}</span><EvalChip score={before.score} /><Line fen={p.before} pv={best.pv} base={i} />
            <span className="text-dim">Played</span><EvalChip score={after.score} /><Line fen={p.before} pv={[p.uci, ...(after.lines[0]?.pv ?? [])]} base={i} />
          </div>
          {before.lines.slice(1).some((l) => l.pv[0] !== p.uci) && (
            <p className="text-dim">Also possible: {before.lines.slice(1).filter((l) => l.pv[0] !== p.uci).map((l, k) => {
              const m = lineToPlies(p.before, l.pv, 1);
              return m[0] && <Fragment key={k}>{k > 0 && ', '}<button className="font-semibold text-ink hover:underline" onClick={() => playLine(i, m, 1)}>{m[0].san}</button> ({formatScore(l.score)})</Fragment>;
            })}</p>
          )}
          <button className="btn px-2.5 py-1.5" onClick={() => playLine(i, lineToPlies(p.before, best.pv, 10), 1)}>Show {e.bestSan} on the board</button>
        </div>
      )}
    </div>
  );
}

export function EngineLines({ shown, deeper, onDeeper }: { shown: Shown; deeper: number; onDeeper: () => void }) {
  const s = useApp();
  const fen = currentFen(s);
  const a = shown.analysis;
  const prefix = s.line.slice(0, s.linePos);
  return (
    <div className="border-b border-line p-4" data-testid="engine">
      <div className="mb-2 flex items-center gap-2 text-sm">
        <h3 className="font-semibold">Stockfish</h3>
        <span className="text-xs text-dim">{a ? (a.lines.length ? `depth ${a.depth}` : 'game over') : ''}</span>
        {shown.thinking && <Loader2 size={13} className="animate-spin text-dim" aria-label="Thinking" />}
        <button className="ml-auto inline-flex items-center gap-1.5 text-xs text-dim hover:text-ink disabled:opacity-40" disabled={!s.settings.live || deeper >= 12 || s.status === 'running'} onClick={onDeeper}><Search size={12} /> Look deeper</button>
      </div>
      {shown.error && <p role="alert" className="text-sm text-blunder">Stockfish could not start: {shown.error}</p>}
      {!a && !shown.error && <p className="text-sm text-dim">{s.settings.live ? s.status === 'running' ? 'This position is in the queue.' : 'Calculating…' : 'Live analysis is off. Turn it on in Settings.'}</p>}
      {a && !a.lines.length && <p className="text-sm text-dim">{a.score.k === 'over' && a.score.winner ? 'Checkmate.' : 'Draw.'}</p>}
      <ol className="space-y-1.5 text-sm">
        {a?.lines.map((l, i) => (
          <li key={i} className="flex items-baseline gap-2"><EvalChip score={l.score} /><Line fen={fen} pv={l.pv} base={s.ply} prefix={prefix} /></li>
        ))}
      </ol>
    </div>
  );
}

const evalText = (s: Score | undefined) => (s ? formatScore(s) : '…');

function MoveList() {
  const { game, ply, line, review, partial, go } = useApp();
  const rows = useMemo(() => {
    const out: (number | null)[][] = [];
    game.plies.forEach((p, i) => {
      if (p.color === 'w') out.push([i, null]);
      else if (out.length && out[out.length - 1][1] === null) out[out.length - 1][1] = i;
      else out.push([null, i]);
    });
    return out;
  }, [game]);
  const active = useRef<HTMLButtonElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const a = active.current, w = wrap.current;
    if (!a || !w) return;
    const ar = a.getBoundingClientRect(), wr = w.getBoundingClientRect();
    if (ar.top < wr.top + 36 || ar.bottom > wr.bottom) w.scrollTop += ar.top - wr.top - wr.height / 2;
  }, [ply]);

  const cell = (i: number | null) => {
    if (i === null) return <span className="px-2 text-dim">…</span>;
    const on = ply === i + 1 && !line.length;
    const cls = review?.moves[i].cls;
    return (
      <button
        ref={on ? active : undefined} onClick={() => go(i + 1)} aria-current={on || undefined}
        className={`flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left font-semibold ${on ? 'bg-accent text-accent-ink' : 'hover:bg-raised'}`}
      >
        {cls && <ClassBadge cls={cls} size={16} />}
        {game.plies[i].san}
      </button>
    );
  };
  const label = (i: number | null) => (i === null || !review ? null
    : <span style={{ color: CLASS_COLOR[review.moves[i].cls] }}>{CLASS_LABEL[review.moves[i].cls]}</span>);
  return (
    <div ref={wrap} className="scroll max-h-[26rem] min-h-40 overflow-y-auto lg:max-h-none lg:flex-1" data-testid="movelist">
      <table className="w-full table-fixed text-sm">
        <thead className="sticky top-0 z-10 bg-panel text-left text-xs text-dim">
          <tr><th className="w-12 py-2 pl-3 font-medium sm:pl-4">Move</th><th className="py-2 pl-3 font-medium">White</th><th className="w-[4.25rem] py-2 font-medium sm:w-28">Evaluation</th><th className="py-2 pl-2 font-medium">Black</th><th className="w-[5.5rem] py-2 pr-3 font-medium">Classification</th></tr>
        </thead>
        <tbody>
          {rows.map(([w, b], r) => {
            const first = game.plies[(w ?? b)!];
            return (
              <tr key={r} className="align-middle odd:bg-white/[0.025]">
                <td className="py-0.5 pl-3 text-dim sm:pl-4">{first.before.split(' ')[5]}</td>
                <td className="px-1 py-0.5">{cell(w)}</td>
                <td className="py-0.5 text-xs text-dim">{partial.length > 0 && <span className="flex flex-col leading-tight sm:flex-row sm:gap-1">{w !== null && <span>{evalText(partial[w + 1]?.score)}</span>}{w !== null && b !== null && <span className="opacity-50 max-sm:hidden">/</span>}{b !== null && <span>{evalText(partial[b + 1]?.score)}</span>}</span>}</td>
                <td className="px-1 py-0.5">{b === null ? null : cell(b)}</td>
                <td className="py-0.5 pr-2 text-xs leading-tight">{review && <span className="flex flex-col">{label(w)}{label(b)}</span>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function MovesTab({ shown, deeper, onDeeper }: { shown: Shown; deeper: number; onDeeper: () => void }) {
  const { game, line, review, status } = useApp();
  return (
    <div className="flex min-h-full flex-col lg:h-full">
      <div className="scroll lg:max-h-[62%] lg:shrink-0 lg:overflow-y-auto">
        {game.plies.length > 0 && !review && <div className="border-b border-line p-4"><AnalyzeControls /></div>}
        {!line.length && <Coach />}
        <EngineLines shown={shown} deeper={deeper} onDeeper={onDeeper} />
      </div>
      {game.plies.length ? <MoveList /> : status !== 'running' && <Empty>Make moves on the board to enter a game. They appear here, and you can analyze whenever you are ready.</Empty>}
    </div>
  );
}
