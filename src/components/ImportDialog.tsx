import { useRef, useState } from 'react';
import { FileUp, Trash2 } from 'lucide-react';
import { useApp } from '../store/useApp';
import { checkFen, ImportError, makeGame, parsePgn, splitPgn } from '../core/game';
import type { Game } from '../core/types';
import { deleteGame, listGames } from '../core/storage';
import { SAMPLES } from '../data/samples';
import { Modal } from './ui';

type Mode = 'pgn' | 'fen' | 'saved' | 'samples';
const MODES: [Mode, string][] = [['pgn', 'PGN'], ['fen', 'FEN position'], ['saved', 'Saved games'], ['samples', 'Example games']];
const title = (g: Game) => `${g.headers.White ?? 'White'} vs ${g.headers.Black ?? 'Black'}`;
const message = (e: unknown) => (e instanceof ImportError ? e.message : 'This could not be read. Check the text and try again.');

export function ImportDialog() {
  const { load, set } = useApp();
  const [mode, setMode] = useState<Mode>('pgn');
  const [text, setText] = useState('');
  const [fen, setFen] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [choice, setChoice] = useState<{ game: Game | null; error?: string; label: string }[] | null>(null);
  const [saved, setSaved] = useState(listGames);
  const [over, setOver] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const importPgn = (pgn: string) => {
    setError(null);
    setChoice(null);
    const parts = splitPgn(pgn);
    if (parts.length <= 1) {
      try { load(parsePgn(pgn), { analyze: true }); } catch (e) { setError(message(e)); }
      return;
    }
    // Large databases: list the first games instead of parsing thousands at once.
    setChoice(parts.slice(0, 200).map((p, i) => {
      try { const g = parsePgn(p); return { game: g, label: title(g) }; }
      catch (e) { return { game: null, error: message(e), label: `Game ${i + 1}` }; }
    }));
  };
  const readFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 5_000_000) { setError('That file is larger than 5 MB. Split it into smaller PGN files first.'); return; }
    const t = await f.text();
    setText(t.length < 200_000 ? t : '');
    importPgn(t);
  };
  const row = 'flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm hover:bg-raised disabled:opacity-60';

  return (
    <Modal title="Import a game" onClose={() => set({ dialog: null })} wide>
      <div role="tablist" className="mb-4 flex flex-wrap gap-1">
        {MODES.map(([m, l]) => (
          <button key={m} role="tab" aria-selected={mode === m} onClick={() => { setMode(m); setError(null); }}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${mode === m ? 'bg-raised text-ink' : 'text-dim hover:text-ink'}`}>{l}</button>
        ))}
      </div>
      {mode === 'pgn' && (
        <div
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); void readFile(e.dataTransfer.files[0]); }}
        >
          <textarea
            aria-label="PGN text" className={`field scroll h-48 resize-y font-mono text-xs leading-relaxed ${over ? 'border-accent' : ''}`} spellCheck={false}
            placeholder={'Paste PGN here, or drop a .pgn file\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 …'} value={text} onChange={(e) => { setText(e.target.value); setError(null); setChoice(null); }}
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn-primary" disabled={!text.trim()} onClick={() => importPgn(text)}>Import and analyze</button>
            <button className="btn" onClick={() => file.current?.click()}><FileUp size={16} /> Upload PGN file</button>
            <input ref={file} type="file" accept=".pgn,.txt,application/x-chess-pgn,text/plain" className="hidden" onChange={(e) => { void readFile(e.target.files?.[0]); e.target.value = ''; }} />
          </div>
          {choice && (
            <div className="mt-4">
              <p className="mb-1 text-sm font-semibold">{choice.length} games found. Choose one:</p>
              <ul className="scroll max-h-60 overflow-y-auto">
                {choice.map((c, i) => (
                  <li key={i}><button className={row} disabled={!c.game} onClick={() => c.game && load(c.game, { analyze: true })}>
                    <span className="w-6 text-dim">{i + 1}</span><span className="flex-1 truncate font-medium">{c.label}</span>
                    <span className="text-dim">{c.game ? `${c.game.headers.Result ?? ''} ${Math.ceil(c.game.plies.length / 2)} moves` : c.error}</span>
                  </button></li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {mode === 'fen' && (
        <form onSubmit={(e) => { e.preventDefault(); try { load(makeGame(checkFen(fen), [])); set({ tab: 'moves' }); } catch (x) { setError(message(x)); } }}>
          <input aria-label="FEN" className="field font-mono text-xs" spellCheck={false} placeholder="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" value={fen} onChange={(e) => { setFen(e.target.value); setError(null); }} />
          <p className="my-3 text-sm text-dim">The engine starts on the position at once. You can play moves from it and analyze them as a game.</p>
          <button className="btn-primary" disabled={!fen.trim()}>Set up position</button>
        </form>
      )}
      {mode === 'saved' && (saved.length ? (
        <ul>
          {saved.map((g) => (
            <li key={g.game.id} className="flex items-center">
              <button className={row} onClick={() => load(g.game)}>
                <span className="min-w-0 flex-1"><span className="block truncate font-medium">{title(g.game)}</span><span className="text-xs text-dim">{[g.game.headers.Result, `${Math.ceil(g.game.plies.length / 2)} moves`, new Date(g.savedAt).toLocaleDateString()].filter(Boolean).join(', ')}</span></span>
                {g.accuracy && <span className="text-dim">{g.accuracy.map((x) => x?.toFixed(1) ?? '–').join(' / ')}</span>}
              </button>
              <button className="rounded-md p-2 text-dim hover:bg-raised hover:text-ink" aria-label={`Delete ${title(g.game)}`} onClick={() => { deleteGame(g.game.id); setSaved(listGames()); }}><Trash2 size={15} /></button>
            </li>
          ))}
        </ul>
      ) : <p className="py-8 text-center text-sm text-dim">Games you import are saved in this browser and listed here.</p>)}
      {mode === 'samples' && (
        <ul>
          {SAMPLES.map((s) => (
            <li key={s.title}><button className={row} onClick={() => load(parsePgn(s.pgn), { analyze: true })}><span><span className="block font-medium">{s.title}</span><span className="text-dim">{s.note}</span></span></button></li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="mt-4 rounded-md bg-blunder/15 px-3 py-2 text-sm">{error}</p>}
    </Modal>
  );
}
