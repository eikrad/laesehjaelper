import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { allSaved, asksBeforeLeaving, bookAction, checkText, encodingGoesOn, failWrites, fixture, fresh, goShelf, holdEncoding, holdLayout, holdStorage, openBookOptions, openRecognisedBook, openReadingSetup, openWorkshop, otherTab, pageAction, pageErrors, readBook, seedBooks, storageWorks, storedRows, waitForText, watchAttempts, watchRead } from "./helpers";

// The same book open in two tabs (#285): the first tab that saves a change wins, the other one stops, stores
// nothing over it and shows what was typed. `page` is always the tab that comes too late.
test.use({ serviceWorkers: "block", outdated: true });
test.beforeEach(async ({ page }) => { await fresh(page); });

const notice = (page: Page) => page.locator("#outdated");
const refused = (page: Page) => page.locator("#outdatedTexts textarea");
const loadNewest = (page: Page) => page.getByRole("button", { name: "Hent den nyeste udgave" }).click();
const textOf = async (page: Page, id: string) => (await storedRows(page)).rows[id]?.text;
/** Everything adults have made of the book. Where it opens is not part of it: turning a page counts in any tab. */
async function contentOf(page: Page) {
  const { book, rows } = await storedRows(page);
  return { rows, book: book && { ...book, lastPage: undefined, placeMark: undefined, updated: undefined } };
}
const step = (page: Page, n: number) => page.locator(".thumb").nth(n - 1).locator("> button").first();   // An unsaved page has a second one.
const photo = "side-da.jpg";
const [first, second, third] = ["recognised-0", "recognised-1", "recognised-2"];
/** Recognition starts and never finishes. */
async function withoutRecognition(page: Page) {
  await page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body: "window.Tesseract = { createWorker: async () => new Promise(() => {}) };" }));
}
/** Recognition waits until `finishRecognition()`, then reads this text. */
async function heldRecognition(page: Page) {
  await page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body: `
    const held = new Promise(resolve => { window.releaseRecognition = resolve; });
    window.Tesseract = { createWorker: async () => ({ setParameters: async () => {}, recognize: async () => {
      window.recognising = true;
      return { data: { text: await held, blocks: null } };
    } }) };
  ` }));
}
const recognising = (page: Page) => page.waitForFunction(() => "recognising" in window);
const finishRecognition = (page: Page, text: string) => page.evaluate(text => (window as unknown as { releaseRecognition: (text: string) => void }).releaseRecognition(text), text);
/** Turn the crop screen's photo into the page without straightening it. */
async function acceptCrop(page: Page) {
  await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
  await page.click("#cropWhole");
}
/** Change the title in this tab, and wait until it is stored. */
async function rename(page: Page, title = "Fra den anden fane") {
  await openWorkshop(page); await page.fill("#bookTitle", title);
  await expect.poll(async () => (await storedRows(page)).book?.title).toBe(title);
  await allSaved(page);
}
async function correct(page: Page, text: string, n = 1) {
  await checkText(page); await step(page, n).click(); await page.fill("#text", text);
  await expect.poll(async () => Object.values((await storedRows(page)).rows).map(r => r.text)).toContain(text);
  await allSaved(page);
}
/** A book of three pages, open in the workshop of both tabs. */
async function twoTabs(page: Page, pages = 3, changes: Record<string, unknown>[] = []) {
  await openRecognisedBook(page, Array.from({ length: pages }, () => photo), changes);
  await openWorkshop(page);
  const other = await otherTab(page);
  await openWorkshop(other);
  return other;
}
async function deleteBook(page: Page) {
  await bookAction(page, "delBookBtn"); await page.click("#delBookBtn");
  await expect(page.locator("#start")).toBeVisible();
}

test("Text typed in an outdated tab does not replace the correction from the other tab, and can be copied", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openRecognisedBook(page, [photo, photo]);
  await checkText(page);
  const other = await otherTab(page);
  await checkText(other);
  await other.fill("#text", "Rettet i den anden fane.");
  await expect.poll(() => textOf(page, first)).toBe("Rettet i den anden fane.");
  const attempt = await watchAttempts(page), typed = "Skrevet <b>her</b>.\n\nAndet afsnit.";
  await page.fill("#text", typed);
  await attempt();
  expect(await textOf(page, first), "the first tab to save wins").toBe("Rettet i den anden fane.");

  await expect(page.locator("#outdatedTitle")).toHaveText("Bogen er blevet ændret i en anden fane");
  await expect(page.locator("#outdatedTitle"), "whoever cannot see the notice hears it").toBeFocused();
  await expect(page.locator("#app")).toBeHidden();
  await expect(page.getByLabel("Sidens tekst, side 1")).toHaveValue(typed);
  await page.getByRole("button", { name: "Kopiér teksten" }).click();
  await expect(notice(page).getByText("Teksten er kopieret")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(typed);

  await loadNewest(page);
  await expect(notice(page)).toBeHidden();
  await expect(refused(page)).toHaveCount(0);
  await checkText(page);
  await expect(page.locator("#text")).toHaveValue("Rettet i den anden fane.");
  await page.fill("#text", "Rettet igen her.");   // The newest version can be changed.
  await expect.poll(() => textOf(page, first)).toBe("Rettet igen her.");
});

test("A page brought back and corrected in the other tab survives the end of the Undo time here", async ({ page }) => {
  await openRecognisedBook(page, [photo, photo]);
  await pageAction(page, "deletePageBtn", 0);
  await allSaved(page);
  const other = await otherTab(page);
  await openWorkshop(other);
  await other.click("#toastAction");
  await expect(step(other, 2)).toBeVisible();
  await correct(other, "Rettet efter fortryd.");
  const attempt = await watchAttempts(page);
  await expect(page.locator("#toastAction"), "the time to undo is over").toBeHidden({ timeout: 15_000 });
  await attempt();
  const { book, rows } = await storedRows(page);
  expect(book!.pageIds).toEqual([first, second]);
  expect(rows[first]).toMatchObject({ text: "Rettet efter fortryd." });
  expect(rows[first].deleted).toBeUndefined();
});

/**
 * Tools that ask when they are opened whether the tab is outdated (outdated-early.spec.ts): they are open already when
 * the other tab changes the book.
 */
const TOOLS: Record<string, (page: Page) => Promise<unknown>> = {
  "Phrase marks": page => pageAction(page, "phraseEdit"),
  "A new crop": page => pageAction(page, "recropBtn"),
  "A new photo": async page => {
    await page.click("#thumbs .add");
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click("#choosePagePhotoBtn")]);
    await chooser.setFiles(fixture(photo)); await expect(page.locator("#crop")).toBeVisible();
  },
};
/** Each kind of change an adult can make, up to the moment the app tries to store it. */
const WRITERS: Record<string, (page: Page) => Promise<unknown>> = {
  "A title": page => page.fill("#bookTitle", "Skrevet her"),
  "A new page order": page => pageAction(page, "pageLaterBtn", 0),
  "A new book language": async page => { await openBookOptions(page); await page.click('#langSet [data-v="de"]'); },
  "The hyphen setting": async page => { await openBookOptions(page); await page.click('#hyphSet [data-v="bog"]'); },
  "A moved text box": async page => {
    await pageAction(page, "moveBtn");
    const box = (await page.locator("#reader .tbox").first().boundingBox())!;
    await page.mouse.move(box.x + 20, box.y + 10); await page.mouse.down(); await page.mouse.move(box.x + 60, box.y + 40, { steps: 3 }); await page.mouse.up();
  },
  "Phrase marks": async page => { await page.locator("#phraseEditor button[data-after]").first().click(); await page.click("#phraseSave"); },
  "Recognising a page again": page => pageAction(page, "reocrBtn"),
  "A check": async page => { await checkText(page); await page.waitForTimeout(600); await page.click("#checkNext"); },   // Earlier taps do not count (#208).
  "Deleting a page": page => pageAction(page, "deletePageBtn", 0),
  "A new crop": acceptCrop,
  "A new photo": acceptCrop,
};
for (const [what, change] of Object.entries(WRITERS)) {
  test(`${what} in an outdated tab changes nothing on the device`, async ({ page }) => {
    await withoutRecognition(page);
    const other = await twoTabs(page);
    await TOOLS[what]?.(page);
    await correct(other, "Rettet i den anden fane.", 3);
    const newest = await contentOf(page);
    await change(page);
    await expect(page.locator("#outdatedTitle")).toBeFocused();
    expect(await contentOf(page)).toEqual(newest);
    await expect(page.locator("dialog[open], #crop:not([hidden]), .settings.open, .entry-menu:not([hidden])"), "nothing of the book stays open").toHaveCount(0);
    await loadNewest(page);
    await expect(step(page, 3)).toBeVisible();
    await allSaved(page);
    expect((await storedRows(page)).rows[third].text).toBe("Rettet i den anden fane.");
  });
}

test("A question in an outdated tab changes nothing on the device", async ({ page }) => {
  await openRecognisedBook(page, [photo, photo]);
  await openReadingSetup(page); await page.click('#togetherSet [data-v="an"]'); await page.click("#setClose");
  await readBook(page);
  const other = await otherTab(page);
  await correct(other, "Rettet i den anden fane.", 2);
  const newest = await contentOf(page);
  await page.click("#togetherBtn"); await page.click("#ownQBtn"); await page.fill("#ownQ", "Hvem sover?"); await page.press("#ownQ", "Enter");
  await expect(page.getByLabel("Eget spørgsmål, side 1")).toHaveValue("Hvem sover?");
  expect(await contentOf(page)).toEqual(newest);
});

test("Recognising the whole book in an outdated tab replaces nothing, and stops", async ({ page }) => {
  await heldRecognition(page);
  const other = await twoTabs(page, 3, [{ manualEdits: false }, { manualEdits: false }, {}]);
  await bookAction(page, "reprocessBookBtn"); await page.click("#batchStart"); await recognising(page);
  await correct(other, "Rettet i den anden fane.", 3);   // A page this tab does not touch.
  const newest = await contentOf(page);
  await finishRecognition(page, "Ny original tekst.");
  await expect(page.locator("#outdatedTitle")).toBeFocused();
  await expect(page.locator("#bookRecognition")).toBeHidden();
  expect(await contentOf(page)).toEqual(newest);
});

test("Pages recognised again before the other tab changed the book stay, and the rest is not replaced", async ({ page }) => {
  // Every page is read twice; the second page waits.
  await page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body: `
    let passes = 0; const held = new Promise(resolve => { window.releaseRecognition = resolve; });
    window.Tesseract = { createWorker: async () => ({ setParameters: async () => {}, recognize: async () => {
      if (++passes > 2) { window.recognising = true; await held; }
      return { data: { text: "Ny original tekst.", blocks: null } };
    } }) };
  ` }));
  const other = await twoTabs(page, 2, [{ manualEdits: false }, { manualEdits: false }]), before = (await storedRows(page)).rows[second].text;
  await bookAction(page, "reprocessBookBtn"); await page.click("#batchStart"); await recognising(page);
  await expect.poll(() => textOf(page, first)).toBe("Ny original tekst.");
  await other.reload(); await rename(other);   // It has the first page's new text, and changes the book from there.
  await finishRecognition(page, "");
  await expect(page.locator("#outdatedTitle")).toBeFocused();
  const { book, rows } = await storedRows(page);
  expect([book!.title, rows[first].text, rows[second].text]).toEqual(["Fra den anden fane", "Ny original tekst.", before]);
});

for (const field of ["bookTitle", "finishTitle"] as const) {
  test(`A title typed less than half a second before is neither written over the newest version nor lost (#${field})`, async ({ page }) => {
    const other = await twoTabs(page, 2, [{ checked: true }, {}]);
    if (field === "finishTitle") {
      await page.click("#continueChecking"); await page.waitForTimeout(600); await page.click("#checkNext");
      await expect(page.locator("#finish")).toBeVisible(); await allSaved(page);
      await other.reload(); await openWorkshop(other);
    }
    await correct(other, "Rettet i den anden fane.");
    // Typed, and at once something else that the device refuses.
    const type = (title: string) => page.evaluate(([field, title]) => {
      const input = document.getElementById(field) as HTMLInputElement;
      input.value = title; input.dispatchEvent(new Event("input", { bubbles: true }));
      location.hash = "#shelf";
    }, [field, title]);
    await type("Skrevet i sidste øjeblik");
    await expect(page.locator(".book .unsaved")).toHaveText("Ikke gemt");
    expect((await storedRows(page)).book!.title).toBe("Prøvebog");
    await page.locator(".book").click();
    await expect(notice(page).getByLabel("Bogens titel")).toHaveValue("Skrevet i sidste øjeblik");
    await loadNewest(page);
    await expect(page.locator("#readingTitle")).toHaveText("Prøvebog");
    await allSaved(page);
    expect((await storedRows(page)).book!.title).toBe("Prøvebog");
  });
}

test("Undo in an outdated tab does not put back old text", async ({ page }) => {
  await openRecognisedBook(page, [photo, photo]);
  await pageAction(page, "deletePageBtn", 0); await allSaved(page);
  const other = await otherTab(page); await openWorkshop(other);
  await other.click("#toastAction");
  await correct(other, "Rettet i den anden fane.");
  const newest = await contentOf(page);
  await page.click("#toastAction");
  await expect(page.locator("#outdatedTitle")).toBeFocused();
  expect(await contentOf(page)).toEqual(newest);
});

test("Undo of a page the other tab has corrected and deleted again brings back the corrected text", async ({ page }) => {
  await openRecognisedBook(page, [photo, photo]);
  await pageAction(page, "deletePageBtn", 0); await allSaved(page);
  await goShelf(page);
  const other = await page.context().newPage();
  await other.goto("/#edit/recognised");
  await other.click("#toastAction");
  await correct(other, "Rettet i den anden fane.");
  await pageAction(other, "deletePageBtn", 0); await allSaved(other);
  await page.locator(".book").click();
  await page.click("#toastAction");
  await allSaved(page);
  expect((await storedRows(page)).rows[first]).toMatchObject({ text: "Rettet i den anden fane." });
  expect((await storedRows(page)).rows[first].deleted).toBeUndefined();
  await waitForText(page);
  await expect(page.locator("#reader")).toContainText("Rettet i den anden fane.");
});

test("A deletion the device refused stays whole: the page is still there, the tab says it is not saved, and it is stored later", async ({ page }) => {
  await openRecognisedBook(page, [photo, photo]); await openWorkshop(page);
  const before = await storedRows(page);
  await failWrites(page, "all", ["put", "delete"]);
  await pageAction(page, "deletePageBtn", 0);
  await expect(page.locator("#bookUnsaved .unsaved")).toHaveText("Ikke gemt");
  await expect(page.locator(".thumb")).toHaveCount(1);
  await expect(page.locator("#toastAction"), "the time to undo is over").toBeHidden({ timeout: 15_000 });
  await expect(page.locator("#bookUnsaved")).toBeVisible();
  const { book, rows } = await storedRows(page);
  expect(book!.pageIds).toEqual(before.book!.pageIds); expect(rows).toEqual(before.rows);
  await storageWorks(page);
  await page.click("#bookSaveAgain");
  await expect(page.locator("#bookUnsaved")).toBeHidden();
  expect(Object.keys((await storedRows(page)).rows)).toEqual([second]);
  expect((await storedRows(page)).book!.pageIds).toEqual([second]);
});

for (const undone of ["within", "after"] as const) {
  test(`A deletion that could not be saved does not replace a correction made since, tried again ${undone} the Undo time`, async ({ page }) => {
    const other = await twoTabs(page, 2);
    await failWrites(page);
    await pageAction(page, "deletePageBtn", 0);
    await expect(page.locator("#bookUnsaved")).toBeVisible();
    await correct(other, "Rettet i den anden fane.");
    const newest = await contentOf(page);
    if (undone === "after") await expect(page.locator("#toastAction")).toBeHidden({ timeout: 15_000 });
    if (undone === "within") { await storageWorks(page); await page.click("#bookSaveAgain"); }
    await expect(notice(page)).toBeVisible();
    expect(await contentOf(page)).toEqual(newest);
  });
}

test("An Undo that failed is refused once the page is gone, as soon as it is tried again", async ({ page }) => {
  await openRecognisedBook(page, [photo, photo]);
  await pageAction(page, "deletePageBtn", 0); await allSaved(page);
  await failWrites(page);
  await page.click("#toastAction");
  await expect(page.locator(".thumb")).toHaveCount(2);
  await expect(page.locator(".thumb .unsaved")).toHaveCount(1);
  const other = await page.context().newPage();
  await other.goto("/#edit/recognised");
  await expect(other.locator("#toastAction")).toBeVisible();
  await expect.poll(async () => Object.keys((await storedRows(page)).rows), { timeout: 15_000 }).toEqual([second]);   // The other tab has cleaned up.
  await storageWorks(page);
  await step(page, 2).click();   // Turning a page tries again what waits.
  await expect(notice(page)).toBeVisible();
  const { book, rows } = await storedRows(page);
  expect([book!.pageIds, Object.keys(rows)]).toEqual([[second], [second]]);
});

test("A book deleted in the other tab is not created again by any kind of change", async ({ page }) => {
  await withoutRecognition(page);
  for (const what of ["A title", "A new page order", "Deleting a page", "A new book language", "A new crop"]) {
    const other = await twoTabs(page, 2);
    await TOOLS[what]?.(page);
    await deleteBook(other); await other.close();
    await WRITERS[what](page);
    await expect(page.locator("#outdatedTitle"), what).toHaveText("Bogen er blevet slettet i en anden fane");
    await expect(page.locator("#outdatedLoad"), "there is nothing to load").toBeHidden();
    expect(await storedRows(page)).toEqual({ book: undefined, rows: {} });
    await page.click("#outdatedStart");
    await expect(page.locator("#start")).toBeVisible();
    await expect(page.locator(".book"), "only typed text keeps it").toHaveCount(what === "A title" ? 1 : 0);
    await page.reload();
    await expect(page.locator(".book")).toHaveCount(0);
  }
});

test("Deleting a book that was changed in the other tab deletes nothing", async ({ page }) => {
  const other = await twoTabs(page, 2);
  await rename(other);
  const newest = await contentOf(page);
  await bookAction(page, "delBookBtn"); await page.click("#delBookBtn");
  await expect(page.locator("#outdatedTitle")).toBeFocused();
  await expect(page.locator("#notices p")).toHaveCount(0);
  expect(await contentOf(page)).toEqual(newest);
  await loadNewest(page);
  await deleteBook(page);
  expect(await storedRows(page)).toEqual({ book: undefined, rows: {} });
});

test("Text refused just before going to the shelf can still be copied there, also after a failed attempt to load the newest version", async ({ page }) => {
  const other = await twoTabs(page, 2);
  await checkText(page);
  await correct(other, "Rettet i den anden fane.");
  const release = await holdStorage(other);
  await page.fill("#text", "Skrevet her.");
  await page.evaluate(() => { location.hash = "#shelf"; });
  await expect(page.locator("#start")).toBeVisible();
  await release();
  await expect(page.locator(".book .unsaved")).toHaveText("Ikke gemt");
  await expect(notice(page), "the shelf stays").toBeHidden();
  expect(await asksBeforeLeaving(page), "the text would be lost with the tab").toBe(true);
  await page.locator(".book").click();
  await expect(page.getByLabel("Sidens tekst, side 1")).toHaveValue("Skrevet her.");
  await page.evaluate(() => {
    const transaction = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function () { IDBDatabase.prototype.transaction = transaction; throw new DOMException("The device cannot be read.", "UnknownError"); };
  });
  await loadNewest(page);
  await expect(page.locator("#outdatedStatus")).toHaveText("Bogen kunne ikke hentes. Prøv igen.");
  await expect(page.getByLabel("Sidens tekst, side 1")).toHaveValue("Skrevet her.");
  await page.click("#outdatedStart");
  await expect(page.locator(".book .unsaved")).toBeVisible();
  await page.goForward();
  await expect(page.getByLabel("Sidens tekst, side 1"), "Forward shows the notice again").toHaveValue("Skrevet her.");
  await loadNewest(page);
  await expect(page.locator("#reader")).toContainText("Rettet i den anden fane.");
  await goShelf(page);
  await expect(page.locator(".book .unsaved")).toHaveCount(0);
  await allSaved(page);
});

for (const [when, broken] of [["is prepared", "createObjectURL"], ["is drawn", "scrollTo"]] as const) {
  test(`Text stays with its notice when the newest version was read but fails while it ${when}`, async ({ page }) => {
    const errors = pageErrors(page), other = await twoTabs(page, 2);
    await checkText(page);
    await correct(other, "Rettet i den anden fane.");
    await page.fill("#text", "Skrevet her.");
    await expect(notice(page)).toBeVisible();
    await page.evaluate(broken => {
      const owner = broken === "scrollTo" ? Element.prototype : URL, original = owner[broken as never];
      Object.assign(owner, { [broken]() { Object.assign(owner, { [broken]: original }); throw new Error("No memory"); } });
    }, broken);
    await loadNewest(page);
    await expect(page.locator("#outdatedStatus")).toHaveText("Bogen kunne ikke hentes. Prøv igen.");
    await expect(page.getByLabel("Sidens tekst, side 1")).toHaveValue("Skrevet her.");
    expect(await asksBeforeLeaving(page), "the text would be lost with the tab").toBe(true);
    await page.click("#outdatedStart");
    await expect(page.locator(".book .unsaved")).toHaveText("Ikke gemt");
    await page.locator(".book").click();
    await expect(page.getByLabel("Sidens tekst, side 1")).toHaveValue("Skrevet her.");
    await page.getByRole("button", { name: "Kopiér teksten" }).focus();
    await loadNewest(page);
    await expect(notice(page)).toBeHidden();
    await expect(page.locator("#reader")).toContainText("Rettet i den anden fane.");
    await allSaved(page);
    expect(errors).toEqual([]);
  });
}

test("A title typed while the notice of another book is being opened is saved for its own book", async ({ page }) => {
  await seedBooks(page, [{ id: "a", title: "Bog A", texts: ["Side A."] }, { id: "b", title: "Bog B", texts: ["Side B."] }]);
  await page.goto("/#edit/b/b-0");
  const other = await otherTab(page); await openWorkshop(other);
  await failWrites(page, "books"); await page.fill("#bookTitle", "Gammel B"); await expect(page.locator("#bookUnsaved")).toBeVisible();
  await goShelf(page); await page.locator(".book", { hasText: "Bog A" }).click(); await openWorkshop(page);
  await storageWorks(page);
  await other.fill("#bookTitle", "Ny B"); await expect.poll(async () => (await storedRows(page, "b")).book!.title).toBe("Ny B");
  // Only reading the book tells this tab that the other one was first.
  const release = await holdStorage(page), asked = await watchRead(page);
  await page.evaluate(() => { location.hash = "#edit/b/b-0"; });
  await asked();
  await page.fill("#bookTitle", "Ny A");
  await release();
  await expect(notice(page).getByLabel("Bogens titel")).toHaveValue("Gammel B");
  await expect.poll(async () => (await storedRows(page, "a")).book!.title).toBe("Ny A");
  await loadNewest(page);
  await expect(page.locator("#bookTitle")).toHaveValue("Ny B"); await allSaved(page);
});

test("Back while the newest version is being loaded keeps the text", async ({ page }) => {
  const other = await twoTabs(page, 2);
  await checkText(page);
  await correct(other, "Rettet i den anden fane.");
  await page.fill("#text", "Skrevet her.");
  await expect(notice(page)).toBeVisible();
  const release = await holdStorage(page);
  await loadNewest(page);
  await page.click("#outdatedStart");
  await expect(page.locator("#start")).toBeVisible();
  await release();
  await expect(page.locator(".book .unsaved")).toHaveText("Ikke gemt");
  await page.locator(".book").click();
  await expect(page.getByLabel("Sidens tekst, side 1")).toHaveValue("Skrevet her.");
});

test("A book deleted between the notice and loading it keeps the text to copy", async ({ page }) => {
  const other = await twoTabs(page, 2);
  await checkText(page);
  await correct(other, "Rettet i den anden fane.");
  await page.fill("#text", "Skrevet her.");
  await expect(notice(page)).toBeVisible();
  await deleteBook(other);
  await loadNewest(page);
  await expect(page.locator("#outdatedTitle")).toHaveText("Bogen er blevet slettet i en anden fane");
  await expect(refused(page)).toHaveValue("Skrevet her.");
});

test("A question typed but not saved is in the notice, and is still in its field after the page is drawn again", async ({ page }) => {
  await openRecognisedBook(page, [photo, photo]);
  await openReadingSetup(page); await page.click('#togetherSet [data-v="an"]'); await page.click("#setClose");
  await openWorkshop(page);
  const other = await otherTab(page);
  await page.click("#togetherBtn"); await page.click("#ownQBtn"); await page.fill("#ownQ", "Hvem sover?");
  expect(await asksBeforeLeaving(page)).toBe(true);
  await page.click("#next"); await page.click("#prev");
  await expect(page.locator("#ownQ")).toHaveValue("Hvem sover?");
  await expect(page.locator("#ownQ"), "it can be seen that it is not saved yet").toBeVisible();
  await rename(other);
  await pageAction(page, "pageLaterBtn", 0);
  await expect(page.getByLabel("Eget spørgsmål, side 1")).toHaveValue("Hvem sover?");
});

test("Loading the newest version leaves another book's unsaved text and Undo alone", async ({ page }) => {
  await seedBooks(page, [{ id: "a", title: "Bog A", texts: ["Side A.", "Mere A."] }, { id: "b", title: "Bog B", texts: ["Side B.", "Mere B."] }]);
  await page.goto("/#edit/a/a-0");
  const other = await otherTab(page); await openWorkshop(other);
  await other.fill("#bookTitle", "Ny A"); await expect.poll(async () => (await storedRows(page, "a")).book!.title).toBe("Ny A");
  await page.fill("#bookTitle", "Gammel A");
  await expect(notice(page)).toBeVisible();
  await page.click("#outdatedStart");
  await page.locator(".book", { hasText: "Bog B" }).click(); await openWorkshop(page);
  await failWrites(page);
  await checkText(page); await page.fill("#text", "Ugemt B.");
  await expect(page.locator(".thumb .unsaved")).toHaveCount(1);
  await pageAction(page, "deletePageBtn", 1);
  await page.goto("/#edit/a/a-0");
  await loadNewest(page);
  await expect(page.locator("#bookTitle")).toHaveValue("Ny A");
  await page.goto("/#edit/b/b-0");
  await expect(page.locator("#toastAction"), "Undo is still there").toBeVisible();
  await expect(page.locator(".thumb .unsaved"), "the text still waits").toHaveCount(1);
  // Undo saves what waits as well, so the device has to work before it is tapped.
  await storageWorks(page); await page.click("#toastAction");
  await expect.poll(async () => (await storedRows(page, "b")).rows["b-0"].text).toBe("Ugemt B.");
  expect((await storedRows(page, "b")).book!.pageIds).toEqual(["b-0", "b-1"]);
});

test("Copying that the browser refuses is not announced as copied; the text is selected instead", async ({ page }) => {
  const other = await twoTabs(page, 2);
  await checkText(page);
  await rename(other);
  await page.evaluate(() => { Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => { throw new DOMException("Not now", "NotAllowedError"); } } }); });
  await page.fill("#text", "Skrevet her.");
  await page.getByRole("button", { name: "Kopiér teksten" }).focus(); await page.keyboard.press("Enter");
  const status = notice(page).locator(".outdated-copy [role=status]");
  await expect(status).toHaveText("Teksten kunne ikke kopieres automatisk. Den er markeret, så du selv kan kopiere den.");
  await expect(refused(page)).toBeFocused();
  expect(await refused(page).evaluate((t: HTMLTextAreaElement) => t.value.slice(t.selectionStart, t.selectionEnd))).toBe("Skrevet her.");
  await status.evaluate(el => { Object.assign(window, { said: el.firstChild }); });
  await page.getByRole("button", { name: "Kopiér teksten" }).click();
  expect(await status.evaluate(el => el.textContent !== "" && el.firstChild !== (window as unknown as { said: Node }).said), "said again").toBe(true);
});

test("Keys and pasted photos do nothing behind the notice", async ({ page }) => {
  const other = await twoTabs(page, 2);
  await rename(other);
  await page.fill("#bookTitle", "Skrevet her");
  await expect(page.locator("#outdatedTitle")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.evaluate(() => {
    const data = new DataTransfer(); data.items.add(new File(["x"], "x.jpg", { type: "image/jpeg" }));
    document.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true }));
  });
  await expect(notice(page)).toBeVisible();
  await expect(page.locator("#crop")).toBeHidden();
  await expect(page).toHaveURL(/#edit\/recognised\/recognised-0$/);
  await page.keyboard.press("Tab"); await expect(refused(page)).toBeFocused();
  await page.keyboard.press("Tab"); await expect(page.getByRole("button", { name: "Kopiér teksten" })).toBeFocused();
  await page.keyboard.press("Tab"); await expect(page.locator("#outdatedLoad")).toBeFocused();
  await page.keyboard.press("Tab"); await expect(page.locator("#outdatedStart")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#start")).toBeVisible();
});

test("An imported book does not cover a notice", async ({ page }) => {
  const other = await twoTabs(page, 2);
  await rename(other);
  const [download] = await Promise.all([page.waitForEvent("download"), bookAction(page, "exportBtn")]);
  const file = await download.path();
  await page.fill("#bookTitle", "Skrevet her");
  await expect(notice(page)).toBeVisible();
  await page.click("#outdatedStart");
  const release = await holdStorage(page);
  await page.setInputFiles("#importFile", file);
  await page.locator(".book", { hasText: "Fra den anden fane" }).click();
  await expect(notice(page)).toBeVisible();
  await release();
  await expect.poll(() => page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>(resolve => { const r = indexedDB.open("laesehjaelper", 1); r.onsuccess = () => resolve(r.result); });
    const n = db.transaction("books").objectStore("books").count();
    return new Promise<number>(resolve => { n.onsuccess = () => { db.close(); resolve(n.result); }; });
  })).toBe(2);
  await expect(refused(page)).toHaveValue("Skrevet her");
  await expect(notice(page)).toBeVisible();
});

for (const [what, end] of [["is there", "Fra den anden fane"], ["turns out to be none", "Filen er ikke en e-bog fra Læsehjælper."]] as const) {
  test(`Undo stays when an imported book ${what} only after another book was opened and changed`, async ({ page }) => {
    await openRecognisedBook(page, [photo, photo]); await openWorkshop(page);
    await rename(page);
    const [download] = await Promise.all([page.waitForEvent("download"), bookAction(page, "exportBtn")]);
    const file = what === "is there" ? await download.path() : fixture(photo);
    await goShelf(page);
    await page.evaluate(() => {
      const { arrayBuffer } = Blob.prototype, gate = new Promise<void>(resolve => { Object.assign(window, { fileRead: resolve }); });
      Blob.prototype.arrayBuffer = async function () { if (this instanceof File) await gate; return arrayBuffer.call(this); };
    });
    await page.setInputFiles("#importFile", file);
    await page.locator(".book").click(); await pageAction(page, "deletePageBtn", 0);
    const undo = page.locator("#toastAction"); await expect(undo).toBeVisible();
    await page.evaluate(() => (window as unknown as { fileRead: () => void }).fileRead());
    await expect(page.locator("#notices")).toHaveText(end);
    await expect(page.locator("#toast")).toContainText("Siden er slettet");
    await undo.click();
    await expect(page.locator(".thumb")).toHaveCount(2); await allSaved(page);
    expect((await storedRows(page)).book!.pageIds).toEqual([first, second]);
    await goShelf(page);
    await expect(page.locator(".book")).toHaveCount(what === "is there" ? 2 : 1);
  });
}

test("A message beside Undo goes when what it is about has ended", async ({ page }) => {
  await openRecognisedBook(page, [photo, photo]); await openWorkshop(page);
  const release = await holdLayout(page);
  await pageAction(page, "deletePageBtn", 0);
  await bookAction(page, "exportBtn"); await release.reached();
  await expect(page.locator("#notices")).toHaveText("Laver e-bogen …");
  await page.click("#toastAction");
  await release();
  await expect(page.locator("#toast")).toHaveText("E-bogen er gemt: Prøvebog.epub");
  await expect(page.locator("#notices")).toBeEmpty();
});

test("Undo stays when an export or a PDF of the book left meanwhile ends in another book", async ({ page }) => {
  await openRecognisedBook(page, [photo, photo]); await page.goto("/#shelf");
  await seedBooks(page, [{ id: "b", title: "Bog B", texts: ["Side B.", "Mere B."] }]);
  await page.locator(".book", { hasText: "Prøvebog" }).click(); await openWorkshop(page);
  const release = await holdLayout(page), undo = page.locator("#toastAction"), downloads: unknown[] = [];
  page.on("download", d => downloads.push(d));
  await bookAction(page, "exportBtn"); await release.reached();
  await bookAction(page, "pdfBtn"); await expect(page.locator("#pdfBtn")).toBeDisabled();
  await page.goto("/#edit/b/b-0"); await expect(page.locator("#reader")).toContainText("Side B.");
  await pageAction(page, "deletePageBtn", 0); await expect(undo).toBeVisible();
  await release();
  await expect(page.locator("#pdfBtn")).toBeEnabled();
  await expect(page.locator("#notices")).toHaveText("Filen blev ikke lavet, fordi bogen blev lukket eller hentet igen imens.");
  await undo.click();
  await expect(page.locator(".thumb")).toHaveCount(2);
  expect(downloads).toEqual([]);
});

test("Turning pages never stops a tab, and a full device is not reported as a change in another tab", async ({ page }) => {
  const other = await twoTabs(page, 3);
  await rename(other);
  await readBook(page);
  await page.click("#next"); await page.click("#next");
  await expect.poll(async () => (await storedRows(page)).book!.lastPage).toBe(2);
  await expect(page.locator("#count")).toHaveText("3 / 3");
  await failWrites(other, "all");
  await checkText(other); await other.fill("#text", "Ugemt.");
  await expect(other.locator(".thumb .unsaved")).toHaveCount(1);
  await expect(notice(other)).toBeHidden(); await expect(notice(page)).toBeHidden();
});

test("After Delete and Undo a page shows the text recognised meanwhile", async ({ page }) => {
  await heldRecognition(page);
  await openRecognisedBook(page, [photo, photo], [{}, { status: "wait", recognition: "r", text: "", cleanBlob: null, paras: null }]);
  await openWorkshop(page); await recognising(page);
  await pageAction(page, "deletePageBtn", 1); await allSaved(page);
  await finishRecognition(page, "Læst imens.");
  await expect.poll(() => textOf(page, second)).toBe("Læst imens.");
  await page.click("#toastAction");
  await checkText(page);
  await expect(page.locator("#text")).toHaveValue("Læst imens.");
  await allSaved(page);
  expect((await storedRows(page)).rows[second]).toMatchObject({ text: "Læst imens.", status: "done" });
});

test("Two tabs that recognise the same page: the first text counts in both, and an unseen text is not checked", async ({ page }) => {
  await heldRecognition(page);
  await openRecognisedBook(page, [photo, photo], [{}, { status: "wait", recognition: "r", text: "", cleanBlob: null, paras: null }]);
  await openWorkshop(page); await recognising(page);
  const other = await page.context().newPage(); await heldRecognition(other);
  await other.goto(page.url()); await recognising(other);
  await finishRecognition(other, "Læst først."); await expect.poll(() => textOf(page, second)).toBe("Læst først.");
  await checkText(page); await step(page, 2).click();
  await finishRecognition(page, "Læst bagefter.");
  await expect(page.locator("#text")).toHaveValue("Læst først.");
  await allSaved(page);
  expect((await storedRows(page)).rows[second]).toMatchObject({ text: "Læst først." });
  await page.waitForTimeout(600); await page.click("#checkNext");
  await expect.poll(async () => (await storedRows(page)).rows[second].checked).toBe(true);
});

test("A page still in recognition here shows the other tab's text after loading", async ({ page }) => {
  await heldRecognition(page);
  await openRecognisedBook(page, [photo, photo], [{}, { status: "wait", recognition: "r", text: "", cleanBlob: null, paras: null }]);
  await openWorkshop(page); await recognising(page);
  const other = await page.context().newPage(); await heldRecognition(other);
  await other.goto(page.url()); await recognising(other); await finishRecognition(other, "Læst i den anden fane.");
  await expect.poll(() => textOf(page, second)).toBe("Læst i den anden fane.");
  await correct(other, "Rettet i den anden fane.", 2);
  await page.fill("#bookTitle", "Skrevet her");
  await loadNewest(page);
  await finishRecognition(page, "For sent.");
  await checkText(page); await step(page, 2).click();
  await expect(page.locator("#text")).toHaveValue("Rettet i den anden fane.");
  await allSaved(page);
  expect(await textOf(page, second)).toBe("Rettet i den anden fane.");
});

for (const how of ["cannot begin", "is given up"] as const) {
  test(`A page is brought back in the other tab and cleaning up after its deletion here ${how}: its correction and what was typed here both stay`, async ({ page }) => {
    await openRecognisedBook(page, [photo, photo]);
    await openReadingSetup(page); await page.click('#togetherSet [data-v="an"]'); await page.click("#setClose");
    await openWorkshop(page);
    await page.click("#togetherBtn"); await page.click("#ownQBtn"); await page.fill("#ownQ", "Hvem sover?");   // Typed, not saved.
    await pageAction(page, "deletePageBtn", 0);
    await expect.poll(async () => !!(await storedRows(page)).rows[first].deleted).toBe(true);
    const other = await otherTab(page); await openWorkshop(other);
    await other.click("#toastAction");
    await correct(other, "Rettet efter fortryd.");
    const newest = await contentOf(page);
    // Neither can the page be removed, nor can this tab find out what has become of it.
    await page.evaluate(how => {
      const transaction = IDBDatabase.prototype.transaction, refused: string[] = [];
      IDBDatabase.prototype.transaction = function (...args) {
        const mode = args[1] ?? "readonly"; refused.push(mode);
        if (refused.length === 2) IDBDatabase.prototype.transaction = transaction;
        if (mode === "readonly" || how === "cannot begin") throw new DOMException("The device does not answer.", "UnknownError");
        const tx = transaction.apply(this, args); queueMicrotask(() => tx.abort()); return tx;
      };
      Object.assign(window, { refused });
    }, how);
    await expect(page.locator("#toastAction"), "the time to undo is over").toBeHidden({ timeout: 15_000 });
    await expect.poll(() => page.evaluate(() => (window as unknown as { refused: string[] }).refused)).toEqual(["readwrite", "readonly"]);
    expect(await asksBeforeLeaving(page), "the question would be lost with the tab").toBe(true);
    await goShelf(page);
    await expect(page.locator(".book .unsaved")).toHaveText("Ikke gemt");
    await page.locator(".book").click();
    await expect(page.getByLabel("Eget spørgsmål"), "without a page number: here it was deleted").toHaveValue("Hvem sover?");
    expect(await contentOf(page)).toEqual(newest);
    await loadNewest(page);
    await openWorkshop(page); await expect(page.locator(".thumb")).toHaveCount(2); await allSaved(page);
  });
}

// ---------- Where the book opens ----------
const place = async (page: Page) => { const { book } = await storedRows(page); return book!.pageIds[book!.lastPage]; };

test("P5: a turn the device refused does not displace a later one from the other tab", async ({ page }) => {
  const other = await twoTabs(page, 3);
  await failWrites(page, "books");
  await step(page, 2).click();
  await expect(page.locator("#notices")).toContainText("kan ikke gemmes");
  await readBook(other); await other.click("#next"); await other.click("#next");
  await expect.poll(() => place(page)).toBe(third);
  await storageWorks(page);
  await checkText(page); await page.fill("#text", "Rettet på side 2."); await expect.poll(() => textOf(page, second)).toBe("Rettet på side 2.");
  await allSaved(page);
  expect(await place(page)).toBe(third);
});

test("P5b: a refused turn after the other tab's one counts, since it was chosen last", async ({ page }) => {
  const other = await twoTabs(page, 3);
  await readBook(other); await other.click("#next"); await other.click("#next");
  await expect.poll(() => place(page)).toBe(third);
  await failWrites(page, "books");
  await step(page, 2).click();
  await expect(page.locator("#notices")).toContainText("kan ikke gemmes");
  await storageWorks(page);
  await checkText(page); await page.fill("#text", "Rettet på side 2."); await expect.poll(() => textOf(page, second)).toBe("Rettet på side 2.");
  await expect.poll(() => place(page)).toBe(second);
});

test("P6: a title and a turn that were both refused are stored together later", async ({ page }) => {
  await openRecognisedBook(page, [photo, photo, photo]); await openWorkshop(page);
  await failWrites(page, "books");
  await page.fill("#bookTitle", "Ny titel");
  await expect(page.locator("#bookUnsaved")).toBeVisible();
  await step(page, 2).click();
  await storageWorks(page);
  await step(page, 3).click();   // Turning a page tries again.
  await expect(page.locator("#bookUnsaved")).toBeHidden();
  await expect.poll(async () => [(await storedRows(page)).book!.title, await place(page)]).toEqual(["Ny titel", third]);
});

test("P9 and P10: a page added here stays although the other tab has an older list, and the book opens on it", async ({ page }) => {
  // Here the instrumented tab is the first one, and the other one comes too late.
  await withoutRecognition(page);
  const other = await twoTabs(page, 3);
  await TOOLS["A new photo"](page); await WRITERS["A new photo"](page);
  await expect(page.locator(".thumb")).toHaveCount(4); await allSaved(page);
  await other.fill("#bookTitle", "For sent");
  await expect(notice(other)).toBeVisible();
  const { book } = await storedRows(page);
  expect([book!.title, book!.pageIds.length, book!.lastPage]).toEqual(["Prøvebog", 4, 3]);
  await goShelf(page);
  await expect(page.locator(".book .resume")).toContainText("side 4 af 4");
  await page.locator(".book").click();
  await expect(page.locator("#count")).toHaveText("4 / 4");
});

test("P16: a page turned to while a photo is still being saved is where the book opens", async ({ page }) => {
  await withoutRecognition(page);
  await openRecognisedBook(page, [photo, photo, photo]); await openWorkshop(page);
  await holdEncoding(page);
  await pageAction(page, "recropBtn", 2); await acceptCrop(page);
  await step(page, 2).click();
  await expect.poll(() => place(page), "without waiting for the photo").toBe(second);
  await goShelf(page);
  await expect(page.locator(".book .resume")).toContainText("side 2 af 3");
  await encodingGoesOn(page); await allSaved(page);
  expect(await place(page)).toBe(second);
  await page.locator(".book").click();
  await expect(page.locator("#count")).toHaveText("2 / 3");
});

test("P7: a page turned to after a refused correction does not displace the other tab's later choice with the next correction", async ({ page }) => {
  await openRecognisedBook(page, [photo, photo, photo]); await checkText(page);
  await failWrites(page);
  await page.fill("#text", "Venter."); await expect(page.locator(".thumb .unsaved")).toHaveCount(1);
  await storageWorks(page);
  const other = await otherTab(page); await openWorkshop(other);
  await step(page, 2).click(); await allSaved(page);
  await other.reload(); await step(other, 3).click(); await expect.poll(async () => (await storedRows(page)).book!.lastPage).toBe(2);
  await page.fill("#text", "Rettet på side 2."); await allSaved(page);
  const { book, rows } = await storedRows(page);
  expect(rows).toMatchObject({ [first]: { text: "Venter." }, [second]: { text: "Rettet på side 2." } });
  expect(book!.lastPage).toBe(2);
});

// Known and unchanged by this step: going to the shelf still stores the page this tab stands on (decision A comes
// with the next step of #285). When this test starts to pass, take the annotation away.
test.fail("P2b: going to the shelf without turning a page leaves the page chosen in the other tab", async ({ page }) => {
  const other = await twoTabs(page);
  await step(other, 3).click();
  await expect.poll(async () => (await storedRows(page)).book!.lastPage).toBe(2);
  const left = await watchAttempts(page);
  await goShelf(page); await left();
  expect((await storedRows(page)).book!.lastPage).toBe(2);
});
