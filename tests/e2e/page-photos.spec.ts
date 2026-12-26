import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { checkText, fixture, fresh, goShelf, holdStorage, openRecognisedBook, openWorkshop, pageAction, pageErrors, seedBooks, storedPages, storedRows, waitForText, leaveNewPages } from "./helpers";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => { await fresh(page); });

async function openOriginalBook(page: Page) {
  await seedBooks(page, [{ id: "photos", title: "Original book", texts: ["Første originale side.", "Anden originale side.", "Sidste originale side."] }]);
  await page.locator(".book").click();
  await openWorkshop(page);
}

/** Open the photo chooser of a page action and pick files, without cropping them yet. */
async function pickPhotos(page: Page, button: string, files: string[]) {
  const chooser = page.waitForEvent("filechooser");
  await pageAction(page, button.slice(1));
  await page.click("#choosePagePhotoBtn");
  await (await chooser).setFiles(files.map(fixture));
}

/** Accept the next photo in the crop dialog as it is. */
async function acceptCrop(page: Page) {
  await expect(page.locator("#crop")).toBeVisible();
  await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
  await page.click("#cropWhole");
}

async function choosePhoto(page: Page, button: string, files: string[]) {
  await pickPhotos(page, button, files);
  for (const _ of files) await acceptCrop(page);
}

/** Fake text recognition: every call waits until the test releases it, then returns "Page text <call>.". */
async function holdRecognition(page: Page) {
  await page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body: `
    window.ocrCalls = 0;
    window.ocrReleases = {};
    window.Tesseract = { createWorker: async () => ({
      setParameters: async () => {},
      recognize: async () => {
        const call = ++window.ocrCalls;
        await new Promise(resolve => { window.ocrReleases[call] = resolve; });
        return { data: { text: 'Page text ' + call + '.', blocks: [] } };
      }
    }) };
  ` }));
}
type Ocr = { ocrCalls: number; ocrReleases: Record<number, () => void> };

test("Reordering keeps the selected page and persists, with disabled end arrows", async ({ page }) => {
  await openOriginalBook(page);
  await page.click("#pageMenuBtn");
  await expect(page.locator("#pageEarlierBtn")).toBeDisabled();
  await page.keyboard.press("Escape");
  await page.locator(".thumb > button").last().click();
  await page.click("#pageMenuBtn");
  await expect(page.locator("#pageLaterBtn")).toBeDisabled();
  await page.keyboard.press("Escape");
  await pageAction(page, "pageEarlierBtn", 1);
  await expect(page.locator("#count")).toHaveText("1 / 3");
  await expect(page.locator("#reader")).toContainText("Anden originale side.");
  await expect.poll(async () => (await storedPages(page)).map(p => p.id)).toEqual(["photos-1", "photos-0", "photos-2"]);
  await page.reload();
  await expect(page.locator("#reader")).toContainText("Anden originale side.");
});

for (const [button, position] of [["#insertBeforeBtn", 1], ["#insertAfterBtn", 2]] as const) {
  test(`Inserts a missing photo ${position === 1 ? "before" : "after"} the selected page and saves the order`, async ({ page }) => {
    await openOriginalBook(page);
    await page.locator(".thumb > button").nth(1).click();
    await choosePhoto(page, button, ["side-da.jpg"]);
    await leaveNewPages(page);
    await waitForText(page);
    await expect(page.locator("#count")).toHaveText(`${position + 1} / 4`);
    await expect(page.locator("#reader")).toContainText("Pindsvinet");
    await expect.poll(async () => (await storedPages(page))[position]?.status).toBe("done");
    const records = await storedPages(page);
    expect(records.filter(p => p.id.startsWith("photos-")).map(p => p.id)).toEqual(["photos-0", "photos-1", "photos-2"]);
    expect(records[position].photo).toBe(true);
    await page.reload();
    await expect(page.locator("#count")).toHaveText(`${position + 1} / 4`);
    await expect(page.locator("#reader")).toContainText("Pindsvinet");
  });
}

test("Replacing a page photo keeps its identity and position and survives reload", async ({ page }) => {
  await openOriginalBook(page);
  await page.locator(".thumb > button").nth(1).click();
  const url = page.url();
  await choosePhoto(page, "#replacePhotoBtn", ["side-da.jpg"]);
  await waitForText(page);
  await expect(page.locator("#count")).toHaveText("2 / 3");
  await expect(page.locator("#reader")).toContainText("Pindsvinet");
  await expect(page).toHaveURL(url);
  await expect.poll(async () => (await storedPages(page))[1]?.status).toBe("done");
  const records = await storedPages(page);
  expect(records.map(p => p.id)).toEqual(["photos-0", "photos-1", "photos-2"]);
  expect(records[0].text).toBe("Første originale side.");
  expect(records[2].text).toBe("Sidste originale side.");
  expect(records[1].photo).toBe(true);
  await page.reload();
  await expect(page.locator("#reader")).toContainText("Pindsvinet");
  await expect(page.locator("#count")).toHaveText("2 / 3");
});

test("A broken replacement image leaves the existing page untouched", async ({ page }) => {
  await openOriginalBook(page);
  const chooser = page.waitForEvent("filechooser");
  await expect(page.locator("#replacePhotoBtn")).toBeEnabled();
  await pageAction(page, "replacePhotoBtn"); await page.click("#choosePagePhotoBtn");
  await (await chooser).setFiles({ name: "broken.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not an image") });
  await expect(page.locator("#toast")).toHaveText("Billedet kunne ikke åbnes.");
  await expect(page.locator("#reader")).toContainText("Første originale side.");
  expect((await storedPages(page)).map(p => p.id)).toEqual(["photos-0", "photos-1", "photos-2"]);
});

test("A superseded recognition job cannot write old text over the replacement photo", async ({ page }) => {
  await page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body: `
    window.ocrCalls = 0;
    window.ocrReleases = {};
    window.Tesseract = { createWorker: async () => ({
      setParameters: async () => {},
      recognize: async () => {
        const call = ++window.ocrCalls;
        if (call <= 3) await new Promise(resolve => { window.ocrReleases[call] = resolve; });
        return { data: { text: call === 1 ? 'Old page text.' : 'Replacement page text.', blocks: [] } };
      }
    }) };
  ` }));
  await page.reload();
  await page.setInputFiles("#file", fixture("side-da.jpg"));
  await acceptCrop(page);
  await leaveNewPages(page);
  await page.waitForFunction(() => (window as unknown as { ocrCalls: number }).ocrCalls === 1, undefined, { timeout: 20_000 });
  const original = await storedPages(page);
  await choosePhoto(page, "#replacePhotoBtn", ["side-overskrift.jpg"]);
  for (const call of [1, 2]) {
    await page.evaluate(call => (window as unknown as { ocrReleases: Record<number, () => void> }).ocrReleases[call](), call);
    await page.waitForFunction(call => (window as unknown as { ocrCalls: number }).ocrCalls === call + 1, call, { timeout: 20_000 });
  }
  const pending = await storedPages(page);
  expect(pending.map(p => p.id)).toEqual(original.map(p => p.id));
  expect(pending[0].status).toBe("wait");
  expect(pending[0].text).toBe("");
  await page.evaluate(() => (window as unknown as { ocrReleases: Record<number, () => void> }).ocrReleases[3]());
  await waitForText(page);
  await expect(page.locator("#reader")).toContainText("Replacement page text.");
  await expect.poll(async () => (await storedPages(page))[0]?.text).toBe("Replacement page text.");
  await page.reload();
  await expect(page.locator("#reader")).toContainText("Replacement page text.");
});

test("A cancelled photo chooser leaves the book unchanged and can be opened again", async ({ page }) => {
  await openOriginalBook(page);
  const chooser = page.waitForEvent("filechooser");
  await expect(page.locator("#replacePhotoBtn")).toBeEnabled();
  await pageAction(page, "replacePhotoBtn"); await page.click("#choosePagePhotoBtn");
  await (await chooser).setFiles([]);
  await expect(page.locator("#crop")).toBeHidden();
  await expect(page.locator("#reader")).toContainText("Første originale side.");
  expect((await storedPages(page)).map(p => p.id)).toEqual(["photos-0", "photos-1", "photos-2"]);
  await choosePhoto(page, "#replacePhotoBtn", ["side-da.jpg"]);
  await waitForText(page);
  await expect(page.locator("#reader")).toContainText("Pindsvinet");
});

test("Multiple inserted photos stay together in selection order", async ({ page }) => {
  await openOriginalBook(page);
  await choosePhoto(page, "#insertAfterBtn", ["side-da.jpg", "side-overskrift.jpg"]);
  await expect(page.locator("#count")).toHaveText("2 / 5");
  await expect.poll(async () => (await storedPages(page)).filter(p => p.status === "done").length, { timeout: 120_000 }).toBe(5);
  const records = await storedPages(page);
  expect(records[1].text).toContain("Pindsvinet");
  expect(records[2].text).toContain("Bjørnens");
  expect(records.filter(p => p.id.startsWith("photos-")).map(p => p.id)).toEqual(["photos-0", "photos-1", "photos-2"]);
  await page.reload();
  await expect(page.locator("#count")).toHaveText("2 / 5");
  await expect(page.locator("#reader")).toContainText("Pindsvinet");
});

test("A photo chosen after leaving a book cannot change another book", async ({ page }) => {
  await seedBooks(page, [
    { id: "a", title: "Book A", texts: ["Original page A."] },
    { id: "b", title: "Book B", texts: ["Original page B."] },
  ]);
  await page.locator(".book", { hasText: "Book A" }).click();
  await openWorkshop(page);
  const chooser = page.waitForEvent("filechooser");
  await pageAction(page, "replacePhotoBtn"); await page.click("#choosePagePhotoBtn");
  const dialog = await chooser;
  await goShelf(page);
  await expect(page.locator("#start")).toBeVisible();
  // Book B is still being read from storage when the photo arrives.
  const release = await holdStorage(page);
  try {
    await page.locator(".book", { hasText: "Book B" }).click();
    await dialog.setFiles(fixture("side-da.jpg"));
    await page.waitForTimeout(500); // Time to decode the photo, if it were taken.
    await expect(page.locator("#crop")).toBeHidden();
  } finally { await release(); }
  await expect(page.locator("#reader")).toContainText("Original page B.");
  await expect(page.locator("#crop")).toBeHidden();
  await expect(page.locator("#count")).toHaveText("1 / 1");
  await page.reload();
  await expect(page.locator("#reader")).toContainText("Original page B.");
  await goShelf(page);
  await page.locator(".book", { hasText: "Book A" }).click();
  await expect(page.locator("#reader")).toContainText("Original page A.");
});

test("While a batch is saving, the page list already shows every accepted photo", async ({ page }) => {
  await holdRecognition(page); // No recognition result may redraw the page list instead.
  await openOriginalBook(page);
  await page.locator(".thumb > button").nth(1).click();
  await pickPhotos(page, "#insertAfterBtn", ["side-da.jpg", "side-overskrift.jpg"]);
  await acceptCrop(page);
  await expect(page.locator("#cropMsg")).toContainText("Billede 2 af 2");
  const release = await holdStorage(page);
  try {
    await acceptCrop(page);
    await expect(page.locator("#crop")).toBeHidden();
    await expect(page.locator(".thumb")).toHaveCount(5);
    await expect(page.locator("#count")).toHaveText("3 / 5");
  } finally { await release(); }
  await expect.poll(async () => (await storedPages(page)).length).toBe(5);
});

test("Deleting a new page during a batch keeps the rest of the batch and a page selected", async ({ page }) => {
  await openOriginalBook(page);
  await page.locator(".thumb > button").nth(1).click();
  await pickPhotos(page, "#insertAfterBtn", ["side-da.jpg", "side-overskrift.jpg"]);
  const release = await holdStorage(page);
  try {
    await acceptCrop(page);
    await expect(page.locator("#crop")).toBeHidden();
    await pageAction(page, "deletePageBtn", 2);
  } finally { await release(); }
  await acceptCrop(page);
  await expect(page.locator("#count")).toHaveText("3 / 4");
  await expect(page.locator(".thumb > button.on")).toHaveCount(1);
  await expect.poll(async () => (await storedPages(page)).map(p => (p.id.startsWith("photos-") ? p.id : "new")))
    .toEqual(["photos-0", "photos-1", "new", "photos-2"]);
  await page.reload();
  await expect(page.locator("#count")).toHaveText("3 / 4");
});

test("Replacing the photo of a page that waits for recognition recognises it once", async ({ page }) => {
  await holdRecognition(page);
  await page.reload();
  await page.setInputFiles("#file", ["side-da.jpg", "side-overskrift.jpg"].map(fixture));
  await acceptCrop(page);
  await acceptCrop(page);
  // The first page is being recognised; the second waits in the queue when its photo is replaced.
  await page.waitForFunction(() => (window as unknown as Ocr).ocrCalls === 1);
  await page.locator(".thumb > button").nth(1).click();
  await choosePhoto(page, "#replacePhotoBtn", ["side-da.jpg"]);
  for (let call = 1; call <= 4; call++) {
    await page.waitForFunction(call => !!(window as unknown as Ocr).ocrReleases[call], call);
    await page.evaluate(call => (window as unknown as Ocr).ocrReleases[call](), call);
  }
  await expect.poll(async () => (await storedPages(page)).map(p => p.status)).toEqual(["done", "done"]);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as unknown as Ocr).ocrCalls)).toBe(4);
});

test("A replaced photo stays replaced when the previous photo was still being saved", async ({ page }) => {
  // Hold image encoding (toBlob) so the first photo's save is still pending when it is replaced.
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.toBlob;
    const gate = { held: false, waiting: [] as (() => void)[] };
    Object.assign(window, { blobGate: gate });
    HTMLCanvasElement.prototype.toBlob = function (this: HTMLCanvasElement, ...args: Parameters<HTMLCanvasElement["toBlob"]>) {
      if (gate.held) gate.waiting.push(() => original.apply(this, args)); else original.apply(this, args);
    };
  });
  await holdRecognition(page);
  await page.reload();
  type Gate = { blobGate: { held: boolean; waiting: (() => void)[] } };
  await page.setInputFiles("#file", fixture("side-da.jpg"));
  await page.evaluate(() => { (window as unknown as Gate).blobGate.held = true; });
  await acceptCrop(page);
  await choosePhoto(page, "#replacePhotoBtn", ["side-overskrift.jpg"]);
  // The first photo's save is still encoding. The replacement's save waits behind it (src/sessions.ts).
  await page.evaluate(() => {
    const gate = (window as unknown as Gate).blobGate;
    gate.held = false; gate.waiting.splice(0).forEach(go => go());
  });
  await expect.poll(async () => (await storedPages(page)).map(p => p.photo)).toEqual([true]);
  await page.waitForTimeout(500);
  await page.reload();
  // side-overskrift.jpg is 1000 px wide, side-da.jpg 1200 px.
  await expect.poll(() => page.locator("#origImg").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1000);
});

/** The browser cannot make a file of this picture (#285): of the photo itself, or of the page cut out of it and its cleaned background. */
async function failPicture(page: Page, picture: "photo" | "page", how: "nothing" | "an error", times = Number.POSITIVE_INFINITY) {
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
const quickRecognition = (page: Page) => page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body:
  `window.Tesseract = { createWorker: async () => ({ setParameters: async () => {}, recognize: async () => ({ data: { text: "Teksten på det nye billede.", blocks: null } }) }) };`,
}));

/** Replace the selected page's photo by one the page is cut out of, so that photo and page are two pictures. */
async function acceptFoundPage(page: Page) {
  await expect(page.locator("#cropMsg")).toContainText("Siden er fundet", { timeout: 120_000 });
  await page.click("#cropOk");
}
for (const picture of ["photo", "page"] as const) for (const how of ["nothing", "an error"] as const) {
  test(`A replacement photo never replaces the one on the device while its ${picture} cannot be prepared (the browser answers ${how})`, async ({ page }) => {
    await quickRecognition(page);
    await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"]); await openWorkshop(page);
    const before = (await storedRows(page)).rows, id = "recognised-0";
    await pickPhotos(page, "#replacePhotoBtn", ["foto-bord.jpg"]);
    const encoding = await failPicture(page, picture, how);
    await acceptFoundPage(page); await encoding.failed();
    await expect(page.locator(".thumb .recognition").first()).toHaveText("Klar");
    await expect(page.locator(".thumb .unsaved")).toHaveCount(1);
    // Other pages are not held up by it.
    await page.locator(".thumb").nth(1).locator("> button").click(); await checkText(page); await page.fill("#text", "Rettet på side 2.");
    await expect.poll(async () => (await storedRows(page)).rows["recognised-1"].text).toBe("Rettet på side 2.");
    expect((await storedRows(page)).rows[id], "the old page is still whole").toEqual(before[id]);
    await encoding.works();
    await page.locator(".save-again").click();
    await expect(page.locator(".thumb .unsaved")).toHaveCount(0);
    const after = (await storedRows(page)).rows[id];
    expect(after.text).toBe("Teksten på det nye billede.");
    expect([after.photoBlob, after.inputBlob].every(size => !!size && ![before[id].photoBlob, before[id].inputBlob].includes(size))).toBe(true);
  });

  test(`A replacement photo whose ${picture} could not be prepared once (${how}) is stored whole with the recognised text`, async ({ page }) => {
    await quickRecognition(page);
    await openRecognisedBook(page, ["side-da.jpg"]); await openWorkshop(page);
    const before = (await storedRows(page)).rows["recognised-0"];
    await pickPhotos(page, "#replacePhotoBtn", ["foto-bord.jpg"]);
    const encoding = await failPicture(page, picture, how, 1);
    await acceptFoundPage(page); await encoding.failed();
    await expect.poll(async () => (await storedRows(page)).rows["recognised-0"].text).toBe("Teksten på det nye billede.");
    const after = (await storedRows(page)).rows["recognised-0"];
    expect([after.photoBlob, after.inputBlob].every(size => !!size && ![before.photoBlob, before.inputBlob].includes(size))).toBe(true);
    await expect(page.locator(".thumb .unsaved")).toHaveCount(0);
  });
}

test("The last accepted photo is stored although showing it fails", async ({ page }) => {
  await page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body: "window.Tesseract = { createWorker: async () => new Promise(() => {}) };" }));
  await openRecognisedBook(page, ["side-da.jpg"]); await openWorkshop(page);
  await pickPhotos(page, "#insertAfterBtn", ["side-overskrift.jpg"]);
  await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
  await page.evaluate(() => { window.scrollTo = () => { throw new Error("Nothing can be drawn"); }; });
  await page.click("#cropWhole");
  await expect(page.locator("#toast")).toHaveText("Nothing can be drawn");
  await expect.poll(async () => (await storedPages(page)).map(p => p.photo)).toEqual([true, true]);
});

/** The browser cannot make the small picture for the shelf, while everything larger works. Returns how often it was tried. */
async function failCovers(page: Page, how: "no canvas" | "nothing drawn" | "no picture") {
  await page.evaluate(how => {
    const small = (c: HTMLCanvasElement) => Math.max(c.width, c.height) === 240, state = { failed: 0 };
    const fail = () => { state.failed++; return new Error("No memory"); };
    const { getContext, toDataURL } = HTMLCanvasElement.prototype, { drawImage } = CanvasRenderingContext2D.prototype;
    if (how === "no canvas") Object.assign(HTMLCanvasElement.prototype, { getContext(this: HTMLCanvasElement, ...args: unknown[]) { if (small(this)) { fail(); return null; } return (getContext as (...a: unknown[]) => unknown).apply(this, args); } });
    if (how === "nothing drawn") Object.assign(CanvasRenderingContext2D.prototype, { drawImage(this: CanvasRenderingContext2D, ...args: unknown[]) { if (small(this.canvas)) throw fail(); (drawImage as (...a: unknown[]) => void).apply(this, args); } });
    if (how === "no picture") HTMLCanvasElement.prototype.toDataURL = function (...args) { if (small(this)) throw fail(); return toDataURL.apply(this, args); };
    Object.assign(window, { covers: state });
  }, how);
  return () => page.evaluate(() => (window as unknown as { covers: { failed: number } }).covers.failed);
}
for (const how of ["no canvas", "nothing drawn", "no picture"] as const) {
  test(`A replaced first page is stored although its picture for the shelf cannot be made (${how})`, async ({ page }) => {
    const errors = pageErrors(page);
    await quickRecognition(page);
    await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"]); await openWorkshop(page);
    const before = (await storedRows(page)).rows["recognised-0"], failed = await failCovers(page, how);
    await choosePhoto(page, "#replacePhotoBtn", ["foto-bord.jpg"]);
    await expect.poll(async () => (await storedRows(page)).rows["recognised-0"].text).toBe("Teksten på det nye billede.");
    const after = (await storedRows(page)).rows["recognised-0"];
    expect([after.photoBlob, after.inputBlob].every(size => !!size && ![before.photoBlob, before.inputBlob].includes(size)), "the new pictures").toBe(true);
    expect(await failed()).toBeGreaterThan(0);
    await page.reload(); await openWorkshop(page); await checkText(page);
    await expect(page.locator("#text")).toHaveValue("Teksten på det nye billede.");
    expect(errors).toEqual([]);
  });
}

test("New first pages, their order and their deletion are stored although no picture for the shelf can be made", async ({ page }) => {
  const errors = pageErrors(page), list = async () => (await storedRows(page)).book!.pageIds;
  await quickRecognition(page);
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"]); await openWorkshop(page);
  const failed = await failCovers(page, "no canvas");
  await choosePhoto(page, "#insertBeforeBtn", ["foto-bord.jpg"]);
  await expect.poll(list).toEqual([expect.any(String), "recognised-0", "recognised-1"]);
  const [added] = await list();
  await expect.poll(async () => (await storedRows(page)).rows[added]?.text).toBe("Teksten på det nye billede.");
  let tried = await failed();
  await pageAction(page, "pageLaterBtn", 0); await expect.poll(list).toEqual(["recognised-0", added, "recognised-1"]);
  await pageAction(page, "pageEarlierBtn", 1); await expect.poll(list).toEqual([added, "recognised-0", "recognised-1"]);
  expect(await failed()).toBeGreaterThan(tried); tried = await failed();
  await pageAction(page, "deletePageBtn", 2); await expect.poll(list).toEqual([added, "recognised-0"]);
  expect(await failed()).toBeGreaterThan(tried);
  expect(errors).toEqual([]);
});

test("A photo there is no room to load says so, and another one can be tried", async ({ page }) => {
  const errors = pageErrors(page);
  await openRecognisedBook(page, ["side-da.jpg"]); await openWorkshop(page);
  await page.evaluate(() => { const { getContext } = HTMLCanvasElement.prototype; HTMLCanvasElement.prototype.getContext = (() => { HTMLCanvasElement.prototype.getContext = getContext; return null; }) as never; });
  await pickPhotos(page, "#replacePhotoBtn", ["foto-bord.jpg"]);
  await expect(page.locator("#toast")).toHaveText("Billedet kunne ikke åbnes.");
  await expect(page.locator("#crop")).toBeHidden();
  await pickPhotos(page, "#replacePhotoBtn", ["foto-bord.jpg"]);
  await expect(page.locator("#crop")).toBeVisible();
  expect(errors).toEqual([]);
});

test("A book whose pictures cannot be shown stays on the shelf, with a message, and opens the next time", async ({ page }) => {
  const errors = pageErrors(page);
  await openRecognisedBook(page, ["side-da.jpg"]); await goShelf(page); await page.reload();
  await page.evaluate(() => { const { createObjectURL } = URL; URL.createObjectURL = () => { URL.createObjectURL = createObjectURL; throw new Error("No memory"); }; });
  await page.locator(".book").click();
  await expect(page.locator("#notices")).toHaveText("Bogen kunne ikke hentes. Prøv igen.");
  await expect(page.locator("#start")).toBeVisible();
  await page.locator(".book").click();
  await expect(page.locator("#reader")).toContainText("Pindsvinet");
  expect(errors).toEqual([]);
});

test("Deleting a page and bringing it back are stored although the page list cannot be drawn", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"]); await openWorkshop(page);
  const stored = async () => { const { book, rows } = await storedRows(page); return [book!.pageIds, !!rows["recognised-0"].deleted]; };
  await page.evaluate(() => { Object.assign(Element.prototype, { scrollTo() { throw new Error("Nothing can be drawn"); } }); });
  await pageAction(page, "deletePageBtn", 0);
  await expect.poll(stored).toEqual([["recognised-1"], true]);
  await page.click("#toastAction");
  await expect.poll(stored).toEqual([["recognised-0", "recognised-1"], false]);
});

test("A cleaned background that cannot be prepared costs neither the recognised text nor the photo", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg"]); await openWorkshop(page);
  const before = (await storedRows(page)).rows["recognised-0"];
  const encoding = await failPicture(page, "page", "nothing");
  await pageAction(page, "reocrBtn"); await encoding.failed();
  await expect.poll(async () => (await storedRows(page)).rows["recognised-0"].status).toBe("done");
  const { text, photoBlob, inputBlob } = (await storedRows(page)).rows["recognised-0"];
  expect(text).toContain("Pindsvinet");
  expect({ photoBlob, inputBlob }).toEqual({ photoBlob: before.photoBlob, inputBlob: before.inputBlob });
  await expect(page.locator(".thumb .unsaved")).toHaveCount(0);
});

test("Recognition left over from an earlier visit cannot overwrite a page after the book is reopened", async ({ page }) => {
  await holdRecognition(page);
  await fresh(page);
  // side-da.jpg is 1200 px wide, side-overskrift.jpg 1000 px.
  await page.setInputFiles("#file", ["side-da.jpg", "side-overskrift.jpg"].map(fixture));
  await acceptCrop(page);
  await acceptCrop(page);
  // Page 1 is being recognised and page 2 waits when the book is left and opened again.
  await page.waitForFunction(() => (window as unknown as Ocr).ocrCalls === 1);
  await expect.poll(async () => (await storedPages(page)).length).toBe(2);
  await goShelf(page);
  await expect(page.locator("#start")).toBeVisible();
  await page.locator(".book").click();
  await openWorkshop(page);
  await page.locator(".thumb > button").nth(1).click();
  await choosePhoto(page, "#replacePhotoBtn", ["side-da.jpg"]);
  // Let four recognition passes finish: both pages once, each in two passes.
  for (let call = 1; call <= 4; call++) {
    await page.waitForFunction(call => !!(window as unknown as Ocr).ocrReleases[call], call);
    await page.evaluate(call => (window as unknown as Ocr).ocrReleases[call](), call);
  }
  await expect.poll(async () => (await storedPages(page)).map(p => p.status)).toEqual(["done", "done"]);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as unknown as Ocr).ocrCalls)).toBe(4);
  await page.reload();
  await openWorkshop(page);
  await page.locator(".thumb > button").nth(1).click();
  await expect.poll(() => page.locator("#origImg").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1200);
});

test("Photo replacement explains the change only in its replacement step and can be cancelled", async ({ page }) => {
  await openOriginalBook(page);
  await expect(page.locator("#replacePhotoHint")).toBeHidden();
  await page.click("#pageMenuBtn");
  await pageAction(page, "replacePhotoBtn");
  await expect(page.locator("#pagePhotoDialog")).toBeVisible({ timeout: 1500 });
  await expect(page.locator("#replacePhotoHint")).toContainText("manuelle tekstrettelser");
  await page.keyboard.press("Escape");
  await expect(page.locator("#pagePhotoDialog")).toBeHidden();
  await expect(page.locator("#pageMenuBtn")).toBeFocused();
  await expect(page.locator("#reader")).toContainText("Første originale side.");
  await expect.poll(async () => (await storedPages(page)).map(p => p.id)).toEqual(["photos-0", "photos-1", "photos-2"]);
});

// On Android, Chrome sends an image input without `capture` to the system photo picker, which has no
// camera (#270). Every way of adding a page photo offers the camera as its own choice.
for (const [button, title, choose, several] of [
  ["#insertBeforeBtn", "Indsæt side før", "Vælg gemte fotos", true],
  ["#insertAfterBtn", "Indsæt side efter", "Vælg gemte fotos", true],
  ["#replacePhotoBtn", "Erstat foto", "Vælg et gemt foto", false],
] as const) {
  test(`${title} offers the camera and saved photos`, async ({ page }) => {
    await openOriginalBook(page);
    await pageAction(page, button.slice(1));
    const dialog = page.getByRole("dialog", { name: title });
    await expect(dialog).toBeVisible();
    const [camera] = await Promise.all([page.waitForEvent("filechooser"), dialog.getByRole("button", { name: "Tag et foto", exact: true }).click()]);
    await expect(dialog).toBeHidden();
    expect(await camera.element().getAttribute("capture")).toBe("environment");
    expect(await camera.element().getAttribute("accept")).toBe("image/*");
    expect(camera.isMultiple()).toBe(false);
    await camera.setFiles([]);
    await pageAction(page, button.slice(1));
    const [saved] = await Promise.all([page.waitForEvent("filechooser"), dialog.getByRole("button", { name: choose, exact: true }).click()]);
    expect(await saved.element().getAttribute("capture")).toBeNull();
    expect(saved.isMultiple()).toBe(several);
  });
}

test("A photo taken with the camera is inserted after the selected page", async ({ page }) => {
  await openOriginalBook(page);
  await pageAction(page, "insertAfterBtn");
  const [camera] = await Promise.all([page.waitForEvent("filechooser"), page.click("#takePagePhotoBtn")]);
  await camera.setFiles(fixture("side-da.jpg"));
  await acceptCrop(page);
  await leaveNewPages(page);
  await waitForText(page);
  await expect(page.locator("#count")).toHaveText("2 / 4");
  await expect(page.locator("#reader")).toContainText("Pindsvinet");
});

test("The add-pages tile after the thumbnails offers the camera and adds the photo at the end", async ({ page }) => {
  await openOriginalBook(page);
  await page.getByRole("button", { name: "Tilføj sider", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Tilføj sider" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Luk", exact: true })).toBeVisible();   // Not "close reading mode".
  const [saved] = await Promise.all([page.waitForEvent("filechooser"), dialog.getByRole("button", { name: "Vælg gemte fotos", exact: true }).click()]);
  expect(saved.isMultiple()).toBe(true);
  await saved.setFiles([]);
  await page.getByRole("button", { name: "Tilføj sider", exact: true }).click();
  const [camera] = await Promise.all([page.waitForEvent("filechooser"), dialog.getByRole("button", { name: "Tag et foto", exact: true }).click()]);
  expect(await camera.element().getAttribute("capture")).toBe("environment");
  await camera.setFiles(fixture("side-da.jpg"));
  await acceptCrop(page);
  await leaveNewPages(page);
  await waitForText(page);
  await expect(page.locator("#count")).toHaveText("4 / 4");
  await expect(page.locator("#reader")).toContainText("Pindsvinet");
});

// Laptops ignore `capture`: a camera choice would only open the file dialog again (#270). There the
// photo actions open the saved photos directly, several at once, as before.
test.describe("On a laptop without a camera choice", () => {
  test.use({ camera: false });

  test("Photograph a page opens saved photos, several at once, without a separate saved-photos button", async ({ page }) => {
    await page.reload();
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click("#drop")]);
    expect(chooser.isMultiple()).toBe(true);
    expect(await chooser.element().getAttribute("capture")).toBeNull();
    await chooser.setFiles([]);
    await expect(page.locator("#savedPhotosBtn")).toBeHidden();
  });

  test("Adding and inserting pages open saved photos directly; replacing keeps its warning", async ({ page }) => {
    await openOriginalBook(page);
    const [added] = await Promise.all([page.waitForEvent("filechooser"), page.click("#thumbs .add")]);
    expect(added.isMultiple()).toBe(true);
    await added.setFiles([]);
    await expect(page.locator("#pagePhotoDialog")).toBeHidden();
    const inserted = page.waitForEvent("filechooser");
    await pageAction(page, "insertAfterBtn");
    expect((await inserted).isMultiple()).toBe(true);
    await (await inserted).setFiles([]);
    await expect(page.locator("#pagePhotoDialog")).toBeHidden();
    await page.click("#pageMenuBtn");
    await pageAction(page, "replacePhotoBtn");
    await expect(page.locator("#replacePhotoHint")).toBeVisible();
    await expect(page.locator("#takePagePhotoBtn")).toBeHidden();
    const [replaced] = await Promise.all([page.waitForEvent("filechooser"), page.click("#choosePagePhotoBtn")]);
    expect(replaced.isMultiple()).toBe(false);
  });
});
