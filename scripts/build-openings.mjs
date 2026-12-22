// Turns the CC0 lichess-org/chess-openings TSV files into one position-indexed
// book: every position on the way to a named line, its name if it has one, and
// the moves the book continues with. Keyed by position, so transpositions work.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const epd = (fen) => fen.split(' ').slice(0, 4).join(' ');
const names = [];
const book = new Map(); // epd -> { n: nameIndex, m: Map(uci -> [san, lines]) }
const at = (k) => book.get(k) ?? book.set(k, { n: -1, m: new Map() }).get(k);

for (const f of 'abcde') {
  const rows = readFileSync(join(root, `data/openings/${f}.tsv`), 'utf8').trim().split('\n').slice(1);
  for (const row of rows) {
    const [eco, name, pgn] = row.split('\t');
    const g = new Chess();
    for (const tok of pgn.split(/\s+/).filter((t) => !/^\d+\.+$/.test(t))) {
      const here = at(epd(g.fen()));
      const mv = g.move(tok);
      const e = here.m.get(mv.lan) ?? [mv.san, 0];
      e[1]++;
      here.m.set(mv.lan, e);
    }
    const end = at(epd(g.fen()));
    if (end.n < 0) end.n = names.push([eco, name]) - 1;
  }
}
const positions = {};
for (const [k, v] of book) {
  positions[k] = [v.n, ...[...v.m].sort((a, b) => b[1][1] - a[1][1]).flatMap(([uci, [san, n]]) => [uci, san, n])];
}
const json = JSON.stringify({ names, positions });
writeFileSync(join(root, 'src/data/openings.json'), json);
console.log(`${names.length} named openings, ${book.size} positions, ${(json.length / 1024).toFixed(0)} KB`);
