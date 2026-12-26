import fs from "node:fs";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { allSaved, bookAction, checkText, comeBack, encodingGoesOn, failWrites, fixture, fresh, goShelf, holdEncoding, holdStorage, openBookOptions, openRecognisedBook, openWorkshop, otherTab, pageAction, readBook, storageWorks, storedPages, storedRows } from "./helpers";

// A tab whose book was changed in another one says so when an adult comes back to it, and before they take or choose
// photos, crop, mark something or have the whole book read (#285). `page` is always the outdated tab.
test.use({ serviceWorkers: "block", outdated: true });
test.beforeEach(async ({ page }) => { await fresh(page); });

const notice = (page: Page) => page.locator("#outdated");
const photo = "side-da.jpg";
/** A book open in the workshop of both tabs. */
async function twoTabs(page: Page, pages = 2) {
  await openRecognisedBook(page, Array.from({ length: pages }, () => photo));
  await openWorkshop(page);
  const other = await otherTab(page); await openWorkshop(other);
  return other;
}
async function rename(page: Page, title = "Fra den anden fane") {
  await page.fill("#bookTitle", title); await allSaved(page);
  expect((await storedRows(page)).book!.title).toBe(title);
}
const quickRecognition = (page: Page) => page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body:
  `window.Tesseract = { createWorker: async () => { window.readAgain = true; return { setParameters: async () => {}, recognize: async () => ({ data: { text: "Ny side.", blocks: null } }) }; } };` }));
/** How often this tab has opened the photos or the camera. */
async function watchChoosers(page: Page) {
  const choosers: unknown[] = []; page.on("filechooser", c => choosers.push(c));
  return choosers;
}
/**
 * Counts the transactions of this tab: its questions about the version of a book, or what it stores. The answer waits
 * until one more has ended, and until the app has done what follows from it; `asked()` until one more has been begun.
 */
async function watchAnswers(page: Page, mode: "readonly" | "readwrite" = "readonly") {
  await page.evaluate(mode => {
    const { transaction } = IDBDatabase.prototype, state = { asked: 0, ended: 0 };
    IDBDatabase.prototype.transaction = function (...args) {
      const tx = transaction.apply(this, args);
      if (tx.mode === mode && (args[0] === "books" || mode === "readwrite")) { state.asked++; tx.addEventListener("complete", () => { setTimeout(() => { state.ended++; }); }); }
      return tx;
    };
    Object.assign(window, { answers: state });
  }, mode);
  type State = { answers: { asked: number; ended: number } };
  let ended = 0, asked = 0;
  return Object.assign(async () => { ended++; await page.waitForFunction(n => (window as unknown as State).answers.ended >= n, ended); }, {
    asked: async () => { asked++; await page.waitForFunction(n => (window as unknown as State).answers.asked >= n, asked); },
    count: () => page.evaluate(() => (window as unknown as State).answers.asked),
  });
}
/** The browser has forgotten the tap, as it does after a while. */
const forgetTap = (page: Page) => page.evaluate(() => { Object.defineProperty(navigator, "userActivation", { configurable: true, value: { isActive: false, hasBeenActive: true } }); });
const dialogs = (page: Page) => page.locator("dialog[open]");
const pastePhoto = (page: Page) => page.evaluate(async url => {
  const blob = await (await fetch(url)).blob(), data = new DataTransfer();
  data.items.add(new File([blob], "side.jpg", { type: "image/jpeg" }));
  document.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true }));
}, `data:image/jpeg;base64,${fs.readFileSync(fixture("side-overskrift.jpg")).toString("base64")}`);

const tools: [string, (page: Page) => Promise<unknown>][] = [
  ["Crop again", page => pageAction(page, "recropBtn")],
  ["Phrase marks", page => pageAction(page, "phraseEdit")],
  ["Excluded areas", page => pageAction(page, "ocrRegionsBtn")],
  ["A pasted photo", pastePhoto],
  ["Whole-book recognition", page => bookAction(page, "reprocessBookBtn")],
];

test("Coming back to a book changed in another tab says so and loads the newest version", async ({ page }) => {
  const other = await twoTabs(page);
  await comeBack(page);
  await rename(other);
  await expect(notice(page), "nobody has come back yet").toBeHidden();
  await comeBack(page);
  await expect(page.locator("#outdatedTitle")).toBeFocused();
  await expect(page.locator("#outdatedRefused"), "nothing was refused").toBeHidden();
  await expect(page.locator("#outdatedCopy")).toBeHidden();
  await page.click("#outdatedLoad");
  await expect(notice(page)).toBeHidden();
  await expect(page.locator("#bookTitle")).toHaveValue("Fra den anden fane");
  await rename(page, "Og videre her");   // The newest version can be changed.
});

test("Leaving the notice of a tab without unsaved work leaves nothing unsaved on the shelf", async ({ page }) => {
  const other = await twoTabs(page);
  await rename(other); await comeBack(page);
  await page.click("#outdatedStart");
  await expect(page.locator(".book")).toContainText("Fra den anden fane");
  await expect(page.locator(".book .unsaved")).toHaveCount(0);
  await page.locator(".book").click();
  await expect(page.locator("#reader")).toContainText("Pindsvinet");
});

test("A deleted book is reported on return and can only be left", async ({ page }) => {
  const other = await twoTabs(page);
  await bookAction(other, "delBookBtn"); await other.click("#delBookBtn"); await expect(other.locator("#start")).toBeVisible();
  await comeBack(page);
  await expect(page.locator("#outdatedTitle")).toHaveText("Bogen er blevet slettet i en anden fane");
  await expect(page.locator("#outdatedLoad")).toBeHidden();
  await page.click("#outdatedStart");
  await expect(page.locator("#start")).toBeVisible();
  await expect(page.locator(".book")).toHaveCount(0);
});

test("A book deleted while its notice is open is said to be deleted when it is to be loaded", async ({ page }) => {
  const other = await twoTabs(page);
  await rename(other); await comeBack(page); await expect(notice(page)).toBeVisible();
  await bookAction(other, "delBookBtn"); await other.click("#delBookBtn"); await expect(other.locator("#start")).toBeVisible();
  await page.click("#outdatedLoad");
  await expect(page.locator("#outdatedTitle")).toHaveText("Bogen er blevet slettet i en anden fane");
});

for (const way of ["the adult menu", "Forward"] as const) {
  test(`A tab that is only read in is not interrupted, and says so on the way into the workshop (${way})`, async ({ page }) => {
    const other = await twoTabs(page);
    await readBook(page); await rename(other);
    await comeBack(page); await page.click("#next");
    await page.waitForTimeout(500);
    await expect(notice(page)).toBeHidden(); await expect(page.locator("#reader")).toBeVisible();
    if (way === "Forward") await page.goForward(); else { await page.click("#editBookBtn"); await page.click("#openWorkshopBtn"); }
    await expect(notice(page)).toBeVisible();
  });
}

for (const unsaved of [false, true]) {
  test(`No photo can be chosen in an outdated tab${unsaved ? ", also while a correction here could not be saved" : ""}`, async ({ page }) => {
    const other = await twoTabs(page), choosers = await watchChoosers(page);
    if (unsaved) {
      await failWrites(page, "all"); await checkText(page); await page.fill("#text", "Rettet her.");
      await expect(page.locator(".thumb .unsaved")).toHaveCount(1);
    }
    await rename(other);
    if (unsaved) await storageWorks(page);
    const slow = await holdStorage(other); await slow.active();
    await pageAction(page, "insertAfterBtn");
    await expect(page.locator("#pagePhotoDialog")).toBeVisible();
    await expect(page.locator("#takePagePhotoBtn")).toBeDisabled(); await expect(page.locator("#choosePagePhotoBtn")).toBeDisabled();
    await slow();
    await expect(notice(page)).toBeVisible(); await expect(page.locator("#pagePhotoDialog")).toBeHidden();
    await expect(page.locator("#outdatedTexts textarea")).toHaveCount(unsaved ? 1 : 0);
    if (unsaved) await expect(page.locator("#outdatedTexts textarea")).toHaveValue("Rettet her.");
    expect(choosers).toEqual([]);
  });
}

test("The photo buttons can be used once the tab is known to be the newest, and the keyboard keeps its place", async ({ page }) => {
  const other = await twoTabs(page), slow = await holdStorage(other); await slow.active();
  await pageAction(page, "insertAfterBtn");
  await expect(page.locator("#takePagePhotoBtn")).toBeDisabled();
  await expect(page.locator("#takePagePhotoBtn"), "a longer wait can be seen").toHaveCSS("opacity", "0.45");
  await slow();
  await expect(page.locator("#takePagePhotoBtn")).toBeEnabled(); await expect(page.locator("#takePagePhotoBtn")).toHaveCSS("opacity", "1"); await expect(page.locator("#takePagePhotoBtn")).toBeFocused();
  // Closed and opened again while waiting: the buttons belong to the latest question.
  const again = await holdStorage(other); await again.active();
  await page.keyboard.press("Escape"); await pageAction(page, "insertBeforeBtn"); await page.keyboard.press("Escape"); await pageAction(page, "insertAfterBtn");
  await again();
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click("#choosePagePhotoBtn")]);
  expect(chooser.isMultiple()).toBe(true);
});

test("Coming back to an open photo dialog asks again before a photo is taken", async ({ page }) => {
  const other = await twoTabs(page), choosers = await watchChoosers(page);
  await pageAction(page, "replacePhotoBtn"); await expect(page.locator("#takePagePhotoBtn")).toBeEnabled();
  await rename(other); await comeBack(page);
  await expect(notice(page)).toBeVisible();
  expect(choosers).toEqual([]);
});

for (const how of ["with a photo", "without one"] as const) {
  test(`Coming back from the camera ${how} asks nothing before the photo is in the book`, async ({ page }) => {
    await quickRecognition(page);
    const other = await twoTabs(page);
    await pageAction(page, "insertAfterBtn");
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click("#takePagePhotoBtn")]);
    await rename(other);   // While the camera is open.
    await comeBack(page); await page.waitForTimeout(300);
    await expect(notice(page)).toBeHidden();
    if (how === "without one") {
      await page.evaluate(() => { document.getElementById("pageCameraFile")!.dispatchEvent(new Event("cancel")); });
      await expect(notice(page), "the photo will not come any more").toBeVisible();
      return;
    }
    await chooser.setFiles(fixture("side-overskrift.jpg"));
    await comeBack(page);
    await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
    await expect(notice(page), "the adult still has the photo in hand").toBeHidden();
    await page.click("#cropWhole");
    await expect(notice(page), "it could not be stored").toBeVisible();
  });
}

test("Coming back from the camera adds the photo in the newest tab, however slowly it is read", async ({ page }) => {
  await quickRecognition(page);
  await openRecognisedBook(page, [photo]); await openWorkshop(page);
  await pageAction(page, "insertAfterBtn");
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click("#takePagePhotoBtn")]);
  await holdEncoding(page);
  await comeBack(page); await chooser.setFiles(fixture("side-overskrift.jpg")); await comeBack(page);
  await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 }); await page.click("#cropWhole");
  await expect(page.locator(".thumb")).toHaveCount(2);
  await comeBack(page); await encodingGoesOn(page); await comeBack(page);
  await expect(page.locator("#text")).toHaveValue("Ny side."); await allSaved(page);
  expect((await storedPages(page)).map(p => p.photo)).toEqual([true, true]);
  await expect(notice(page)).toBeHidden();
});

test.describe("On a laptop", () => {
  test.use({ camera: false });
  test("The photos are not opened in an outdated tab", async ({ page }) => {
    const other = await twoTabs(page), choosers = await watchChoosers(page);
    await rename(other); await page.locator("#thumbs .add").click();
    await expect(notice(page)).toBeVisible();
    expect(choosers).toEqual([]);
  });
  test("A check that takes too long leads to a second tap", async ({ page }) => {
    const other = await twoTabs(page), choosers = await watchChoosers(page), slow = await holdStorage(other); await slow.active();
    await page.locator("#thumbs .add").click();
    await forgetTap(page);
    await slow();
    await expect(page.locator("#pagePhotoDialog")).toBeVisible(); await expect(page.locator("#pagePhotoTitle")).toHaveText("Tilføj sider");
    await expect(page.locator("#takePagePhotoBtn")).toBeHidden();
    expect(choosers).toEqual([]);
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click("#choosePagePhotoBtn")]);
    expect(chooser.isMultiple()).toBe(true);
  });
  test("An adult who has left the book while the answer was waited for is asked for no photos", async ({ page }) => {
    const other = await twoTabs(page), choosers = await watchChoosers(page), slow = await holdStorage(other); await slow.active();
    await page.locator("#thumbs .add").click();
    await page.evaluate(() => {
      Object.defineProperty(navigator, "userActivation", { configurable: true, value: { isActive: false, hasBeenActive: true } });
      location.hash = "#shelf";
    });
    await expect(page.locator("#start")).toBeVisible();
    await slow(); await expect(page.locator(".book")).toBeVisible(); await page.waitForTimeout(300);
    await expect(page.locator("#pagePhotoDialog")).toBeHidden(); expect(choosers).toEqual([]);
  });
  test("Photos for a page that is not selected any more when the answer comes are not opened", async ({ page }) => {
    const other = await twoTabs(page), choosers = await watchChoosers(page), answers = await watchAnswers(page), slow = await holdStorage(other); await slow.active();
    await pageAction(page, "insertAfterBtn", 0);
    await page.locator(".thumb > button").nth(1).click();
    await slow(); await answers(); await page.waitForTimeout(200);
    expect(choosers).toEqual([]); await expect(dialogs(page)).toHaveCount(0);
    await Promise.all([page.waitForEvent("filechooser"), pageAction(page, "insertAfterBtn")]);
  });
  test("Photos for the end of the book are opened whichever page is selected when the answer comes", async ({ page }) => {
    const other = await twoTabs(page), slow = await holdStorage(other); await slow.active();
    await page.locator("#thumbs .add").click(); await page.locator(".thumb > button").nth(1).click();
    await Promise.all([page.waitForEvent("filechooser"), slow()]);
  });
  for (const forgotten of [false, true]) {
    test(`An outdated tab shows the notice and nothing over it${forgotten ? ", also when the browser has forgotten the tap" : ""}`, async ({ page }) => {
      const other = await twoTabs(page), choosers = await watchChoosers(page), answers = await watchAnswers(page);
      await rename(other); if (forgotten) await forgetTap(page);
      await page.locator("#thumbs .add").click(); await answers();
      await expect(notice(page)).toBeVisible();
      await expect(dialogs(page)).toHaveCount(0); expect(choosers).toEqual([]);
      await expect(page.locator("#outdatedTitle")).toBeFocused();
    });
  }
  for (const action of ["Add", "Add, with the tap forgotten", "Crop again"]) for (const outdated of [true, false]) {
    test(`${action}: coming back asks again before anything opens, in ${outdated ? "an outdated tab" : "the newest tab, where the tap still counts once"}`, async ({ page }) => {
      const other = await twoTabs(page), choosers = await watchChoosers(page), answers = await watchAnswers(page);
      const crop = page.locator("#crop"), choose = page.locator("#choosePagePhotoBtn"), before = (await storedRows(page)).rows;
      await checkText(other);
      const slow = await holdStorage(other); await slow.active();
      if (action === "Crop again") await pageAction(page, "recropBtn"); else await page.locator("#thumbs .add").click();
      await answers.asked();
      if (action.includes("forgotten")) await forgetTap(page);
      if (outdated) { const writes = await watchAnswers(other, "readwrite"); await other.fill("#text", "Rettet i den anden fane."); await writes.asked(); }
      const slower = await holdStorage(other);   // Behind the first question and the other tab's correction.
      await comeBack(page); await answers.asked();
      await slow(); await slower.active(); await answers(); await page.waitForTimeout(300);
      expect(choosers, "the answer from before does not count").toEqual([]); await expect(crop).toBeHidden(); await expect(dialogs(page)).toHaveCount(0);
      await slower();
      if (outdated) {
        await expect(notice(page)).toBeVisible(); await expect(page.locator("#outdatedTitle")).toBeFocused();
        await expect(crop).toBeHidden(); await expect(dialogs(page)).toHaveCount(0);
        const { rows } = await storedRows(page);
        expect([Object.keys(rows), rows["recognised-0"].text, rows["recognised-1"]]).toEqual([Object.keys(before), "Rettet i den anden fane.", before["recognised-1"]]);
      } else if (action === "Crop again") await expect(crop).toBeVisible();
      else if (action.includes("forgotten")) { await expect(choose).toBeEnabled(); await Promise.all([page.waitForEvent("filechooser"), choose.click()]); } else await expect.poll(() => choosers.length).toBe(1);
      await page.waitForTimeout(300);
      expect(choosers.length).toBe(outdated || action === "Crop again" ? 0 : 1);
    });
  }
  test("Of the photos and a tool tapped later, only the tool opens", async ({ page }) => {
    const other = await twoTabs(page), choosers = await watchChoosers(page), slow = await holdStorage(other); await slow.active();
    await pageAction(page, "insertAfterBtn"); await pageAction(page, "phraseEdit");
    await slow();
    await expect(page.locator("#phraseEditor")).toBeVisible(); await page.waitForTimeout(200);
    expect(choosers).toEqual([]); await expect(dialogs(page)).toHaveCount(1);
  });
  test("Of two taps while the answer is waited for, one opens the photos", async ({ page }) => {
    const other = await twoTabs(page), choosers = await watchChoosers(page), slow = await holdStorage(other); await slow.active();
    await page.locator("#thumbs .add").click(); await page.locator("#thumbs .add").click();
    await slow();
    await expect.poll(() => choosers.length).toBe(1);
    await page.waitForTimeout(300); expect(choosers.length).toBe(1);
  });
});

test("The photo buttons wait for the answer to the latest question", async ({ page }) => {
  const other = await twoTabs(page), answers = await watchAnswers(page), buttons = page.locator("#takePagePhotoBtn, #choosePagePhotoBtn");
  await pageAction(page, "insertAfterBtn"); await answers(); await expect(buttons.last()).toBeEnabled(); await buttons.last().focus();
  const slow = await holdStorage(other); await slow.active();
  await comeBack(page); await expect(buttons.last()).toBeDisabled(); await expect(buttons.last()).not.toBeFocused();
  const slower = await holdStorage(other);   // Behind the first question, and before the second.
  await comeBack(page);
  await slow(); await slower.active(); await answers();
  await expect(buttons.first(), "the second is not answered yet").toBeDisabled(); await expect(buttons.last()).toBeDisabled();
  await slower();
  await expect(buttons.first()).toBeEnabled(); await expect(buttons.last()).toBeEnabled();
  await expect(buttons.last(), "the keyboard keeps its place").toBeFocused();
});

test("The answer for a photo dialog that was closed says nothing about the one opened after it", async ({ page }) => {
  const other = await twoTabs(page), answers = await watchAnswers(page), choose = page.locator("#choosePagePhotoBtn"), slow = await holdStorage(other); await slow.active();
  await pageAction(page, "insertAfterBtn"); await answers.asked();
  const slower = await holdStorage(other);
  await page.keyboard.press("Escape"); await pageAction(page, "replacePhotoBtn"); await answers.asked();
  await slow(); await slower.active(); await answers(); await page.waitForTimeout(200);
  await expect(choose).toBeDisabled();
  await slower(); await expect(choose).toBeEnabled();
});

test("A photo dialog closed and opened again at once can be used", async ({ page }) => {
  const other = await twoTabs(page), slow = await holdStorage(other); await slow.active();
  await pageAction(page, "replacePhotoBtn"); await expect(page.locator("#choosePagePhotoBtn")).toBeDisabled();
  // Before the browser has told that it was closed.
  await page.evaluate(() => { document.querySelector<HTMLElement>("#pagePhotoDialog .close")!.click(); document.getElementById("replacePhotoBtn")!.click(); });
  await slow();
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click("#choosePagePhotoBtn")]);
  await chooser.setFiles(fixture("side-overskrift.jpg"));
  await expect(page.locator("#crop")).toBeVisible();
});

// A tool: twice, and as often for having come back. The open dialog: twice.
for (const [what, action, most] of [["a tool", "recropBtn", 4], ["the photo dialog", "replacePhotoBtn", 2]] as const) {
  test(`However often an adult comes back while ${what} waits for an answer, it is asked for only once more`, async ({ page }) => {
    const other = await twoTabs(page), answers = await watchAnswers(page), slow = await holdStorage(other); await slow.active();
    await pageAction(page, action); await answers.asked();
    for (let i = 0; i < 5; i++) await comeBack(page);
    await slow();
    if (action === "recropBtn") await expect(page.locator("#crop")).toBeVisible(); else await expect(page.locator("#choosePagePhotoBtn")).toBeEnabled();
    await page.waitForTimeout(300);
    const asked = await answers.count();
    expect(asked, "not only the answer from before").toBeGreaterThan(1); expect(asked).toBeLessThanOrEqual(most);
  });
}

test("What is not wanted any more is not asked for again after coming back", async ({ page }) => {
  const other = await twoTabs(page), answers = await watchAnswers(page), slow = await holdStorage(other); await slow.active();
  await pageAction(page, "recropBtn"); await answers.asked();
  await comeBack(page); await readBook(page);
  const asked = await answers.count();
  await slow(); await answers(); await page.waitForTimeout(300);
  expect(await answers.count()).toBe(asked);
});

test("A photo pasted while a dialog is open is taken in", async ({ page }) => {
  await twoTabs(page); await openBookOptions(page);
  await pastePhoto(page);
  await expect(page.locator("#crop")).toBeVisible();
});

test("An adult who closes the photo dialog of an outdated tab before the answer comes is left in peace until they go on", async ({ page }) => {
  const other = await twoTabs(page), answers = await watchAnswers(page);
  await rename(other);
  const slow = await holdStorage(other); await slow.active();
  await pageAction(page, "insertAfterBtn"); await expect(page.locator("#takePagePhotoBtn")).toBeDisabled();
  await page.keyboard.press("Escape"); await expect(dialogs(page)).toHaveCount(0);
  await slow(); await answers(); await page.waitForTimeout(200);
  await expect(notice(page)).toBeHidden(); await expect(page.locator("#app")).toBeVisible();
  await pageAction(page, "insertAfterBtn");
  await expect(notice(page)).toBeVisible(); await expect(dialogs(page)).toHaveCount(0);
});

for (const [tool, start] of tools) {
  test(`${tool}: an adult who has gone back to reading before the answer comes is not interrupted`, async ({ page }) => {
    const other = await twoTabs(page), answers = await watchAnswers(page);
    await rename(other);
    const slow = await holdStorage(other); await slow.active();
    await start(page); await readBook(page);
    await slow(); await answers(); await page.waitForTimeout(200);
    await expect(notice(page)).toBeHidden(); await expect(page.locator("#crop")).toBeHidden(); await expect(dialogs(page)).toHaveCount(0);
    await expect(page.locator("#reader")).toBeVisible(); await expect(page.locator("body")).toHaveClass(/reading/);
    await openWorkshop(page);
    await expect(notice(page), "on the way back into the workshop").toBeVisible();
  });
}

test("Of several tools tapped before the answer comes, only the last one opens", async ({ page }) => {
  const other = await twoTabs(page), slow = await holdStorage(other); await slow.active();
  await pageAction(page, "recropBtn"); await pageAction(page, "ocrRegionsBtn"); await pageAction(page, "phraseEdit");
  await slow();
  await expect(page.locator("#phraseEditor")).toBeVisible(); await page.waitForTimeout(300);
  await expect(dialogs(page)).toHaveCount(1); await expect(page.locator("#crop")).toBeHidden();
});

test("A tool does not open over a dialog opened before the answer comes", async ({ page }) => {
  const other = await twoTabs(page), answers = await watchAnswers(page), slow = await holdStorage(other); await slow.active();
  await pageAction(page, "recropBtn"); await openBookOptions(page);
  await slow(); await answers(); await page.waitForTimeout(200);
  await expect(page.locator("#bookSettings")).toBeVisible(); await expect(page.locator("#crop")).toBeHidden();
});

test("Crop again opens nothing after the page was changed meanwhile", async ({ page }) => {
  const other = await twoTabs(page), slow = await holdStorage(other); await slow.active();
  await pageAction(page, "recropBtn", 0);
  await page.locator(".thumb > button").nth(1).click();
  await slow(); await page.waitForTimeout(500);
  await expect(page.locator("#crop")).toBeHidden();
  await pageAction(page, "recropBtn", 1);
  await expect(page.locator("#crop")).toBeVisible();
});

for (const [tool, start] of tools) {
  test(`${tool}: an outdated tab says so before the work, not after it`, async ({ page }) => {
    const other = await twoTabs(page);
    await rename(other);
    await start(page);
    await expect(notice(page)).toBeVisible();
    await expect(page.locator("#crop")).toBeHidden(); await expect(page.locator("dialog[open]")).toHaveCount(0);
  });
}

test("Whole-book recognition asks again when it starts, and reads no page in vain", async ({ page }) => {
  await quickRecognition(page);
  await openRecognisedBook(page, [photo, photo], [{ manualEdits: false }, { manualEdits: false }]); await openWorkshop(page);
  const other = await otherTab(page); await openWorkshop(other);
  await bookAction(page, "reprocessBookBtn"); await expect(page.locator("#bookRecognition")).toBeVisible();
  await rename(other);
  await comeBack(page); await expect(notice(page), "not over an open dialog").toBeHidden();
  await page.click("#batchStart");
  await expect(notice(page)).toBeVisible(); await expect(page.locator("#bookRecognition")).toBeHidden();
  expect(await page.evaluate(() => "readAgain" in window)).toBe(false);
  await page.click("#outdatedLoad"); await expect(page.locator("#bookTitle")).toHaveValue("Fra den anden fane");
  await expect(page.locator("#batchNotice")).toBeEmpty();
});

test("Whole-book recognition cancelled before the answer comes ends without the notice", async ({ page }) => {
  const other = await twoTabs(page), answers = await watchAnswers(page);
  await bookAction(page, "reprocessBookBtn"); await answers(); await page.locator("#batchIncludeManual").check();
  await rename(other);
  const slow = await holdStorage(other); await slow.active();
  await page.click("#batchStart"); await page.click("#batchCancel");
  await slow(); await answers();
  await expect(page.locator("#batchStart")).toBeVisible(); await expect(page.locator("#bookRecognition")).toBeVisible();
  await expect(notice(page)).toBeHidden();
});

test("No tool opens over a book that is being deleted when the answer comes", async ({ page }) => {
  const other = await twoTabs(page), answers = await watchAnswers(page), slow = await holdStorage(other); await slow.active();
  await pageAction(page, "recropBtn");
  const slower = await holdStorage(other);   // Behind the question, and before the deletion.
  await bookAction(page, "delBookBtn"); await page.click("#delBookBtn");
  await slow(); await answers(); await slower.active(); await page.waitForTimeout(500);
  await expect(page.locator("#crop")).toBeHidden(); await expect(page.locator("#app")).toBeVisible();
  await slower(); await expect(page.locator("#start")).toBeVisible();
});

test("An open dialog is not taken away on return; the notice comes once it is closed", async ({ page }) => {
  const other = await twoTabs(page);
  await pageAction(page, "phraseEdit"); await expect(page.locator("#phraseEditor")).toBeVisible();
  await rename(other); await comeBack(page); await page.waitForTimeout(300);
  await expect(notice(page)).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(notice(page)).toBeVisible();
});

test("A device that cannot answer does not keep the adult from going on", async ({ page }) => {
  await openRecognisedBook(page, [photo]); await openWorkshop(page);
  await page.evaluate(() => {
    const { transaction } = IDBDatabase.prototype;
    IDBDatabase.prototype.transaction = function (...args) { if (args[0] === "books") throw new Error("Not now"); return transaction.apply(this, args); };
  });
  await comeBack(page);
  await pageAction(page, "recropBtn");
  await expect(page.locator("#crop")).toBeVisible();
  await expect(notice(page)).toBeHidden();
});

test("A tab's own saves never lead to a notice, however fast", async ({ page }) => {
  await openRecognisedBook(page, [photo, photo]); await openWorkshop(page);
  await checkText(page);
  for (let i = 0; i < 25; i++) {
    await page.locator("#text").press("End"); await page.keyboard.type("x"); await comeBack(page);
    if (i % 5 === 0) { await page.locator(".thumb > button").nth((i / 5) % 2).click(); await comeBack(page); }
  }
  await goShelf(page); await page.locator(".book").click(); await openWorkshop(page); await comeBack(page);
  await allSaved(page); await page.waitForTimeout(300);
  await expect(notice(page)).toBeHidden(); await expect(page.locator("#app")).toBeVisible();
});
