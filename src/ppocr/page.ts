// The lines read from a page, as the layout (src/layout.ts) and the rest of the app read a page:
// words with their positions in the picture turned straight.
import type { Box, OcrData, OcrLine } from "../types";
import { danishWord, withLoneO } from "./danish";
import { type Char, characters, splitWords, type Step } from "./decode";
import { type Ink, inkExtent } from "./ink";
import type { LineBox } from "./lines";

/** Rows of a line's strip that the recogniser reads: exactly the height of its box. */
export const READ_ROWS = 48;
/** Rows looked at for ink: also what is above and below the box, such as the ring of "å" and the tail of "g". */
export const INK_ROWS = 72;

/** One line as the worker returns it. `step`: columns of the strip per step of the recogniser. */
export interface ReadLine { box: LineBox; steps: Step[]; step: number; ink: Ink }

/** Lines read less surely than this on average are drawings. Any limit from 0.4 to 0.7 gave the same text (#307). */
const SURE_LINE = 0.5;
/** Smaller angles, in radians, are not worth drawing the page anew. */
const STRAIGHT = 0.005;
/** A larger angle (about 9°) must be shared, to within `ALIKE`, by half of the text in at least three lines. */
const LARGE = 0.15, ALIKE = 0.05;
/** Without ink a word reaches this many steps beyond the middle of its first and last letter … */
const BESIDE = 2.5;
/** … and leaves this share of the box free above and below. */
const FREE = 0.2;

const mean = (chars: Char[]): number => chars.reduce((sum, c) => sum + c.p, 0) / chars.length;

/** By how much the page is turned: the middle of its lines' angles, where long lines count for more. */
function tilt(lines: ReadLine[]): number {
  const long = lines.map(l => l.box).filter(b => b.w > 3 * b.h).sort((a, b) => a.angle - b.angle), half = long.reduce((sum, b) => sum + b.w, 0) / 2;
  let sum = 0;
  const angle = long.find(b => { sum += b.w; return sum >= half; })?.angle ?? 0;
  if (Math.abs(angle) < STRAIGHT) return 0;
  const alike = long.filter(b => Math.abs(b.angle - angle) < ALIKE);
  return Math.abs(angle) <= LARGE || (alike.length > 2 && alike.reduce((sum, b) => sum + b.w, 0) >= half) ? angle : 0;
}

/** `angle` is what the picture has to be turned by; the positions are those in the turned picture. `listed`: the Danish word list. */
export function toOcr(lines: ReadLine[], width: number, height: number, lang: string, listed: (w: string) => boolean): { angle: number; data: OcrData } {
  const danish = lang === "da", sure: { line: ReadLine; words: Char[][] }[] = [];
  for (const line of lines) {
    const chars = characters(line.steps), words = splitWords(danish ? withLoneO(chars, line.steps) : chars);
    if (words.length && mean(words.flat()) >= SURE_LINE) sure.push({ line, words });
  }
  const angle = 0 - tilt(sure.map(s => s.line)), cos = Math.cos(angle), sin = Math.sin(angle);
  /** The area around a part of a line's box in the turned picture; x and y are measured from the middle of the box. */
  const area = ({ box }: ReadLine, x0: number, y0: number, x1: number, y1: number): Box => {
    const c = Math.cos(box.angle), s = Math.sin(box.angle);
    const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([u, v]) => {
      const x = box.cx + u * c - v * s - width / 2, y = box.cy + u * s + v * c - height / 2;
      return [x * cos - y * sin + width / 2, x * sin + y * cos + height / 2];
    });
    const xs = corners.map(p => p[0]), ys = corners.map(p => p[1]), inside = (v: number, max: number) => Math.min(max, Math.max(0, v));
    // Whole pixels, outwards: nothing of a letter may stay behind when it is painted over.
    const low = (vs: number[], max: number) => inside(Math.floor(Math.min(...vs) + 0.01), max), high = (vs: number[], max: number) => inside(Math.ceil(Math.max(...vs) - 0.01), max);
    return { x0: low(xs, width), y0: low(ys, height), x1: high(xs, width), y1: high(ys, height) };
  };

  const read = sure.map(({ line, words }) => {
    const { box, step, ink } = line, columns = ink.top.length, across = box.w / columns, along = box.h / READ_ROWS;
    const x = (column: number) => column * across - box.w / 2, y = (row: number) => (row - ink.rows / 2) * along;
    // Between two words the border lies half-way between their nearest letters.
    const borders = [0, ...words.slice(1).map((w, i) => Math.round((words[i][words[i].length - 1].mid + w[0].mid) / 2 * step)), columns];
    const placed = words.map((chars, i) => {
      const e = inkExtent(ink, borders[i], borders[i + 1]);
      const from = Math.max(0, chars[0].mid - BESIDE) * step, to = Math.min(columns, (chars[chars.length - 1].mid + BESIDE) * step), free = (0.5 - FREE) * box.h;
      return {
        text: danish ? danishWord(chars, line.steps, listed) : chars.map(c => c.text).join(""), confidence: 100 * mean(chars),
        bbox: e ? area(line, x(e.x0), y(e.y0), x(e.x1), y(e.y1)) : area(line, x(from), -free, x(to), free),
      };
    }).filter(({ bbox: b }) => b.x1 > b.x0 && b.y1 > b.y0);
    const { y0: middle } = area(line, 0, 0, 0, 0), free = (0.5 - FREE) * box.h;
    return { words: placed, bbox: area(line, -box.w / 2, -free, box.w / 2, free), middle, h: 2 * free };
  }).filter(l => l.words.length).sort((a, b) => a.middle - b.middle);

  // The parts of one printed line are found separately. The layout parts a line again at wide gaps.
  const rows: (typeof read)[] = [];
  for (const l of read) {
    const beside = (k: typeof l) => Math.abs(k.middle - l.middle) < 0.4 * Math.min(k.h, l.h) && (k.bbox.x1 <= l.bbox.x0 + 0.3 * l.h || l.bbox.x1 <= k.bbox.x0 + 0.3 * l.h);
    const row = rows.find(r => r.every(beside));
    if (row) row.push(l); else rows.push([l]);
  }
  const out = rows.map((row): OcrLine => {
    row.sort((a, b) => a.bbox.x0 - b.bbox.x0);
    const words = row.flatMap(l => l.words), min = (f: (b: Box) => number) => Math.min(...row.map(l => f(l.bbox)));
    return { text: words.map(w => w.text).join(" "), words, bbox: { x0: min(b => b.x0), y0: min(b => b.y0), x1: -min(b => -b.x1), y1: -min(b => -b.y1) } };
  });
  // Each line is a block of its own: a heading's strokes are then compared with its own height (src/bold.ts).
  return { angle, data: { text: out.map(l => l.text).join("\n"), blocks: out.map(l => ({ paragraphs: [{ lines: [l] }] })) } };
}
