import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { allSaved, bookAction, checkText, encodingGoesOn, failWrites, fixture, fresh, goShelf, holdEncoding, holdStorage, openBookOptions, openRecognisedBook, openWorkshop, pageAction, pageErrors, seedBooks, storedPages, storedRows, waitForText, leaveNewPages } from "./helpers";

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
    await choosePhoto(page, "#replacePhotoBtn", ["side-overskrift.jpg"]);
    await expect.poll(async () => (await storedRows(page)).rows["recognised-0"].text).toBe("Teksten på det nye billede.");
    const { book, rows } = await storedRows(page), before = rows["recognised-0"];
    expect(book!.cover, "the picture of the photo before").toContain("data:image/");
    const failed = await failCovers(page, how);
    await choosePhoto(page, "#replacePhotoBtn", ["foto-bord.jpg"]);
    await expect.poll(async () => { const { inputBlob, status } = (await storedRows(page)).rows["recognised-0"]; return inputBlob !== before.inputBlob && status; }).toBe("done");
    const after = (await storedRows(page)).rows["recognised-0"];
    expect([after.photoBlob, after.inputBlob].every(size => !!size && ![before.photoBlob, before.inputBlob].includes(size)), "the new pictures").toBe(true);
    expect(await failed()).toBeGreaterThan(0);
    expect((await storedRows(page)).book!.cover, "not the photo it no longer has").toBeNull();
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

/** The browser cannot make the picture that shows a page: the next time, or for good and then no file of it either. */
async function failPreview(page: Page, how: "throws" | "gives an empty picture" | "never works") {
  await page.evaluate(how => {
    const { toDataURL } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.toDataURL = function (...args) {
      if (args[1] !== 0.88) return toDataURL.apply(this, args);
      if (how !== "never works") HTMLCanvasElement.prototype.toDataURL = toDataURL;
      if (how === "gives an empty picture") return "data:,";
      throw new Error("No memory");
    };
    if (how === "never works") HTMLCanvasElement.prototype.toBlob = done => done(null);
  }, how);
}
/** Both passes over a page end; its text is that of the first one. */
async function finishPage(page: Page) {
  for (const call of [1, 2]) {
    await page.waitForFunction(call => !!(window as unknown as Ocr).ocrReleases[call], call);
    await page.evaluate(call => (window as unknown as Ocr).ocrReleases[call](), call);
  }
}
/** What a page must never take: text typed into a field that still shows an earlier one. */
const typeBehind = (page: Page) => page.evaluate(() => {
  const field = document.querySelector<HTMLTextAreaElement>("#text")!;
  field.value += "X"; field.dispatchEvent(new Event("input", { bubbles: true }));
});
const shownWidth = (page: Page) => page.locator("#origImg").evaluate((img: HTMLImageElement) => (img.hasAttribute("src") ? img.naturalWidth : 0));
// side-da.jpg is 1200 px wide, side-overskrift.jpg 1000 px.
for (const how of ["throws", "gives an empty picture"] as const) {
  test(`The text of a replaced photo cannot be edited or checked against the new one when the picture to show ${how}`, async ({ page }) => {
    const errors = pageErrors(page);
    await holdRecognition(page);
    await openRecognisedBook(page, ["side-da.jpg"]); await checkText(page);
    const before = (await storedRows(page)).rows["recognised-0"];
    await pickPhotos(page, "#replacePhotoBtn", ["side-overskrift.jpg"]);
    await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
    await failPreview(page, how);
    await page.click("#cropWhole");
    await page.waitForFunction(() => (window as unknown as Ocr).ocrCalls === 1, undefined, { timeout: 20_000 });
    await expect(page.locator("#text")).toBeHidden(); await expect(page.locator("#checkNext")).toBeHidden();
    await expect.poll(() => shownWidth(page), "the new photo, from its file").toBe(1000);
    await typeBehind(page);
    await expect.poll(async () => (await storedRows(page)).rows["recognised-0"].inputBlob).not.toBe(before.inputBlob);
    expect((await storedRows(page)).rows["recognised-0"]).toMatchObject({ status: "wait", text: "" });
    await finishPage(page);
    await expect(page.locator("#text")).toHaveValue("Page text 1.");
    await expect.poll(async () => (await storedRows(page)).rows["recognised-0"].text).toBe("Page text 1.");
    const after = (await storedRows(page)).rows["recognised-0"];
    expect([after.photoBlob, after.inputBlob].every(size => !!size && ![before.photoBlob, before.inputBlob].includes(size)), "the new pictures").toBe(true);
    expect([after.status, !!after.checked]).toEqual(["done", false]);
    await page.reload(); await checkText(page);
    await expect(page.locator("#text")).toHaveValue("Page text 1.");
    await expect.poll(() => shownWidth(page)).toBe(1000);
    expect(errors).toEqual([]);
  });
}

test("Without any picture of the new photo none is shown, and never the old one", async ({ page }) => {
  await holdRecognition(page);
  await openRecognisedBook(page, ["side-da.jpg"]); await checkText(page);
  await expect.poll(() => shownWidth(page)).toBe(1200);
  await pickPhotos(page, "#replacePhotoBtn", ["side-overskrift.jpg"]);
  await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
  await failPreview(page, "never works");
  await page.click("#cropWhole");
  await finishPage(page);
  await expect(page.locator("#text")).toHaveValue("Page text 1.");
  expect(await shownWidth(page)).toBe(0);
  await expect(page.locator("#orig")).toBeHidden();
  await expect(page.locator(".thumb .unsaved")).toHaveCount(1);
});

/** Replace the photo by one that can only be shown from its file, which is not made until `encodingGoesOn`. */
async function photoWithoutPicture(page: Page) {
  await quickRecognition(page);
  await openRecognisedBook(page, ["side-da.jpg"]); await checkText(page);
  await pickPhotos(page, "#replacePhotoBtn", ["side-overskrift.jpg"]);
  await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
  await failPreview(page, "throws"); await holdEncoding(page);
  await page.click("#cropWhole");
  await expect(page.locator("#text")).toHaveValue("Teksten på det nye billede.");
  expect(await shownWidth(page)).toBe(0);
}
for (const [tool, dialog] of [["phraseEdit", "#phraseEditor"], ["ocrRegionsBtn", "#ocrRegionsEditor"]] as const) {
  test(`A photo shown late, from its file, does not close an open tool (${tool})`, async ({ page }) => {
    await photoWithoutPicture(page);
    await pageAction(page, tool); await expect(page.locator(dialog)).toBeVisible();
    await encodingGoesOn(page);
    await expect.poll(() => shownWidth(page)).toBe(1000);
    await expect(page.locator(dialog)).toBeVisible();
    await expect(page.locator(".thumb img")).toHaveCount(1);
  });
}

test("A photo shown late, while the whole book is recognised again, stays on screen and leaves the memory with its book", async ({ page }) => {
  await page.addInitScript(() => {
    const images = new Set<string>(), create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = source => { const url = create(source); images.add(url); return url; };
    URL.revokeObjectURL = url => { images.delete(url); revoke(url); };
    Object.assign(window, { images });
  });
  await photoWithoutPicture(page);
  await bookAction(page, "reprocessBookBtn"); await page.click("#batchStart");
  await page.waitForTimeout(500);   // It is read, and waits for its file.
  await encodingGoesOn(page);
  await expect(page.locator("#batchProgress")).toContainText("1 lykkedes", { timeout: 10_000 });
  await page.click("#batchClose");
  expect(await shownWidth(page)).toBe(1000);
  await expect(page.locator(".thumb img")).toHaveCount(1);
  await goShelf(page); await page.click("#demoBtn"); await expect(page.locator("#reader")).toBeVisible();   // Another book takes its place.
  await expect.poll(() => page.evaluate(() => (window as unknown as { images: Set<string> }).images.size)).toBe(0);
});

test("A photo whose file cannot be made at first is shown once it is saved", async ({ page }) => {
  await quickRecognition(page);
  await openRecognisedBook(page, ["side-da.jpg"]); await checkText(page);
  await pickPhotos(page, "#replacePhotoBtn", ["foto-bord.jpg"]);
  await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
  await failPreview(page, "throws");
  const encoding = await failPicture(page, "page", "nothing");
  await acceptFoundPage(page); await encoding.failed();
  await expect(page.locator(".thumb .unsaved")).toHaveCount(1);
  expect(await shownWidth(page)).toBe(0);
  await expect(page.locator("#text")).toBeVisible(); await page.waitForTimeout(300);   // The result of recognition tries again by itself.
  await encoding.works();
  await page.click(".save-again");
  await expect.poll(() => shownWidth(page)).toBeGreaterThan(0);
  await expect(page.locator(".thumb .unsaved")).toHaveCount(0);
});

test("A photo that cannot be shown from its file either costs nothing else", async ({ page }) => {
  const errors = pageErrors(page);
  await photoWithoutPicture(page);
  await page.evaluate(() => { URL.createObjectURL = () => { throw new Error("No memory"); }; });
  await encodingGoesOn(page); await allSaved(page);
  expect((await storedRows(page)).rows["recognised-0"]).toMatchObject({ status: "done", text: "Teksten på det nye billede.", inputBlob: expect.any(Number) });
  expect(errors).toEqual([]);
});

for (const photo of ["another", "the same"] as const) {
  test(`The earlier text cannot be confirmed when drawing fails just as the text of ${photo} photo is ready`, async ({ page }) => {
    await holdRecognition(page);
    await openRecognisedBook(page, ["side-da.jpg"]); await checkText(page);
    const old = await page.locator("#text").inputValue();
    if (photo === "another") await choosePhoto(page, "#replacePhotoBtn", ["side-overskrift.jpg"]); else await pageAction(page, "reocrBtn");
    await page.waitForFunction(() => !!(window as unknown as Ocr).ocrReleases[1]);
    await page.evaluate(() => (window as unknown as Ocr).ocrReleases[1]());
    await page.waitForFunction(() => !!(window as unknown as Ocr).ocrReleases[2]);
    await page.evaluate(() => {
      // The page photo is set after the text field appears, and before the field gets its text.
      const img = document.querySelector<HTMLImageElement>("#origImg")!;
      Object.defineProperty(img, "src", { configurable: true, set() { Reflect.deleteProperty(img, "src"); Object.assign(window, { drawing: "failed" }); throw new Error("Nothing can be drawn"); } });
      (window as unknown as Ocr).ocrReleases[2]();
    });
    await page.waitForFunction(() => "drawing" in window);
    await expect(page.locator("#text")).toHaveValue(old);
    await page.waitForTimeout(600);   // Taps right after a page appears do not count.
    await page.click("#checkNext");
    await expect(page.locator("#text"), "the page is drawn again, and still to be checked").toHaveValue("Page text 1.");
    await expect.poll(async () => (await storedPages(page)).map(p => [p.text, !!p.checked])).toEqual([["Page text 1.", false]]);
    await page.waitForTimeout(600);
    await page.click("#checkNext");
    await expect.poll(async () => (await storedPages(page)).map(p => [p.text, !!p.checked])).toEqual([["Page text 1.", true]]);
  });
}

test("The file of a photo that was replaced meanwhile is not shown with the next one", async ({ page }) => {
  await holdRecognition(page);
  await openRecognisedBook(page, ["side-da.jpg"]); await checkText(page);
  await pickPhotos(page, "#replacePhotoBtn", ["side-overskrift.jpg"]);
  await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
  await page.evaluate(() => {
    const { toBlob } = HTMLCanvasElement.prototype, late: Record<number, (() => void)[]> = { 1000: [], 1200: [] };
    HTMLCanvasElement.prototype.toBlob = function (...args) { late[this.width].push(() => toBlob.apply(this, args)); };
    Object.assign(window, { late });
  });
  const fileOf = (width: number) => page.evaluate(width => (window as unknown as { late: Record<number, (() => void)[]> }).late[width].forEach(make => { make(); }), width);
  await failPreview(page, "throws");
  await page.click("#cropWhole");
  await page.waitForFunction(() => (window as unknown as Ocr).ocrCalls === 1);
  expect(await shownWidth(page), "neither the old photo nor another one").toBe(0);
  await pickPhotos(page, "#replacePhotoBtn", ["side-da.jpg"]);
  await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
  await failPreview(page, "throws");
  await page.click("#cropWhole");
  await fileOf(1000);
  await page.waitForTimeout(500);
  expect(await shownWidth(page), "not the photo before it").toBe(0);
  await fileOf(1200);
  await expect.poll(() => shownWidth(page)).toBe(1200);
});

test("A book with a photo that is not stored yet opens with it, from its file when no other picture can be made", async ({ page }) => {
  await quickRecognition(page);
  await openRecognisedBook(page, ["side-da.jpg"]); await openWorkshop(page);
  await failWrites(page);
  await choosePhoto(page, "#replacePhotoBtn", ["side-overskrift.jpg"]);
  await expect(page.locator(".thumb .unsaved")).toHaveCount(1);
  await goShelf(page);
  await failPreview(page, "throws");
  await page.locator(".book").first().click();
  await openWorkshop(page); await checkText(page);
  await expect.poll(() => shownWidth(page)).toBe(1000);
  expect(await page.locator("#origImg").getAttribute("src")).toMatch(/^blob:/);
});

test("Text is recognised although the picture of the page without its text cannot be shown", async ({ page }) => {
  await page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body: `
    const word = (text, x0, x1) => ({ text, confidence: 97, bbox: { x0, y0: 100, x1, y1: 130 } });
    const line = { text: "En ny prøveside", bbox: { x0: 100, y0: 100, x1: 450, y1: 130 }, words: [word("En", 100, 130), word("ny", 140, 180), word("prøveside", 200, 450)] };
    window.Tesseract = { createWorker: async () => ({ setParameters: async () => {},
      recognize: async () => ({ data: { text: line.text, blocks: [{ paragraphs: [{ lines: [line] }] }] } }) }) };` }));
  await openRecognisedBook(page, ["side-da.jpg"]); await checkText(page);
  await page.evaluate(() => {
    const { toDataURL } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.toDataURL = function (...args) {
      if (args[1] !== 0.9) return toDataURL.apply(this, args);
      Object.assign(window, { cleaned: "failed" }); throw new Error("No memory");
    };
  });
  await pageAction(page, "reocrBtn");
  await expect(page.locator("#text")).toHaveValue("En ny prøveside");
  expect(await page.evaluate(() => "cleaned" in window)).toBe(true);
  await expect.poll(async () => (await storedPages(page)).map(p => [p.status, p.text])).toEqual([["done", "En ny prøveside"]]);
});

test("An inserted page gets its own text, not that of the page before it, when the picture to show it cannot be made", async ({ page }) => {
  const errors = pageErrors(page);
  await holdRecognition(page);
  await openRecognisedBook(page, ["side-da.jpg"]); await checkText(page);
  const before = (await storedRows(page)).rows["recognised-0"];
  await pickPhotos(page, "#insertAfterBtn", ["side-overskrift.jpg"]);
  await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
  await failPreview(page, "throws");
  await page.click("#cropWhole");
  await page.waitForFunction(() => (window as unknown as Ocr).ocrCalls === 1, undefined, { timeout: 20_000 });
  await expect(page.locator("#text")).toBeHidden();
  await expect.poll(() => shownWidth(page)).toBe(1000);
  await typeBehind(page);
  await finishPage(page);
  await expect(page.locator("#text")).toHaveValue("Page text 1.");
  await expect.poll(async () => (await storedPages(page)).map(p => p.text)).toEqual([before.text, "Page text 1."]);
  expect((await storedRows(page)).rows["recognised-0"]).toEqual(before);
  expect(errors).toEqual([]);
});

for (const [what, change] of Object.entries({
  "a replaced photo": async (page: Page) => { await pickPhotos(page, "#replacePhotoBtn", ["side-overskrift.jpg"]); },
  "a new crop": async (page: Page) => { await pageAction(page, "recropBtn"); },
  "an inserted photo": async (page: Page) => { await pickPhotos(page, "#insertAfterBtn", ["side-overskrift.jpg"]); },
  "reading the page again": async (page: Page) => { await page.click("#pageMenuBtn"); },
  "a new language": async (page: Page) => { await openBookOptions(page); },
})) {
  test(`A page is read although drawing failed after ${what}${/photo|crop/.test(what) ? ", and the text left on screen takes no change" : ""}`, async ({ page }) => {
    await holdRecognition(page);
    await openRecognisedBook(page, ["side-da.jpg"]); await checkText(page);
    const old = await page.locator("#text").inputValue();
    await change(page);
    const photo = /photo|crop/.test(what);
    if (photo) await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
    // The first thing every drawing of a page does with the screen fails once.
    await page.evaluate(() => {
      const { setAttribute } = Element.prototype;
      Element.prototype.setAttribute = function (...args) {
        if (this.id !== "phraseToggle") { setAttribute.apply(this, args); return; }
        Element.prototype.setAttribute = setAttribute; Object.assign(window, { drawing: "failed" });
        throw new Error("Nothing can be drawn");
      };
    });
    if (photo) await page.click("#cropWhole"); else await page.click(what === "a new language" ? '#langSet [data-v="de"]' : "#reocrBtn");
    await page.waitForFunction(() => "drawing" in window);
    if (photo) await typeBehind(page);   // A correction counts while the same photo is read again.
    await page.waitForFunction(() => (window as unknown as Ocr).ocrCalls === 1, undefined, { timeout: 20_000 });
    await expect.poll(async () => (await storedPages(page)).map(p => p.status)).toEqual(what === "an inserted photo" ? ["done", "wait"] : ["wait"]);
    expect((await storedPages(page)).map(p => p.text).join()).not.toContain(`${old}X`);
    await finishPage(page);
    await expect.poll(async () => (await storedPages(page)).at(-1)!.text).toBe("Page text 1.");
  });
}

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
