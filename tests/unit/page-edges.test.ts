import { expect, it } from "vitest";
import { openPageFrame } from "../../src/page-edges";

it("leaves a textured photo alone when there is no distinct page outline", () => {
  const cols = 170, rows = 250, data = new Uint8Array(cols * rows * 4);
  let seed = 1342;
  for (let i = 0; i < data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const shade = seed >>> 26;
    data.set([140 + shade, 100 + shade, 70 + shade, 255], i);
  }
  expect(openPageFrame({ cols, rows, data })).toBeNull();
});
