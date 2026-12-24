import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { pageAction, addPhotos, bookAction, fresh, openRecognisedBook, openWorkshop, seedBooks, setUiLanguage, storedPages, checkText, leaveNewPages } from "./helpers";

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
    photo: !!r.photoBlob, input: !!r.inputBlob, clean: !!r.cleanBlob, deleted: !!r.deleted,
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
        recognize: async () => {
          if (first) { first = false; await new Promise(r => { window.finishRecognition = r; }); }
          return { data: { text: 'En prøveside', blocks: [{ paragraphs: [{ lines: [{ text: 'En prøveside',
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
