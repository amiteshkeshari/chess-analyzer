import { useMemo } from 'react';
import { currentFen, useApp } from '../store/useApp';
import { analyzePosition } from '../core/positional';
import { positionAlerts } from '../core/tactics';

const Dot = ({ side }: { side: 'w' | 'b' }) => (
  <span role="img" aria-label={side === 'w' ? 'White' : 'Black'} className={`mt-1 size-2.5 shrink-0 rounded-sm ring-1 ring-line ${side === 'w' ? 'bg-[#e9ebe5]' : 'bg-[#0f110f]'}`} />
);

export function PositionTab() {
  const s = useApp();
  const fen = currentFen(s);
  const factors = useMemo(() => analyzePosition(fen), [fen]);
  const alerts = useMemo(() => positionAlerts(fen), [fen]);
  return (
    <div className="space-y-6 p-4" data-testid="position">
      <section>
        <h3 className="mb-2 text-sm font-semibold">Tactics on the board</h3>
        {alerts.length ? (
          <ul className="space-y-2 text-sm">
            {alerts.map((a, i) => (
              <li key={i} className="flex gap-2"><Dot side={a.side} /><span><b className="font-semibold">{a.title}.</b> <span className="text-dim">{a.text}</span></span></li>
            ))}
          </ul>
        ) : <p className="text-sm text-dim">No hanging pieces, pins, mate threats or back-rank problems.</p>}
      </section>
      <section>
        <h3 className="text-sm font-semibold">Positional features</h3>
        <p className="mt-1 mb-3 text-xs leading-relaxed text-dim">Counted by fixed rules to help explain the position. They are not engine scores; Stockfish decides who is actually better.</p>
        <div className="space-y-4">
          {factors.map((f) => {
            const sum = f.white + f.black;
            const w = sum ? (f.white / sum) * 100 : 50;
            return (
              <div key={f.key}>
                <div className="flex justify-between text-sm"><span className="w-10 font-semibold">{f.white}</span><span title={f.help}>{f.label}</span><span className="w-10 text-right font-semibold">{f.black}</span></div>
                <div className="my-1.5 flex h-1.5 gap-0.5 overflow-hidden rounded-full"><span className="bg-[#e9ebe5] transition-[width] duration-300" style={{ width: `${w}%` }} /><span className="flex-1 bg-[#5c635a]" /></div>
                <ul className="space-y-0.5 text-xs leading-relaxed text-dim">
                  {f.notes.length ? f.notes.map((n, i) => <li key={i} className="flex gap-2">{n.side && <Dot side={n.side} />}<span>{n.text}</span></li>) : <li>{f.help}</li>}
                </ul>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
