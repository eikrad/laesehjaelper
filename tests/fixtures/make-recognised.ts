// Recognise self-made test pages once in the app and store the result next to the photos
// (<name>.recognised.json), so end-to-end tests that only need a recognised page (layout,
// navigation, reading) can start from it instead of running text recognition every time.
// Tests of recognition itself keep using the photos. Run again when the stored page format or the
// recognition changes: npm run build && node tests/fixtures/make-recognised.ts
//
// The same run prepares the app's sample page (#265) from sample-<lang>.jpg: assets/sample/<lang>.json
// with the recognised text and layout, and smaller copies of the page photo and of the page with the
// text painted over. Only one of the two: node tests/fixtures/make-recognised.ts fixtures | sample
import { type Browser, chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { SAMPLE_TEXT } from "../../src/sample.ts";

const dir = fileURLToPath(new URL(".", import.meta.url));
const sampleDir = fileURLToPath(new URL("../../assets/sample/", import.meta.url));
const PHOTOS = ["side-da.jpg", "side-overskrift.jpg"];
/** Width of the shipped sample images: sharp on a tablet, small to download. */
const SAMPLE_WIDTH = 720;
const port = 4179, url = `http://localhost:${port}/`;
const only = process.argv[2];

/** Recognise photos as one new book in the given book language; the stored pages with their images as Base64. */
async function recognise(browser: Browser, photos: string[], lang: string, imageWidth?: number) {
  const page = await browser.newPage({ locale: "da-DK", viewport: { width: 820, height: 1180 } });
  await page.goto(url);
  await page.click(`#langStart button[data-v="${lang}"]`);
  await page.setInputFiles("#file", photos.map(p => dir + p));
  for (let i = 0; i < photos.length; i++) {
    await page.locator("#crop").waitFor();
    await page.waitForFunction(() => !document.querySelector("#cropMsg")?.textContent?.includes("…"), null, { timeout: 120_000 });
    await page.click("#cropOk");
  }
  // Wait until every page is recognised and saved, then read the records with their images.
  const read = () => page.evaluate(async ({ n, width }) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open("laesehjaelper", 1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
    });
    const tx = db.transaction(["books", "pages"]), books = tx.objectStore("books").getAll(), pages = tx.objectStore("pages").getAll();
    await new Promise<void>(resolve => { tx.oncomplete = () => resolve(); });
    db.close();
    const ids: string[] = books.result[0]?.pageIds || [];
    const list = ids.map(id => pages.result.find(p => p.id === id));
    if (list.length < n || list.some(p => !p || p.status !== "done" || !p.cleanBlob)) return null;
    const smaller = async (b: Blob) => {
      if (!width) return b;
      const bitmap = await createImageBitmap(b);
      const canvas = new OffscreenCanvas(width, Math.round(bitmap.height * width / bitmap.width));
      canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return canvas.convertToBlob({ type: "image/jpeg", quality: 0.8 });
    };
    const b64 = async (b: Blob | null) => {
      if (!b) return null;
      const u = new Uint8Array(await (await smaller(b)).arrayBuffer());
      let s = "";
      for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192));
      return btoa(s);
    };
    return Promise.all(list.map(async p => ({
      lang: p.lang, text: p.text, rawText: p.rawText, paras: p.paras, workW: p.workW, workH: p.workH, corners: p.corners,
      input: width ? null : await b64(p.inputBlob), photo: await b64(p.photoBlob), clean: await b64(p.cleanBlob),
    })));
  }, { n: photos.length, width: imageWidth });
  let records = await read();
  for (let i = 0; !records && i < 600; i++) { await page.waitForTimeout(500); records = await read(); }
  if (!records) throw new Error("The pages were not recognised in time");
  await page.close();
  return records;
}

const server = spawn(process.execPath, ["tests/e2e/server.ts"], { env: { ...process.env, PORT: String(port) }, stdio: "ignore" });
try {
  for (let i = 0; i < 50 && !(await fetch(url).then(r => r.ok, () => false)); i++) await new Promise(r => setTimeout(r, 100));
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  if (only !== "sample") {
    const records = await recognise(browser, PHOTOS, "da");
    records.forEach((r, i) => {
      const out = dir + PHOTOS[i].replace(/\.jpg$/, ".recognised.json");
      fs.writeFileSync(out, JSON.stringify(r) + "\n");
      console.log(`${out}: ${JSON.stringify(r.text).slice(0, 60)}…`);
    });
  }
  if (only !== "fixtures") {
    fs.mkdirSync(sampleDir, { recursive: true });
    for (const lang of Object.keys(SAMPLE_TEXT)) {
      const [r] = await recognise(browser, [`sample-${lang}.jpg`], lang, SAMPLE_WIDTH);
      // The photo and the reading view must show the same words: never ship a misread sample.
      if (r.text !== SAMPLE_TEXT[lang]) throw new Error(`The ${lang} sample was recognised as:\n${r.text}`);
      fs.writeFileSync(`${sampleDir}${lang}-photo.jpg`, Buffer.from(r.photo!, "base64"));
      fs.writeFileSync(`${sampleDir}${lang}-clean.jpg`, Buffer.from(r.clean!, "base64"));
      const { lang: _, text, rawText, paras, workW, workH } = r;
      fs.writeFileSync(`${sampleDir}${lang}.json`, JSON.stringify({ lang, text, rawText, paras, workW, workH }) + "\n");
      console.log(`${sampleDir}${lang}.json: ${JSON.stringify(text).slice(0, 60)}…`);
    }
  }
  await browser.close();
} finally {
  server.kill();
}
