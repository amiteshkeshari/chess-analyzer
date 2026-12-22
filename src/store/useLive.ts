import { useEffect, useMemo, useRef, useState } from 'react';
import type { PositionAnalysis } from '../core/types';
import { StockfishEngine, workerTransport } from '../engine/StockfishEngine';
import { currentFen, currentMoves, useApp } from './useApp';

let engine: StockfishEngine | null = null;

export interface Shown { analysis: PositionAnalysis | null; fen: string; live: boolean; thinking: boolean; error: string | null }

/**
 * Analysis for whatever is on the board: the stored review when there is one,
 * otherwise a live search in its own worker (side lines, new games, or when a
 * deeper look is requested).
 */
export function usePositionAnalysis(deeper: number): Shown {
  const s = useApp();
  const fen = currentFen(s);
  const moves = currentMoves(s);
  const path = moves.join(' ');
  const stored = !s.linePos ? s.partial[s.ply] ?? null : null;
  const { depth, multiPv, live } = s.settings;
  const target = depth + deeper;
  const wanted = live && s.view === 'analyze' && !s.puzzle && s.status !== 'running' && (!stored || deeper > 0);
  const [result, setResult] = useState<{ key: string; a: PositionAnalysis | null; done: boolean; error: string | null } | null>(null);
  const cache = useRef(new Map<string, PositionAnalysis>());
  const key = `${s.game.startFen}|${path}|${target}|${multiPv}`;

  useEffect(() => {
    if (!wanted) return;
    const hit = cache.current.get(key);
    if (hit) { setResult({ key, a: hit, done: true, error: null }); return; }
    const ctl = new AbortController();
    // Short pause so stepping quickly through moves does not start a search for each.
    const t = setTimeout(() => {
      engine ??= new StockfishEngine(workerTransport());
      engine.analyze({
        startFen: s.game.startFen, moves, fen, depth: target, multiPv,
        onUpdate: (a) => { if (!ctl.signal.aborted) setResult({ key, a, done: false, error: null }); },
      }, ctl.signal).then((a) => {
        if (cache.current.size > 300) cache.current.clear();
        cache.current.set(key, a);
        setResult({ key, a, done: true, error: null });
      }).catch((e: Error) => {
        if (ctl.signal.aborted) return;
        engine?.close();
        engine = null;
        setResult({ key, a: null, done: true, error: e.message });
      });
    }, 120);
    return () => { clearTimeout(t); ctl.abort(); };
    // `key` covers the position, history and settings.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, wanted]);

  return useMemo(() => {
    const mine = wanted && result?.key === key ? result : null;
    // Never replace a stored result with a shallower one while the search warms up.
    const a = mine?.a && (!stored || mine.a.depth >= stored.depth) ? mine.a : stored;
    return { analysis: a, fen, live: a !== stored, thinking: wanted && !mine?.done, error: mine?.error ?? null };
  }, [wanted, result, key, stored, fen]);
}
