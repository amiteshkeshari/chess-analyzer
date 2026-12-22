// Builds public/puzzles from Lichess puzzle data (CC0).
//
//   npm run puzzles:full                 download the whole database and use it
//   node scripts/build-puzzles.mjs FILE  use a .csv or .csv.zst you already have
//   node scripts/build-puzzles.mjs DIR   use a folder of [id, fen, moves, rating, themes] JSON arrays
//
// Every puzzle is replayed with chess.js; anything illegal is dropped. Puzzles
// are grouped into bands of 100 rating points, shuffled, and cut into files of
// 1,000 so the app only downloads what it is about to use.
import { createReadStream, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as zlib from 'node:zlib';
import { Chess } from 'chess.js';

const URL_FULL = 'https://database.lichess.org/lichess_db_puzzle.csv.zst';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '../public/puzzles');
const CHUNK = 1000;
const MIN_POPULARITY = 80, MIN_PLAYS = 200, MAX_DEVIATION = 100;
const SKIP = new Set(['oneMove', 'short', 'long', 'veryLong', 'master', 'masterVsMaster', 'superGM', 'crushing', 'advantage', 'equality']);
const src = process.argv[2] ?? '--full';

async function* rows() {
  if (src !== '--full' && statSync(src).isDirectory()) {
    for (const f of readdirSync(src).filter((x) => x.endsWith('.json') && x !== 'index.json')) yield* JSON.parse(readFileSync(join(src, f), 'utf8'));
    return;
  }
  let input;
  if (src === '--full') {
    console.log(`Downloading ${URL_FULL} (about 300 MB)`);
    const res = await fetch(URL_FULL);
    if (!res.ok) throw new Error(`Download failed: ${res.status}`);
    input = Readable.fromWeb(res.body);
  } else input = createReadStream(src);
  if (src === '--full' || src.endsWith('.zst')) {
    if (!zlib.createZstdDecompress) throw new Error('Reading .zst needs Node 22.15 or newer. Unpack the file first and pass the .csv.');
    input = input.pipe(zlib.createZstdDecompress());
  }
  for await (const line of createInterface({ input, crlfDelay: Infinity })) {
    const [id, fen, moves, rating, dev, pop, plays, themes] = line.split(',');
    if (id === 'PuzzleId' || Number(pop) < MIN_POPULARITY || Number(plays) < MIN_PLAYS || Number(dev) > MAX_DEVIATION) continue;
    yield [id, fen, moves, Number(rating), themes];
  }
}

function playable(fen, moves) {
  try {
    const g = new Chess(fen);
    const list = moves.split(' ');
    if (list.length < 2 || list.length % 2) return false; // setup move, then the solver has the last word
    for (const m of list) g.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
    return true;
  } catch { return false; }
}

const themes = [];
const themeId = new Map();
const code = (t) => { if (!themeId.has(t)) themeId.set(t, themes.push(t) - 1); return themeId.get(t).toString(36); };
const bands = new Map();
const ids = new Set();
let read = 0, bad = 0;
for await (const [id, fen, moves, rating, th] of rows()) {
  if (++read % 100000 === 0) console.log(`${read.toLocaleString()} checked`);
  if (!/^\w{5}$/.test(id) || !(rating > 0) || ids.has(id) || !playable(fen, moves)) { bad++; continue; }
  ids.add(id);
  const band = Math.floor(rating / 100) * 100;
  if (!bands.has(band)) bands.set(band, []);
  bands.get(band).push(`${id},${fen},${moves},${rating},${th.split(' ').filter((t) => t && !SKIP.has(t)).map(code).join('.')}`);
}

// Seeded, so the same input always builds the same files.
let seed = 20261223;
const rnd = (n) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor((seed / 2 ** 32) * n); };
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const index = { build: `${ids.size}-${bands.size}`, total: ids.size, themes, bands: {} };
for (const [band, list] of [...bands].sort((a, b) => a[0] - b[0])) {
  for (let i = list.length - 1; i > 0; i--) { const j = rnd(i + 1); [list[i], list[j]] = [list[j], list[i]]; }
  for (let i = 0; i * CHUNK < list.length; i++) writeFileSync(join(OUT, `${band}-${i}.csv`), list.slice(i * CHUNK, (i + 1) * CHUNK).join('\n'));
  index.bands[band] = list.length;
}
writeFileSync(join(OUT, 'index.json'), JSON.stringify(index));
console.log(`${ids.size.toLocaleString()} puzzles written, ${bad} rejected, ratings ${Math.min(...bands.keys())} to ${Math.max(...bands.keys()) + 99}`);
