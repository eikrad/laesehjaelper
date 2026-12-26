// Measure how much the recognised text depends on the crop (#301), with your own photos:
//   npm run build && node tests/measure/readings.ts [photo.jpg …] [--texts]
// Real book pages must not be in the repository, so the photos and their texts are read from the
// git-ignored private-testbilder/<book>/pages.json:
//   [{ "photo": "1.jpg", "lang": "da", "text": "…", "frame": { "corners": [[x, y], …], "mids": [[x, y], …] } }]
// Each photo is read with its frame, with tighter, wider and slanted ones, and uncropped. Numbers
// alone (page numbers) are not counted as errors when they are added.
import { chromium } from "@playwright/test";
import { build } from "esbuild";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Frame } from "../../src/types.ts";

interface TestPage { photo: string; lang: "da" | "de" | "en"; text: string; frame: Frame }
interface Result { crop: string; two: string; all: string; twoSeconds: number; seconds: number; angle: number }

const root = fileURLToPath(new URL("../../", import.meta.url)), port = 4191, url = `http://localhost:${port}/`;
const photos = path.join(root, "private-testbilder");
const pages = fs.globSync("*/pages.json", { cwd: photos }).flatMap(f =>
  (JSON.parse(fs.readFileSync(path.join(photos, f), "utf8")) as TestPage[]).map(p => ({ ...p, photo: path.join(photos, path.dirname(f), p.photo) })));
const only = process.argv.slice(2).filter(a => !a.startsWith("--"));
if (only.length) pages.splice(0, pages.length, ...pages.filter(p => only.includes(path.basename(p.photo))));
if (!pages.length) throw new Error("No private-testbilder/<book>/pages.json found");

const words = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
/** Words to change, add or remove to get from the read text to the real one. */
function wordErrors(real: string, read: string): number {
  const a = words(real), b = words(read).filter(w => !/^\d+$/.test(w) || a.includes(w));
  let row = [0, ...b.map((_, i) => i + 1)];
  a.forEach((x, i) => {
    const next = [i + 1];
    b.forEach((y, j) => { next.push(Math.min(next[j] + 1, row[j + 1] + 1, row[j] + (x === y ? 0 : 1))); });
    row = next;
  });
  return row[b.length];
}

/** Runs in the browser: reads one photo with every crop, using the app's own code. */
async function readCrops({ jpg, lang, frame }: { jpg: string; lang: string; frame: Frame }): Promise<Result[]> {
  // Globals of the bundled app modules, Tesseract and OpenCV.
  const g = globalThis as any, app = g.App, code = ({ da: "dan", de: "deu", en: "eng" } as Record<string, string>)[lang];
  g.workers ??= {};
  g.workers[code] ??= await (async () => {
    const data = Uint8Array.from(atob(g.TRAINEDDATA[code]), c => c.charCodeAt(0));
    const w = await g.Tesseract.createWorker([{ code, data }], 1, {
      workerPath: `${location.origin}/worker.min.js`, corePath: `${location.origin}/core`, workerBlobURL: false, cacheMethod: "none",
    });
    await w.setParameters({ preserve_interword_spaces: "1" });
    return w;
  })();
  let cv = g.cv;
  if (cv instanceof Promise) cv = await cv; else if (!cv.Mat) await new Promise<void>(r => { cv.onRuntimeInitialized = () => r(); });
  const img = new Image(); img.src = `data:image/jpeg;base64,${jpg}`; await img.decode();
  const photo = document.createElement("canvas"); photo.width = img.width; photo.height = img.height;
  photo.getContext("2d")!.drawImage(img, 0, 0);
  const c = frame.corners, cx = c.reduce((s, p) => s + p[0], 0) / 4, cy = c.reduce((s, p) => s + p[1], 0) / 4;
  const moved = (f: (p: number[], i: number) => number[]): Frame => app.frameFromCorners(c.map((p, i) => {
    const [x, y] = f(p, i); return [Math.max(0, Math.min(img.width - 1, x)), Math.max(0, Math.min(img.height - 1, y))];
  }));
  const scaled = (k: number) => moved(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k]);
  const crops: [string, Frame | null][] = [["frame", frame], ["-2 %", scaled(0.98)], ["-4 %", scaled(0.96)], ["+3 %", scaled(1.03)], ["+6 %", scaled(1.06)],
    ["slanted", moved(([x, y], i) => i === 1 ? [x - 25, y + 35] : [x, y])],
    ["slanted 2", moved(([x, y], i) => i === 0 ? [x + 20, y + 30] : i === 2 ? [x - 20, y - 30] : [x, y])], ["whole", null]];
  const out: Result[] = [];
  for (const [crop, f] of crops) {
    const start = performance.now(); let twoSeconds = 0;
    const { readings, angle } = await app.takeReadings(f ? app.warpPage(cv, photo, f) : photo, {
      read: async (image: HTMLCanvasElement, options: object) => (await g.workers[code].recognize(image, options, { text: true, blocks: true })).data,
      turn: app.rotateLike, flatten: app.flattenBackground, resize: app.resizeCanvas, release: app.releaseCanvas, current: () => true, pass: (n: number) => { if (n === 2) twoSeconds = (performance.now() - start) / 1000; },
    });
    const seconds = (performance.now() - start) / 1000;
    const text = (...rs: unknown[]) => app.parasFromOcr(...rs).map((p: { raw: string }) => app.cleanOcr(p.raw)).join(" ");
    out.push({ crop, two: text(readings[0], readings[1]), all: text(...readings), twoSeconds, seconds, angle });
  }
  return out;
}

const bundle = await build({
  stdin: { resolveDir: path.join(root, "src"), contents: `export { takeReadings } from "./ocr-readings"; export { parasFromOcr, cleanOcr } from "./layout";
    export { flattenBackground, releaseCanvas, resizeCanvas, rotateLike } from "./prep"; export { warpPage, frameFromCorners } from "./pagedetect";` },
  bundle: true, format: "iife", globalName: "App", write: false,
});
const server = spawn(process.execPath, ["tests/e2e/server.ts"], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: "ignore" });
try {
  for (let i = 0; i < 50 && !(await fetch(url).then(r => r.ok, () => false)); i++) await new Promise(r => setTimeout(r, 100));
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const queue = [...pages], results: { page: TestPage; crops: Result[] }[] = [];
  await Promise.all(Array.from({ length: Number(process.env.LANES) || Math.max(1, Math.min(6, os.availableParallelism() >> 1)) }, async () => {
    const tab = await browser.newPage();
    await tab.goto(`${url}licenses.html`);   // Any page of the same origin without the app itself.
    for (const f of ["tesseract.min.js", "opencv.js", "lang/dan.js", "lang/deu.js", "lang/eng.js"]) await tab.addScriptTag({ url: `/${f}` });
    await tab.addScriptTag({ content: bundle.outputFiles[0].text });
    for (let page = queue.shift(); page; page = queue.shift())
      results.push({ page, crops: await tab.evaluate(readCrops, { jpg: fs.readFileSync(page.photo).toString("base64"), lang: page.lang, frame: page.frame }) });
  }));
  await browser.close();
  const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0), names = results[0].crops.map(c => c.crop);
  const total = (key: "two" | "all", i: number) => sum(results.map(r => wordErrors(r.page.text, r.crops[i][key])));
  console.log(`${results.length} pages, ${sum(pages.map(p => words(p.text).length))} words per crop`);
  console.table(Object.fromEntries([...names.map((n, i) => [n, { "first two readings": total("two", i), "all readings": total("all", i) }]),
    ["sum", { "first two readings": sum(names.map((_, i) => total("two", i))), "all readings": sum(names.map((_, i) => total("all", i))) }]]));
  const median = (key: "twoSeconds" | "seconds") => {
    const all = results.flatMap(r => r.crops.map(c => c[key])).sort((a, b) => a - b);
    return all[all.length >> 1].toFixed(1);
  };
  console.log(`Median seconds per page: ${median("twoSeconds")} for the first two readings, ${median("seconds")} for all (LANES=1 for undisturbed times)`);
  if (process.argv.includes("--texts")) for (const r of results) for (const c of r.crops)
    if (wordErrors(r.page.text, c.all)) console.log(path.basename(r.page.photo), c.crop, c.angle.toFixed(3), c.all);
} finally { server.kill(); }
