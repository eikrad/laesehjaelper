import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { addPhotos, bookAction, checkText, failWrites, fixture, fresh, goShelf, holdStorage, leaveCheck, openRecognisedBook, openWorkshop, pageAction, readBook, seedBooks, setUiLanguage, storageWorks, storedPages, storedRows, watchRead } from "./helpers";
import { PASSES } from "../../src/ocr-readings";

// The guided finish (#209): from the photos through every new page to a book ready to read.
// The fake text recognition must not come from the service worker's cache.
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => { await fresh(page); });

/** An adult looks at the page before tapping; taps in the first half second after a page appears do nothing (#208). */
const look = (page: Page) => page.waitForTimeout(600);
const confirm = async (page: Page) => { await look(page); await page.click("#checkNext"); };
const step = (page: Page, n: number) => page.locator(".thumb > button").nth(n - 1);
const notice = (page: Page) => page.locator("#checkNotice");
const goOnChecking = (page: Page) => page.locator("#continueChecking");
const onPage = (page: Page, text: string) => expect(page.locator("#checkPage")).toHaveText(text);
const storedChecks = async (page: Page) => (await storedPages(page)).map(p => !!p.checked);

/** The browser takes its time to encode the next picture, so that everything saved for its book after it waits. */
async function holdEncoding(page: Page) {
  await page.evaluate(() => {
    const toBlob = HTMLCanvasElement.prototype.toBlob;
    let held = false;
    HTMLCanvasElement.prototype.toBlob = function (...args) {
      if (held) { toBlob.apply(this, args); return; }
      held = true;
      Object.assign(window, { releaseEncoding: () => toBlob.apply(this, args) });
    };
  });
  return {
    started: () => page.waitForFunction(() => "releaseEncoding" in window),
    release: () => page.evaluate(() => (window as unknown as { releaseEncoding: () => void }).releaseEncoding()),
  };
}
/** Whether the browser asks before the tab is closed or reloaded: it does when the page cancels "beforeunload". */
const asksBeforeLeaving = (page: Page) => page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
/** Recognition never finishes: the test is about something else. */
async function withoutRecognition(page: Pick<Page, "route">) {
  await page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body:
    "window.Tesseract = { createWorker: async () => new Promise(() => {}) };",
  }));
}

/** Another tab was first (#285): load its version in place of the notice. */
async function loadNewest(page: Page) {
  await expect(page.locator("#outdatedTitle")).toBeFocused();
  await page.getByRole("button", { name: "Hent den nyeste udgave" }).click();
  await expect(page.locator("#outdated")).toBeHidden();
}

test("The workshop says how many pages are not checked yet, and leads on through just those", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg", "side-da.jpg", "side-da.jpg"], [{ checked: true }, {}, { checked: true }, {}]);
  await expect(notice(page), "nothing of it while reading").toBeHidden();
  await openWorkshop(page);
  for (const [lang, count, go] of [["en", "2 pages are not checked yet.", "Continue checking"], ["de", "2 Seiten sind noch nicht geprüft.", "Weiter prüfen"], ["da", "2 sider er ikke tjekket endnu.", "Fortsæt med at tjekke"]]) {
    await setUiLanguage(page, lang);
    await expect(page.locator("#checkCount")).toHaveText(count);
    await expect(goOnChecking(page)).toHaveText(go);
  }
  await goOnChecking(page).click();
  await onPage(page, "Side 2 / 4");
  await expect(page.locator("#text")).toBeVisible();
  await expect(notice(page), "the page list says it while checking").toBeHidden();
  await expect(page.locator("#checkTextBtn"), "the keyboard keeps a place").toBeFocused();
  await confirm(page);
  await onPage(page, "Side 4 / 4");
  await leaveCheck(page);
  await expect(page.locator("#checkCount")).toHaveText("1 side er ikke tjekket endnu.");
  await page.reload();
  await expect(page.locator("#checkCount"), "also later").toHaveText("1 side er ikke tjekket endnu.");
  await checkText(page); await step(page, 4).click(); await confirm(page);
  await expect(page.locator("#checkActions")).toBeHidden();
  await expect(notice(page)).toBeHidden();
  expect(await storedChecks(page)).toEqual([true, true, true, true]);
});

test("The sample page has nothing to be checked", async ({ page }) => {
  await page.click("#demoBtn");
  await openWorkshop(page);
  await expect(page.locator("#checkTextBtn")).toBeVisible();
  await expect(notice(page)).toBeHidden();
  const asks = await page.evaluate(() => {
    const title = document.querySelector<HTMLInputElement>("#bookTitle")!;
    title.value = "Min prøve"; title.dispatchEvent(new Event("input", { bubbles: true }));
    return !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
  });
  expect(asks, "the sample is never saved, so nothing can be lost").toBe(false);
});

/** A book from an old version, stored without its page list, on the shelf. */
async function openShelfWithOldBook(page: Page) {
  await seedBooks(page, [{ id: "old", title: "Gammel bog", texts: ["Første side.", "Anden side.", "Tredje side."] }]);
  await page.evaluate(() => new Promise<void>(resolve => {
    const r = indexedDB.open("laesehjaelper", 1);
    r.onsuccess = () => {
      const tx = r.result.transaction("books", "readwrite");
      tx.objectStore("books").put({ id: "old", title: "Gammel bog" });
      tx.oncomplete = () => { r.result.close(); resolve(); };
    };
  }));
  await page.reload();
  await expect(page.locator(".book")).toBeVisible();
}

test("A book stored without a page list opens with its pages, and leaving it stores the list and the place", async ({ page }) => {
  await openShelfWithOldBook(page);
  await page.locator(".book").click();
  await expect(page.locator("#reader")).toContainText("Første side.");
  await page.click("#next");
  await expect(page.locator("#reader")).toContainText("Anden side.");
  await goShelf(page);
  await expect(page.locator(".book")).toBeVisible();
  await expect.poll(() => storedBook(page)).toEqual({ title: "Gammel bog", pageIds: ["old-0", "old-1", "old-2"], lastPage: 1 });
  await expect(page.locator("#toast"), "nothing went wrong").not.toHaveClass(/show/);
  await page.locator(".book").click();
  await expect(page.locator("#reader")).toContainText("Anden side.");
});

test("Opening a book without a page list keeps the title another tab has given it since", async ({ page }) => {
  await openShelfWithOldBook(page);
  const other = await page.context().newPage();
  await other.goto(page.url()); await other.locator(".book").click();
  await openWorkshop(other); await other.fill("#bookTitle", "Ny titel");
  await expect.poll(async () => (await storedBook(page)).title).toBe("Ny titel");
  await other.close();
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put, written: string[] = [];
    IDBObjectStore.prototype.put = function (...args) { written.push(this.name); return put.apply(this, args); };
    Object.assign(window, { written });
  });
  await page.locator(".book").click();
  await expect(page.locator("#reader")).toContainText("Første side.");
  await storedBook(page);   // Behind anything opening the book would have asked for.
  expect(await page.evaluate(() => (window as unknown as { written: string[] }).written), "opening a book writes nothing").toEqual([]);
  await page.click("#next");
  await expect.poll(async () => (await storedBook(page)).lastPage).toBe(1);
  await goShelf(page);
  await expect(page.locator(".book b")).toHaveText("Ny titel");
  expect(await storedBook(page)).toEqual({ title: "Ny titel", pageIds: ["old-0", "old-1", "old-2"], lastPage: 1 });
});

/** Keep the transaction open that stores this page as checked, whatever else is stored before or after it. */
async function holdCheck(page: Page, id: string) {
  await page.evaluate(id => {
    const put = IDBObjectStore.prototype.put, state = { holding: false, release: false };
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore["put"]>) {
      const request = put.apply(this, args), record = args[0] as { id: string; checked?: boolean };
      if (this.name === "pages" && record.id === id && record.checked && !state.holding) {
        const keepOpen = () => { state.holding = true; this.get("held").onsuccess = () => { if (!state.release) keepOpen(); }; };
        keepOpen();
      }
      return request;
    };
    Object.assign(window, { heldCheck: state });
  }, id);
  type Held = { heldCheck: { holding: boolean; release: boolean } };
  return {
    held: () => page.waitForFunction(() => (window as unknown as Held).heldCheck.holding),
    release: () => page.evaluate(() => { (window as unknown as Held).heldCheck.release = true; }),
  };
}

test("While a check is being saved, the workshop says so; a page confirmed twice counts once", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg", "side-da.jpg"]);
  await checkText(page);
  const first = await holdStorage(page);
  await confirm(page);
  await onPage(page, "Side 2 / 3");
  const second = await holdCheck(page, "recognised-1");
  await confirm(page);
  await onPage(page, "Side 3 / 3");
  await step(page, 2).click(); await confirm(page);
  await leaveCheck(page);
  await expect(page.locator("#checkCount")).toHaveText("Gemmer …");
  await expect(goOnChecking(page)).toBeHidden();
  await first(); await second.held();
  await expect(step(page, 1), "the first one is stored").toContainText("Tjekket");
  await expect(page.locator("#checkCount"), "the second one is not").toHaveText("Gemmer …");
  await expect(goOnChecking(page)).toBeHidden();
  await second.release();
  await expect(page.locator("#checkCount")).toHaveText("1 side er ikke tjekket endnu.");
  await expect(goOnChecking(page)).toBeVisible();
  expect(await storedChecks(page)).toEqual([true, true, false]);
});

test("A page recognised again before its check is saved is not checked", async ({ page }) => {
  await withoutRecognition(page);
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"], [{}, { checked: true }]);
  await checkText(page);
  const release = await holdStorage(page);
  try {
    await confirm(page);
    await leaveCheck(page);
    await pageAction(page, "reocrBtn", 0);
    await expect(page.locator("#checkCount")).toHaveText("Gemmer …");
  } finally { await release(); }
  await expect(page.locator("#checkCount")).toHaveText("1 side er ikke tjekket endnu.");
  await expect.poll(() => storedChecks(page)).toEqual([false, true]);
});

test("A check that could not be saved is still to be done", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg"]);
  await checkText(page);
  await failWrites(page);
  await confirm(page);
  await expect(page.locator("#toast")).toHaveText("Side 1 kunne ikke gemmes som tjekket. Prøv igen.");
  await expect(page.locator("#checkCount")).toHaveText("1 side er ikke tjekket endnu.");
  await storageWorks(page);
  await goOnChecking(page).click(); await confirm(page);
  await expect(notice(page)).toBeHidden();
  expect(await storedChecks(page)).toEqual([true]);
});

test("A page corrected and checked in another tab meanwhile is not to be checked again", { tag: "@outdated" }, async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"]);
  await checkText(page);
  const other = await page.context().newPage();
  await other.goto(page.url());
  await checkText(other); await other.fill("#text", "Rettet i en anden fane."); await confirm(other);
  await expect.poll(() => storedChecks(page)).toEqual([true, false]);
  await confirm(page);
  await loadNewest(page);
  await expect(page.locator("#checkCount")).toHaveText("1 side er ikke tjekket endnu.");
});

test("A check still being saved for one book changes nothing in another one", async ({ page }) => {
  await withoutRecognition(page);
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"], [{}, { checked: true }]);
  await page.evaluate(() => new Promise<void>(resolve => {
    const r = indexedDB.open("laesehjaelper", 1);
    r.onsuccess = () => {
      const tx = r.result.transaction(["books", "pages"], "readwrite");
      for (const [book, checked] of [["open", false], ["finished", true]] as const) {
        tx.objectStore("books").put({ id: book, title: book, pageIds: [`${book}-0`], lastPage: 0, created: 1, cover: null });
        tx.objectStore("pages").put({ id: `${book}-0`, bookId: book, lang: "da", status: "done", text: "En anden bog.", rawText: "En anden bog.", ...(checked ? { checked } : {}) });
      }
      tx.oncomplete = () => { r.result.close(); resolve(); };
    };
  }));
  await checkText(page);
  // A new crop of page 2 waits for its picture, and the check of page 1 waits behind it.
  await step(page, 2).click();
  const encoding = await holdEncoding(page);
  await page.click("#checkCrop"); await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
  await page.click("#cropWhole"); await encoding.started();
  await step(page, 1).click(); await confirm(page);
  await page.goto("/#edit/open/open-0");
  await expect(page.locator("#reader")).toContainText("En anden bog.");
  await expect(page.locator("#checkCount")).toHaveText("1 side er ikke tjekket endnu.");
  await expect(goOnChecking(page)).toBeVisible();
  await page.goto("/#edit/finished/finished-0");
  await expect(notice(page)).toBeHidden();
  await encoding.release();
  await expect.poll(async () => (await storedPages(page, "recognised")).map(p => !!p.checked)).toEqual([true, false]);
  await page.waitForTimeout(400);   // Time for a message that must not come.
  expect(await page.locator("#toast").evaluate(el => el.classList.contains("show") && el.textContent)).toBe(false);
});

// ---------- The finish step ----------

const finish = (page: Page) => page.locator("#finish");
/** The stored titles by book ID. */
const storedTitles = (page: Page) => page.evaluate(async () => {
  const db = await new Promise<IDBDatabase>(resolve => { const r = indexedDB.open("laesehjaelper", 1); r.onsuccess = () => resolve(r.result); });
  const books = db.transaction("books").objectStore("books").getAll();
  await new Promise<void>(resolve => { books.onsuccess = () => resolve(); });
  db.close();
  return Object.fromEntries((books.result as { id: string; title: string }[]).map(b => [b.id, b.title]));
});
/** A stored book with a last page still to be checked, led to its finish step. */
async function openFinish(page: Page, pages = 2) {
  await openRecognisedBook(page, Array.from({ length: pages }, () => "side-da.jpg"), Array.from({ length: pages - 1 }, () => ({ checked: true })));
  await openWorkshop(page);
  await goOnChecking(page).click(); await confirm(page);
  await expect(finish(page)).toBeVisible();
}

test("After the last page, the book can get a title and opens for reading on page 1", async ({ page }) => {
  await openFinish(page, 3);
  await expect(page.locator("#finishHeading")).toBeFocused();
  for (const [lang, heading, field, hint, done, add, back] of [
    ["en", "What is the book called?", "Book title", "You can leave the title out.", "Done – read", "Add pages", "Back to the book"],
    ["de", "Wie heißt das Buch?", "Titel des Buchs", "Du kannst den Titel auch weglassen.", "Fertig – lesen", "Seiten hinzufügen", "Zurück zum Buch"],
    ["da", "Hvad hedder bogen?", "Bogens titel", "Du kan også springe titlen over.", "Færdig – læs", "Tilføj sider", "Tilbage til bogen"],
  ]) {
    await page.evaluate(lang => document.querySelector<HTMLElement>(`#uiLang [data-v="${lang}"]`)!.click(), lang);
    await expect(page.locator("#finishHeading")).toHaveText(heading);
    await expect(page.locator("#finishTitle")).toHaveAccessibleName(field);
    await expect(page.locator("#finishTitle")).toHaveAccessibleDescription(hint);
    await expect(finish(page).getByRole("button")).toHaveText([done, add, back]);
  }
  await page.fill("#finishTitle", "Pindsvinet <b>&amp;</b> æblet");
  await page.click("#finishRead");   // At once, before the title has been saved on its own.
  await expect(page).toHaveURL(/#read\/recognised\/recognised-0$/);
  await expect(page.locator("#reader .pageview")).toBeVisible();
  await expect(page.locator("#readingTitle")).toHaveText("Pindsvinet <b>&amp;</b> æblet");
  await expect.poll(() => storedTitles(page)).toEqual({ recognised: "Pindsvinet <b>&amp;</b> æblet" });
  await page.reload();
  await expect(page.locator("#readingTitle")).toHaveText("Pindsvinet <b>&amp;</b> æblet");
  await expect(page.locator("#count")).toHaveText("1 / 3");
  await page.goBack();
  await expect(page.locator("#start"), "Back leads to the shelf").toBeVisible();
});

test("Without a new title, Done keeps what another tab has changed in the book", async ({ page }) => {
  await openFinish(page, 3);
  await expect(page.locator("#finishTitle")).toHaveValue("Prøvebog");
  const other = await page.context().newPage();
  await other.goto(page.url());
  await other.fill("#bookTitle", "Ny titel");
  await expect.poll(() => storedTitles(page)).toEqual({ recognised: "Ny titel" });
  await page.click("#finishRead");
  await expect(page).toHaveURL(/#read\/recognised\/recognised-0$/);
  await page.waitForTimeout(400);   // Time enough to save.
  expect(await storedTitles(page)).toEqual({ recognised: "Ny titel" });
});

test("Pages passed over are named at the end, and checking goes on with them", async ({ page }) => {
  await withoutRecognition(page);
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg", "side-da.jpg"], [{}, { status: "wait" }, {}]);
  await openWorkshop(page);
  await goOnChecking(page).click(); await confirm(page);
  await onPage(page, "Side 2 / 3");
  await look(page); await page.click("#checkSkip");
  await onPage(page, "Side 3 / 3");
  await confirm(page);
  await expect(finish(page)).toBeVisible();
  await expect(page.locator("#checkCount")).toHaveText("1 side er ikke tjekket endnu.");
  await goOnChecking(page).click();
  await onPage(page, "Side 2 / 3");
  await expect(finish(page)).toBeHidden();
  await expect(page.locator("#checkTextBtn")).toBeFocused();
});

test("The finish step leads back to the book; Back leads to reading and a reload to the workshop", async ({ page }) => {
  await openFinish(page);
  await page.click("#finishBack");
  await expect(finish(page)).toBeHidden();
  await expect(page.locator("#checkTextBtn")).toBeFocused();
  await expect(page.locator("#reader .pageview")).toBeVisible();
  await page.reload();
  await expect(page.locator("#checkTextBtn")).toBeVisible();
  await expect(finish(page)).toBeHidden();
  await pageAction(page, "reocrBtn", 1);   // Something to check again.
  await goOnChecking(page).click();
  await expect(page.locator("#text")).toBeVisible({ timeout: 200_000 });
  await confirm(page);
  await expect(finish(page)).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/#read\/recognised\/recognised-1$/);
  await expect(page.locator("#reader .pageview")).toBeVisible();
  await expect(finish(page)).toBeHidden();
});

test("\"Check text\" still ends on the book's overview", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg"]);
  await checkText(page); await confirm(page);
  await expect(page.locator("#checkActions")).toBeHidden();
  await expect(finish(page)).toBeHidden();
  await expect(page.locator("#reader .pageview")).toBeVisible();
});

test("The finish step cannot be confirmed by a held key or a second tap, and arrow keys turn no hidden page", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"], [{ checked: true }]);
  await openWorkshop(page); await goOnChecking(page).click(); await look(page);
  await page.locator("#checkNext").focus();
  await page.keyboard.down("Enter"); await page.keyboard.down("Enter"); await page.keyboard.down("Enter"); await page.keyboard.up("Enter");
  await expect(page.locator("#finishHeading")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await page.click("#finishBack");
  await expect(page, "still on the last page").toHaveURL(/recognised-1$/);
});

test("Two quick taps on Done open the book once", async ({ page }) => {
  await openFinish(page);
  await page.locator("#finishRead").evaluate((b: HTMLButtonElement) => { b.click(); b.click(); });
  await expect(page).toHaveURL(/#read\/recognised\/recognised-0$/);
  await page.waitForTimeout(400);   // Time for a Back step too many.
  await expect(page).toHaveURL(/#read\/recognised\/recognised-0$/);
});

test("A title that could not be saved is kept, can be saved again and does not stop reading", async ({ page }) => {
  await openFinish(page);
  await failWrites(page, "books");
  await page.fill("#finishTitle", "Pindsvinet");
  await expect(page.locator("#finishUnsaved")).toBeVisible();
  await expect(page.locator("#finishUnsaved span")).toHaveText("Ikke gemt");
  await page.click("#finishRead");
  await expect(page.locator("#readingTitle")).toHaveText("Pindsvinet");
  await page.goBack();
  await expect(page.locator(".book")).toContainText("Pindsvinet");
  await expect(page.locator(".book .unsaved")).toBeVisible();
  await page.locator(".book").click(); await openWorkshop(page);
  await pageAction(page, "reocrBtn", 0); await goOnChecking(page).click();
  await expect(page.locator("#text")).toBeVisible({ timeout: 200_000 });
  await confirm(page);
  await expect(page.locator("#toast")).toHaveText(/ikke gemmes som tjekket/);
  await expect(page.locator("#finishTitle")).toHaveValue("Pindsvinet");
  await storageWorks(page);
  await page.click("#finishSaveAgain");
  await expect(page.locator("#finishUnsaved")).toBeHidden();
  expect(await storedTitles(page)).toEqual({ recognised: "Pindsvinet" });
});

test("A title typed just before following a link to another book is saved for its own book", async ({ page }) => {
  await seedBooks(page, [{ id: "a", title: "Bog A", texts: ["Side A."] }, { id: "b", title: "Bog B", texts: ["Side B."] }]);
  await page.goto("/#edit/a/a-0");
  await expect(page.locator("#reader")).toContainText("Side A.");
  await page.evaluate(() => {
    const field = document.querySelector<HTMLInputElement>("#bookTitle")!;
    field.value = "Ny titel A"; field.dispatchEvent(new Event("input", { bubbles: true }));
    location.hash = "#read/b/b-0";
  });
  await expect(page.locator("#reader")).toContainText("Side B.");
  await expect.poll(() => storedTitles(page)).toEqual({ a: "Ny titel A", b: "Bog B" });
});

/** Whether the browser asks before the tab is closed: something in it is not stored. */
const atRisk = (page: Page) => page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
for (const field of ["#bookTitle", "#finishTitle"]) {
  test(`A title typed while another book is already being opened is saved for its own book, and is not shown in the other one (${field})`, async ({ page }) => {
    await seedBooks(page, [{ id: "a", title: "Bog A", texts: ["Side A."] }, { id: "b", title: "Bog B", texts: ["Side B."] }]);
    await page.goto("/#edit/a/a-0");
    await expect(page.locator("#reader")).toContainText("Side A.");
    if (field === "#finishTitle") { await goOnChecking(page).click(); await confirm(page); await expect(finish(page)).toBeVisible(); await expect.poll(() => atRisk(page)).toBe(false); }
    const release = await holdStorage(page), asked = await watchRead(page);
    await page.evaluate(() => { location.hash = "#edit/b/b-0"; });
    await asked();
    await page.fill(field, "Ny titel A ");
    await release();
    await expect(page.locator("#reader")).toContainText("Side B.");
    await expect(page.locator("#bookTitle"), "the other book has its own title").toHaveValue("Bog B");
    await expect.poll(() => storedTitles(page)).toEqual({ a: "Ny titel A", b: "Bog B" });
    await page.locator("#bookTitle").press("End"); await page.keyboard.type("X");
    await expect.poll(() => storedTitles(page)).toEqual({ a: "Ny titel A", b: "Bog BX" });
    await expect.poll(() => atRisk(page), "nothing is left to be stored").toBe(false);
    await page.goto("/#edit/a/a-0");
    await expect(page.locator("#reader")).toContainText("Side A.");
    await expect(page.locator("#bookTitle")).toHaveValue("Ny titel A");
  });
}

test("A title typed just before going to the shelf is saved at once, not after the pause in typing", async ({ page }) => {
  await page.clock.install();
  await seedBooks(page, [{ id: "a", title: "Bog A", texts: ["Side A."] }]);
  await page.goto("/#edit/a/a-0");
  await expect(page.locator("#reader")).toContainText("Side A.");
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));   // From here on no timer runs out.
  await page.fill("#bookTitle", "Ny titel A");
  await page.evaluate(() => { location.hash = "#shelf"; });
  await expect.poll(() => storedTitles(page)).toEqual({ a: "Ny titel A" });
  await expect(page.locator(".book")).toContainText("Ny titel A");
});

test("A title still waiting to be saved is shown on the shelf and when its book is opened again, and stays the newest", async ({ page }) => {
  await withoutRecognition(page);
  await openFinish(page, 2);
  // A new crop of page 2 holds everything saved for the book after it.
  await page.click("#finishBack");
  const encoding = await holdEncoding(page);
  await pageAction(page, "recropBtn"); await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
  await page.click("#cropWhole"); await encoding.started();
  await goOnChecking(page).click(); await look(page); await page.click("#checkSkip");
  await expect(finish(page)).toBeVisible();
  expect(await asksBeforeLeaving(page), "the new crop is on its way").toBe(true);
  await page.fill("#finishTitle", "Første titel");
  await page.click("#finishRead");
  await page.goBack();
  await expect(page.locator(".book b")).toHaveText("Første titel");
  await page.locator(".book").click();
  await expect(page.locator("#readingTitle")).toHaveText("Første titel");
  await openWorkshop(page);
  await expect(page.locator("#bookTitle")).toHaveValue("Første titel");
  await page.fill("#bookTitle", "Anden titel");
  await page.waitForTimeout(500);   // On its way, behind the first one.
  expect(await asksBeforeLeaving(page), "on its way").toBe(true);
  expect(await storedTitles(page)).toEqual({ recognised: "Prøvebog" });
  await encoding.release();
  await expect.poll(() => storedTitles(page)).toEqual({ recognised: "Anden titel" });
  await expect.poll(() => asksBeforeLeaving(page)).toBe(false);
  // Two more titles, each held on its own: storing the older one says nothing about the newer one.
  const older = await holdStorage(page);
  await page.fill("#bookTitle", "Tredje titel");
  expect(await asksBeforeLeaving(page), "before it is on its way").toBe(true);
  await readBook(page); await openWorkshop(page);
  const newer = await holdStorage(page);
  await page.fill("#bookTitle", "Fjerde titel");
  await readBook(page);
  await older(); await newer.active();
  expect(await asksBeforeLeaving(page), "only the older one is stored").toBe(true);
  await page.click("#homeBtn");
  await newer();
  await expect(page.locator(".book b")).toHaveText("Fjerde titel");
  await expect.poll(() => storedTitles(page)).toEqual({ recognised: "Fjerde titel" });
  await expect.poll(() => asksBeforeLeaving(page)).toBe(false);
});

test("Deleting the last page still to be checked leads to the finish step, and Undo there counts it again", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg", "side-da.jpg"], [{}, { checked: true }, {}]);
  await openWorkshop(page); await goOnChecking(page).click(); await confirm(page);
  await onPage(page, "Side 3 / 3");
  await pageAction(page, "deletePageBtn");
  await expect(finish(page)).toBeVisible();
  await expect(notice(page)).toBeHidden();
  await page.locator("#finishTitle").fill("Halvfærdig");
  await page.evaluate(() => document.getElementById("toastAction")!.click());   // Without taking the focus from the title.
  await expect(finish(page)).toBeVisible();
  await expect(page.locator("#finishTitle")).toBeFocused();
  await expect(page.locator("#finishTitle")).toHaveValue("Halvfærdig");
  await expect(page.locator("#checkCount")).toHaveText("1 side er ikke tjekket endnu.");
  await goOnChecking(page).click();
  await onPage(page, "Side 3 / 3");
});

test("Deleting a page while being led through the book goes on to the next one to check", async ({ page }) => {
  await openRecognisedBook(page, Array.from({ length: 4 }, () => "side-da.jpg"), [{}, {}, { checked: true }, {}]);
  await openWorkshop(page); await goOnChecking(page).click(); await confirm(page);
  await onPage(page, "Side 2 / 4");
  await pageAction(page, "deletePageBtn");
  await onPage(page, "Side 3 / 3");
  await expect(page.locator("#text")).toBeVisible();
});

test("Recognition finishing behind the finish step takes neither the title nor the focus", async ({ page }) => {
  await page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body: `
    window.Tesseract = { createWorker: async () => ({ setParameters: async () => {}, recognize: async () => {
      if (!window.recognised) await new Promise(resolve => { window.finishRecognition = () => { window.recognised = true; resolve(); }; });
      return { data: { text: "En ny tekst.", blocks: null } };
    } }) };` }));
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"], [{ checked: true }, { status: "wait" }]);
  await openWorkshop(page); await goOnChecking(page).click(); await look(page); await page.click("#checkSkip");
  await expect(finish(page)).toBeVisible();
  await page.fill("#finishTitle", "Halv");
  await page.waitForFunction(() => "finishRecognition" in window);
  await page.evaluate(() => (window as unknown as { finishRecognition: () => void }).finishRecognition());
  await expect.poll(async () => (await storedPages(page))[1].text).toBe("En ny tekst.");
  await expect(page.locator("#finishTitle")).toBeFocused();
  await page.keyboard.type("færdig");
  await expect(page.locator("#finishTitle")).toHaveValue("Halvfærdig");
});

test("A second quick tap on the last confirmation stays at the finish step", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg"]);
  await openWorkshop(page); await goOnChecking(page).click(); await look(page);
  await page.locator("#checkNext").dblclick();
  await page.waitForTimeout(300);
  await expect(finish(page)).toBeVisible();
  await page.fill("#finishTitle", "Pindsvinet"); await page.keyboard.press("Enter");
  await expect(page.locator("#finishRead"), "Enter ends the title, not the step").toBeFocused();
  await expect(finish(page)).toBeVisible();
});

// ---------- From the photos into checking ----------

type Photos = Parameters<ReturnType<Page["locator"]>["setInputFiles"]>[0];
const photo = "side-da.jpg";
const broken = { name: "broken.jpg", mimeType: "image/jpeg", buffer: Buffer.from("This is no photo.") };
/** Answer the crop screen once it has looked for the page. */
async function crop(page: Page, answer: "cropOk" | "cropCancel" = "cropOk") {
  await expect(page.locator("#crop")).toBeVisible();
  await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
  await page.click(`#${answer}`);
}
const checkingPage = (page: Page) => page.locator("#checkActions");
const skip = async (page: Page) => { await look(page); await page.click("#checkSkip"); };
/** Choose saved photos after opening one of the workshop's photo actions. */
async function choosePhotos(page: Page, open: () => Promise<void>, files: Photos) {
  await open();
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click("#choosePagePhotoBtn")]);
  await chooser.setFiles(files as Parameters<typeof chooser.setFiles>[0]);
}
const addAtEnd = (page: Page, files: Photos) => choosePhotos(page, () => page.click("#thumbs .add"), files);
async function image(name = photo) {
  return { name, mimeType: "image/jpeg", buffer: await readFile(fixture(photo)) };
}
/** The browser takes its time to decode the broken photo. */
async function holdBrokenPhoto(page: Page) {
  await page.evaluate(() => {
    const create = URL.createObjectURL.bind(URL), src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src")!;
    let brokenUrl = "";
    URL.createObjectURL = object => {
      const url = create(object);
      if (object instanceof File && object.name === "broken.jpg") brokenUrl = url;
      return url;
    };
    Object.defineProperty(HTMLImageElement.prototype, "src", { ...src, set(value: string) {
      if (value === brokenUrl && brokenUrl) Object.assign(window, { releaseBroken: () => src.set!.call(this, value) });
      else src.set!.call(this, value);
    } });
  });
  return {
    started: () => page.waitForFunction(() => "releaseBroken" in window),
    release: () => page.evaluate(() => (window as unknown as { releaseBroken: () => void }).releaseBroken()),
  };
}

test("Using the last photo opens its new pages for checking at once, and a slow save pulls nobody back", async ({ page }) => {
  await withoutRecognition(page); await page.reload();
  await page.setInputFiles("#file", [await image(), await image(), await image()]);
  await crop(page); await crop(page);
  await expect(page.locator("#crop")).toBeVisible();
  await expect(checkingPage(page), "not before the last photo").toBeHidden();
  const encoding = await holdEncoding(page);
  await crop(page);
  await onPage(page, "Side 1 / 3");
  await expect(page.locator("#checkTextBtn"), "the keyboard keeps a place").toBeFocused();
  await encoding.started();
  await skip(page);
  await onPage(page, "Side 2 / 3");
  await encoding.release();
  await expect.poll(async () => (await storedPages(page)).length).toBe(3);
  await page.waitForTimeout(300);
  await onPage(page, "Side 2 / 3");
  await skip(page); await onPage(page, "Side 3 / 3"); await skip(page);
  await expect(finish(page)).toBeVisible();
  await expect(page.locator("#checkCount")).toHaveText("3 sider er ikke tjekket endnu.");
});

for (const [last, files, answer] of [["skipped", photo, "cropCancel"], ["broken", "broken.jpg", null]] as const) {
  test(`When the last photo is ${last}, the pages before it open for checking`, async ({ page }) => {
    await withoutRecognition(page); await page.reload();
    await page.setInputFiles("#file", [await image(), last === "broken" ? broken : await image(files)]);
    await crop(page);
    if (answer) await crop(page, answer);
    await onPage(page, "Side 1 / 1");
    await skip(page);
    await expect(finish(page)).toBeVisible();
  });
}

for (const [meanwhile, act] of [
  ["looked at a page's text and gone back", async (page: Page) => {
    await step(page, 1).click(); await checkText(page); await leaveCheck(page);
    await step(page, 2).click();   // The same page as before, but the adult has moved on.
  }],
  ["chosen another page", async (page: Page) => { await step(page, 1).click(); }],
  ["chosen another page and come back", async (page: Page) => { await step(page, 1).click(); await step(page, 2).click(); }],
  ["begun to write the title", async (page: Page) => { await page.fill("#bookTitle", "Pind"); }],
  ["opened the page menu", async (page: Page) => { await page.click("#pageMenuBtn"); }],
  ["deleted the new page", async (page: Page) => { await pageAction(page, "deletePageBtn"); await expect(step(page, 2)).toHaveCount(0); }],
] as const) {
  test(`A broken last photo opens nothing once the adult has ${meanwhile}`, async ({ page }) => {
    await withoutRecognition(page);
    await openRecognisedBook(page, [photo]); await openWorkshop(page);
    const decoding = await holdBrokenPhoto(page);
    await addAtEnd(page, [await image(), broken]);
    await crop(page); await decoding.started();
    await expect(step(page, 2)).toHaveAttribute("aria-current", "step");
    await act(page);
    const at = page.url(), focus = () => page.evaluate(() => document.activeElement?.id), focused = await focus();
    await decoding.release();
    await expect(page.locator("#toast")).toHaveClass(/show/);
    await page.waitForTimeout(200);
    await expect(checkingPage(page)).toBeHidden();
    expect(page.url()).toBe(at);
    expect(await focus(), "the keyboard stays where it was").toBe(focused);
  });
}

test("The last photo is saved even if its page cannot be shown", async ({ page }) => {
  await withoutRecognition(page); await page.reload();
  await page.setInputFiles("#file", await image());
  await expect(page.locator("#crop")).toBeVisible();
  await page.evaluate(() => { document.getElementById("checkNotice")!.remove(); });   // Drawing the workshop fails without it.
  await crop(page);
  await expect(page.locator("#toast")).toHaveClass(/show/);
  await expect.poll(() => storedPages(page), "drawing failed, saving goes on").toHaveLength(1);
  await allSaved(page);
  await page.reload();
  await expect(page.locator(".thumb")).toHaveCount(1);
});

test("Pages added to a book lead through just themselves, also when put between others", async ({ page }) => {
  await withoutRecognition(page);
  await openRecognisedBook(page, [photo, photo]); await openWorkshop(page);
  await addAtEnd(page, [await image(), await image()]);
  await crop(page); await crop(page);
  await onPage(page, "Side 3 / 4"); await skip(page);
  await onPage(page, "Side 4 / 4"); await skip(page);
  await expect(page.locator("#checkCount")).toHaveText("4 sider er ikke tjekket endnu.");
  await page.click("#finishBack");
  await step(page, 2).click();
  await choosePhotos(page, () => pageAction(page, "insertBeforeBtn"), await image());
  await crop(page);
  await onPage(page, "Side 2 / 5"); await skip(page);
  await expect(finish(page)).toBeVisible();
});

test("A page added while being led through the book joins in; one given up changes nothing", async ({ page }) => {
  await withoutRecognition(page);
  await openRecognisedBook(page, [photo, photo, photo]); await openWorkshop(page);
  await goOnChecking(page).click(); await confirm(page);
  await onPage(page, "Side 2 / 3");
  const insertAfter = () => pageAction(page, "insertAfterBtn");
  await choosePhotos(page, insertAfter, await image());
  await crop(page, "cropCancel");
  await onPage(page, "Side 2 / 3");
  await expect(page.locator("#checkTextBtn")).toBeFocused();
  await choosePhotos(page, insertAfter, await image());
  await crop(page);
  await onPage(page, "Side 3 / 4"); await skip(page);
  await onPage(page, "Side 4 / 4"); await confirm(page);   // The rest of the book is still to come.
  await expect(finish(page)).toBeVisible();
  await expect(page.locator("#checkCount")).toHaveText("2 sider er ikke tjekket endnu.");
});

for (const [reason, files] of [["cropping is cancelled", photo], ["the photo is broken", "broken.jpg"]] as const) {
  test(`Adding a page from the finish step leads back there when ${reason}`, async ({ page }) => {
    await openFinish(page);
    await page.fill("#finishTitle", "Pindsvinet");
    await choosePhotos(page, () => page.click("#finishAdd"), files === "broken.jpg" ? broken : await image());
    if (files === photo) await crop(page, "cropCancel"); else await expect(page.locator("#toast")).toHaveClass(/show/);
    await expect(finish(page)).toBeVisible();
    await expect(page.locator("#finishHeading")).toBeFocused();
    await expect(page.locator("#finishTitle")).toHaveValue("Pindsvinet");
    await page.click("#finishRead");
    await expect(page).toHaveURL(/#read\/recognised\/recognised-0$/);
  });
}

test("Pages added from the finish step are checked next and lead back to it", async ({ page }) => {
  await withoutRecognition(page);
  await openFinish(page);
  await choosePhotos(page, () => page.click("#finishAdd"), await image());
  await crop(page);
  await onPage(page, "Side 3 / 3"); await skip(page);
  await expect(finish(page)).toBeVisible();
});

test("A new book: photos, checking with a break, title and reading", async ({ page }) => {
  await addPhotos(page, [photo, photo, photo]);
  await onPage(page, "Side 1 / 3");
  await expect(page.locator("#text")).toBeVisible({ timeout: 200_000 });
  await confirm(page);
  await onPage(page, "Side 2 / 3");
  await page.click("#checkTextBtn");   // Back to the book: later is fine too.
  await expect(page.locator("#checkCount")).toHaveText("2 sider er ikke tjekket endnu.");
  await page.reload();
  expect(await storedChecks(page)).toEqual([true, false, false]);
  await goOnChecking(page).click();
  for (const n of [2, 3]) {
    await onPage(page, `Side ${n} / 3`);
    await expect(page.locator("#text")).toBeVisible({ timeout: 200_000 });
    await confirm(page);
  }
  await page.fill("#finishTitle", "Pindsvinet");
  await page.click("#finishRead");
  await expect(page.locator("#count")).toHaveText("1 / 3");
  await expect(page.locator("#readingTitle")).toHaveText("Pindsvinet");
  await expect(page.locator("#reader .pageview")).toBeVisible();
  await expect.poll(() => storedChecks(page)).toEqual([true, true, true]);
});

test.describe("With a finger", () => {
  test.use({ hasTouch: true });
  test("Three photos become a titled book in nine taps, without scrolling", async ({ page }) => {
    await page.evaluate(() => {
      const taps: string[] = [];
      Object.assign(window, { taps });
      document.addEventListener("click", e => { if (e.isTrusted) taps.push((e.target as Element).closest("button, input")?.id ?? "nothing"); }, true);
    });
    /** Tap a button that can be seen and reached as the screen stands. */
    const tap = async (id: string) => {
      const reached = await page.locator(`#${id}`).evaluate(el => {
        const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
        return { scrolled: window.scrollY, whole: r.top >= 0 && r.bottom <= window.innerHeight, free: el.contains(document.elementFromPoint(x, y)), x, y };
      });
      expect(reached, id).toMatchObject({ scrolled: 0, whole: true, free: true });
      await page.touchscreen.tap(reached.x, reached.y);
    };
    const fits = () => expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), tap("savedPhotosBtn")]);
    await chooser.setFiles([await image(), await image(), await image()]);
    for (let i = 1; i <= 3; i++) {
      await expect(page.locator("#crop")).toContainText(`Billede ${i} af 3`);
      await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
      await tap("cropOk");
      await expect(page.locator("#thumbs .thumb")).toHaveCount(i);
    }
    for (let n = 1; n <= 3; n++) {
      await onPage(page, `Side ${n} / 3`);
      await expect(page.locator("#text"), "the hidden field may still hold the page before").toBeVisible({ timeout: 200_000 });
      await expect(page.locator("#text")).toHaveValue(/pindsvin/i);
      await look(page); await fits();
      await tap("checkNext");
    }
    await expect(finish(page)).toBeVisible(); await fits();
    await tap("finishTitle");
    await page.keyboard.type("Pindsvinet");
    await tap("finishRead");
    await expect(page.locator("#readingTitle")).toHaveText("Pindsvinet");
    await expect(page.locator("#count")).toHaveText("1 / 3");
    expect(await page.evaluate(() => (window as unknown as { taps: string[] }).taps)).toEqual(["savedPhotosBtn", "cropOk", "cropOk", "cropOk", "checkNext", "checkNext", "checkNext", "finishTitle", "finishRead"]);
  });
});

// ---------- What is still on its way to the device ----------

/** A new crop of a page takes its time to be encoded; everything saved for the book after it waits. */
async function holdNewCrop(page: Page, n: number) {
  const encoding = await holdEncoding(page);
  await pageAction(page, "recropBtn", n - 1);
  await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
  await page.click("#cropWhole"); await encoding.started();
  return encoding;
}

test("A new book still being saved says so, asks before the tab closes, and is on the shelf at once", async ({ page }) => {
  await withoutRecognition(page); await page.reload();
  await page.setInputFiles("#file", await image());
  await expect(page.locator("#crop")).toBeVisible();
  const encoding = await holdEncoding(page);
  await crop(page); await encoding.started();
  await skip(page);
  await expect(finish(page)).toBeVisible();
  await expect(page.locator("#checkCount")).toHaveText("Gemmer …");
  await expect(goOnChecking(page), "going on needs no saving").toBeVisible();
  await page.click("#finishRead");
  await expect(page, "without waiting").toHaveURL(/#read\//);
  expect(await asksBeforeLeaving(page)).toBe(true);
  await openWorkshop(page); await page.fill("#bookTitle", "Pindsvinet");
  await goShelf(page);
  await expect(page.locator(".book")).toHaveCount(1);
  await expect(page.locator(".book b")).toHaveText("Pindsvinet");
  await expect(page.locator(".book .unsaved"), "nothing has failed").toHaveCount(0);
  await page.locator(".book").click();
  await expect(page.locator("#count")).toHaveText("1 / 1");
  await goShelf(page);
  expect(await storedTitles(page)).toEqual({});
  expect(await asksBeforeLeaving(page)).toBe(true);
  await encoding.release();
  await expect.poll(() => asksBeforeLeaving(page)).toBe(false);
  expect(Object.values(await storedTitles(page))).toEqual(["Pindsvinet"]);
  expect(await storedPages(page)).toHaveLength(1);
  await expect(page.locator(".book b")).toHaveText("Pindsvinet");
  await page.reload();
  await expect(page.locator(".book b")).toHaveText("Pindsvinet");
});

test("A check still waiting behind a new crop asks before the tab closes, and is not lost by going on to read", async ({ page }) => {
  await withoutRecognition(page);
  await openRecognisedBook(page, [photo, photo]); await openWorkshop(page);
  const encoding = await holdNewCrop(page, 2);
  await goOnChecking(page).click(); await confirm(page);
  await onPage(page, "Side 2 / 2"); await skip(page);
  await expect(page.locator("#checkCount")).toHaveText("Gemmer …");
  await page.click("#finishRead");
  await expect(page.locator("#reader .pageview")).toBeVisible();
  expect(await asksBeforeLeaving(page)).toBe(true);
  await encoding.release();
  await expect.poll(() => asksBeforeLeaving(page)).toBe(false);
  expect(await storedChecks(page)).toEqual([true, false]);
});

test("A check saved after its book was left and opened again counts there too", async ({ page }) => {
  await withoutRecognition(page);
  await openRecognisedBook(page, [photo, photo]); await openWorkshop(page);
  const encoding = await holdNewCrop(page, 2);
  await goOnChecking(page).click(); await confirm(page);
  await goShelf(page);
  await page.locator(".book").click(); await openWorkshop(page);
  await expect(page.locator("#checkCount")).toHaveText("Gemmer …");
  await encoding.release();
  await expect(page.locator("#checkCount")).toHaveText("1 side er ikke tjekket endnu.");
  expect(await storedChecks(page)).toEqual([true, false]);
  await expect(step(page, 1)).toContainText("Tjekket");
  await goOnChecking(page).click();
  await onPage(page, "Side 2 / 2");
});

test("A page deleted while its book is still being saved stays away when the book is opened again", async ({ page }) => {
  await withoutRecognition(page);
  await openRecognisedBook(page, [photo, photo, photo]); await openWorkshop(page);
  const encoding = await holdNewCrop(page, 2);
  await pageAction(page, "deletePageBtn", 0);
  await goShelf(page);
  await page.locator(".book").click(); await openWorkshop(page);
  await expect(page.locator(".thumb")).toHaveCount(2);
  await expect(page.locator("#toastAction"), "Undo is still offered").toBeVisible();
  await encoding.release();
  await expect.poll(() => asksBeforeLeaving(page)).toBe(false);
  await expect(page.locator(".thumb")).toHaveCount(2);
});

test("A correction still being saved asks before the tab closes; turning pages and leaving a saved book do not", async ({ page }) => {
  await openRecognisedBook(page, [photo, photo]);
  await checkText(page);
  let release = await holdStorage(page);
  await page.fill("#text", "Min egen rettelse.");
  expect(await asksBeforeLeaving(page)).toBe(true);
  await release();
  await expect.poll(() => asksBeforeLeaving(page)).toBe(false);
  release = await holdStorage(page);
  await page.click("#checkTextBtn"); await page.click("#next");
  await readBook(page);
  expect(await asksBeforeLeaving(page), "only the place is new").toBe(false);
  await page.click("#homeBtn");
  await expect(page.locator("#start")).toBeVisible();
  expect(await asksBeforeLeaving(page)).toBe(false);
  await release();
});

/** Another tab with the same book, open in its workshop. */
async function otherTab(page: Page) {
  const other = await page.context().newPage();
  await other.goto(page.url()); await openWorkshop(other);
  return other;
}
/** Everything asked for in this tab has been stored. */
const allSaved = (page: Page) => expect.poll(() => asksBeforeLeaving(page)).toBe(false);

test("Recognising a whole book asks before the tab closes, and no longer once finished or cancelled", async ({ page }) => {
  await page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body: `
    window.Tesseract = { createWorker: async () => ({ setParameters: async () => {}, recognize: async () => {
      await new Promise(resolve => { window.releasePass = () => { delete window.releasePass; resolve(); }; });
      return { data: { text: "Ny original tekst.", blocks: null } };
    } }) };
  ` }));
  const held = () => page.waitForFunction(() => "releasePass" in window);
  const pass = async () => { await held(); await page.evaluate(() => (window as unknown as { releasePass: () => void }).releasePass()); };
  await openRecognisedBook(page, [photo, photo], [{ manualEdits: false }, { manualEdits: false }]);
  for (const end of ["cancelled", "finished"]) {
    await bookAction(page, "reprocessBookBtn");
    expect(await asksBeforeLeaving(page), "nothing has started").toBe(false);
    await page.click("#batchStart"); await held();
    expect(await asksBeforeLeaving(page), `held in recognition, before being ${end}`).toBe(true);
    if (end === "cancelled") await page.click("#batchCancel");
    for (let n = end === "cancelled" ? PASSES : 2 * PASSES; n; n--) await pass();
    await expect(page.locator("#batchStart")).toBeVisible();
    await expect.poll(() => asksBeforeLeaving(page), end).toBe(false);
    await page.click("#batchClose");
  }
});

test("A check still waiting does not bring back the text another tab has corrected since", { tag: "@outdated" }, async ({ page }) => {
  await withoutRecognition(page);
  await openRecognisedBook(page, [photo, photo]); await openWorkshop(page);
  const other = await otherTab(page);
  const encoding = await holdNewCrop(page, 2);
  await goOnChecking(page).click(); await confirm(page);
  await goShelf(page);
  await step(other, 1).click(); await checkText(other); await other.fill("#text", "Rettet i en anden fane");
  await expect.poll(async () => (await storedPages(page))[0].text).toBe("Rettet i en anden fane");
  await page.locator(".book").click();
  await loadNewest(page); await openWorkshop(page); await step(page, 1).click(); await checkText(page);
  await expect(page.locator("#text")).toHaveValue("Rettet i en anden fane");
  await page.locator("#text").press("ControlOrMeta+End"); await page.keyboard.type("!");
  await encoding.release(); await allSaved(page);
  expect((await storedPages(page))[0]).toMatchObject({ text: "Rettet i en anden fane!" });
  expect(await storedChecks(page), "nobody has checked the new text").toEqual([false, false]);
});

test("A check still waiting does not bring back a page another tab has deleted since", { tag: "@outdated" }, async ({ page }) => {
  await withoutRecognition(page);
  await openRecognisedBook(page, [photo, photo]); await openWorkshop(page);
  const other = await otherTab(page);
  const encoding = await holdNewCrop(page, 2);
  await goOnChecking(page).click(); await confirm(page);
  await goShelf(page);
  await pageAction(other, "deletePageBtn", 0);
  await expect(other.locator(".thumb")).toHaveCount(1); await allSaved(other);
  await page.locator(".book").click();
  await loadNewest(page); await openWorkshop(page);
  await expect(page.locator(".thumb")).toHaveCount(1);
  await encoding.release(); await allSaved(page);
  await page.reload();
  await expect(page.locator(".thumb")).toHaveCount(1);
});

test("A book opens on the page it was left on although another tab has deleted an earlier one", async ({ page }) => {
  await openRecognisedBook(page, [photo, photo, photo]); await openWorkshop(page);
  const other = await otherTab(page);
  await step(page, 2).click();
  await pageAction(other, "deletePageBtn", 0);
  await expect(other.locator(".thumb")).toHaveCount(2); await allSaved(other);
  await goShelf(page);
  await expect.poll(() => storedBook(page)).toMatchObject({ pageIds: three.slice(1), lastPage: 0 });
  await page.locator(".book").click(); await openWorkshop(page);
  await expect(page.locator(".thumb")).toHaveCount(2);
  await expect(step(page, 1)).toHaveAttribute("aria-current", /.+/);
});

/** The stored book, as far as an adult or a child changes it. */
const storedBook = (page: Page) => page.evaluate(async () => {
  const db = await new Promise<IDBDatabase>(resolve => { const r = indexedDB.open("laesehjaelper", 1); r.onsuccess = () => resolve(r.result); });
  const books = db.transaction("books").objectStore("books").getAll();
  await new Promise<void>(resolve => { books.onsuccess = () => resolve(); });
  db.close();
  const { title, pageIds, lastPage } = books.result[0] as { title: string; pageIds?: string[]; lastPage: number };
  return { title, pageIds, lastPage };
});
const three = ["recognised-0", "recognised-1", "recognised-2"];

for (const [what, change, stored] of [
  ["A title", async (page: Page) => { await page.fill("#bookTitle", "Bog A"); await readBook(page); }, { title: "Bog A", pageIds: three }],
  ["A title from the finish step", async (page: Page) => {
    await goOnChecking(page).click(); await confirm(page);
    await onPage(page, "Side 2 / 3"); await confirm(page);
    await onPage(page, "Side 3 / 3"); await skip(page);
    await page.fill("#finishTitle", "Bog A"); await page.click("#finishRead"); await expect(page).toHaveURL(/#read\//);
  }, { title: "Bog A", pageIds: three }],
  ["A new page order", (page: Page) => pageAction(page, "pageLaterBtn", 0), { title: "Prøvebog", pageIds: ["recognised-1", "recognised-0", "recognised-2"] }],
] as const) {
  test(`${what} still being saved is kept when another tab turns a page and the book is opened again`, async ({ page }) => {
    await withoutRecognition(page);
    await openRecognisedBook(page, [photo, photo, photo]); await openWorkshop(page);
    const other = await otherTab(page);
    const encoding = await holdNewCrop(page, 3);
    await change(page);
    await step(other, 2).click();
    await expect.poll(async () => (await storedBook(page)).lastPage).toBe(1);
    await goShelf(page);
    await expect(page.locator(".book b"), "the shelf shows what will be stored").toHaveText(stored.title);
    await page.locator(".book").click(); await openWorkshop(page);
    await expect(page.locator("#bookTitle")).toHaveValue(stored.title);
    await encoding.release(); await allSaved(page);
    expect(await storedBook(page)).toMatchObject(stored);
    await step(page, 1).click(); await goShelf(page);
    await expect.poll(async () => (await storedBook(page)).lastPage).toBe(0);
    expect(await storedBook(page)).toMatchObject(stored);
  });
}

test("A title still being saved is kept although the clock has been set back", async ({ page }) => {
  await withoutRecognition(page);
  await openRecognisedBook(page, [photo, photo, photo]); await openWorkshop(page);
  const encoding = await holdNewCrop(page, 3);
  await page.evaluate(() => { const now = Date.now; Date.now = () => now() - 3_600_000; });
  await page.fill("#bookTitle", "Bog A");
  await goShelf(page);
  await expect(page.locator(".book b")).toHaveText("Bog A");
  await page.locator(".book").click(); await openWorkshop(page);
  await expect(page.locator("#bookTitle")).toHaveValue("Bog A");
  await encoding.release(); await allSaved(page);
  expect(await storedBook(page)).toMatchObject({ title: "Bog A", pageIds: three });
});

test("A page another tab has added stays although this tab's older page list was still being saved", { tag: "@outdated" }, async ({ page }) => {
  await withoutRecognition(page); await withoutRecognition(page.context());
  await openRecognisedBook(page, [photo, photo]); await openWorkshop(page);
  const other = await otherTab(page);
  const encoding = await holdNewCrop(page, 2);
  const [chooser] = await Promise.all([other.waitForEvent("filechooser"), other.click("#thumbs .add")]);   // Without a camera, straight away.
  await chooser.setFiles(await image()); await crop(other);
  await expect.poll(() => storedPages(page)).toHaveLength(3);
  await goShelf(page);
  await page.locator(".book").click();
  await loadNewest(page); await openWorkshop(page);
  await expect(page.locator(".thumb")).toHaveCount(3);
  await encoding.release(); await allSaved(page);
  await page.reload();
  await expect(page.locator(".thumb")).toHaveCount(3);
});

test("A deletion still being saved does not touch the book once another tab has changed it", { tag: "@outdated" }, async ({ page }) => {
  await withoutRecognition(page);
  await openRecognisedBook(page, [photo, photo, photo]); await openWorkshop(page);
  const other = await otherTab(page);
  const encoding = await holdNewCrop(page, 2);
  await pageAction(page, "deletePageBtn", 0);
  await other.fill("#bookTitle", "Ny titel");
  await expect.poll(() => storedTitles(page)).toEqual({ recognised: "Ny titel" });
  const newest = await storedRows(page);
  await goShelf(page);
  await page.locator(".book").click();
  await loadNewest(page); await openWorkshop(page);
  await expect(page.locator(".thumb")).toHaveCount(3);
  await encoding.release(); await allSaved(page);
  expect((await storedRows(page)).rows).toEqual(newest.rows);
  expect((await storedBook(page)).pageIds).toEqual(three);
});

/** From now on, note which of the app's image addresses still hold their picture in memory. */
async function watchImages(page: Page) {
  await page.addInitScript(() => {
    const images = new Set<string>(), create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = source => { const url = create(source); images.add(url); return url; };
    URL.revokeObjectURL = url => { images.delete(url); revoke(url); };
    Object.assign(window, { images });
  });
  return () => page.evaluate(() => (window as unknown as { images: Set<string> }).images.size);
}

test("A book left while a check is waiting keeps no pictures in memory, and shows them when it is opened again", async ({ page }) => {
  await withoutRecognition(page);
  const images = await watchImages(page);
  await openRecognisedBook(page, [photo, photo]); await openWorkshop(page);
  await expect.poll(images, "photo and cleaned page of both pages").toBe(4);
  const encoding = await holdNewCrop(page, 2);
  await goOnChecking(page).click(); await confirm(page);
  const openSample = async () => { await goShelf(page); await page.click("#demoBtn"); await expect(page.locator("#reader")).toBeVisible(); };
  await openSample();
  await expect.poll(images).toBe(0);
  await goShelf(page); await page.locator(".book").click(); await openWorkshop(page); await step(page, 1).click();
  const pictures = () => page.locator("#orig img, .thumb img").evaluateAll(all => all.length > 0 && (all as HTMLImageElement[]).every(img => img.complete && img.naturalWidth > 0));
  await expect.poll(pictures).toBe(true);
  await expect.poll(images).toBe(2);
  await openSample();
  await encoding.release(); await allSaved(page);
  expect(await images()).toBe(0);
});

test("A page another tab has corrected leaves no pictures in memory when a check of it comes too late", async ({ page }) => {
  await withoutRecognition(page);
  const images = await watchImages(page);
  await openRecognisedBook(page, [photo, photo]); await openWorkshop(page);
  const other = await otherTab(page);
  const encoding = await holdNewCrop(page, 2);
  await goOnChecking(page).click(); await confirm(page);
  await goShelf(page);
  await step(other, 1).click(); await checkText(other); await other.fill("#text", "Rettet i en anden fane");
  await expect.poll(async () => (await storedPages(page))[0].text).toBe("Rettet i en anden fane");
  await page.click("#demoBtn"); await expect.poll(images).toBe(0);
  await encoding.release(); await allSaved(page);
  await page.waitForTimeout(200);   // The answer to the check comes after it has settled.
  expect(await images()).toBe(0);
});

test("The keyboard stays where the adult has moved it while the last photo is being saved", async ({ page }) => {
  await withoutRecognition(page); await page.reload();
  await page.setInputFiles("#file", await image());
  await expect(page.locator("#crop")).toBeVisible();
  const encoding = await holdEncoding(page);
  await crop(page); await encoding.started();
  await expect(page.locator("#checkTextBtn")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator("#checkTextBtn")).not.toBeFocused();
  const focused = () => page.evaluate(() => document.activeElement!.id);
  const moved = await focused();
  await encoding.release(); await allSaved(page);
  await page.waitForTimeout(200);   // The photos are done just after the last one is stored.
  expect(await focused()).toBe(moved);
});

test("A page deleted for good stays away while its book is still being saved", async ({ page }) => {
  await withoutRecognition(page);
  await openRecognisedBook(page, [photo, photo, photo]); await openWorkshop(page);
  const encoding = await holdNewCrop(page, 3);
  await pageAction(page, "deletePageBtn", 0);
  await pageAction(page, "deletePageBtn", 0);   // Only the latest can be undone: the first is gone for good.
  await expect(page.locator(".thumb")).toHaveCount(1);
  await goShelf(page);
  await page.locator(".book").click(); await openWorkshop(page);
  await expect(page.locator(".thumb")).toHaveCount(1);
  await encoding.release(); await allSaved(page);
  expect((await storedPages(page)).map(p => p.id)).toEqual(["recognised-2"]);
});
