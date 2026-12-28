// Measure how much the recognised text depends on the crop (#301), with your own photos:
//   npm run build && node tests/measure/readings.ts [photo.jpg …] [--engine=tesseract|ppocr|both] [--crops=frame,whole] [--texts]
// By default with Tesseract; "both" compares it with the optional text recognition (#307), book by book.
// Real book pages must not be in the repository, so the photos and their texts are read from the
// git-ignored private-testbilder/<book>/pages.json:
//   [{ "photo": "1.jpg", "lang": "da", "text": "…", "frame": { "corners": [[x, y], …], "mids": [[x, y], …] } }]
// Each photo is read with its frame, with tighter, wider and slanted ones, and uncropped. Numbers
// alone (page numbers) are not counted as errors when they are added.
// A whole run takes minutes; one crop of every page takes about one.
import { chromium } from "@playwright/test";
import { build } from "esbuild";
import { buildTrial } from "../../build-ppocr.ts";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Frame } from "../../src/types.ts";

interface TestPage { book: string; photo: string; lang: "da" | "de" | "en"; text: string; frame: Frame }
type Engine = "tesseract" | "ppocr";
/** `two`: the first two of Tesseract's readings; the optional recognition reads once. */
interface Result { engine: Engine; crop: string; two?: string; all: string; twoSeconds: number; seconds: number; angle: number }

const root = fileURLToPath(new URL("../../", import.meta.url)), port = 4191, url = `http://localhost:${port}/`;
const photos = path.join(root, "private-testbilder");
const pages = fs.globSync("*/pages.json", { cwd: photos }).flatMap(f =>
  (JSON.parse(fs.readFileSync(path.join(photos, f), "utf8")) as TestPage[]).map(p => ({ ...p, book: path.dirname(f), photo: path.join(photos, path.dirname(f), p.photo) })));
const option = (name: string) => process.argv.find(a => a.startsWith(`--${name}=`))?.split("=")[1];
const engines = ({ tesseract: ["tesseract"], ppocr: ["ppocr"], both: ["tesseract", "ppocr"] } as Record<string, Engine[]>)[option("engine") ?? "tesseract"];
if (!engines) throw new Error("--engine is tesseract, ppocr or both");
const CROPS = ["frame", "-2 %", "-4 %", "+3 %", "+6 %", "slanted", "slanted 2", "whole"], chosen = option("crops")?.split(",") ?? CROPS;
if (chosen.some(c => !CROPS.includes(c))) throw new Error(`--crops are ${CROPS.join(",")}`);
const only = process.argv.slice(2).filter(a => !a.startsWith("--"));
if (only.length) pages.splice(0, pages.length, ...pages.filter(p => only.includes(path.basename(p.photo))));
if (!pages.length) throw new Error("No private-testbilder/<book>/pages.json found");

const words = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
/** Without syllable marks inside words and hyphens at the end of a line, which the app shows as the reader likes. */
const joined = (s: string): string => s.replace(/(?<=\p{L})[-‐·](?:\s*\n\s*|\s+)(?=\p{Ll})|(?<=\p{L})[-·‐.](?=\p{L})/gu, "");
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
async function readCrops({ jpg, lang, frame, engines, chosen }: { jpg: string; lang: string; frame: Frame; engines: Engine[]; chosen: string[] }): Promise<Result[]> {
  // Globals of the bundled app modules, Tesseract and OpenCV.
  const g = globalThis as any, app = g.App, code = ({ da: "dan", de: "deu", en: "eng" } as Record<string, string>)[lang];
  g.workers ??= {};
  if (engines.includes("tesseract")) g.workers[code] ??= await (async () => {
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
  for (const [crop, f] of crops.filter(([name]) => chosen.includes(name))) for (const engine of engines) {
    const start = performance.now(), page: HTMLCanvasElement = f ? app.warpPage(cv, photo, f) : photo; let twoSeconds = 0;
    const pixels = (c: HTMLCanvasElement) => c.getContext("2d")!.getImageData(0, 0, c.width, c.height);
    const { readings, angle } = engine === "ppocr" ? await app.readTrial(pixels(page), lang) : await app.takeReadings(page, {
      read: async (image: HTMLCanvasElement, options: object) => (await g.workers[code].recognize(image, options, { text: true, blocks: true })).data,
      turn: app.rotateLike, flatten: app.flattenBackground, resize: app.resizeCanvas, release: app.releaseCanvas, current: () => true, pass: (n: number) => { if (n === 2) twoSeconds = (performance.now() - start) / 1000; },
    });
    const seconds = (performance.now() - start) / 1000;
    if (engine === "tesseract") {   // As in the app, which puts back syllable marks that Tesseract drops.
      const { data, width, height } = pixels(app.rotateLike(page, angle)), grey = new Uint8Array(width * height);
      for (let i = 0; i < grey.length; i++) grey[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
      for (const r of readings) app.restoreMarks(r, { data: grey, width, height });
    }
    const text = (...rs: unknown[]) => app.parasFromOcr(...rs).map((p: { raw: string }) => app.cleanOcr(p.raw)).join("\n");
    out.push({ engine, crop, ...(engine === "tesseract" ? { two: text(readings[0], readings[1]) } : {}), all: text(...readings), twoSeconds, seconds, angle });
  }
  return out;
}

const bundle = await build({
  stdin: { resolveDir: path.join(root, "src"), contents: `export { takeReadings } from "./ocr-readings"; export { parasFromOcr, cleanOcr } from "./layout";
    export { flattenBackground, releaseCanvas, resizeCanvas, rotateLike } from "./prep"; export { warpPage, frameFromCorners } from "./pagedetect"; export { restoreMarks } from "./sylmarks";
    import { createTrialReader } from "./ppocr/client"; import { createTrialFiles } from "./ppocr/files"; import { toOcr } from "./ppocr/page";
    const files = createTrialFiles({ manifest: TRIAL_FILES, base: location.origin + "/", name: "", caches: undefined, fetch: (u, i) => fetch(u, i), room: async () => false, wanted: () => false });
    const reader = createTrialReader({ load: files.load, visible: () => true, start: s => new Worker(URL.createObjectURL(new Blob([s], { type: "text/javascript" })), { type: "module" }) });
    let listed;
    export async function readTrial(picture, lang) {
      listed ??= new Set(window.WORDS.da.split("\\n"));
      const { width, height } = picture, outcome = await reader.read(picture, () => {});
      if (!outcome.lines) throw outcome.failed;   // Never measure Tesseract in its place.
      const { angle, data } = toOcr(outcome.lines, width, height, lang, w => listed.has(w));
      return { angle, readings: [data] };
    }` },
  bundle: true, format: "iife", globalName: "App", write: false, define: { TRIAL_FILES: JSON.stringify(await buildTrial(path.join(root, "dist"))) },
});
const server = spawn(process.execPath, ["tests/e2e/server.ts"], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: "ignore" });
try {
  for (let i = 0; i < 50 && !(await fetch(url).then(r => r.ok, () => false)); i++) await new Promise(r => setTimeout(r, 100));
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const queue = [...pages], results: { page: TestPage; crops: Result[] }[] = [];
  await Promise.all(Array.from({ length: Number(process.env.LANES) || Math.max(1, Math.min(6, os.availableParallelism() >> 1)) }, async () => {
    const tab = await browser.newPage();
    await tab.goto(`${url}licenses.html`);   // Any page of the same origin without the app itself.
    for (const f of ["tesseract.min.js", "opencv.js", "lang/dan.js", "lang/deu.js", "lang/eng.js", "lang/da-words.js"]) await tab.addScriptTag({ url: `/${f}` });
    await tab.addScriptTag({ content: bundle.outputFiles[0].text });
    for (let page = queue.shift(); page; page = queue.shift())
      results.push({ page, crops: await tab.evaluate(readCrops, { jpg: fs.readFileSync(page.photo).toString("base64"), lang: page.lang, frame: page.frame, engines, chosen }) });
  }));
  await browser.close();
  if (results.length !== pages.length || results.some(r => r.crops.length !== engines.length * chosen.length)) throw new Error("Some pages were not read");
  const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0), name = { tesseract: "Tesseract", ppocr: "PP-OCR" };
  const find = (r: typeof results[number], engine: Engine, crop: string) => r.crops.find(c => c.engine === engine && c.crop === crop)!;
  const total = (engine: Engine, key: "two" | "all", crop: string) => sum(results.map(r => wordErrors(r.page.text, find(r, engine, crop)[key]!)));
  console.log(`${results.length} pages, ${sum(pages.map(p => words(p.text).length))} words per crop`);
  const columns = engines.flatMap((e): [string, Engine, "two" | "all"][] => e === "tesseract" ? [["first two readings", e, "two"], ["all readings", e, "all"]] : [[name[e], e, "all"]]);
  const rows = chosen.map(crop => columns.map(([, e, key]) => total(e, key, crop)));
  const row = (values: number[]) => Object.fromEntries(columns.map(([title], i) => [title, values[i]]));
  console.table(Object.fromEntries([...chosen.map((crop, i) => [crop, row(rows[i])]), ["sum", row(columns.map((_, i) => sum(rows.map(r => r[i]))))]]));
  // By book, without counting syllable marks and hyphens, which differ between the engines more than the words do.
  const byBook = (book: string, engine: Engine, crops: string[]) =>
    sum(results.filter(r => r.page.book === book).flatMap(r => crops.map(c => wordErrors(joined(r.page.text), joined(find(r, engine, c).all)))));
  const books = [...new Set(pages.map(p => p.book))], frames = chosen.includes("frame");
  console.log("Errors by book, without syllable marks");
  console.table(Object.fromEntries(books.map(b => [b, Object.fromEntries(engines.flatMap(e => [
    [`${name[e]}, all`, byBook(b, e, chosen)], ...(frames ? [[`${name[e]}, frame`, byBook(b, e, ["frame"])]] : []),
  ]))])));
  for (const e of engines) {
    const median = (key: "twoSeconds" | "seconds") => {
      const all = results.flatMap(r => r.crops.filter(c => c.engine === e).map(c => c[key])).sort((a, b) => a - b);
      return all[all.length >> 1].toFixed(1);
    };
    console.log(`${name[e]}, median seconds per page: ${e === "tesseract" ? `${median("twoSeconds")} for the first two readings, ` : ""}${median("seconds")} for all (LANES=1 for undisturbed times)`);
  }
  if (process.argv.includes("--texts")) for (const r of results) for (const c of r.crops)
    if (wordErrors(r.page.text, c.all)) console.log(path.basename(r.page.photo), ...(engines.length > 1 ? [c.engine] : []), c.crop, c.angle.toFixed(3), c.all.replace(/\n/g, " "));
  // A book is clearly worse with more errors over all crops, or with more than five more on the correct frames.
  const worse = engines.length < 2 ? [] : books.filter(b => byBook(b, "ppocr", chosen) > byBook(b, "tesseract", chosen) || (frames && byBook(b, "ppocr", ["frame"]) > byBook(b, "tesseract", ["frame"]) + 5));
  if (worse.length) { console.error(`Clearly worse with PP-OCR: ${worse.join(", ")}`); process.exitCode = 1; }
} finally { server.kill(); }
