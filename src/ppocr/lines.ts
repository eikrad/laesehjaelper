// Where the lines of print are, and one line of the picture as a straight strip.
//
// The detection model gives a map of how likely each place belongs to a line of text. Every connected
// area of it is one line (or a part of one); its smallest rectangle, made larger again because the
// model marks only the core of the print, is what the recognition model reads.
// The limits are those of PaddleOCR's own detection for this model, except where a reason is given.

/** RGBA pixels, as in ImageData. */
export interface Picture { data: ArrayLike<number>; width: number; height: number }
/** A turned rectangle: its centre, its length along the line, its height, and its angle in radians. */
export interface LineBox { cx: number; cy: number; w: number; h: number; angle: number }
type P = [number, number];

/** A place belongs to a line from this probability on. */
const TEXT = 0.2;
/** The mean probability of a rectangle that is surely text. */
const SURE = 0.45;
/** How much larger than its area a line is, as a share of area by half the outline. */
const GROW = 1.4;
/** Thinner areas, in places of the map, are specks. */
const THIN = 3;

/**
 * The part of the picture inside `box`, turned straight and brought to w × h pixels; `put` receives
 * each pixel. Where it is made smaller, pixels are averaged, unless `average` is false. Outside the
 * picture its edge goes on.
 */
export function sample(p: Picture, box: LineBox, w: number, h: number, put: (i: number, r: number, g: number, b: number) => void, average = true): void {
  const { data, width, height } = p, c = Math.cos(box.angle), s = Math.sin(box.angle), sx = box.w / w, sy = box.h / h;
  const n = average ? Math.max(1, Math.round(Math.max(sx, sy))) : 1, share = 1 / (n * n);
  const inside = (v: number, max: number): number => Math.min(max, Math.max(0, v));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const u = (x + (i + 0.5) / n) * sx - box.w / 2, v = (y + (j + 0.5) / n) * sy - box.h / 2;
      const px = inside(box.cx + u * c - v * s - 0.5, width - 1), py = inside(box.cy + u * s + v * c - 0.5, height - 1);
      const x0 = Math.floor(px), y0 = Math.floor(py), fx = px - x0, fy = py - y0;
      const right = x0 + 1 < width ? 4 : 0, down = y0 + 1 < height ? 4 * width : 0, at = (y0 * width + x0) * 4;
      const mix = (k: number): number => (data[k] * (1 - fx) + data[k + right] * fx) * (1 - fy) + (data[k + down] * (1 - fx) + data[k + down + right] * fx) * fy;
      r += mix(at); g += mix(at + 1); b += mix(at + 2);
    }
    put(y * w + x, r * share, g * share, b * share);
  }
}

/** The corners of the smallest convex outline around the points (Andrew's monotone chain). */
function hull(points: P[]): P[] {
  if (points.length < 3) return points;
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (ps: P[]): P[] => {
    const out: P[] = [];
    for (const p of ps) {
      while (out.length > 1) {
        const a = out[out.length - 2], b = out[out.length - 1];
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(points), ...half([...points].reverse())];
}

/** The smallest rectangle around the points. One of its sides lies on a side of their outline. */
function smallestBox(points: P[]): LineBox {
  const corners = hull(points);
  let best: LineBox = { cx: 0, cy: 0, w: Infinity, h: Infinity, angle: 0 };
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % corners.length];
    // Print runs from left to right: the side nearest to level is its length.
    let angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    angle -= Math.round(angle / (Math.PI / 2)) * (Math.PI / 2);
    const c = Math.cos(angle), s = Math.sin(angle), us = corners.map(([x, y]) => x * c + y * s), vs = corners.map(([x, y]) => y * c - x * s);
    const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs);
    if ((u1 - u0) * (v1 - v0) >= best.w * best.h) return;
    const u = (u0 + u1) / 2, v = (v0 + v1) / 2;
    best = { cx: u * c - v * s, cy: u * s + v * c, w: u1 - u0, h: v1 - v0, angle };
  });
  return best;
}

/** The lines in a map of w × h places, in pixels of a picture that is sx and sy times as large. */
export function lineBoxes(map: ArrayLike<number>, w: number, h: number, sx: number, sy: number): LineBox[] {
  const seen = new Uint8Array(w * h), out: LineBox[] = [];
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || !(map[start] > TEXT)) continue;
    // The first and last place of each row are enough for the outline.
    const left = new Map<number, number>(), right = new Map<number, number>(), todo = [start];
    seen[start] = 1;
    for (let i = todo.pop(); i !== undefined; i = todo.pop()) {
      const x = i % w, y = (i - x) / w;
      left.set(y, Math.min(x, left.get(y) ?? x)); right.set(y, Math.max(x, right.get(y) ?? x));
      for (let ny = Math.max(0, y - 1); ny <= Math.min(h - 1, y + 1); ny++) for (let nx = Math.max(0, x - 1); nx <= Math.min(w - 1, x + 1); nx++) {
        const next = ny * w + nx;
        if (!seen[next] && map[next] > TEXT) { seen[next] = 1; todo.push(next); }
      }
    }
    const box = smallestBox([...left, ...right].map(([y, x]): P => [x, y]));
    if (!(Math.min(box.w, box.h) >= THIN) || meanInside(map, w, h, box) < SURE) continue;
    const more = GROW * box.w * box.h / (box.w + box.h), c = Math.cos(box.angle), s = Math.sin(box.angle);
    out.push({ cx: (box.cx + 0.5) * sx, cy: (box.cy + 0.5) * sy, w: (box.w + more) * sx, h: (box.h + more) * sy, angle: Math.atan2(s * sy, c * sx) });
  }
  return out;
}

function meanInside(map: ArrayLike<number>, w: number, h: number, box: LineBox): number {
  const c = Math.cos(box.angle), s = Math.sin(box.angle);
  const rx = (box.w * c + Math.abs(box.h * s)) / 2, ry = (Math.abs(box.w * s) + box.h * c) / 2;
  let sum = 0, n = 0;
  for (let y = Math.max(0, Math.floor(box.cy - ry)); y <= Math.min(h - 1, box.cy + ry); y++) for (let x = Math.max(0, Math.floor(box.cx - rx)); x <= Math.min(w - 1, box.cx + rx); x++) {
    const dx = x - box.cx, dy = y - box.cy;
    if (Math.abs(dx * c + dy * s) > box.w / 2 || Math.abs(dy * c - dx * s) > box.h / 2) continue;
    sum += map[y * w + x]; n++;
  }
  return n ? sum / n : 0;
}
