// Copies the Stockfish WASM build out of node_modules into public/engine so
// Vite serves it as a plain static file that a Web Worker can load.
import { copyFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'node_modules/stockfish/bin');
const out = join(root, 'public/engine');
mkdirSync(out, { recursive: true });
for (const f of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']) {
  if (!existsSync(join(src, f))) {
    console.error(`Missing ${f}. Run "npm install" first.`);
    process.exit(1);
  }
  copyFileSync(join(src, f), join(out, f));
}
copyFileSync(join(root, 'node_modules/stockfish/Copying.txt'), join(out, 'STOCKFISH-LICENSE.txt'));
console.log('Stockfish 19 (lite, single-threaded) is ready in public/engine');
