import { describe, expect, it } from "vitest";
import { type Models, readLines } from "../../src/ppocr/engine";
import { characters } from "../../src/ppocr/decode";
import { answers } from "./ppocr-steps";

const W = 640, H = 320;
/** A blue-white page (red 200, green 220, blue 250) with one black bar where the line is. */
const picture = () => {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const x = i % W, y = (i - x) / W, ink = x >= 100 && x < 400 && y >= 150 && y < 170;
    data.set(ink ? [0, 0, 0, 255] : [200, 220, 250, 255], i * 4);
  }
  return { data, width: W, height: H };
};
/** Models that mark given areas (in parts of the picture) as text and read "kat" everywhere. */
function models(areas: [number, number, number, number][]) {
  const seen: { detect?: [Float32Array, number, number]; strips: [Float32Array, number][] } = { strips: [] };
  const m: Models = {
    detect: async (input, width, height) => {
      seen.detect = [input, width, height];
      const map = new Float32Array(width * height);
      for (const [x0, y0, x1, y1] of areas) for (let y = Math.round(y0 * height); y < y1 * height; y++) for (let x = Math.round(x0 * width); x < x1 * width; x++) map[y * width + x] = 0.9;
      return map;
    },
    recognise: async (input, width) => { seen.strips.push([input, width]); return answers("kat"); },
  };
  return { m, seen };
}

describe("Reading the lines of a picture", () => {
  it("Finds a line, has it read and returns where it is", async () => {
    const { m, seen } = models([[0.15, 0.46, 0.63, 0.54]]), progress: [number, number][] = [];
    const [line, ...others] = await readLines(picture(), m, (done, all) => { progress.push([done, all]); });
    expect(others).toEqual([]);
    expect(characters(line.steps).map(c => c.text).join("")).toBe("kat");
    expect(line.box.cx).toBeCloseTo(250, -1); expect(line.box.cy).toBeCloseTo(160, -1);
    expect(progress).toEqual([[0, 1], [1, 1]]);
    // The bar is black in the middle of the strip; the paper around it is not ink.
    const middle = line.ink.top.length >> 1;
    expect(line.ink.top[middle]).toBeGreaterThan(20); expect(line.ink.bottom[middle]).toBeLessThan(52);
    // The model sees sizes it can take, with blue, green and red in this order.
    const [input, w, h] = seen.detect!;
    expect([w, h]).toEqual([448, 224]); expect(input).toHaveLength(3 * w * h);
    expect([input[0], input[w * h], input[2 * w * h]].map(v => Math.round(v * 100) / 100)).toEqual([(250 / 255 - 0.485) / 0.229, (220 / 255 - 0.456) / 0.224, (200 / 255 - 0.406) / 0.225].map(v => Math.round(v * 100) / 100));
    const [strip, width] = seen.strips[0];
    expect(strip).toHaveLength(3 * 48 * width);
    expect(strip[24 * width + (width >> 1)]).toBeCloseTo(-1, 1);
  });
  it("Fills up short lines, and counts columns by the part that was filled", async () => {
    const { m, seen } = models([[0.4, 0.45, 0.5, 0.55]]);
    const [line] = await readLines(picture(), m, () => {});
    expect(seen.strips[0][1]).toBe(320);
    expect(line.ink.top.length).toBeLessThan(320);
    expect(line.step).toBeCloseTo(320 / line.steps.length, 5);
  });
  it("Leaves out what stands upright, and reads nothing where there is no text", async () => {
    const { m, seen } = models([[0.4, 0.1, 0.45, 0.9]]);
    expect(await readLines(picture(), m, () => {})).toEqual([]);
    expect(seen.strips).toEqual([]);
    expect(await readLines(picture(), models([]).m, () => {})).toEqual([]);
  });
});
