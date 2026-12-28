/**
 * Detect bold text. Tesseract 5 (LSTM) does not provide font attributes, so we measure
 * the stroke width of each word in the image and compare it with the page baseline.
 */
import type { OcrData } from "./types";

/**
 * Typical stroke width in pixels, measured from horizontal ink runs in the crop.
 * Vertical strokes, present in most letters, yield their actual width this way.
 * `g` = grayscale (0 = black), row by row. Returns NaN when there is no contrast.
 */
export function strokeWidth(g: ArrayLike<number>, w: number, h: number): number {
  let lo = 255, hi = 0;
  for (let i = 0; i < w * h; i++) { const v = g[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
  if (hi - lo < 40) return NaN;
  const thr = (lo + hi) / 2;
  const runs: number[] = [];
  for (let y = 0; y < h; y++) {
    let run = 0;
    for (let x = 0; x <= w; x++) {
      const ink = x < w && g[y * w + x] < thr;
      if (ink) run++;
      else if (run) { runs.push(run); run = 0; }
    }
  }
  if (!runs.length) return NaN;
  // Mean of the middle half: robust to long crossbars, finer than an integer median
  runs.sort((a, b) => a - b);
  const mid = runs.slice(runs.length >> 2, Math.max((runs.length >> 2) + 1, (3 * runs.length) >> 2));
  return mid.reduce((x, y) => x + y, 0) / mid.length;
}

const MIN_WORDS = 6;    // too few words for a reliable comparison
const FACTOR = 1.5;     // stroke width above this median multiplier counts as bold (typically about twice as thick)

/** Identify bold words from stroke width relative to word height. NaN = not measured. */
export function boldFlags(ratios: number[]): boolean[] {
  const valid = ratios.filter((r) => Number.isFinite(r)).sort((a, b) => a - b);
  if (valid.length < MIN_WORDS) return ratios.map(() => false);
  const med = valid[valid.length >> 1];
  return ratios.map((r) => Number.isFinite(r) && r > med * FACTOR);
}

/** Measure boldness and mark the words of a page read from this picture. */
export function markBold(data: OcrData, canvas: HTMLCanvasElement) {
  const paras = (data.blocks || []).flatMap(b => b.paragraphs || []);
  const words = paras.flatMap(p => (p.lines || []).flatMap(l => l.words || []));
  // Reference size: median paragraph line height. Individual words or short lines without
  // ascenders or descenders are shorter and would otherwise appear bolder.
  const lineH = new Map<object, number>();
  for (const p of paras) {
    const hs = (p.lines || []).map(l => l.bbox.y1 - l.bbox.y0).sort((x, y) => x - y);
    const med = hs[hs.length >> 1] || 0;
    for (const l of p.lines || []) for (const w of l.words || []) lineH.set(w, med);
  }
  if (!words.length) return;
  const W = canvas.width, H = canvas.height;
  const px = canvas.getContext("2d")!.getImageData(0, 0, W, H).data;
  const ratios = words.map(w => {
    if (!/\p{L}{2,}/u.test(w.text) || w.confidence < 60) return NaN;
    const x0 = Math.max(0, Math.round(w.bbox.x0)), y0 = Math.max(0, Math.round(w.bbox.y0));
    const x1 = Math.min(W, Math.round(w.bbox.x1)), y1 = Math.min(H, Math.round(w.bbox.y1));
    const cw = x1 - x0, ch = y1 - y0;
    if (cw < 4 || ch < 6) return NaN;
    const g = new Uint8ClampedArray(cw * ch);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const i = ((y0 + y) * W + x0 + x) * 4;
      g[y * cw + x] = 0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2];
    }
    return strokeWidth(g, cw, ch) / (lineH.get(w) || ch);
  });
  boldFlags(ratios).forEach((b, i) => { words[i].bold = b; });
}
