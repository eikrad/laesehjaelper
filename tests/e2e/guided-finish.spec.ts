import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { checkText, failWrites, fresh, holdStorage, leaveCheck, openRecognisedBook, openWorkshop, pageAction, setUiLanguage, storageWorks, storedPages } from "./helpers";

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
