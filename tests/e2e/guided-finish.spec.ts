import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { checkText, failWrites, fresh, goShelf, holdStorage, leaveCheck, openRecognisedBook, openWorkshop, pageAction, seedBooks, setUiLanguage, storageWorks, storedPages } from "./helpers";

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
/** Recognition never finishes: the test is about something else. */
async function withoutRecognition(page: Page) {
  await page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body:
    "window.Tesseract = { createWorker: async () => new Promise(() => {}) };",
  }));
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
});

test("While a check is being saved, the workshop says so; a page confirmed twice counts once", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"]);
  await checkText(page);
  const release = await holdStorage(page);
  try {
    await confirm(page);
    await onPage(page, "Side 2 / 2");
    await step(page, 1).click(); await confirm(page);
    await leaveCheck(page);
    await expect(page.locator("#checkCount")).toHaveText("Gemmer …");
    await expect(goOnChecking(page)).toBeHidden();
  } finally { await release(); }
  await expect(page.locator("#checkCount")).toHaveText("1 side er ikke tjekket endnu.");
  await expect(goOnChecking(page)).toBeVisible();
  expect(await storedChecks(page)).toEqual([true, false]);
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

test("A page corrected and checked in another tab meanwhile is not to be checked again", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"]);
  await checkText(page);
  const other = await page.context().newPage();
  await other.goto(page.url());
  await checkText(other); await other.fill("#text", "Rettet i en anden fane."); await confirm(other);
  await expect.poll(() => storedChecks(page)).toEqual([true, false]);
  await confirm(page);
  await leaveCheck(page);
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
  const asksBeforeLeaving = () => page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
  expect(await asksBeforeLeaving(), "nothing entered").toBe(false);
  await page.fill("#finishTitle", "Første titel");
  expect(await asksBeforeLeaving(), "before it is on its way").toBe(true);
  await page.click("#finishRead");
  await page.goBack();
  await expect(page.locator(".book b")).toHaveText("Første titel");
  await page.locator(".book").click();
  await expect(page.locator("#readingTitle")).toHaveText("Første titel");
  await openWorkshop(page);
  await expect(page.locator("#bookTitle")).toHaveValue("Første titel");
  await page.fill("#bookTitle", "Anden titel");
  await page.waitForTimeout(500);   // On its way, behind the first one.
  expect(await asksBeforeLeaving(), "on its way").toBe(true);
  expect(await storedTitles(page)).toEqual({ recognised: "Prøvebog" });
  await encoding.release();
  await expect.poll(() => storedTitles(page)).toEqual({ recognised: "Anden titel" });
  await expect.poll(asksBeforeLeaving).toBe(false);
  await goShelf(page);
  await expect(page.locator(".book b")).toHaveText("Anden titel");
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
