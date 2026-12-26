// Read a page several times and hand all readings to the layout (src/layout.ts), which combines them.
//
// Tesseract reacts to small changes of the picture: the same photo cropped a little tighter loses
// other words (#301). Each reading misses different words, so together they depend much less on the
// crop: the page as it is, then the flattened background at its own size, enlarged and reduced.
// Reading on only when the first two disagree was measured too, and left clearly more errors.

import { reliableWords } from "./layout";
import type { Box, OcrData } from "./types";

export type Reading = OcrData & { rotateRadians?: number };

export interface ReadingTools<Image> {
  read(image: Image, options: Record<string, unknown>): Promise<Reading>;
  /** The picture turned by an angle; the same picture for 0. */
  turn(image: Image, radians: number): Image;
  /** A copy with an even background (src/prep.ts). */
  flatten(image: Image): Image;
  resize(image: Image, factor: number): Image;
  /** Frees a picture made by flatten or resize. */
  release(image: Image): void;
  /** Whether the result is still wanted. */
  current(): boolean;
  /** Called before each pass, 0 to PASSES - 1. */
  pass(index: number): void;
}

const SPARSE_TEXT = { tessedit_pageseg_mode: "11" }; // Tesseract PSM.SPARSE_TEXT: independent captions among illustrations.
const SIZES = [1, 1.5, 0.7];
export const PASSES = 1 + SIZES.length;
/** About 9°. Cropped pages are nearly straight; a larger estimate often comes from lines in a picture. */
const LARGE_ANGLE = 0.15;

/** The same result for a picture `factor` times as large. The result given is not changed. */
function resized(data: Reading, factor: number): Reading {
  if (factor === 1 || !data.blocks) return data;
  const box = (b: Box): Box => ({ x0: b.x0 * factor, y0: b.y0 * factor, x1: b.x1 * factor, y1: b.y1 * factor });
  return {
    ...data, blocks: data.blocks.map(b => ({
      ...b, paragraphs: b.paragraphs?.map(p => ({
        ...p, lines: p.lines?.map(l => ({
          ...l, bbox: box(l.bbox), words: (l.words || []).map(w => ({
            ...w, bbox: box(w.bbox), symbols: w.symbols?.map(s => ({ ...s, bbox: box(s.bbox) })),
          })),
        })),
      })),
    })),
  };
}

/** All readings of a page, with positions in the picture turned by `angle`; null once it is not wanted any more. */
export async function takeReadings<Image>(image: Image, tools: ReadingTools<Image>): Promise<{ readings: Reading[]; angle: number } | null> {
  tools.pass(0);
  let first = await tools.read(image, { rotateAuto: true });
  if (!tools.current()) return null;
  let angle = first.rotateRadians || 0;
  if (Math.abs(angle) > LARGE_ANGLE) {
    // A wrong angle can cost the whole text, but a photo may really be tilted that much: the text decides.
    const unturned = await tools.read(image, {});
    if (!tools.current()) return null;
    if (reliableWords(unturned) >= reliableWords(first)) { first = unturned; angle = 0; }
  }
  const readings = [first];
  const flat = tools.flatten(tools.turn(image, angle));
  try {
    for (const size of SIZES) {
      tools.pass(readings.length);
      const picture = size === 1 ? flat : tools.resize(flat, size);
      try { readings.push(resized(await tools.read(picture, SPARSE_TEXT), 1 / size)); }
      finally { if (picture !== flat) tools.release(picture); }
      if (!tools.current()) return null;
    }
  } finally { tools.release(flat); }
  return { readings, angle };
}
