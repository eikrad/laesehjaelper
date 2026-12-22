import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { bookAction, checkText, fresh, openBookOptions, openRecognisedBook, openWorkshop, pageAction, seedBooks, setUiLanguage, storedPages } from "./helpers";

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

/** The photo of the page being checked is on screen and loaded. */
async function expectPhoto(page: Page) {
  const photo = page.locator("#origImg");
  await expect(photo).toBeVisible();
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
}
const step = (page: Page, n: number) => page.locator(".thumb > button").nth(n - 1);

test("\"Check text\" shows the page photo and its text together, and leads back to the finished page", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-overskrift.jpg"]);
  await openWorkshop(page);
  await expect(page.locator("#text"), "the workshop opens on the typeset page").toBeHidden();
  await expect(page.locator("#reader .pageview")).toBeVisible();
  const toggle = page.locator("#checkTextBtn");
  await toggle.click();
  await expectPhoto(page);
  await expect(page.locator("#text")).toBeVisible();
  await expect(page.locator("#text")).toBeEnabled();
  await expect(page.locator("#text")).toHaveValue(/Pindsvinet/);
  await expect(toggle, "no on-screen keyboard over the photo").toBeFocused();
  for (const id of ["#reader", "#readBtn", "#compareBtn", "#prev", "#next", "#edgePrev", "#edgeNext"]) await expect(page.locator(id), id).toBeHidden();
  // The editing rules stay: an empty line starts a paragraph, "·" splits syllables, asterisks make bold.
  await page.fill("#text", "Et *stort* pind·svin.\n\nEt nyt afsnit.");
  await toggle.click();
  await expect(page.locator("#text")).toBeHidden();
  await expect(page.locator("#reader .w.b")).toHaveText("stort");
  await expect(page.locator('#reader .w[data-word="pindsvin"] .s')).toHaveText(["pind", "svin"]);
  await expect(page.locator("#reader p")).toHaveText(["Et stort pindsvin.", "Et nyt afsnit."]);
  await expect(page.locator("#readBtn")).toBeVisible();
});

test("The check view names its controls and the page in every interface language", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-overskrift.jpg"]);
  for (const [lang, check, back, text, position] of [
    ["da", "Tjek teksten", "Tilbage til bogen", "Sidens tekst", "Side 1 / 2"],
    ["de", "Text prüfen", "Zurück zum Buch", "Text der Seite", "Seite 1 / 2"],
    ["en", "Check text", "Back to the book", "Page text", "Page 1 / 2"],
  ]) {
    await openWorkshop(page);
    await setUiLanguage(page, lang);
    await page.getByRole("button", { name: check, exact: true }).click();
    await expect(page.getByRole("textbox", { name: text, exact: true })).toBeVisible();
    await expect(page.locator("#checkPage")).toHaveText(position);
    await page.getByRole("button", { name: back, exact: true }).click();
    await expect(page.locator("#text")).toBeHidden();
    await expect(page.locator("#checkPage")).toBeHidden();
  }
});

test("\"Correct this page\" opens the check view on that page, and Back returns to reading it", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-overskrift.jpg"]);
  await page.click("#next");
  await expect(page).toHaveURL(/#read\/recognised\/recognised-1$/);
  await page.click("#editBookBtn"); await page.click("#correctPageBtn");
  await expectPhoto(page);
  await expect(page.locator("#text")).toBeFocused();
  await expect(page.locator("#checkPage")).toHaveText("Side 2 / 2");
  await expect(page).toHaveURL(/#edit\/recognised\/recognised-1$/);
  await page.goBack();
  await expect(page).toHaveURL(/#read\/recognised\/recognised-1$/);
  await expect(page.locator("#reader .pageview")).toBeVisible();
  await expect(page.locator("#text")).toBeHidden();
  await expect(page.locator("#readBtn")).toBeVisible();
});

test("The photo is there while checking even when reading does not show it", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg"]);
  await page.click("#setBtn");
  await page.click('#viewSet button[data-v="tekst"]'); await page.click('#origToggle button[data-v="aus"]');
  await page.click("#setClose");
  await expect(page.locator("#orig")).toBeHidden();
  await openWorkshop(page); await page.click("#checkTextBtn");
  await expectPhoto(page);
  await page.click("#checkTextBtn");
  await expect(page.locator("#orig"), "the reader's own choice stays").toBeHidden();
});

test("Tapping a step opens that page in the check view; a page still being recognised shows its photo and moving progress", async ({ page }) => {
  await heldRecognition(page);
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg", "side-da.jpg"], [{}, { status: "wait" }, { status: "wait" }]);
  await recognising(page);
  await openWorkshop(page); await page.click("#checkTextBtn");
  await expect(states(page)).toHaveText(["Klar", "Teksten genkendes …", "Venter på genkendelse …"]);
  await expect(step(page, 1)).toHaveAttribute("aria-current", "step");
  await step(page, 2).click();
  await expectPhoto(page);
  await expect(page.locator("#text")).toBeHidden();
  await expect(page.locator("#reader .status")).toContainText("Teksten genkendes …");
  const bar = page.locator("#reader .bar i"), width = () => bar.evaluate(el => (el as HTMLElement).style.width);
  expect(await width()).toBe("25%");   // Half of the first of two passes.
  await expect(step(page, 1)).not.toHaveAttribute("aria-current", /./);
  await expect(step(page, 2)).toHaveAttribute("aria-current", "step");
  await expect(page.locator("#checkTextBtn"), "the way back stays open").toBeEnabled();
  await finishRecognition(page, "Den anden side.");
  await expect(page.locator("#text")).toHaveValue("Den anden side.");
  await expect(page.locator("#text")).toBeVisible();
  await expect(page.locator("#reader")).toBeHidden();
  await step(page, 3).click();
  await recognising(page);
  await finishRecognition(page, null);
  await expect(page.locator("#reader .status")).toContainText("Genkendelsen mislykkedes.");
  await expectPhoto(page);
  await page.click("#checkTextBtn");
  await expect(page.locator("#reader .status")).toBeVisible();
  await expect(page.locator("#checkTextBtn"), "only a recognised page can be checked").toBeDisabled();
});

test("Progress moves on while the page being recognised is shown", async ({ page }) => {
  await page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body: `
    window.Tesseract = { createWorker: async (languages, mode, options) => ({ setParameters: async () => {}, recognize: () => {
      window.reportProgress = progress => options.logger({ status: "recognizing text", progress });
      return new Promise(() => {});
    } }) };
  ` }));
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"], [{}, { status: "wait" }]);
  await page.waitForFunction(() => "reportProgress" in window);
  await openWorkshop(page); await page.click("#checkTextBtn"); await step(page, 2).click();
  const bar = page.locator("#reader .bar"), filled = async () => {
    const [all, part] = [(await bar.boundingBox())!, (await bar.locator("i").boundingBox())!];
    return Math.round(100 * part.width / all.width);
  };
  for (const progress of [0.4, 0.9]) {
    await page.evaluate(p => (window as unknown as { reportProgress: (p: number) => void }).reportProgress(p), progress);
    await expect.poll(filled).toBe(progress * 50);
  }
});

test("Steps can be opened with the keyboard and keep the focus", async ({ page }) => {
  await seedBooks(page, [{ id: "keys", title: "En bog til tasterne", texts: ["Første side.", "Anden side.", "Tredje side."] }]);
  await page.locator(".book").click();
  await checkText(page);
  await step(page, 1).focus();
  await page.keyboard.press("Tab"); await page.keyboard.press("Enter");
  await expect(page.locator("#text")).toHaveValue("Anden side.");
  await expect(step(page, 2)).toBeFocused();
  await page.keyboard.press("Tab"); await page.keyboard.press("Space");
  await expect(page.locator("#text")).toHaveValue("Tredje side.");
  await expect(step(page, 3)).toBeFocused();
});

test("Moving text boxes and resetting them lead from the check view to the typeset page", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg"]);
  await checkText(page);
  await pageAction(page, "moveBtn");
  await expect(page.locator("#text")).toBeHidden();
  await expect(page.locator("#reader .grip").first()).toBeVisible();
  const box = page.locator("#reader .tbox").first(), before = await box.getAttribute("style");
  const b = (await box.boundingBox())!;
  await page.mouse.move(b.x + 20, b.y + 10); await page.mouse.down();
  await page.mouse.move(b.x + 50, b.y + 40, { steps: 4 }); await page.mouse.up();
  await expect(box).not.toHaveAttribute("style", before!);
  await page.click("#checkTextBtn");
  await expect(page.locator("#reader .grip"), "checking ends moving").toHaveCount(0);
  await expect(page.locator("#text")).toBeVisible();
  await pageAction(page, "resetPlaceBtn");
  await expect(page.locator("#reader .tbox").first()).toBeVisible();
  await expect(page.locator("#resetPlaceBtn")).toBeDisabled();
  await expect(page.locator("#reader")).not.toHaveClass(/moving/);
});

test("A page without a photo and a page without recognised text can both be checked and typed in", async ({ page }) => {
  // The book opens for reading on its first page, so the text-only page comes first.
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"], [
    { input: null, photo: null, clean: null, paras: null, text: "Kun tekst.", rawText: "Kun tekst." },
    { text: "", rawText: "", paras: [], clean: null },
  ]);
  await checkText(page);
  await expect(page.locator("#orig"), "no photo, no empty frame").toBeHidden();
  await expect(page.locator("#text")).toHaveValue("Kun tekst.");
  await step(page, 2).click();
  await expectPhoto(page);
  await expect(page.locator("#text")).toBeEnabled();
  await expect(page.locator("#text")).toHaveValue("");
  await page.fill("#text", "Skrevet af en voksen.");
  await expect.poll(async () => (await storedPages(page))[1].text).toBe("Skrevet af en voksen.");
});
