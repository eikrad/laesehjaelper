// Measure the automatic page detection (#260) with your own photos:
//   node tests/measure/frames.ts [photo.jpg …] [--varied] [--draw=<folder outside the repository>]
// Photos and the real frames come from the git-ignored private-testbilder/<book>/pages.json (format: see readings.ts).
// A suggested frame is wrong if a part of its outline lies more than 4 % of the page's width or height inside the
// real one or more than 5 % outside, or if it cuts print of the page or takes in print of the facing page. For the
// print, a page can have two more fields, with a box [left, top, right, bottom] for every printed word:
//   "words": boxes on the page itself, "facing": boxes on the page beside it.
// Boxes from text recognition are often a little too large. Look at the ones reported and correct them.
// --varied also takes each photo smaller, darker, turned, mirrored, … so that a good result is not a coincidence.
// SLOWER=6 slows the processor down, LANES=1 gives undisturbed times.
import { chromium } from "@playwright/test";
import { build } from "esbuild";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Frame, Point } from "../../src/types.ts";

type Box = [number, number, number, number];
interface TestPage { photo: string; frame: Frame; words?: Box[]; facing?: Box[] }
interface Result { id: string; book: string; variant: string; verdict: "correct" | "none" | "wrong"; why: string; lost: number; ms: number }
/** How a photo is changed before the search: a CSS filter, and where each of its points [x, y] goes (canvas matrix). */
interface Variant { name: string; scale?: number; filter?: string; turn?: number; flip?: Point; trim?: boolean; noise?: boolean }

const INSIDE = 4, OUTSIDE = 5, SIDES = ["top", "right", "bottom", "left"];
const VARIANTS: Variant[] = [{ name: "original" }, { name: "smaller", scale: 0.6 }, { name: "darker", filter: "brightness(0.65)" },
  { name: "brighter", filter: "brightness(1.3)" }, { name: "turned right", turn: 2 }, { name: "turned left", turn: -2 },
  { name: "mirrored", flip: [-1, 1] }, { name: "upside down", flip: [1, -1] }, { name: "half the margin", trim: true },
  { name: "noise", noise: true }, { name: "warm light", filter: "sepia(0.4)" }];

const root = fileURLToPath(new URL("../../", import.meta.url)), photos = path.join(root, "private-testbilder");
const option = (name: string) => process.argv.find(a => a.startsWith(`--${name}`));
const only = process.argv.slice(2).filter(a => !a.startsWith("--")), draw = option("draw=")?.slice(7);
const pages = fs.globSync("*/pages.json", { cwd: photos }).sort().flatMap((f, i) =>
  (JSON.parse(fs.readFileSync(path.join(photos, f), "utf8")) as TestPage[]).map(p => {
    const book = String.fromCharCode(65 + i);   // The books have no names in a report.
    return { ...p, book, id: `${book}-${path.parse(p.photo).name}`, file: path.join(photos, path.dirname(f), p.photo) };
  })).filter(p => !only.length || only.includes(path.basename(p.file)));
if (!pages.length) throw new Error("No private-testbilder/<book>/pages.json found");

/** 33 points along each of the four curved edges. */
const outline = (f: Frame): Point[][] => f.corners.map((a, i) => {
  const b = f.corners[(i + 1) % 4], m = f.mids[i];
  return Array.from({ length: 33 }, (_, j): Point => {
    const t = j / 32, along = (k: 0 | 1) => (1 - t) * a[k] + t * b[k] + 4 * t * (1 - t) * (m[k] - (a[k] + b[k]) / 2);
    return [along(0), along(1)];
  });
});
const inside = (shape: Point[], [x, y]: Point) => shape.filter(([a, b], i) => {
  const [c, d] = shape[(i + 1) % shape.length];
  return (b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a;
}).length % 2 === 1;
const distance = ([x, y]: Point, line: Point[]) => Math.min(...line.slice(1).map(([c, d], i) => {
  const [a, b] = line[i], t = Math.max(0, Math.min(1, ((x - a) * (c - a) + (y - b) * (d - b)) / ((c - a) ** 2 + (d - b) ** 2 || 1)));
  return Math.hypot(a + t * (c - a) - x, b + t * (d - b) - y);
}));
const cornersOf = ([left, top, right, bottom]: Box): Point[] => [[left, top], [right, top], [right, bottom], [left, bottom]];

function judge(found: Frame | null, page: TestPage): Pick<Result, "verdict" | "why" | "lost"> {
  if (!found) return { verdict: "none", why: "", lost: 0 };
  const real = outline(page.frame), whole = real.flat(), shape = outline(found).flat();
  const length = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]), [tl, tr, br, bl] = page.frame.corners;
  const height = (length(tl, bl) + length(tr, br)) / 2, width = (length(tl, tr) + length(bl, br)) / 2;
  const why = outline(found).flatMap((edge, i) => {
    let cut = 0, extra = 0;
    for (const p of edge) {
      const percent = Math.min(...real.map((line, j) => 100 * distance(p, line) / (j % 2 ? width : height)));
      if (inside(whole, p)) cut = Math.max(cut, percent); else extra = Math.max(extra, percent);
    }
    return cut > INSIDE ? [`${SIDES[i]} cuts off ${cut.toFixed(0)} %`] : extra > OUTSIDE ? [`${SIDES[i]} takes in ${extra.toFixed(0)} %`] : [];
  });
  const lost = (page.words ?? []).filter(box => !cornersOf(box).every(p => inside(shape, p))).length;
  const foreign = (page.facing ?? []).filter(box => cornersOf(box).some(p => inside(shape, p))).length;
  if (lost) why.push(`cuts ${lost} word(s)`);
  if (foreign) why.push(`takes in ${foreign} word(s) of the facing page`);
  return { verdict: why.length ? "wrong" : "correct", why: why.join(", "), lost };
}

/** Runs in the browser: the app's own search in one photo, changed or not; the frame in points of the unchanged photo. */
async function search({ jpg, variants, real, draw }: { jpg: string; variants: Variant[]; real: Frame; draw: boolean }) {
  const g = globalThis as any;   // Globals of the bundled app module and OpenCV.
  let cv = g.cv;
  if (cv instanceof Promise) cv = await cv; else if (!cv.Mat) await new Promise<void>(r => { cv.onRuntimeInitialized = () => r(); });
  const img = new Image(); img.src = `data:image/jpeg;base64,${jpg}`; await img.decode();
  const w = img.width, h = img.height, points = [...real.corners, ...real.mids];
  const out: { found: Frame | null; ms: number; picture: string }[] = [];
  for (const v of variants) {
    const lowest = (k: 0 | 1) => v.trim ? Math.floor(Math.max(0, Math.min(...points.map(p => p[k]))) / 2) : 0;
    const highest = (k: 0 | 1, size: number) => v.trim ? Math.floor((size + Math.min(size, Math.max(...points.map(p => p[k])))) / 2) : size;
    const x0 = lowest(0), y0 = lowest(1), scale = v.scale ?? 1;
    const c = document.createElement("canvas"), x = c.getContext("2d", { willReadFrequently: true })!;
    c.width = Math.round((highest(0, w) - x0) * scale); c.height = Math.round((highest(1, h) - y0) * scale);
    const move = new DOMMatrix().scale(scale).translate(w / 2 - x0, h / 2 - y0).rotate(v.turn ?? 0).scale(...(v.flip ?? [1, 1])).translate(-w / 2, -h / 2);
    x.filter = v.filter ?? "none"; x.setTransform(move);
    if (v.turn) {   // Outside the turned photo its own border goes on, not black.
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) x.drawImage(img, dx * 40, dy * 40);
    }
    x.drawImage(img, 0, 0); x.resetTransform(); x.filter = "none";
    if (v.noise) {
      const data = x.getImageData(0, 0, c.width, c.height);
      let seed = 12345;
      for (let i = 0; i < data.data.length; i++) if (i % 4 < 3) { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; data.data[i] += (seed >> 16) % 41 - 20; }
      x.putImageData(data, 0, 0);
    }
    if (!g.warm) { g.App.detectFrame(cv, c); g.warm = true; }   // The first search also compiles.
    const start = performance.now(), raw = g.App.detectFrame(cv, c) as Frame | null, ms = performance.now() - start;
    const back = move.inverse(), original = ([a, b]: Point): Point => { const p = back.transformPoint({ x: a, y: b }); return [p.x, p.y]; };
    const found = raw && { corners: raw.corners.map(original), mids: raw.mids.map(original) } as Frame | null;
    if (draw) {
      x.setTransform(move);
      for (const [f, colour] of [[real, "lime"], [found, "red"]] as const) if (f) {
        x.beginPath(); x.lineWidth = 4; x.strokeStyle = colour; x.moveTo(...f.corners[0]);
        f.corners.forEach((a, i) => { const b = f.corners[(i + 1) % 4], m = f.mids[i]; x.quadraticCurveTo(2 * m[0] - (a[0] + b[0]) / 2, 2 * m[1] - (a[1] + b[1]) / 2, ...b); });
        x.stroke();
      }
    }
    out.push({ found, ms, picture: draw ? c.toDataURL("image/jpeg", 0.8).split(",")[1] : "" });
  }
  return out;
}

const bundle = await build({ entryPoints: [path.join(root, "src/pagedetect.ts")], bundle: true, format: "iife", globalName: "App", write: false });
const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
const variants = option("varied") ? VARIANTS : VARIANTS.slice(0, 1), queue = [...pages], results: Result[] = [];
await Promise.all(Array.from({ length: Number(process.env.LANES) || Math.max(1, Math.min(6, os.availableParallelism() >> 1)) }, async () => {
  const tab = await browser.newPage();
  await tab.addScriptTag({ path: path.join(root, "node_modules/@techstark/opencv-js/dist/opencv.js") });
  await tab.addScriptTag({ content: bundle.outputFiles[0].text });
  if (process.env.SLOWER) await (await tab.context().newCDPSession(tab)).send("Emulation.setCPUThrottlingRate", { rate: Number(process.env.SLOWER) });
  for (let page = queue.shift(); page; page = queue.shift()) {
    const answers = await tab.evaluate(search, { jpg: fs.readFileSync(page.file).toString("base64"), variants, real: page.frame, draw: !!draw });
    answers.forEach(({ found, ms, picture }, i) => {
      const result = { id: page.id, book: page.book, variant: variants[i].name, ms, ...judge(found, page) };
      results.push(result);
      if (!draw) return;
      fs.mkdirSync(draw, { recursive: true });
      fs.writeFileSync(path.join(draw, `${result.verdict}-${page.id}-${result.variant.replaceAll(" ", "-")}.jpg`), Buffer.from(picture, "base64"));
    });
  }
}));
await browser.close();

const count = (rs: Result[]) => ({ ...Object.fromEntries((["correct", "none", "wrong"] as const).map(v => [v, rs.filter(r => r.verdict === v).length])), "words lost": rs.reduce((n, r) => n + r.lost, 0) });
const table = (key: "book" | "variant") => console.table(Object.fromEntries([...[...new Set(results.map(r => r[key]))].sort((a, b) => key === "book" ? a.localeCompare(b) : 0)
  .map(k => [k, count(results.filter(r => r[key] === k))]), ["all", count(results)]]));
if (variants.length > 1) table("variant"); else table("book");
const times = results.map(r => r.ms / 1000).sort((a, b) => a - b);
console.log(`Seconds per photo: median ${times[times.length >> 1].toFixed(2)}, slowest ${times.at(-1)!.toFixed(2)}`);
for (const r of results.filter(r => r.verdict === "wrong" || (r.verdict === "none" && variants.length === 1)).sort((a, b) => a.id.localeCompare(b.id)))
  console.log(r.id, variants.length > 1 ? r.variant : "", r.verdict, r.why);
