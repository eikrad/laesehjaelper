// Reads the lines of a page picture with the two PP-OCR models: one finds the lines, one reads them.
// Runs in a worker (src/ppocr/worker.ts), which supplies the models.
import { readSteps } from "./decode";
import { inkOf } from "./ink";
import { type LineBox, lineBoxes, type Picture, sample } from "./lines";
import { INK_ROWS, READ_ROWS, type ReadLine } from "./page";

export interface Models {
  /** Three planes of w × h values; answers with one probability per place. */
  detect(input: Float32Array, w: number, h: number): Promise<ArrayLike<number>>;
  /** Three planes of w × READ_ROWS values; answers with `classes` probabilities per step. */
  recognise(input: Float32Array, w: number): Promise<{ data: ArrayLike<number>; steps: number; classes: number }>;
}

/** Lines are looked for in a smaller picture. At full size it took twice as long and found no more (#307). */
const SCALE = 0.7;
/** The detection model takes multiples of this. */
const GRID = 32;
/** The recognition model was trained on strips at least this wide; shorter ones are filled up. */
const NARROW = 320;
/** Boxes this much higher than wide hold no line of text: none of 63 on 840 pictures did (#307). */
const UPRIGHT = 1.5;
/** What the detection model expects, for blue, green and red. */
const MEAN = [0.485, 0.456, 0.406], SPREAD = [0.229, 0.224, 0.225];

/** `progress` is called with the number of lines read and of all lines. */
export async function readLines(picture: Picture, models: Models, progress: (done: number, all: number) => void): Promise<ReadLine[]> {
  const size = (n: number) => Math.max(GRID, Math.round(n * SCALE / GRID) * GRID);
  const w = size(picture.width), h = size(picture.height), n = w * h, input = new Float32Array(3 * n);
  const whole: LineBox = { cx: picture.width / 2, cy: picture.height / 2, w: picture.width, h: picture.height, angle: 0 };
  const value = (v: number, plane: number) => (v / 255 - MEAN[plane]) / SPREAD[plane];
  sample(picture, whole, w, h, (i, r, g, b) => { input[i] = value(b, 0); input[n + i] = value(g, 1); input[2 * n + i] = value(r, 2); }, false);
  const boxes = lineBoxes(await models.detect(input, w, h), w, h, picture.width / w, picture.height / h).filter(b => b.h < UPRIGHT * b.w);
  progress(0, boxes.length);
  const lines: ReadLine[] = [];
  for (const box of boxes) {
    lines.push(await readLine(picture, box, models));
    progress(lines.length, boxes.length);
  }
  return lines;
}

async function readLine(picture: Picture, box: LineBox, models: Models): Promise<ReadLine> {
  const columns = Math.max(16, Math.ceil(READ_ROWS * box.w / box.h)), w = Math.max(NARROW, columns), n = w * READ_ROWS;
  const input = new Float32Array(3 * n), grey = new Uint8Array(columns * INK_ROWS), above = (INK_ROWS - READ_ROWS) / 2;
  sample(picture, { ...box, h: box.h * INK_ROWS / READ_ROWS }, columns, INK_ROWS, (i, r, g, b) => {
    grey[i] = 0.3 * r + 0.59 * g + 0.11 * b;
    const x = i % columns, row = (i - x) / columns - above;
    if (row < 0 || row >= READ_ROWS) return;
    const at = row * w + x;
    input[at] = b / 127.5 - 1; input[n + at] = g / 127.5 - 1; input[2 * n + at] = r / 127.5 - 1;
  });
  const { data, steps, classes } = await models.recognise(input, w);
  return { box, steps: readSteps(data, steps, classes), step: w / steps, ink: inkOf(grey, columns, INK_ROWS) };
}
