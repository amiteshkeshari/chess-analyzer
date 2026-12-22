// End-to-end check in a real browser. Usage: npm run build && npm run test:e2e
// Set CHROME_PATH if Chrome is not in the usual place, SHOTS=dir for screenshots.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const PORT = 4199;
const server = spawn(process.execPath, ['server/index.mjs'], { env: { ...process.env, PORT }, stdio: 'pipe' });
await new Promise((r, j) => { server.stdout.once('data', r); server.stderr.once('data', (d) => j(new Error(String(d)))); });
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
const errors = [];
let n = 0;
try {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const shot = async (name) => { if (process.env.SHOTS) { await page.waitForTimeout(350); await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); } };
  const ok = (what) => console.log(`ok ${++n} ${what}`);
  const btn = (name) => page.getByRole('button', { name, exact: true });
  const tab = (name) => page.getByRole('tab', { name, exact: true }).click();
  const fen = () => page.getByTestId('board').getAttribute('data-fen');
  const waitFen = (part) => page.waitForFunction((p) => document.querySelector('[data-testid=board]').dataset.fen.startsWith(p), part);
  const drag = async (from, to, flipped = false) => {
    const b = await page.getByTestId('board').boundingBox();
    const xy = (s) => {
      let f = s.charCodeAt(0) - 97, r = 8 - Number(s[1]);
      if (flipped) { f = 7 - f; r = 7 - r; }
      return [b.x + (f + 0.5) * b.width / 8, b.y + (r + 0.5) * b.height / 8];
    };
    await page.mouse.move(...xy(from)); await page.mouse.down(); await page.mouse.move(...xy(to), { steps: 6 }); await page.mouse.up();
    await page.waitForTimeout(80);
  };
  const importPgn = async (pgn) => {
    await page.getByRole('button', { name: 'Import PGN' }).click();
    await page.getByLabel('PGN text').fill(pgn);
    await btn('Import and analyze').click();
  };
  const setFen = async (f) => {
    await page.getByRole('button', { name: 'Import PGN' }).click();
    await page.getByRole('dialog').getByRole('tab', { name: 'FEN position' }).click();
    await page.getByLabel('FEN', { exact: true }).fill(f);
    await btn('Set up position').click();
  };

  await page.goto(`http://localhost:${PORT}`);
  await page.getByText('Review a game').waitFor();
  await shot('01-empty');

  await tab('Moves');
  await page.getByTestId('engine').getByText('depth 14').waitFor({ timeout: 30000 });
  ok('live Stockfish analyzes the starting position');
  await drag('e2', 'e4'); await waitFen('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b');
  await drag('e7', 'e4'); await waitFen('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b');
  await drag('e7', 'e5'); await waitFen('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w');
  ok('moves can be entered by dragging, illegal ones are refused');
  await btn('Take back last move').click(); await waitFen('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b');
  ok('take back');

  await setFen('r3k2r/P7/8/3pP3/8/8/8/R3K2R w KQkq d6 0 2');
  await drag('e5', 'd6'); await waitFen('r3k2r/P7/3P4/8/8/8/8/R3K2R b');
  await drag('e8', 'c8'); await waitFen('2kr3r/P7/3P4/8/8/8/8/R3K2R w');
  await drag('e1', 'g1'); await waitFen('2kr3r/P7/3P4/8/8/8/8/R4RK1 b');
  await drag('c8', 'b7'); await drag('a7', 'a8');
  await page.getByRole('button', { name: 'Promote to knight' }).waitFor();
  await shot('02-promotion');
  await page.getByRole('button', { name: 'Promote to knight' }).click(); await waitFen('N2r3r/1k6/3P4/8/8/8/8/R4RK1 b');
  ok('en passant, castling both ways and underpromotion on the board');

  await page.getByRole('button', { name: 'Import PGN' }).click();
  await page.getByLabel('PGN text').fill('1. e4 e5 2. Ke3');
  await btn('Import and analyze').click();
  await page.getByRole('alert').getByText('Ke3').waitFor();
  await shot('03-bad-pgn');
  await page.getByRole('dialog').getByRole('tab', { name: 'FEN position' }).click();
  await page.getByLabel('FEN', { exact: true }).fill('banana'); await btn('Set up position').click();
  await page.getByRole('alert').getByText('not valid').waitFor();
  await btn('Close').click();
  ok('invalid PGN and FEN give a clear message');

  // Opera Game through a file upload.
  const pgn = /pgn: `(\[Event "Paris[\s\S]*?)`/.exec(readFileSync('src/data/samples.ts', 'utf8'))[1];
  await page.getByRole('button', { name: 'Import PGN' }).click();
  await page.locator('input[type=file]').setInputFiles({ name: 'opera.pgn', mimeType: 'text/plain', buffer: Buffer.from(pgn) });
  await page.getByTestId('progress').waitFor();
  const t0 = Date.now();
  let frames = await page.evaluate(() => new Promise((r) => { let c = 0; const t = performance.now(); const f = () => { c++; performance.now() - t < 1000 ? requestAnimationFrame(f) : r(c); }; requestAnimationFrame(f); }));
  assert(frames > 20, `UI kept rendering during analysis (${frames} fps)`);
  await shot('04-running');
  await btn('Stop').click();
  await page.getByText('Finished positions are kept').waitFor();
  await btn('Resume analysis').click();
  await page.getByTestId('accuracy').waitFor({ timeout: 180000 });
  ok(`upload, stop, resume, finish in ${((Date.now() - t0) / 1000).toFixed(0)} s, UI at ${frames} fps`);
  assert.match(await page.getByTestId('opening').innerText(), /C41 Philidor/);
  const acc = await page.getByTestId('accuracy').innerText();
  await shot('05-summary');

  await page.getByRole('button', { name: /Next Brilliant by White/ }).click();
  await tab('Moves');
  await page.getByTestId('coach').getByText('is a brilliant move').waitFor();
  await shot('06-brilliant');
  await page.getByTestId('movelist').getByRole('button', { name: 'Mistake b5' }).click();
  await waitFen('rn2kb1r/p3qppp/2p2n2/1p2p1B1/2B1P3/1QN5/PPP2PPP/R3K2R w');
  await page.getByTestId('coach').getByText('b5 is a mistake').waitFor();
  await shot('07-mistake');
  ok('clicking a move syncs board and explanation');
  await page.getByRole('button', { name: /^Show .* on the board$/ }).click();
  await page.getByText('Side line:').waitFor();
  await page.getByTestId('engine').getByText('depth 14').waitFor({ timeout: 30000 });
  await btn('Back to game').click(); await waitFen('rn2kb1r/p3qppp/2p2n2/1p2p1B1/2B1P3');
  ok('best move opens as a side line with live analysis');
  await page.keyboard.press('ArrowRight'); await waitFen('rn2kb1r/p3qppp/2p2n2/1N2p1B1');
  await page.keyboard.press('ArrowLeft'); await waitFen('rn2kb1r/p3qppp/2p2n2/1p2p1B1');
  await btn('Last move').click(); await waitFen('1n1Rkb1r/p4ppp/4q3/4p1B1/4P3/8/PPP2PPP/2K5 b');
  await shot('08-mate');
  await btn('First move').click(); await waitFen('rnbqkbnr/pppppppp/8/8/8/8');
  await btn('Flip board').click(); await drag('d2', 'd4', true); await waitFen('rnbqkbnr/pppppppp/8/8/3P4');
  await page.getByText('Side line:').waitFor(); await btn('Flip board').click(); await btn('Back to game').click();
  ok('keyboard, buttons and flipped board');

  for (let i = 0; i < 18; i++) await page.keyboard.press('ArrowRight');
  await tab('Position'); await page.getByTestId('position').getByText('King safety').waitFor(); await shot('09-position');
  await tab('Opening'); await page.getByText('The game left theory').waitFor(); await btn('First move').click();
  await page.getByTestId('openingtab').getByText('Known lines', { exact: true }).waitFor(); await shot('10-opening');
  ok('position and opening tabs');

  await page.reload();
  await page.getByTestId('accuracy').waitFor({ timeout: 5000 });
  assert.equal(await page.getByTestId('accuracy').innerText(), acc);
  ok('review survives a reload from the cache, same accuracy');

  await btn('Export').first().click();
  const dl = async (name) => { const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name }).click()]); return d; };
  const p1 = await dl('Download annotated PGN');
  const out = readFileSync(await p1.path(), 'utf8');
  assert.match(out, /\[%eval/); assert.match(out, /\$3/); assert.match(p1.suggestedFilename(), /^Paul Morphy vs .*\.pgn$/);
  await btn('Copy PGN with evaluations and labels').click();
  assert.equal((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r/g, ''), out);
  await btn('Copy FEN of the current position').click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), await fen());
  const p2 = await dl('Download PDF report');
  const pdf = readFileSync(await p2.path());
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/report.pdf`, pdf);
  await shot('11-export');
  await btn('Close').click();
  ok('annotated PGN, PDF, clipboard');

  await btn('Analysis settings').click();
  await page.getByLabel(/Engine depth/).fill('10'); await shot('12-settings'); await btn('Close').click();
  await importPgn('[White "Ana"]\n[Black "Ben"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qf3 d6 5. Ne2 Nd4 *');
  await page.getByTestId('accuracy').waitFor({ timeout: 60000 });
  await tab('Puzzles');
  await page.getByTestId('puzzles').getByRole('button', { name: /White to move/ }).first().click();
  await btn('Hint').click();
  await drag('h5', 'e5'); await page.getByText('Not the best move').waitFor();
  assert.match(await fen(), /^r1bqkb1r\/pppp1ppp\/2n2n2\/4p2Q/);
  await shot('13-puzzle');
  await drag('h5', 'f7'); await page.getByText('Correct.').waitFor();
  ok('settings change depth; puzzle from the game rejects wrong and accepts right answers');

  await importPgn(['Ana', 'Cid'].map((w) => `[White "${w}"]\n[Black "Ben"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 1-0`).join('\n\n'));
  await page.getByText('2 games found').waitFor(); await page.getByRole('button', { name: /Cid vs Ben/ }).click();
  await page.getByTestId('accuracy').waitFor({ timeout: 60000 });
  await page.getByRole('button', { name: 'Import PGN' }).click(); await page.getByRole('dialog').getByRole('tab', { name: 'Saved games' }).click();
  await shot('14-saved');
  await page.getByRole('button', { name: /^Paul Morphy vs/ }).click();
  await page.getByText('C41').waitFor();
  ok('multi-game PGN and saved games');
  await page.getByRole('button', { name: 'New game' }).click(); await waitFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w');
  ok('new game');

  // Tactics trainer
  const answers = new Map(readdirSync('public/puzzles').filter((f) => /^(4|5|6|7|8|9|10)00-/.test(f))
    .flatMap((f) => readFileSync(`public/puzzles/${f}`, 'utf8').split('\n').map((l) => l.split(',')).map((r) => [r[0], r])));
  const turn = page.getByTestId('tactic-turn');
  const phase = (p) => page.waitForFunction((x) => document.querySelector('[data-testid=tactic-turn]')?.dataset.phase === x, p);
  const current = async () => { await phase('solve'); const r = answers.get(await turn.getAttribute('data-id')); return { fen: r[1], moves: r[2].split(' '), rating: Number(r[3]) }; };
  const rating = async () => Number(await page.getByTestId('rating-value').innerText());
  const make = async (m, black) => {
    await drag(m.slice(0, 2), m.slice(2, 4), black);
    if (m[4]) await page.getByRole('button', { name: `Promote to ${{ q: 'queen', n: 'knight', r: 'rook', b: 'bishop' }[m[4]]}` }).click();
  };
  const solve = async () => {
    const c = await current(), black = c.fen.split(' ')[1] === 'w';
    for (let i = 1; i < c.moves.length; i += 2) { await phase('solve'); await page.waitForTimeout(230); await make(c.moves[i], black); }
    await phase('done');
    return c;
  };
  await page.getByRole('tab', { name: 'Tactics' }).click();
  assert.equal(await rating(), 800);
  const c0 = await current();
  assert(Math.abs(c0.rating - 740) < 60, `first puzzle suits an 800 player (${c0.rating})`);
  await shot('20-tactics');
  await solve(); await page.getByTestId('tactic-result').getByText('Solved', { exact: true }).waitFor();
  assert(await rating() > 800);
  await shot('21-solved');
  const ids = new Set([await turn.getAttribute('data-id')]);
  for (let i = 0; i < 6; i++) { await btn('Next puzzle').click(); await phase('solve'); ids.add(await turn.getAttribute('data-id')); await solve(); }
  assert.equal(ids.size, 7);
  ok(`tactics: 7 different puzzles solved from 800, rating now ${await rating()}`);
  const before = await rating();
  await btn('Next puzzle').click(); await current(); await btn('Hint').click(); await shot('22-hint');
  assert(await rating() < before); await btn('Show solution').click();
  await page.getByTestId('tactic-result').getByText('Solution').waitFor(); await page.waitForTimeout(3500);
  await page.getByRole('tab', { name: 'Retry misses (1)' }).click(); await solve();
  await page.getByRole('tab', { name: 'Retry misses (0)' }).waitFor(); await btn('Next puzzle').click(); await page.getByText('Nothing left to review').waitFor();
  await page.getByRole('tab', { name: 'New puzzles' }).click(); await phase('solve');
  ok('hint lowers the rating, missed puzzle comes back and clears');
  await page.getByLabel('Theme').selectOption('fork'); await phase('intro'); await solve();
  await page.getByTestId('tactic-result').getByText(/Themes:.*fork/).waitFor(); await shot('23-fork');
  const kept = await rating();
  await btn('Analyze').click(); await page.getByTestId('engine').waitFor();
  await page.reload(); await page.getByRole('tab', { name: 'Tactics' }).click(); assert.equal(await rating(), kept);
  await page.getByRole('button', { name: 'Change level or start over' }).click(); await page.getByLabel('Starting rating').fill('1500'); await btn('Start at 1500').click();
  await phase('solve'); assert.equal(await rating(), 1500);
  ok('theme training, analyze, saved rating, change level');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300); if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/24-mobile-tactics.png`, fullPage: true });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'tactics fits a phone');
  await page.getByRole('tab', { name: 'Analyze' }).click();
  await btn('Analysis settings').click(); await page.getByLabel(/Engine depth/).fill('14'); await btn('Close').click();
  await page.getByRole('button', { name: 'Import PGN' }).click(); await page.getByRole('dialog').getByRole('tab', { name: 'Saved games' }).click();
  await page.getByRole('button', { name: /^Paul Morphy vs/ }).click(); await page.getByTestId('accuracy').waitFor(); await shot('15-mobile');
  await tab('Moves'); await page.keyboard.press('ArrowRight');
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll on a phone');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/16-mobile-moves.png`, fullPage: true });
  ok('phone layout');
  assert.deepEqual(errors, []);
  ok('no console errors');
} catch (e) {
  if (process.env.SHOTS) await browser.contexts()[0]?.pages()[0]?.screenshot({ path: `${process.env.SHOTS}/fail.png` });
  console.error(errors);
  throw e;
} finally {
  await browser.close();
  server.kill();
}
