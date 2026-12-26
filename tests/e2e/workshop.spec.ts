import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { pageAction, addPhotos, bookAction, chooseAddedPages, encodingGoesOn, failWrites, fixture, fresh, goShelf, holdEncoding, holdStorage, openRecognisedBook, openWorkshop, seedBooks, setUiLanguage, storageWorks, storedPages, toggleReadingSetup, checkText, leaveNewPages } from "./helpers";

test.beforeEach(async ({ page }) => { await fresh(page); });

test("The workshop exposes book and selected-page tools, with recognition status in the list", async ({ page }) => {
  await seedBooks(page, [{ id: "tools", title: "En værkstedsbog", texts: ["Første originale side.", "Anden originale side."] }]);
  await page.locator(".book").click();
  await openWorkshop(page);
  await expect(page.locator("#reader")).toContainText("Første originale side.");
  await expect(page.locator("#bookMenuBtn")).toBeVisible();
  await expect(page.locator(".thumb .recognition")).toHaveText(["Klar", "Klar"]);
  await page.locator(".thumb > button").nth(1).click();
  await expect(page.locator("#text")).toHaveValue("Anden originale side.");
  await pageAction(page, "pageEarlierBtn", 1);
  await expect(page.locator("#count")).toHaveText("1 / 2");
  await checkText(page);
  await page.fill("#text", "En rettet original side.");
  await page.click("#readBookBtn");
  await expect(page.locator("#reader")).toContainText("En rettet original side.");
  await expect(page.locator("#bookMenuBtn")).toBeHidden();
});

// One "Book ⋯" menu instead of a wall of equally loud buttons (#206).
test("The book menu holds the book's actions, with Delete book last, apart and asking to tap again", async ({ page }) => {
  await seedBooks(page, [{ id: "menu", title: "En bog med menu", texts: ["Første side.", "Anden side."] }]);
  await page.locator(".book").click();
  await openWorkshop(page);
  const button = page.locator("#bookMenuBtn"), menu = page.locator("#bookMenu"), del = page.locator("#delBookBtn");
  await expect(button).toHaveAccessibleName("Bog");
  await expect(button).toHaveAttribute("aria-haspopup", "menu");
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(menu).toBeHidden();
  await button.click();
  await expect(menu).toBeVisible();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await expect(menu.getByRole("menuitem")).toHaveText([
    "Gem som e-bog", "Gem som PDF", "Genkend hele bogen igen", "Bogens indstillinger", "Læseindstillinger", "Gode råd til fælles læsning", "Slet bogen",
  ]);
  await expect(menu.locator('[role="separator"] + [role="menuitem"]'), "Delete book sits apart, after a separator").toHaveText("Slet bogen");
  for (const item of await menu.getByRole("menuitem").all()) expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  // The first tap only asks; the menu stays open for the second tap. Closing the menu takes the question back.
  await del.click();
  await expect(del).toHaveText("Tryk igen for at slette bogen");
  await expect(menu).toBeVisible();
  await page.mouse.click(5, 600);   // Outside the menu.
  await expect(menu).toBeHidden();
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await button.click();
  await expect(del).toHaveText("Slet bogen");
  // An action closes the menu; leaving what it opened returns to the menu button.
  await menu.getByRole("menuitem", { name: "Læseindstillinger" }).click();
  await expect(menu).toBeHidden();
  await expect(page.locator("#settings")).toHaveClass(/adult-setup/);
  await page.click("#setClose");
  await expect(button).toBeFocused();
  await button.click();
  await del.click(); await del.click();
  await expect(page.locator("#start")).toBeVisible();
  await expect(page.locator(".book")).toHaveCount(0);
});

test("Book settings open from the book menu in a dialog and return to the menu button", async ({ page }) => {
  await seedBooks(page, [{ id: "settings", title: "En bog med indstillinger", texts: ["Vi går i sko-le."] }]);
  await page.locator(".book").click();
  await openWorkshop(page);
  const dialog = page.locator("#bookSettings"), button = page.locator("#bookMenuBtn");
  await expect(dialog).toBeHidden();
  await expect(page.locator("#langSet"), "no book settings section on the workshop page").toBeHidden();
  await button.click();
  await page.getByRole("menuitem", { name: "Bogens indstillinger" }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAccessibleName("Bogens indstillinger");
  await expect(dialog.locator("#langSet button.on")).toHaveAttribute("data-v", "da");
  await dialog.locator('#hyphSet button[data-v="bog"]').click();
  await expect(dialog.locator('#hyphSet button[data-v="bog"]')).toHaveClass(/\bon\b/);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(button).toBeFocused();
  await button.click();
  await page.getByRole("menuitem", { name: "Bogens indstillinger" }).click();
  await dialog.getByRole("button", { name: "Luk" }).click();
  await expect(dialog).toBeHidden();
  await expect(button).toBeFocused();
});

test("\"Check text\" appears once, as the selected page's own action that opens the check view and leads back", async ({ page }) => {
  await seedBooks(page, [{ id: "check", title: "En bog at rette", texts: ["Første side.", "Anden side."] }]);
  await page.locator(".book").click();
  await openWorkshop(page);
  const action = page.getByText("Tjek teksten", { exact: true }).filter({ visible: true });
  await expect(action).toHaveCount(1);
  await expect(page.locator("#checkTextBtn")).toHaveText("Tjek teksten");
  expect((await page.locator("#checkTextBtn").boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await expect(page.locator("#text"), "the workshop opens with the finished page").toBeHidden();
  await page.locator("#checkTextBtn").click();
  await expect(page.locator("#text")).toHaveValue("Første side.");
  await expect(action, "while checking, the same button leads back").toHaveCount(0);
  await expect(page.locator("#checkTextBtn")).toHaveText("Tilbage til bogen");
  await page.locator("#checkTextBtn").click();
  await expect(page.locator("#text")).toBeHidden();
  await expect(action).toHaveCount(1);
  await page.locator(".thumb > button").nth(1).click();
  await expect(action, "on every page").toHaveCount(1);
  await page.locator("#checkTextBtn").click();
  await expect(page.locator("#text")).toHaveValue("Anden side.");
});

test("The book menu works with the keyboard: arrows move round, Escape returns to the menu button", async ({ page }) => {
  await seedBooks(page, [{ id: "keys", title: "En bog til tasterne", texts: ["Første side."] }]);
  await page.locator(".book").click();
  await openWorkshop(page);
  const button = page.locator("#bookMenuBtn"), menu = page.locator("#bookMenu");
  const first = page.locator("#exportBtn"), last = page.locator("#delBookBtn");
  await button.focus();
  await page.keyboard.press("ArrowDown");
  await expect(menu).toBeVisible();
  await expect(first).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(last).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(first).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator("#pdfBtn")).toBeFocused();
  await page.keyboard.press("ArrowRight");   // Moves nothing in the menu and turns no page.
  await expect(page.locator("#pdfBtn")).toBeFocused();
  await page.keyboard.press("End");
  await expect(last).toBeFocused();
  await page.keyboard.press("Home");
  await expect(first).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(button).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(first).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(menu).toBeHidden();
  await button.focus();
  await page.keyboard.press("ArrowUp");
  await expect(last).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(last).toHaveText("Tryk igen for at slette bogen");
  await expect(last).toBeFocused();
});

test.describe("Workshop recognition status", () => {
  test.use({ serviceWorkers: "block" });
  test("The list distinguishes ready, recognising and queued pages", async ({ page }) => {
    await page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body:
      "window.Tesseract = { createWorker: async () => { window.ocrWaiting = true; return new Promise(() => {}); } };",
    }));
    await seedBooks(page, [{ id: "status", title: "En bog undervejs", texts: ["En klar side.", "", ""], readyPages: 1 }]);
    await page.locator(".book").click();
    await page.waitForFunction(() => "ocrWaiting" in window);
    await openWorkshop(page);
    await expect(page.locator(".thumb .recognition")).toHaveText(["Klar", "Teksten genkendes …", "Venter på genkendelse …"]);
    await page.locator(".thumb > button").nth(1).click();
    await expect(page.locator("#edit")).toBeHidden();
    await page.locator(".thumb > button").first().click();
    await expect(page.locator("#text")).toHaveValue("En klar side.");
  });

  test("Recognition updates the list's status without redrawing the thumbnails, and reading draws no list", async ({ page }) => {
    // Every recognition attempt waits until the test lets it fail.
    await page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body:
      "window.recognitionGate = new Promise(r => { window.failRecognition = r; });" +
      "window.Tesseract = { createWorker: () => window.recognitionGate.then(() => { throw new Error('Recognition unavailable'); }) };",
    }));
    await seedBooks(page, [{ id: "redraw", title: "En bog undervejs", texts: ["En klar side.", "", ""], readyPages: 1 }]);
    await page.locator(".book").click();
    await page.waitForFunction(() => "failRecognition" in window);
    // Thumbnails can be large photos; reading never shows them, so it does not build them.
    await expect(page.locator("#thumbs .thumb")).toHaveCount(0);
    await openWorkshop(page);
    await expect(page.locator(".thumb .recognition")).toHaveText(["Klar", "Teksten genkendes …", "Venter på genkendelse …"]);
    await page.locator(".thumb > button").evaluateAll(buttons => { for (const b of buttons) (b as HTMLElement).dataset.drawn = "once"; });
    await page.evaluate(() => (window as unknown as { failRecognition: () => void }).failRecognition());
    await expect(page.locator(".thumb .recognition")).toHaveText(["Klar", "Genkendelsen mislykkedes.", "Genkendelsen mislykkedes."]);
    await expect(page.locator(".thumb > button").nth(2)).toHaveAccessibleName("Side 3, Genkendelsen mislykkedes.");
    await expect(page.locator('.thumb > button[data-drawn="once"]'), "same thumbnails, not redrawn").toHaveCount(3);
  });
});

test.describe("Workshop recognition recovery", () => {
  test.use({ serviceWorkers: "block" });
  test("A failed page still offers recognition retry and crop tools", async ({ page }) => {
    const { addPhotos } = await import("./helpers");
    await page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body:
      "window.Tesseract = { createWorker: async () => { throw new Error('Recognition unavailable'); } };",
    }));
    await page.reload();
    await addPhotos(page, ["side-da.jpg"]);
    await leaveNewPages(page);
    await expect(page.locator("#reader")).toContainText("Genkendelsen mislykkedes.");
    await expect(page.locator("#reocrBtn")).toBeEnabled({ timeout: 1500 });
    await expect(page.locator("#recropBtn")).toBeEnabled();
    await pageAction(page, "reocrBtn");
    await expect(page.locator("#reader")).toContainText("Genkendelsen mislykkedes.");
    await pageAction(page, "recropBtn");
    await expect(page.locator("#crop")).toBeVisible();
  });
});

/** All page records on the device, with what undo must keep. `deleted` is the undo mark of a deleted page. */
const pageRecords = (page: Page) => page.evaluate(async () => {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open("laesehjaelper", 1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
  });
  const tx = db.transaction("pages"), all = tx.objectStore("pages").getAll();
  await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); });
  db.close();
  return (all.result as Record<string, unknown>[]).map(r => ({
    id: r.id as string, text: r.text, manualEdits: r.manualEdits, status: r.status, corners: !!r.corners, paras: !!r.paras,
    photo: (r.photoBlob as Blob | null)?.size, input: (r.inputBlob as Blob | null)?.size, clean: !!r.cleanBlob, deleted: !!r.deleted, regions: r.ocrRegions,
    places: (r.paras as { place?: unknown }[] | null)?.map(pa => pa.place),
  })).sort((a, b) => a.id.localeCompare(b.id));
});

/** Move the undo deadline of stored deleted pages into the past, as if the app had been closed for a while. */
const letUndoTimeRunOut = (page: Page) => page.evaluate(async () => {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open("laesehjaelper", 1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
  });
  const tx = db.transaction("pages", "readwrite"), store = tx.objectStore("pages"), all = store.getAll();
  all.onsuccess = () => { for (const r of all.result) if (r.deleted) store.put({ ...r, deleted: { ...r.deleted, until: 1 } }); };
  await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); });
  db.close();
});

const undo = (page: Page, name = "Fortryd") => page.locator("#toast").getByRole("button", { name, exact: true });

// A slip costs one tap (#205): a deleted page can be brought back for a few seconds.
test("Undo brings a deleted page back at its place with its photo, text, manual edits and recognition state", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-overskrift.jpg"], [{ manualEdits: true, text: "Min egen rettelse." }]);
  await openWorkshop(page);
  const before = await pageRecords(page);
  await pageAction(page, "deletePageBtn", 0);
  await expect(page.locator("#thumbs .thumb")).toHaveCount(1);
  await expect(page.locator("#toast")).toContainText("Siden er slettet");
  await expect.poll(async () => (await storedPages(page)).map(p => p.id)).toEqual(["recognised-1"]);
  await undo(page).click();
  await expect(page.locator("#thumbs .thumb")).toHaveCount(2);
  await expect(undo(page)).toBeHidden();
  await expect(page.locator("#count")).toHaveText("1 / 2");   // The page that came back is selected.
  await expect.poll(async () => (await storedPages(page)).map(p => p.id)).toEqual(["recognised-0", "recognised-1"]);
  expect(await pageRecords(page)).toEqual(before);
  await page.reload();
  await expect(page.locator("#thumbs .thumb")).toHaveCount(2);
  await expect(page.locator("#thumbs .thumb img").first()).toBeVisible();
});

test.describe("Recognition and Undo", () => {
  test.use({ serviceWorkers: "block" });   // The fake text recognition must not come from the service worker's cache.

  test("A page deleted while it waits for recognition is recognised after Undo", async ({ page }) => {
    // Recognition of the first photo waits until the test lets it finish; the second photo waits its turn.
    await page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body: `
      let first = true;
      window.Tesseract = { createWorker: async () => ({
        setParameters: async () => {},
        recognize: async (image, options) => {
          if (first) { first = false; await new Promise(r => { window.finishRecognition = r; }); }
          return { data: { text: 'En prøveside', blocks: !options.rotateAuto ? [] : [{ paragraphs: [{ lines: [{ text: 'En prøveside',
            bbox: {x0:100,y0:100,x1:350,y1:130}, words: [
              {text:'En',confidence:97,bbox:{x0:100,y0:100,x1:130,y1:130}},
              {text:'prøveside',confidence:97,bbox:{x0:150,y0:100,x1:350,y1:130}}
            ] }] }] }] } };
        },
        terminate: async () => {},
      }) };
    ` }));
    await page.reload();
    await addPhotos(page, ["side-da.jpg", "side-overskrift.jpg"]);
    await leaveNewPages(page);
    await page.waitForFunction(() => "finishRecognition" in window);
    await openWorkshop(page);
    await pageAction(page, "deletePageBtn", 1);   // The second page, still waiting.
    await expect(page.locator("#thumbs .thumb")).toHaveCount(1);
    await page.evaluate(() => (window as unknown as { finishRecognition: () => void }).finishRecognition());
    await expect.poll(async () => (await storedPages(page)).map(p => p.status)).toEqual(["done"]);
    await undo(page).click();
    await expect(page.locator("#thumbs .thumb")).toHaveCount(2);
    await expect.poll(async () => (await storedPages(page)).map(p => p.status), { timeout: 20_000 }).toEqual(["done", "done"]);
  });
});

test("Undo still works after a reload within the undo time", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-overskrift.jpg"]);
  await openWorkshop(page);
  await pageAction(page, "deletePageBtn", 1);
  await expect(page.locator("#toast")).toContainText("Siden er slettet");
  await expect.poll(async () => (await storedPages(page)).map(p => p.id)).toEqual(["recognised-0"]);
  await page.reload();
  await expect(page.locator("#thumbs .thumb")).toHaveCount(1);
  await undo(page).click();
  await expect(page.locator("#thumbs .thumb")).toHaveCount(2);
  await expect.poll(async () => (await storedPages(page)).map(p => p.id)).toEqual(["recognised-0", "recognised-1"]);
  expect((await pageRecords(page)).map(r => r.deleted)).toEqual([false, false]);
});

test("After the undo time a deleted page is gone for good, also from the device", async ({ page }) => {
  await page.clock.install();
  await openRecognisedBook(page, ["side-da.jpg", "side-overskrift.jpg"]);
  await openWorkshop(page);
  await pageAction(page, "deletePageBtn", 0);
  await expect(undo(page)).toBeVisible();
  await page.clock.fastForward(11_000);
  await expect(undo(page)).toBeHidden();
  await expect.poll(async () => (await pageRecords(page)).map(r => r.id)).toEqual(["recognised-1"]);
  await page.reload();
  await expect(page.locator("#thumbs .thumb")).toHaveCount(1);
  await expect(undo(page)).toBeHidden();
});

test("A deletion whose undo time ran out while the app was closed is final when the book opens", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-overskrift.jpg"]);
  await openWorkshop(page);
  await pageAction(page, "deletePageBtn", 0);
  await expect.poll(async () => (await pageRecords(page)).map(r => r.deleted)).toEqual([true, false]);
  await letUndoTimeRunOut(page);
  await page.reload();
  await expect(page.locator("#thumbs .thumb")).toHaveCount(1);
  await expect(undo(page)).toBeHidden();
  await expect.poll(async () => (await pageRecords(page)).map(r => r.id)).toEqual(["recognised-1"]);
});

test("Only the latest deletion can be undone; deleting another page makes the earlier one final", async ({ page }) => {
  await seedBooks(page, [{ id: "three", title: "Tre sider", texts: ["Første side.", "Anden side.", "Tredje side."] }]);
  await page.locator(".book").click();
  await openWorkshop(page);
  await pageAction(page, "deletePageBtn", 0);
  await expect(page.locator("#thumbs .thumb")).toHaveCount(2);
  await pageAction(page, "deletePageBtn", 0);
  await expect(page.locator("#thumbs .thumb")).toHaveCount(1);
  await undo(page).click();
  await expect(page.locator("#thumbs .thumb")).toHaveCount(2);
  await expect.poll(async () => (await storedPages(page, "three")).map(p => p.id)).toEqual(["three-1", "three-2"]);
  await expect.poll(async () => (await pageRecords(page)).map(r => r.id)).toEqual(["three-1", "three-2"]);
});

/** Three text pages, open in the workshop. */
async function openThreePages(page: Page) {
  await seedBooks(page, [{ id: "three", title: "Tre sider", texts: ["Første side.", "Anden side.", "Tredje side."] }]);
  await page.locator(".book").click();
  await openWorkshop(page);
}
const pageIds = async (page: Page) => (await pageRecords(page)).map(r => r.id);
const listed = async (page: Page) => (await storedPages(page, "three")).map(p => p.id);
const all = ["three-0", "three-1", "three-2"];
/** The clock says the undo time is over, but its timer has not run yet, as after the tablet was asleep. */
const sleepThroughUndo = (page: Page) => page.evaluate(() => { const now = Date.now; Date.now = () => now() + 11_000; });
/** The middle of an element, also of one that takes no input now. */
const middle = async (page: Page, selector: string): Promise<[number, number]> => { const box = (await page.locator(selector).boundingBox())!; return [box.x + box.width / 2, box.y + box.height / 2]; };
const asksBeforeLeaving = (page: Page) => page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })));

test("Undo is not accepted after its time, even if the timer is late", async ({ page }) => {
  await openThreePages(page);
  await pageAction(page, "deletePageBtn", 0);
  await expect.poll(async () => (await pageRecords(page)).map(r => r.deleted)).toEqual([true, false, false]);
  await sleepThroughUndo(page);
  await undo(page).click();
  await expect(undo(page)).toBeHidden();
  await expect(page.locator("#thumbs .thumb")).toHaveCount(2);
  await expect.poll(() => pageIds(page), "gone for good").toEqual(["three-1", "three-2"]);
});

test("Undo stays in reach when the device refuses to store the deletion, and the warning stands beside it", async ({ page }) => {
  await openThreePages(page);
  await page.click("#pageMenuBtn");
  await failWrites(page, "all");   // Only now: the warning comes once, and choosing a page is stored as well.
  const refused = page.waitForEvent("console", m => m.text().includes("The device is full."));
  await page.click("#deletePageBtn");
  await expect(page.locator("#thumbs .thumb")).toHaveCount(2);
  await refused;
  await expect(notices(page)).toHaveText(noStorage);
  await expect(page.locator("#toast")).toContainText("Siden er slettet");
  await undo(page).click();
  await expect(page.locator("#thumbs .thumb")).toHaveCount(3);
  // The Undo could not be saved either. Opened again, the book shows the page once, and offers no Undo.
  await goShelf(page);
  await page.locator(".book").click(); await openWorkshop(page);
  await expect(page.locator("#thumbs .thumb")).toHaveCount(3);
  await expect(undo(page)).toBeHidden();
  await storageWorks(page);
  await page.fill("#bookTitle", "Ny titel");
  await expect.poll(() => asksBeforeLeaving(page)).toBe(false);
  expect([await listed(page), (await pageRecords(page)).map(r => r.deleted)]).toEqual([all, [false, false, false]]);
});

test("The storage warning stays beside a failed check, in another book and over a photo, and is told once", async ({ page }) => {
  await seedBooks(page, [{ id: "three", title: "Tre sider", texts: ["Første side.", "Anden side.", "Tredje side."] }, { id: "other", title: "Anden bog", texts: ["En anden bog."] }]);
  await page.locator(".book").filter({ hasText: "Tre sider" }).click(); await checkText(page);
  await page.click("#pageMenuBtn");
  await failWrites(page, "all");
  await page.clock.install();   // Its ten seconds pass only as told below.
  await page.click("#deletePageBtn");
  await expect(notices(page)).toHaveText(noStorage);
  await page.clock.fastForward(1_000);   // The button takes no second tap at once.
  await page.click("#checkNext");
  await expect(page.locator("#toast")).toContainText("Siden er slettet");
  await undo(page).click();
  await expect(page.locator("#toast")).toHaveText(/kunne ikke gemmes som tjekket/);
  await expect(notices(page)).toHaveText(noStorage);
  await storageWorks(page);
  await goShelf(page);
  await page.locator(".book").filter({ hasText: "Anden bog" }).click(); await openWorkshop(page);
  await expect(notices(page), "still there in the other book").toHaveText(noStorage);
  await chooseAddedPages(page, ["side-da.jpg"]);
  await expect(page.locator("#crop")).toBeVisible();
  await page.addStyleTag({ content: "#notices * { pointer-events: auto !important; }" });   // So that it counts in the next line.
  expect(await notices(page).locator("p").evaluate(p => { const b = p.getBoundingClientRect(); return document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2) === p; }), "not behind the photo").toBe(true);
  await page.click("#cropCancel");
  await page.clock.fastForward(11_000);
  await expect(notices(page)).toBeEmpty();
  await failWrites(page, "all");
  const refused = page.waitForEvent("console", m => m.text().includes("The device is full."));
  await page.fill("#bookTitle", "Ny titel"); await page.clock.fastForward(1_000); await refused;
  await expect(notices(page)).toBeEmpty();
});

test("A storage warning that comes while a dialog is open is told once after it", async ({ page }) => {
  await openThreePages(page);
  await toggleReadingSetup(page); await page.click('#practiceSet button[data-v="an"]'); await toggleReadingSetup(page);
  await failWrites(page, "all");
  const release = await holdStorage(page);
  await pageAction(page, "deletePageBtn", 0);   // The page chosen and the deletion: refused one after the other.
  await page.click("#readBookBtn"); await page.click("#practiceOpen");
  await page.clock.install();
  let refusals = 0;
  page.on("console", m => { if (m.text().includes("The device is full.")) refusals++; });
  await release();
  await expect.poll(() => refusals).toBeGreaterThan(1);
  await page.clock.fastForward(11_000);
  await expect(notices(page), "nothing behind the dialog, where it is not read out").toBeEmpty();
  await page.click("#practiceClose");
  await page.clock.fastForward(9_000);
  await expect(notices(page).locator("p")).toHaveText([noStorage]);
  await page.clock.fastForward(1_500);
  await expect(notices(page)).toBeEmpty();
});

/** Practice words kept for the book of three pages. */
const practiceWords = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem("laesehjaelper-word-practice") ?? "[]") as { word: string }[]).map(w => w.word));
/** The messages beside Undo: what becomes of deleting a book, and that the device stores nothing; announced to screen readers. */
const notices = (page: Page) => page.locator("#notices[role=status]");
const noStorage = "Bøgerne kan ikke gemmes i denne browser.";
const deleteBook = async (page: Page) => { await bookAction(page, "delBookBtn"); await page.click("#delBookBtn"); };

test("A book that could not be deleted stays open with all its pages and practice words, and Undo still works", async ({ page }) => {
  await page.evaluate(() => localStorage.setItem("laesehjaelper-word-practice", JSON.stringify([
    { readerId: "r", bookId: "three", pageId: "three-1", lang: "da", word: "Anden", source: "Anden side.", start: 0, familiar: false },
  ])));
  await openThreePages(page);
  await pageAction(page, "deletePageBtn", 0);
  await expect.poll(() => listed(page)).toEqual(["three-1", "three-2"]);
  await failWrites(page, "books", ["delete"]);   // The last step.
  await deleteBook(page);
  await expect(notices(page)).toHaveText("„Tre sider“ kunne ikke slettes. Bogen er her stadig.");
  await expect(page.locator("#bookMenuBtn"), "the keyboard goes on where it was").toBeFocused();
  await expect(page.locator("#thumbs .thumb")).toHaveCount(2);
  expect([await pageIds(page), await practiceWords(page)]).toEqual([all, ["Anden"]]);
  await expect(page.locator("#toast"), "Undo stays in reach").toContainText("Siden er slettet");
  const [notice, toast] = [(await notices(page).boundingBox())!, (await page.locator("#toast").boundingBox())!];
  expect(notice.y, "the message is beside it").toBeGreaterThanOrEqual(toast.y + toast.height);
  await undo(page).click();
  await expect(page.locator("#thumbs .thumb")).toHaveCount(3);
  await page.fill("#bookTitle", "Ny titel");
  await expect.poll(() => asksBeforeLeaving(page)).toBe(false);
  await page.reload();
  await expect(page.locator("#bookTitle")).toHaveValue("Ny titel");
  await expect(page.locator("#thumbs .thumb")).toHaveCount(3);
  await deleteBook(page);
  await expect(page.locator("#start")).toBeVisible();
  await expect(page.locator(".book")).toHaveCount(0);
  expect([await pageIds(page), await practiceWords(page)]).toEqual([[], []]);
});

for (const fails of [false, true]) {
  test(`While a book is being deleted it takes no changes and is not opened again; ${fails ? "if that fails, it is all there" : "then it is gone, and the adult stays where they are"}`, async ({ page }) => {
    await seedBooks(page, [{ id: "three", title: "Tre sider", texts: ["Første side.", "Anden side.", "Tredje side."] }, { id: "other", title: "Anden bog", texts: ["En anden bog."] }]);
    const book = (title: string) => page.locator(".book").filter({ hasText: title });
    await book("Tre sider").click(); await checkText(page);
    if (fails) await failWrites(page, "books", ["delete"]);
    const release = await holdStorage(page);
    await page.locator(".thumb > button").first().click();   // Storing the place takes its time, and the deletion comes after it.
    await page.fill("#bookTitle", "Ny titel");   // Still waiting to be saved.
    await deleteBook(page);
    await expect(notices(page)).toHaveText("Sletter „Ny titel“ …");
    await expect(page.locator("#readBookBtn"), "the keyboard goes to the way out").toBeFocused();
    for (const field of ["#text", "#bookTitle"]) {
      const before = await page.locator(field).inputValue();
      await page.mouse.click(...await middle(page, field)); await page.keyboard.type("X");
      expect(await page.locator(field).inputValue(), field).toBe(before);
    }
    await page.locator("#readBookBtn").press("Enter");
    await expect(page.locator("#reader"), "the book can still be read").toContainText("Første side.");
    await page.click("#next");
    await expect(page.locator("#reader")).toContainText("Anden side.");
    await page.click("#homeBtn");
    await expect(page.locator("#start")).toBeVisible();
    // The shelf itself waits for the held storage, so the book is opened by its link.
    await page.evaluate(() => { location.hash = "#edit/three/three-0"; });
    await expect(page, "answered with the shelf").not.toHaveURL(/three/);
    await expect(page.locator("#thumbs")).toBeHidden();
    await release();
    if (fails) {
      await expect(notices(page), "told on the shelf as well").toHaveText("„Ny titel“ kunne ikke slettes. Bogen er her stadig.");
      await expect(book("Ny titel"), "the title was saved first").toBeVisible();
      await book("Ny titel").click(); await openWorkshop(page);
      await expect(page.locator("#thumbs .thumb")).toHaveCount(3);
      await page.fill("#bookTitle", "Nyeste titel");
      await expect(page.locator("#bookTitle")).toHaveValue("Nyeste titel");
    } else {
      await expect(page.locator(".book")).toHaveCount(1);
      await expect(page.locator("#start")).toBeVisible();
      await expect(notices(page)).toBeEmpty();
      expect(await pageIds(page)).toEqual(["other-0"]);
    }
  });
}

/** The next picture loads only when told to, as a large one does on a slow tablet. */
const holdPicture = (page: Page) => page.evaluate(() => {
  const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src")!;
  Object.defineProperty(HTMLImageElement.prototype, "src", { ...src, set(this: HTMLImageElement, value: string) {
    Object.defineProperty(HTMLImageElement.prototype, "src", src);
    Object.assign(window, { pictureLoads: () => new Promise<void>(done => {
      for (const end of ["load", "error"]) this.addEventListener(end, () => setTimeout(done, 100));
      this.src = value;
    }) });
  } });
});
const pictureLoads = (page: Page) => page.evaluate(() => (window as unknown as { pictureLoads: () => Promise<void> }).pictureLoads());
/** Deleting a book is taken back by the device at the very end, after every single step has succeeded. */
const abortDeletion = (page: Page) => page.evaluate(() => {
  const remove = IDBObjectStore.prototype.delete;
  IDBObjectStore.prototype.delete = function (key) {
    const request = remove.call(this, key);
    if (this.name === "books") request.addEventListener("success", () => this.transaction.abort());
    return request;
  };
});

for (const chosen of ["before", "after"] as const) {
  test(`A photo chosen ${chosen} the deletion of its book was confirmed changes nothing in a book that has to stay`, async ({ page }) => {
    await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"]);
    await openWorkshop(page);
    const before = await pageRecords(page);
    await pageAction(page, "replacePhotoBtn", 1);
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click("#choosePagePhotoBtn")]);
    const choose = () => chooser.setFiles(fixture("side-overskrift.jpg"));
    if (chosen === "before") {
      await holdPicture(page); await choose();
      await page.waitForFunction(() => "pictureLoads" in window);
    }
    await abortDeletion(page);
    const release = await holdStorage(page);
    await page.locator(".thumb > button").first().click();   // Its place is stored first, so the deletion waits.
    await deleteBook(page);
    await expect(notices(page)).toHaveText("Sletter „Prøvebog“ …");
    if (chosen === "before") await pictureLoads(page);
    else { await choose(); await page.waitForTimeout(500); }
    await expect(page.locator("#crop")).toBeHidden();
    await release();
    await expect(notices(page)).toHaveText("„Prøvebog“ kunne ikke slettes. Bogen er her stadig.");
    await expect(page.locator("#crop")).toBeHidden();
    await expect(page.locator(".thumb .recognition")).toHaveText(["Klar", "Klar"]);
    expect(await pageRecords(page)).toEqual(before);
  });
}

test("The editor for areas to leave out does not open over a book being deleted, however late its picture is", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"]);
  await checkText(page);
  const before = await pageRecords(page);
  await page.click("#pageMenuBtn"); await holdPicture(page); await page.click("#ocrRegionsBtn");
  await page.waitForFunction(() => "pictureLoads" in window);
  await abortDeletion(page);
  const release = await holdStorage(page);
  await page.locator(".thumb > button").first().click();   // Its place is stored first, so the deletion waits.
  await deleteBook(page);
  await expect(notices(page)).toHaveText("Sletter „Prøvebog“ …");
  await pictureLoads(page);
  await expect(page.locator("#ocrRegionsEditor")).toBeHidden();
  await release();
  await expect(notices(page)).toHaveText("„Prøvebog“ kunne ikke slettes. Bogen er her stadig.");
  await expect(page.locator("#ocrRegionsEditor")).toBeHidden();
  await expect(page.locator(".thumb .recognition")).toHaveText(["Klar", "Klar"]);
  expect(await pageRecords(page)).toEqual(before);
  await pageAction(page, "ocrRegionsBtn");
  await expect(page.locator("#ocrRegionsEditor"), "the book that stayed can be changed again").toBeVisible();
});

test("A text box let go after the deletion of its book was confirmed goes back to its place", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg"]);
  await pageAction(page, "moveBtn");
  const before = await pageRecords(page), box = page.locator("#reader .tbox").first(), at = await box.boundingBox();
  await abortDeletion(page);
  const release = await holdStorage(page);
  await page.locator(".thumb > button").first().click();   // Its place is stored first, so the deletion waits.
  // One hand holds the box while the other one deletes the book.
  await page.mouse.move(...await middle(page, '#reader .tbox[data-i="0"]')); await page.mouse.down();
  await page.mouse.move(300, 500, { steps: 3 });
  await expect(page.locator("#reader .dragging")).toHaveCount(1);
  await page.locator("#bookMenuBtn").press("Enter");
  await page.locator("#delBookBtn").press("Enter"); await page.locator("#delBookBtn").press("Enter");
  await expect(notices(page)).toHaveText("Sletter „Prøvebog“ …");
  await page.mouse.move(320, 520); await page.mouse.up();
  await expect(page.locator("#reader .dragging")).toHaveCount(0);
  await release();
  await expect(notices(page)).toHaveText("„Prøvebog“ kunne ikke slettes. Bogen er her stadig.");
  expect(await pageRecords(page)).toEqual(before);
  expect(await box.boundingBox()).toEqual(at);
});

test("A deletion that fails leaves the keyboard alone in another book", async ({ page }) => {
  await seedBooks(page, [{ id: "three", title: "Tre sider", texts: ["Første side.", "Anden side."] }, { id: "other", title: "Anden bog", texts: ["En anden bog."] }]);
  await page.locator(".book").filter({ hasText: "Tre sider" }).click(); await openWorkshop(page);
  await failWrites(page, "books", ["delete"]);
  // The answer to the deletion is late, while the device itself is free for the other book.
  await page.evaluate(() => Object.defineProperty(IDBTransaction.prototype, "onabort", { set(this: IDBTransaction, tell: () => void) {
    this.addEventListener("abort", () => Object.assign(window, { answer: tell }));
  } }));
  await deleteBook(page);
  await page.click("#readBookBtn"); await page.click("#homeBtn");
  await page.locator(".book").filter({ hasText: "Anden bog" }).click(); await openWorkshop(page);
  await page.locator("#readBookBtn").focus();
  await page.waitForFunction(() => "answer" in window);
  await page.evaluate(() => (window as unknown as { answer: () => void }).answer());
  await expect(notices(page)).toHaveText("„Tre sider“ kunne ikke slettes. Bogen er her stadig.");
  await expect(page.locator("#readBookBtn")).toBeFocused();
});

test("Every failed deletion of a book is told, also after a storage warning, in the interface language", async ({ page }) => {
  await openThreePages(page);
  await page.click("#pageMenuBtn"); await page.keyboard.press("Escape");
  await failWrites(page, "all", ["put", "delete"]);
  await page.clock.install(); await page.clock.pauseAt(new Date(Date.now() + 60_000));   // The messages stay as long as it takes.
  await page.fill("#bookTitle", ""); await page.clock.fastForward(1_000);
  await expect(notices(page)).toHaveText(noStorage);
  for (const [lang, message] of [
    ["da", "„Bog uden titel“ kunne ikke slettes. Bogen er her stadig."],
    ["en", "“Untitled book” could not be deleted. The book is still here."],
    ["de", "„Buch ohne Titel“ konnte nicht gelöscht werden. Das Buch ist noch da."],
  ] as const) {
    await setUiLanguage(page, lang);
    await deleteBook(page);
    await expect(notices(page).locator("p"), "one message about this book, below the warning").toHaveText([noStorage, message]);
    await expect(page.locator("#thumbs .thumb")).toHaveCount(3);
    // The same message once more is a new one, so that screen readers read it again.
    const first = await notices(page).locator("p").last().elementHandle();
    await deleteBook(page);
    await expect.poll(() => first!.evaluate(p => p.isConnected)).toBe(false);
    await expect(notices(page).locator("p")).toHaveText([noStorage, message]);
  }
  await page.clock.fastForward(11_000);
  await expect(notices(page), "they go by themselves").toBeEmpty();
});

test.describe("A deletion that takes a while", () => {
  test.use({ serviceWorkers: "block" });
  test("Another book can be read and changed meanwhile, and stays open", async ({ page }) => {
    await page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body:
      "window.Tesseract = { createWorker: async () => new Promise(() => {}) };",
    }));
    await page.reload();
    await seedBooks(page, [{ id: "three", title: "Tre sider", texts: ["Første side.", "Anden side."] }, { id: "other", title: "Anden bog", texts: ["En anden bog.", "Slut."] }]);
    await page.locator(".book").filter({ hasText: "Tre sider" }).click(); await openWorkshop(page);
    // The deletion waits for the new photo, which is still being made ready. The device itself is free.
    await chooseAddedPages(page, ["side-da.jpg"]);
    await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
    await holdEncoding(page);
    await page.click("#cropWhole");
    await leaveNewPages(page);
    await deleteBook(page);
    await page.click("#readBookBtn"); await page.click("#homeBtn");
    await page.locator(".book").filter({ hasText: "Anden bog" }).click(); await openWorkshop(page);
    await page.fill("#bookTitle", "Ny titel");
    await expect.poll(() => asksBeforeLeaving(page)).toBe(true);
    await expect.poll(() => page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>(resolve => { const r = indexedDB.open("laesehjaelper", 1); r.onsuccess = () => resolve(r.result); });
      const r = db.transaction("books").objectStore("books").getAll();
      await new Promise(resolve => { r.onsuccess = resolve; }); db.close();
      return (r.result as { title: string }[]).map(b => b.title);
    })).toEqual(["Ny titel", "Tre sider"]);
    await expect(notices(page), "all this while the other one still waits").toHaveText("Sletter „Tre sider“ …");
    await encodingGoesOn(page);
    await expect(notices(page), "the deletion is through").toBeEmpty();
    await expect(page.locator("#bookTitle")).toHaveValue("Ny titel");
    await expect.poll(() => pageIds(page)).toEqual(["other-0", "other-1"]);
    await goShelf(page);
    await expect(page.locator(".book b")).toHaveText(["Ny titel"]);
  });
});

test("A deletion that fails while a dialog is open is told after it, for as long as any other", async ({ page }) => {
  await openThreePages(page);
  await toggleReadingSetup(page); await page.click('#practiceSet button[data-v="an"]'); await toggleReadingSetup(page);
  await failWrites(page, "books", ["delete"]);
  const release = await holdStorage(page);
  await page.locator(".thumb > button").first().click();   // Its place is stored first, so the deletion waits.
  await deleteBook(page);
  await page.click("#readBookBtn"); await page.click("#practiceOpen");
  await page.clock.install();
  const refused = page.waitForEvent("console", m => m.text().includes("The device is full."));
  await release(); await refused;
  await page.clock.fastForward(11_000);
  await expect(notices(page), "nothing behind the dialog, where it is not read out").toBeEmpty();
  await page.click("#practiceClose");
  await page.clock.fastForward(9_000);
  await expect(notices(page)).toHaveText("„Tre sider“ kunne ikke slettes. Bogen er her stadig.");
  await page.clock.fastForward(1_500);
  await expect(notices(page)).toBeEmpty();
});

test("The only page cannot be deleted; deleting the book still asks to tap again", async ({ page }) => {
  await seedBooks(page, [{ id: "one", title: "Én side", texts: ["Den eneste side."] }]);
  await page.locator(".book").click();
  await openWorkshop(page);
  await page.click("#pageMenuBtn");
  const x = page.locator("#deletePageBtn");
  await expect(x).toBeDisabled();
  await expect(x).toHaveAttribute("title", /Slet bogen i stedet/);
  await bookAction(page, "delBookBtn");
  await expect(page.locator("#delBookBtn")).toHaveText("Tryk igen for at slette bogen");
  await expect(page.locator("#thumbs .thumb")).toHaveCount(1);
  await bookAction(page, "delBookBtn");
  await expect(page.locator("#start")).toBeVisible();
});

test("The undo message is in the interface language", async ({ page }) => {
  await seedBooks(page, [{ id: "words", title: "Sider", texts: ["En.", "To.", "Tre.", "Fire."] }]);
  await page.locator(".book").click();
  await openWorkshop(page);
  for (const [lang, message, action] of [["de", "Seite gelöscht", "Rückgängig"], ["en", "Page deleted", "Undo"], ["da", "Siden er slettet", "Fortryd"]]) {
    await setUiLanguage(page, lang);
    await pageAction(page, "deletePageBtn", 0);
    await expect(page.locator("#toast")).toContainText(message);
    await expect(undo(page, action)).toBeVisible();
  }
});

test("The selected page has one Check text action and one page menu, with no thumbnail tools", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-overskrift.jpg"]);
  await openWorkshop(page);
  const button = page.locator("#pageMenuBtn"), menu = page.locator("#pageMenu");
  await expect(page.locator("#checkTextBtn")).toHaveAccessibleName("Tjek teksten");
  await expect(page.locator("#replacePhotoHint")).toBeHidden();
  await expect(page.locator(".thumb .ctl")).toHaveCount(0);
  await expect(page.locator(".thumb .page-number")).toHaveText(["Side 1", "Side 2"]);
  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await expect(menu.getByRole("menuitem")).toHaveCount(12);
  await expect(menu.getByRole("menuitem").last()).toHaveText("Slet side");
  await expect(page.locator("#pageEarlierBtn")).toBeDisabled();
  await expect(page.locator("#pageLaterBtn")).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(button).toBeFocused();
  await page.click("#checkTextBtn");
  await expect(page.locator("#text")).toBeVisible();
  await page.click("#checkTextBtn");
  await expect(page.locator("#text")).toBeHidden();
});

test("The page menu supports keyboard navigation, skips unavailable actions and closes when the page changes", async ({ page }) => {
  await seedBooks(page, [{ id: "page-keys", title: "Original pages", texts: ["Første side.", "Anden side."] }]);
  await page.locator(".book").click(); await openWorkshop(page);
  const button = page.locator("#pageMenuBtn");
  await button.focus(); await page.keyboard.press("ArrowDown");
  await expect(page.locator("#phraseEdit")).toBeFocused();   // No photo or text-box tools for a text-only page.
  await page.keyboard.press("ArrowUp");
  await expect(page.locator("#deletePageBtn")).toBeFocused();
  await page.keyboard.press("Home");
  await expect(page.locator("#phraseEdit")).toBeFocused();
  await page.keyboard.press("End");
  await expect(page.locator("#deletePageBtn")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#count")).toHaveText("1 / 2");
  await page.keyboard.press("Tab");
  await expect(page.locator("#pageMenu")).toBeHidden();
  await button.click();
  await page.locator(".thumb > button").nth(1).click();
  await expect(page.locator("#pageMenu")).toBeHidden();
  await button.click();
  await expect(page.locator("#pageLaterBtn")).toBeDisabled();
  await page.mouse.click(5, 600);
  await expect(page.locator("#pageMenu")).toBeHidden();
});

test("The sample's page menu skips photo actions that cannot change a saved book", async ({ page }) => {
  await page.click("#demoBtn"); await openWorkshop(page);
  const button = page.locator("#pageMenuBtn");
  await button.focus(); await page.keyboard.press("ArrowUp");
  await expect(page.locator("#phraseEdit")).toBeFocused({ timeout: 1500 });
  await expect(page.locator("#pagePhotoTools")).toBeHidden();
});
