import { useEffect, useState } from 'react';
import { Download, Plus, Puzzle, Settings as Cog, Upload } from 'lucide-react';
import { currentFen, useApp, type Tab } from './store/useApp';
import { usePositionAnalysis } from './store/useLive';
import { BoardPanel } from './components/BoardPanel';
import { SummaryTab } from './components/SummaryTab';
import { MovesTab } from './components/MovesTab';
import { PositionTab } from './components/PositionTab';
import { OpeningTab } from './components/OpeningTab';
import { PuzzlesTab } from './components/PuzzlesTab';
import { TacticsView } from './components/TacticsView';
import { ImportDialog } from './components/ImportDialog';
import { SettingsDialog } from './components/SettingsDialog';
import { ExportDialog } from './components/ExportDialog';

const TABS: [Tab, string][] = [['summary', 'Summary'], ['moves', 'Moves'], ['position', 'Position'], ['opening', 'Opening'], ['puzzles', 'Puzzles']];

export function App() {
  const s = useApp();
  const { view, tab, dialog, toast, set, init } = s;
  const fen = currentFen(s);
  const [deep, setDeep] = useState({ fen: '', extra: 0 });
  const deeper = deep.fen === fen ? deep.extra : 0;
  const shown = usePositionAnalysis(deeper);

  useEffect(() => { void init(); }, [init]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || document.querySelector('dialog[open]') || e.ctrlKey || e.metaKey || e.altKey) return;
      const a = useApp.getState();
      if (a.view !== 'analyze') return;
      const run: Record<string, () => void> = {
        ArrowLeft: () => a.step(-1), ArrowRight: () => a.step(1), ArrowUp: () => a.go(0), ArrowDown: () => a.toEnd(),
        Escape: () => a.closeLine(), f: () => a.set({ flipped: !a.flipped }),
      };
      if (run[e.key]) { e.preventDefault(); run[e.key](); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const nav = 'inline-flex items-center gap-2 rounded-md px-2.5 py-2 text-sm font-medium text-dim hover:bg-raised hover:text-ink';
  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh">
      <header className="flex items-center gap-1 border-b border-line px-3 py-2 sm:px-5">
        <h1 className="flex items-center gap-2 font-semibold whitespace-nowrap">
          <svg viewBox="0 0 32 32" className="size-6" aria-hidden="true"><rect width="32" height="32" rx="7" fill="#86b84f" /><path d="M9 22V12l4 4 3-7 3 7 4-4v10z" fill="#14160f" /></svg>
          <span className="max-[1100px]:sr-only">Game Analyzer</span>
        </h1>
        <div role="tablist" aria-label="Section" className="mr-auto ml-1 flex sm:ml-4">
          {([['analyze', 'Analyze'], ['tactics', 'Tactics']] as const).map(([v, l]) => (
            <button key={v} role="tab" aria-selected={view === v} onClick={() => set({ view: v })}
              className={`inline-flex items-center gap-2 rounded-md px-2.5 py-2 text-sm font-semibold sm:px-3 ${view === v ? 'bg-raised text-ink' : 'text-dim hover:text-ink'}`}>{v === 'tactics' && <Puzzle size={16} className="max-sm:hidden" />}{l}</button>
          ))}
        </div>
        <nav aria-label="Main" className="flex">
          <button className={nav} aria-label="Import PGN" onClick={() => set({ dialog: 'import' })}><Upload size={16} /><span className="max-sm:hidden">Import PGN</span></button>
          <button className={nav} onClick={() => set({ dialog: 'settings' })} aria-label="Analysis settings"><Cog size={16} /><span className="max-sm:hidden">Analysis settings</span></button>
          <button className={nav} onClick={() => set({ dialog: 'export' })} aria-label="Export"><Download size={16} /><span className="max-sm:hidden">Export</span></button>
          <button className={nav} aria-label="New game" onClick={s.newGame}><Plus size={16} /><span className="max-sm:hidden">New game</span></button>
        </nav>
      </header>
      {view === 'tactics' ? <TacticsView /> : <main className="mx-auto grid w-full max-w-[1500px] flex-1 gap-4 p-3 sm:p-4 lg:min-h-0 lg:grid-cols-[minmax(0,1fr)_minmax(400px,480px)] lg:gap-6">
        <BoardPanel shown={shown} />
        <section aria-label="Analysis" className="flex min-w-0 flex-col overflow-hidden rounded-xl bg-panel lg:min-h-0">
          <div role="tablist" className="flex border-b border-line px-1">
            {TABS.map(([t, l]) => (
              <button key={t} role="tab" aria-selected={tab === t} onClick={() => { set({ tab: t }); if (t !== 'puzzles' && s.puzzle) s.startPuzzle(null); }}
                className={`flex-1 border-b-2 px-1 py-3 text-sm font-medium transition-colors ${tab === t ? 'border-accent text-ink' : 'border-transparent text-dim hover:text-ink'}`}>{l}</button>
            ))}
          </div>
          <div role="tabpanel" className="scroll min-h-0 flex-1 lg:overflow-y-auto">
            {tab === 'summary' && <SummaryTab />}
            {tab === 'moves' && <MovesTab shown={shown} deeper={deeper} onDeeper={() => setDeep({ fen, extra: deeper + 4 })} />}
            {tab === 'position' && <PositionTab />}
            {tab === 'opening' && <OpeningTab />}
            {tab === 'puzzles' && <PuzzlesTab />}
          </div>
        </section>
      </main>}
      {dialog === 'import' && <ImportDialog />}
      {dialog === 'settings' && <SettingsDialog />}
      {dialog === 'export' && <ExportDialog />}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center">
        {toast && <p className="rounded-md bg-ink px-4 py-2 text-sm font-medium text-bg shadow-lg">{toast}</p>}
      </div>
    </div>
  );
}
