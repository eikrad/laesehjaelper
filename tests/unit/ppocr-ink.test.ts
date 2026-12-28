import { describe, expect, it } from "vitest";
import { inkExtent, inkOf, type Ink } from "../../src/ppocr/ink";

const H = 72;
/** A strip of paper with dark bars: from column, up to column, from row, up to row. */
function strip(w: number, bars: [number, number, number, number][], paper: (x: number) => number = () => 230, ink = 40): Uint8Array {
  const g = new Uint8Array(w * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < w; x++) g[y * w + x] = bars.some(([x0, x1, y0, y1]) => x >= x0 && x < x1 && y >= y0 && y < y1) ? ink : paper(x);
  return g;
}
/** Letters: upright strokes with gaps between them, from row 28 to 46. */
const letters = (from: number, n: number, y0 = 28, y1 = 46): [number, number, number, number][] => Array.from({ length: n }, (_, i) => [from + i * 9, from + i * 9 + 3, y0, y1]);
const extent = (g: Uint8Array, w: number, from = 0, to = w) => inkExtent(inkOf(g, w, H) as Ink, from, to);

describe("Where the ink of a word is", () => {
  it("Finds its first and last column and its height", () => {
    expect(extent(strip(120, letters(20, 6)), 120)).toEqual({ x0: 20, x1: 68, y0: 28, y1: 46 });
  });
  it("Looks only between the columns asked for", () => {
    const g = strip(200, [...letters(10, 5), ...letters(120, 4, 22, 46)]);
    expect(extent(g, 200, 0, 80)).toEqual({ x0: 10, x1: 49, y0: 28, y1: 46 });
    expect(extent(g, 200, 80, 200)).toEqual({ x0: 120, x1: 150, y0: 22, y1: 46 });
  });
  it("Is not misled by uneven light or by light print on dark", () => {
    expect(extent(strip(200, letters(20, 12), x => 250 - x * 0.6, 20), 200)).toEqual({ x0: 20, x1: 122, y0: 28, y1: 46 });
    expect(extent(strip(120, letters(20, 6), () => 50, 240), 120)).toEqual({ x0: 20, x1: 68, y0: 28, y1: 46 });
  });
  it("Takes a stem that fills more than half of its column for ink", () => {
    expect(extent(strip(120, [...letters(20, 5), [66, 70, 14, 54]]), 120)).toEqual({ x0: 20, x1: 70, y0: 14, y1: 54 });
  });
  it("Counts dots and rings above the letters, but not tails and stems of the lines above and below", () => {
    const g = strip(120, [...letters(20, 6), [38, 42, 18, 23], [50, 53, 0, 9], [30, 33, 64, H]]);
    expect(extent(g, 120)).toEqual({ x0: 20, x1: 68, y0: 18, y1: 46 });
  });
  it("Says so where there is no ink", () => {
    expect(extent(strip(100, []), 100)).toBeNull();
    expect(extent(strip(120, letters(20, 3)), 120, 70, 110)).toBeNull();
    expect(extent(strip(100, [[40, 43, 40, 42]]), 100)).toBeNull();   // A speck.
  });
});
