import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { allSaved, bookAction, checkText, comeBack, failWrites, fresh, goShelf, openRecognisedBook, openWorkshop, otherTab, pageAction, readBook, storageWorks, storedRows, watchAttempts } from "./helpers";

// Where a book opens next (#285): on the page somebody turned to or chose last, in whichever tab. Leaving the book,
// opening a link and other changes do not count. "Opens on" is what the stored book says; the shelf shows it.
test.use({ serviceWorkers: "block", outdated: true });
test.beforeEach(async ({ page }) => { await fresh(page); });

const [first, second, third] = ["recognised-0", "recognised-1", "recognised-2"];
const step = (page: Page, n: number) => page.locator(".thumb").nth(n - 1).locator("> button").first();
const place = async (page: Page) => { const { book } = await storedRows(page); return book!.pageIds[book!.lastPage]; };
async function rename(page: Page, title: string) {
  await openWorkshop(page); await page.fill("#bookTitle", title); await allSaved(page);
  expect((await storedRows(page)).book!.title).toBe(title);
}
/** This tab stands on page 2, and page 3 was turned to last, in the other tab. */
async function twoTabs(page: Page, pages = 3) {
  await openRecognisedBook(page, Array.from({ length: pages }, () => "side-da.jpg")); await openWorkshop(page);
  const other = await otherTab(page); await openWorkshop(other);
  await step(page, 2).click(); await expect.poll(() => place(page)).toBe(second);
  await step(other, 3).click(); await expect.poll(() => place(page)).toBe(third);
  return other;
}
/** Leave for the shelf, and wait until everything asked for by that has been stored. */
async function leave(page: Page) {
  await goShelf(page); await allSaved(page);
  await expect(page.locator(".book")).toBeVisible(); await page.waitForTimeout(300);
}

test("P1: a new title, a new order and leaving keep the page chosen in the other tab", async ({ page }) => {
  await twoTabs(page);
  await rename(page, "Ny titel"); expect(await place(page)).toBe(third);
  await pageAction(page, "pageLaterBtn"); await allSaved(page);   // Page 2 is the one open here: nobody turns to it.
  expect((await storedRows(page)).book!.pageIds).toEqual([first, third, second]);
  expect(await place(page)).toBe(third);
  await leave(page); expect(await place(page)).toBe(third);
});

test("P1b: selecting a page to move it is a choice of its own", async ({ page }) => {
  await twoTabs(page);
  await pageAction(page, "pageLaterBtn", 1); await allSaved(page);
  expect((await storedRows(page)).book!.pageIds).toEqual([first, third, second]);
  expect(await place(page)).toBe(second);
  await leave(page); expect(await place(page)).toBe(second);
});

for (const how of ["reloaded", "opened with an old link"] as const) {
  test(`P2: a tab ${how} does not move the place, neither by a change nor by leaving`, async ({ page }) => {
    await twoTabs(page);
    if (how === "reloaded") await page.reload(); else { await page.goto("about:blank"); await page.goto(`/#edit/recognised/${first}`); }
    await expect(page.locator("#count")).toHaveText(how === "reloaded" ? "2 / 3" : "1 / 3");
    await rename(page, "Ny titel"); expect(await place(page)).toBe(third);
    await leave(page); expect(await place(page)).toBe(third);
    await expect(page.locator(".book .resume")).toContainText("side 3 af 3");
  });
}

test("P2b: going to the shelf without turning a page leaves the page chosen in the other tab", async ({ page }) => {
  await twoTabs(page);
  await leave(page);
  expect(await place(page)).toBe(third);
  await page.locator(".book").click();
  await expect(page.locator("#count")).toHaveText("3 / 3");
});

test("P2c: opening a link to a page and leaving again does not decide where the book opens", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg", "side-da.jpg"]);
  await page.click("#next"); await expect.poll(() => place(page)).toBe(second);
  await page.goto(`/#read/recognised/${third}`); await expect(page.locator("#count")).toHaveText("3 / 3");
  await openWorkshop(page); await readBook(page);
  await leave(page);
  await expect(page.locator(".book .resume")).toContainText("side 2 af 3");
  await page.goto(`/#read/recognised/${third}`); await expect(page.locator("#count")).toHaveText("3 / 3");
  await page.click("#prev"); await page.click("#next"); await leave(page);
  expect(await place(page), "turned to there").toBe(third);
});

test("Leaving without anything to save stores nothing", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"]);
  await page.evaluate(() => {
    const transaction = IDBDatabase.prototype.transaction, state = { writes: 0 };
    IDBDatabase.prototype.transaction = function (...args) { if (args[1] === "readwrite") state.writes++; return transaction.apply(this, args); };
    Object.assign(window, { state });
  });
  await openWorkshop(page); await readBook(page); await leave(page);
  expect(await page.evaluate(() => (window as unknown as { state: { writes: number } }).state.writes)).toBe(0);
});

test("Leaving stores a title just typed, and tries again what the device refused, a page turned to among it", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg", "side-da.jpg"]); await openWorkshop(page);
  const attempt = await watchAttempts(page);
  await failWrites(page, "all"); await step(page, 3).click(); await attempt();
  await storageWorks(page); await page.fill("#bookTitle", "Lige skrevet"); await goShelf(page);
  await expect.poll(async () => [(await storedRows(page)).book!.title, await place(page)]).toEqual(["Lige skrevet", third]);
  await page.locator(".book").click(); await openWorkshop(page);
  await failWrites(page, "all"); await step(page, 2).click(); await attempt(); await storageWorks(page);
  await goShelf(page);
  await expect.poll(() => place(page), "nothing but the page turned to").toBe(second);
});

test("P11: after refused changes the shelf and the book show the same page", async ({ page }) => {
  await openRecognisedBook(page, Array.from({ length: 4 }, () => "side-da.jpg")); await checkText(page);
  await failWrites(page, "all");
  await page.fill("#text", "Rettet."); await expect(page.locator(".thumb .unsaved")).toHaveCount(1);
  await step(page, 4).click();
  await storageWorks(page);
  await step(page, 2).click(); await allSaved(page);
  expect((await storedRows(page)).rows[first].text).toBe("Rettet.");
  await leave(page);
  await expect(page.locator(".book .resume")).toContainText("side 2 af 4");
  await page.locator(".book").click(); await expect(page.locator("#count")).toHaveText("2 / 4");
});

test("P12: a page chosen by adding it stays the place after the late rename of a tab without it", async ({ page }) => {
  const other = await twoTabs(page);
  await other.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body: "window.Tesseract = { createWorker: async () => new Promise(() => {}) };" }));
  const [chooser] = await Promise.all([other.waitForEvent("filechooser"), pageAction(other, "insertAfterBtn", 2)]);   // Without a camera, straight away.
  await chooser.setFiles("tests/fixtures/side-overskrift.jpg");
  await expect(other.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 }); await other.click("#cropWhole");
  await expect(other.locator(".thumb")).toHaveCount(4); await allSaved(other);
  const added = await place(other); expect([first, second, third]).not.toContain(added);
  await page.fill("#bookTitle", "For sent"); await expect(page.locator("#outdated")).toBeVisible();
  await rename(other, "Til tiden");
  expect(await place(other)).toBe(added);
});

test("P18: Done decides that the book opens on its first page, also when the tab is closed right after", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"], [{ checked: true }]); await openWorkshop(page);
  await page.click("#continueChecking"); await page.waitForTimeout(600); await page.click("#checkNext");
  await expect(page.locator("#finish")).toBeVisible();
  await expect.poll(() => place(page)).toBe(second);
  await page.click("#finishRead"); await expect.poll(() => place(page)).toBe(first);
  await expect(page.locator("#count")).toHaveText("1 / 2");
});

test("A place chosen in the other tab is no change of the book: this tab goes on", async ({ page }) => {
  await twoTabs(page);
  await comeBack(page); await bookAction(page, "reprocessBookBtn");
  await expect(page.locator("#bookRecognition")).toBeVisible(); await expect(page.locator("#outdated")).toBeHidden();
});
