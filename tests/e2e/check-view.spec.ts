import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { bookAction, checkText, fresh, openBookOptions, openRecognisedBook, openWorkshop, pageAction, setUiLanguage, storedPages } from "./helpers";

// Checking a book (#208): the page photo and its recognised text together, page by page.
// The fake text recognition must not come from the service worker's cache.
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => { await fresh(page); });

/** Text recognition that reports half of its first pass and then waits for finishRecognition(). */
async function heldRecognition(page: Page) {
  await page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body: `
    let firstPass = true, text = "";
    window.Tesseract = { createWorker: async (languages, mode, options) => ({ setParameters: async () => {}, recognize: async () => {
      if (firstPass) {
        options.logger({ status: "recognizing text", progress: 0.5 });
        text = await new Promise(resolve => { window.finishRecognition = resolve; });
        if (text === null) throw new Error("Recognition unavailable");
      }
      firstPass = !firstPass;
      return { data: { text, blocks: null } };
    } }) };
  ` }));
}
type Held = { finishRecognition?: (text: string | null) => void };
/** Wait until a page is being recognised. */
const recognising = (page: Page) => page.waitForFunction(() => !!(window as unknown as Held).finishRecognition);
/** Let the page being recognised finish with a text, or fail (null). */
const finishRecognition = (page: Page, text: string | null) => page.evaluate(text => {
  const held = window as unknown as Held, finish = held.finishRecognition!;
  delete held.finishRecognition; finish(text);
}, text);
const states = (page: Page) => page.locator(".thumb .recognition");
/** Whether each stored page counts as checked on the device. */
const storedChecks = async (page: Page) => (await storedPages(page)).map(p => !!p.checked);

test("The page list names the pages an adult has checked; pages of older books are ready", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-overskrift.jpg"], [{ checked: true }]);
  await openWorkshop(page);
  for (const [lang, checked, ready] of [["da", "Tjekket", "Klar"], ["de", "Geprüft", "Bereit"], ["en", "Checked", "Ready"]]) {
    await setUiLanguage(page, lang);
    await expect(states(page)).toHaveText([checked, ready]);
  }
  await expect(page.locator(".thumb > button").first()).toHaveAccessibleName("Page 1, Checked");
});

test("Recognising a page again takes its check back; the other pages keep theirs", async ({ page }) => {
  await heldRecognition(page);
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"], [{ checked: true }, { checked: true }]);
  await pageAction(page, "reocrBtn", 0);
  await recognising(page);
  await expect.poll(() => storedChecks(page), "already while the text is recognised").toEqual([false, true]);
  await finishRecognition(page, "En ny original tekst.");
  await expect(states(page)).toHaveText(["Klar", "Tjekket"]);
  await expect.poll(async () => (await storedPages(page))[0].text).toBe("En ny original tekst.");
  await page.reload();
  await expect(states(page)).toHaveText(["Klar", "Tjekket"]);
});

for (const outcome of ["is still running", "has failed"]) {
  test(`A photographed page read in another language is not checked, also after a reload when recognition ${outcome}`, async ({ page }) => {
    await heldRecognition(page);
    await openRecognisedBook(page, ["side-da.jpg"], [{ checked: true }]);
    await openBookOptions(page); await page.click('#langSet button[data-v="de"]');
    await page.keyboard.press("Escape");
    await recognising(page);
    if (outcome === "has failed") {
      await finishRecognition(page, null);
      await expect(states(page)).toHaveText(["Genkendelsen mislykkedes."]);
    }
    await expect.poll(async () => (await storedPages(page)).map(p => [p.lang, p.status, !!p.checked])).toEqual([["de", "wait", false]]);
    await page.reload();
    await recognising(page);   // The page is read again, in the new language.
    await finishRecognition(page, "Ein neuer eigener Text.");
    await expect(states(page)).toHaveText(["Klar"]);
    await expect.poll(async () => (await storedPages(page)).map(p => [p.lang, p.text])).toEqual([["de", "Ein neuer eigener Text."]]);
  });
}

test("A page without a photo keeps its check when only its language changes", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg"], [{ checked: true, input: null, photo: null, clean: null, paras: null }]);
  await openBookOptions(page); await page.click('#langSet button[data-v="de"]');
  await expect.poll(async () => (await storedPages(page)).map(p => [p.lang, !!p.checked])).toEqual([["de", true]]);
  await expect(states(page)).toHaveText(["Tjekket"]);
});

test("Correcting a checked page's text keeps it checked", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg"], [{ checked: true }]);
  await checkText(page);
  await page.fill("#text", "Min egen rettelse.");
  await expect.poll(async () => (await storedPages(page)).map(p => [p.text, !!p.checked])).toEqual([["Min egen rettelse.", true]]);
  await expect(states(page)).toHaveText(["Tjekket"]);
});

test("A new crop takes a page's check back only once it is accepted", async ({ page }) => {
  await heldRecognition(page);
  await openRecognisedBook(page, ["side-da.jpg"], [{ checked: true }]);
  await pageAction(page, "recropBtn");
  await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
  await page.click("#cropCancel");
  await expect(page.locator("#crop")).toBeHidden();
  await expect(states(page)).toHaveText(["Tjekket"]);
  await pageAction(page, "recropBtn");
  await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
  await page.click("#cropWhole");
  await recognising(page);
  await finishRecognition(page, "En ny original tekst.");
  await expect(states(page)).toHaveText(["Klar"]);
  await expect.poll(() => storedChecks(page)).toEqual([false]);
});

test("Recognising the whole book takes back the check of replaced pages only", async ({ page }) => {
  await heldRecognition(page);
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"], [{ checked: true, manualEdits: false }, { checked: true, manualEdits: false }]);
  await bookAction(page, "reprocessBookBtn"); await page.click("#batchStart");
  await recognising(page);
  await expect(states(page).first(), "the usable page stays as it is until it is replaced").toHaveText("Tjekket");
  await finishRecognition(page, "En ny original tekst.");
  await recognising(page);
  await finishRecognition(page, null);
  await expect(page.locator("#batchProgress")).toContainText("1 lykkedes · 1 mislykkedes");
  await expect(states(page)).toHaveText(["Klar", "Tjekket"]);
  await expect.poll(() => storedChecks(page)).toEqual([false, true]);
});
