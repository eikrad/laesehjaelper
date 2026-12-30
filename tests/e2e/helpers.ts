import { expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

export const fixture = (name: string) => path.resolve("tests/fixtures", name);

/**
 * Original stored text pages, without depending on OCR for shelf and navigation checks. `langs` gives
 * each page its own language. The books are stored as before #266, without a language of their own.
 */
export async function seedBooks(page: Page, books: { id: string; title: string; texts: string[]; lang?: string; langs?: string[]; lastPage?: number; readyPages?: number }[]) {
  await page.evaluate(async books => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open("laesehjaelper", 1);
      r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
    });
    const tx = db.transaction(["books", "pages"], "readwrite");
    for (const book of books) {
      const pageIds = book.texts.map((_, i) => `${book.id}-${i}`);
      tx.objectStore("books").put({ id: book.id, title: book.title, pageIds, lastPage: book.lastPage ?? 0, created: 1, cover: null });
      book.texts.forEach((text, i) => tx.objectStore("pages").put({ id: pageIds[i], bookId: book.id, lang: book.langs?.[i] || book.lang || "da", status: i < (book.readyPages ?? book.texts.length) ? "done" : "wait", text, rawText: text }));
    }
    await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); });
    db.close();
  }, books);
  await page.reload();
}

/**
 * A book of self-made pages recognised beforehand (tests/fixtures/make-recognised.ts), opened for
 * reading. For tests that need recognised pages but do not test recognition: much faster than
 * recognising the photos again. `names` are fixture photos, e.g. "side-da.jpg". `changes` replace
 * stored fields per page, for example `{ status: "wait" }` for a page still to be recognised; the
 * first page must keep its text, because opening waits for it.
 */
export async function openRecognisedBook(page: Page, names: string[], changes: Record<string, unknown>[] = []) {
  const records = names.map((n, i) => ({ ...JSON.parse(fs.readFileSync(fixture(n.replace(/\.jpg$/, ".recognised.json")), "utf8")), ...changes[i] }));
  await page.evaluate(async records => {
    const blob = (b64: string | null) => (b64 ? new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], { type: "image/jpeg" }) : null);
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open("laesehjaelper", 1);
      r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
    });
    const tx = db.transaction(["books", "pages"], "readwrite");
    const ids = records.map((_, i) => `recognised-${i}`);
    tx.objectStore("books").put({ id: "recognised", title: "Prøvebog", pageIds: ids, lastPage: 0, created: 1, cover: null });
    records.forEach(({ input, photo, clean, ...r }, i) => tx.objectStore("pages").put({
      status: "done", ...r, id: ids[i], bookId: "recognised", question: "", inputBlob: blob(input), photoBlob: blob(photo), cleanBlob: blob(clean),
    }));
    await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); });
    db.close();
  }, records);
  await page.reload();
  await page.locator(".book").click();
  await waitForText(page);
}

/** Stored pages of a book (the first one by default) in book order, as saved on the device. */
export async function storedPages(page: Page, bookId?: string) {
  return page.evaluate(async bookId => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open("laesehjaelper", 1);
      r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
    });
    const tx = db.transaction(["books", "pages"]);
    const books = tx.objectStore("books").getAll(), pages = tx.objectStore("pages").getAll();
    await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); });
    db.close();
    const book = bookId ? books.result.find(b => b.id === bookId) : books.result[0];
    return ((book?.pageIds || []) as string[]).map(id => {
      const p = pages.result.find(p => p.id === id);
      return { id, text: p?.text as string, status: p?.status as string, lang: p?.lang as string, corners: !!p?.corners, photo: !!p?.photoBlob, checked: p?.checked as boolean | undefined };
    });
  }, bookId);
}

/** The language stored on the book record itself (#266); undefined for a book saved before books had one. */
export async function storedBookLanguage(page: Page, bookId?: string) {
  return page.evaluate(async bookId => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open("laesehjaelper", 1);
      r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
    });
    const tx = db.transaction(["books"]);
    const books = tx.objectStore("books").getAll();
    await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); });
    db.close();
    const book = bookId ? books.result.find(b => b.id === bookId) : books.result[0];
    return book?.lang as string | undefined;
  }, bookId);
}

/**
 * Fresh state: no settings or books. The parent gate is on for new installs (#203), and every way into
 * the adult area would need a two-second hold. Tests about something else therefore start with it
 * switched off through the app's own setting; `gate: "default"` leaves the new install untouched.
 */
export async function fresh(page: Page, { gate = "off" }: { gate?: "off" | "default" } = {}) {
  await page.goto("/");
  await page.evaluate(async () => {
    localStorage.clear();
    await new Promise<void>((r) => { const q = indexedDB.deleteDatabase("laesehjaelper"); q.onsuccess = q.onerror = q.onblocked = () => r(); });
  });
  await page.reload();
  if (gate === "off") await page.evaluate(() => document.querySelector<HTMLElement>('#gateSet [data-v="aus"]')!.click());
}

/** Open the adult's reading setup through the same parent gate as the workshop. */
export async function openReadingSetup(page: Page) {
  const settings = page.locator("#settings");
  if (!await settings.evaluate(el => el.classList.contains("open") && el.classList.contains("adult-setup"))) {
    if (await settings.evaluate(el => el.classList.contains("open"))) await page.click("#setClose");
    if (await page.locator("body").evaluate(el => el.classList.contains("workshop"))) {
      await bookAction(page, "bookReadingSetupBtn");
    } else {
      const entry = page.locator("#editBookBtn");
      if (await page.locator('#gateSet button.on').getAttribute("data-v") === "an") {
        await entry.focus(); await page.keyboard.down("Enter");
        await expect(page.locator("#editEntry")).toBeVisible();
        await page.keyboard.up("Enter");
      } else await entry.click();
      await page.click("#readingSetupBtn");
    }
  }
  // Existing feature regressions exercise choices across several groups. All groups can be
  // expanded by the adult; the controls-redesign spec separately checks the compact entry.
  for (const section of await page.locator("#adultSettings > details").all()) {
    if (!await section.evaluate(el => (el as HTMLDetailsElement).open)) await section.locator(":scope > summary").click();
  }
}

/** Toggle detailed setup for existing reading-feature tests that previously used the Aa sheet. */
export async function toggleReadingSetup(page: Page) {
  if (await page.locator("#settings").evaluate(el => el.classList.contains("open"))) await page.click("#setClose");
  else await openReadingSetup(page);
}

/** Interface language is on the shelf and in adult app settings, outside ordinary reading. */
export async function setUiLanguage(page: Page, language: string) {
  const selector = `#uiLang button[data-v="${language}"]`;
  // A book that was just tapped records its link at once but opens asynchronously; meanwhile the
  // language switch is still on the shelf (under "Other options") and moves into the closed adult settings when the
  // book appears. Wait for the book first, so the switch is looked for where it will stay.
  if (/^#(read|edit)\//.test(await page.evaluate(() => location.hash))) await bookOpen(page);
  if (await page.locator(selector).isVisible()) { await page.click(selector); return; }
  const wasOpen = await page.locator("#settings").evaluate(el => el.classList.contains("open"));
  const wasAdult = await page.locator("#settings").evaluate(el => el.classList.contains("adult-setup"));
  await openReadingSetup(page);
  await page.click(selector);
  if (!wasOpen || !wasAdult) {
    await page.click("#setClose");
    if (wasOpen) await page.click("#setBtn");
  }
}

/** Book-language and printed-hyphen choices belong to preparation: "Book ⋯" → "Book settings". */
export async function openBookOptions(page: Page) {
  if (await page.locator("#bookSettings").isVisible()) return;
  await bookAction(page, "bookSettingsBtn");
  await expect(page.locator("#bookSettings")).toBeVisible();
}

/** Close the book settings dialog if it is open. */
async function closeBookOptions(page: Page) {
  if (await page.locator("#bookSettings").isVisible()) await page.locator("#bookSettings").getByRole("button").last().click();
}

/** The shelf button is in reading; the workshop leads back through reading (#206). */
export async function goShelf(page: Page) {
  await readBook(page);
  await page.click("#homeBtn");
}

/** With books on the shelf, the language of new books is chosen where one is started (#211). */
export async function chooseNewBookLanguage(page: Page, language: "da" | "de" | "en") {
  await page.click("#newBookBtn");
  await page.click(`#newBookDialog #langStart button[data-v="${language}"]`);
  await page.locator("#newBookDialog .close").click();
}

/** Load photos through the main button and confirm each one in the crop dialog. */
export async function addPhotos(page: Page, files: string[], input = "#file") {
  await page.setInputFiles(input, files.map(fixture));
  for (let i = 0; i < files.length; i++) {
    await expect(page.locator("#crop")).toBeVisible();
    await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
    await page.click("#cropOk");
  }
}

/**
 * The crop frame shown, as fractions of the photo: the same frame drawn at another screen scale (a
 * crop screen with or without the new book's language row, #266) gives the same numbers.
 */
export async function cropFrame(page: Page): Promise<number[]> {
  return page.locator("#cropStage").evaluate(stage => {
    const canvas = stage.querySelector("canvas")!;
    const [left, top, width, height] = ["left", "top", "width", "height"].map(k => parseFloat(canvas.style.getPropertyValue(k)));
    return [...stage.querySelectorAll<HTMLElement>(".h")].flatMap(h => [(parseFloat(h.style.left) - left) / width, (parseFloat(h.style.top) - top) / height]);
  });
}

/**
 * The crop screen shows `expected` (from cropFrame) again. Each value may differ by 0.2 % of the photo:
 * handles are placed in whole screen pixels, and rounding both sides could split a value at a rounding
 * boundary at one screen scale. A frame moved by 0.5 % of the photo still fails.
 */
export async function expectCropFrame(page: Page, expected: number[]) {
  const tolerance = 0.002;
  // Values within the tolerance are shown as expected, so a failure lists only the ones that moved.
  await expect.poll(async () => (await cropFrame(page)).map((v, i) => (Math.abs(v - expected[i]) <= tolerance ? expected[i] : v))).toEqual(expected);
}

/** Choose saved photos through the workshop's add-pages tile after the thumbnails, without cropping them yet. */
export async function chooseAddedPages(page: Page, files: string[]) {
  await page.click("#thumbs .add");
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click("#choosePagePhotoBtn")]);
  await chooser.setFiles(files.map(fixture));
}

/** Wait until the current page has been recognized and displayed. */
export async function waitForText(page: Page) {
  await expect(page.locator("#reader .w").first()).toBeVisible({ timeout: 200_000 });
}

/** Complete syllable bows, including on the final line, stay inside both clipping elements. */
export async function expectSyllableBowsInsideBoxes(page: Page) {
  const syllables = page.locator("#reader.mode-boegen .tbox .w:not(.plain) .s");
  await expect(syllables.first()).toBeVisible();
  await expect.poll(() => syllables.evaluateAll(ss => ss.flatMap(s => {
    const bow = getComputedStyle(s, "::after");
    const bottom = s.getBoundingClientRect().bottom - parseFloat(bow.bottom);
    const clip = Math.min(s.closest(".tbox-text")!.getBoundingClientRect().bottom, s.closest(".tbox")!.getBoundingClientRect().bottom);
    return bottom > clip ? [{ syllable: s.textContent, clippedBy: bottom - clip, size: getComputedStyle(s).fontSize }] : [];
  }))).toEqual([]);
}

/** Enter the current book's workshop if it is being read. */
export async function openWorkshop(page: Page) {
  await bookOpen(page);
  if (await page.locator("#editBookBtn").isVisible()) {
    await page.click("#editBookBtn");
    await page.click("#openWorkshopBtn");
  }
}

/** Return from preparing the selected page to reading it. */
export async function readBook(page: Page) {
  await bookOpen(page);
  await closeBookOptions(page);
  if (await page.locator("#readBookBtn").isVisible()) await page.click("#readBookBtn");
}

/** Wait until a book is shown: opening one first reads its pages from storage, and isVisible() does not wait. */
async function bookOpen(page: Page) {
  await expect(page.locator("#app")).toBeVisible();
}

/** Open the check view of the selected page, its photo and its text, through its Check text action (#208). */
export async function checkText(page: Page) {
  await openWorkshop(page);
  if (!await checkViewOpen(page)) await page.click("#checkTextBtn");
  await expect(page.locator("#text")).toBeVisible();
}

/** Whether the check view is open now. Its actions tell, not the text: a page still waiting for its text has none. */
const checkViewOpen = (page: Page) => page.locator("#checkActions").isVisible();

/** Leave the check view for the finished page, still in the workshop. */
export async function leaveCheck(page: Page) {
  if (await checkViewOpen(page)) await page.click("#checkTextBtn");
  await expect(page.locator("#checkActions")).toBeHidden();
  await expect(page.locator("#reader")).toBeVisible();
}

/** After new photos the app opens the first of them for checking (#209): wait for that, then go back to the book. */
export async function leaveNewPages(page: Page) {
  await expect(page.locator("#checkActions")).toBeVisible();
  await leaveCheck(page);
}

/** Wait until the page in the check view has been recognised and its text can be edited. */
export async function waitForEditor(page: Page) {
  await expect(page.locator("#text")).toBeVisible({ timeout: 200_000 });
  await expect(page.locator("#text")).toBeEnabled();
}

/** Choose an action from the workshop's "Book ⋯" menu (#206). Delete book asks to be chosen twice. */
export async function bookAction(page: Page, id: "exportBtn" | "pdfBtn" | "reprocessBookBtn" | "bookSettingsBtn" | "bookReadingSetupBtn" | "tipsBtn" | "delBookBtn") {
  await openWorkshop(page);
  if (await page.locator("#bookMenu").isHidden()) await page.click("#bookMenuBtn");
  await page.click(`#${id}`);
}

/** Choose a tool for the selected page, optionally selecting another page first. */
export async function pageAction(page: Page, id: string, index?: number) {
  await openWorkshop(page);
  if (index !== undefined) await page.locator(".thumb").nth(index).locator("> button").first().click();   // "Save again" can stand beside it.
  if (await page.locator("#pageMenu").isHidden()) await page.click("#pageMenuBtn");
  await page.click(`#${id}`);
}

/**
 * Device storage refuses writes of pages, or of books, until `storageWorks()` is called, as when the device is
 * full. `kinds` says what it refuses: to store (put), to delete, or both.
 */
export async function failWrites(page: Page, store: "pages" | "books" | "all" = "pages", kinds: ("put" | "delete")[] = ["put"]) {
  await page.evaluate(({ store, kinds }) => {
    const state = { failing: true };
    for (const kind of kinds) {
      const original = IDBObjectStore.prototype[kind] as (this: IDBObjectStore, ...args: unknown[]) => IDBRequest;
      Object.assign(IDBObjectStore.prototype, { [kind](this: IDBObjectStore, ...args: unknown[]) {
        if (state.failing && (store === "all" || this.name === store)) throw new DOMException("The device is full.", "QuotaExceededError");
        return original.apply(this, args);
      } });
    }
    Object.assign(window, { storageWorks: () => { state.failing = false; } });
  }, { store, kinds });
}
/** Let writes succeed again after failWrites(). */
export const storageWorks = (page: Page) => page.evaluate(() => (window as unknown as { storageWorks: () => void }).storageWorks());

/**
 * Hold a storage transaction open to reproduce slow device storage; returns a function that releases it. A second
 * hold waits behind what was to be stored before it: once it is `active`, all of that is stored.
 */
export async function holdStorage(page: Page) {
  const hold = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open("laesehjaelper", 1); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
    });
    const state = { release: false, finished: false, active: false };
    const holds = ((window as unknown as Partial<Held>).heldStorage ??= []);
    const tx = db.transaction(["books", "pages"], "readwrite");
    const keepOpen = () => { tx.objectStore("pages").get("held").onsuccess = () => { state.active = true; if (!state.release) keepOpen(); }; };
    keepOpen();
    tx.oncomplete = () => { state.finished = true; db.close(); };
    return holds.push(state) - 1;
  });
  type Held = { heldStorage: { release: boolean; finished: boolean; active: boolean }[] };
  const release = async () => {
    await page.evaluate(hold => { (window as unknown as Held).heldStorage[hold].release = true; }, hold);
    await page.waitForFunction(hold => (window as unknown as Held).heldStorage[hold].finished, hold);
  };
  const active = async () => { await page.waitForFunction(hold => (window as unknown as Held).heldStorage[hold].active, hold); };
  return Object.assign(release, { active });
}

/** The browser cannot turn a picture into a file, as when it is short of memory. */
export const failEncoding = (page: Page) => page.evaluate(() => { HTMLCanvasElement.prototype.toBlob = done => done(null); });
/** Making pictures ready for saving waits until `encodingGoesOn()` is called. */
export const holdEncoding = (page: Page) => page.evaluate(() => {
  const toBlob = HTMLCanvasElement.prototype.toBlob, waiting: (() => void)[] = [];
  HTMLCanvasElement.prototype.toBlob = function (...args) { waiting.push(() => toBlob.apply(this, args)); };
  Object.assign(window, { encodingGoesOn: () => { HTMLCanvasElement.prototype.toBlob = toBlob; for (const go of waiting) go(); } });
});
export const encodingGoesOn = (page: Page) => page.evaluate(() => (window as unknown as { encodingGoesOn: () => void }).encodingGoesOn());

/** A stored book with every page row that belongs to it, also those its list does not name. Pictures come as their size in bytes. */
export async function storedRows(page: Page, bookId = "recognised") {
  return page.evaluate(async bookId => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open("laesehjaelper", 1);
      r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
    });
    const tx = db.transaction(["books", "pages"]);
    const book = tx.objectStore("books").get(bookId), pages = tx.objectStore("pages").index("book").getAll(bookId);
    await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); });
    db.close();
    interface Row { id: string; text: string; status: string; lang: string; checked?: boolean; deleted?: { until: number }; question?: string; recognition?: string; paras?: { place?: object }[] | null; inputBlob: number | null; photoBlob: number | null; cleanBlob: number | null }
    const size = (r: Record<string, unknown>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v instanceof Blob ? v.size : v])) as unknown as Row;
    return {
      book: book.result as { title: string; lang?: string; pageIds: string[]; lastPage: number; cover: string | null; revision?: string } | undefined,
      rows: Object.fromEntries(pages.result.map(r => [r.id as string, size(r)])),
    };
  }, bookId);
}
/** The same address in a second tab of the browser. */
export async function otherTab(page: Page) {
  const other = await page.context().newPage();
  await other.goto(page.url());
  return other;
}
/**
 * Counts what this tab has tried to store: `attempts()` waits until one more transaction that may write has ended
 * than when it was last asked, whatever became of it.
 */
export async function watchAttempts(page: Page) {
  await page.evaluate(() => {
    const transaction = IDBDatabase.prototype.transaction, state = { ended: 0 };
    IDBDatabase.prototype.transaction = function (...args) {
      const tx = transaction.apply(this, args);
      if (tx.mode === "readwrite") for (const end of ["complete", "abort"]) tx.addEventListener(end, () => { state.ended++; });
      return tx;
    };
    Object.assign(window, { attempts: state });
  });
  const ended = () => page.evaluate(() => (window as unknown as { attempts: { ended: number } }).attempts.ended);
  let seen = 0;
  return async () => { await expect.poll(ended).toBeGreaterThan(seen); seen = await ended(); };
}
/** The book this tab asks the device for next: resolves once it has been asked for, also while the device holds it back. */
export async function watchRead(page: Page) {
  await page.evaluate(() => {
    const transaction = IDBDatabase.prototype.transaction;
    Object.assign(window, { asked: false });
    IDBDatabase.prototype.transaction = function (...args) {
      if ((args[1] ?? "readonly") === "readonly" && [args[0]].flat().includes("pages")) Object.assign(window, { asked: true });
      return transaction.apply(this, args);
    };
  });
  return async () => { await page.waitForFunction(() => (window as unknown as { asked: boolean }).asked); };
}
/** Pictures for laying out an export are not ready until the returned function is called. */
export async function holdLayout(page: Page) {
  await page.evaluate(() => {
    const decode = HTMLImageElement.prototype.decode, held = { reached: false, go: () => {} }, gate = new Promise<void>(resolve => { held.go = resolve; });
    HTMLImageElement.prototype.decode = async function () { held.reached = true; await gate; return decode.call(this); };
    Object.assign(window, { layout: held });
  });
  type Held = { layout: { reached: boolean; go: () => void } };
  const release = () => page.evaluate(() => (window as unknown as Held).layout.go());
  return Object.assign(release, { reached: async () => { await page.waitForFunction(() => (window as unknown as Held).layout.reached); } });
}
/** Errors nobody has caught, for a test to compare with none. */
export function pageErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", e => { errors.push(e.message); });
  return errors;
}
/**
 * Drawing a page fails once: "at the start", or "at the photo", when the text field is on screen again but still has
 * what was in it before. `failed()` waits until that has happened.
 */
export async function failDrawing(page: Page, where: "at the start" | "at the photo") {
  await page.evaluate(where => {
    const fail = () => { Object.assign(window, { drawing: "failed" }); throw new Error("Nothing can be drawn"); };
    if (where === "at the photo") {
      const img = document.querySelector<HTMLImageElement>("#origImg")!;
      Object.defineProperty(img, "src", { configurable: true, set() { Reflect.deleteProperty(img, "src"); fail(); } });
      return;
    }
    const { setAttribute } = Element.prototype;
    Element.prototype.setAttribute = function (...args) {
      if (this.id !== "phraseToggle") { setAttribute.apply(this, args); return; }
      Element.prototype.setAttribute = setAttribute; fail();
    };
  }, where);
  return { failed: async () => { await page.waitForFunction(() => "drawing" in window); } };
}
/** Whether the browser asks before the tab is closed or reloaded: it does when the page cancels "beforeunload". */
export const asksBeforeLeaving = (page: Page) => page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
/** Nothing an adult made is still on its way to the device, or could not be stored. */
export const allSaved = (page: Page) => expect.poll(() => asksBeforeLeaving(page)).toBe(false);
/** The adult comes back to this tab. Playwright does not send these events when tabs change. */
export const comeBack = (page: Page) => page.evaluate(() => { document.dispatchEvent(new Event("visibilitychange")); window.dispatchEvent(new Event("focus")); });
/** The browser cannot make a file of this picture (#285): of the photo itself, or of the page cut out of it and its cleaned background. */
export async function failPicture(page: Page, picture: "photo" | "page", how: "nothing" | "an error", times = Number.POSITIVE_INFINITY) {
  await page.evaluate(({ photo, throws, times }) => {
    const toBlob = HTMLCanvasElement.prototype.toBlob, state = { failed: 0, works: false };
    HTMLCanvasElement.prototype.toBlob = function (done, type, quality) {
      if (state.works || state.failed >= times || quality !== (photo ? 0.8 : 0.85)) { toBlob.call(this, done, type, quality); return; }
      state.failed++;
      if (throws) throw new Error("No memory"); else done(null);
    };
    Object.assign(window, { pictures: state });
  }, { photo: picture === "photo", throws: how === "an error", times: Math.min(times, 1e9) });
  type State = { pictures: { failed: number; works: boolean } };
  return {
    failed: () => page.waitForFunction(() => (window as unknown as State).pictures.failed > 0),
    works: () => page.evaluate(() => { (window as unknown as State).pictures.works = true; }),
  };
}
/** Accept the page found in the chosen photo, so that photo and page are two pictures. */
export async function acceptFoundPage(page: Page) {
  await expect(page.locator("#cropMsg")).toContainText("Siden er fundet", { timeout: 120_000 });
  await page.click("#cropOk");
}
/**
 * Recognition that finds one line of text on the page, so that the page gets a cleaned background. With `held`, each
 * page waits until `readOn()`.
 */
export async function lineRecognition(page: Page, text: string, held = false) {
  await page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body: `
    const words = ${JSON.stringify(text)}.split(" ").map((text, i) => ({ text, confidence: 97, bbox: { x0: 100 + i * 110, y0: 100, x1: 200 + i * 110, y1: 130 } }));
    const line = { text: ${JSON.stringify(text)}, bbox: { x0: 100, y0: 100, x1: words.at(-1).bbox.x1, y1: 130 }, words };
    window.held = ${held};
    window.Tesseract = { createWorker: async () => ({ setParameters: async () => {}, recognize: async (image, options) => {
      if (window.held) await new Promise(resolve => { window.readOn = () => { window.held = false; resolve(); }; });
      return { data: { text: line.text, blocks: options.rotateAuto ? [{ paragraphs: [{ lines: [line] }] }] : [] } };   // Found in the first pass only.
    } }) };` }));
  return async () => { await page.waitForFunction(() => "readOn" in window); await page.evaluate(() => { (window as unknown as { readOn: () => void }).readOn(); }); };
}

/** side-eng.jpg is shown with new text, and the old text is gone from the meadow it stood on. */
export async function expectMeadowUnderText(page: Page) {
  // Where the old text was, the cleaned page should show the meadow, as on the same page without text.
  const plain = `data:image/jpeg;base64,${fs.readFileSync(fixture("side-eng-uden-tekst.jpg")).toString("base64")}`;
  const diff = await page.evaluate(async plain => {
    const load = (src: string) => new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
    const clean = await load(document.querySelector<HTMLImageElement>("#reader .pageview img")!.src), ref = await load(plain);
    const W = clean.naturalWidth, H = clean.naturalHeight;
    const pixels = (img: HTMLImageElement) => {
      const c = document.createElement("canvas"); c.width = W; c.height = H;
      const x = c.getContext("2d")!; x.drawImage(img, 0, 0, W, H);
      return x.getImageData(0, 0, W, H).data;
    };
    const a = pixels(clean), b = pixels(ref), el = document.querySelector<HTMLElement>("#reader .pageview .tbox")!;
    const pc = (v: string) => parseFloat(v) / 100;
    const x0 = Math.round(pc(el.style.left) * W), y0 = Math.round(pc(el.style.top) * H);
    const x1 = x0 + Math.round(pc(el.style.width) * W), y1 = y0 + Math.round(pc(el.style.height) * H);
    let s = 0, n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * W + x) * 4;
      s += (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])) / 3; n++;
    }
    return s / n;
  }, plain);
  expect(diff).toBeLessThan(15);   // Painting it over with one colour gave 35.
}
