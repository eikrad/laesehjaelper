import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { acceptFoundPage, allSaved, bookAction, checkText, encodingGoesOn, failPicture, failWrites, fixture, fresh, goShelf, holdEncoding, holdStorage, lineRecognition, openBookOptions, openReadingSetup, openRecognisedBook, openWorkshop, otherTab, pageAction, readBook, storageWorks, storedRows } from "./helpers";

// A picture the browser cannot prepare (#285): of the photo, of the page cut out of it, or the page without its text.
// The page on the device is never replaced by one without a picture it should have, and the adult hears why it waits.
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => { await fresh(page); });

const [first, second] = ["recognised-0", "recognised-1"], photo = "side-da.jpg";
const step = (page: Page, n: number) => page.locator(".thumb").nth(n - 1).locator("> button").first();
const row = async (page: Page, id: string) => (await storedRows(page)).rows[id];
const list = async (page: Page) => (await storedRows(page)).book!.pageIds;
const place = async (page: Page) => { const { book } = await storedRows(page); return book!.pageIds[book!.lastPage]; };
const said = (page: Page) => page.locator("#notices p");
/** Nothing is said. A message goes by itself after ten seconds: that does not count. */
const nothingSaid = (page: Page, why?: string) => expect(said(page), why).toHaveCount(0, { timeout: 2000 });
const quickRecognition = (page: Page) => page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body:
  `window.Tesseract = { createWorker: async () => ({ setParameters: async () => {}, recognize: async () => ({ data: { text: "Den nye side.", blocks: null } }) }) };` }));
async function chooseFile(page: Page, action: string, index?: number, file = "foto-bord.jpg") {
  await pageAction(page, action, index);
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click("#choosePagePhotoBtn")]);
  await chooser.setFiles(fixture(file));
}
/** Choose a photo the page is cut out of, whose picture (`which`) cannot be prepared for now. */
async function choosePhoto(page: Page, action: string, which: "photo" | "page" = "page", index?: number) {
  await chooseFile(page, action, index);
  const encoding = await failPicture(page, which, "nothing");
  await acceptFoundPage(page); await encoding.failed();
  return encoding;
}
/** Storing the result of recognition tries again by itself: from here on, only what the test does counts. */
async function allRead(page: Page) {
  await expect(page.locator(".thumb .recognition").filter({ hasNotText: "Klar" })).toHaveCount(0); await page.waitForTimeout(300);
}
/** The picture can be prepared again, and the adult saves again. */
async function saveAgain(page: Page, encoding: Awaited<ReturnType<typeof choosePhoto>>) {
  await allRead(page); await encoding.works(); await page.locator(".save-again").click();
}
/** Undo is over once its button is gone. */
const undoOver = (page: Page) => expect(page.locator("#toastAction")).toBeHidden({ timeout: 15_000 });

for (const which of ["photo", "page"] as const) {
  test(`A page whose ${which} cannot be prepared says why it is not saved, once, and again when it is tried again by hand`, async ({ page }) => {
    await quickRecognition(page);
    await openRecognisedBook(page, [photo, photo]); await openWorkshop(page);
    const before = await row(page, first);
    const encoding = await choosePhoto(page, "replacePhotoBtn", which);
    await expect(said(page)).toHaveText("Billedet til side 1 kunne ikke gemmes endnu. Tryk på „Gem igen“.");
    await expect(page.locator(".thumb .recognition").first()).toHaveText("Klar");
    // Turning pages tries again by itself, without repeating it.
    await page.evaluate(() => { for (const p of document.querySelectorAll("#notices p")) p.remove(); });
    await step(page, 2).click(); await step(page, 1).click(); await page.waitForTimeout(500);
    await nothingSaid(page);
    await page.locator(".save-again").click();
    await expect(said(page)).toHaveText("Billedet til side 1 kunne ikke gemmes endnu. Tryk på „Gem igen“.");
    expect(await row(page, first), "the page of the device is still whole").toEqual(before);
    await saveAgain(page, encoding);
    await expect(page.locator(".thumb .unsaved")).toHaveCount(0);
    await nothingSaid(page, "it is not true any more");
    const after = await row(page, first);
    expect([after.text, after.photoBlob === before.photoBlob, after.inputBlob === before.inputBlob]).toEqual(["Den nye side.", false, false]);
  });
}

test("Whoever reads is not told about a photo that waits", async ({ page }) => {
  await quickRecognition(page);
  await openRecognisedBook(page, [photo, photo]); await openWorkshop(page);
  await choosePhoto(page, "replacePhotoBtn"); await expect(said(page)).toHaveCount(1);
  await readBook(page);
  await nothingSaid(page);
  await page.click("#next"); await page.click("#prev"); await page.waitForTimeout(300);
  await nothingSaid(page);
});

test("A photo found to be unready only while somebody reads is told of in the workshop", async ({ page }) => {
  await quickRecognition(page);
  await openRecognisedBook(page, [photo, photo]); await openWorkshop(page);
  await chooseFile(page, "replacePhotoBtn"); const encoding = await failPicture(page, "page", "nothing"); await holdEncoding(page);
  await acceptFoundPage(page); await expect(page.locator(".thumb")).toHaveCount(2);
  await readBook(page);
  await encodingGoesOn(page); await encoding.failed(); await page.waitForTimeout(500);
  await nothingSaid(page);
  await openWorkshop(page); await step(page, 2).click();
  await expect(said(page)).toHaveText("Billedet til side 1 kunne ikke gemmes endnu. Tryk på „Gem igen“.");
});

for (const undone of [false, true]) {
  test(`U1: a page deleted after a new crop that waits ${undone ? "comes back once with Undo, with the new crop" : "stays away when the book is opened again"}`, async ({ page }) => {
    await quickRecognition(page);
    await openRecognisedBook(page, [photo, photo]); await openWorkshop(page);
    const encoding = await choosePhoto(page, "replacePhotoBtn"), before = await row(page, first);
    await pageAction(page, "deletePageBtn", 0);
    await expect.poll(() => list(page)).toEqual([second]);
    if (undone) {
      await page.click("#toastAction"); await expect(page.locator(".thumb")).toHaveCount(2);
      await expect.poll(() => list(page)).toEqual([first, second]);
      expect((await row(page, first)).inputBlob, "the old crop until the new one is ready").toBe(before.inputBlob);
    } else await undoOver(page);
    await encoding.works(); await goShelf(page);
    await page.locator(".book").click(); await openWorkshop(page);
    await expect(page.locator(".thumb")).toHaveCount(undone ? 2 : 1); await allSaved(page);
    expect([await list(page), Object.keys((await storedRows(page)).rows)]).toEqual(undone ? [[first, second], [first, second]] : [[second], [second]]);
    if (undone) expect(await row(page, first)).toMatchObject({ text: "Den nye side.", inputBlob: expect.any(Number) });
    if (undone) expect((await row(page, first)).inputBlob).not.toBe(before.inputBlob);
  });
}

const waitsFor = (n: number) => `Billedet til side ${n} kunne ikke gemmes endnu. Tryk på „Gem igen“.`;
test("What is said about a photo that waits follows its page when pages are moved or deleted, and goes with it", async ({ page }) => {
  await quickRecognition(page);
  await openRecognisedBook(page, [photo, photo, photo]); await openWorkshop(page);
  await choosePhoto(page, "replacePhotoBtn", "page", 0); await expect(said(page)).toHaveText(waitsFor(1));
  await allRead(page);
  await choosePhoto(page, "replacePhotoBtn", "page", 1); await expect(said(page)).toHaveText(waitsFor(2));
  await pageAction(page, "pageLaterBtn"); await expect(said(page)).toHaveText(waitsFor(3));
  await pageAction(page, "pageEarlierBtn", 1); await expect(said(page), "the other page that waits was moved").toHaveText(waitsFor(3));
  await pageAction(page, "deletePageBtn", 0); await expect(said(page)).toHaveText(waitsFor(2));
  await pageAction(page, "deletePageBtn", 1);
  await nothingSaid(page, "its page is gone");
});

test("What is said about a photo that waits goes once that photo is saved, although another one waits", async ({ page }) => {
  await quickRecognition(page);
  await openRecognisedBook(page, [photo, photo]); await openWorkshop(page);
  // No page cut out of its photo can be prepared; `mark` keeps it so only for those there are by then, once `others` can.
  await page.evaluate(() => {
    const { toBlob } = HTMLCanvasElement.prototype, seen = new Set<object>(), first = new Set<object>();
    const state = { others: false, seen: 0, mark: () => { for (const picture of seen) first.add(picture); } };
    HTMLCanvasElement.prototype.toBlob = function (done, type, quality) {
      if (quality !== 0.85 || (state.others && !first.has(this))) { toBlob.call(this, done, type, quality); return; }
      seen.add(this); state.seen = seen.size; done(null);
    };
    Object.assign(window, { cut: state });
  });
  type Cut = { cut: { others: boolean; seen: number; mark(): void } };
  for (const n of [1, 2]) {
    await chooseFile(page, "replacePhotoBtn", n - 1); await acceptFoundPage(page);
    await page.waitForFunction(n => (window as unknown as Cut).cut.seen === n, n);
    await expect(said(page)).toHaveText(waitsFor(n)); await allRead(page);
    if (n === 1) await page.evaluate(() => { (window as unknown as Cut).cut.mark(); });
  }
  await page.evaluate(() => { (window as unknown as Cut).cut.others = true; });
  await step(page, 1).click();   // Turning the page tries again.
  await expect(page.locator(".thumb .unsaved")).toHaveCount(1);
  await nothingSaid(page, "page 2 is saved, and page 1 was told before");
  expect((await row(page, second)).text).toBe("Den nye side.");
});

for (const when of ["Save again", "leaving"] as const) {
  test(`U2: an added photo that waits is refused after a rename in the other tab, on ${when}`, { tag: "@outdated" }, async ({ page }) => {
    await quickRecognition(page);
    await openRecognisedBook(page, [photo]); await openWorkshop(page);
    const other = await otherTab(page); await openWorkshop(other);
    const encoding = await choosePhoto(page, "insertAfterBtn");
    await expect(page.locator(".thumb")).toHaveCount(2);
    await allRead(page);
    await other.fill("#bookTitle", "Fra den anden fane"); await allSaved(other);
    await encoding.works();
    if (when === "leaving") {
      await page.fill("#bookTitle", "Skrevet her"); await page.evaluate(() => { location.hash = "#shelf"; });
      await expect.poll(async () => await page.locator("#outdated").isVisible() || await page.locator(".book .unsaved").isVisible()).toBe(true);
      if (await page.locator("#start").isVisible()) await page.locator(".book").click();
      await expect(page.locator("#outdatedTexts textarea")).toHaveValue("Skrevet her");
    } else await page.locator(".save-again").click();
    await expect(page.locator("#outdated")).toBeVisible();
    const { book, rows } = await storedRows(page);
    expect([book!.title, book!.pageIds, Object.keys(rows)]).toEqual(["Fra den anden fane", [first], [first]]);
  });
}

test("U3: a photo that waits does not make the other tab outdated, and never replaces what that one stores", { tag: "@outdated" }, async ({ page }) => {
  await quickRecognition(page);
  await openRecognisedBook(page, [photo, photo]); await openWorkshop(page);
  const other = await otherTab(page);
  const encoding = await choosePhoto(page, "replacePhotoBtn");
  await step(page, 2).click(); await checkText(page);
  await checkText(other); await step(other, 2).click(); await other.fill("#text", "Fra den anden fane."); await allSaved(other);
  await expect(other.locator("#app"), "the photo that waits is no change yet").toBeVisible();
  await page.fill("#text", "Skrevet her.");
  await expect(page.locator("#outdatedTexts textarea")).toHaveValue("Skrevet her.");
  await encoding.works();
  await other.fill("#text", "Den nyeste fra den anden fane."); await allSaved(other);
  const newest = await storedRows(page);
  expect(newest.rows[second].text).toBe("Den nyeste fra den anden fane.");
  await page.click("#outdatedLoad"); await openWorkshop(page); await expect(page.locator(".thumb .unsaved")).toHaveCount(0); await allSaved(page);
  expect((await storedRows(page)).rows).toEqual(newest.rows);
});

test("U4: a stored book always has a stored page while its only page is replaced by a new one", { tag: "@outdated" }, async ({ page }) => {
  await quickRecognition(page);
  await openRecognisedBook(page, [photo]); await openWorkshop(page);
  const before = await row(page, first), encoding = await choosePhoto(page, "insertAfterBtn");
  await pageAction(page, "deletePageBtn", 0);
  await expect(page.locator(".thumb .unsaved")).toHaveCount(1); await undoOver(page);
  expect([await list(page), await row(page, first)]).toEqual([[first], before]);
  const seen = await otherTab(page); await seen.goto("/#shelf"); await seen.locator(".book").click();
  await expect(seen.locator("#reader")).toContainText("Pindsvinet"); await seen.close();
  await saveAgain(page, encoding);
  await expect(page.locator(".thumb .unsaved")).toHaveCount(0);
  const { book, rows } = await storedRows(page);
  expect([book!.pageIds.length, book!.pageIds[0] === first, Object.keys(rows)]).toEqual([1, false, book!.pageIds]);
  await page.reload(); await expect(page.locator("#reader")).toContainText("Den nye side.");
});

for (const turned of ["", "here", "in the other tab"] as const) {
  test(`U5: a photo saved later is where the book opens${turned && `, unless somebody has turned a page ${turned} since`}`, { tag: "@outdated" }, async ({ page }) => {
    await quickRecognition(page);
    await openRecognisedBook(page, [photo, photo]); await openWorkshop(page);
    const encoding = await choosePhoto(page, "insertAfterBtn", "page", 0);
    if (turned === "here") { await step(page, 3).click(); await expect.poll(() => place(page)).toBe(second); }
    if (turned === "in the other tab") { const other = await otherTab(page); await other.goto("/#edit/recognised"); await step(other, 2).click(); await expect.poll(() => place(page)).toBe(second); }
    await saveAgain(page, encoding);
    await expect(page.locator(".thumb .unsaved")).toHaveCount(0);
    const added = (await list(page))[1]; expect([first, second]).not.toContain(added);
    expect(await place(page)).toBe(turned ? second : added);
  });
}

test("A new first page that waits leaves the cover and the language on the device alone", async ({ page }) => {
  await quickRecognition(page);
  await openRecognisedBook(page, [photo, photo]); await openWorkshop(page);
  // A cover of its own first.
  await chooseFile(page, "replacePhotoBtn", 0, "side-overskrift.jpg");
  await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 }); await page.click("#cropWhole");
  await expect(page.locator(".thumb .recognition").first()).toHaveText("Klar"); await allSaved(page);
  const before = await storedRows(page); expect(before.book!.cover).toContain("data:image/");
  const encoding = await choosePhoto(page, "insertBeforeBtn", "photo", 0);
  await page.fill("#bookTitle", "Ny titel");
  await expect.poll(async () => (await storedRows(page)).book!.title).toBe("Ny titel");
  const now = await storedRows(page);
  expect([now.book!.cover, now.book!.lang, now.book!.pageIds]).toEqual([before.book!.cover, before.book!.lang, before.book!.pageIds]);
  await saveAgain(page, encoding);
  await expect.poll(async () => (await list(page)).length).toBe(3);
  const { book } = await storedRows(page);
  expect(book!.cover).toContain("data:image/"); expect(book!.cover).not.toBe(before.book!.cover);
});

// ---------- The page without its printed text ----------
const pageBoxes = (page: Page) => page.locator("#reader .tbox");
/** Everything recognition has made of the page. */
const result = async (page: Page, id = first) => { const { text, paras, cleanBlob, status } = await row(page, id); return { text, paras, cleanBlob, status }; };

test("Reading a page again without room for its cleaned background keeps the text and background it has", async ({ page }) => {
  const readOn = await lineRecognition(page, "En ny prøveside", true);
  await openRecognisedBook(page, [photo], [{ checked: true }]); await openWorkshop(page);
  const before = await result(page); expect(before.cleanBlob).toBeGreaterThan(0);
  const encoding = await failPicture(page, "page", "nothing");
  await pageAction(page, "reocrBtn");
  await expect.poll(async () => (await row(page, first)).status).toBe("wait");
  expect((await row(page, first)).cleanBlob, "kept while it is read").toBe(before.cleanBlob);
  await expect(pageBoxes(page), "but not shown as the page's text").toHaveCount(0);
  await expect(page.locator("#orig"), "the photo is, as whenever a page is read").toBeVisible();
  await readOn(); await encoding.failed();
  await expect(page.locator("#toastMsg")).toHaveText("Side 1 kunne ikke læses igen. Den har stadig den tidligere tekst.");
  await expect(pageBoxes(page).first()).toBeVisible();
  await expect.poll(() => result(page)).toEqual(before);
  expect((await row(page, first)).checked, "somebody wanted another text").toBeFalsy();
  await page.reload(); await openWorkshop(page); await expect(pageBoxes(page).first()).toBeVisible();
  expect(await result(page)).toEqual(before);
});

/** What belongs together of a stored page: the background, by its bytes, and the boxes that lie on it. */
const together = (page: Page, id = first) => page.evaluate(async id => {
  const db = await new Promise<IDBDatabase>(resolve => { const r = indexedDB.open("laesehjaelper", 1); r.onsuccess = () => resolve(r.result); });
  const r = db.transaction("pages").objectStore("pages").get(id);
  await new Promise<void>(resolve => { r.onsuccess = () => resolve(); }); db.close();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", await (r.result.cleanBlob as Blob).arrayBuffer()));
  return { background: [...digest].join(), boxes: (r.result.paras as { bbox: object }[]).map(p => p.bbox), size: [r.result.workW, r.result.workH] };
}, id);
/** The same of the page on screen. */
const shownTogether = async (page: Page) => ({
  background: await page.locator("#reader .pageview > img").evaluate(async img => [...new Uint8Array(await crypto.subtle.digest("SHA-256", await (await fetch((img as HTMLImageElement).src)).arrayBuffer()))].join()),
  boxes: await pageBoxes(page).count(),
});

for (const step of ["corrects it", "finds it right", "asks a question about it", "has it read once more"] as const) {
  test(`When another tab was first and this one keeps the earlier text, an adult who ${step} never gets the other tab's background under it`, { tag: "@outdated" }, async ({ page }) => {
    const readOn = await lineRecognition(page, "En ny prøveside", true);
    await openRecognisedBook(page, [photo]);
    if (step === "asks a question about it") { await openReadingSetup(page); await page.click('#togetherSet [data-v="an"]'); await page.click("#setClose"); }
    await openWorkshop(page);
    const own = await together(page); expect(own.boxes.length).toBeGreaterThan(1);
    await pageAction(page, "reocrBtn");
    await expect.poll(async () => (await row(page, first)).status).toBe("wait"); await allSaved(page);
    const other = await page.context().newPage(); await lineRecognition(other, "Winner"); await other.goto(page.url());
    await expect.poll(async () => (await row(page, first)).text).toBe("Winner"); await allSaved(other);
    const theirs = await together(page);
    expect(theirs.boxes).toHaveLength(1); expect(theirs.background).not.toBe(own.background);
    const slow = await holdStorage(other); await slow.active();
    const encoding = await failPicture(page, "page", "nothing", 1);
    await readOn(); await encoding.failed();
    await expect(pageBoxes(page), "this tab shows the earlier text").toHaveCount(own.boxes.length);
    // Its result is on its way and has not been told yet that it is too late.
    if (step === "has it read once more") {
      const again = await failPicture(page, "page", "nothing"); await pageAction(page, "reocrBtn"); await again.failed();
      await expect(pageBoxes(page)).toHaveCount(own.boxes.length);
    } else if (step === "asks a question about it") { await page.click("#togetherBtn"); await page.click("#ownQBtn"); await page.fill("#ownQ", "Hvem sover?"); await page.click("#ownQSave"); } else {
      await checkText(page);
      if (step === "corrects it") await page.locator("#text").pressSequentially("X"); else { await expect(page.locator("#checkNext")).toBeVisible(); await page.waitForTimeout(600); await page.click("#checkNext"); }
    }
    await slow(); await allSaved(page);
    if (step === "finds it right") await expect.poll(async () => (await row(page, first)).checked).toBe(true);
    expect(await together(page)).toEqual(own);
    expect((await row(page, first)).text).not.toContain("Winner");
    await page.reload(); await openWorkshop(page);
    await expect(pageBoxes(page)).toHaveCount(own.boxes.length);
    expect([await together(page), await shownTogether(page)]).toEqual([own, { background: own.background, boxes: own.boxes.length }]);
  });
}

test("The page can be read again once there is room", async ({ page }) => {
  await lineRecognition(page, "En ny prøveside");
  await openRecognisedBook(page, [photo]); await openWorkshop(page);
  const encoding = await failPicture(page, "page", "an error"), before = await result(page);
  await pageAction(page, "reocrBtn"); await encoding.failed();
  await expect(page.locator("#toastMsg")).toContainText("tidligere tekst");
  await encoding.works(); await pageAction(page, "reocrBtn");
  await expect.poll(async () => (await result(page)).text).toBe("En ny prøveside");
  expect((await result(page)).cleanBlob).not.toBe(before.cleanBlob);
  await expect(pageBoxes(page)).toHaveCount(1);
});

test("Boxes that were moved stay when a page cannot be read again, and go back to their places when it can", async ({ page }) => {
  await openRecognisedBook(page, [photo]); await openWorkshop(page);
  const stored = (await row(page, first)).paras! as unknown as { bbox: { x0: number; y0: number; x1: number; y1: number } }[], [{ bbox }] = stored;
  // Recognition finds the same box again.
  await page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body: `
    const bbox = ${JSON.stringify(bbox)}, line = { text: "Prøve", bbox, words: [{ text: "Prøve", confidence: 97, bbox }] };
    window.Tesseract = { createWorker: async () => ({ setParameters: async () => {}, recognize: async (image, options) => ({ data: { text: "Prøve", blocks: options.rotateAuto ? [{ paragraphs: [{ lines: [line] }] }] : [] } }) }) };` }));
  await pageAction(page, "moveBtn"); await expect(page.locator("#reader .grip").first()).toBeVisible();
  const at = (await pageBoxes(page).first().boundingBox())!;
  await page.mouse.move(at.x + 20, at.y + 10); await page.mouse.down(); await page.mouse.move(at.x + 50, at.y + 40, { steps: 4 }); await page.mouse.up(); await allSaved(page);
  const places = async () => (await row(page, first)).paras!.filter(p => p.place).length;
  await expect.poll(places).toBe(1);
  await page.reload(); await openWorkshop(page);
  const encoding = await failPicture(page, "page", "nothing");
  await pageAction(page, "reocrBtn"); await encoding.failed(); await expect(page.locator("#toastMsg")).toContainText("tidligere tekst"); await allSaved(page);
  expect(await places()).toBe(1);
  await encoding.works(); await pageAction(page, "reocrBtn");
  await expect.poll(async () => (await result(page)).text).toBe("Prøve");
  expect(await places()).toBe(0);
});

test("A page read in another language keeps its earlier text as well", async ({ page }) => {
  await lineRecognition(page, "Eine neue Seite");
  await openRecognisedBook(page, [photo]); await openWorkshop(page);
  const before = await result(page), encoding = await failPicture(page, "page", "nothing");
  await openBookOptions(page); await page.click('#langSet button[data-v="de"]'); await encoding.failed(); await page.keyboard.press("Escape");
  await expect.poll(() => result(page)).toEqual(before);
  expect((await row(page, first)).lang).toBe("de");
});

test("The background of another photo is never kept: a new photo without room for its own is not read, and can be read later", async ({ page }) => {
  const readOn = await lineRecognition(page, "En ny prøveside", true);
  await openRecognisedBook(page, [photo]); await openWorkshop(page);
  await pageAction(page, "replacePhotoBtn");
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click("#choosePagePhotoBtn")]);
  await chooser.setFiles(fixture("side-overskrift.jpg"));
  await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 }); await page.click("#cropWhole");
  await expect.poll(async () => (await row(page, first)).status).toBe("wait"); await allSaved(page);
  const encoding = await failPicture(page, "page", "nothing");
  await readOn(); await encoding.failed();
  await expect(page.locator("#reader .status")).toContainText("Siden kunne ikke gøres færdig");
  await expect(page.locator(".thumb .recognition")).toHaveText("Genkendelsen mislykkedes.");
  expect(await row(page, first)).toMatchObject({ status: "wait", text: "", cleanBlob: null });
  await encoding.works(); await pageAction(page, "reocrBtn");
  await expect.poll(() => result(page)).toMatchObject({ status: "done", text: "En ny prøveside", cleanBlob: expect.any(Number) });
});

/**
 * The browser has no room for the address of a cleaned background with the picture in it and, `at all`, none for one of
 * its file either. Answers how many addresses of files are in use.
 */
async function failBackground(page: Page, atAll = false) {
  await page.evaluate(atAll => {
    const { toDataURL, toBlob } = HTMLCanvasElement.prototype, { createObjectURL, revokeObjectURL } = URL, open = new Set<string>(), made = new WeakSet<object>();
    HTMLCanvasElement.prototype.toDataURL = function (type, quality) { return quality === 0.9 ? "data:," : toDataURL.call(this, type, quality); };
    HTMLCanvasElement.prototype.toBlob = function (done, ...how) { toBlob.call(this, file => { if (file) made.add(file); done(file); }, ...how); };
    URL.createObjectURL = file => { if (atAll && made.has(file)) throw new Error("No memory"); const url = createObjectURL(file); open.add(url); return url; };
    URL.revokeObjectURL = url => { open.delete(url); revokeObjectURL(url); };
    Object.assign(window, { addresses: open });
  }, atAll);
  return () => page.evaluate(() => (window as unknown as { addresses: Set<string> }).addresses.size);
}

for (const atAll of [false, true]) {
  test(`A page is read and stored although its background cannot be shown ${atAll ? "at all: then its plain text is" : "the usual way"}`, async ({ page }) => {
    await lineRecognition(page, "En ny prøveside");
    await openRecognisedBook(page, [photo]); await openWorkshop(page);
    await failBackground(page, atAll);
    await pageAction(page, "reocrBtn");
    await expect(page.locator(".thumb .recognition")).toHaveText("Klar");
    await expect.poll(() => result(page)).toMatchObject({ status: "done", text: "En ny prøveside", cleanBlob: expect.any(Number) });
    await expect(page.locator("#reader")).toContainText("En ny prøveside");
    await expect(pageBoxes(page)).toHaveCount(atAll ? 0 : 1);
    await allSaved(page); await page.reload(); await openWorkshop(page);
    await expect(pageBoxes(page), "its background was stored").toHaveCount(1);
  });
}

test("Whole-book recognition shows the background of its file if it must, and leaves no address behind for a page it could not store", async ({ page }) => {
  await lineRecognition(page, "En ny prøveside");
  await openRecognisedBook(page, [photo, photo], [{ manualEdits: false }, { manualEdits: false }]); await openWorkshop(page);
  const addresses = await failBackground(page);
  await failWrites(page, "pages");
  await bookAction(page, "reprocessBookBtn"); await page.click("#batchStart");
  await expect(page.locator("#batchProgress")).toContainText("0 lykkedes · 2 mislykkedes", { timeout: 20_000 });
  expect(await addresses(), "the usable pages have theirs from before").toBe(0);
  await storageWorks(page); await page.click("#batchStart");
  await expect(page.locator("#batchProgress")).toContainText("2 lykkedes · 0 mislykkedes", { timeout: 20_000 });
  expect(await addresses()).toBe(2);
  await page.click("#batchClose"); await expect(pageBoxes(page)).toHaveCount(1); await expect(page.locator("#reader")).toContainText("En ny prøveside");
});

test("Whole-book recognition keeps a page whose cleaned background cannot be prepared", async ({ page }) => {
  await lineRecognition(page, "En ny prøveside");
  await openRecognisedBook(page, [photo, photo], [{ manualEdits: false, checked: true }, { manualEdits: false }]); await openWorkshop(page);
  const before = (await storedRows(page)).rows, encoding = await failPicture(page, "page", "nothing", 1);
  await bookAction(page, "reprocessBookBtn"); await page.click("#batchStart"); await encoding.failed();
  await expect(page.locator("#batchProgress")).toContainText("1 lykkedes · 1 mislykkedes", { timeout: 20_000 });
  await expect(page.locator("#batchResults")).toContainText("Side 1");
  const after = (await storedRows(page)).rows;
  expect(after[first]).toEqual(before[first]);
  expect(after[second].text).toBe("En ny prøveside");
});
