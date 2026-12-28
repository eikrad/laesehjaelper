// Where the ink is in the strip of one line.
//
// The recogniser knows in which narrow step it read a character, but not where the character begins,
// ends, or how high it is. The old text must be painted over completely and the picture beside it
// kept, so each word gets the exact area of its ink.

/** First inked row, and the row after the last one, of every column; an empty column has top >= bottom. */
export interface Ink { top: Uint8Array; bottom: Uint8Array; rows: number }
export interface Extent { x0: number; x1: number; y0: number; y1: number }

/** Contrast below this is paper, grain or a shadow. */
const FAINT = 20;
/** Columns to both sides that help to tell the paper of a column. */
const AROUND = 16;
/** Smaller spots are specks. */
const SPECK = 4;
/** What touches the edge of the strip and keeps to its outer part belongs to another line. */
const OUTER = 0.3;
/** Flatter ink, as a share of the rows, is a line or the shadow of one, not a word. */
const FLAT = 0.1;

const median = (values: number[]): number => values.sort((a, b) => a - b)[values.length >> 1];

export function inkOf(grey: ArrayLike<number>, w: number, rows: number): Ink {
  // Ink is what differs from the paper, darker or lighter. Print covers less than half of most columns,
  // so the paper is the middle value of a column; its neighbours outvote it where a tall stem covers more.
  const middle = Array.from({ length: w }, (_, x) => median(Array.from({ length: rows }, (_, y) => grey[y * w + x])));
  const paper = middle.map((_, x) => median(middle.slice(Math.max(0, x - AROUND), x + AROUND + 1)));
  const contrast = Uint8Array.from({ length: w * rows }, (_, i) => Math.min(255, Math.abs(grey[i] - paper[i % w])));
  const limit = Math.max(FAINT, threshold(contrast));

  const seen = new Uint8Array(w * rows), top = new Uint8Array(w).fill(rows), bottom = new Uint8Array(w);
  for (let start = 0; start < contrast.length; start++) {
    if (seen[start] || contrast[start] <= limit) continue;
    const spot = [start];
    let y0 = rows, y1 = 0;
    seen[start] = 1;
    for (let k = 0; k < spot.length; k++) {
      const x = spot[k] % w, y = (spot[k] - x) / w;
      y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (let ny = Math.max(0, y - 1); ny <= Math.min(rows - 1, y + 1); ny++) for (let nx = Math.max(0, x - 1); nx <= Math.min(w - 1, x + 1); nx++) {
        const next = ny * w + nx;
        if (!seen[next] && contrast[next] > limit) { seen[next] = 1; spot.push(next); }
      }
    }
    const centre = (y0 + y1) / 2 / rows, atEdge = y0 === 0 || y1 === rows - 1;
    if (spot.length < SPECK || (atEdge && (centre < OUTER || centre > 1 - OUTER))) continue;
    if (y0 === 0 && y1 === rows - 1 && spot.length > rows * rows) continue;   // A picture or a dark border.
    for (const i of spot) { const x = i % w, y = (i - x) / w; top[x] = Math.min(top[x], y); bottom[x] = Math.max(bottom[x], y + 1); }
  }
  return { top, bottom, rows };
}

/** The value that parts two groups best (Otsu 1979, doi:10.1109/TSMC.1979.4310076). */
function threshold(values: Uint8Array): number {
  const count = new Float64Array(256);
  for (const v of values) count[v]++;
  const all = values.length, sum = count.reduce((s, n, v) => s + n * v, 0);
  let below = 0, sumBelow = 0, best = 0, at = 0;
  for (let v = 0; v < 256; v++) {
    below += count[v]; sumBelow += v * count[v];
    if (!below || below === all) continue;
    const apart = sumBelow / below - (sum - sumBelow) / (all - below), score = below * (all - below) * apart * apart;
    if (score > best) { best = score; at = v; }
  }
  return at;
}

/** The area of the ink in the columns from `from` up to `to`; null without any. */
export function inkExtent(ink: Ink, from: number, to: number): Extent | null {
  const e = { x0: -1, x1: -1, y0: ink.rows, y1: 0 };
  for (let x = Math.max(0, from); x < Math.min(ink.top.length, to); x++) {
    if (ink.top[x] >= ink.bottom[x]) continue;
    if (e.x0 < 0) e.x0 = x;
    e.x1 = x + 1; e.y0 = Math.min(e.y0, ink.top[x]); e.y1 = Math.max(e.y1, ink.bottom[x]);
  }
  return e.x0 < 0 || e.y1 - e.y0 < FLAT * ink.rows ? null : e;
}
