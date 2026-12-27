import { expect, test } from "./fixtures";
import fs from "node:fs";
import { allSaved, asksBeforeLeaving, pageAction, bookAction, checkText, failEncoding, failWrites, fixture, fresh, holdStorage, openRecognisedBook, openWorkshop, otherTab, setUiLanguage, storageWorks, storedPages } from "./helpers";
import { PASSES } from "../../src/ocr-readings";

test.use({ serviceWorkers: "block" });

async function fakeRecognition(page: import("@playwright/test").Page, failAt = 0, hold = false) {
  await page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body: `
    window.batchCalls = [];
    window.Tesseract = { createWorker: async () => ({ setParameters: async () => {}, recognize: async image => {
      window.batchCalls.push({ width: image.width, height: image.height });
      const n = window.batchCalls.length;
      if (${hold} && n === 1) await new Promise(resolve => window.batchRelease = resolve);
      if (n === ${failAt}) throw new Error('Test photo failure');
      return { data: { text: 'Ny original tekst.', blocks: null } };
    } }) };
  ` }));
}

async function seedBatch(page: import("@playwright/test").Page, photoName?: string) {
  await fresh(page);
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg", "side-da.jpg", "side-da.jpg"]);
  const photo = photoName && photoName !== "blank" ? fs.readFileSync(fixture(photoName)).toString("base64") : photoName;
  await page.evaluate(async photo => {
    const db = await new Promise<IDBDatabase>(resolve => { const r = indexedDB.open("laesehjaelper", 1); r.onsuccess = () => resolve(r.result); });
    const tx = db.transaction("pages", "readwrite"), store = tx.objectStore("pages");
    const r = store.getAll();
    r.onsuccess = () => r.result.forEach((p, i) => {
      if (i < 2) p.manualEdits = i === 1;
      p.lang = ["da", "de", "en", "de"][i];
      if (i === 3) { p.photoBlob = null; p.inputBlob = null; }
      if (i === 0 && photo) {
        let b64 = photo;
        if (photo === "blank") {
          const canvas = document.createElement("canvas"); canvas.width = 1200; canvas.height = 1600;
          const ctx = canvas.getContext("2d")!; ctx.fillStyle = "white"; ctx.fillRect(0, 0, 1200, 1600);
          b64 = canvas.toDataURL("image/jpeg").split(",")[1];
          p.corners = { corners: [[60, 70], [1130, 80], [1120, 1500], [50, 1490]], mids: [[595, 60], [1125, 790], [585, 1510], [55, 780]] };
          p.ocrRegions = [{ x0: 0, y0: 0.85, x1: 1, y1: 1 }];
        }
        p.photoBlob = new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], { type: "image/jpeg" });
      }
      p.question = "En egen prøvefråga";
      store.put(p);
    });
    await new Promise<void>(resolve => { tx.oncomplete = () => resolve(); }); db.close();
  }, photo);
  await page.goto("/"); await page.locator(".book").click();
  // The book opens asynchronously. Until it does, the language switch is still on the shelf header
  // and disappears into the closed settings while being clicked.
  await expect(page.locator("#app")).toBeVisible();
  await setUiLanguage(page, "en");
  await openWorkshop(page);
}

test("Book recognition previews protected and missing pages and resets explicit inclusion", async ({ page }) => {
  await seedBatch(page);
  await bookAction(page, "reprocessBookBtn");
  const dialog = page.locator("#bookRecognition");
  await expect(dialog).toBeVisible();
  await expect(page.locator("#batchIncludeManual")).not.toBeChecked();
  await expect(page.locator("#batchPlan")).toContainText("1 to process · 2 protected · 1 without source photos");
  await page.locator("#batchIncludeManual").check();
  await expect(page.locator("#batchPlan")).toContainText("3 to process · 0 protected · 1 without source photos");
  await expect(dialog).toContainText("replaces manual text corrections");
  await page.keyboard.press("Escape");
  await bookAction(page, "reprocessBookBtn");
  await expect(page.locator("#batchIncludeManual")).not.toBeChecked();
});

test("Book recognition replaces only eligible pages and saves their identity and manual protection", async ({ page }) => {
  await fakeRecognition(page);
  await seedBatch(page);
  const before = await storedPages(page);
  await bookAction(page, "reprocessBookBtn"); await page.click("#batchStart");
  await expect(page.locator("#batchProgress")).toContainText("1 succeeded · 0 failed", { timeout: 3000 });
  await page.click("#batchClose");
  await page.goto("/"); await page.locator(".book").click();
  await expect(page.locator("#reader")).toContainText("Ny original tekst.");
  const after = await storedPages(page);
  expect(after.map(p => p.id)).toEqual(before.map(p => p.id));
  expect(after.slice(1)).toEqual(before.slice(1));
  const metadata = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>(resolve => { const r = indexedDB.open("laesehjaelper", 1); r.onsuccess = () => resolve(r.result); });
    const r = db.transaction("pages").objectStore("pages").getAll();
    const records = await new Promise<{ lang: string; question: string }[]>(resolve => { r.onsuccess = () => resolve(r.result); });
    db.close(); return records.map(p => ({ lang: p.lang, question: p.question }));
  });
  expect(metadata).toEqual(["da", "de", "en", "de"].map(lang => ({ lang, question: "En egen prøvefråga" })));
  await openWorkshop(page); await checkText(page);
  await page.fill("#text", "En manuel original rettelse.");
  await page.goto("/"); await page.locator(".book").click(); await openWorkshop(page);
  await bookAction(page, "reprocessBookBtn");
  await expect(page.locator("#batchPlan")).toContainText("0 to process · 3 protected");
});

test("Explicit inclusion continues after a failed page and keeps its existing result", async ({ page }) => {
  await fakeRecognition(page, PASSES + 1);   // The first pass over the second page.
  await seedBatch(page);
  const before = await storedPages(page);
  await bookAction(page, "reprocessBookBtn"); await page.locator("#batchIncludeManual").check(); await page.click("#batchStart");
  // Two recognised pages and a failure: on a slow shared CI runner with coverage this exceeds 3 s.
  await expect(page.locator("#batchProgress")).toContainText("2 succeeded · 1 failed", { timeout: 10000 });
  await expect(page.locator("#batchIncludeManual")).not.toBeChecked({ timeout: 1500 });
  await expect(page.locator("#batchResults")).toContainText("Page 2: Failed; previous content kept");
  const after = await storedPages(page);
  expect(after.map(p => p.text)).toEqual(["Ny original tekst.", before[1].text, "Ny original tekst.", before[3].text]);
  expect(after.map(p => p.status)).toEqual(["done", "done", "done", "done"]);
  expect(after.map(p => p.id)).toEqual(before.map(p => p.id));
  await page.click("#batchClose"); await bookAction(page, "reprocessBookBtn");
  await expect(page.locator("#batchResults")).toContainText("Page 2: Failed; previous content kept", { timeout: 1500 });
});

test("A replaced page the device refused is not stored later with another change", async ({ page }) => {
  await fakeRecognition(page); await seedBatch(page);
  const before = await storedPages(page);
  await bookAction(page, "reprocessBookBtn"); await failWrites(page); await page.click("#batchStart");
  await expect(page.locator("#batchResults")).toContainText("Page 1: Failed; previous content kept", { timeout: 10_000 });
  await storageWorks(page); await page.click("#batchClose");
  await expect(page.locator(".thumb .unsaved"), "nothing waits").toHaveCount(0);
  await page.fill("#bookTitle", "A new title");
  await expect.poll(() => page.evaluate(() => window.dispatchEvent(new Event("beforeunload", { cancelable: true })))).toBe(true);
  expect(await storedPages(page)).toEqual(before);
});

test("Cancellation finishes the current page and leaves remaining pages untouched", async ({ page }) => {
  await fakeRecognition(page, 0, true); await seedBatch(page);
  const before = await storedPages(page);
  await bookAction(page, "reprocessBookBtn"); await page.locator("#batchIncludeManual").check(); await page.click("#batchStart");
  await page.waitForFunction(() => "batchRelease" in window);
  await page.click("#batchCancel");
  await expect(page.locator("#batchCancel")).toBeDisabled();
  await page.evaluate(() => { if ("batchRelease" in window) (window.batchRelease as () => void)(); });
  await expect(page.locator("#batchStart")).toBeVisible();
  await expect(page.locator("#batchProgress")).toContainText("Cancelled", { timeout: 1500 });
  await expect(page.locator("#batchProgress")).toContainText("1 succeeded · 0 failed · 0 changed or deleted · 2 remaining");
  expect((await storedPages(page)).slice(1)).toEqual(before.slice(1));
});

test("Single-page recognition establishes a protected-edit history that survives reopening", async ({ page }) => {
  await fakeRecognition(page); await seedBatch(page);
  await page.locator("#thumbs .thumb > button").nth(2).click();
  await checkText(page); await pageAction(page, "reocrBtn");
  await expect(page.locator("#text")).toHaveValue("Ny original tekst.");
  await page.reload();
  await bookAction(page, "reprocessBookBtn");
  await expect(page.locator("#batchPlan")).toContainText("2 to process · 1 protected");
});

test("Automatic page detection straightens the stored original without visiting the crop dialog", async ({ page }) => {
  await fakeRecognition(page); await seedBatch(page, "foto-curved-auto.jpg");
  await bookAction(page, "reprocessBookBtn"); await page.locator("#batchDetect").check(); await page.click("#batchStart");
  await expect(page.locator("#batchProgress")).toContainText("1 succeeded · 0 failed", { timeout: 10000 });
  expect((await storedPages(page))[0].corners).toBe(true);
  await expect(page.locator("#crop")).toBeHidden();
  await page.click("#batchClose"); await page.reload(); await openWorkshop(page); await checkText(page);
  await pageAction(page, "recropBtn");
  await expect(page.locator("#crop")).toBeVisible();
  await expect(page.locator("#cropPoly")).toHaveAttribute("d", /Q/);
});

test("A page the whole-book recognition cut out again is shown from its file when no other picture can be made", async ({ page }) => {
  await fakeRecognition(page); await seedBatch(page, "foto-curved-auto.jpg"); await checkText(page);
  const shown = () => page.locator("#origImg").evaluate((img: HTMLImageElement) => [img.src, img.naturalWidth] as const);
  const [before] = await shown();
  await page.evaluate(() => {
    const { toDataURL } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.toDataURL = function (...args) { if (args[1] === 0.88) throw new Error("No memory"); return toDataURL.apply(this, args); };
  });
  await bookAction(page, "reprocessBookBtn"); await page.locator("#batchDetect").check(); await page.click("#batchStart");
  await expect(page.locator("#batchProgress")).toContainText("1 succeeded · 0 failed", { timeout: 10000 });
  await page.click("#batchClose");
  await expect(page.locator("#text")).toHaveValue("Ny original tekst.");
  const read = await page.evaluate(() => (window as unknown as { batchCalls: { width: number }[] }).batchCalls[0].width);
  await expect.poll(async () => (await shown())[1], "the page as it was read").toBe(read);
  expect((await shown())[0]).not.toBe(before);
});

test("Automatic detection keeps the existing crop and the excluded areas when no page is found", async ({ page }) => {
  // Nobody looks at the frame while a whole book is read again.
  const kept = () => page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>(resolve => { const r = indexedDB.open("laesehjaelper", 1); r.onsuccess = () => resolve(r.result); });
    const tx = db.transaction(["books", "pages"]), books = tx.objectStore("books").getAll(), pages = tx.objectStore("pages").getAll();
    await new Promise<void>(resolve => { tx.oncomplete = () => resolve(); }); db.close();
    const p = pages.result.find(p => p.id === books.result[0].pageIds[0]);
    const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", await (p.inputBlob as Blob).arrayBuffer()));
    return { corners: p.corners, ocrRegions: p.ocrRegions, input: [...bytes].join() };
  });
  await fakeRecognition(page); await seedBatch(page, "blank");
  const before = await kept();
  expect(before.corners.corners).toHaveLength(4);
  expect(before.ocrRegions).toHaveLength(1);
  await bookAction(page, "reprocessBookBtn"); await page.locator("#batchDetect").check();
  await page.locator("#batchIncludeManual").check();   // Pages with excluded areas are protected otherwise.
  await page.click("#batchStart");
  await expect(page.locator("#batchProgress")).toContainText("3 succeeded · 0 failed", { timeout: 20000 });
  await expect(page.locator("#batchResults")).toContainText("No page found; existing crop kept", { timeout: 1500 });
  expect((await storedPages(page))[0].text).toBe("Ny original tekst.");
  expect(await kept()).toEqual(before);
});

for (const action of ["edit", "delete"] as const) {
  test(`A running book job cannot overwrite a newer ${action}`, async ({ page }) => {
    await fakeRecognition(page, 0, true); await seedBatch(page);
    await bookAction(page, "reprocessBookBtn"); await page.click("#batchStart");
    await page.waitForFunction(() => "batchRelease" in window);
    await page.click("#batchClose");
    await expect(page.locator("#reader")).toContainText("Søren");
    if (action === "edit") {
      await checkText(page); await page.fill("#text", "Min nyere originale rettelse.");
    } else {
      await pageAction(page, "deletePageBtn", 0);
      await expect(page.locator("#thumbs .thumb")).toHaveCount(3);
    }
    await page.evaluate(() => { if ("batchRelease" in window) (window.batchRelease as () => void)(); });
    await expect(page.locator("#batchNotice")).toContainText("0 succeeded · 0 failed · 1 changed or deleted", { timeout: 3000 });
    await page.reload();
    if (action === "edit") await expect(page.locator("#reader")).toContainText("Min nyere originale rettelse.");
    else expect((await storedPages(page)).map(p => p.id)).toEqual(["recognised-1", "recognised-2", "recognised-3"]);
  });
}

for (const action of ["edit", "delete"] as const) {
  test(`A book job cannot overwrite a newer ${action} from another tab, and stops`, { tag: "@outdated" }, async ({ page }) => {
    await fakeRecognition(page, 0, true); await seedBatch(page);
    await bookAction(page, "reprocessBookBtn"); await page.click("#batchStart");
    await page.waitForFunction(() => "batchRelease" in window);
    const other = await page.context().newPage();
    await other.goto(page.url()); await openWorkshop(other);
    if (action === "edit") {
      await checkText(other); await other.fill("#text", "Min originale rettelse fra en anden fane.");
      await expect.poll(async () => (await storedPages(page))[0].text).toBe("Min originale rettelse fra en anden fane.");
    } else {
      await pageAction(other, "deletePageBtn", 0);
      await expect.poll(async () => (await storedPages(page)).map(p => p.id)).toEqual(["recognised-1", "recognised-2", "recognised-3"]);
    }
    await page.evaluate(() => { if ("batchRelease" in window) (window.batchRelease as () => void)(); });
    await expect(page.locator("#outdatedTitle")).toBeFocused();
    await expect(page.locator("#bookRecognition")).toBeHidden();
    await page.reload();
    if (action === "edit") await expect(page.locator("#reader")).toContainText("Min originale rettelse fra en anden fane.");
    else expect((await storedPages(page)).map(p => p.id)).toEqual(["recognised-1", "recognised-2", "recognised-3"]);
    await other.close();
  });
}

/** Every text this tab writes for a page from now on, also one that is written over later. */
async function watchTexts(page: import("@playwright/test").Page, id: string) {
  await page.evaluate(id => {
    const { put } = IDBObjectStore.prototype, written: string[] = [];
    IDBObjectStore.prototype.put = function (value, ...key) { if (value.id === id) written.push(value.text); return put.call(this, value, ...key); };
    Object.assign(window, { written });
  }, id);
  return () => page.evaluate(() => (window as unknown as { written: string[] }).written);
}
const pagesRead = (page: import("@playwright/test").Page) => page.evaluate(() => (window as unknown as { batchCalls?: unknown[] }).batchCalls?.length ?? 0);

for (const change of ["correction", "moved text box"] as const) {
  test(`A ${change} made while a starting book job still asks for the version is not overwritten`, async ({ page }) => {
    await fakeRecognition(page); await seedBatch(page);
    const other = await otherTab(page); await openWorkshop(page);
    const before = (await storedPages(page)).map(p => p.text), written = await watchTexts(page, "recognised-0");
    await bookAction(page, "reprocessBookBtn"); await page.locator("#batchIncludeManual").check();
    const slow = await holdStorage(other); await slow.active();
    expect(await asksBeforeLeaving(page)).toBe(false);
    await page.click("#batchStart");
    expect.soft(await asksBeforeLeaving(page), "the work would be lost with the tab from here on").toBe(true);
    await page.click("#batchClose");
    if (change === "correction") { await checkText(page); await page.fill("#text", "Adult newer correction"); } else {
      await pageAction(page, "moveBtn"); await expect(page.locator("#reader .grip").first()).toBeVisible();
      const at = (await page.locator("#reader .tbox").first().boundingBox())!;
      await page.mouse.move(at.x + 20, at.y + 10); await page.mouse.down(); await page.mouse.move(at.x + 50, at.y + 40, { steps: 4 }); await page.mouse.up();
    }
    await slow();
    await expect(page.locator("#batchNotice")).toContainText("2 succeeded · 0 failed · 1 changed or deleted", { timeout: 10_000 });
    await allSaved(page);
    const expected = change === "correction" ? "Adult newer correction" : before[0];
    expect((await written()).filter(text => text !== expected), "nothing else was ever stored for it").toEqual([]);
    await page.reload(); await openWorkshop(page);
    expect((await storedPages(page)).slice(0, 3).map(p => p.text)).toEqual([expected, "Ny original tekst.", "Ny original tekst."]);
    await expect(page.locator("#reader")).toContainText(change === "correction" ? "Adult newer correction" : "Søren");
  });
}

test("A book job cancelled while it still asks for the version reads no page", async ({ page }) => {
  await fakeRecognition(page); await seedBatch(page);
  const other = await otherTab(page), before = await storedPages(page);
  await bookAction(page, "reprocessBookBtn");
  const slow = await holdStorage(other); await slow.active();
  await page.click("#batchStart"); await page.click("#batchCancel");
  await slow();
  await expect(page.locator("#batchProgress")).toContainText("0 succeeded · 0 failed · 0 changed or deleted", { timeout: 10_000 });
  await expect(page.locator("#batchStart")).toBeVisible();
  await allSaved(page);   // Every way out ends the protection.
  expect([await pagesRead(page), await storedPages(page)]).toEqual([0, before]);
});

test("A page edited before its turn is skipped while other eligible pages continue", async ({ page }) => {
  await fakeRecognition(page, 0, true); await seedBatch(page);
  await bookAction(page, "reprocessBookBtn"); await page.locator("#batchIncludeManual").check(); await page.click("#batchStart");
  await page.waitForFunction(() => "batchRelease" in window); await page.click("#batchClose");
  await page.locator("#thumbs .thumb > button").nth(1).click();
  await checkText(page); await page.fill("#text", "Meine neuere eigene Korrektur.");
  await page.evaluate(() => { if ("batchRelease" in window) (window.batchRelease as () => void)(); });
  await expect(page.locator("#batchNotice")).toContainText("2 succeeded · 0 failed · 1 changed or deleted", { timeout: 5000 });
  expect((await storedPages(page)).slice(0, 3).map(p => p.text)).toEqual(["Ny original tekst.", "Meine neuere eigene Korrektur.", "Ny original tekst."]);
});

test("Single-page recognition waits for all of a book job's passes before using the shared worker slot", async ({ page }) => {
  await page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body: `
    window.scheduledPasses = [];
    window.Tesseract = { createWorker: async languages => {
      const language = languages[0].code;
      return {
        setParameters: async () => {},
        recognize: async () => {
          window.scheduledPasses.push(language);
          if (window.scheduledPasses.length === 1) await new Promise(resolve => window.releaseBookPass = resolve);
          return { data: { text: language === 'eng' ? 'Single page result.' : 'Book page result.', blocks: null } };
        }
      };
    } };
  ` }));
  await seedBatch(page);
  await bookAction(page, "reprocessBookBtn"); await page.click("#batchStart");
  await page.waitForFunction(() => "releaseBookPass" in window);
  await page.click("#batchClose");
  await page.locator("#thumbs .thumb > button").nth(2).click();
  await pageAction(page, "reocrBtn");
  await expect(page.locator("#reader .status")).toContainText("Waiting for recognition");
  await page.evaluate(() => (window as unknown as { releaseBookPass: () => void }).releaseBookPass());
  await expect(page.locator("#reader")).toContainText("Single page result.");
  await expect(page.locator("#batchNotice")).toContainText("1 succeeded · 0 failed");
  expect(await page.evaluate(() => (window as unknown as { scheduledPasses: string[] }).scheduledPasses))
    .toEqual([...Array(PASSES).fill("dan"), ...Array(PASSES).fill("eng")]);
});

test("A book job cannot replace a page that an adult confirmed while it was being recognised", async ({ page }) => {
  await fakeRecognition(page, 0, true);
  await seedBatch(page);
  const before = (await storedPages(page))[0].text;
  await bookAction(page, "reprocessBookBtn"); await page.click("#batchStart");
  await page.waitForFunction(() => "batchRelease" in window);
  await page.click("#batchClose");
  await checkText(page);
  await page.waitForTimeout(600);   // Taps right after a page appears do not count.
  await page.click("#checkNext");
  await page.evaluate(() => (window as unknown as { batchRelease: () => void }).batchRelease());
  await expect(page.locator("#batchNotice")).toContainText("1 changed or deleted");
  await expect.poll(async () => (await storedPages(page)).slice(0, 1).map(p => [p.text, p.checked])).toEqual([[before, true]]);
});

test("A single-page job cannot overwrite a correction entered while recognition is pending", async ({ page }) => {
  await fakeRecognition(page, 0, true);
  await seedBatch(page);
  await checkText(page);
  await pageAction(page, "reocrBtn");
  await page.waitForFunction(() => "batchRelease" in window);
  // Enter the correction and release OCR in one browser task, before the editor's delayed redraw.
  await page.evaluate(() => {
    const input = document.getElementById("text") as HTMLTextAreaElement;
    input.value = "Min nyere originale rettelse.";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    (window as unknown as { batchRelease: () => void }).batchRelease();
  });
  await expect(page.locator("#text")).toBeVisible({ timeout: 2500 });
  await expect(page.locator("#text")).toHaveValue("Min nyere originale rettelse.");
  await expect.poll(async () => (await storedPages(page))[0]?.text).toBe("Min nyere originale rettelse.");
  await page.reload();
  await expect(page.locator("#reader")).toContainText("Min nyere originale rettelse.");
});

test("A single-page job queued behind a book job cannot overwrite a newer correction", async ({ page }) => {
  await fakeRecognition(page, 0, true);
  await seedBatch(page);
  await bookAction(page, "reprocessBookBtn"); await page.click("#batchStart");
  await page.waitForFunction(() => "batchRelease" in window);
  await page.click("#batchClose");
  await page.locator("#thumbs .thumb > button").nth(2).click();
  await checkText(page); await pageAction(page, "reocrBtn");
  await expect(page.locator("#reader .status")).toContainText("Waiting for recognition");
  await page.evaluate(() => {
    const input = document.getElementById("text") as HTMLTextAreaElement;
    input.value = "En nyere rettelse før sidens tur.";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    (window as unknown as { batchRelease: () => void }).batchRelease();
  });
  await expect(page.locator("#batchNotice")).toContainText("1 succeeded · 0 failed");
  await expect(page.locator("#text")).toBeVisible({ timeout: 2500 });
  await expect(page.locator("#text")).toHaveValue("En nyere rettelse før sidens tur.");
  expect(await page.evaluate(() => (window as unknown as { batchCalls: unknown[] }).batchCalls.length)).toBe(PASSES);
  await expect.poll(async () => (await storedPages(page))[2]?.text).toBe("En nyere rettelse før sidens tur.");
  await page.reload();
  await expect(page.locator("#reader")).toContainText("En nyere rettelse før sidens tur.");
});

for (const action of ["recropBtn", "replacePhotoBtn"] as const) {
  test(`Recognising the whole book keeps the text and pictures the device has when new ones cannot be made ready (${action})`, async ({ page }) => {
    await fakeRecognition(page);
    await seedBatch(page);
    const stored = () => page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>(resolve => { const r = indexedDB.open("laesehjaelper", 1); r.onsuccess = () => resolve(r.result); });
      const r = db.transaction("pages").objectStore("pages").get("recognised-0");
      await new Promise(resolve => { r.onsuccess = resolve; }); db.close();
      const p = r.result as { text: string; inputBlob?: Blob; photoBlob?: Blob };
      return { text: p.text, crop: p.inputBlob?.size ?? 0, photo: p.photoBlob?.size ?? 0 };
    });
    const before = await stored();
    await pageAction(page, action, 0);
    if (action === "replacePhotoBtn") {
      const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click("#choosePagePhotoBtn")]);
      await chooser.setFiles(fixture("side-overskrift.jpg"));
    }
    await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
    await failEncoding(page); await failWrites(page);   // The new pictures reach neither a file nor the device.
    await page.click("#cropWhole");
    await expect(page.locator(".thumb .recognition").first()).toHaveText("Ready");
    await expect(page.locator(".thumb .unsaved")).toHaveCount(1);
    await storageWorks(page);
    await bookAction(page, "reprocessBookBtn");
    await page.click("#batchStart");
    await expect(page.locator("#batchResults")).toContainText("Page 1: Failed; previous content kept", { timeout: 10_000 });
    expect(Math.min(before.text.length, before.crop, before.photo)).toBeGreaterThan(0);
    expect(await stored()).toEqual(before);
  });
}
