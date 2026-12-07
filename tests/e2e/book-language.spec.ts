import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { chooseAddedPages, fixture, fresh, goShelf, openWorkshop, seedBooks, storedPages } from "./helpers";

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
