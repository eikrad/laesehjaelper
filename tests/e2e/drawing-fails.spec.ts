import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { allSaved, checkText, failDrawing, fresh, goShelf, openBookOptions, openRecognisedBook, openWorkshop, pageAction, pageErrors, seedBooks, storedRows } from "./helpers";

// What is on screen can be out of date for a moment when the browser fails to draw a page, for example for want of
// memory (#285). It must then neither be stored for another page nor keep the page from being recognised.
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => { await fresh(page); });

const [first, second] = ["recognised-0", "recognised-1"];
const rows = async (page: Page) => (await storedRows(page)).rows;
/** Taps right after a page appears do not count (#208). */
const confirm = async (page: Page) => { await page.waitForTimeout(600); await page.click("#checkNext"); };
const typeAtEnd = async (page: Page, text: string) => { await page.locator("#text").press("ControlOrMeta+End"); await page.keyboard.type(text); };
const quickRecognition = (page: Page, text = "Læst til sidst.") => page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body:
  `window.Tesseract = { createWorker: async () => ({ setParameters: async () => {}, recognize: async () => ({ data: { text: ${JSON.stringify(text)}, blocks: null } }) }) };` }));

for (const what of ["typed on", "confirmed"] as const) {
  test(`The text of the page chosen meanwhile is not ${what} for the first page when "Continue checking" cannot draw it`, async ({ page }) => {
    await openRecognisedBook(page, ["side-da.jpg", "side-overskrift.jpg"]);
    await checkText(page); await page.click("#checkTextBtn");   // Page 1, and back to the book.
    await page.locator(".thumb > button").nth(1).click();
    const before = await rows(page);
    const drawing = await failDrawing(page, "at the photo");
    await page.click("#continueChecking"); await drawing.failed();
    await expect(page.locator("#checkPage")).toHaveText("Side 1 / 2");
    await expect(page.locator("#text"), "this is the text of page 2").toHaveValue(before[second].text);
    if (what === "typed on") await typeAtEnd(page, "X"); else await confirm(page);
    await expect(page.locator("#text"), "drawn again instead").toHaveValue(before[first].text);
    await allSaved(page);
    expect(await rows(page)).toEqual(before);
    await typeAtEnd(page, "Y"); await confirm(page); await allSaved(page);
    expect(await rows(page)).toMatchObject({ [first]: { text: `${before[first].text}Y`, checked: true }, [second]: { text: before[second].text } });
  });
}

test("A text the hyphen setting has changed is not confirmed before it is shown", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg"], [{ text: "Vi går i sko-le", rawText: "Vi går i sko-le", paras: null, clean: null }]);
  await checkText(page);
  await openBookOptions(page);
  const drawing = await failDrawing(page, "at the start");
  await page.click('#hyphSet [data-v="bog"]'); await drawing.failed();
  await page.keyboard.press("Escape");
  await expect(page.locator("#text")).toHaveValue("Vi går i sko-le");
  await confirm(page);
  await expect(page.locator("#text")).toHaveValue("Vi går i sko·le");
  await allSaved(page);
  expect((await rows(page))[first].checked).toBeFalsy();
  await confirm(page);
  await expect.poll(async () => (await rows(page))[first]).toMatchObject({ text: "Vi går i sko·le", checked: true });
});

test("A text with the line ends of another system can be confirmed", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg"], [{ text: "En\r\nto\rtre", rawText: "En\r\nto\rtre", paras: null, clean: null }]);
  await checkText(page); await confirm(page);
  await expect.poll(async () => (await rows(page))[first].checked).toBe(true);
});

test("Undo in the text field does not bring back the text of an earlier photo, also when both have the same text", async ({ page }) => {
  await quickRecognition(page, "Side AB");
  await openRecognisedBook(page, ["side-da.jpg"], [{ text: "Side A", rawText: "Side A", paras: null, clean: null }]);
  await checkText(page); await typeAtEnd(page, "B"); await allSaved(page);
  const old = (await rows(page))[first].photoBlob;
  await pageAction(page, "replacePhotoBtn");
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click("#choosePagePhotoBtn")]);
  await chooser.setFiles("tests/fixtures/side-overskrift.jpg");
  await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 }); await page.click("#cropWhole");
  await expect.poll(async () => { const { photoBlob, status } = (await rows(page))[first]; return photoBlob !== old && status; }).toBe("done");
  await expect(page.locator("#text")).toHaveValue("Side AB");
  await page.locator("#text").press("Control+z");
  await page.keyboard.press("End"); await page.keyboard.type("!"); await allSaved(page);
  expect((await rows(page))[first].text).toBe("Side AB!");
});

for (const other of ["Prøvebog", "Bog B"]) {
  test(`Undo in the title does not bring back the title of the book open before (now "${other}")`, async ({ page }) => {
    await openRecognisedBook(page, ["side-da.jpg"]);
    await goShelf(page); await seedBooks(page, [{ id: "b", title: other, texts: ["Side B."] }]);
    await page.locator(".book", { hasText: "1 side" }).last().waitFor();
    await page.goto("/#edit/recognised/recognised-0"); await expect(page.locator("#bookTitle")).toHaveValue("Prøvebog");
    await page.locator("#bookTitle").press("End"); await page.keyboard.type("en"); await page.keyboard.press("Backspace"); await page.keyboard.press("Backspace"); await allSaved(page);
    await page.goto("/#edit/b/b-0"); await expect(page.locator("#reader")).toContainText("Side B.");
    await expect(page.locator("#bookTitle")).toHaveValue(other);
    await page.locator("#bookTitle").press("Control+z"); await page.keyboard.press("End"); await page.keyboard.type("!");
    await expect(page.locator("#bookTitle")).toHaveValue(`${other}!`);
    await expect.poll(async () => (await storedRows(page, "b")).book?.title).toBe(`${other}!`);
  });
}

test("A book is opened to the end although its page cannot be drawn: what waits is recognised, and Undo is there", async ({ page }) => {
  await quickRecognition(page);
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg", "side-da.jpg"]); await openWorkshop(page);
  await pageAction(page, "deletePageBtn", 0); await allSaved(page);
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>(resolve => { const r = indexedDB.open("laesehjaelper", 1); r.onsuccess = () => resolve(r.result); });
    const tx = db.transaction("pages", "readwrite"), pages = tx.objectStore("pages"), r = pages.get("recognised-2");
    r.onsuccess = () => pages.put({ ...r.result, status: "wait", text: "" });
    await new Promise<void>(resolve => { tx.oncomplete = () => resolve(); }); db.close();
  });
  await goShelf(page); await page.reload();
  await expect(page.locator(".book")).toBeVisible();
  const drawing = await failDrawing(page, "at the photo");
  await page.locator(".book").click(); await drawing.failed();
  await expect.poll(async () => (await rows(page))["recognised-2"].text).toBe("Læst til sidst.");
  await expect(page.locator("#toastAction")).toBeVisible();
});

test("A page brought back is recognised although it cannot be drawn", async ({ page }) => {
  await page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body: "window.Tesseract = { createWorker: async () => { await new Promise(resolve => { window.startWorker = resolve; }); return { setParameters: async () => {}, recognize: async () => ({ data: { text: 'Læst til sidst.', blocks: null } }) }; } };" }));
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg", "side-da.jpg"], [{}, { status: "wait", recognition: "a", text: "" }, { status: "wait", recognition: "b", text: "" }]);
  await openWorkshop(page);
  await pageAction(page, "deletePageBtn", 2);   // It waits behind page 2, and leaves the queue.
  await page.waitForFunction(() => "startWorker" in window);
  await page.evaluate(() => (window as unknown as { startWorker: () => void }).startWorker());
  await expect.poll(async () => (await rows(page))[second].text).toBe("Læst til sidst.");
  const drawing = await failDrawing(page, "at the start");
  await page.click("#toastAction"); await drawing.failed();
  await expect.poll(async () => (await rows(page))["recognised-2"].text).toBe("Læst til sidst.");
});

test("A page is read again although the message that it is being read cannot be drawn", async ({ page }) => {
  const errors = pageErrors(page);
  await quickRecognition(page);
  await openRecognisedBook(page, ["side-da.jpg"]); await openWorkshop(page);
  await page.click("#pageMenuBtn");
  // The first drawing says "waiting", the second one that the page is being read.
  await page.evaluate(() => {
    const reader = document.getElementById("reader")!, { innerHTML } = Object.getOwnPropertyDescriptors(Element.prototype);
    Object.defineProperty(reader, "innerHTML", { configurable: true, get: innerHTML.get, set(html: string) {
      if (html.includes("Genkendelsen indlæses")) { Reflect.deleteProperty(reader, "innerHTML"); Object.assign(window, { drawing: "failed" }); throw new Error("Nothing can be drawn"); }
      innerHTML.set!.call(this, html);
    } });
  });
  await page.click("#reocrBtn");
  await page.waitForFunction(() => "drawing" in window);
  await expect.poll(async () => (await rows(page))[first].text).toBe("Læst til sidst.");
  await expect(page.locator("#reader")).toContainText("Læst til sidst.");
  expect(errors).toEqual([]);
});
