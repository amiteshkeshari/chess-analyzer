import type { PositionAnalysis } from '../core/types';
import { LineCollector, parseInfo } from './uci';
import { legalUcis, terminal, turnOf } from '../core/game';

export class Aborted extends Error { constructor() { super('aborted'); } }

export interface Job {
  startFen: string;
  /** Moves from startFen, so the engine knows about repetitions. */
  moves: string[];
  /** The resulting position. */
  fen: string;
  depth: number;
  multiPv: number;
  onUpdate?: (a: PositionAnalysis) => void;
}

/** Anything that takes UCI commands and emits lines: a Web Worker here, a process in tests. */
export interface UciTransport {
  send(cmd: string): void;
  onLine(cb: (line: string) => void): void;
  onError(cb: (e: Error) => void): void;
  close(): void;
}

export function workerTransport(): UciTransport {
  const w = new Worker(new URL('engine/stockfish-19-lite-single.js', document.baseURI));
  return {
    send: (c) => w.postMessage(c),
    onLine: (cb) => { w.onmessage = (e) => { if (typeof e.data === 'string') e.data.split('\n').forEach(cb); }; },
    onError: (cb) => { w.onerror = (e) => cb(new Error(e.message || 'The Stockfish worker could not start.')); },
    close: () => w.terminate(),
  };
}

/** One Stockfish instance. Runs one search at a time and is safe to stop at any moment. */
export class StockfishEngine {
  private waiters: { test: (l: string) => boolean; done: () => void; fail: (e: Error) => void }[] = [];
  private listener: ((l: string) => void) | null = null;
  private ready: Promise<void>;
  private chain: Promise<unknown> = Promise.resolve();
  private searching = false;
  private dead: Error | null = null;

  constructor(private io: UciTransport) {
    io.onLine((l) => {
      this.listener?.(l);
      this.waiters = this.waiters.filter((w) => (w.test(l) ? (w.done(), false) : true));
    });
    io.onError((e) => {
      this.dead = e;
      this.waiters.splice(0).forEach((w) => w.fail(e));
    });
    this.ready = (async () => {
      const ok = this.waitFor((l) => l.startsWith('uciok'));
      io.send('uci');
      await ok;
      io.send('setoption name Hash value 16');
    })();
    this.ready.catch(() => {});
  }

  private waitFor(test: (l: string) => boolean): Promise<void> {
    if (this.dead) return Promise.reject(this.dead);
    return new Promise((done, fail) => this.waiters.push({ test, done, fail }));
  }

  analyze(job: Job, signal?: AbortSignal): Promise<PositionAnalysis> {
    const run = this.chain.catch(() => {}).then(() => this.search(job, signal));
    this.chain = run;
    return run;
  }

  private async search(job: Job, signal?: AbortSignal): Promise<PositionAnalysis> {
    if (signal?.aborted) throw new Aborted();
    const end = terminal(job.fen);
    const white = turnOf(job.fen) === 'w';
    if (end) {
      return { depth: 0, lines: [], score: { k: 'over', winner: end === 'draw' ? null : white ? 'b' : 'w' } };
    }
    await this.ready;
    // A clean hash before every position makes results identical from run to
    // run, whichever worker happens to pick the position up.
    this.io.send('ucinewgame');
    this.io.send(`setoption name MultiPV value ${job.multiPv}`);
    const ok = this.waitFor((l) => l.startsWith('readyok'));
    this.io.send('isready');
    await ok;
    if (signal?.aborted) throw new Aborted();

    const collect = new LineCollector(Math.min(job.multiPv, legalUcis(job.fen).length));
    this.listener = (l) => {
      const info = parseInfo(l, white);
      if (!info || !collect.add(info)) return;
      const r = collect.result();
      if (r) job.onUpdate?.(r);
    };
    const stop = () => { if (this.searching) this.io.send('stop'); };
    signal?.addEventListener('abort', stop);
    try {
      const done = this.waitFor((l) => l.startsWith('bestmove'));
      this.searching = true;
      this.io.send(`position fen ${job.startFen}${job.moves.length ? ` moves ${job.moves.join(' ')}` : ''}`);
      this.io.send(`go depth ${job.depth}`);
      await done;
    } finally {
      this.searching = false;
      this.listener = null;
      signal?.removeEventListener('abort', stop);
    }
    if (signal?.aborted) throw new Aborted();
    const r = collect.result();
    if (!r) throw new Error('Stockfish returned no analysis for this position.');
    return r;
  }

  close() { this.io.close(); }
}
