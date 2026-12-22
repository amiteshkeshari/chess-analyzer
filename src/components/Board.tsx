import { useEffect, useRef, useState } from 'react';
import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { Key } from 'chessground/types';
import type { DrawShape } from 'chessground/draw';
import { legalDests, turnOf } from '../core/game';
import { inCheck, parseBoard, sqIndex } from '../core/board';

const PROMO = ['q', 'n', 'r', 'b'] as const;
const NAMES = { q: 'queen', n: 'knight', r: 'rook', b: 'bishop' };

interface Props {
  fen: string;
  lastUci: string | null;
  lastWasCapture: boolean;
  flipped: boolean;
  shapes: DrawShape[];
  threatened: string[];
  showDests: boolean;
  locked?: boolean;
  onMove: (uci: string) => void;
}

/** React wrapper around Chessground. chess.js decides which moves are allowed. */
export function Board({ fen, lastUci, lastWasCapture, flipped, shapes, threatened, showDests, locked, onMove }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const cg = useRef<Api | null>(null);
  const [promo, setPromo] = useState<{ from: string; to: string } | null>(null);
  const [nonce, setNonce] = useState(0);
  const handler = useRef<(from: string, to: string) => void>(() => {});

  const latest = useRef(shapes);
  latest.current = shapes;

  handler.current = (from, to) => {
    const p = parseBoard(fen)[sqIndex(from)];
    if (p?.type === 'p' && (to[1] === '8' || to[1] === '1')) setPromo({ from, to });
    else {
      onMove(from + to);
      // Chessground has already moved the piece; if the app rejects the move
      // (a wrong puzzle answer), this puts the board back.
      setNonce((n) => n + 1);
    }
  };

  useEffect(() => {
    const api = Chessground(el.current!, {
      animation: { enabled: true, duration: 180 },
      highlight: { lastMove: true, check: true },
      premovable: { enabled: false },
      drawable: { enabled: true },
      movable: { free: false, events: { after: (f, t) => handler.current(f, t) } },
    });
    cg.current = api;
    const ro = new ResizeObserver(() => { if (!el.current?.clientWidth) return; api.redrawAll(); api.setAutoShapes(latest.current); });
    ro.observe(el.current!);
    return () => { ro.disconnect(); api.destroy(); cg.current = null; };
  }, []);

  useEffect(() => {
    setPromo(null);
    const turn = turnOf(fen);
    const color = turn === 'w' ? 'white' : 'black';
    const custom = new Map<Key, string>();
    threatened.forEach((s) => custom.set(s as Key, 'threatened'));
    if (lastUci && lastWasCapture) custom.set(lastUci.slice(2, 4) as Key, 'last-capture');
    cg.current?.set({
      fen, turnColor: color,
      orientation: flipped ? 'black' : 'white',
      lastMove: lastUci ? [lastUci.slice(0, 2) as Key, lastUci.slice(2, 4) as Key] : undefined,
      check: inCheck(parseBoard(fen), turn) ? color : false,
      highlight: { custom },
      movable: { color: locked ? undefined : color, dests: locked ? new Map() : (legalDests(fen) as Map<Key, Key[]>), showDests },
    });
  }, [fen, lastUci, lastWasCapture, flipped, threatened, showDests, locked, nonce]);

  // Arrows cannot be placed on a board without a size; the resize observer draws them later.
  useEffect(() => { if (el.current?.clientWidth) cg.current?.setAutoShapes(shapes); }, [shapes]);

  const cancel = () => { setPromo(null); setNonce((n) => n + 1); };
  const file = promo ? promo.to.charCodeAt(0) - 97 : 0;
  const top = promo ? (promo.to[1] === '8') !== flipped : true;
  const color = turnOf(fen) === 'w' ? 'white' : 'black';

  return (
    <div className="relative aspect-square w-full select-none">
      <div ref={el} className="h-full w-full" data-testid="board" data-fen={fen} />
      {promo && (
        <div className="absolute inset-0 z-20 rounded bg-black/50" onClick={cancel}>
          <div
            role="group" aria-label="Choose promotion piece"
            className={`absolute flex w-[12.5%] ${top ? 'top-0 flex-col' : 'bottom-0 flex-col-reverse'}`}
            style={{ left: `${(flipped ? 7 - file : file) * 12.5}%` }}
          >
            {PROMO.map((p) => (
              <button
                key={p} aria-label={`Promote to ${NAMES[p]}`} autoFocus={p === 'q'}
                className="promo relative aspect-square w-full bg-ink hover:bg-accent"
                onClick={(e) => { e.stopPropagation(); const m = promo; setPromo(null); onMove(m.from + m.to + p); }}
              ><PieceImage type={p} color={color} /></button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Reuses the piece images that come with the board stylesheet. */
function PieceImage({ type, color }: { type: 'q' | 'n' | 'r' | 'b'; color: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    ref.current!.innerHTML = `<cg-board style="position:static;display:block;width:100%;height:100%;background:none"><piece class="${NAMES[type]} ${color}" style="position:absolute;inset:0;width:100%;height:100%;background-size:cover;pointer-events:none"></piece></cg-board>`;
  }, [type, color]);
  return <span ref={ref} className="cg-wrap block h-full w-full" />;
}
