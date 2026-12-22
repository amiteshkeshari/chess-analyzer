import { useEffect, useMemo, useState } from 'react';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import { ArrowRight, ChevronLeft, ChevronRight, FlipVertical2, Lightbulb, Microscope, RotateCcw } from 'lucide-react';
import { useTactics } from '../store/useTactics';
import { useApp } from '../store/useApp';
import { START_RATING, THEME_GROUPS, THEME_LABEL, type Level } from '../core/tactics-trainer';
import { formatLine, makeGame, moveNumber } from '../core/game';
import { motifsOf } from '../core/tactics';
import { Board } from './Board';
import { Modal } from './ui';

const LEVELS: [Level, string][] = [['easier', 'Easier'], ['normal', 'Normal'], ['harder', 'Harder']];
const NONE: string[] = [];

export function TacticsView() {
  const t = useTactics();
  const { tactic, line, pos, phase, failed, wrong, hint, shown, change, saved, reviewing } = t;
  const settings = useApp((s) => s.settings);
  const [flip, setFlip] = useState(false);
  const [resetting, setResetting] = useState(false);
  const { start, browse } = t;
  useEffect(() => { start(); }, [start]);
  useEffect(() => { setFlip(false); }, [tactic?.id]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^(INPUT|SELECT|TEXTAREA)$/.test((e.target as HTMLElement).tagName) || document.querySelector('dialog[open]')) return;
      const s = useTactics.getState();
      if (e.key === 'ArrowLeft') browse(s.pos - 1);
      else if (e.key === 'ArrowRight') browse(s.pos + 1);
      else if (e.key === 'f' && !e.ctrlKey && !e.metaKey) setFlip((f) => !f);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [browse]);

  const solver = line[1]?.color ?? 'w';
  const last = pos > 0 ? line[pos - 1] : null;
  const fen = last?.after ?? tactic?.fen ?? '8/8/8/8/8/8/8/8 w - - 0 1';
  const shapes = useMemo<DrawShape[]>(() => (hint && line[pos] ? [{ orig: line[pos].uci.slice(0, 2) as Key, brush: 'green' }] : []), [hint, line, pos]);

  return (
    <main className="mx-auto grid w-full max-w-[1500px] flex-1 gap-4 p-3 sm:p-4 lg:min-h-0 lg:grid-cols-[minmax(0,1fr)_minmax(400px,480px)] lg:gap-6">
      <section aria-label="Puzzle board" className="mx-auto w-full max-w-[min(100%,calc(100dvh-11rem))] min-w-0 max-lg:max-w-[640px]">
        <p className="flex h-10 items-center gap-2 font-semibold" data-testid="tactic-turn" data-id={tactic?.id} data-phase={phase}>
          {tactic && <><span className={`size-3.5 rounded-sm ring-1 ring-line ${solver === 'w' ? 'bg-[#e9ebe5]' : 'bg-[#0f110f]'}`} />{phase === 'done' ? 'Puzzle finished' : `${solver === 'w' ? 'White' : 'Black'} to move`}</>}
        </p>
        {tactic ? (
          <Board
            fen={fen} lastUci={last?.uci ?? null} lastWasCapture={!!last?.san.includes('x')} flipped={(solver === 'b') !== flip}
            shapes={shapes} threatened={NONE} showDests={settings.showDests} locked={phase !== 'solve'} onMove={t.move}
          />
        ) : <div className="grid aspect-square w-full place-items-center rounded bg-panel p-8 text-center text-sm text-dim">
          {phase === 'loading' ? 'Loading puzzles…' : phase === 'error' ? t.error : reviewing ? 'Nothing left to review.' : 'You have used every puzzle with this theme. Choose another one.'}
        </div>}
        <div className="mt-3 flex gap-1.5">
          <button className="btn flex-1 py-2.5" disabled={phase !== 'done' || pos <= 0} onClick={() => browse(pos - 1)} aria-label="Previous move"><ChevronLeft size={18} /></button>
          <button className="btn flex-1 py-2.5" disabled={phase !== 'done' || pos >= line.length} onClick={() => browse(pos + 1)} aria-label="Next move"><ChevronRight size={18} /></button>
          <button className="btn flex-1 py-2.5" onClick={() => setFlip(!flip)} aria-label="Flip board"><FlipVertical2 size={16} /></button>
        </div>
      </section>

      <section aria-label="Tactics" className="scroll min-w-0 space-y-5 rounded-xl bg-panel p-4 sm:p-5 lg:min-h-0 lg:overflow-y-auto">
        <Rating />
        {result()}
        {phase !== 'done' && tactic && (
          <div>
            <p aria-live="polite" className={`mb-3 min-h-6 ${wrong ? 'text-mistake' : 'text-dim'}`}>
              {wrong ? 'Not the best move. Try again.' : hint ? 'Move the marked piece.' : pos > 1 ? 'Correct. Keep going.' : failed ? 'Find the right move to finish.' : 'Find the best move.'}
            </p>
            <div className="flex flex-wrap gap-2">
              <button className="btn" onClick={t.getHint} disabled={phase !== 'solve' || hint}><Lightbulb size={15} /> Hint</button>
              <button className="btn" onClick={t.showSolution} disabled={phase !== 'solve'}>Show solution</button>
            </div>
            {!failed && !reviewing && <p className="mt-2 text-xs text-dim">A hint counts as a miss for your rating.</p>}
          </div>
        )}
        <div className="space-y-3 border-t border-line pt-4">
          <div role="tablist" aria-label="Puzzle source" className="flex gap-1">
            <button role="tab" aria-selected={!reviewing} className={`btn flex-1 ${reviewing ? 'bg-transparent text-dim' : ''}`} onClick={() => reviewing && t.setReviewing(false)}>New puzzles</button>
            <button role="tab" aria-selected={reviewing} className={`btn flex-1 ${reviewing ? '' : 'bg-transparent text-dim'}`} onClick={() => !reviewing && t.setReviewing(true)} disabled={!saved.misses.length && !reviewing}>Retry misses ({saved.misses.length})</button>
          </div>
          {!reviewing && (
            <div className="grid grid-cols-2 gap-3">
              <label className="text-sm"><span className="mb-1 block text-dim">Theme</span>
                <select className="field" value={saved.theme} onChange={(e) => t.patch({ theme: e.target.value })}>
                  <option value="">All themes</option>
                  {THEME_GROUPS.map(([g, xs]) => <optgroup key={g} label={g}>{xs.map((x) => <option key={x} value={x}>{THEME_LABEL[x]}</option>)}</optgroup>)}
                </select>
              </label>
              <label className="text-sm"><span className="mb-1 block text-dim">Difficulty</span>
                <select className="field" value={saved.level} onChange={(e) => t.patch({ level: e.target.value as Level })}>
                  {LEVELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
            </div>
          )}
          <label className="flex cursor-pointer items-center justify-between py-1 text-sm">Go to the next puzzle after a correct answer
            <input type="checkbox" className="size-4 accent-accent" checked={saved.auto} onChange={(e) => t.patch({ auto: e.target.checked })} />
          </label>
        </div>
        <Themes />
        <button className="inline-flex items-center gap-1.5 text-xs text-dim hover:text-ink" onClick={() => setResetting(true)}><RotateCcw size={12} /> Change level or start over</button>
        {resetting && <Reset onClose={() => setResetting(false)} />}
      </section>
    </main>
  );

  function result() {
    if (phase !== 'done' || !tactic) return null;
    const ideas = line.filter((_, i) => i % 2 === 1).map((p) => ({ p, m: motifsOf(p).filter((x) => x.kind !== 'back-rank')[0] })).filter((x) => x.m);
    return (
      <div className="rounded-lg bg-raised p-4" data-testid="tactic-result">
        <p className={`text-lg font-semibold ${failed ? '' : 'text-accent'}`}>{failed ? shown ? 'Solution' : 'Solved with help' : 'Solved'}</p>
        <p className="mt-0.5 text-sm text-dim">Puzzle rating {tactic.rating}{!reviewing && change !== null && `, your rating ${change > 0 ? '+' : ''}${change}`}</p>
        <p className="mt-3 text-sm leading-relaxed">{formatLine(line)}</p>
        {ideas.length > 0 && <ul className="mt-2 space-y-1 text-sm leading-relaxed text-dim">{ideas.map(({ p, m }) => <li key={p.before}><b className="font-semibold text-ink">{moveNumber(p)} {p.san}</b> {m.text}.</li>)}</ul>}
        {tactic.themes.some((x) => THEME_LABEL[x]) && <p className="mt-2 text-sm text-dim">Themes: {tactic.themes.map((x) => THEME_LABEL[x]).filter(Boolean).join(', ').toLowerCase()}.</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          <button className="btn-primary" autoFocus onClick={() => void t.next()}>Next puzzle <ArrowRight size={16} /></button>
          <button className="btn bg-panel" onClick={() => {
            const app = useApp.getState();
            app.load(makeGame(tactic.fen, line, { Event: `Lichess puzzle ${tactic.id}`, Site: `https://lichess.org/training/${tactic.id}` }));
            app.set({ view: 'analyze', tab: 'moves', flipped: solver === 'b' });
            app.go(1);
          }}><Microscope size={15} /> Analyze</button>
        </div>
      </div>
    );
  }
}

function Rating() {
  const { saved } = useTactics();
  const h = saved.history;
  const lo = Math.min(...h) - 20, hi = Math.max(...h) + 20;
  const pts = h.map((r, i) => `${(i / Math.max(1, h.length - 1)) * 100},${100 - ((r - lo) / (hi - lo)) * 100}`).join(' ');
  return (
    <div data-testid="tactic-rating">
      <div className="flex items-end gap-5">
        <div><p className="text-sm text-dim">Tactics rating</p><p className="text-4xl leading-none font-bold" data-testid="rating-value">{saved.rating}</p></div>
        {h.length > 1 && <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="h-11 min-w-0 flex-1" role="img" aria-label={`Rating over the last ${h.length - 1} puzzles, from ${h[0]} to ${saved.rating}`}><polyline points={pts} fill="none" stroke="#86b84f" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" /></svg>}
      </div>
      <p className="mt-2 text-sm text-dim">{saved.played
        ? `${saved.solved} of ${saved.played} solved first try. Streak ${saved.streak}, best ${saved.bestStreak}. Peak ${saved.peak}.`
        : 'Solve puzzles from real games. They get harder as your rating goes up.'}</p>
    </div>
  );
}

/** Weakest themes first, once there is enough to judge. */
function Themes() {
  const { saved, patch, reviewing } = useTactics();
  const rows = Object.entries(saved.themes).filter(([k, p]) => THEME_LABEL[k] && p.played >= 5)
    .map(([k, p]) => ({ k, pct: Math.round((p.solved / p.played) * 100), n: p.played })).sort((a, b) => a.pct - b.pct).slice(0, 5);
  if (!rows.length || reviewing) return null;
  const choosable = new Set(THEME_GROUPS.flatMap(([, x]) => x));
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold">Themes to work on</h3>
      <ul className="space-y-1.5 text-sm">
        {rows.map((r) => (
          <li key={r.k} className="grid grid-cols-[1fr_5rem_5.5rem_auto] items-center gap-2">
            <span className="truncate">{THEME_LABEL[r.k]}</span>
            <span className="h-1.5 overflow-hidden rounded-full bg-raised"><span className="block h-full bg-accent" style={{ width: `${r.pct}%` }} /></span>
            <span className="text-xs text-dim">{r.pct}% of {r.n}</span>
            {choosable.has(r.k) ? <button className="text-xs font-medium text-accent hover:underline" onClick={() => patch({ theme: r.k })}>Train</button> : <span className="w-7" />}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Reset({ onClose }: { onClose: () => void }) {
  const resetTo = useTactics((s) => s.resetTo);
  const [v, setV] = useState(START_RATING);
  return (
    <Modal title="Change level" onClose={onClose}>
      <label className="block text-sm font-medium"><span className="flex justify-between"><span>Starting rating</span><span>{v}</span></span>
        <input type="range" min={400} max={2600} step={50} value={v} onChange={(e) => setV(Number(e.target.value))} className="my-3 w-full accent-accent" />
      </label>
      <p className="mb-4 text-sm text-dim">This clears your rating history, theme results and missed puzzles. Puzzles you have already seen stay out of the way.</p>
      <button className="btn-primary" onClick={() => { resetTo(v); onClose(); }}>Start at {v}</button>
    </Modal>
  );
}
