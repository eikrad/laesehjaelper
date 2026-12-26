import { describe, expect, it } from "vitest";
import { type Reading, type ReadingTools, takeReadings } from "../../src/ocr-readings";
import type { OcrData } from "../../src/types";

/** One line of words; every word is 40 × 20 pixels in the picture that was read. */
const reading = (text: string, rotateRadians = 0, confidence = 95): Reading => {
  const words = text.split(" ").filter(Boolean).map((t, i) => {
    const bbox = { x0: i * 60, y0: 30, x1: i * 60 + 40, y1: 50 };
    return { text: t, confidence, bbox, symbols: [{ text: t[0], bbox: { ...bbox, x1: bbox.x0 + 10 } }] };
  });
  return { text, rotateRadians, blocks: words.length ? [{ paragraphs: [{ lines: [{ text, bbox: { x0: 0, y0: 30, x1: 400, y1: 50 }, words }] }] }] : [] };
};

/** Pictures are their own description, so the calls show what was read. */
function tools(answers: (image: string, options: Record<string, unknown>) => Reading) {
  const read: string[] = [], passes: number[] = [], released: string[] = [];
  const t: ReadingTools<string> = {
    read: async (image, options) => { read.push(image); return answers(image, options); },
    turn: (image, angle) => angle ? `${image} turned ${angle}` : image,
    flatten: image => `flat(${image})`,
    resize: (image, k) => `${image} x${k}`,
    release: image => { released.push(image); },
    current: () => true,
    pass: n => { passes.push(n); },
  };
  return { t, read, passes, released };
}
const firstWord = (d: OcrData) => d.blocks![0].paragraphs![0].lines![0].words[0];

describe("Reading a page several times", () => {
  it("Reads the page as it is, then flattened at its own size, enlarged and reduced", async () => {
    const { t, read, passes, released } = tools(() => reading("Der bor en bjørn"));
    const result = await takeReadings("page", t);
    expect(read).toEqual(["page", "flat(page)", "flat(page) x1.5", "flat(page) x0.7"]);
    expect(result?.readings).toHaveLength(4);
    expect(passes).toEqual([0, 1, 2, 3]);
    expect(released).toEqual(["flat(page) x1.5", "flat(page) x0.7", "flat(page)"]);
  });

  it("Gives all positions in the picture at its own size, without changing the result it was given", async () => {
    const shared = reading("Der bor en bjørn");
    const { t } = tools(() => shared);
    const { readings } = (await takeReadings("page", t))!;
    const [asIs, flat, large, small] = readings.map(firstWord);
    expect(asIs.bbox).toEqual({ x0: 0, y0: 30, x1: 40, y1: 50 });
    expect(flat.bbox).toEqual(asIs.bbox);
    expect(large.bbox.y0).toBeCloseTo(20); expect(large.bbox.y1).toBeCloseTo(50 / 1.5);
    expect(large.symbols![0].bbox.x1).toBeCloseTo(10 / 1.5);
    expect(small.bbox.y0).toBeCloseTo(30 / 0.7);
    expect(readings[2].blocks![0].paragraphs![0].lines![0].bbox.x1).toBeCloseTo(400 / 1.5);
  });

  it("Straightens a tilted photo for the later readings", async () => {
    const { t, read } = tools((_, o) => reading("Der bor en bjørn", o.rotateAuto ? 0.1 : 0));
    const result = await takeReadings("page", t);
    expect(result?.angle).toBe(0.1);
    expect(read).toEqual(["page", "flat(page turned 0.1)", "flat(page turned 0.1) x1.5", "flat(page turned 0.1) x0.7"]);
  });

  it("Does not lose the text to a wrong angle", async () => {
    const { t, read } = tools((_, o) => o.rotateAuto ? reading("", 0.88) : reading("Der bor en bjørn"));
    const result = await takeReadings("page", t);
    expect(result?.angle).toBe(0);
    expect(result?.readings[0].text).toBe("Der bor en bjørn");
    expect(read).toEqual(["page", "page", "flat(page)", "flat(page) x1.5", "flat(page) x0.7"]);
  });

  it("Keeps a large angle when the page reads better turned", async () => {
    const { t } = tools((_, o) => o.rotateAuto ? reading("Der bor en bjørn", -0.25) : reading("Dcr hjem", 0, 40));
    const result = await takeReadings("page", t);
    expect(result?.angle).toBe(-0.25);
    expect(result?.readings[0].text).toBe("Der bor en bjørn");
  });

  it("Stops, and frees its pictures, once the page has changed", async () => {
    const { t, read, released } = tools(() => reading("Der bor en bjørn"));
    t.current = () => read.length < 3;
    expect(await takeReadings("page", t)).toBeNull();
    expect(read).toHaveLength(3);
    expect(released).toEqual(["flat(page) x1.5", "flat(page)"]);
  });

  it("Frees its pictures when a reading fails", async () => {
    const { t, released } = tools(image => { if (image.endsWith("x1.5")) throw new Error("no memory"); return reading("Der bor"); });
    await expect(takeReadings("page", t)).rejects.toThrow("no memory");
    expect(released).toEqual(["flat(page) x1.5", "flat(page)"]);
  });

  it("Copes with a result without text blocks", async () => {
    const { t } = tools(() => ({ text: "Tekst", blocks: null }));
    const result = await takeReadings("page", t);
    expect(result?.angle).toBe(0);
    expect(result?.readings.map(r => r.blocks)).toEqual([null, null, null, null]);
  });
});
