import type { Page, TestInfo } from "@playwright/test";
import { expect, test } from "./fixtures";
import { strFromU8, unzipSync } from "fflate";
import fs from "node:fs";
import { pageAction, addPhotos, bookAction, checkText, failEncoding, fixture, fresh, goShelf, holdLayout, openRecognisedBook, otherTab, storedRows, openWorkshop, seedBooks, toggleReadingSetup, waitForText, waitForEditor, leaveNewPages } from "./helpers";

test("Exported page layout is independent of the screen orientation", async ({ page }, info) => {
  await fresh(page);
  await openRecognisedBook(page, ["side-da.jpg"]);
  await openWorkshop(page);   // Export is a book tool.
  await page.evaluate(() => document.fonts.ready.then(() => {}));
  const pages: string[] = [];
  for (const viewport of [{ width: 820, height: 1180 }, { width: 1180, height: 820 }]) {
    await page.setViewportSize(viewport);
    const [download] = await Promise.all([page.waitForEvent("download"), bookAction(page, "exportBtn")]);
    const file = info.outputPath(`export-${viewport.width}.epub`);
    await download.saveAs(file);
    const files = unzipSync(new Uint8Array(fs.readFileSync(file)));
    pages.push(strFromU8(files["OEBPS/page1.xhtml"]));
  }
  expect(pages[0]).toContain("font-size:");
  expect(pages[1]).toBe(pages[0]);
});

test("Exports and reimports an e-book", async ({ page }, info) => {
  await fresh(page);
  await addPhotos(page, ["side-da.jpg"]);
  await leaveNewPages(page);
  await page.fill("#bookTitle", "Eksport");
  await waitForText(page);
  const [download] = await Promise.all([page.waitForEvent("download"), bookAction(page, "exportBtn")]);
  expect(download.suggestedFilename()).toBe("Eksport.epub");
  const file = info.outputPath("Eksport.epub");
  await download.saveAs(file);

  const files = unzipSync(new Uint8Array(fs.readFileSync(file)));
  expect(strFromU8(files["mimetype"])).toBe("application/epub+zip");
  expect(strFromU8(files["OEBPS/content.opf"])).toContain("<dc:title>Eksport</dc:title>");
  expect(strFromU8(files["OEBPS/page1.xhtml"])).toContain("Pindsvinet".slice(0, 5));
  expect(files["OEBPS/laesehjaelper/book.json"]).toBeDefined();

  // Reimport into empty storage.
  await fresh(page);
  await page.setInputFiles("#importFile", file);
  await waitForText(page);
  await expect(page.locator("#readingTitle")).toHaveText("Eksport");
  await expect(page.locator("#reader")).toHaveClass(/pagemode/);
  expect(await page.locator("#text").inputValue()).toContain("Pindsvinet");
  await checkText(page);
  await expect(page.locator("#recropBtn")).toBeEnabled({ timeout: 1500 });
  await pageAction(page, "recropBtn");
  await expect(page.locator("#crop")).toBeVisible();
  await expect(page.locator("#cropMsg")).not.toContainText("…");
  await page.click("#cropWhole");
  await waitForEditor(page);
  expect(await page.locator("#text").inputValue()).toContain("Pindsvinet");
});

test("An exported book keeps syllable colours only on long words when chosen", async ({ page }, info) => {
  await fresh(page);
  await seedBooks(page, [{ id: "long", title: "Lange ord", texts: ["Det lille pindsvin snuser til blomsterne."] }]);
  await page.locator(".book").click();
  await expect(page.locator("#reader")).toContainText("blomsterne");
  await toggleReadingSetup(page);
  await page.click('#mode button[data-v="farbe"]');
  await page.click('#sylWordsSet button[data-v="lange"]');
  await toggleReadingSetup(page);
  const [download] = await Promise.all([page.waitForEvent("download"), bookAction(page, "exportBtn")]);
  const file = info.outputPath("long.epub");
  await download.saveAs(file);
  const files = unzipSync(new Uint8Array(fs.readFileSync(file)));
  const xhtml = strFromU8(files["OEBPS/page1.xhtml"]);
  expect(xhtml).toMatch(/class="w plain"[^>]*data-word="pindsvin"/);   // pinds·vin
  expect(xhtml).toMatch(/class="w"[^>]*data-word="blomsterne"/);       // blom·ster·ne
  expect(strFromU8(files["OEBPS/style.css"])).toContain(".w.plain .s { color: inherit; }");
});

test("An exported book keeps which pages an adult has checked when it is opened on an empty device (#208)", async ({ page }, info) => {
  await fresh(page);
  await openRecognisedBook(page, ["side-da.jpg", "side-overskrift.jpg"], [{ checked: true }]);
  const [download] = await Promise.all([page.waitForEvent("download"), bookAction(page, "exportBtn")]);
  const file = info.outputPath("checked.epub");
  await download.saveAs(file);
  await fresh(page);
  await page.setInputFiles("#importFile", file);
  await openWorkshop(page);
  await expect(page.locator(".thumb .recognition")).toHaveText(["Tjekket", "Klar"]);
});

test.describe("What a backup holds (#285)", () => {
  test.use({ serviceWorkers: "block" });
  const allSaved = (page: Page) => expect.poll(() => page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(false);
  async function exported(page: Page, info: TestInfo) {
    const [download] = await Promise.all([page.waitForEvent("download"), bookAction(page, "exportBtn")]);
    const file = info.outputPath("backup.epub"); await download.saveAs(file);
    const files = unzipSync(new Uint8Array(fs.readFileSync(file)));
    return { file, files, data: JSON.parse(strFromU8(files["OEBPS/laesehjaelper/book.json"])) as { title: string; pages: { text: string; input: string | null; photo: string | null }[] } };
  }
  /** Replace page 1 by a new photo; `crop` accepts what the crop screen shows. */
  async function replacePhoto(page: Page, crop: "#cropWhole" | "#cropOk") {
    await page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body:
      `window.Tesseract = { createWorker: async () => ({ setParameters: async () => {}, recognize: async () => ({ data: { text: "Teksten på det nye billede.", blocks: null } }) }) };` }));
    await openRecognisedBook(page, ["side-da.jpg"]);
    await pageAction(page, "replacePhotoBtn");
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click("#choosePagePhotoBtn")]);
    await chooser.setFiles(fixture("foto-bord.jpg"));
    await expect(page.locator("#cropMsg")).toContainText("Siden er fundet", { timeout: 120_000 });
    await page.click(crop);
    await expect(page.locator("#reader, #text").first()).toBeAttached();
  }
  test.beforeEach(async ({ page }) => { await fresh(page); });

  for (const [crop, what] of [["#cropWhole", "the whole photo is the page"], ["#cropOk", "the page is cut out of the photo"]] as const) {
    test(`An exported book holds the pictures the device has, without making them again (${what})`, async ({ page }, info) => {
      await replacePhoto(page, crop);
      await expect.poll(async () => (await storedRows(page)).rows["recognised-0"].text).toBe("Teksten på det nye billede."); await allSaved(page);
      const { inputBlob, photoBlob } = (await storedRows(page)).rows["recognised-0"];
      await failEncoding(page);
      const { file, files, data } = await exported(page, info);
      expect([data.pages[0].input, data.pages[0].photo]).toEqual(["input1.jpg", "photo1.jpg"]);
      expect([files["OEBPS/laesehjaelper/input1.jpg"].length, files["OEBPS/laesehjaelper/photo1.jpg"].length]).toEqual([inputBlob, photoBlob]);

      await fresh(page);
      await page.setInputFiles("#importFile", file);
      await pageAction(page, "recropBtn");
      await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
      await page.click("#cropWhole");
      await checkText(page);
      await expect(page.locator("#text")).toHaveValue("Teksten på det nye billede.");
    });
  }

  test("A book whose picture cannot be prepared is not exported without it", async ({ page }) => {
    const downloads: unknown[] = []; page.on("download", d => downloads.push(d));
    await failEncodingFromStart(page);
    await replacePhoto(page, "#cropOk");
    await checkText(page); await expect(page.locator("#text")).toHaveValue("Teksten på det nye billede.");
    await expect(page.locator(".thumb .unsaved")).toHaveCount(1);
    await bookAction(page, "exportBtn");
    await expect(page.locator("#toast")).toHaveText("E-bogen kunne ikke laves. Prøv igen.");
    expect(downloads).toEqual([]);
  });
  const failEncodingFromStart = (page: Page) => page.addInitScript(() => { HTMLCanvasElement.prototype.toBlob = done => done(null); });

  test("An e-book is imported although its picture for the shelf cannot be made", async ({ page }, info) => {
    await openRecognisedBook(page, ["side-da.jpg"]); await openWorkshop(page);
    const { file } = await exported(page, info);
    await fresh(page);
    await page.evaluate(() => {
      const { drawImage } = CanvasRenderingContext2D.prototype;
      Object.assign(CanvasRenderingContext2D.prototype, { drawImage(this: CanvasRenderingContext2D, ...args: unknown[]) { if (Math.max(this.canvas.width, this.canvas.height) === 240) throw new Error("No memory"); (drawImage as (...a: unknown[]) => void).apply(this, args); } });
    });
    await page.setInputFiles("#importFile", file);
    await expect(page.locator("#reader")).toContainText("Pindsvinet");
  });

  test("An export that is still running when the newest version is loaded gives no book of two versions", { tag: "@outdated" }, async ({ page }) => {
    const downloads: unknown[] = []; page.on("download", d => downloads.push(d));
    await openRecognisedBook(page, ["side-da.jpg"]); await openWorkshop(page);
    const other = await otherTab(page); await checkText(other); await other.fill("#text", "Den anden udgave."); await allSaved(other);
    const release = await holdLayout(page);
    await bookAction(page, "exportBtn"); await release.reached();
    await page.fill("#bookTitle", "Skrevet her");
    await page.getByRole("button", { name: "Hent den nyeste udgave" }).click();
    await expect(page.locator("#reader")).toContainText("Den anden udgave.");
    await release();
    await expect(page.locator("#toast")).toHaveText("Filen blev ikke lavet, fordi bogen blev lukket eller hentet igen imens.");
    expect(downloads).toEqual([]);
  });

  test("What is changed while the book is exported is either in the whole export or in none of it", async ({ page }, info) => {
    await page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body: "window.Tesseract = { createWorker: async () => new Promise(() => {}) };" }));
    await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"]); await openWorkshop(page);
    const text = (await storedRows(page)).rows["recognised-0"].text, release = await holdLayout(page);
    const exporting = exported(page, info); await release.reached();
    await page.fill("#bookTitle", "Ny titel");
    await checkText(page); await page.fill("#text", "Rettet imens."); await allSaved(page);
    await pageAction(page, "reocrBtn", 1); await allSaved(page);   // Its picture goes at once.
    await goShelf(page);
    await release();
    const { files, data } = await exporting;
    expect(data.pages.map(p => p.text)).toEqual([text, text]);
    expect(data.title).toBe("Prøvebog");
    const [one, two] = [1, 2].map(n => strFromU8(files[`OEBPS/page${n}.xhtml`]).replaceAll(`page${n}.jpg`, "").replace(/<title>.*<\/title>/, ""));
    expect(one).toContain("Pind");
    expect(two, "laid out like the same page before it").toBe(one);
  });
});
