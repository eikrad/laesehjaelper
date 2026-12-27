import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { fresh, openBookOptions, openRecognisedBook, readBook, seedBooks, toggleReadingSetup } from "./helpers";

// The words of the page are drawn again for many reasons. With word practice on they are buttons, and
// whoever reads with the keyboard stays at their word (the one-line guide has its own tests in guide.spec.ts).

const word = (page: Page, text: string) => page.locator(`#reader .w[data-word="${text}"]`);

/** Choose a setting without a click, which would move the focus itself. */
const choose = (page: Page, id: string, value: string) =>
  page.evaluate(([id, value]) => document.querySelector<HTMLElement>(`#${id} button[data-v="${value}"]`)!.click(), [id, value]);

/** Switch word practice on in the open book, so that its words can be used from the keyboard. */
async function practise(page: Page) {
  await toggleReadingSetup(page);
  await page.click('#practiceSet button[data-v="an"]');
  await toggleReadingSetup(page);
}

async function openText(page: Page, texts: string[]) {
  await fresh(page);
  await seedBooks(page, [{ id: "page-focus", title: "Ord", texts }]);
  await page.locator(".book").click();
  await practise(page);
}

test.describe("The Danish word list arrives late", () => {
  test.use({ serviceWorkers: "block" });   // The download is held back below.

  for (const [view, open] of [
    ["book page", async (page: Page) => { await fresh(page); await openRecognisedBook(page, ["side-da.jpg"]); await practise(page); }],
    ["plain text", (page: Page) => openText(page, ["Pindsvinet Søren bor i haven."])],
  ] as const) {
    test(`A word keeps the keyboard focus when its word parts appear (${view})`, async ({ page }) => {
      let release!: () => void;
      const pending = new Promise<void>(resolve => { release = resolve; });
      await page.route("**/lang/da-words.js", async route => { await pending; await route.continue(); });
      await open(page);
      await expect(page.locator("#reader .tbox")).toHaveCount(view === "book page" ? 3 : 0);
      await Promise.all([page.waitForRequest("**/lang/da-words.js"), choose(page, "mode", "morf")]);
      await word(page, "Pindsvinet").focus();
      await expect(word(page, "Pindsvinet")).toBeFocused();
      release();
      await expect(word(page, "Pindsvinet").locator(".s")).toHaveText(["Pind", "svin", "et"]);
      await expect(word(page, "Pindsvinet")).toBeFocused({ timeout: 1500 });
      await page.keyboard.press("Enter");
      await expect(page.locator("#chosenWord")).toHaveText("Pindsvinet", { timeout: 1500 });
    });
  }
});

/** Draw the page again and wait until the delayed fitting has run too. */
async function drawAgain(page: Page) {
  await page.evaluate(() => { document.querySelector<HTMLElement>("#reader .w")!.dataset.old = "1"; });
  await choose(page, "sylWordsSet", "lange");
  await expect(page.locator("#reader .w[data-old]")).toHaveCount(0);
  await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
}

test("Drawing the page again neither takes the focus from elsewhere nor scrolls", async ({ page }) => {
  await openText(page, ["En lille mus bor her.\n\nEn fugl synger."]);
  await page.locator("#guideBtn").focus();
  await drawAgain(page);
  await expect(page.locator("#guideBtn")).toBeFocused({ timeout: 1500 });
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await drawAgain(page);
  await expect(page.locator("body")).toBeFocused({ timeout: 1500 });
  // A focused word that was scrolled out of view stays where it is.
  await page.addStyleTag({ content: "body { padding-bottom: 3000px !important; }" });   // Room to scroll.
  await word(page, "mus").focus();
  const top = await page.evaluate(() => { window.scrollTo(0, 2000); return window.scrollY; });
  expect(await word(page, "mus").evaluate(w => w.getBoundingClientRect().bottom)).toBeLessThan(0);
  await drawAgain(page);
  await expect(word(page, "mus")).toBeFocused({ timeout: 1500 });
  expect(await page.evaluate(() => window.scrollY)).toBeCloseTo(top, 0);
});

test("A word that stands on the page more than once keeps the focus at its own place", async ({ page }) => {
  await openText(page, ["En mus og en mus."]);
  await word(page, "mus").last().focus();
  await drawAgain(page);
  await expect(word(page, "mus").last()).toBeFocused({ timeout: 1500 });
});

async function expectNoFrameAfterClick(page: Page) {
  const box = (await page.locator("#reader p").boundingBox())!;
  await page.locator("#reader p").click({ position: { x: box.width - 5, y: box.height - 5 } });   // Beside the words.
  await page.keyboard.press("Shift");
  await expect(page.locator("#reader:focus-visible")).toHaveCount(0, { timeout: 1500 });
}

test("After turning the page the focus is on the page, not on another word", async ({ page }) => {
  await openText(page, ["En lille mus bor her.", "En lille kat sover her."]);
  const reader = page.locator("#reader");
  // The same word stands first on both pages: it is still another word.
  await word(page, "En").focus();
  await page.keyboard.press("ArrowRight");
  await expect(reader).toHaveText("En lille kat sover her.");
  await expect(reader).toBeFocused({ timeout: 1500 });
  await page.keyboard.press("Enter");
  await expect(page.locator("#wordHelp")).toBeHidden();
  // The page keeps the focus as well when it is drawn again, and Tab goes to its first word.
  await drawAgain(page);
  await expect(reader).toBeFocused({ timeout: 1500 });
  await page.keyboard.press("Tab");
  await expect(word(page, "En")).toBeFocused({ timeout: 1500 });
  await expectNoFrameAfterClick(page);
});

test("When word practice is switched off, the focus goes from the word to the page", async ({ page }) => {
  await openText(page, ["En lille mus bor her."]);
  await word(page, "mus").focus();
  await choose(page, "practiceSet", "aus");   // The words are no buttons any more.
  await expect(page.locator('#reader .w[role="button"]')).toHaveCount(0);
  await expect(page.locator("#reader")).toBeFocused({ timeout: 1500 });
});

test.describe("A text that arrives late", () => {
  test.use({ serviceWorkers: "block" });   // The download is held back below.

  test("The focus does not go to the word that takes the place of the focused one", async ({ page }) => {
    await fresh(page);
    await page.click("#demoBtn");
    await expect(page.locator("#reader .tbox").first()).toContainText("pindsvin");
    await practise(page);
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/sample/de.json", async route => { await pending; await route.continue(); });
    await openBookOptions(page);
    await Promise.all([page.waitForRequest("**/sample/de.json"), page.click('#langSet button[data-v="de"]')]);
    await readBook(page);
    await word(page, "lille").focus();
    // The German sample is the same page of the same book: only its text is another one.
    release();
    await expect(word(page, "kleine")).toBeVisible();
    await expect(page.locator("#reader")).toBeFocused({ timeout: 1500 });
    await page.keyboard.press("Enter");
    await expect(page.locator("#wordHelp")).toBeHidden();
  });
});

test("Clicking the page shows no focus frame around it, also when a key is pressed afterwards", async ({ page }) => {
  await openText(page, ["En lille mus bor her."]);
  await expectNoFrameAfterClick(page);
});

test.describe("The window loses the focus", () => {
  const focus = (page: Page) => page.evaluate(() => ({ window: document.hasFocus(), on: document.activeElement!.id || document.activeElement!.localName }));

  /** The first of two books, with its second page in focus, in a window that is then minimised. Returns the way back to the window. */
  async function leaveWindow(page: Page) {
    await fresh(page);
    await seedBooks(page, [{ id: "first", title: "Første", texts: ["En lille mus bor her.", "En lille kat sover her."] }, { id: "next", title: "Anden", texts: ["En fugl synger."] }]);
    await page.locator(".book", { hasText: "Første" }).click();
    await practise(page);
    await word(page, "mus").press("ArrowRight");
    await expect(page.locator("#reader")).toHaveText("En lille kat sover her.");
    // Playwright pretends that every window has the focus. Only a connection that has switched this on can switch it off.
    const cdp = await page.context().newCDPSession(page);
    for (const enabled of [true, false]) await cdp.send("Emulation.setFocusEmulationEnabled", { enabled });
    const { windowId } = await cdp.send("Browser.getWindowForTarget");
    const show = (windowState: "minimized" | "normal") => cdp.send("Browser.setWindowBounds", { windowId, bounds: { windowState } });
    await expect.poll(() => focus(page)).toEqual({ window: true, on: "reader" });
    await show("minimized");
    await expect.poll(() => focus(page)).toEqual({ window: false, on: "reader" });
    return () => show("normal");
  }

  test("The page still has the focus when the window gets it back", async ({ page }) => {
    const comeBack = await leaveWindow(page);
    await comeBack();
    await expect.poll(() => focus(page)).toEqual({ window: true, on: "reader" });
    await page.keyboard.press("Tab");
    await expect(word(page, "En")).toBeFocused({ timeout: 1500 });
  });

  test("A book left meanwhile leaves no focus frame behind for the next one", async ({ page }) => {
    const comeBack = await leaveWindow(page);
    await page.goBack();
    await expect(page.locator("#start")).toBeVisible();
    await expect.poll(() => focus(page)).toEqual({ window: false, on: "body" });
    await comeBack();
    await expect.poll(() => focus(page)).toEqual({ window: true, on: "body" });
    await page.locator(".book", { hasText: "Anden" }).click();
    await expect(page.locator("#reader")).toHaveText("En fugl synger.");
    await expectNoFrameAfterClick(page);
  });
});
