import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { StockfishEngine, type UciTransport } from '../src/engine/StockfishEngine';

/** The same WASM engine the browser uses, driven over stdin/stdout. */
export function nodeEngine(): StockfishEngine {
  const p = spawn(process.execPath, ['node_modules/stockfish/bin/stockfish-19-lite-single.js'], { stdio: 'pipe' });
  const io: UciTransport = {
    send: (c) => { p.stdin.write(`${c}\n`); },
    onLine: (cb) => { createInterface({ input: p.stdout }).on('line', cb); },
    onError: (cb) => { p.on('error', cb); },
    close: () => { p.kill(); },
  };
  return new StockfishEngine(io);
}
