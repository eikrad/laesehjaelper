// A photographed open book need not have a closed page contour. The gutter can fade
// into the picture halfway down. Look for four independently supported edges around
// the centre of a close, roughly upright photo when the contour search fails.
import type { Corners, Frame, Point } from "./types";

interface Edge { at: (along: number) => number }
interface Raster { data: Uint8Array; cols: number; rows: number }

function edgeVotes({ cols, rows, data }: Raster, vertical: boolean, along: number): Uint8Array {
  const depth = vertical ? cols : rows;
  // Average a short stretch along the edge. Grain in a tabletop can make every
  // individual pixel a transition, but has little contrast after this averaging.
  const profile = new Float32Array(depth * 3);
  const length = vertical ? rows : cols;
  const lo = Math.max(0, along - 3), hi = Math.min(length - 1, along + 3);
  for (let a = lo; a <= hi; a++) for (let d = 0; d < depth; d++) {
    const pixel = 4 * (vertical ? a * cols + d : d * cols + a);
    for (let c = 0; c < 3; c++) profile[3 * d + c] += data[pixel + c] / (hi - lo + 1);
  }
  const votes = new Uint8Array(depth);
  for (let d = 2; d < depth - 2; d++) {
    const centre = 3 * d;
    // The centre-to-side comparison also sees a thin crease on two pages of the same colour.
    let contrast = 0;
    for (let c = centre; c < centre + 3; c++) contrast = Math.max(contrast,
      Math.abs(profile[c - 6] - profile[c + 6]),
      Math.abs(profile[c] - (profile[c - 6] + profile[c + 6]) / 2));
    votes[d] = Math.min(contrast, 48);
  }
  return votes;
}

type Side = "left" | "right" | "top" | "bottom";

/** Fit a shallow curve to colour transitions in regularly spaced cross-sections.
 * Clip each vote so a dark stroke in an illustration cannot outweigh a long faint fold. */
function fitEdge(image: Raster, side: Side, start: number, end: number, anchorEnds = false): Edge | null {
  const vertical = side === "left" || side === "right", far = side === "right" || side === "bottom";
  const depth = vertical ? image.cols : image.rows;
  const from = far ? Math.floor(depth * 0.73) : 2, to = far ? depth - 3 : Math.ceil(depth * 0.27);
  const count = 40;
  const sections = Array.from({ length: count }, (_, i) => {
    const t = (i + 0.5) / count;
    return { t, votes: edgeVotes(image, vertical, Math.round(start + t * (end - start))) };
  });
  const span = end - start, maxTilt = Math.ceil(span * 0.14), maxBend = vertical ? 0 : Math.ceil(span * 0.075);
  let score = 0, best: Edge | null = null;
  for (let tilt = -maxTilt; tilt <= maxTilt; tilt += 2) {
    for (let bend = -maxBend; bend <= maxBend; bend += 2) {
      // Parameters describe the height at the middle of the chord, its slope and its sag.
      const offset = (t: number) => (t - 0.5) * tilt + 4 * t * (1 - t) * bend;
      const offsets = sections.map(s => Math.round(offset(s.t)));
      for (let d = from; d <= to; d++) {
        let sum = 0, hits = 0, first = 0, last = 0;
        for (let i = 0; i < count; i++) {
          const v = sections[i].votes[d + offsets[i]] || 0;
          sum += anchorEnds && (i < 6 || i >= count - 6) ? v * 3 : v;
          if (v >= 12) {
            hits++;
            if (i < 10) first++;
            if (i >= 30) last++;
          }
        }
        // A fold can vanish in the middle where both pages share one illustration.
        const supported = hits >= count * 0.55 || (vertical && first >= 7 && last >= 7);
        if (sum < count * 13 || !supported || first < 4 || last < 4 || sum <= score) continue;
        score = sum;
        best = { at: along => d + offset((along - start) / span) };
      }
    }
  }
  return best;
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

export function openPageFrame(image: Raster): Frame | null {
  const { cols: w, rows: h } = image;
  if (Math.min(w, h) < 60) return null;
  const left = fitEdge(image, "left", h * 0.10, h * 0.90);
  const right = fitEdge(image, "right", h * 0.10, h * 0.90);
  if (!left || !right) return null;
  const x0 = Math.max(left.at(0), left.at(h)) + 3, x1 = Math.min(right.at(0), right.at(h)) - 3;
  if (x1 - x0 < w * 0.5) return null;
  const top = fitEdge(image, "top", x0, x1), bottom = fitEdge(image, "bottom", x0, x1);
  if (!top || !bottom) return null;
  if (tableBetweenPages(image, top, bottom)) return null;
  // Intersect each shallow top/bottom curve with the sloping sides.
  const corner = (side: Edge, edge: Edge): Point => {
    let x = side.at(edge.at(w / 2));
    x = Math.max(0, Math.min(w - 1, side.at(edge.at(x))));
    return [x, Math.max(0, Math.min(h - 1, edge.at(x)))];
  };
  // At first the page height was unknown. Now give the ends of the side edges
  // extra weight: a diagonal outline inside a picture rarely continues to both corners.
  const refineSide = (edge: Edge, side: "left" | "right"): Edge => {
    const y0 = top.at(edge.at(h * 0.1)), y1 = bottom.at(edge.at(h * 0.9));
    const inset = (y1 - y0) * 0.025;
    return fitEdge(image, side, Math.max(0, y0 + inset), Math.min(h - 1, y1 - inset), true) ?? edge;
  };
  const leftSide = refineSide(left, "left"), rightSide = refineSide(right, "right");
  const corners: Corners = [corner(leftSide, top), corner(rightSide, top), corner(rightSide, bottom), corner(leftSide, bottom)];
  const mids = corners.map((a, i): Point => {
    const b = corners[(i + 1) % 4], x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2;
    return [x, i === 0 ? top.at(x) : i === 2 ? bottom.at(x) : y];
  }) as Corners;
  return { corners, mids };
}
