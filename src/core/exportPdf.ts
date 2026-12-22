import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import pieceCss from 'chessground/assets/chessground.cburnett.css?inline';
import { CLASSES, type Game, type GameReview } from './types';
import { CLASS_LABEL, explainMove } from './explain';
import { formatScore, winPct } from './score';
import { endState, moveNumber } from './game';
import { parseBoard, PIECE_NAME } from './board';

const COLORS: Record<string, [number, number, number]> = {
  brilliant: [20, 140, 126], great: [52, 108, 168], best: [80, 125, 35], excellent: [98, 125, 35], good: [95, 110, 88],
  book: [146, 98, 54], inaccuracy: [160, 118, 0], mistake: [188, 92, 20], blunder: [195, 45, 32],
};

/** The standard PDF fonts only cover Latin-1. */
const latin = (s: string) => s.replace(/…/g, '...').replace(/[–—−]/g, '-').replace(/½/g, '1/2').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\xff]/g, '?');

let sprites: Promise<Map<string, HTMLImageElement>> | null = null;
function loadPieces() {
  return (sprites ??= (async () => {
    const out = new Map<string, HTMLImageElement>();
    const re = /\.([a-z]+)\.(white|black)\s*\{\s*background-image:\s*url\(["']?(data:[^"')]+)["']?\)/g;
    for (const m of pieceCss.matchAll(re)) {
      const img = new Image();
      img.src = m[3];
      await img.decode();
      out.set(`${m[2]}-${m[1]}`, img);
    }
    return out;
  })());
}

async function diagram(fen: string, uci: string, best: string | null, flipped: boolean): Promise<string> {
  const px = 50;
  const c = document.createElement('canvas');
  c.width = c.height = px * 8;
  const g = c.getContext('2d')!;
  const imgs = await loadPieces();
  const xy = (s: number): [number, number] => (flipped ? [7 - (s & 7), s >> 3] : [s & 7, 7 - (s >> 3)]);
  const idx = (n: string) => (n.charCodeAt(1) - 49) * 8 + n.charCodeAt(0) - 97;
  const b = parseBoard(fen);
  const marked = [idx(uci), idx(uci.slice(2))];
  for (let s = 0; s < 64; s++) {
    const [x, y] = xy(s);
    g.fillStyle = marked.includes(s) ? ((x + y) % 2 ? '#a9a63f' : '#dfd77a') : (x + y) % 2 ? '#7b9a71' : '#eceee0';
    g.fillRect(x * px, y * px, px, px);
    const p = b[s];
    const img = p && imgs.get(`${p.color === 'w' ? 'white' : 'black'}-${PIECE_NAME[p.type]}`);
    if (img) g.drawImage(img, x * px, y * px, px, px);
  }
  if (best) {
    const [ax, ay] = xy(idx(best)).map((v) => (v + 0.5) * px), [bx, by] = xy(idx(best.slice(2))).map((v) => (v + 0.5) * px);
    const t = Math.atan2(by - ay, bx - ax), h = 18;
    g.strokeStyle = g.fillStyle = 'rgba(46,110,30,0.85)';
    g.lineWidth = 8;
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx - h * Math.cos(t), by - h * Math.sin(t)); g.stroke();
    g.beginPath(); g.moveTo(bx, by);
    for (const d of [2.6, -2.6]) g.lineTo(bx + h * 1.4 * Math.cos(t + d), by + h * 1.4 * Math.sin(t + d));
    g.fill();
  }
  return c.toDataURL('image/jpeg', 0.9);
}

export async function exportPdf(game: Game, r: GameReview): Promise<Blob> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const L = 16, W = 178, H = 297;
  const end = endState(game);
  const text = (s: string, x: number, y: number, size = 10, bold = false, color = 30) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size).setTextColor(color);
    doc.text(latin(s), x, y);
  };
  const white = game.headers.White ?? 'White', black = game.headers.Black ?? 'Black';
  let y = 20;
  doc.setFont('helvetica', 'bold').setFontSize(17).setTextColor(30);
  for (const l of doc.splitTextToSize(latin(`${white} vs ${black}`), W) as string[]) { doc.text(l, L, y); y += 7.5; }
  const facts = [game.headers.Event, game.headers.Site, game.headers.Date?.replace(/\.\?\?/g, '')].filter(Boolean).join(', ');
  if (facts) { text(facts, L, y, 10, false, 95); y += 5.5; }
  text(`${end.result === '*' ? 'Unfinished' : `${end.result}, ${end.text}`}.${r.opening ? ` ${r.opening.eco} ${r.opening.name}.` : ''}`, L, y);
  y += 5.5;
  text(`${r.moves.length} moves analyzed by Stockfish 19 lite at depth ${r.depth}.`, L, y, 10, false, 95);
  y += 6;

  autoTable(doc, {
    startY: y, margin: { left: L, right: 210 - L - W }, theme: 'plain',
    head: [['', latin(white), latin(black)]],
    body: [
      ['Accuracy', ...[r.white, r.black].map((s) => s.accuracy?.toFixed(1) ?? '-')],
      ...CLASSES.map((c) => [CLASS_LABEL[c], String(r.white.counts[c]), String(r.black.counts[c])]),
    ],
    styles: { fontSize: 9.5, cellPadding: 1, textColor: 30 },
    headStyles: { fontStyle: 'bold', lineWidth: { bottom: 0.3 }, lineColor: 150 },
    columnStyles: { 0: { cellWidth: 45 }, 1: { cellWidth: 66 }, 2: { cellWidth: 66 } },
    didParseCell: (d) => {
      if (d.section !== 'body') return;
      if (d.row.index === 0) d.cell.styles.fontStyle = 'bold';
      else if (d.column.index === 0) d.cell.styles.textColor = COLORS[CLASSES[d.row.index - 1]];
    },
  });
  const lastY = () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  y = lastY() + 9;

  text("White's winning chances", L, y, 11, true);
  y += 3;
  const gh = 32, n = r.positions.length - 1;
  doc.setFillColor(70, 78, 68).rect(L, y, W, gh, 'F');
  const pts = r.positions.map((p, i) => [L + (i / n) * W, y + gh * (1 - winPct(p.score) / 100)]);
  doc.setFillColor(236, 238, 230);
  doc.lines([...pts.slice(1).map((p, i) => [p[0] - pts[i][0], p[1] - pts[i][1]] as [number, number]), [0, y + gh - pts[n][1]], [-W, 0]], pts[0][0], pts[0][1], [1, 1], 'F', true);
  doc.setDrawColor(134, 184, 79).setLineWidth(0.3).line(L, y + gh / 2, L + W, y + gh / 2);
  y += gh + 10;

  // Turning points: the costliest errors, plus brilliant moves.
  const key = r.moves.map((m, i) => ({ m, i })).filter(({ m }) => m.loss >= 10 || m.cls === 'brilliant')
    .sort((a, b) => b.m.loss - a.m.loss).slice(0, 8).sort((a, b) => a.i - b.i);
  if (key.length) {
    text('Key moments', L, y, 13, true);
    y += 5;
    for (const { m, i } of key) {
      const p = game.plies[i], e = explainMove(game, r, i);
      const size = 44;
      doc.setFont('helvetica', 'normal').setFontSize(10);
      const body = doc.splitTextToSize(latin([...e.why, ...e.missed].join(' ')), W - size - 6) as string[];
      const best = m.loss > 0 && e.bestLine ? (doc.splitTextToSize(latin(`Best: ${e.bestLine}`), W - size - 6) as string[]) : [];
      const h = Math.max(size, 11 + (body.length + best.length) * 4.6 + 2);
      if (y + h > H - 16) { doc.addPage(); y = 18; }
      doc.addImage(await diagram(p.after, p.uci, null, p.color === 'b'), 'JPEG', L, y, size, size);
      const x = L + size + 6;
      doc.setFont('helvetica', 'bold').setFontSize(11).setTextColor(...COLORS[m.cls]);
      doc.text(latin(`${moveNumber(p)} ${p.san}  ${CLASS_LABEL[m.cls]}`), x, y + 4);
      text(`${formatScore(r.positions[i].score)} to ${formatScore(r.positions[i + 1].score)}`, x, y + 9, 9, false, 95);
      doc.setFontSize(10).setTextColor(30).text(body, x, y + 15);
      if (best.length) doc.setTextColor(80, 125, 35).text(best, x, y + 16 + body.length * 4.6);
      y += h + 6;
    }
  }

  if (y > H - 70) { doc.addPage(); y = 18; }
  else y += 4;
  text('All moves', L, y, 13, true);
  const rows: { cells: string[]; w: number | null; b: number | null }[] = [];
  game.plies.forEach((p, i) => {
    const cells = [p.san, formatScore(r.positions[i + 1].score), CLASS_LABEL[r.moves[i].cls]].map(latin);
    if (p.color === 'w') rows.push({ cells: [p.before.split(' ')[5], ...cells, '', '', ''], w: i, b: null });
    else if (rows.length && rows[rows.length - 1].b === null) { rows[rows.length - 1].cells.splice(4, 3, ...cells); rows[rows.length - 1].b = i; }
    else rows.push({ cells: [p.before.split(' ')[5], '...', '', '', ...cells], w: null, b: i });
  });
  autoTable(doc, {
    startY: y + 4, margin: { left: L, right: 210 - L - W, bottom: 16, top: 16 }, theme: 'striped',
    head: [['Move', 'White', 'Eval', 'Label', 'Black', 'Eval', 'Label']],
    body: rows.map((x) => x.cells),
    styles: { fontSize: 9, cellPadding: 1.1, textColor: 30 }, headStyles: { fillColor: [62, 82, 50], textColor: 255 },
    didParseCell: (d) => {
      const i = d.section !== 'body' ? null : d.column.index === 3 ? rows[d.row.index].w : d.column.index === 6 ? rows[d.row.index].b : null;
      if (i !== null) d.cell.styles.textColor = COLORS[r.moves[i].cls];
    },
  });
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) { doc.setPage(i); text(`${i} / ${pages}`, L + W - 8, H - 8, 8, false, 120); }
  return doc.output('blob');
}
