import { useState } from 'react';
import { ClipboardCopy, FileDown, FileText } from 'lucide-react';
import { currentFen, useApp } from '../store/useApp';
import { toPgn } from '../core/exportPgn';
import { copy, download, fileName } from '../core/browser';
import { Modal } from './ui';

export function ExportDialog() {
  const s = useApp();
  const { game, review, notify, set } = s;
  const [explain, setExplain] = useState(true);
  const [busy, setBusy] = useState(false);
  const has = game.plies.length > 0;
  const base = fileName(game.headers.White, game.headers.Black);
  const doCopy = async (text: string, what: string) => notify((await copy(text)) ? `${what} copied` : 'The browser blocked copying');
  const pdf = async () => {
    setBusy(true);
    try {
      const { exportPdf } = await import('../core/exportPdf');
      download(`${base}.pdf`, await exportPdf(game, review!));
    } catch { notify('The PDF could not be created'); }
    setBusy(false);
  };
  const row = 'btn w-full justify-start py-3';
  return (
    <Modal title="Export" onClose={() => set({ dialog: null })}>
      {!review && <p className="mb-3 text-sm text-dim">{has ? 'Analyze the game first to include evaluations and labels.' : 'There is no game to export yet.'}</p>}
      <div className="space-y-2">
        <button className={row} disabled={!has} onClick={() => download(`${base}.pgn`, new Blob([toPgn(game, review, { explain })], { type: 'application/x-chess-pgn' }))}><FileDown size={17} /> Download {review ? 'annotated ' : ''}PGN</button>
        <button className={row} disabled={!has} onClick={() => doCopy(toPgn(game, review, { explain }), 'PGN')}><ClipboardCopy size={17} /> Copy PGN{review ? ' with evaluations and labels' : ''}</button>
        <button className={row} disabled={!review || busy} onClick={pdf}><FileText size={17} /> {busy ? 'Creating PDF…' : 'Download PDF report'}</button>
        <button className={row} onClick={() => doCopy(currentFen(s), 'FEN')}><ClipboardCopy size={17} /> Copy FEN of the current position</button>
      </div>
      {review && <label className="mt-4 flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-accent" checked={explain} onChange={(e) => setExplain(e.target.checked)} /> Add written explanations to the PGN</label>}
    </Modal>
  );
}
