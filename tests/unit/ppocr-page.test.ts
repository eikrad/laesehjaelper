import { describe, expect, it } from "vitest";
import { cleanOcr, parasFromOcr } from "../../src/layout";
import { readSteps } from "../../src/ppocr/decode";
import type { Ink } from "../../src/ppocr/ink";
import type { LineBox } from "../../src/ppocr/lines";
import { type ReadLine, toOcr } from "../../src/ppocr/page";
import type { OcrLine } from "../../src/types";
import { answers } from "./ppocr-steps";

const STEP = 8, ROWS = 72;
/** A line as the worker returns it: every letter has ink in the two steps around its place, in rows 24 to 48. */
function line(text: string, at: Partial<LineBox> & { cx: number; cy: number }, how: { doubt?: Parameters<typeof answers>[1]; sure?: number; ink?: boolean } = {}): ReadLine {
  const a = answers(text, how.doubt, how.sure ?? 0.97), columns = a.steps * STEP, ink: Ink = { top: new Uint8Array(columns).fill(ROWS), bottom: new Uint8Array(columns), rows: ROWS };
  if (how.ink !== false) [...text].forEach((c, i) => { if (c !== " ") for (let x = (2 * i + 1) * STEP; x < (2 * i + 2) * STEP; x++) { ink.top[x] = 24; ink.bottom[x] = 48; } });
  return { box: { w: columns, h: 48, angle: 0, ...at }, steps: readSteps(a.data, a.steps, a.classes), step: STEP, ink };
}
const listed = (w: string) => w === "læs";
const page = (lines: ReadLine[], lang = "da") => toOcr(lines, 1000, 1000, lang, listed);
const lines = (r: ReturnType<typeof toOcr>): OcrLine[] => r.data.blocks!.flatMap(b => b.paragraphs!.flatMap(p => p.lines!));

describe("A page as the layout reads it", () => {
  it("Gives every word the exact area of its ink and how sure it is", () => {
    const [l] = lines(page([line("en kat", { cx: 500, cy: 300 })]));
    expect(l.text).toBe("en kat");
    // 13 steps of 8 pixels around the middle: from 448 to 552.
    expect(l.words.map(w => w.bbox)).toEqual([{ x0: 456, y0: 288, x1: 480, y1: 312 }, { x0: 504, y0: 288, x1: 544, y1: 312 }]);
    expect(l.words[0].confidence).toBeCloseTo(97, 1);
  });
  it("Falls back to where the letters were read if there is no ink, and stays inside the picture", () => {
    const [l] = lines(page([line("en kat", { cx: 40, cy: 10 }, { ink: false })]));
    for (const { bbox: b } of l.words) {
      expect(b.x0).toBeGreaterThanOrEqual(0); expect(b.y0).toBeGreaterThanOrEqual(0);
      expect(b.x1).toBeGreaterThan(b.x0); expect(b.y1).toBeGreaterThan(b.y0);
    }
    expect(l.words[0].bbox.x1).toBeLessThanOrEqual(l.words[1].bbox.x0 + STEP);
  });
  it("Leaves out what is outside the picture, unsure lines and empty ones", () => {
    expect(lines(page([line("en kat", { cx: 500, cy: -200 }), line("en kat", { cx: 500, cy: 300 }, { sure: 0.4 }), line("", { cx: 500, cy: 500 })]))).toEqual([]);
  });
  it("Turns a slanted page straight and says by how much", () => {
    const a = 0.1, r = page([line("det er en kat", { cx: 500, cy: 300, angle: a }), line("og en hund til", { cx: 490, cy: 400, angle: a }), line("nej", { cx: 100, cy: 700, angle: -0.3 })]);
    expect(r.angle).toBeCloseTo(-a, 5);
    const [first] = lines(r);
    for (const w of first.words) expect(w.bbox.y1 - w.bbox.y0).toBeLessThanOrEqual(30);
    expect(first.words[0].bbox.y0).toBeCloseTo(first.words[3].bbox.y0, 0);
  });
  it("Believes a large angle only if most of several lines agree: a title may slope across a picture", () => {
    const slope = (cy: number, angle = 0.3) => line("det er en kat", { cx: 500, cy, angle });
    expect(page([slope(300)]).angle).toBe(0);
    expect(page([slope(300), slope(400), slope(500, 0), slope(600, -0.2)]).angle).toBe(0);
    expect(page([slope(300), slope(400), slope(500)]).angle).toBeCloseTo(-0.3, 5);
  });
  it("Does not turn a page that is as good as straight", () => {
    const r = page([line("det er en kat", { cx: 500, cy: 300, angle: 0.004 })]);
    expect(r.angle).toBe(0);
    expect(page([]).angle).toBe(0);
  });
  it("Joins the parts of one printed line from left to right, and orders lines from top to bottom", () => {
    const r = page([line("nederst", { cx: 300, cy: 500 }), line("igen", { cx: 420, cy: 301 }), line("hun løb", { cx: 300, cy: 299 })]);
    expect(lines(r).map(l => l.text)).toEqual(["hun løb igen", "nederst"]);
    expect(r.data.text).toBe("hun løb igen\nnederst");
    // One above the other is two lines, even close together.
    expect(lines(page([line("over", { cx: 300, cy: 300 }), line("under", { cx: 300, cy: 330 })]))).toHaveLength(2);
  });
  it("Uses the Danish rules on Danish pages only", () => {
    const doubt = { 1: { "æ": 0.4 } }, at = { cx: 300, cy: 300 };
    expect(page([line("laes", at, { doubt })]).data.text).toBe("læs");
    expect(page([line("laes", at, { doubt })], "de").data.text).toBe("laes");
    expect(page([line("en _", at, { doubt: { 3: { "ø": 0.3 } } })]).data.text).toBe("en ø");
    expect(page([line("en _", at, { doubt: { 3: { "ø": 0.3 } } })], "en").data.text).toBe("en");
  });
  it("Makes paragraphs, short lines, dashes and syllable marks that the layout keeps", () => {
    const paras = parasFromOcr(page([
      line("Den lille kat", { cx: 300, cy: 100 }), line("fik lidt fisk.", { cx: 300, cy: 140 }),
      line("Nej!", { cx: 300, cy: 400 }), line("bo-e-de", { cx: 300, cy: 700 }), line("- Kom nu, sagde far", { cx: 400, cy: 900 }),
    ]).data);
    expect(paras.map(p => cleanOcr(p.raw))).toEqual(["Den lille kat fik lidt fisk.", "Nej!", "bo-e-de", "- Kom nu, sagde far"]);
  });
});
