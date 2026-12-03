import type { Page } from "@playwright/test";
import { SAMPLE_TEXT } from "../../src/sample";
import { expect, test } from "./fixtures";
import { fixture, fresh, openBookOptions, openReadingSetup, readBook, seedBooks, setUiLanguage } from "./helpers";

// The sample page (#265): a self-made illustrated page, recognised beforehand, opened in the real
// reader. A parent compares the photo with the reading view, tries one optional aid without changing
// the reader's saved settings, and goes on to their own first photo or back to the shelf.

test.beforeEach(async ({ page }) => { await fresh(page); });

const UI = {
  da: { sample: "Prøv et eksempel", region: "Eksempelside", compare: "Sammenlign", photo: "Foto af bogen", reading: "Læsevisning", tryAid: "Prøv farvede stavelser", own: "Fotografér din egen side", exit: "Tilbage til bogreolen" },
  de: { sample: "Beispiel ausprobieren", region: "Beispielseite", compare: "Vergleichen", photo: "Foto vom Buch", reading: "Leseansicht", tryAid: "Farbige Silben ausprobieren", own: "Eigene Seite fotografieren", exit: "Zurück zum Bücherregal" },
  en: { sample: "Try a sample", region: "Sample page", compare: "Compare", photo: "Book photo", reading: "Reading view", tryAid: "Try coloured syllables", own: "Photograph your own page", exit: "Back to the bookshelf" },
} as const;

const words = (text: string) => text.match(/[\p{L}]+/gu)!;
const readingWords = (page: Page) => page.locator("#reader .w").evaluateAll(ws => ws.map(w => (w as HTMLElement).dataset.word));
/** Whether a word's first two syllables have different colours. */
const coloured = (page: Page, word: string) => page.locator(`#reader .w[data-word="${word}"]`).first().evaluate(w => {
  const [a, b] = [...w.querySelectorAll(".s")].map(s => getComputedStyle(s).color);
  return a !== b;
});
/** A reader other than the first, with their own saved settings, as a family would have it. */
async function seedReader(page: Page, settings: Record<string, string | number>) {
  await page.evaluate(settings => {
    const all = { ui: "en", lang: "en", ...settings };
    localStorage.setItem("lesehelfer", JSON.stringify(all));
    localStorage.setItem("laesehjaelper-profiles", JSON.stringify({ active: "mia", list: [{ id: "first", name: "Reader 1", settings: {} }, { id: "mia", name: "Mia", settings }] }));
  }, settings);
  await page.reload();
}
const savedSettings = (page: Page) => page.evaluate(() => [localStorage.getItem("lesehelfer"), localStorage.getItem("laesehjaelper-profiles")]);

for (const lang of ["da", "de", "en"] as const) test(`The ${lang} sample opens an illustrated page in the reader, with the same words as its photo, one at a time`, async ({ page }) => {
  const ui = UI[lang];
  await setUiLanguage(page, lang);
  await page.click(`#langStart button[data-v="${lang}"]`);
  await page.getByRole("button", { name: ui.sample, exact: true }).click();
  const sample = page.getByRole("region", { name: ui.region });
  await expect(sample).toBeVisible();
  // The real reader shows the book page: the picture with the text in the reading font, recognised beforehand.
  await expect(page.locator("#reader .pageview img")).toBeVisible();
  await expect(page.locator("#reader .tbox").first()).toBeVisible();
  expect(await readingWords(page)).toEqual(words(SAMPLE_TEXT[lang]));
  const compare = sample.getByRole("group", { name: ui.compare });
  const photo = compare.getByRole("button", { name: ui.photo }), reading = compare.getByRole("button", { name: ui.reading });
  await expect(reading).toHaveAttribute("aria-pressed", "true");
  await expect(photo).toHaveAttribute("aria-pressed", "false");
  // The photo replaces the reading view: one legible version at a time, on every screen.
  await photo.click();
  await expect(photo).toHaveAttribute("aria-pressed", "true");
  const shown = page.locator("#reader img.origfull");
  await expect(shown).toBeVisible();
  expect(await shown.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(shown).toHaveAttribute("src", new RegExp(`sample/${lang}-photo\\.jpg$`));
  await expect(page.locator("#reader .tbox")).toHaveCount(0);
  await reading.click();
  await expect(reading).toHaveAttribute("aria-pressed", "true");
  await expect(shown).toHaveCount(0);
  expect(await readingWords(page)).toEqual(words(SAMPLE_TEXT[lang]));
});

test("Trying coloured syllables shows them on the same sentence, undoes, and leaves a reader's saved settings as they were", async ({ page }) => {
  await seedReader(page, { size: 40, mode: "aus", ls: 0.12 });
  const before = await savedSettings(page);
  await page.getByRole("button", { name: UI.en.sample, exact: true }).click();
  const tryAid = page.getByRole("button", { name: UI.en.tryAid });
  await expect(tryAid).toHaveAttribute("aria-pressed", "false");
  await expect(tryAid).toHaveAccessibleDescription(/only in this sample/i);
  await expect(page.locator('#reader .w[data-word="hedgehog"]').first()).toBeVisible();
  expect(await coloured(page, "hedgehog")).toBe(false);
  await tryAid.click();
  await expect(tryAid).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => coloured(page, "hedgehog")).toBe(true);
  // The reading setup still shows the reader's own choice, and nothing was saved.
  expect(await savedSettings(page)).toEqual(before);
  await tryAid.click();
  await expect(tryAid).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => coloured(page, "hedgehog")).toBe(false);
  // Try again, then leave without undoing: the saved settings stay, and reopening starts from them.
  await tryAid.click();
  await page.getByRole("button", { name: UI.en.exit }).click();
  await expect(page.locator("#start")).toBeVisible();
  expect(await savedSettings(page)).toEqual(before);
  await page.reload();
  await page.getByRole("button", { name: UI.en.sample, exact: true }).click();
  await expect(page.getByRole("button", { name: UI.en.tryAid })).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator('#reader .w[data-word="hedgehog"]').first()).toBeVisible();
  expect(await coloured(page, "hedgehog")).toBe(false);
  await expect(page.locator(":root")).toHaveCSS("--size", "40px");
});

test("A reader who already has coloured syllables sees them in the sample, can try without, and keeps them in their books", async ({ page }) => {
  await seedReader(page, { mode: "farbe" });
  await seedBooks(page, [{ id: "ours", title: "Our book", texts: ["The little hedgehog sleeps.", "The second page.", "The last page."], lang: "en", lastPage: 1 }]);
  const before = await savedSettings(page);
  await page.getByRole("button", { name: UI.en.sample, exact: true }).click();
  const tryAid = page.getByRole("button", { name: UI.en.tryAid });
  await expect(tryAid).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => coloured(page, "hedgehog")).toBe(true);
  await tryAid.click();
  await expect.poll(() => coloured(page, "hedgehog")).toBe(false);
  await page.click("#homeBtn");
  // Their book keeps its reading position and their colours; the sample took no place on the shelf.
  await expect(page.locator(".book")).toHaveCount(1);
  await expect(page.locator(".book")).toContainText("Continue on page 2 of 3");
  expect(await savedSettings(page)).toEqual(before);
  await page.locator(".book").click();
  await expect(page.locator("#count")).toHaveText("2 / 3");
  await page.click("#prev");
  await expect.poll(() => coloured(page, "hedgehog")).toBe(true);
});

test("The sample is reopened after a reload, and leaving it returns to the shelf without leaving a book", async ({ page }) => {
  await setUiLanguage(page, "en");
  await page.getByRole("button", { name: UI.en.sample, exact: true }).click();
  await expect(page.locator("#readingTitle")).toHaveText("Sample page");
  await page.reload();
  await expect(page.getByRole("region", { name: UI.en.region })).toBeVisible();
  await expect(page.locator("#reader .tbox").first()).toBeVisible();
  await page.getByRole("button", { name: UI.en.exit }).click();
  await expect(page.locator("#startExample")).toBeVisible();
  await expect(page.locator(".book")).toHaveCount(0);
  await page.getByRole("button", { name: UI.en.sample, exact: true }).click();
  await expect(page.getByRole("region", { name: UI.en.region })).toBeVisible();
});

test("From the sample a parent photographs their own first page, which becomes a real book", async ({ page }) => {
  await setUiLanguage(page, "en");
  await page.getByRole("button", { name: UI.en.sample, exact: true }).click();
  const [picker] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: UI.en.own }).click()]);
  await picker.setFiles(fixture("foto-bord.jpg"));
  await expect(page.locator("#crop")).toBeVisible();
  await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
  await page.click("#cropOk");
  await expect(page.locator("#thumbs .thumb")).toHaveCount(1);
  await expect(page.getByRole("region", { name: UI.en.region })).toBeHidden();
  // The new book took the sample's place: reading it, and Back from there, never lead into the sample.
  await page.click("#readBookBtn");
  await expect(page.locator("#readingTitle")).toHaveText("Untitled book");
  await expect(page.getByRole("region", { name: UI.en.region })).toBeHidden();
  await page.goBack();
  await expect(page.locator("#start")).toBeVisible();
  await expect(page.locator(".book")).toHaveCount(1);
});

test("The sample controls work with the keyboard and show where the focus is", async ({ page }) => {
  await setUiLanguage(page, "en");
  await page.getByRole("button", { name: UI.en.sample, exact: true }).click();
  const photo = page.getByRole("button", { name: UI.en.photo });
  for (let i = 0; i < 20 && !await photo.evaluate(el => el === document.activeElement); i++) await page.keyboard.press("Tab");
  await expect(photo).toBeFocused();
  expect(await photo.evaluate(el => { const s = getComputedStyle(el); return s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 2; })).toBe(true);
  await page.keyboard.press("Enter");
  await expect(page.locator("#reader img.origfull")).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: UI.en.reading })).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page.locator("#reader .tbox").first()).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: UI.en.tryAid })).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page.getByRole("button", { name: UI.en.tryAid })).toHaveAttribute("aria-pressed", "true");
});

test("Changing the sample's book language shows the prepared page in that language", async ({ page }) => {
  await setUiLanguage(page, "en");
  await page.click('#langStart button[data-v="da"]');
  await page.getByRole("button", { name: UI.en.sample, exact: true }).click();
  await expect(page.locator("#reader .tbox").first()).toContainText("pindsvin");
  await openBookOptions(page);
  await page.click('#langSet button[data-v="de"]');
  await readBook(page);
  await expect.poll(() => readingWords(page)).toEqual(words(SAMPLE_TEXT.de));
  await page.getByRole("button", { name: UI.en.photo }).click();
  await expect(page.locator("#reader img.origfull")).toHaveAttribute("src", /sample\/de-photo\.jpg$/);
});

test("A newly installed app can compare the sample on its first offline visit", async ({ page, context }) => {
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await page.click("#demoBtn");
  await expect(page.locator("#reader .tbox").first()).toHaveText(/pindsvin/);
  await page.click("#samplePhotoBtn");
  await expect.poll(() => page.locator("#reader img.origfull").evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
});

test("In text view the sample shows one version at a time even with original photos enabled", async ({ page }) => {
  await seedReader(page, { view: "tekst", orig: "an" });
  await page.click("#demoBtn");
  await expect(page.locator("#reader")).toContainText("hedgehog");
  await expect(page.locator("#orig")).toBeHidden();
  await page.click("#samplePhotoBtn");
  await expect(page.locator("#reader img.origfull")).toBeVisible();
  await expect(page.locator("#reader .w")).toHaveCount(0);
});

test("An explicit reading aid choice takes effect after trying sample colours", async ({ page }) => {
  await page.click("#demoBtn");
  await page.click("#sampleSylBtn");
  await expect(page.locator("#sampleSylBtn")).toHaveAttribute("aria-pressed", "true");
  await openReadingSetup(page);
  await page.click('#mode button[data-v="aus"]');
  await page.click("#setClose");
  await expect(page.locator("#sampleSylBtn")).toHaveAttribute("aria-pressed", "false");
});

test("Pasting a family's first photo into the sample starts a real book", async ({ page }) => {
  await page.click("#demoBtn");
  await expect(page.locator("#sampleBar")).toBeVisible();
  await page.evaluate(async () => {
    const blob = await (await fetch("sample/da-photo.jpg")).blob();
    const images = new DataTransfer();
    images.items.add(new File([blob], "family.jpg", { type: blob.type }));
    document.dispatchEvent(new ClipboardEvent("paste", { clipboardData: images }));
  });
  await expect(page.locator("#crop")).toBeVisible();
  await page.click("#cropWhole");
  await expect(page.locator("#thumbs .thumb")).toHaveCount(1);
  await readBook(page);
  await page.click("#homeBtn");
  await expect(page.locator(".book")).toHaveCount(1);
});

test.describe("Sample language downloads", () => {
  test.use({ serviceWorkers: "block" });

  test("A failed language download shows only the new language's text and retries on reopening", async ({ page }) => {
    await page.click("#demoBtn");
    await expect(page.locator("#reader .tbox").first()).toContainText("pindsvin");
    await page.route("**/sample/de.json", route => route.abort(), { times: 1 });
    await openBookOptions(page);
    await page.click('#langSet button[data-v="de"]');
    await readBook(page);
    await expect.poll(() => readingWords(page)).toEqual(words(SAMPLE_TEXT.de));
    await expect(page.locator("#reader .pageview")).toHaveCount(0);
    await expect(page.locator("#samplePhotoBtn")).toBeHidden();
    await page.click("#sampleExitBtn");
    await page.click("#demoBtn");
    await expect(page.locator("#reader .tbox").first()).toContainText("Igel");
    await expect(page.locator("#samplePhotoBtn")).toBeVisible();
  });

  test("The latest sample language wins when a previous download finishes late", async ({ page }) => {
    await page.click("#demoBtn");
    await expect(page.locator("#reader .tbox").first()).toContainText("pindsvin");
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/sample/de.json", async route => { await pending; await route.continue(); });
    await openBookOptions(page);
    await Promise.all([page.waitForRequest("**/sample/de.json"), page.click('#langSet button[data-v="de"]')]);
    await page.click('#langSet button[data-v="en"]');
    await readBook(page);
    await expect(page.locator("#reader .tbox").first()).toContainText("hedgehog");
    const finished = page.waitForEvent("requestfinished", req => req.url().endsWith("/sample/de.json"));
    release();
    await finished;
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    expect(await readingWords(page)).toEqual(words(SAMPLE_TEXT.en));
  });
});
