import { useMemo } from 'react';
import { currentFen, useApp } from '../store/useApp';
import { bookMoves, inBook, openingName } from '../core/openings';
import { formatLine, moveNumber, play } from '../core/game';
import { Empty } from './ui';

export function OpeningTab() {
  const s = useApp();
  const { game, ply, line, linePos, go, move, ready } = s;
  const fen = currentFen(s);
  const moves = useMemo(() => (ready ? bookMoves(fen, (u) => play(fen, u)?.after ?? null) : []), [fen, ready]);
  const path = [...game.plies.slice(0, ply), ...line.slice(0, linePos)];
  const name = useMemo(() => [...path].reverse().map((p) => openingName(p.after)).find(Boolean), [fen, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  const left = game.plies.findIndex((p) => !inBook(p.after));
  const before = left >= 0 && inBook(game.plies[left].before) ? game.plies[left] : null;
  const theory = before ? bookMoves(before.before, (u) => play(before.before, u)?.after ?? null).slice(0, 4) : [];
  const total = moves.reduce((n, m) => n + m.lines, 0);
  if (!ready) return <Empty>Loading the opening book…</Empty>;
  const next = linePos ? null : game.plies[ply]?.uci;
  return (
    <div className="space-y-5 p-4" data-testid="openingtab">
      <div>
        <p className="font-semibold">{name ? `${name.eco} ${name.name}` : path.length ? 'No named opening' : 'Starting position'}</p>
        {path.length > 0 && path.length <= 16 && <p className="mt-0.5 text-sm text-dim">{formatLine(path)}</p>}
      </div>
      {before && (
        <div className="rounded-md bg-raised p-3 text-sm leading-relaxed">
          The game left theory with <button className="font-semibold hover:underline" onClick={() => go(left + 1)}>{moveNumber(before)} {before.san}</button>.
          {theory.length > 0 && <> The book continues with {theory.map((m) => m.san).join(', ')}.</>}
        </div>
      )}
      <div>
        <h3 className="mb-2 text-sm font-semibold">Opening explorer</h3>
        {moves.length ? (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-dim"><tr><th className="w-16 pb-1.5 font-medium">Move</th><th className="w-32 pb-1.5 font-medium">Known lines</th><th className="pb-1.5 font-medium">Leads to</th></tr></thead>
            <tbody>
              {moves.map((m) => (
                <tr key={m.uci} className={`cursor-pointer hover:bg-raised ${m.uci === next ? 'bg-raised' : ''}`} onClick={() => move(m.uci)}>
                  <td className="py-1.5 pl-1"><button className="font-semibold">{m.san}</button></td>
                  <td className="py-1.5 pr-3"><span className="flex items-center gap-2"><span className="w-9 text-right text-dim">{m.lines}</span><span className="h-1.5 rounded-full bg-accent" style={{ width: `${Math.max(3, (m.lines / total) * 72)}px` }} /></span></td>
                  <td className="py-1.5 text-dim">{m.name ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="text-sm text-dim">This position is not in the opening book.</p>}
        <p className="mt-3 text-xs leading-relaxed text-dim">"Known lines" counts named variations that pass through a move, out of 3,865 in the built-in book. It is not how often the move is played or how well it scores.</p>
      </div>
    </div>
  );
}
