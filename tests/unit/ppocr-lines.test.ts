import { describe, expect, it } from "vitest";
import { lineBoxes, sample, type LineBox } from "../../src/ppocr/lines";

/** A map of text probabilities with bars drawn into it: centre, length, height, angle. */
function map(w: number, h: number, bars: [number, number, number, number, number][]): Float32Array {
  const m = new Float32Array(w * h);
  for (const [cx, cy, bw, bh, a] of bars) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = x - cx, dy = y - cy, u = dx * Math.cos(a) + dy * Math.sin(a), v = dy * Math.cos(a) - dx * Math.sin(a);
    if (Math.abs(u) <= bw / 2 && Math.abs(v) <= bh / 2) m[y * w + x] = 0.9;
  }
  return m;
}
/** A picture (RGBA) from a grey value for every pixel. */
function picture(width: number, height: number, grey: (x: number, y: number) => number) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set([grey(x, y), grey(x, y), grey(x, y), 255], (y * width + x) * 4);
  return { data, width, height };
}

describe("Finding the lines of text", () => {
  it("Finds each printed line, a little larger than its marked area", () => {
    const boxes = lineBoxes(map(200, 100, [[100, 20, 120, 10, 0], [60, 60, 40, 10, 0]]), 200, 100, 2, 2);
    expect(boxes).toHaveLength(2);
    const [a, b] = boxes;
    expect(a.cx).toBeCloseTo(201, 0); expect(a.cy).toBeCloseTo(41, 0); expect(a.angle).toBeCloseTo(0, 5);
    expect(a.w).toBeGreaterThan(240); expect(a.w).toBeLessThan(275);
    expect(a.h).toBeGreaterThan(20); expect(a.h).toBeLessThan(50);
    expect(b.cy).toBeCloseTo(121, 0);
  });
  it("Measures the angle of a slanted line, also when the picture was reduced unevenly", () => {
    const [box] = lineBoxes(map(300, 200, [[150, 100, 200, 12, 0.2]]), 300, 200, 1, 1);
    expect(box.angle).toBeCloseTo(0.2, 1); expect(box.w / box.h).toBeGreaterThan(6);
    const [uneven] = lineBoxes(map(300, 200, [[150, 100, 200, 12, 0.2]]), 300, 200, 1, 2);
    expect(uneven.angle).toBeCloseTo(Math.atan(2 * Math.tan(box.angle)), 5);
  });
  it("Leaves out specks and areas that are not surely text", () => {
    const faint = map(100, 50, [[50, 25, 60, 10, 0]]).map(v => v * 0.3);
    expect(lineBoxes(faint, 100, 50, 1, 1)).toEqual([]);
    expect(lineBoxes(map(100, 50, [[50, 25, 2, 2, 0]]), 100, 50, 1, 1)).toEqual([]);
    expect(lineBoxes(new Float32Array(100), 10, 10, 1, 1)).toEqual([]);
  });
});

describe("Taking a line out of the picture", () => {
  const strip = (p: ReturnType<typeof picture>, box: LineBox, w: number, h: number) => { const out: number[] = []; sample(p, box, w, h, (i, r) => { out[i] = Math.round(r); }); return out; };
  it("Turns a slanted line straight", () => {
    // A dark line through the middle, at 0.3 rad.
    const p = picture(120, 120, (x, y) => (Math.abs((y - 60) * Math.cos(0.3) - (x - 60) * Math.sin(0.3)) < 4 ? 0 : 255));
    const out = strip(p, { cx: 60, cy: 60, w: 80, h: 24, angle: 0.3 }, 80, 24);
    for (const x of [2, 20, 40, 60, 77]) { expect(out[12 * 80 + x]).toBeLessThan(10); expect(out[2 * 80 + x]).toBeGreaterThan(245); expect(out[21 * 80 + x]).toBeGreaterThan(245); }
  });
  it("Averages when it reduces, so thin strokes do not vanish", () => {
    const stripes = picture(80, 80, x => (x % 2 ? 0 : 200));
    for (const v of strip(stripes, { cx: 40, cy: 40, w: 80, h: 80, angle: 0 }, 20, 20)) expect(Math.abs(v - 100)).toBeLessThan(15);
  });
  it("Continues the edge of the picture outside it", () => {
    expect(strip(picture(10, 10, () => 70), { cx: 0, cy: 0, w: 20, h: 20, angle: 0 }, 4, 4)).toEqual(new Array(16).fill(70));
  });
});
