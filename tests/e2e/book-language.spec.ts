import type { Page } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import fs from "node:fs";
import { expect, test } from "./fixtures";
import { bookAction, chooseAddedPages, fixture, fresh, goShelf, openBookOptions, openWorkshop, pageAction, seedBooks, storedBookLanguage, storedPages } from "./helpers";

// The book language beside the first photo of a new book (#266): a parent photographing a book in
// another language than the app's checks it before recognition starts.

test.use({ serviceWorkers: "block" });   // Recognition must come from the routed script, not the service worker's cache.

/** Text recognition that never finishes: for tests of what is stored when a photo is accepted. */
async function holdRecognition(page: Page) {
  await page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body: `
    window.Tesseract = { createWorker: async () => ({ setParameters: async () => {}, recognize: () => new Promise(() => {}), terminate: async () => {} }) };
  ` }));
}

const cropLanguage = (page: Page) => page.locator("#cropLangBtn");
const chooseCropLanguage = async (page: Page, name: string) => {
  await cropLanguage(page).click();
  await page.locator("#cropLangChoice").getByRole("button", { name, exact: true }).click();
};
const startLanguage = (page: Page) => page.locator("#langStart button.on");
const bookSettingsLanguage = (page: Page) => page.locator("#langSet button.on");

/** Accept the photo shown in the crop dialog as it is. */
async function acceptCrop(page: Page) {
  await expect(page.locator("#crop")).toBeVisible();
  await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
  await page.click("#cropOk");
  await expect(page.locator("#crop")).toBeHidden();
}

/** Add one photo before or after the page at `index`, or replace its photo, through the page menu. */
async function photoAt(page: Page, action: "insertBeforeBtn" | "insertAfterBtn" | "replacePhotoBtn", index: number) {
  const chooser = page.waitForEvent("filechooser");
  await pageAction(page, action, index);
  await page.click("#choosePagePhotoBtn");
  await (await chooser).setFiles(fixture("side-da.jpg"));
  await acceptCrop(page);
}

/** Choose the book's language in "Book ⋯" → "Book settings" with page `index` selected, then close the dialog. */
async function chooseBookLanguage(page: Page, index: number, language: string) {
  await openWorkshop(page);
  await page.locator(".thumb > button").nth(index).click();
  await openBookOptions(page);
  await page.click(`#langSet button[data-v="${language}"]`);
  await expect(bookSettingsLanguage(page)).toHaveAttribute("data-v", language);
  await page.keyboard.press("Escape");
  await expect(page.locator("#bookSettings")).toBeHidden();
}

test("The first photo of a new book shows the book language, and a matching language needs only Use", async ({ page }) => {
  await holdRecognition(page);
  await fresh(page);
  await page.setInputFiles("#file", fixture("side-da.jpg"));
  await expect(page.locator("#crop")).toBeVisible();
  await expect(cropLanguage(page)).toBeVisible();
  await expect(cropLanguage(page)).toContainText("Bogens sprog · Dansk");
  await expect(cropLanguage(page)).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
  await page.click("#cropOk");   // The only tap.
  await expect(page.locator("#crop")).toBeHidden();
  await expect.poll(async () => (await storedPages(page)).map(p => p.lang)).toEqual(["da"]);
});

test("Cancelling the first photo after changing the language keeps no book and the earlier choice", async ({ page }) => {
  await holdRecognition(page);
  await fresh(page);
  await page.setInputFiles("#file", fixture("side-da.jpg"));
  await chooseCropLanguage(page, "Engelsk");
  await expect(cropLanguage(page)).toContainText("Bogens sprog · Engelsk");
  await page.click("#cropCancel");
  await expect(page.locator("#start")).toBeVisible();
  await expect(startLanguage(page)).toHaveAttribute("data-v", "da");
  expect(await storedPages(page)).toEqual([]);
  await page.reload();
  await expect(startLanguage(page)).toHaveAttribute("data-v", "da");
  await expect(page.locator(".book")).toHaveCount(0);
});

test("Photos added to a saved book use the book's language, not the language chosen for new books", async ({ page }) => {
  await holdRecognition(page);
  await fresh(page);
  await seedBooks(page, [{ id: "danish", title: "En dansk bog", texts: ["Hunden sover."], lang: "da" }]);
  await page.click('#langStart button[data-v="de"]');
  await page.locator(".book").click();
  await openWorkshop(page);
  await chooseAddedPages(page, ["side-da.jpg"]);
  await expect(page.locator("#crop")).toBeVisible();
  await expect(cropLanguage(page), "the book's language is settled already").toBeHidden();
  await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
  await page.click("#cropOk");
  await expect.poll(async () => (await storedPages(page)).map(p => p.lang)).toEqual(["da", "da"]);
  await goShelf(page);
  await expect(startLanguage(page), "new books stay German").toHaveAttribute("data-v", "de");
});

test.describe("A German-speaking parent with a Danish book", () => {
  test.use({ locale: "de-DE" });

  test("prepares two Danish pages in a German interface: recognition reads Danish", async ({ page }) => {
    // The real text recognition, recording the languages it is started with.
    await page.route("**/tesseract.min.js", async route => {
      const original = await (await route.fetch()).text();
      await route.fulfill({ contentType: "text/javascript", body: `${original}
        ;(() => { const create = Tesseract.createWorker; window.ocrLanguages = [];
          Tesseract.createWorker = (languages, ...rest) => { window.ocrLanguages.push(...languages.map(l => l.code)); return create(languages, ...rest); }; })();` });
    });
    await fresh(page);
    await expect(page.locator("html")).toHaveAttribute("lang", "de");
    await expect(startLanguage(page)).toHaveAttribute("data-v", "de");

    await page.setInputFiles("#file", [fixture("side-da.jpg"), fixture("side-bjorn.jpg")]);
    await expect(page.locator("#crop")).toBeVisible();
    await expect(cropLanguage(page)).toContainText("Sprache des Buchs · Deutsch");
    await chooseCropLanguage(page, "Dänisch");
    await expect(cropLanguage(page)).toContainText("Sprache des Buchs · Dänisch");
    await expect(cropLanguage(page)).toBeFocused();
    await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
    await page.click("#cropOk");
    await expect(page.locator("#cropMsg")).toContainText("Bild 2 von 2");
    await expect(cropLanguage(page), "the language is settled by the first photo").toBeHidden();
    await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
    await page.click("#cropOk");

    await expect.poll(async () => (await storedPages(page)).map(p => p.status), { timeout: 200_000 }).toEqual(["done", "done"]);
    const stored = await storedPages(page);
    expect(stored.map(p => p.lang)).toEqual(["da", "da"]);
    expect(await storedBookLanguage(page), "the first photo settles the book's own language too").toBe("da");
    expect(stored[0].text).toContain("Søren");
    expect(stored[1].text).toContain("bjørn");
    expect(new Set(await page.evaluate(() => (window as unknown as { ocrLanguages: string[] }).ocrLanguages))).toEqual(new Set(["dan"]));

    await expect(page.locator("html")).toHaveAttribute("lang", "de");
    await expect(page.locator("#thumbs .thumb > button").first()).toHaveAttribute("title", "Seite 1");
    await goShelf(page);
    await expect(page.locator('#uiLang button.on')).toHaveAttribute("data-v", "de");
    await expect(startLanguage(page), "the next new book starts in the language just used").toHaveAttribute("data-v", "da");
  });
});

test("The book language is offered again when the first photo of a batch is skipped", async ({ page }) => {
  await holdRecognition(page);
  await fresh(page);
  await page.setInputFiles("#file", [fixture("side-da.jpg"), fixture("side-bjorn.jpg")]);
  await chooseCropLanguage(page, "Tysk");
  await page.click("#cropCancel");   // Skip this photo.
  await expect(page.locator("#cropMsg")).toContainText("Billede 2 af 2");
  await expect(cropLanguage(page)).toContainText("Bogens sprog · Tysk");
  await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
  await page.click("#cropOk");
  await expect.poll(async () => (await storedPages(page)).map(p => p.lang)).toEqual(["de"]);
});

test("Escape closes the language choice without leaving the photo", async ({ page }) => {
  await holdRecognition(page);
  await fresh(page);
  await page.setInputFiles("#file", fixture("side-da.jpg"));
  await cropLanguage(page).click();
  await expect(page.locator("#cropLangChoice")).toBeVisible();
  await expect(page.locator('#cropLangChoice button[aria-pressed="true"]')).toHaveText("Dansk");
  await page.keyboard.press("Escape");
  await expect(page.locator("#cropLangChoice")).toBeHidden();
  await expect(cropLanguage(page)).toBeFocused();
  await expect(page.locator("#crop")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#crop")).toBeHidden();
});

// The language in Book settings is the book's own language: photos added later are read in it, and
// the setting shows it, also when it differs from the first page or the language of new books (#266).
test.describe("The language chosen in Book settings", () => {
  test.use({ locale: "de-DE" });

  test("is saved on the book at once, not only when a photo is added or the shelf is left", async ({ page }) => {
    await holdRecognition(page);
    await fresh(page);
    await seedBooks(page, [{ id: "german", title: "Ein deutsches Buch", texts: ["Oma mag Ananas.", "Der Hund schläft."], lang: "de" }]);
    await page.locator(".book").click();
    await chooseBookLanguage(page, 1, "da");
    await expect.poll(() => storedBookLanguage(page)).toBe("da");
  });

  test("is declared by the e-book, also when it differs from the first page", async ({ page }, info) => {
    await holdRecognition(page);
    await fresh(page);
    await seedBooks(page, [{ id: "german", title: "Ein deutsches Buch", texts: ["Oma mag Ananas.", "Der Hund schläft."], lang: "de" }]);
    await page.locator(".book").click();
    await chooseBookLanguage(page, 1, "da");
    const [download] = await Promise.all([page.waitForEvent("download"), bookAction(page, "exportBtn")]);
    const file = info.outputPath("german-book.epub");
    await download.saveAs(file);
    const files = unzipSync(new Uint8Array(fs.readFileSync(file)));
    expect(strFromU8(files["OEBPS/content.opf"])).toContain("<dc:language>da</dc:language>");
  });

  test("is used for a photo added at the end and shown when the book is opened again", async ({ page }) => {
    await holdRecognition(page);
    await fresh(page);
    await seedBooks(page, [{ id: "german", title: "Ein deutsches Buch", texts: ["Oma mag Ananas.", "Der Hund schläft."], lang: "de" }]);
    await page.locator(".book").click();
    await chooseBookLanguage(page, 1, "da");
    await chooseAddedPages(page, ["side-da.jpg"]);
    await acceptCrop(page);
    await expect.poll(async () => (await storedPages(page)).map(p => p.lang)).toEqual(["de", "da", "da"]);
    // New books start in German again: the book keeps its own language.
    await goShelf(page);
    await page.click('#langStart button[data-v="de"]');
    await page.reload();
    await page.locator(".book").click();
    await openBookOptions(page);
    await expect(bookSettingsLanguage(page)).toHaveAttribute("data-v", "da");
  });

  test("is used for photos inserted before and after a page in another language", async ({ page }) => {
    await holdRecognition(page);
    await fresh(page);
    await seedBooks(page, [{ id: "german", title: "Ein deutsches Buch", texts: ["Oma mag Ananas.", "Der Hund schläft."], lang: "de" }]);
    await page.locator(".book").click();
    await chooseBookLanguage(page, 1, "da");
    await photoAt(page, "insertBeforeBtn", 0);   // Before the German first page.
    await expect.poll(async () => (await storedPages(page)).map(p => p.lang)).toEqual(["da", "de", "da"]);
    await photoAt(page, "insertAfterBtn", 1);    // After the German page.
    await expect.poll(async () => (await storedPages(page)).map(p => p.lang)).toEqual(["da", "de", "da", "da"]);
  });

  test("does not change the language of a page whose photo is replaced", async ({ page }) => {
    await holdRecognition(page);
    await fresh(page);
    await seedBooks(page, [{ id: "german", title: "Ein deutsches Buch", texts: ["Oma mag Ananas.", "Der Hund schläft."], lang: "de" }]);
    await page.locator(".book").click();
    await chooseBookLanguage(page, 1, "da");
    await photoAt(page, "replacePhotoBtn", 0);
    await expect.poll(async () => (await storedPages(page)).map(p => [p.lang, p.photo])).toEqual([["de", true], ["da", false]]);
  });

  test("shows a Danish book as Danish while new books are German, and adds Danish photos", async ({ page }) => {
    await holdRecognition(page);
    await fresh(page);
    await page.setInputFiles("#file", fixture("side-da.jpg"));
    await chooseCropLanguage(page, "Dänisch");
    await acceptCrop(page);
    await goShelf(page);
    await page.click('#langStart button[data-v="de"]');
    await page.locator(".book").click();
    await openBookOptions(page);
    await expect(bookSettingsLanguage(page)).toHaveAttribute("data-v", "da");
    await page.keyboard.press("Escape");
    await chooseAddedPages(page, ["side-da.jpg"]);
    await acceptCrop(page);
    await expect.poll(async () => (await storedPages(page)).map(p => p.lang)).toEqual(["da", "da"]);
  });
});

test("A book made before books had a language reads added photos in its first page's language, not the neighbour's", async ({ page }) => {
  await holdRecognition(page);
  await fresh(page);
  await seedBooks(page, [{ id: "legacy", title: "Ein altes Buch", texts: ["Oma mag Ananas.", "Hunden sover."], langs: ["de", "da"] }]);
  await page.locator(".book").click();
  await openWorkshop(page);
  await photoAt(page, "insertBeforeBtn", 1);   // Before the Danish page.
  await expect.poll(async () => (await storedPages(page)).map(p => p.lang)).toEqual(["de", "de", "da"]);
});
