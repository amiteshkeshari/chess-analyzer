import { useEffect, useMemo, useState } from 'react';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, Copy, FlipVertical2, Pause, Play, Undo2 } from 'lucide-react';
import { currentFen, currentPly, useApp } from '../store/useApp';
import type { Shown } from '../store/useLive';
import type { Color } from '../core/types';
import { hangingPieces, material, parseBoard, sqName } from '../core/board';
import { formatLine, lineToPlies, turnOf } from '../core/game';
import { CLASS_SYMBOL } from '../core/explain';
import { copy } from '../core/browser';
import { Board } from './Board';
import { EvalBar } from './EvalBar';
import { CLASS_COLOR } from './ui';

function Player({ color, fen }: { color: Color; fen: string }) {
  const game = useApp((s) => s.game);
  const review = useApp((s) => s.review);
  const name = game.headers[color === 'w' ? 'White' : 'Black'] ?? (color === 'w' ? 'White' : 'Black');
  const elo = game.headers[color === 'w' ? 'WhiteElo' : 'BlackElo'];
  const acc = review?.[color === 'w' ? 'white' : 'black'].accuracy;
  const b = parseBoard(fen);
  const lead = material(b, color) - material(b, color === 'w' ? 'b' : 'w');
  const toMove = turnOf(fen) === color;
  return (
    <div className="flex h-9 items-center gap-2 text-sm">
      <span className={`size-3.5 rounded-sm ring-1 ring-line ${color === 'w' ? 'bg-[#e9ebe5]' : 'bg-[#0f110f]'}`} />
      <span className="truncate font-semibold">{name}</span>
      {elo && <span className="text-dim">{elo}</span>}
      {lead > 0 && <span className="text-dim" title="Material lead in pawns">+{lead}</span>}
      {toMove && <span className="size-1.5 rounded-full bg-accent" title="To move" />}
      {acc != null && <span className="ml-auto text-dim">Accuracy <b className="font-semibold text-ink">{acc.toFixed(1)}</b></span>}
    </div>
  );
}

export function BoardPanel({ shown }: { shown: Shown }) {
  const s = useApp();
  const { game, ply, line, linePos, review, settings, flipped, puzzle } = s;
  const [playing, setPlaying] = useState(false);
  const answer = useMemo(
    () => (puzzle && (puzzle.state === 'solved' || puzzle.state === 'shown') ? lineToPlies(puzzle.puzzle.fen, puzzle.puzzle.solution, 1)[0] : null),
    [puzzle],
  );
  const fen = puzzle ? answer?.after ?? puzzle.puzzle.fen : currentFen(s);
  const last = puzzle ? answer : currentPly(s);
  const cls = review && !linePos && !puzzle && ply > 0 ? review.moves[ply - 1].cls : null;
  const best = shown.fen === fen ? shown.analysis?.lines[0]?.pv[0] : undefined;
  const atEnd = line.length ? linePos === line.length : ply === game.plies.length;

  const shapes = useMemo(() => {
    const out: DrawShape[] = [];
    if (puzzle) {
      if (puzzle.hint && puzzle.state !== 'solved' && puzzle.state !== 'shown') out.push({ orig: puzzle.puzzle.solution[0].slice(0, 2) as Key, brush: 'green' });
      return out;
    }
    if (settings.showArrow && best) out.push({ orig: best.slice(0, 2) as Key, dest: best.slice(2, 4) as Key, brush: 'green' });
    if (settings.showBadges && cls && last) {
      const t = CLASS_SYMBOL[cls];
      out.push({
        orig: last.uci.slice(2, 4) as Key,
        customSvg: {
          center: 'orig',
          html: `<g transform="translate(70 -2)"><circle cx="16" cy="16" r="17" fill="${CLASS_COLOR[cls]}" stroke="#181a18" stroke-width="1.5"/><text x="16" y="17" text-anchor="middle" dominant-baseline="central" font-family="Figtree Variable, sans-serif" font-weight="800" font-size="${t.length > 1 ? 18 : 21}" fill="#14160f">${t}</text></g>`,
        },
      });
    }
    return out;
  }, [puzzle, settings.showArrow, settings.showBadges, best, cls, last]);

  const threatened = useMemo(() => {
    if (!settings.showThreats || puzzle) return [];
    const b = parseBoard(fen);
    return [...hangingPieces(b, 'w'), ...hangingPieces(b, 'b')].map((h) => sqName(h.sq));
  }, [fen, settings.showThreats, puzzle]);

  useEffect(() => {
    if (!playing) return;
    if (atEnd || puzzle) { setPlaying(false); return; }
    const t = setTimeout(() => s.step(1), 1100);
    return () => clearTimeout(t);
  }, [playing, atEnd, ply, linePos, puzzle, s]);

  const ctl = 'btn flex-1 px-0 py-2.5';
  const manual = !review && !line.length && ply > 0 && ply === game.plies.length && s.status !== 'running' && !puzzle;
  return (
    <section aria-label="Board" className="mx-auto w-full max-w-[min(100%,calc(100dvh-13rem))] min-w-0 max-lg:max-w-[640px]">
      <Player color={flipped ? 'w' : 'b'} fen={fen} />
      <div className="flex gap-2">
        <EvalBar score={puzzle ? null : shown.analysis?.score ?? null} flipped={flipped} />
        <div className="min-w-0 flex-1">
          <Board
            fen={fen} lastUci={last?.uci ?? null} lastWasCapture={!!last?.san.includes('x')} flipped={flipped}
            shapes={shapes} threatened={threatened} showDests={settings.showDests}
            locked={!!puzzle && (puzzle.state === 'solved' || puzzle.state === 'shown')}
            onMove={puzzle ? s.solvePuzzle : s.move}
          />
        </div>
      </div>
      <Player color={flipped ? 'b' : 'w'} fen={fen} />
      <div className="mt-1 flex gap-1.5">
        <button className={ctl} onClick={() => s.go(0)} disabled={!ply && !line.length} aria-label="First move"><ChevronFirst size={18} /></button>
        <button className={ctl} onClick={() => s.step(-1)} disabled={!!puzzle || (!ply && !line.length)} aria-label="Previous move"><ChevronLeft size={18} /></button>
        <button className={ctl} onClick={() => setPlaying((p) => !p)} disabled={!!puzzle || atEnd} aria-label={playing ? 'Pause' : 'Play through the game'}>{playing ? <Pause size={16} /> : <Play size={16} />}</button>
        <button className={ctl} onClick={() => s.step(1)} disabled={!!puzzle || atEnd} aria-label="Next move"><ChevronRight size={18} /></button>
        <button className={ctl} onClick={() => s.toEnd()} disabled={!!puzzle || atEnd} aria-label="Last move"><ChevronLast size={18} /></button>
        <button className={ctl} onClick={() => s.set({ flipped: !flipped })} aria-label="Flip board" title="Flip board (F)"><FlipVertical2 size={16} /></button>
        <button className={ctl} onClick={async () => s.notify((await copy(fen)) ? 'FEN copied' : 'The browser blocked copying')} aria-label="Copy FEN" title="Copy FEN"><Copy size={15} /></button>
      </div>
      {line.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-panel px-3 py-2 text-sm">
          <span className="min-w-0 flex-1 basis-48"><span className="text-dim">Side line: </span>{formatLine(line.slice(0, linePos))}<span className="text-dim"> {line.slice(linePos).map((p) => p.san).join(' ')}</span></span>
          <button className="btn px-2.5 py-1.5" onClick={s.closeLine}>Back to game</button>
          <button className="btn px-2.5 py-1.5" onClick={s.keepLine} title="Replace the rest of the game with this line">Use as game</button>
        </div>
      )}
      {manual && (
        <button className="btn mt-2 px-2.5 py-1.5" onClick={s.undo}><Undo2 size={15} /> Take back last move</button>
      )}
    </section>
  );
}
