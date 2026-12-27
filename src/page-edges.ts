// A photographed open book need not have a closed page contour: the fold can fade away, and the
// page can leave the photo. Where the contour search fails, look for each of the four edges by itself.
// What makes a line a page edge:
// 1. It is long. Print is not: it disappears when the photo is closed along the edge.
// 2. It changes in the same direction, and in the same colour channel, over its whole length.
// 3. It is a step. The border of a soft shadow is a slope that goes on to both sides.
// 4. It is the only such line on its side of the photo. If another is as clear, make no suggestion.
// A side without an edge is the photo border only if the page visibly runs on to it.
//
// The limits below were measured on photos of four books from one phone (tests/measure/frames.ts),
// except where a reason is given. Lengths are pixels of the photo at 500 px on its longer side.
import type { CV } from "./pagedetect";
import type { Corners, Frame, Point } from "./types";

type Side = "left" | "right" | "top" | "bottom";
interface Raster { data: Uint8Array; cols: number; rows: number }
interface Edge {
  at: (along: number) => number;
  /** How much of the length shows the edge, 0 to 1, and the same for the clearest line elsewhere. */
  clear: number; rival: number;
  /** The colour channel that shows it best, and whether it gets lighter (1) or darker (-1) there. */
  channel: number; direction: number;
}

/** Print is removed by closing over this length: more than a line of print with its spacing. */
const PRINT = 31;
/** Average this far to both sides along the edge, so that the grain of a tabletop has little contrast. */
const GRAIN = 3;
/** A step is the difference this far to both sides: a slightly blurred edge still counts in full. */
const STEP = 3;
/** The slope of a shadow is measured this far to both sides, beyond the step itself. */
const AROUND = 10;
/** Levels of change that count in full, so that a dark stroke cannot outweigh a long faint fold. */
const FULL = 16;
/** Cross-sections per edge. */
const SECTIONS = 40;
/** An edge may leave the photo, but this share of its sections must lie inside. */
const IN_PHOTO = 0.7;
/** Pages fill the photo: each edge is looked for in this outer share of it. */
const OUTER = 0.27;
/** How far an edge may be tilted and bent, in shares of its length. Only a page's top and bottom bow. */
const TILT = 0.14, BEND = 0.075;
/** Try every fourth line first, then all lines around the best. */
const COARSE = 4;
/** Of lines that are equally clear, take the straighter one: loss per pixel of tilt and bend. */
const STRAIGHTER = 0.0005;
/** An edge shows on at least half of its length. */
const CLEAR = 0.5;
/** It is this much clearer than any other line; the page runs on to the photo border with the same margin. */
const MARGIN = 0.1;
/** Another line, not the same one slightly shifted: this share of the photo away. */
const ELSEWHERE = 0.05;
/** The page runs on to the photo border if its top and bottom edges show in this outermost share. */
const BORDER = 0.08;
/** A page is at least half as wide as the photo. */
const WIDTH = 0.5;

/** Signed steps across an edge at one place, for each depth and colour channel, from -1 to 1. */
function steps({ cols, rows, data }: Raster, vertical: boolean, along: number): Float32Array {
  const depth = vertical ? cols : rows, length = vertical ? rows : cols;
  const lo = Math.max(0, along - GRAIN), hi = Math.min(length - 1, along + GRAIN), full = (hi - lo + 1) * FULL;
  // The profile across the edge continues beyond the photo with its outermost colours.
  const profile = new Float32Array((depth + 2 * AROUND) * 3), first = AROUND * 3, end = first + depth * 3;
  for (let a = lo; a <= hi; a++) {
    let pixel = 4 * (vertical ? a * cols : a);
    for (let i = first; i < end; i += 3, pixel += vertical ? 4 : 4 * cols)
      for (let c = 0; c < 3; c++) profile[i + c] += data[pixel + c] / full;
  }
  for (let i = 0; i < first; i++) {
    profile[i] = profile[first + i % 3];
    profile[end + i] = profile[end - 3 + i % 3];
  }
  const out = new Float32Array(depth * 3);
  for (let q = 3 * STEP; q < (depth - STEP) * 3; q++) {
    const i = first + q, step = profile[i + 3 * STEP] - profile[i - 3 * STEP];
    const slope = (profile[i + 3 * AROUND] - profile[i - 3 * AROUND]) * STEP / AROUND;
    const steeper = slope * step > 0 ? Math.sign(step) * Math.max(0, Math.abs(step) - Math.abs(slope)) : step;
    out[q] = Math.max(-1, Math.min(1, steeper));
  }
  return out;
}

/** The clearest shallow curve on one side of the photo, between two places along that side. */
function fitEdge(image: Raster, side: Side, start: number, end: number): Edge {
  const vertical = side === "left" || side === "right", far = side === "right" || side === "bottom";
  const depth = vertical ? image.cols : image.rows, span = end - start;
  // The outermost pixels have no surroundings to compare with.
  const from = far ? Math.floor(depth * (1 - OUTER)) : 2, to = far ? depth - 3 : Math.ceil(depth * OUTER);
  const place = (i: number) => (i + 0.5) / SECTIONS;
  const sections = Array.from({ length: SECTIONS }, (_, i) => steps(image, vertical, Math.round(start + place(i) * span)));
  // Parameters describe the height at the middle of the chord, its slope and its sag.
  const offset = (t: number, tilt: number, bend: number) => (t - 0.5) * tilt + 4 * t * (1 - t) * bend;
  const maxTilt = Math.ceil(span * TILT), maxBend = vertical ? 0 : Math.ceil(span * BEND);
  let best = { d: from, tilt: 0, bend: 0, clear: 0, value: -Infinity, channel: 0, direction: 1 };
  const clearest = new Float32Array(depth);   // Of all lines with this height at the middle of their chord.
  const offsets = new Int32Array(SECTIONS), sum = [0, 0, 0];
  const search = (tilts: number[], bends: number[], d0: number, d1: number, stride: number, dStride: number) => {
    for (let tilt = tilts[0]; tilt <= tilts[1]; tilt += stride) for (let bend = bends[0]; bend <= bends[1]; bend += stride) {
      for (let i = 0; i < SECTIONS; i++) offsets[i] = Math.round(offset(place(i), tilt, bend));
      for (let d = d0; d <= d1; d += dStride) {
        let inPhoto = 0; sum.fill(0);
        for (let i = 0; i < SECTIONS; i++) {
          const at = d + offsets[i];
          if (at < 0 || at >= depth) continue;
          inPhoto++;
          for (let c = 0; c < 3; c++) sum[c] += sections[i][3 * at + c];
        }
        const channel = [1, 2].reduce((a, b) => Math.abs(sum[b]) > Math.abs(sum[a]) ? b : a, 0);
        const clear = Math.abs(sum[channel]) / Math.max(inPhoto, SECTIONS * IN_PHOTO);
        clearest[d] = Math.max(clearest[d], clear);
        const value = clear - STRAIGHTER * (Math.abs(tilt) + Math.abs(bend));
        if (value > best.value) best = { d, tilt, bend, clear, value, channel, direction: Math.sign(sum[channel]) };
      }
    }
  };
  search([-maxTilt, maxTilt], [-maxBend, maxBend], from, to, COARSE, 2);
  const near = (x: number) => [x - COARSE + 1, x + COARSE - 1];
  search(near(best.tilt), vertical ? [0, 0] : near(best.bend), Math.max(from, best.d - 2), Math.min(to, best.d + 2), 1, 1);
  const { d, tilt, bend, clear, channel, direction } = best;
  const rival = clearest.reduce((most, c, i) => Math.abs(i - d) > depth * ELSEWHERE ? Math.max(most, c) : most, 0);
  return { at: along => d + offset((along - start) / span, tilt, bend), clear, rival, channel, direction };
}

/** Is another line nearly as clear? */
const doubtful = (edge: Edge) => edge.clear - edge.rival < MARGIN;

/** Does a top or bottom edge go on over this stretch of the photo? */
function runsOn(image: Raster, edge: Edge, x0: number, x1: number): boolean {
  let sum = 0, count = 0;
  for (let x = Math.ceil(x0); x < x1; x += 2, count++) {
    const across = steps(image, false, x), y = Math.round(edge.at(x));
    sum += Math.max(0, ...[y - 1, y, y + 1].map(d => edge.direction * (across[3 * d + edge.channel] ?? 0)));
  }
  return sum >= count * (CLEAR + MARGIN);
}

function tableBetweenPages(image: Raster, top: Edge, bottom: Edge): boolean {
  const { cols: w, rows: h } = image;
  // Two separate sheets can vote for the same top and bottom curves. Check for
  // a strip of exposed tabletop running through the middle of the proposed page.
  let gap = 0;
  for (let x = Math.ceil(w * 0.4); x < w * 0.6; x++) {
    const y0 = Math.max(0, Math.round(top.at(x)) - 6), y1 = Math.min(h - 1, Math.round(bottom.at(x)) + 6);
    const outside = (y0 * w + x) * 4;
    let matches = 0;
    for (let i = 1; i <= 12; i++) {
      const sample = (Math.round(y0 + (y1 - y0) * i / 12) * w + x) * 4;
      if ([0, 1, 2].every(c => Math.abs(image.data[outside + c] - image.data[sample + c]) < 12)) matches++;
    }
    gap = matches >= 11 ? gap + 1 : 0;
    if (gap >= w * 0.035) return true;
  }
  return false;
}

/** The page's frame. `across` and `along`: the photo without print, for its left and right and for its top and bottom edges. */
function frameOf(image: Raster, across: Raster, along: Raster): Frame | null {
  const { cols: w, rows: h } = image;
  // Top and bottom first, where the page certainly is; between them the sides; then top and bottom from side to side.
  const middle = (["top", "bottom"] as const).map(side => fitEdge(along, side, w * 0.2, w * 0.8));
  if (middle.some(edge => edge.clear < CLEAR)) return null;
  const y0 = middle[0].at(w / 2) + h * 0.02, y1 = middle[1].at(w / 2) - h * 0.02;
  const [left, right] = (["left", "right"] as const).map(side => fitEdge(across, side, y0, y1));
  const noLeft = left.clear < CLEAR, noRight = right.clear < CLEAR;
  if (noLeft && noRight) return null;
  if ((!noLeft && doubtful(left)) || (!noRight && doubtful(right))) return null;
  const leftAt = noLeft ? () => 0 : left.at, rightAt = noRight ? () => w - 1 : right.at;
  const x0 = Math.max(2, leftAt(y0), leftAt(y1)) + 3, x1 = Math.min(w - 3, rightAt(y0), rightAt(y1)) - 3;
  if (x1 - x0 < w * WIDTH) return null;
  const top = fitEdge(along, "top", x0, x1), bottom = fitEdge(along, "bottom", x0, x1);
  if (Math.min(top.clear, bottom.clear) < CLEAR) return null;
  // One of them may have a rival, such as a shadow. Two of each can be the page and a picture on it.
  if (doubtful(top) && doubtful(bottom)) return null;
  if (tableBetweenPages(image, top, bottom)) return null;
  if (noLeft && ![top, bottom].every(edge => runsOn(along, edge, 0, w * BORDER))) return null;
  if (noRight && ![top, bottom].every(edge => runsOn(along, edge, w * (1 - BORDER), w))) return null;
  // Intersect each shallow top/bottom curve with the sloping sides.
  const corner = (side: Edge["at"], edge: Edge): Point => {
    const x = Math.max(0, Math.min(w - 1, side(edge.at(side(edge.at(w / 2))))));
    return [x, Math.max(0, Math.min(h - 1, edge.at(x)))];
  };
  const corners: Corners = [corner(leftAt, top), corner(rightAt, top), corner(rightAt, bottom), corner(leftAt, bottom)];
  const mids = corners.map((a, i): Point => {
    const b = corners[(i + 1) % 4], x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2;
    return [x, i === 0 ? top.at(x) : i === 2 ? bottom.at(x) : y];
  }) as Corners;
  return { corners, mids };
}

/** Look for four separate page edges in a photo of 500 px (an OpenCV image, RGBA). */
export function openPageFrame(cv: CV, image: Raster): Frame | null {
  if (Math.min(image.cols, image.rows) < 60) return null;
  const mats: { delete: () => void }[] = [];
  try {
    const withoutPrint = (width: number, height: number): Raster => {
      const kernel = cv.Mat.ones(height, width, cv.CV_8U); mats.push(kernel);
      const closed = new cv.Mat(); mats.push(closed);
      cv.morphologyEx(image, closed, cv.MORPH_CLOSE, kernel);
      return closed;
    };
    return frameOf(image, withoutPrint(1, PRINT), withoutPrint(PRINT, 1));
  } finally {
    mats.forEach(m => m.delete());
  }
}
