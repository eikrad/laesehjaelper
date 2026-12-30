import fs from "node:fs";
import type { Page } from "@playwright/test";
import { SAMPLE_TEXT } from "../../src/sample";
import { expect, test } from "./fixtures";
import { addPhotos, bookAction, checkText, expectMeadowUnderText, fixture, fresh, leaveNewPages, openReadingSetup, openRecognisedBook, pageAction, setUiLanguage, storedPages, waitForEditor, waitForText } from "./helpers";

test.use({ recognition: "standard" });

// The new text recognition (PP-OCR, #307), with the real worker and models.
const trial = (page: Page, v: "an" | "aus") => page.locator(`#trialSet button[data-v="${v}"]`);
const switchTo = (page: Page, v: "an" | "aus") => trial(page, v).evaluate(b => (b as HTMLElement).click());
/** What the page fetched for either recognition. */
function requests(page: Page) {
  const urls: string[] = [];
  page.on("request", r => { urls.push(new URL(r.url()).pathname); });
  return { trial: () => urls.filter(u => u.includes("/ppocr/")), usual: () => urls.filter(u => /\/(core|lang)\/(tess|dan|deu|eng)/.test(u)), clear: () => { urls.length = 0; } };
}
const text = (page: Page) => page.locator("#text").inputValue();
const words = (s: string) => s.replace(/\s+/g, " ").trim();
const cachesOf = (page: Page) => page.evaluate(async () => (await caches.keys()).filter(k => k.startsWith("ppocr")));

interface Placed { bbox: { x0: number; y0: number; x1: number; y1: number }; lh: number }
/** The paragraphs of the only stored page. */
const storedParas = (page: Page) => page.evaluate(async () => {
  const db = await new Promise<IDBDatabase>(resolve => { const r = indexedDB.open("laesehjaelper", 1); r.onsuccess = () => resolve(r.result); });
  const rows = await new Promise<{ paras: Placed[] }[]>(resolve => { const r = db.transaction("pages").objectStore("pages").getAll(); r.onsuccess = () => resolve(r.result); });
  db.close();
  return rows[0].paras;
});

let seen: ReturnType<typeof requests>;
test.beforeEach(async ({ page }) => { seen = requests(page); await fresh(page); });

test("It is on from the start and reads the first page", async ({ page }) => {
  await expect(trial(page, "an")).toHaveClass(/on/);
  expect(seen.trial()).toEqual([]);   // Nothing is fetched before there is a page to read.
  await addPhotos(page, ["side-da.jpg"]);
  await waitForEditor(page);
  expect(await text(page)).toContain("Pindsvinet"); expect(seen.trial()).toHaveLength(4); expect(seen.usual()).toEqual([]);
});

test("A browser that cannot run it reads pages with the older one and says nothing", async ({ page }) => {
  await page.addInitScript(() => { WebAssembly.validate = () => false; });
  await page.reload(); seen.clear();
  await expect(trial(page, "aus")).toHaveClass(/on/);
  await addPhotos(page, ["side-da.jpg"]);
  await waitForEditor(page);
  expect(await text(page)).toContain("Pindsvinet"); expect(seen.trial()).toEqual([]); await expect(page.locator("#notices")).toBeEmpty();
});

test("Off, nothing of it is fetched and pages are read with the older one", async ({ page }) => {
  await switchTo(page, "aus");
  await expect(trial(page, "aus")).toHaveClass(/on/);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await addPhotos(page, ["side-da.jpg"]);
  await waitForEditor(page);
  expect(seen.usual().length).toBeGreaterThan(0); expect(seen.trial()).toEqual([]);
  expect(await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async k => (await (await caches.open(k)).keys()).map(r => r.url)))).flat().filter(u => u.includes("ppocr")))).toEqual([]);
  expect(await cachesOf(page)).toEqual([]);
});

test("Paints over the text it has read", async ({ page }) => {
  await switchTo(page, "an");
  await addPhotos(page, ["side-eng.jpg"]);
  await leaveNewPages(page);
  await waitForText(page);
  await expectMeadowUnderText(page);
  expect(seen.trial()).toHaveLength(4);
});

test("The app starts, and the trial reads, where the browser refuses its cache", async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(window, "caches", { get() { throw new DOMException("denied", "SecurityError"); } }); });
  await page.reload();
  await expect(page.locator("#drop strong")).toHaveText("Fotografér en side");
  await switchTo(page, "an");
  await addPhotos(page, ["side-da.jpg"]);
  await waitForEditor(page);
  expect(await text(page)).toContain("Pindsvinet"); await expect(page.locator("#notices")).toBeEmpty();
});

test("Without either recognition the adult is told in the app's language what to do", async ({ page, context }) => {
  await context.route(/\/(ppocr|lang)\//, route => route.abort());   // Also what the service worker fetches.
  await page.reload();
  await switchTo(page, "an");
  await addPhotos(page, ["side-da.jpg"]);
  await expect(page.locator(".status")).toContainText("Opret forbindelse til internettet, og prøv igen.");
});

test("On, it reads a page alone: text, headings, bold words and the painted-over background, which can be edited", async ({ page }) => {
  await switchTo(page, "an");
  await addPhotos(page, ["side-overskrift.jpg"]);
  await waitForEditor(page);
  const usual = JSON.parse(fs.readFileSync(fixture("side-overskrift.recognised.json"), "utf8"));
  expect(words(await text(page))).toBe(words(usual.text)); expect(await text(page)).toContain("*");
  expect(seen.trial()).toHaveLength(4); expect(seen.usual()).toEqual([]);
  // The same paragraphs in the same places as with the usual recognition, to within half a line.
  const paras = await storedParas(page);
  expect(paras).toHaveLength(usual.paras.length);
  paras.forEach((p, i) => { for (const k of ["x0", "y0", "x1", "y1"] as const) expect(Math.abs(p.bbox[k] - usual.paras[i].bbox[k])).toBeLessThan(usual.paras[i].lh / 2); });
  await page.fill("#text", "En ny tekst.");
  await leaveNewPages(page);
  await expect(page.locator("#reader")).toContainText("En ny tekst.");
});

for (const lang of ["de", "en"]) test(`Reads a ${lang === "de" ? "German" : "English"} page`, async ({ page }) => {
  await switchTo(page, "an");
  await page.locator(`#langStart button[data-v="${lang}"]`).click();
  await addPhotos(page, [`sample-${lang}.jpg`]);
  await waitForEditor(page);
  expect(words(await text(page))).toBe(words(SAMPLE_TEXT[lang]));
});

test("Straightens a tilted photo and leaves an excluded area unread", async ({ page }) => {
  await switchTo(page, "an");
  const tilted = await page.evaluate(async b64 => {
    const img = new Image(); img.src = `data:image/jpeg;base64,${b64}`; await img.decode();
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const x = c.getContext("2d")!; x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
    x.translate(c.width / 2, c.height / 2); x.rotate(0.06); x.drawImage(img, -c.width / 2, -c.height / 2);
    return c.toDataURL("image/jpeg", 0.95).split(",")[1];
  }, fs.readFileSync(fixture("side-da.jpg")).toString("base64"));
  await page.setInputFiles("#file", { name: "tilted.jpg", mimeType: "image/jpeg", buffer: Buffer.from(tilted, "base64") });
  await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
  await page.click("#cropWhole");
  await waitForEditor(page);
  const usual = JSON.parse(fs.readFileSync(fixture("side-da.recognised.json"), "utf8")).text as string;
  expect(words(await text(page))).toBe(words(usual));
  await leaveNewPages(page);
  await pageAction(page, "ocrRegionsBtn");
  await page.fill("#regionLeft", "0"); await page.fill("#regionTop", "0"); await page.fill("#regionRight", "100"); await page.fill("#regionBottom", "78");
  await page.click("#regionAdd"); await page.click("#regionsSave");
  await checkText(page); await waitForEditor(page);
  await expect.poll(async () => (await text(page)).length).toBeLessThan(usual.length);
  expect(words(await text(page))).toBe("Hans bedste ven er en lille mus.");
});

test("Reads offline after the first use, also after a reload, and switching it off deletes its files", async ({ page, context }) => {
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await switchTo(page, "an");
  await addPhotos(page, ["side-da.jpg"]);
  await waitForEditor(page);
  const usual = words(JSON.parse(fs.readFileSync(fixture("side-da.recognised.json"), "utf8")).text);
  expect(words(await text(page))).toBe(usual);
  await context.setOffline(true);
  await page.reload();
  await expect(trial(page, "an")).toHaveClass(/on/);
  const [before] = await storedPages(page);
  await pageAction(page, "reocrBtn"); await checkText(page); await waitForEditor(page);
  expect(words(await text(page))).toBe(usual); expect((await storedPages(page))[0].id).toBe(before.id);
  await expect(page.locator("#notices")).toBeEmpty();
  expect(await cachesOf(page)).toHaveLength(1);
  await switchTo(page, "aus");
  await expect.poll(() => cachesOf(page)).toEqual([]);
});

test("Pages are read as usual when it cannot be loaded, and the adult is told once", async ({ page }) => {
  await page.route("**/ppocr/recognition-*", route => route.abort());
  await switchTo(page, "an");
  await addPhotos(page, ["side-da.jpg", "side-overskrift.jpg"]);
  await expect(page.locator("#notices")).toContainText("Den nye tekstgenkendelse virkede ikke");
  await expect.poll(async () => (await storedPages(page)).map(p => p.status)).toEqual(["done", "done"]);
  expect((await storedPages(page)).every(p => p.text.length > 20)).toBe(true);
  expect(seen.trial().filter(u => u.includes("recognition"))).toHaveLength(1);
  expect(seen.usual().length).toBeGreaterThan(0);
});

test("A damaged file is refused", async ({ page }) => {
  await page.route("**/ppocr/detection-*", route => route.fulfill({ body: "not the model" }));
  await switchTo(page, "an");
  await addPhotos(page, ["side-da.jpg"]);
  await expect(page.locator("#notices")).toContainText("Den nye tekstgenkendelse virkede ikke");
  await waitForEditor(page);
  expect((await text(page)).length).toBeGreaterThan(20);
});

for (const [when, where] of [["its files are on their way", "here"], ["its files are on their way", "in another tab"], ["it waits for the word list", "here"]])
  test(`Switched off ${where} while ${when}, the page is read as usual and nothing is reported or kept`, async ({ page, context }) => {
    let go: () => void = () => {};
    const held = new Promise<void>(r => { go = r; }), files = when === "its files are on their way";
    // The usual recognition was not needed so far: it has to be loaded in the middle of the page.
    await page.evaluate(() => localStorage.setItem("laesehjaelper-ppocr", "an")); await page.reload(); seen.clear();
    await page.route(files ? "**/ppocr/recognition-*" : "**/lang/da-words.js", async route => { await held; await route.continue().catch(() => {}); });
    await addPhotos(page, ["side-da.jpg"]);
    if (files) await expect(page.locator(".status")).toContainText("Henter den nye tekstgenkendelse");
    else await expect(page.locator(".status .bar i")).toHaveAttribute("style", /width: 100%/);
    expect(seen.usual()).toEqual([]);
    if (where === "here") await switchTo(page, "aus");
    else { const other = await context.newPage(); await other.goto("/"); await switchTo(other, "aus"); }
    await waitForEditor(page); go();
    expect(await text(page)).toContain("Pindsvinet"); expect(seen.usual().length).toBeGreaterThan(0);
    await expect(page.locator("#notices")).toBeEmpty();
    expect(await cachesOf(page)).toEqual([]);
  });

for (const again of ["the page", "the whole book"]) test(`A page left over from before a restart is read as usual; reading ${again} again uses the trial`, async ({ page }) => {
  await page.evaluate(() => localStorage.setItem("laesehjaelper-ppocr", "an"));
  await openRecognisedBook(page, ["side-da.jpg", "side-overskrift.jpg"], [{}, { status: "wait", text: "", paras: null }]);
  await expect(page.locator("#notices")).toContainText("klar fra tidligere");
  await expect.poll(async () => (await storedPages(page))[1].status).toBe("done");
  expect(seen.trial()).toEqual([]); expect(seen.usual().length).toBeGreaterThan(0);
  if (again === "the page") await pageAction(page, "reocrBtn", 1);
  else { await bookAction(page, "reprocessBookBtn"); await page.click("#batchStart"); }   // The first page is protected.
  await expect.poll(() => seen.trial().length, { timeout: 15_000 }).toBe(4);
  if (again === "the whole book") await expect(page.locator("#batchProgress")).toContainText("1 lykkedes · 0 mislykkedes");
  await expect.poll(async () => (await storedPages(page))[1].status).toBe("done");
});

test("The setting belongs to the device, in every app language, and other tabs follow", async ({ page, context }) => {
  const labels = { da: ["Ny tekstgenkendelse", "14 MB"], de: ["Neue Texterkennung", "14 MB"], en: ["New text recognition", "14 MB"] };
  for (const [ui, [label, size]] of Object.entries(labels)) {
    await setUiLanguage(page, ui);
    await expect(page.locator("#trialSet").locator("xpath=..")).toContainText(label);
    await expect(page.locator("#trialSet").locator("xpath=..")).toContainText(size);
  }
  const other = await context.newPage(); await other.goto("/");
  await switchTo(page, "an");
  await expect(trial(other, "an")).toHaveClass(/on/);
  await switchTo(page, "aus");
  // A tab that saves its other settings does not bring the trial back.
  await other.evaluate(() => document.querySelector<HTMLElement>('#gateSet [data-v="an"]')!.click());
  await page.reload();
  await expect(trial(page, "aus")).toHaveClass(/on/);
  await openRecognisedBook(page, ["side-da.jpg"]);
  await openReadingSetup(page);
  await expect(trial(page, "an")).toBeVisible();
});
