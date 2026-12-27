import { describe, expect, it, vi } from "vitest";
import { openPageFrame } from "../../src/page-edges";
import { loadCv } from "./opencv";

const cv = await loadCv();
const TABLE = [165, 117, 72], PAPER = [225, 200, 155];
const dark = (colour: number[], k: number) => colour.map(c => c * k);

/** Corners found in a self-made photo of the size the search works with, given as a colour for each pixel. */
function find(colour: (x: number, y: number) => number[], cols = 280, rows = 500) {
  const photo = new cv.Mat(rows, cols, cv.CV_8UC4);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) photo.data.set([...colour(x, y), 255], (y * cols + x) * 4);
  try {
    return openPageFrame(cv, photo)?.corners ?? null;
  } finally { photo.delete(); }
}

it("leaves a textured photo alone when there is no distinct page outline", () => {
  let seed = 1342;
  expect(find(() => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const shade = seed >>> 26;
    return [140 + shade, 100 + shade, 70 + shade];
  }, 170, 250)).toBeNull();
});

it("Does not even search a photo that is too small to tell edges apart", () => {
  const search = (cols: number) => () => openPageFrame(null, { cols, rows: 200, data: new Uint8Array(cols * 800) });
  expect(search(59)()).toBeNull();
  expect(search(60)).toThrow();   // Here it would need OpenCV.
});

describe("What makes a line a page edge", () => {
  it("Changes in one direction along its whole length: a column of light and dark pictures does not", () => {
    // The page runs on to the right border of the photo.
    const corners = find((x, y) => y < 40 || y > 460 || x < 20 ? TABLE
      : x > 225 && x < 262 && y > 50 && y < 450 ? (Math.floor(y / 50) % 2 ? [255, 240, 205] : [150, 120, 80]) : PAPER);
    expect(corners).not.toBeNull();
    for (const i of [1, 2]) expect(corners![i][0]).toBe(279);
  });

  it("Is a step: the slope of a soft shadow beside a faint fold is not", () => {
    const corners = find((x, y) => {
      const shade = 1 - 0.45 * Math.max(0, Math.min(1, (x - 40) / 28));
      return dark(y < 40 || y > 460 || x > 262 ? TABLE : x < 13 ? dark(PAPER, 0.92) : PAPER, shade);
    });
    expect(corners).not.toBeNull();
    for (const i of [0, 3]) expect(Math.abs(corners![i][0] - 13)).toBeLessThanOrEqual(4);
  });

  it("Is long: a slanted line across the lower corner, of which half leaves the photo, is not", () => {
    const corners = find((x, y) => y < 40 || y > 460 || x > 262 ? TABLE : y > 325 && x < 2 + (y - 250) * 0.14 ? dark(PAPER, 0.88) : PAPER);
    expect(corners).not.toBeNull();
    for (const i of [0, 3]) expect(corners![i][0]).toBe(0);
  });

  it("Is the only one on its side: no suggestion when a second line is as clear as the fold", () => {
    const page = (second: number) => (x: number, y: number) => y < 40 || y > 460 || x < 20 ? TABLE
      : x > 263 ? dark(PAPER, 0.8 * second) : x >= 225 ? dark(PAPER, second) : PAPER;
    expect(find(page(1))).not.toBeNull();
    expect(find(page(0.85))).toBeNull();
  });

  it("Is the photo border only where the page runs on to it", () => {
    // The page leaves the photo on the right. In the second photo it ends before, with nothing but shade beside it.
    const page = (end: number) => (x: number, y: number) =>
      y < 40 || y > 460 || x < 20 ? TABLE : x < end ? PAPER : PAPER.map((c, i) => TABLE[i] + (c - TABLE[i]) * Math.max(0, 1 - (x - end) / 45));
    expect(find(page(280))).not.toBeNull();
    expect(find(page(222))).toBeNull();
  });
});

it("Frees its images even when OpenCV fails", () => {
  const made: { delete: ReturnType<typeof vi.fn> }[] = [];
  const mat = () => { const m = { delete: vi.fn() }; made.push(m); return m; };
  const failing = {
    Mat: Object.assign(function () { return mat(); }, { ones: mat }),
    morphologyEx: () => { throw new Error("out of memory"); },
  };
  expect(() => openPageFrame(failing, { cols: 100, rows: 100, data: new Uint8Array(40000) })).toThrow("out of memory");
  expect(made).toHaveLength(2);
  for (const m of made) expect(m.delete).toHaveBeenCalledOnce();
});
