import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { strFromU8, unzipSync } from "fflate";
import fs from "node:fs";
import { bookAction, fresh, openBookOptions, openRecognisedBook, readBook, seedBooks, setUiLanguage, toggleReadingSetup } from "./helpers";

test("The reading ruler starts off and follows visual lines when enabled", async ({ page }) => {
  await fresh(page);
  await seedBooks(page, [{ id: "guide", title: "Linjer", texts: ["Solen skinner.\n\nEn lille fugl synger.\n\nVi går ud."] }]);
  await page.locator(".book").click();
  await expect(page.locator("#guideTools")).toBeHidden();
  await toggleReadingSetup(page);
  await expect(page.locator('#guideSet button[data-v="aus"]')).toHaveClass(/\bon\b/, { timeout: 1500 });
  await page.click('#guideSet button[data-v="ruler"]');
  await toggleReadingSetup(page);
  await expect(page.locator("#guideTools")).toBeVisible();
  await expect(page.locator("#guideWindow")).toBeVisible();
  await expect(page.locator("#guideCount")).toHaveText("Linje 1 af 3");
  await expect.poll(() => page.locator('#reader .w[data-word="skinner"]').evaluate(word => {
    const range = document.createRange(); range.setStart(word.nextSibling!, 0); range.setEnd(word.nextSibling!, 1);
    return range.getBoundingClientRect().right <= document.querySelector("#guideWindow")!.getBoundingClientRect().right;
  }), { timeout: 1500 }).toBe(true);
  const first = (await page.locator("#guideWindow").boundingBox())!;
  await page.click("#guideNext");
  await expect(page.locator("#guideCount")).toHaveText("Linje 2 af 3");
  expect((await page.locator("#guideWindow").boundingBox())!.y).toBeGreaterThan(first.y);
  await page.click("#guidePrev");
  await expect(page.locator("#guideCount")).toHaveText("Linje 1 af 3");
  await expect(page.locator("#guidePrev")).toBeDisabled();
});

/** The ruler's veil: the spread shadow around the window, as [red, green, blue] (0–255) and alpha (0–1). */
const veil = (page: Page) => page.locator("#guideWindow").evaluate(el => {
  const shadow = getComputedStyle(el).boxShadow;
  const srgb = shadow.match(/color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)/);
  if (srgb) return { rgb: [1, 2, 3].map(i => Math.round(Number(srgb[i]) * 255)), alpha: Number(srgb[4] ?? 1) };
  const rgb = shadow.match(/rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)/)!;
  return { rgb: [1, 2, 3].map(i => Number(rgb[i])), alpha: Number(rgb[4] ?? 1) };
});

/** Words of the line inside the ruler window, and whether each (with its punctuation) lies fully inside the clear window. */
const activeLine = (page: Page) => page.evaluate(() => {
  const window = document.querySelector("#guideWindow")!, box = window.getBoundingClientRect(), border = parseFloat(getComputedStyle(window).borderTopWidth);
  const clear = { left: box.left + border, right: box.right - border, top: box.top + border, bottom: box.bottom - border };
  return [...document.querySelectorAll<HTMLElement>("#reader .w")].flatMap(word => {
    const r = word.getBoundingClientRect(), middle = (r.top + r.bottom) / 2;
    if (middle < box.top || middle > box.bottom) return [];
    let right = r.right;
    const after = word.nextSibling;
    if (after?.nodeType === Node.TEXT_NODE && /^\S/.test(after.textContent!)) {
      const range = document.createRange(); range.setStart(after, 0); range.setEnd(after, after.textContent!.match(/^\S+/)![0].length);
      right = range.getBoundingClientRect().right;
    }
    return [{ word: word.dataset.word, clear: r.left >= clear.left && right <= clear.right && r.top >= clear.top && r.bottom <= clear.bottom }];
  });
});

test("The ruler fades the rest of the page with a light veil in the page colour and leaves the active line clear", async ({ page }) => {
  await fresh(page);
  await seedBooks(page, [{ id: "light-veil", title: "Linjer", texts: ["Solen skinner.\n\nEn lille fugl synger.\n\nVi går ud."] }]);
  await page.locator(".book").click();
  await page.click("#guideBtn");
  await expect(page.locator("#guideWindow")).toBeVisible();
  // A light veil instead of the dark one: the other lines and the picture fade, the page does not turn grey (#204).
  expect(await veil(page)).toEqual({ rgb: [255, 255, 255], alpha: expect.closeTo(.65, 1) });
  expect(await page.locator("#guideWindow").evaluate(el => getComputedStyle(el).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
  await expect.poll(() => activeLine(page)).toEqual([{ word: "Solen", clear: true }, { word: "skinner", clear: true }]);
  await page.click("#guideNext");
  await expect.poll(() => activeLine(page)).toEqual(["En", "lille", "fugl", "synger"].map(word => ({ word, clear: true })));
  // On a yellow page the veil is yellow too, so the page keeps its colour.
  await toggleReadingSetup(page); await page.click('#bg button[data-v="#fdf0b8"]'); await toggleReadingSetup(page);
  await expect.poll(() => veil(page)).toEqual({ rgb: [253, 240, 184], alpha: expect.closeTo(.65, 1) });
});

test("The ruler follows read-aloud words even when word highlighting is off", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __utterance?: SpeechSynthesisUtterance };
    Object.defineProperty(window, "speechSynthesis", { configurable: true, value: {
      speaking: false, getVoices: () => [], cancel: () => {}, speak: (u: SpeechSynthesisUtterance) => { w.__utterance = u; },
    } });
  });
  await fresh(page);
  await seedBooks(page, [{ id: "speech-guide", title: "Linjer", texts: ["Solen skinner.\n\nEn lille fugl synger."] }]);
  await page.locator(".book").click();
  await toggleReadingSetup(page); await page.click('#guideSet button[data-v="ruler"]'); await toggleReadingSetup(page);
  await page.click("#readBtn");
  await page.evaluate(() => {
    const u = (window as unknown as { __utterance: SpeechSynthesisUtterance }).__utterance;
    u.onboundary?.({ name: "word", charIndex: u.text.indexOf("fugl") } as SpeechSynthesisEvent);
  });
  await expect(page.locator("#guideCount")).toHaveText("Linje 2 af 2", { timeout: 1500 });
  await expect(page.locator("#reader .w.speaking")).toHaveCount(0);
});

test("One-line mode shows a large line and keeps punctuation and syllable colours", async ({ page }) => {
  await fresh(page);
  await seedBooks(page, [{ id: "one-line", title: "Én linje", texts: ["Solen skinner.\n\nEn lille fugl synger."] }]);
  await page.locator(".book").click();
  await toggleReadingSetup(page);
  await page.click('#mode button[data-v="beides"]');
  await page.click('#guideSet button[data-v="line"]');
  await toggleReadingSetup(page);
  await expect(page.locator("#guideLine")).toBeVisible({ timeout: 1500 });
  await expect(page.locator("#reader")).toBeHidden();
  await expect(page.locator("#guideLine")).toHaveText("Solen skinner.");
  expect(await page.locator("#guideLine").evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(40);
  const colour = await page.locator('#guideLine .w[data-word="Solen"] .s').first().evaluate(el => getComputedStyle(el).color);
  expect(colour).toBe("rgb(47, 63, 224)");
  await page.click("#guideNext");
  await expect(page.locator("#guideLine")).toHaveText("En lille fugl synger.");
});

test("The ruler covers syllable arcs on a photographed page and stays aligned after rotation", async ({ page }) => {
  await fresh(page);
  await openRecognisedBook(page, ["side-da.jpg"]);
  await toggleReadingSetup(page); await page.click('#mode button[data-v="beides"]');
  await page.click('#guideSet button[data-v="ruler"]'); await toggleReadingSetup(page);
  await page.evaluate(() => document.fonts.ready.then(() => {}));
  const inside = async () => page.evaluate(() => {
    const word = document.querySelector("#reader .w")!, window = document.querySelector("#guideWindow")!;
    const box = window.getBoundingClientRect(), r = word.getBoundingClientRect();
    const last = word.querySelector(".s:last-child")!.getBoundingClientRect();
    return box.top <= r.top && box.bottom >= last.bottom && box.left <= r.left && box.right >= r.right;
  });
  await expect.poll(inside).toBe(true);
  await page.setViewportSize({ width: 1180, height: 820 });
  await expect.poll(inside).toBe(true);
  await toggleReadingSetup(page); await page.click('#guideSet button[data-v="line"]'); await toggleReadingSetup(page);
  await expect(page.locator("#guideLine")).toBeVisible();
  await expect(page.locator("#reader")).toBeHidden();
});

test("Touch swipes and arrow keys change lines without turning the book page", async ({ page }) => {
  await fresh(page);
  await seedBooks(page, [{ id: "navigate-guide", title: "Linjer", texts: ["En første linje.\n\nEn anden linje.\n\nEn tredje linje.", "En anden side."] }]);
  await page.locator(".book").click();
  await toggleReadingSetup(page); await page.click('#guideSet button[data-v="ruler"]'); await toggleReadingSetup(page);
  await page.locator("#guideTools").dispatchEvent("pointerdown", { pointerId: 12, pointerType: "touch", clientX: 50, clientY: 140, isPrimary: true });
  await page.locator("#guideTools").dispatchEvent("pointerup", { pointerId: 12, pointerType: "touch", clientX: 50, clientY: 50, isPrimary: true });
  await expect(page.locator("#guideCount")).toHaveText("Linje 2 af 3", { timeout: 1500 });
  await expect(page.locator("#count")).toHaveText("1 / 2");
  await page.locator("#guideNext").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator("#guideCount")).toHaveText("Linje 3 af 3");
  await page.keyboard.press("ArrowUp");
  await expect(page.locator("#guideCount")).toHaveText("Linje 2 af 3");
});

test("Line-guide choices belong to each reader and a new reader starts without the guide", async ({ page }) => {
  await fresh(page); await page.click("#demoBtn"); await toggleReadingSetup(page);
  const first = await page.locator("#profileSel").inputValue();
  await page.click('#guideSet button[data-v="ruler"]');
  await page.fill("#profileName", "Bo"); await page.click("#profileAdd");
  const second = await page.locator("#profileSel").inputValue();
  await expect(page.locator('#guideSet button[data-v="aus"]')).toHaveClass(/\bon\b/);
  await page.selectOption("#profileSel", first); await toggleReadingSetup(page);
  await expect(page.locator("#guideTools")).toBeVisible();
  await page.reload(); await expect(page.locator("#guideTools")).toBeVisible();
  await toggleReadingSetup(page); await page.selectOption("#profileSel", second); await toggleReadingSetup(page);
  await expect(page.locator("#guideTools")).toBeHidden();
});

test("One-line speech follows words and ignores a cancelled reading session", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __spoken: SpeechSynthesisUtterance[] };
    w.__spoken = [];
    Object.defineProperty(window, "speechSynthesis", { configurable: true, value: {
      speaking: false, getVoices: () => [], cancel: () => {}, speak: (u: SpeechSynthesisUtterance) => { w.__spoken.push(u); },
    } });
  });
  await fresh(page);
  await seedBooks(page, [{ id: "speech-line", title: "Linjer", texts: ["Solen skinner.\n\nEn fugl synger."] }]);
  await page.locator(".book").click();
  await toggleReadingSetup(page); await page.click('#guideSet button[data-v="line"]');
  await page.click('#highlightSet button[data-v="an"]'); await toggleReadingSetup(page);
  await page.click("#readBtn");
  const boundary = () => page.evaluate(() => {
    const u = (window as unknown as { __spoken: SpeechSynthesisUtterance[] }).__spoken[0];
    u.onboundary?.({ name: "word", charIndex: u.text.indexOf("fugl") } as SpeechSynthesisEvent);
  });
  await boundary();
  await expect(page.locator("#guideLine")).toHaveText("En fugl synger.");
  await expect(page.locator('#guideLine .w[data-word="fugl"]')).toHaveClass(/speaking/);
  await page.click("#guidePrev");
  await boundary();
  await expect(page.locator("#guideLine")).toHaveText("Solen skinner.");
  await expect(page.locator("#guideLine .speaking")).toHaveCount(0);
  await page.locator('#guideLine .w[data-word="Solen"]').click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __spoken: SpeechSynthesisUtterance[] }).__spoken.at(-1)?.text)).toBe("Solen");
});

test("Line guides use the UI language and keep every line when exporting a book", async ({ page }, info) => {
  await fresh(page);
  await seedBooks(page, [{ id: "guide-export", title: "Linjer", texts: ["Solen skinner.\n\nEn fugl synger."] }]);
  await page.locator(".book").click();
  await toggleReadingSetup(page); await page.click('#guideSet button[data-v="line"]'); await toggleReadingSetup(page);
  for (const [lang, count, next, help] of [["da", "Linje 1 af 2", "Næste linje", "Følg en linje"], ["de", "Zeile 1 von 2", "Nächste Zeile", "Zeile folgen"], ["en", "Line 1 of 2", "Next line", "Follow a line"]]) {
    await setUiLanguage(page, lang);
    await expect(page.locator("#guideCount")).toHaveText(count);
    await expect(page.locator("#guideNext")).toHaveAccessibleName(next);
    // While the help is on, the button still names the help, not its opposite (#204).
    await expect(page.locator("#guideBtn")).toHaveAccessibleName(help);
    await expect(page.locator("#guideBtn")).toHaveAttribute("aria-pressed", "true");
  }
  const [download] = await Promise.all([page.waitForEvent("download"), bookAction(page, "exportBtn")]);
  const file = info.outputPath("guide.epub"); await download.saveAs(file);
  const files = unzipSync(new Uint8Array(fs.readFileSync(file)));
  const text = strFromU8(files["OEBPS/page1.xhtml"]);
  expect(text).toContain('data-word="Solen"'); expect(text).toContain('data-word="synger"');
  expect(text).not.toContain("guideWindow"); expect(text).not.toContain("guideLine");
});

/** A book in the one-line guide with word practice on, so that its words can be used from the keyboard. */
async function openPracticeLine(page: Page, texts: string[]) {
  await fresh(page);
  await seedBooks(page, [{ id: "line-focus", title: "Linjer", texts }]);
  await page.locator(".book").click();
  await toggleReadingSetup(page);
  await page.click('#practiceSet button[data-v="an"]'); await page.click('#guideSet button[data-v="line"]');
  await toggleReadingSetup(page);
  await expect(page.locator("#guideLine")).toBeVisible();
}

/** Change the window size and wait until everything that answers to it has drawn, the delayed fitting of the page too. */
async function resizeAndDraw(page: Page, size: { width: number; height: number }) {
  await page.evaluate(() => {
    (window as unknown as { resized: Promise<void> }).resized = new Promise(done => addEventListener("resize", () =>
      setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => done())), 150), { once: true }));
  });
  await page.setViewportSize(size);
  await page.evaluate(() => (window as unknown as { resized: Promise<void> }).resized);
}

const lineWord = (page: Page, word: string) => page.locator(`#guideLine .w[data-word="${word}"]`);

test("A word in the one-line guide keeps the keyboard focus when the window changes size", async ({ page }) => {
  await openPracticeLine(page, ["En lille mus bor her."]);
  await lineWord(page, "mus").focus();
  await resizeAndDraw(page, { width: 1180, height: 820 });
  await expect(lineWord(page, "mus")).toBeFocused({ timeout: 1500 });
  await page.keyboard.press("Enter");
  await expect(page.locator("#wordHelp")).toBeVisible({ timeout: 1500 });
  await expect(page.locator("#chosenWord")).toHaveText("mus");
  // The word help gives the focus back to the word it came from, also when the tablet was turned meanwhile.
  await resizeAndDraw(page, { width: 820, height: 1180 });
  await page.keyboard.press("Escape");
  await expect(lineWord(page, "mus")).toBeFocused({ timeout: 1500 });
});

test("A word in the one-line guide keeps the keyboard focus when a font has loaded", async ({ page }) => {
  await openPracticeLine(page, ["En lille mus bor her."]);
  await lineWord(page, "mus").focus();
  await page.evaluate(async () => {
    const font = [...document.fonts].find(f => f.status === "unloaded")!;
    const drawn = new Promise(done => document.fonts.addEventListener("loadingdone", done, { once: true }));
    await font.load(); await drawn;
  });
  await expect(lineWord(page, "mus")).toBeFocused({ timeout: 1500 });
  await page.keyboard.press("Enter");
  await expect(page.locator("#chosenWord")).toHaveText("mus", { timeout: 1500 });
});

test("When the lines break elsewhere, the one-line guide shows the line of the focused word", async ({ page }) => {
  await openPracticeLine(page, ["En lille mus bor her i det store hus ved den blå sø."]);
  await expect(page.locator("#guideCount")).toHaveText("Linje 1 af 2");
  // The last word of the first line comes to a later line on a narrow screen.
  const last = (await page.locator("#guideLine .w").last().getAttribute("data-word"))!;
  await lineWord(page, last).focus();
  await resizeAndDraw(page, { width: 360, height: 780 });
  await expect(page.locator("#guideCount")).not.toHaveText(/^Linje 1 /, { timeout: 1500 });
  await expect(lineWord(page, last)).toBeFocused({ timeout: 1500 });
  await page.keyboard.press("Enter");
  await expect(page.locator("#chosenWord")).toHaveText(last, { timeout: 1500 });
});

test("Drawing the line again neither takes the focus from elsewhere nor scrolls", async ({ page }) => {
  await openPracticeLine(page, ["En lille mus bor her.\n\nEn fugl synger.\n\nSolen skinner."]);
  await page.click("#guideNext");
  for (const id of ["guideNext", "guideBtn"]) {
    await page.locator("#" + id).focus();
    await resizeAndDraw(page, { width: 1180, height: 820 });
    await expect(page.locator("#" + id)).toBeFocused({ timeout: 1500 });
    await resizeAndDraw(page, { width: 820, height: 1180 });
    await expect(page.locator("#" + id)).toBeFocused({ timeout: 1500 });
  }
  // A focused word that was scrolled out of view stays where it is.
  await page.addStyleTag({ content: "body { padding-bottom: 2000px !important; }" });   // Room to scroll.
  await lineWord(page, "fugl").focus();
  const top = await page.evaluate(() => { window.scrollTo(0, document.documentElement.scrollHeight); return window.scrollY; });
  expect(top).toBeGreaterThan(0);
  expect(await lineWord(page, "fugl").evaluate(w => { const r = w.getBoundingClientRect(); return r.bottom <= 0 || r.top >= innerHeight; })).toBe(true);
  await resizeAndDraw(page, { width: 821, height: 1180 });
  await expect(lineWord(page, "fugl")).toBeFocused({ timeout: 1500 });
  expect(await page.evaluate(() => window.scrollY)).toBeCloseTo(top, 0);
});

test("After moving to another line or page the focus is on the line, not on another word", async ({ page }) => {
  await openPracticeLine(page, ["En lille mus bor her.\n\nEn fugl synger.", "En lille kat sover her."]);
  const line = page.locator("#guideLine");
  // The same word stands first in every line: it is still another word.
  await lineWord(page, "En").focus();
  await page.keyboard.press("ArrowDown");
  await expect(line).toHaveText("En fugl synger.");
  await expect(line).toBeFocused({ timeout: 1500 });
  await page.keyboard.press("Enter");
  await expect(page.locator("#wordHelp")).toBeHidden();
  await page.keyboard.press("Tab");
  await expect(lineWord(page, "En")).toBeFocused({ timeout: 1500 });
  await page.keyboard.press("ArrowUp");
  await lineWord(page, "lille").focus();
  await page.keyboard.press("ArrowRight");
  await expect(line).toHaveText("En lille kat sover her.");
  await expect(line).toBeFocused({ timeout: 1500 });
  // The line keeps the focus as well when it is drawn again.
  await resizeAndDraw(page, { width: 1180, height: 820 });
  await expect(line).toBeFocused({ timeout: 1500 });
});

test("When word practice is switched off, the focus goes from the word to the line", async ({ page }) => {
  await openPracticeLine(page, ["En lille mus bor her."]);
  await lineWord(page, "mus").focus();
  // Without a click, which would move the focus itself: the words are no buttons any more.
  await page.evaluate(() => document.querySelector<HTMLElement>('#practiceSet button[data-v="aus"]')!.click());
  await expect(page.locator('#guideLine .w[role="button"]')).toHaveCount(0);
  await expect(page.locator("#guideLine")).toBeFocused({ timeout: 1500 });
});

test.describe("A text that arrives late", () => {
  test.use({ serviceWorkers: "block" });   // The download is held back below.

  test("The focus does not go to the word that takes the place of the focused one", async ({ page }) => {
    await fresh(page);
    await page.click("#demoBtn");
    await expect(page.locator("#reader .tbox").first()).toContainText("pindsvin");
    await toggleReadingSetup(page);
    await page.click('#practiceSet button[data-v="an"]'); await page.click('#guideSet button[data-v="line"]');
    await toggleReadingSetup(page);
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/sample/de.json", async route => { await pending; await route.continue(); });
    await openBookOptions(page);
    await Promise.all([page.waitForRequest("**/sample/de.json"), page.click('#langSet button[data-v="de"]')]);
    await readBook(page);
    await lineWord(page, "Det").focus();
    await page.keyboard.press("Tab");
    await expect(lineWord(page, "lille")).toBeFocused();
    // The German sample is the same page of the same book: only its text is another one.
    release();
    await expect(lineWord(page, "kleine")).toBeVisible();
    await expect(page.locator("#guideLine")).toBeFocused({ timeout: 1500 });
    await page.keyboard.press("Enter");
    await expect(page.locator("#wordHelp")).toBeHidden();
    await page.keyboard.press("Tab");
    await expect(lineWord(page, "Der")).toBeFocused({ timeout: 1500 });
  });
});
