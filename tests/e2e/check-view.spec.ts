import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { bookAction, checkText, failWrites, fresh, goShelf, holdStorage, openBookOptions, openRecognisedBook, openWorkshop, pageAction, seedBooks, setUiLanguage, storageWorks, storedPages } from "./helpers";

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
/** No message appears. Looks once: waiting for it to be gone would also accept one that was shown and left. */
async function expectNoMessage(page: Page) {
  await page.waitForTimeout(400);
  expect(await page.locator("#toast").evaluate(el => el.classList.contains("show") && el.textContent)).toBe(false);
}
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


/** An adult looks at the page before tapping; taps in the first half second after a page appears do nothing. */
const look = (page: Page) => page.waitForTimeout(600);
const confirm = async (page: Page) => { await look(page); await page.locator("#checkNext").click(); };

test("\"Looks right – next\" saves the page as checked and opens the next one", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-overskrift.jpg"]);
  await checkText(page);
  await confirm(page);
  await expect(page.locator("#checkPage")).toHaveText("Side 2 / 2");
  await expect(page.locator("#text")).toBeVisible();
  await expectPhoto(page);
  await expect(states(page)).toHaveText(["Tjekket", "Klar"]);
  await expect.poll(() => storedChecks(page)).toEqual([true, false]);
  await page.reload();
  await expect(states(page)).toHaveText(["Tjekket", "Klar"]);
  await expect(page.locator("#text"), "a reload shows the same page in the workshop").toBeHidden();
  await expect(page).toHaveURL(/#edit\/recognised\/recognised-1$/);
});

test("The actions for checking are named in every interface language and belong to the check view only", async ({ page }) => {
  await heldRecognition(page);
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"], [{}, { status: "wait" }]);
  for (const [lang, next, skip, crop] of [
    ["da", "Ser rigtigt ud – næste", "Spring over", "Beskær igen"],
    ["de", "Stimmt – weiter", "Überspringen", "Neu zuschneiden"],
    ["en", "Looks right – next", "Skip for now", "Crop again"],
  ]) {
    await openWorkshop(page);
    await expect(page.locator("#checkActions")).toBeHidden();
    await setUiLanguage(page, lang);
    await step(page, 1).click(); await page.click("#checkTextBtn");
    const names = () => page.locator("#dock button:visible").allTextContents();
    expect(await names()).toEqual([crop, next]);
    await step(page, 2).click();
    expect(await names()).toEqual([crop, skip]);
    await page.click("#checkTextBtn");
    await expect(page.locator("#checkActions")).toBeHidden();
  }
  await page.click("#readBookBtn");
  await expect(page.locator("#checkActions")).toBeHidden();
});

test("Checking goes through the book in order, also over checked pages, and ends on the book's overview", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg", "side-da.jpg"], [{}, { checked: true }, {}]);
  await checkText(page);
  await confirm(page);
  await expect(page.locator("#checkPage")).toHaveText("Side 2 / 3");
  await confirm(page);
  await expect(page.locator("#checkPage")).toHaveText("Side 3 / 3");
  await confirm(page);
  await expect(page.locator("#text")).toBeHidden();
  await expect(page.locator("#reader .pageview")).toBeVisible();
  await expect(page.locator("#toast")).toHaveText("Alle sider er tjekket.");
  await expect(page.locator("#checkTextBtn"), "the keyboard goes on from the page's main action").toBeFocused();
  await expect(states(page)).toHaveText(["Tjekket", "Tjekket", "Tjekket"]);
});

test("Pages still being recognised can be skipped one after another; skipping checks nothing", async ({ page }) => {
  await heldRecognition(page);
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg", "side-da.jpg"], [{}, { status: "wait" }, { status: "wait" }]);
  await checkText(page);
  await confirm(page);
  for (const n of [2, 3]) {
    await expect(page.locator("#checkPage")).toHaveText(`Side ${n} / 3`);
    await expect(page.locator("#checkNext")).toBeHidden();
    await look(page); await page.locator("#checkSkip").click();
  }
  await expect(page.locator("#checkPage")).toBeHidden();
  await expect(page.locator("#pageMenuBtn"), "a page without text has no main action to go on from").toBeFocused();
  await expectNoMessage(page);
  await expect(states(page)).toHaveText(["Tjekket", "Teksten genkendes …", "Venter på genkendelse …"]);
  await expect.poll(() => storedChecks(page)).toEqual([true, false, false]);
});

test("Starting in the middle, the end of the book does not claim that every page is checked", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"]);
  await openWorkshop(page); await step(page, 2).click(); await page.click("#checkTextBtn");
  await confirm(page);
  await expect(page.locator("#reader .pageview")).toBeVisible();
  await expect(states(page)).toHaveText(["Klar", "Tjekket"]);
  await expectNoMessage(page);
});

test("The message that all pages are checked does not take Undo away", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"]);
  await checkText(page);
  await pageAction(page, "deletePageBtn", 1);
  await expect(page.locator("#text"), "deleting a page stays in the check view").toBeVisible();
  await confirm(page);
  await expect(states(page)).toHaveText(["Tjekket"]);
  await expect(page.locator("#toastAction")).toHaveText("Fortryd");
  await page.click("#toastAction");
  await expect(states(page)).toHaveText(["Tjekket", "Klar"]);
});

test("A correction confirmed at once is saved with its check, and Back leads to reading the next page, then to the shelf", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-overskrift.jpg"]);
  await checkText(page);
  await look(page);
  await page.evaluate(() => {
    const text = document.getElementById("text") as HTMLTextAreaElement;
    text.value = "Rettet og godkendt."; text.dispatchEvent(new Event("input", { bubbles: true }));
    document.getElementById("checkNext")!.click();
  });
  await expect(page).toHaveURL(/#edit\/recognised\/recognised-1$/);
  await expect(page.locator("#text")).not.toHaveValue("Rettet og godkendt.");
  await page.goBack();
  await expect(page).toHaveURL(/#read\/recognised\/recognised-1$/);
  for (const id of ["#checkActions", "#text", "#checkTextBtn", "#thumbs"]) await expect(page.locator(id), id).toBeHidden();
  await expect(page.locator("#reader .pageview")).toBeVisible();
  await page.goBack();
  await expect(page.locator("#start")).toBeVisible();
  await expect(page).toHaveURL(/#shelf$/);
  await expect.poll(async () => (await storedPages(page)).map(p => [p.text === "Rettet og godkendt.", !!p.checked])).toEqual([[true, true], [false, false]]);
  await expect(page.locator(".book .resume"), "the book reopens where checking stopped").toHaveText("Fortsæt på side 2 af 2");
  await page.reload();
  await page.locator(".book").click();
  await expect(page).toHaveURL(/#read\/recognised\/recognised-1$/);
  await openWorkshop(page);
  await expect(states(page)).toHaveText(["Tjekket", "Klar"]);
});

test("Confirming a page does not protect it from recognising the whole book again", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"], [{ manualEdits: false }, { manualEdits: false }]);
  await checkText(page);
  await confirm(page);
  await bookAction(page, "reprocessBookBtn");
  await expect(page.locator("#batchPlan")).toContainText("2 behandles · 0 beskyttede");
});

test("\"Crop again\" opens the crop screen for this page and returns to checking it", async ({ page }) => {
  await heldRecognition(page);
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"], [{}, { photo: null }]);
  await openWorkshop(page); await page.click("#checkTextBtn");
  await page.click("#checkCrop");
  await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
  await page.click("#cropWhole");
  await recognising(page);
  await expect(page.locator("#checkSkip")).toBeVisible();
  await finishRecognition(page, "En ny original tekst.");
  await expect(page.locator("#text")).toHaveValue("En ny original tekst.");
  await step(page, 2).click();
  await expect(page.locator("#checkCrop"), "no uncropped photo of this page").toBeDisabled();
});

test("The keyboard confirms, skips and never runs through the book while a key is held", async ({ page }) => {
  await heldRecognition(page);
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg", "side-da.jpg", "side-da.jpg"], [{}, {}, { status: "wait" }, {}]);
  await checkText(page);
  await look(page);
  await page.locator("#checkNext").focus();
  await page.keyboard.down("Enter");
  for (let i = 0; i < 8; i++) { await page.waitForTimeout(100); await page.keyboard.down("Enter"); }   // A held key repeats.
  await page.keyboard.up("Enter");
  await expect(page.locator("#checkPage")).toHaveText("Side 2 / 4");
  await look(page); await page.keyboard.press("Space");
  await expect(page.locator("#checkPage")).toHaveText("Side 3 / 4");
  await expect(page.locator("#checkSkip"), "the focus follows the button that took its place").toBeFocused();
  await look(page); await page.keyboard.press("Enter");
  await expect(page.locator("#checkPage")).toHaveText("Side 4 / 4");
  await expect(page.locator("#checkNext")).toBeFocused();
  await expect.poll(() => storedChecks(page)).toEqual([true, true, false, false]);
  await look(page);
  await page.keyboard.down("Enter");
  for (let i = 0; i < 8; i++) { await page.waitForTimeout(100); await page.keyboard.down("Enter"); }
  await page.keyboard.up("Enter");
  await expect(page.locator("#text"), "holding the key at the end does not open the check view again").toBeHidden();
  await expect(states(page)).toHaveText(["Tjekket", "Tjekket", "Teksten genkendes …", "Tjekket"]);
});

// The same book open in two tabs: a tab left behind must not put its older copy over newer work (#208).
/** Open the page shown in `page` in a second tab. */
async function secondTab(page: Page) {
  const other = await page.context().newPage();
  await other.goto(page.url());
  return other;
}
/** The stored book record and the IDs of all stored pages, also of pages that are in no book. */
const storedBook = (page: Page) => page.evaluate(async () => {
  const db = await new Promise<IDBDatabase>(resolve => { const r = indexedDB.open("laesehjaelper", 1); r.onsuccess = () => resolve(r.result); });
  const tx = db.transaction(["books", "pages"]), books = tx.objectStore("books").getAll(), keys = tx.objectStore("pages").getAllKeys();
  await new Promise<void>(resolve => { tx.oncomplete = () => resolve(); });
  db.close();
  return { title: books.result[0].title as string, pageIds: books.result[0].pageIds as string[], lastPage: books.result[0].lastPage as number, pages: keys.result as string[] };
});

test("Confirming a page that was corrected in another tab keeps the correction and asks to check it again", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-overskrift.jpg"]);
  await checkText(page);
  const other = await secondTab(page);
  await checkText(other); await other.fill("#text", "Rettet i en anden fane.");
  await expect.poll(async () => (await storedPages(page))[0].text).toBe("Rettet i en anden fane.");
  await confirm(page);
  await expect(page.locator("#checkPage"), "going on does not wait for the device").toHaveText("Side 2 / 2");
  await page.waitForTimeout(400);   // Time enough to save.
  expect((await storedPages(page)).map(p => [p.text === "Rettet i en anden fane.", !!p.checked])).toEqual([[true, false], [false, false]]);
  await expect(page.locator("#toast")).toHaveText("Side 1 er blevet ændret i en anden fane. Tjek den igen.");
  await expect(states(page)).toHaveText(["Klar", "Klar"]);
  // The adult now sees the newer text, and can confirm that one.
  await step(page, 1).click();
  await expect(page.locator("#text")).toHaveValue("Rettet i en anden fane.");
  await confirm(page);
  await expect(states(page)).toHaveText(["Tjekket", "Klar"]);
  await expect.poll(async () => (await storedPages(page)).map(p => [p.text === "Rettet i en anden fane.", !!p.checked])).toEqual([[true, true], [false, false]]);
});

test("Confirming a page that was deleted in another tab does not bring it back", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg", "side-da.jpg"]);
  await checkText(page);
  const other = await secondTab(page);
  await pageAction(other, "deletePageBtn", 0);
  await pageAction(other, "deletePageBtn", 0);   // Only the latest deletion can be undone; the first is final now.
  await expect.poll(() => storedBook(page)).toMatchObject({ pageIds: ["recognised-2"], pages: ["recognised-1", "recognised-2"] });
  await confirm(page);   // Gone from the device.
  await page.waitForTimeout(400);   // Time enough to save.
  expect(await storedBook(page)).toMatchObject({ pageIds: ["recognised-2"], pages: ["recognised-1", "recognised-2"] });
  await expect(page.locator("#toast")).toHaveText("Side 1 er blevet slettet i en anden fane.");
  await expect(states(page)).toHaveText(["Klar", "Klar", "Klar"]);
  await confirm(page);   // Still there for Undo, but no page of the book.
  await expect(page.locator("#toast")).toHaveText("Side 2 er blevet slettet i en anden fane.");
  expect(await storedBook(page)).toMatchObject({ pageIds: ["recognised-2"], lastPage: 0, pages: ["recognised-1", "recognised-2"] });
});

test("Confirming and skipping keep the title and the page order from another tab", async ({ page }) => {
  await heldRecognition(page);
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg", "side-da.jpg"], [{}, { status: "wait" }, {}]);
  await checkText(page);
  const other = await secondTab(page);
  await other.route("**/tesseract.min.js", route => route.abort());
  await openWorkshop(other); await other.fill("#bookTitle", "Ny titel");
  await pageAction(other, "pageLaterBtn", 0);
  const newer = { title: "Ny titel", pageIds: ["recognised-1", "recognised-0", "recognised-2"] };
  await expect.poll(() => storedBook(page)).toMatchObject(newer);
  await confirm(page);
  await expect.poll(async () => (await storedPages(page)).map(p => [p.id, !!p.checked])).toEqual([["recognised-1", false], ["recognised-0", true], ["recognised-2", false]]);
  expect(await storedBook(page), "the book opens where checking stopped, wherever that page is now").toMatchObject({ ...newer, lastPage: 0 });
  await look(page); await page.locator("#checkSkip").click();
  await expect.poll(() => storedBook(page)).toMatchObject({ ...newer, lastPage: 2 });
});

test("A check that could not be saved is not shown, and never comes back over a newer correction", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg", "side-da.jpg"]);
  await checkText(page);
  await failWrites(page);
  await confirm(page);
  await expect(page.locator("#checkPage"), "going on does not wait for the device").toHaveText("Side 2 / 3");
  await expect(page.locator("#toast")).toHaveText("Side 1 kunne ikke gemmes som tjekket. Prøv igen.");
  await expect(states(page)).toHaveText(["Klar", "Klar", "Klar"]);
  await expect(page.locator(".thumb .unsaved"), "nothing to save again: the text is as it was").toHaveCount(0);
  await storageWorks(page);
  const other = await secondTab(page);
  await checkText(other); await step(other, 1).click(); await other.fill("#text", "Rettet i en anden fane.");
  await expect.poll(async () => (await storedPages(page))[0].text).toBe("Rettet i en anden fane.");
  await confirm(page);
  await expect.poll(() => storedChecks(page)).toEqual([false, true, false]);
  await page.fill("#text", "Rettet på side 3.");
  await expect.poll(async () => (await storedPages(page)).map(p => [p.text.startsWith("Rettet") ? p.text : "", !!p.checked]))
    .toEqual([["Rettet i en anden fane.", false], ["", true], ["Rettet på side 3.", false]]);
});

for (const change of ["renamed", "deleted"] as const) {
  test(`A page choice that could not be saved does not undo that the book was ${change} in another tab`, async ({ page }) => {
    await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg", "side-da.jpg"]);
    await checkText(page);
    await failWrites(page, "books");
    await step(page, 2).click();
    await expect(page.locator("#toast")).toHaveClass(/show/);   // The device refused it.
    await storageWorks(page);
    const other = await secondTab(page);
    if (change === "renamed") {
      await openWorkshop(other); await other.fill("#bookTitle", "Ny titel");
      await expect.poll(async () => (await storedBook(page)).title).toBe("Ny titel");
    } else {
      await bookAction(other, "delBookBtn"); await other.click("#delBookBtn");
      await expect(other.locator("#start")).toBeVisible();
    }
    await confirm(page);
    if (change === "renamed") {
      await expect.poll(() => storedChecks(page)).toEqual([false, true, false]);
      expect(await storedBook(page)).toMatchObject({ title: "Ny titel", lastPage: 2 });
    } else {
      await expect(page.locator("#toast")).toHaveText("Side 2 er blevet slettet i en anden fane.");
      expect(await storedPages(page)).toEqual([]);
      await other.reload();
      await expect(other.locator("#start")).toBeVisible();
      await expect(other.locator(".book")).toHaveCount(0);
    }
  });
}

test("Changing the title does not move the reading position another tab has saved", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg", "side-da.jpg"]);
  await openWorkshop(page);
  const other = await secondTab(page);
  await openWorkshop(other); await step(other, 3).click();
  await expect.poll(() => storedBook(page)).toMatchObject({ lastPage: 2 });
  await page.fill("#bookTitle", "Ny titel");
  await expect.poll(async () => (await storedBook(page)).title).toBe("Ny titel");
  expect(await storedBook(page)).toMatchObject({ lastPage: 2 });
  await pageAction(page, "pageLaterBtn", 0);
  await expect.poll(async () => (await storedBook(page)).pageIds[0], "a new order as well").toBe("recognised-1");
  await step(other, 3).click();
  await expect.poll(() => storedBook(page)).toMatchObject({ lastPage: 2 });
  // What moves the place itself stores it: the page after the one deleted.
  await step(page, 1).click(); await pageAction(page, "deletePageBtn");
  await expect.poll(() => storedBook(page)).toMatchObject({ pageIds: ["recognised-0", "recognised-2"], lastPage: 0 });
});

test("A deletion that could not be saved is saved whole when checking goes on, so Undo works after a reload", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg", "side-da.jpg"]);
  await checkText(page);
  await look(page);
  await failWrites(page);
  await pageAction(page, "deletePageBtn", 0);
  await expect(states(page)).toHaveCount(2);
  await page.waitForTimeout(200);   // Time enough for the save to fail.
  await storageWorks(page);
  await confirm(page);
  await expect.poll(() => storedChecks(page)).toEqual([true, false]);
  await page.reload();
  await expect(states(page)).toHaveText(["Tjekket", "Klar"]);
  await page.click("#toastAction");
  await expect(states(page)).toHaveText(["Klar", "Tjekket", "Klar"]);
});

test("A page brought back in the other tab survives the end of the Undo time here", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg", "side-da.jpg"]);
  await openWorkshop(page);
  await pageAction(page, "deletePageBtn", 0);
  await expect.poll(async () => (await storedBook(page)).pageIds).toEqual(["recognised-1", "recognised-2"]);
  const other = await secondTab(page);
  await other.click("#toastAction");
  await expect(states(other)).toHaveCount(3);
  await expect(page.locator("#toastAction")).toBeHidden({ timeout: 15_000 });
  await page.waitForTimeout(400);   // Time enough to remove it.
  const kept = ["recognised-0", "recognised-1", "recognised-2"];
  expect(await storedBook(page)).toMatchObject({ pageIds: kept, pages: kept });
});

test("A deletion the device refused gives way to a correction from another tab", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg", "side-da.jpg"]);
  await openWorkshop(page);
  const other = await secondTab(page);
  await failWrites(page);
  await pageAction(page, "deletePageBtn", 0);
  await checkText(other); await step(other, 1).click(); await other.fill("#text", "Rettet i en anden fane.");
  await other.fill("#bookTitle", "Ny titel");
  await expect.poll(async () => (await storedBook(page)).title).toBe("Ny titel");
  await expect(page.locator("#toastAction")).toBeHidden({ timeout: 15_000 });
  await storageWorks(page);
  await step(page, 2).click();
  await expect.poll(() => storedBook(page)).toMatchObject({ lastPage: 2 });
  expect(await storedBook(page)).toMatchObject({ title: "Ny titel", pageIds: ["recognised-0", "recognised-1", "recognised-2"] });
  expect((await storedPages(page))[0].text).toBe("Rettet i en anden fane.");
});

test("The message about a page changed in another tab waits until Undo is used", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg", "side-da.jpg"]);
  await checkText(page);
  const other = await secondTab(page);
  await checkText(other); await other.fill("#text", "Rettet i en anden fane.");
  await expect.poll(async () => (await storedPages(page))[0].text).toBe("Rettet i en anden fane.");
  await pageAction(page, "deletePageBtn", 2);
  await step(page, 1).click();
  await confirm(page);
  await page.waitForTimeout(400);
  await expect(page.locator("#toastAction")).toHaveText("Fortryd");
  await page.click("#toastAction");
  await expect(page.locator("#toast")).toHaveText("Side 1 er blevet ændret i en anden fane. Tjek den igen.");
  await expect(states(page)).toHaveText(["Klar", "Klar", "Klar"]);
  await expect.poll(async () => (await storedPages(page)).map(p => p.text === "Rettet i en anden fane.")).toEqual([true, false, false]);
});

test("A tap while a new text of the page is being stored confirms nothing", async ({ page }) => {
  await heldRecognition(page);
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"], [{ manualEdits: false }, {}]);
  await checkText(page);
  await bookAction(page, "reprocessBookBtn"); await page.click("#batchStart");
  await recognising(page); await page.click("#batchClose");
  await look(page);
  // The tap comes after the new text is written and before the device has finished with it.
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore["put"]>) {
      const request = put.apply(this, args);
      if (args[0].text === "En ny original tekst.") request.addEventListener("success", () => {
        IDBObjectStore.prototype.put = put; document.getElementById("checkNext")!.click();
      });
      return request;
    };
  });
  await finishRecognition(page, "En ny original tekst.");
  await expect(page.locator("#text")).toHaveValue("En ny original tekst.");
  await expect(page.locator("#checkPage")).toHaveText("Side 1 / 2");
  await expect(states(page)).toHaveText(["Klar", "Klar"]);
  await expect(page.locator("#batchNotice")).toContainText("1 lykkedes");
  await expectNoMessage(page);
  await confirm(page);
  await expect.poll(async () => (await storedPages(page)).map(p => [p.text === "En ny original tekst.", !!p.checked])).toEqual([[true, true], [false, false]]);
});

test("A page missing from the book's page list can be checked and is in the list again", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"]);
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>(resolve => { const r = indexedDB.open("laesehjaelper", 1); r.onsuccess = () => resolve(r.result); });
    const tx = db.transaction("books", "readwrite"), store = tx.objectStore("books"), r = store.get("recognised");
    r.onsuccess = () => store.put({ ...r.result, pageIds: ["recognised-0"] });
    await new Promise<void>(resolve => { tx.oncomplete = () => resolve(); }); db.close();
  });
  await page.reload();
  await checkText(page);
  await confirm(page);
  await expect.poll(() => storedBook(page)).toMatchObject({ pageIds: ["recognised-0", "recognised-1"], lastPage: 1 });
  await confirm(page);
  await expect(page.locator("#toast")).toHaveText("Alle sider er tjekket.");
  await expect.poll(() => storedChecks(page)).toEqual([true, true]);
});

test("A page being recognised again in another tab cannot be checked until its new text is there", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg"]);
  await checkText(page);
  const other = await page.context().newPage();
  await heldRecognition(other);
  await other.goto(page.url());
  await pageAction(other, "reocrBtn"); await recognising(other);
  await expect.poll(async () => (await storedPages(page))[0].status).toBe("wait");
  await confirm(page);
  await expect(page.locator("#toast")).toHaveText("Side 1 er blevet ændret i en anden fane. Tjek den igen.");
  await expect(states(page)).toHaveText(["Venter på genkendelse …"]);
  await expect(page.locator("#checkTextBtn"), "the old text is no longer offered").toBeDisabled();
  await finishRecognition(other, "En ny original tekst.");
  await expect(states(page), "without recognising it here as well").toHaveText(["Klar"]);
  await checkText(page);
  await expect(page.locator("#text")).toHaveValue("En ny original tekst.");
  await confirm(page);
  await expect.poll(async () => (await storedPages(page)).map(p => [p.text, !!p.checked])).toEqual([["En ny original tekst.", true]]);
});

test("Two tabs can confirm the same text; a text that was corrected and checked elsewhere is not to be checked again", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"]);
  await checkText(page);
  const other = await secondTab(page);
  await checkText(other); await confirm(other);
  await expect.poll(() => storedChecks(page)).toEqual([true, false]);
  await confirm(page);
  await expect(states(page)).toHaveText(["Tjekket", "Klar"]);
  await expectNoMessage(page);
  await other.fill("#text", "Rettet i en anden fane."); await confirm(other);
  await expect.poll(() => storedChecks(page)).toEqual([true, true]);
  await confirm(page);
  await expect(page.locator("#toast")).toHaveText("Side 2 er blevet ændret i en anden fane.");
  await expect(states(page)).toHaveText(["Tjekket", "Tjekket"]);
});

for (const first of [true, false]) {
  test(`Correcting a text in the ${first ? "first" : "second"} tab keeps the check from the other one, and shows it`, async ({ page }) => {
    await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"]);
    await checkText(page);
    const second = await secondTab(page);
    await checkText(second);
    const [editor, checker] = first ? [page, second] : [second, page];
    await confirm(checker);
    await expect.poll(() => storedChecks(page)).toEqual([true, false]);
    await expect(states(editor)).toHaveText(["Klar", "Klar"]);
    await editor.fill("#text", "Rettet efter tjekket.");
    await expect.poll(async () => (await storedPages(page))[0].text).toBe("Rettet efter tjekket.");
    expect(await storedChecks(page)).toEqual([true, false]);
    await expect(states(editor)).toHaveText(["Tjekket", "Klar"]);
    await editor.fill("#text", "Rettet endnu en gang.");
    await expect.poll(async () => (await storedPages(page))[0].text).toBe("Rettet endnu en gang.");
    for (const tab of [editor, checker]) {
      await tab.reload();
      await expect(states(tab)).toHaveText(["Tjekket", "Klar"]);
    }
    expect(await storedChecks(page)).toEqual([true, false]);
  });
}

test("Recognising a page again takes back a check from another tab as well", async ({ page }) => {
  await heldRecognition(page);
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"]);
  await checkText(page);
  const other = await secondTab(page);
  await checkText(other); await confirm(other);
  await expect.poll(() => storedChecks(page)).toEqual([true, false]);
  await pageAction(page, "reocrBtn"); await recognising(page);
  await expect.poll(() => storedChecks(page)).toEqual([false, false]);
  await finishRecognition(page, "En ny original tekst.");
  await expect.poll(async () => (await storedPages(page)).map(p => [p.text === "En ny original tekst.", !!p.checked])).toEqual([[true, false], [false, false]]);
  await expect(states(page)).toHaveText(["Klar", "Klar"]);
});

/** Read the selected page in German: change the book's language and close the settings. */
async function readInGerman(page: Page) {
  await openBookOptions(page); await page.click('#langSet button[data-v="de"]');
  await page.keyboard.press("Escape");
}
const storedTexts = async (page: Page) => (await storedPages(page)).map(p => [p.text, p.lang, p.status]);
/** Whether this tab has started to recognise a page. */
const startedRecognising = (page: Page) => page.evaluate(() => !!(window as unknown as Held).finishRecognition);

test("Changing the language keeps a correction from another tab, shows it and recognises nothing", async ({ page }) => {
  await heldRecognition(page);
  await openRecognisedBook(page, ["side-da.jpg"]);
  await checkText(page);
  const other = await secondTab(page);
  await checkText(other); await other.fill("#text", "Rettet i en anden fane.");
  await expect.poll(async () => (await storedPages(page))[0].text).toBe("Rettet i en anden fane.");
  await readInGerman(page);
  await page.waitForTimeout(400);   // Time enough to save and to start.
  expect(await storedTexts(page)).toEqual([["Rettet i en anden fane.", "da", "done"]]);
  expect(await startedRecognising(page)).toBe(false);
  await expect(page.locator("#toast")).toHaveText("Side 1 er blevet ændret i en anden fane.");
  await expect(page.locator("#text")).toHaveValue("Rettet i en anden fane.");
  // The adult has seen the newer text now: the same choice reads that page in German.
  await readInGerman(page); await recognising(page);
  await finishRecognition(page, "Ein neuer eigener Text.");
  await expect.poll(() => storedTexts(page)).toEqual([["Ein neuer eigener Text.", "de", "done"]]);
  await page.reload(); await checkText(page);
  await expect(page.locator("#text")).toHaveValue("Ein neuer eigener Text.");
});

test("Changing the language does not bring back a page that was deleted in another tab", async ({ page }) => {
  await heldRecognition(page);
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg", "side-da.jpg"]);
  await openWorkshop(page);
  const other = await secondTab(page);
  await pageAction(other, "deletePageBtn", 0);
  await pageAction(other, "deletePageBtn", 0);   // The first deletion is final now, the second can still be undone.
  await expect.poll(async () => (await storedBook(page)).pages).toEqual(["recognised-1", "recognised-2"]);
  await readInGerman(page);
  await page.waitForTimeout(400);   // Time enough to save and to start.
  expect((await storedBook(page)).pages).toEqual(["recognised-1", "recognised-2"]);
  await expect(page.locator("#toast")).toHaveText("Side 1 er blevet slettet i en anden fane.");
  await expect(states(page), "it does not wait for a text that never comes").toHaveText(["Genkendelsen mislykkedes.", "Klar", "Klar"]);
  await expect(page.locator("#reader")).toContainText("Side 1 er blevet slettet i en anden fane.");
  await step(page, 2).click(); await readInGerman(page);
  await expect(page.locator("#toast")).toHaveText("Side 2 er blevet slettet i en anden fane.");
  await page.waitForTimeout(400);   // Time enough to start.
  expect(await startedRecognising(page)).toBe(false);
  expect((await storedBook(page)).pages).toEqual(["recognised-1", "recognised-2"]);
});

for (const change of ["corrected", "deleted"] as const) {
  test(`A text recognised in another language does not replace a page that was ${change} in another tab meanwhile`, async ({ page }) => {
    await heldRecognition(page);
    await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg", "side-da.jpg"]);
    await openWorkshop(page);
    const other = await secondTab(page);
    if (change === "corrected") await checkText(other); else await openWorkshop(other);
    await readInGerman(page); await recognising(page);
    if (change === "corrected") {
      await other.fill("#text", "Rettet i en anden fane.");
      await expect.poll(async () => (await storedPages(page))[0].text).toBe("Rettet i en anden fane.");
    } else {
      await pageAction(other, "deletePageBtn", 0); await pageAction(other, "deletePageBtn", 0);
      await expect.poll(async () => (await storedBook(page)).pages).toEqual(["recognised-1", "recognised-2"]);
    }
    await finishRecognition(page, "Ein neuer eigener Text.");
    await page.waitForTimeout(400);   // Time enough to save.
    if (change === "corrected") expect((await storedPages(page))[0]).toMatchObject({ text: "Rettet i en anden fane.", status: "done" });
    else expect((await storedBook(page)).pages).toEqual(["recognised-1", "recognised-2"]);
    await expect(page.locator("#toast")).toHaveText(`Side 1 er blevet ${change === "corrected" ? "ændret" : "slettet"} i en anden fane.`);
    if (change === "deleted") return;
    await checkText(page);
    await expect(page.locator("#text")).toHaveValue("Rettet i en anden fane.");
  });
}

for (const elsewhere of [false, true]) {
  test(`A language change that could not be saved goes on in memory; "Save again" ${elsewhere ? "keeps a correction from another tab" : "stores it"}`, async ({ page }) => {
    await heldRecognition(page);
    await openRecognisedBook(page, ["side-da.jpg"], [{ checked: true }]);
    await checkText(page);
    const other = await secondTab(page);
    await checkText(other);
    await failWrites(page);
    await readInGerman(page); await recognising(page);
    await finishRecognition(page, "Ein neuer eigener Text.");
    await expect(page.locator("#text")).toHaveValue("Ein neuer eigener Text.");
    if (elsewhere) await other.fill("#text", "Rettet i en anden fane.");
    await expect.poll(async () => (await storedPages(page))[0]).toMatchObject({ lang: "da", checked: true, ...(elsewhere ? { text: "Rettet i en anden fane." } : {}) });
    await storageWorks(page);
    await page.locator(".save-again").click();
    await expect(page.locator(".save-again")).toHaveCount(0);
    const kept = elsewhere ? ["Rettet i en anden fane.", "da", "done"] : ["Ein neuer eigener Text.", "de", "done"];
    await expect.poll(() => storedTexts(page)).toEqual([kept]);
    await expect(page.locator("#text")).toHaveValue(kept[0]);
    expect(await storedChecks(page)).toEqual([elsewhere]);
  });
}

test("Going on while a language change is being saved does not undo a correction from another tab", async ({ page }) => {
  await heldRecognition(page);
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"]);
  await checkText(page);
  const other = await secondTab(page);
  await checkText(other);
  // Keep the transaction that stores the German page open, so the other tab's correction is stored right after it.
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put, state = { holding: false, release: false };
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore["put"]>) {
      const request = put.apply(this, args), record = args[0] as { lang?: string; status?: string };
      if (this.name === "pages" && record.lang === "de" && record.status === "wait" && !state.holding) {
        const keepOpen = () => { state.holding = true; this.get("held").onsuccess = () => { if (!state.release) keepOpen(); }; };
        keepOpen();
      }
      return request;
    };
    Object.assign(window, { heldWrite: state });
  });
  type HeldWrite = { heldWrite: { holding: boolean; release: boolean } };
  await readInGerman(page);
  await page.waitForFunction(() => (window as unknown as HeldWrite).heldWrite.holding);
  await other.fill("#text", "Rettet i en anden fane.");
  await look(page);   // Also time enough for the other tab to ask for its write.
  await page.locator("#checkNext:visible, #checkSkip:visible").click();
  await expect(page.locator("#checkPage")).toHaveText("Side 2 / 2");
  await page.evaluate(() => { (window as unknown as HeldWrite).heldWrite.release = true; });
  await page.waitForTimeout(800);   // Time enough for every write in both tabs.
  const corrected = { text: "Rettet i en anden fane.", lang: "da", status: "done" };
  expect((await storedPages(page))[0]).toMatchObject(corrected);
  await recognising(page); await finishRecognition(page, "Ein neuer eigener Text.");
  await expect(page.locator("#toast")).toHaveText("Side 1 er blevet ændret i en anden fane.");
  expect((await storedPages(page))[0]).toMatchObject(corrected);
  expect(await storedChecks(page)).toEqual([false, false]);
  await step(page, 1).click();
  await expect(page.locator("#text")).toHaveValue("Rettet i en anden fane.");
});

for (const stored of [true, false]) {
  test(`A text typed around a slow language change is kept on a page ${stored ? "stored before" : "that was never stored"}`, async ({ page }) => {
    await heldRecognition(page);
    if (stored) await openRecognisedBook(page, ["side-da.jpg"]);
    else {
      await page.reload(); await failWrites(page);
      await page.setInputFiles("#file", "tests/fixtures/side-da.jpg");
      await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
      await page.click("#cropWhole"); await recognising(page);
      await finishRecognition(page, "En ny original tekst.");
      await expect(states(page)).toHaveText(["Klar"]);
    }
    await checkText(page);
    const release = await holdStorage(page);
    await readInGerman(page);
    const typed = page.fill("#text", "Min egen rettelse.");   // As soon as the field can be edited.
    await page.waitForTimeout(400);
    await release();
    await recognising(page); await finishRecognition(page, "Ein neuer eigener Text.");
    await typed;
    await expect(states(page)).toHaveText(["Klar"]);
    if (!stored) { await storageWorks(page); await page.locator(".save-again").click(); }
    await expect.poll(() => storedTexts(page)).toEqual([["Min egen rettelse.", "de", "done"]]);
    await page.reload(); await checkText(page);
    await expect(page.locator("#text")).toHaveValue("Min egen rettelse.");
  });
}

test("While a language change is being saved, the old text is not offered, and the last language chosen counts", async ({ page }) => {
  await heldRecognition(page);
  await openRecognisedBook(page, ["side-da.jpg"], [{ checked: true }]);
  await checkText(page);
  const release = await holdStorage(page);
  await openBookOptions(page);
  await page.click('#langSet button[data-v="de"]'); await page.click('#langSet button[data-v="en"]');
  await page.keyboard.press("Escape");
  await expect(states(page)).toHaveText(["Venter på genkendelse …"]);
  await expect(page.locator("#text")).toBeDisabled();
  await expect(page.locator("#checkSkip")).toBeVisible();
  expect(await startedRecognising(page), "not before the change is stored").toBe(false);
  await release();
  await recognising(page); await finishRecognition(page, "A new text of our own.");
  await expect.poll(() => storedTexts(page)).toEqual([["A new text of our own.", "en", "done"]]);
  await page.waitForTimeout(400);   // Time enough to start again.
  expect(await startedRecognising(page), "read once").toBe(false);
  await expect(states(page)).toHaveText(["Klar"]);
});

test("A book left and opened again while a language change is being saved shows the new text", async ({ page }) => {
  await heldRecognition(page);
  await openRecognisedBook(page, ["side-da.jpg"]);
  await openWorkshop(page);
  const release = await holdStorage(page);
  await readInGerman(page);
  await goShelf(page);
  await page.locator(".book").click();
  await page.waitForTimeout(400);   // Time enough to ask for the stored pages, still the old ones.
  await release();
  await recognising(page); await finishRecognition(page, "Ein neuer eigener Text.");
  await expect(page.locator("#reader")).toContainText("Ein neuer eigener Text.");
  await expect.poll(() => storedTexts(page)).toEqual([["Ein neuer eigener Text.", "de", "done"]]);
});

test("Without device storage, a page can still be read in another language", async ({ page }) => {
  await heldRecognition(page);
  await page.reload();
  await failWrites(page);
  await page.setInputFiles("#file", "tests/fixtures/side-da.jpg");
  await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
  await page.click("#cropWhole"); await recognising(page);
  await finishRecognition(page, "En ny original tekst.");
  await expect(states(page)).toHaveText(["Klar"]);
  await readInGerman(page); await recognising(page);
  await finishRecognition(page, "Ein neuer eigener Text.");
  await checkText(page);
  await expect(page.locator("#text")).toHaveValue("Ein neuer eigener Text.");
});

test("Where checking stopped is saved with the next change if the device refused it before", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"]);
  await checkText(page);
  await failWrites(page);
  await confirm(page);
  await expect(page.locator("#toast")).toHaveClass(/show/);
  await storageWorks(page);
  await page.fill("#text", "Rettet på side 2.");
  await expect.poll(async () => [(await storedPages(page))[1].text, (await storedBook(page)).lastPage]).toEqual(["Rettet på side 2.", 1]);
});

test("Undo in the text field changes only the page it was typed on, also when the next page has the same text", async ({ page }) => {
  await seedBooks(page, [{ id: "undo", title: "Fortryd", texts: ["abc", "abcd"] }]);
  await page.locator(".book").click();
  await checkText(page);
  const text = page.locator("#text"), texts = async () => (await storedPages(page)).map(p => p.text);
  await text.focus(); await page.keyboard.press("End"); await page.keyboard.type("d");
  await expect.poll(texts).toEqual(["abcd", "abcd"]);
  await confirm(page);
  await expect(page.locator("#checkPage")).toHaveText("Side 2 / 2");
  await text.focus(); await page.keyboard.press("Control+z");
  await expect(text).toHaveValue("abcd");
  await page.keyboard.press("End"); await page.keyboard.type("e");
  await expect.poll(texts).toEqual(["abcd", "abcde"]);
  // Drawing the same page again, here for another interface language, keeps what can be undone.
  await setUiLanguage(page, "en");
  await expect(page.getByRole("textbox", { name: "Page text", exact: true })).toHaveValue("abcde");
  await text.focus(); await page.keyboard.press("Control+z");
  await expect.poll(texts).toEqual(["abcd", "abcd"]);
});

test("A page that could not be saved keeps its \"Save again\" button when another page's recognition ends", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  await heldRecognition(page);
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg", "side-da.jpg"], [{}, { status: "wait" }, {}]);
  await checkText(page);
  await recognising(page);
  await failWrites(page);
  await page.fill("#text", "Min egen rettelse.");
  const thumb = (n: number) => page.locator(".thumb").nth(n - 1).getByRole("button");
  await expect(thumb(1)).toHaveCount(2);
  // Nothing else is saved from here on: another failure would draw the whole list again and hide a wrong step.
  await finishRecognition(page, null);
  await expect(thumb(2)).toHaveAccessibleName("Side 2, Genkendelsen mislykkedes.");
  await expect(states(page)).toHaveText(["Klar", "Genkendelsen mislykkedes.", "Klar"]);
  await expect(thumb(1).first()).toHaveAccessibleName("Side 1, Klar, Ikke gemt");
  await expect(thumb(1).last()).toHaveAccessibleName("Gem igen");
  expect(errors).toEqual([]);
  await storageWorks(page);
  await thumb(1).last().click();
  await expect(thumb(1)).toHaveCount(1);
  await expect.poll(async () => (await storedPages(page))[0].text).toBe("Min egen rettelse.");
});

test("Skipping the last page of a long book leaves the keyboard on a control that can be seen", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });   // A tablet in landscape: the list is beside the page, and longer than the screen.
  await heldRecognition(page);
  await openRecognisedBook(page, Array.from({ length: 18 }, () => "side-da.jpg"), Array.from({ length: 18 }, (_, i) => (i === 17 ? { status: "wait" } : {})));
  await checkText(page);
  await step(page, 18).click();
  await look(page);
  await page.locator("#checkSkip").focus();
  await page.keyboard.down("Enter"); await page.keyboard.down("Enter");   // Held a little too long.
  await page.keyboard.up("Enter");
  await expect(page.locator("#checkPage")).toBeHidden();
  await expect(page.locator("#pageMenuBtn")).toBeFocused();
  await expect(page.locator("#pageMenu"), "a held key does not open the menu").toBeHidden();
  const focused = (await page.locator(":focus").boundingBox())!, bar = (await page.locator("#dock").boundingBox())!;
  expect(focused.y).toBeGreaterThanOrEqual(0);
  expect(focused.y + focused.height).toBeLessThanOrEqual(bar.y);
});

for (const [name, width, height] of [["phone", 360, 780], ["tablet", 820, 1180]] as const) {
  test(`On a ${name}, a page hidden by the reading setup cannot be confirmed: the button first uncovers it`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg", "side-da.jpg"]);
    await checkText(page);
    const settings = page.locator("#settings");
    for (const activate of [
      () => page.locator("#checkNext").click(),
      async () => { await page.locator("#checkNext").focus(); await page.keyboard.press("Enter"); },
      // A second activation right away finds a page that has only just been uncovered.
      () => page.evaluate(() => { const next = document.getElementById("checkNext")!; next.click(); next.click(); }),
    ]) {
      await bookAction(page, "bookReadingSetupBtn");
      await expect(settings).toHaveClass(/open/);
      await look(page);
      await activate();
      await expect(settings).not.toHaveClass(/open/);
      await expect(page.locator("#checkPage")).toHaveText("Side 1 / 3");
      await expect(states(page)).toHaveText(["Klar", "Klar", "Klar"]);
    }
    await confirm(page);
    await expect(page.locator("#checkPage")).toHaveText("Side 2 / 3");
    await expect.poll(() => storedChecks(page)).toEqual([true, false, false]);
  });
}

test("The reading setup beside the page, on a wide screen, does not stand in the way of checking", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"]);
  await checkText(page);
  await bookAction(page, "bookReadingSetupBtn");
  await confirm(page);
  await expect(page.locator("#checkPage")).toHaveText("Side 2 / 2");
  await expect(page.locator("#settings")).toHaveClass(/open/);
});

// A check must stand for a page the adult has seen. Touch, as on the tablets the app is made for.
test.describe("Taps that arrive late or twice", () => {
  test.use({ hasTouch: true });

  /** Put a finger on a control; the returned function lifts it again. */
  async function touch(page: Page, selector: string) {
    const b = (await page.locator(selector).boundingBox())!, cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }] });
    return async () => { await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await cdp.detach(); };
  }

  test("A finger put on Skip does not confirm the text that appears before it is lifted", async ({ page }) => {
    await heldRecognition(page);
    await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg", "side-da.jpg"], [{}, { status: "wait" }, {}]);
    await checkText(page); await step(page, 2).tap();
    await recognising(page); await look(page);
    const lift = await touch(page, "#checkSkip");
    await finishRecognition(page, "En ny original tekst.");
    await expect(page.locator("#checkNext")).toBeVisible();
    await lift();
    await page.waitForTimeout(400);
    await expect(page.locator("#checkPage")).toHaveText("Side 2 / 3");
    await expect(states(page)).toHaveText(["Klar", "Klar", "Klar"]);
    await look(page); await page.locator("#checkNext").tap();   // Having seen the text, the adult confirms it.
    await expect(page.locator("#checkPage")).toHaveText("Side 3 / 3");
    await expect.poll(() => storedChecks(page)).toEqual([false, true, false]);
  });

  test("A finger put on \"Looks right\" does not confirm a text that was replaced meanwhile", async ({ page }) => {
    await heldRecognition(page);
    await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"], [{ manualEdits: false }, {}]);
    await checkText(page);
    await bookAction(page, "reprocessBookBtn"); await page.click("#batchStart");
    await recognising(page); await page.click("#batchClose");
    await look(page);
    const lift = await touch(page, "#checkNext");
    await finishRecognition(page, "En ny original tekst.");
    await expect(page.locator("#text")).toHaveValue("En ny original tekst.");
    await lift();
    await page.waitForTimeout(400);
    await expect(page.locator("#checkPage")).toHaveText("Side 1 / 2");
    await expect(states(page)).toHaveText(["Klar", "Klar"]);
  });

  test("Two quick taps confirm one page only; a later tap confirms the next", async ({ page }) => {
    await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg", "side-da.jpg"]);
    await checkText(page);
    await look(page);
    const b = (await page.locator("#checkNext").boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height / 2;
    await page.touchscreen.tap(x, y); await page.touchscreen.tap(x, y);
    await expect(page.locator("#checkPage")).toHaveText("Side 2 / 3");
    await look(page);
    await expect(states(page)).toHaveText(["Tjekket", "Klar", "Klar"]);
    await page.touchscreen.tap(x, y);
    await expect(page.locator("#checkPage")).toHaveText("Side 3 / 3");
    await expect.poll(() => storedChecks(page)).toEqual([true, true, false]);
  });

  for (const [name, width, height] of [["phone", 360, 780], ["tablet", 820, 1180]] as const) {
    test(`On a ${name}, a second quick tap on the last page does not press what the bottom bar shows next`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openRecognisedBook(page, ["side-da.jpg"]);
      await checkText(page);
      await look(page);
      const b = (await page.locator("#checkNext").boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height / 2;
      await page.touchscreen.tap(x, y); await page.touchscreen.tap(x, y);
      await expect(states(page)).toHaveText(["Tjekket"]);
      await page.waitForTimeout(400);
      await expect(page.locator("#reader .pageview"), "the finished page").toBeVisible();
      await expect(page.locator("#compareBtn")).not.toHaveClass(/on/);
      await expect(page.locator("#checkTextBtn")).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.locator("#text"), "the keyboard goes on at once").toBeVisible();
      await confirm(page); await look(page);
      await page.locator("#compareBtn").tap();
      await expect(page.locator("#reader .origfull"), "a later tap counts").toBeVisible();
    });
  }
});
