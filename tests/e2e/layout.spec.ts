import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { pageAction, bookAction, checkText, expectSyllableBowsInsideBoxes, failWrites, fixture, fresh, goShelf, leaveCheck, openRecognisedBook, openWorkshop, seedBooks, setUiLanguage, storageWorks, storedRows, toggleReadingSetup } from "./helpers";

test.use({ recognition: "standard" });

// Layout checks. Unlike the other specs, these run at every screen size the app is
// designed for: phone, tablet portrait, tablet landscape and laptop (see playwright.config.ts).

test.beforeEach(async ({ page }) => { await fresh(page); });

/**
 * On wide screens, reading leaves room for the page-turn buttons at the screen edges (#202): `box` uses
 * all the width between them and nothing more.
 */
async function expectBetweenEdgeButtons(page: Page, box: { x: number; width: number }, name: string) {
  const left = (await page.locator("#edgePrev").boundingBox())!, right = (await page.locator("#edgeNext").boundingBox())!;
  expect(box.x, `${name} starts right after the previous-page button`).toBeGreaterThanOrEqual(left.x + left.width);
  expect(box.x, `${name} starts right after the previous-page button`).toBeLessThanOrEqual(left.x + left.width + 16);
  expect(box.x + box.width, `${name} ends right before the next-page button`).toBeLessThanOrEqual(right.x);
  expect(box.x + box.width, `${name} ends right before the next-page button`).toBeGreaterThanOrEqual(right.x - 16);
}

test("The reading page uses the available area above one compact helper bar", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg"]);
  await expect(async () => {
    const bar = (await page.locator(".bookbar").boundingBox())!;
    const dock = (await page.locator("#dock").boundingBox())!;
    const reader = (await page.locator("#reader").boundingBox())!;
    const paper = (await page.locator("#reader .pageview").boundingBox())!;
    expect(bar.y + bar.height, "only a compact book header above the page").toBeLessThanOrEqual(64);
    expect(dock.height, "one row of reading helpers").toBeLessThanOrEqual(76);
    expect(paper.y).toBeGreaterThanOrEqual(bar.y + bar.height);
    expect(paper.y + paper.height).toBeLessThanOrEqual(dock.y);
    // The original fixture is 1200 × 1600. Either width or remaining height must constrain it.
    const largest = Math.min(reader.width, (dock.y - paper.y - 4) * .75);
    expect(paper.width, "no unused space that could enlarge the complete page").toBeGreaterThanOrEqual(largest - 2);
    expect(paper.width / paper.height).toBeCloseTo(.75, 2);
    expect(await page.evaluate(() => document.documentElement.scrollHeight), "reading a fitted page needs no vertical scrolling").toBeLessThanOrEqual(page.viewportSize()!.height + 1);
  }).toPass({ timeout: 5000 });
  await expect(page.locator("#readBtn span")).toBeVisible();
  await expect(page.locator("#guideBtnLabel")).toBeVisible();
});

test("After reading aloud, \"your turn\" and the questions for reading together stay on screen above the reading bar", async ({ page }, info) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "speechSynthesis", { configurable: true, value: {
      speaking: false, getVoices: () => [], cancel: () => {},
      speak: (u: SpeechSynthesisUtterance) => { setTimeout(() => u.onend?.(new Event("end") as SpeechSynthesisEvent), 30); },
    } });
  });
  await setUiLanguage(page, "de");   // The longest prompt.
  await openRecognisedBook(page, ["side-da.jpg"]);
  await toggleReadingSetup(page); await page.click("#togetherSet button[data-v=an]"); await toggleReadingSetup(page);
  await page.click("#readBtn");
  await expect(page.locator("#yourTurn")).toBeVisible();
  await page.click("#togetherBtn");
  await expect(page.locator("#together")).toBeVisible();
  const viewport = page.viewportSize()!;
  await expect(async () => {
    const controls = (await page.locator("#readBtn").boundingBox())!;
    const paper = (await page.locator("#reader .pageview").boundingBox())!;
    for (const id of ["yourTurn", "againBtn", "together", "togetherBtn"]) {
      const b = (await page.locator(`#${id}`).boundingBox())!;
      expect(b.x, id).toBeGreaterThanOrEqual(0);
      expect(b.y, id).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width, id).toBeLessThanOrEqual(viewport.width);
      expect(b.y + b.height, `${id} on screen without scrolling`).toBeLessThanOrEqual(viewport.height);
    }
    for (const id of ["yourTurn", "together"]) {
      const b = (await page.locator(`#${id}`).boundingBox())!;
      expect(b.y + b.height, `${id} above the reading controls`).toBeLessThanOrEqual(controls.y);
      expect(b.y, `${id} below the page, so it covers no page text`).toBeGreaterThanOrEqual(paper.y + paper.height);
    }
    expect(await page.evaluate(() => document.documentElement.scrollHeight), "no scrolling needed").toBeLessThanOrEqual(viewport.height + 1);
  }).toPass({ timeout: 5000 });
  await expect.poll(() => smallControls(page, 48, "#dock")).toEqual([]);
  await page.screenshot({ path: info.outputPath("your-turn-and-questions.png") });
});

test("Book recognition options fit every screen in all interface languages", async ({ page }, info) => {
  await openRecognisedBook(page, ["side-da.jpg"]);
  for (const [ui, title] of [["da", "Genkend hele bogen igen"], ["de", "Gesamtes Buch neu erkennen"], ["en", "Recognise the entire book again"]]) {
    await setUiLanguage(page, ui); await openWorkshop(page);
    await page.click("#bookMenuBtn");
    await page.getByRole("menuitem", { name: title, exact: true }).click();
    const dialog = page.locator("#bookRecognition");
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAccessibleName(title);
    await expect(page.locator("#batchIncludeManual")).not.toBeChecked();
    await expect(page.locator("#batchStart")).toBeDisabled();
    await page.locator("#batchIncludeManual").check();
    await expect(page.locator("#batchStart")).toBeEnabled();
    expect(await dialog.evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
    await expect.poll(() => smallControls(page, 44, "#bookRecognition")).toEqual([]);
    await dialog.screenshot({ path: info.outputPath(`book-recognition-${ui}.png`) });
    await page.keyboard.press("Escape");
    await expect(page.locator("#bookMenuBtn"), "back on the menu that opened it").toBeFocused();
    await page.click("#readBookBtn");
  }
});

test("OCR region editing fits every screen and supports drawing and keyboard controls", async ({ page }, info) => {
  await openRecognisedBook(page, ["side-da.jpg"]);
  for (const ui of ["da", "de", "en"]) {
    await setUiLanguage(page, ui);
    await checkText(page); await pageAction(page, "ocrRegionsBtn");
    const d = page.locator("#ocrRegionsEditor");
    await expect(d).toBeVisible();
    const surface = page.locator("#regionsSurface"); await surface.scrollIntoViewIfNeeded();
    const r = (await surface.boundingBox())!;
    if (info.project.use.hasTouch) {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: r.x + r.width * 0.1, y: r.y + r.height * 0.75 }] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: r.x + r.width * 0.9, y: r.y + r.height * 0.95 }] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await cdp.detach();
    } else {
      await page.mouse.move(r.x + r.width * 0.1, r.y + r.height * 0.75); await page.mouse.down();
      await page.mouse.move(r.x + r.width * 0.9, r.y + r.height * 0.95, { steps: 4 }); await page.mouse.up();
    }
    await expect(page.locator("#regionList button")).toHaveCount(1);
    await page.locator("#regionList button").click();
    await page.fill("#regionTop", "85"); await page.locator("#regionAdd").focus(); await page.keyboard.press("Enter");
    await expect(page.locator("#regionList button")).toHaveCount(1);
    expect(await d.evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
    await expect.poll(() => smallControls(page, 44, "#ocrRegionsEditor")).toEqual([]);
    await d.evaluate(e => { e.scrollTop = 0; });
    await d.screenshot({ path: info.outputPath(`ocr-regions-${ui}.png`) });
    await page.keyboard.press("Escape");
    await expect(page.locator("#pageMenuBtn")).toBeFocused();
    await page.click("#readBookBtn");
  }
});

test("the word playback choice fits every screen in all interface languages", async ({ page }) => {
  await page.click("#demoBtn");
  for (const [lang, label] of [["da", "Ord – stavelser – ord"], ["de", "Wort – Silben – Wort"], ["en", "Word – syllables – word"]]) {
    await setUiLanguage(page, lang); await toggleReadingSetup(page);
    const group = page.locator("#wordPlaybackSet");
    await expect(group.locator('[data-v="syllables"]')).toHaveAccessibleName(label);
    await group.locator('[data-v="syllables"]').click();
    expect(await group.evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
    await expect.poll(() => smallControls(page, 44, "#wordPlaybackSet")).toEqual([]);
    await toggleReadingSetup(page);
  }
});

test("adult phrase editing and large reading cues fit every screen and language", async ({ page }, info) => {
  await seedBooks(page, [{ id: "phrases", title: "Prøvebog", texts: ["En lille mus bor her. Solen skinner."] }]);
  await page.locator(".book").click();
  // The book opens asynchronously. Until it does, the language switch is still on the shelf header
  // and moves into the closed adult settings while being clicked.
  await expect(page.locator("#app")).toBeVisible();
  for (const ui of ["da", "de", "en"]) {
    await setUiLanguage(page, ui); await openWorkshop(page);
    await pageAction(page, "phraseEdit");
    const d = page.locator("#phraseEditor");
    const boundary = d.locator('button[data-after="2"]');
    await boundary.click(); await expect(boundary).toHaveAttribute("aria-pressed", "true");
    expect(await d.evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
    await expect.poll(() => smallControls(page, 44, "#phraseEditor")).toEqual([]);
    await d.screenshot({ path: info.outputPath(`phrases-${ui}.png`) });
    await page.click("#phraseSave"); await page.click("#readBookBtn");
    await toggleReadingSetup(page); await page.fill("#size", "48"); await toggleReadingSetup(page);
    if (await page.locator("#phraseToggle").getAttribute("aria-pressed") === "false") await page.click("#phraseToggle");
    await expect(page.locator("#reader .phrase-cue")).toHaveCount(1);
    expect(await sidewaysScroll(page)).toBe(0);
    // The next pass starts without old boundaries.
    await openWorkshop(page); await pageAction(page, "phraseEdit"); await page.click("#phraseClear"); await page.click("#phraseSave"); await page.click("#readBookBtn");
  }
});

test("word practice fits every screen in each interface language", async ({ page }, info) => {
  await seedBooks(page, [{ id: "practice", title: "Prøvebog", texts: ["En lille mus bor her."] }]);
  await page.locator(".book").click();
  // The book opens asynchronously. Until it does, the language switch is still on the shelf header
  // and moves into the closed adult settings while being clicked.
  await expect(page.locator("#app")).toBeVisible();
  for (const ui of ["da", "de", "en"]) {
    await setUiLanguage(page, ui); await toggleReadingSetup(page);
    await page.click('#practiceSet button[data-v="an"]'); await toggleReadingSetup(page);
    const word = page.locator('#reader .w[data-word="mus"]');
    await word.focus(); await page.keyboard.press("Enter");
    await page.click("#savePracticeWord"); await page.click("#practiceOpen");
    await page.locator("#practiceReview summary").click();
    const d = page.locator("#practiceReview"), bounds = (await d.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    expect(await d.evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
    await expect.poll(() => smallControls(page, 44, "#practiceReview")).toEqual([]);
    await d.screenshot({ path: info.outputPath(`practice-${ui}.png`), timeout: 5000 });
    await page.keyboard.press("Escape");
    await expect(page.locator("#practiceOpen")).toBeFocused();
  }
});

test("Adult reading tips and book settings fit every screen in every interface language", async ({ page }, info) => {
  await page.click("#demoBtn");
  await openWorkshop(page);
  for (const ui of ["da", "de", "en"]) {
    await setUiLanguage(page, ui);
    for (const [action, id] of [["tipsBtn", "adultTips"], ["bookSettingsBtn", "bookSettings"]] as const) {
      await bookAction(page, action);
      const dialog = page.locator(`#${id}`);
      await expect(dialog).toBeVisible();
      const bounds = (await dialog.boundingBox())!;
      expect(bounds.x, id).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width, id).toBeLessThanOrEqual(page.viewportSize()!.width);
      expect(bounds.y + bounds.height, `${id} needs no scrolling`).toBeLessThanOrEqual(page.viewportSize()!.height);
      expect(await dialog.evaluate(e => e.scrollWidth - e.clientWidth), id).toBeLessThanOrEqual(1);
      await expect.poll(() => smallControls(page, 44, `#${id}`), { message: id }).toEqual([]);
      await dialog.screenshot({ path: info.outputPath(`${id}-${ui}.png`) });
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    }
  }
  await page.click("#readBookBtn");
  await expect(page.locator("#adultTips")).toBeHidden();
});

test("Reading guides fit every screen with usable controls and a single large row", async ({ page }, info) => {
  await openRecognisedBook(page, ["side-da.jpg"]);
  for (const mode of ["ruler", "line"]) {
    await toggleReadingSetup(page); await page.click(`#guideSet button[data-v="${mode}"]`); await toggleReadingSetup(page);
    await expect(page.locator("#guideTools")).toBeVisible();
    const tools = (await page.locator("#guideTools").boundingBox())!;
    expect(tools.x).toBeGreaterThanOrEqual(0);
    expect(tools.x + tools.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    const dock = (await page.locator("#dock").boundingBox())!;
    expect(tools.y).toBeGreaterThanOrEqual(dock.y);
    expect(tools.y + tools.height).toBeLessThanOrEqual(dock.y + dock.height);
    // Line buttons are large square tiles with up/down arrows, unlike the round page-turn buttons (#204).
    const turn = page.locator("#next:visible, #edgeNext:visible").first();
    const round = await turn.evaluate(b => parseFloat(getComputedStyle(b).borderTopLeftRadius) >= b.getBoundingClientRect().width / 2);
    expect(round, "page-turn buttons stay round").toBe(true);
    for (const id of ["guidePrev", "guideNext"]) {
      const button = page.locator(`#${id}`), b = (await button.boundingBox())!;
      expect(b.width, `${id} is large enough for small fingers`).toBeGreaterThanOrEqual(48);
      expect(b.height, `${id} is large enough for small fingers`).toBeGreaterThanOrEqual(48);
      expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(page.viewportSize()!.width);
      const radius = await button.evaluate(el => parseFloat(getComputedStyle(el).borderTopLeftRadius));
      expect(radius, `${id} is square, not round like a page-turn button`).toBeLessThan(b.width / 4);
      await expect(button.locator("svg"), `${id} shows an arrow icon`).toBeVisible({ timeout: 1500 });
      const arrow = (await button.locator("svg").boundingBox())!;
      expect(arrow.width, `${id} shows a large arrow`).toBeGreaterThanOrEqual(24);
    }
    if (mode === "line") {
      const tops = await page.locator("#guideLine .w").evaluateAll(ws => ws.map(w => w.getBoundingClientRect().top));
      expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(2);
      expect(await sidewaysScroll(page)).toBe(0);
    }
    await page.screenshot({ path: info.outputPath(`guide-${mode}.png`) });
  }
});

test("An empty shelf shows both ways to start on the first screen, named in words, with large targets and visible focus", async ({ page }) => {
  const viewport = page.viewportSize()!;
  for (const [lang, sample, photo] of [["da", "Prøv et eksempel", "Fotografér en side"], ["de", "Beispiel ausprobieren", "Eine Seite fotografieren"], ["en", "Try a sample", "Photograph a page"]]) {
    await setUiLanguage(page, lang);
    for (const [id, name] of [["#demoBtn", sample], ["#drop", photo]]) {
      const action = page.locator(id);
      // A visible label names the action; its icon is decoration, and colour is not the only difference.
      await expect(action).toHaveAccessibleName(name);
      await expect(action.locator("strong")).toHaveText(name);
      await expect(action.locator("svg")).toHaveAttribute("aria-hidden", "true");
      const box = (await action.boundingBox())!;
      expect(box.x, `${name} starts on screen`).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, `${name} ends on screen`).toBeLessThanOrEqual(viewport.width);
      const bottom = await action.evaluate(el => el.getBoundingClientRect().bottom + window.scrollY);   // Measured from the top of the page.
      expect(bottom, `${name} is on the first screen without scrolling`).toBeLessThanOrEqual(viewport.height);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
  }
  expect(await sidewaysScroll(page)).toBe(0);
  await expect.poll(() => smallControls(page, 44, "#start")).toEqual([]);
  // Keyboard users reach both actions and see where the focus is.
  for (const id of ["#demoBtn", "#drop"]) {
    for (let i = 0; i < 10 && !await page.locator(id).evaluate(el => el === document.activeElement); i++) await page.keyboard.press("Tab");
    await expect(page.locator(id)).toBeFocused();
    expect(await page.locator(id).evaluate(el => { const s = getComputedStyle(el); return s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 2; })).toBe(true);
  }
});

test("The camera and saved photos are separate choices, named in words, with large targets and visible focus (#270)", async ({ page }) => {
  const viewport = page.viewportSize()!;
  async function expectChoice(choice: Locator, name: string) {
    await expect(choice).toBeVisible();
    await choice.scrollIntoViewIfNeeded();
    const box = (await choice.boundingBox())!;
    expect(box.height, `${name} is large enough to tap`).toBeGreaterThanOrEqual(44);
    expect(box.x, `${name} starts on screen`).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, `${name} ends on screen`).toBeLessThanOrEqual(viewport.width);
  }
  await setUiLanguage(page, "en");
  const saved = page.getByRole("button", { name: "Choose saved photos", exact: true });
  await expectChoice(saved, "Choose saved photos");
  // It belongs to the photo action: right below it, not a third equal start action.
  const photo = (await page.locator("#drop").boundingBox())!, savedBox = (await saved.boundingBox())!;
  expect(savedBox.y, "saved photos come after the photo action").toBeGreaterThanOrEqual(photo.y + photo.height);
  expect(savedBox.height, "saved photos are a quieter choice than the photo action").toBeLessThan(photo.height);
  for (let i = 0; i < 12 && !await saved.evaluate(el => el === document.activeElement); i++) await page.keyboard.press("Tab");
  await expect(saved).toBeFocused();
  expect(await saved.evaluate(el => { const s = getComputedStyle(el); return s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 2; })).toBe(true);
  expect(await sidewaysScroll(page)).toBe(0);
  await expect.poll(() => smallControls(page, 44, "#start")).toEqual([]);

  await seedBooks(page, [{ id: "camera", title: "Camera book", texts: ["A self-made page."] }]);
  await page.locator(".book").click();
  await openWorkshop(page);
  await page.getByRole("button", { name: "Add pages", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add pages" });
  await expect(dialog).toBeVisible();
  const frame = (await dialog.boundingBox())!;
  expect(frame.x).toBeGreaterThanOrEqual(0);
  expect(frame.x + frame.width).toBeLessThanOrEqual(viewport.width);
  for (const name of ["Take a photo", "Choose saved photos"]) await expectChoice(dialog.getByRole("button", { name, exact: true }), name);
  await expect(dialog.locator("svg").first()).toHaveAttribute("aria-hidden", "true");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("Stored books come first with large covers, then the new-book tile and the adult's row", async ({ page }) => {
  const viewport = page.viewportSize()!;
  await seedBooks(page, Array.from({ length: 6 }, (_, i) => ({ id: `shelf-${i}`, title: i === 5 ? "Enmegetlangselvskrevetprøvebogstiteludenmellemrum" : `Prøvebog ${i + 1}`, texts: ["En selvskrevet prøveside.", "En side til."], lastPage: i % 2 })));
  await page.evaluate(() => window.dispatchEvent(Object.assign(new Event("beforeinstallprompt"), { prompt: () => Promise.resolve() })));
  await expect(page.locator("#installBtn")).toBeVisible();
  for (const lang of ["da", "de", "en"]) {
    await setUiLanguage(page, lang);
    await expect(page.locator("#books > button")).toHaveCount(7);
    const covers = await page.locator("#books .cover").evaluateAll(all => all.map(c => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }));
    const tile = covers.at(-1)!, last = covers.at(-2)!;
    for (const c of covers) { expect(c.width).toBeGreaterThanOrEqual(120); expect(Math.abs(c.width - tile.width), "the tile is as large as a cover").toBeLessThan(1); expect(Math.abs(c.height - tile.height)).toBeLessThan(1); }
    expect(tile.y > last.y || (Math.abs(tile.y - last.y) < 1 && tile.x > last.x), "the tile comes after the last book").toBe(true);
    const columns = covers.filter(c => Math.abs(c.y - covers[0].y) < 1).length;
    if (viewport.width < 600) expect(columns).toBe(2); else expect(columns).toBeGreaterThan(2);
    // The bar lies on the cover, with the cover showing around it.
    const bar = (await page.locator(".progress").first().boundingBox())!;
    expect(bar.height).toBeGreaterThanOrEqual(8); expect(bar.height, "slim").toBeLessThanOrEqual(12);
    expect(bar.x).toBeGreaterThan(covers[0].x); expect(bar.x + bar.width).toBeLessThan(covers[0].x + covers[0].width);
    expect(bar.y + bar.height).toBeLessThan(covers[0].y + covers[0].height);
    const shelf = (await page.locator("#shelf").boundingBox())!, row = (await page.locator(".start-more").boundingBox())!;
    expect(shelf.y + shelf.height, "the adult's actions are below the shelf").toBeLessThanOrEqual(row.y);
    for (const id of ["#demoBtn", "#startHelpBtn", "#uiLang", "#importBtn", "#installBtn", ".foot summary"]) {
      const b = (await page.locator(id).boundingBox())!;
      expect(b.y, `${id} is in the row`).toBeGreaterThanOrEqual(row.y);
      expect(b.x + b.width, `${id} ends on screen`).toBeLessThanOrEqual(viewport.width);
    }
    expect(await sidewaysScroll(page)).toBe(0);
    await expect.poll(() => smallControls(page, 44, "#start")).toEqual([]);
  }
});

test("\"Not saved\" stays on its cover beside a book with a long title", async ({ page }) => {
  await seedBooks(page, [{ id: "short", title: "Kort", texts: ["En."] }, { id: "long", title: "Enmegetlangselvskrevetprøvebogstiteludenmellemrum", texts: ["En."] }]);
  await page.locator(".book", { hasText: "Kort" }).click(); await openWorkshop(page);
  await failWrites(page, "books");
  await page.fill("#bookTitle", "Kort nu");
  await goShelf(page);
  const book = page.locator(".book", { hasText: "Kort nu" });
  await expect(book.locator(".unsaved")).toBeVisible();
  const box = async (l: Locator) => (await l.boundingBox())!;
  const badge = await box(book.locator(".unsaved")), cover = await box(book.locator(".cover")), other = await box(page.locator(".book", { hasText: "Enmeget" }).locator(".cover"));
  expect(cover.y, "covers of one row start at the same height").toBeCloseTo(other.y, 0);
  expect(badge.y - cover.y).toBeCloseTo(8, 0);
  expect(badge.x + badge.width).toBeLessThanOrEqual(cover.x + cover.width);
});

test("The new-book dialog fits every screen in all interface languages", async ({ page }) => {
  const viewport = page.viewportSize()!;
  await seedBooks(page, [{ id: "shelf", title: "Prøvebog", texts: ["En selvskrevet prøveside."] }]);
  for (const lang of ["da", "de", "en"]) {
    await setUiLanguage(page, lang);
    await page.click("#newBookBtn");
    const dialog = page.locator("#newBookDialog"), frame = (await dialog.boundingBox())!;
    expect(frame.x).toBeGreaterThanOrEqual(0); expect(frame.x + frame.width).toBeLessThanOrEqual(viewport.width);
    expect(frame.y).toBeGreaterThanOrEqual(0); expect(frame.y + frame.height).toBeLessThanOrEqual(viewport.height);
    expect(await dialog.evaluate(el => [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight]), "nothing in it has to be scrolled").toEqual([0, 0]);
    await expect.poll(() => smallControls(page, 44, "#newBookDialog")).toEqual([]);
    const focused = page.locator("#newBookCamera");
    await expect(focused).toBeFocused();
    await page.keyboard.press("Escape");
  }
});

test("Reading has one quiet editing entry in every language and fits the screen", async ({ page }) => {
  await page.click("#demoBtn");
  for (const [lang, name] of [["da", "Til voksne"], ["de", "Für Erwachsene"], ["en", "For adults"]]) {
    await setUiLanguage(page, lang);
    const entry = page.getByRole("button", { name, exact: true });
    await expect(entry).toHaveAttribute("id", "editBookBtn");
    // A small icon in the header's corner, after the child's controls, without words to tap (#203).
    await expect(entry).toHaveText("");
    await expect(entry.locator("svg")).toBeVisible();
    const icon = (await entry.boundingBox())!, others = await page.locator(".bookbar button:visible:not(#editBookBtn)").all();
    for (const size of [icon.width, icon.height]) { expect(size).toBeGreaterThanOrEqual(48); expect(size).toBeLessThanOrEqual(52); }
    expect(others.length).toBeGreaterThan(2);
    for (const other of others) { const o = (await other.boundingBox())!; expect(o.x + o.width, "the adult entry is last").toBeLessThanOrEqual(icon.x + .5); }
    await page.locator("#focusBtn").focus();
    await page.keyboard.press("Tab");
    await expect(entry).toBeFocused();
    await expect(entry).not.toHaveCSS("outline-style", "none");
    await expect(page.locator("#bookTitle")).toBeHidden();
    await expect(page.locator("#thumbs")).toBeHidden();
    await page.click("#editBookBtn");
    const menu = (await page.locator("#editEntry").boundingBox())!;
    expect(menu.x).toBeGreaterThanOrEqual(0);
    expect(menu.x + menu.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    await expect.poll(() => smallControls(page, 44, ".reading-entry")).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(page.locator("#editEntry")).toBeHidden();
    expect(await sidewaysScroll(page)).toBe(0);
  }
});

/** How many characters from the start of `text` are painted inside its box, before any "…". */
const shownCharacters = (page: Page, selector: string) => page.locator(selector).evaluate(el => {
  const node = el.firstChild as Text, box = el.getBoundingClientRect(), range = document.createRange();
  for (let i = 0; i < node.length; i++) {
    range.setStart(node, i); range.setEnd(node, i + 1);
    const r = range.getBoundingClientRect();
    if (r.width && (r.right > box.right + .5 || r.bottom > box.bottom + 3)) return i;
  }
  return node.length;
});

test("The reading header shows a readable page position and more than one line's worth of a long title", async ({ page }) => {
  await seedBooks(page, [
    { id: "long", title: "Søren og den store røde ballon", texts: Array.from({ length: 24 }, (_, i) => `Side ${i + 1}.`), lastPage: 11 },
    { id: "thick", title: "En tyk bog", texts: Array.from({ length: 120 }, (_, i) => `Side ${i + 1}.`), lastPage: 104 },
  ]);
  const count = page.locator("#count");
  for (const [title, position] of [["Søren og den store røde ballon", "12 / 24"], ["En tyk bog", "105 / 120"]]) {
    await page.locator(".book", { hasText: title }).click();
    await expect(count).toHaveText(position);
    await page.evaluate(() => document.fonts.ready);
    if (title.startsWith("Søren")) {
      const shown = await shownCharacters(page, "#readingTitle");
      // Before #203 a phone cut the title after 12 characters. The last few may make room for the "…".
      expect(title.slice(0, Math.max(0, shown === title.length ? shown : shown - 2))).toContain("Søren og den st");
      expect(await page.locator("#readingTitle").evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(15);
    }
    const text = await count.evaluate(el => {
      const range = document.createRange(); range.selectNodeContents(el);
      const lines = new Set([...range.getClientRects()].map(r => Math.round(r.top))).size;
      return { size: parseFloat(getComputedStyle(el).fontSize), lines, clipped: el.scrollWidth > el.clientWidth + 1 };
    });
    expect(text.size, position).toBeGreaterThanOrEqual(15);
    expect(text, position).toMatchObject({ lines: 1, clipped: false });
    expect((await page.locator(".bookbar").boundingBox())!.height, "the header stays compact").toBeLessThanOrEqual(64);
    expect(await sidewaysScroll(page)).toBe(0);
    await page.click("#homeBtn");
  }
});

test("My practice words is an icon in the reading bar and takes no room above the book page", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg"]);
  const paper = page.locator("#reader .pageview"), practice = page.locator("#dock").getByRole("button", { name: "Mine øveord", exact: true });
  await expectPageOnScreen(page);
  const before = (await paper.boundingBox())!;
  await expect(practice).toHaveCount(0);
  await toggleReadingSetup(page); await page.click('#practiceSet button[data-v="an"]'); await toggleReadingSetup(page);
  await expect(practice).toBeVisible();
  await expect(practice).toHaveText("");
  await expect(practice.locator("svg")).toBeVisible();
  await expectPageOnScreen(page);
  expect((await paper.boundingBox())!.y, "the page starts where it did").toBeCloseTo(before.y, 0);
  await practice.click();
  await expect(page.locator("#practiceReview")).toBeVisible();
});

test("The optional tools in the reading bar never overlap, in every language, alone, together and with line help", async ({ page }, info) => {
  await seedBooks(page, [{ id: "bar", title: "Prøvebog", texts: ["En lille mus bor her. Solen skinner.", "En ny side."] }]);
  await page.locator(".book").click();
  await openWorkshop(page); await pageAction(page, "phraseEdit");
  await page.locator('#phraseEditor button[data-after="2"]').click();
  await page.click("#phraseSave"); await page.click("#readBookBtn");
  const size = page.viewportSize()!;
  // The narrowest tablet in portrait (744 px) sits between the phone and the tablet project.
  const widths = info.project.name === "tablet-portrait" ? [size.width, 744] : [size.width];
  const set = (id: string, on: boolean) => page.evaluate(([id, v]) => document.querySelector<HTMLElement>(`#${id} [data-v="${v}"]`)!.click(), [id, on ? "an" : "aus"]);
  async function check(ids: string[], name: string) {
    for (const id of ids) await expect(page.locator(id), `${name}: ${id}`).toBeVisible();
    await expect(async () => {
      const boxes = await page.locator("#dock button:visible").evaluateAll(bs => bs.map(b => ({ id: b.id || b.className, ...b.getBoundingClientRect().toJSON() as DOMRect })));
      const viewport = page.viewportSize()!;
      const problems = boxes.flatMap((a, i) => [
        ...(a.x < 0 || a.x + a.width > viewport.width || a.y + a.height > viewport.height ? [`${a.id} leaves the screen`] : []),
        ...(a.width < 48 || a.height < 48 ? [`${a.id} is small`] : []),
        ...boxes.slice(i + 1).filter(b => overlap(a, b)).map(b => `${a.id} covers ${b.id}`),
      ]);
      expect(problems, name).toEqual([]);
      const texts = await page.locator("#dock button:visible").evaluateAll(bs => bs.filter(b => b.scrollWidth > b.clientWidth + 1).map(b => b.id));
      expect(texts, `${name}: labels fit their buttons`).toEqual([]);
    }).toPass({ timeout: 3000 });
    expect(await sidewaysScroll(page), name).toBe(0);
  }
  const names = { da: ["Mine øveord", "Vis læsegrupper", "Snak om siden"], de: ["Meine Übungswörter", "Sinngruppen zeigen", "Sprecht über die Seite"], en: ["My practice words", "Show phrase cues", "Talk about the page"] };
  for (const width of widths) {
    await page.setViewportSize({ width, height: size.height });
    for (const [ui, [practice, phrases, together]] of Object.entries(names)) {
      await setUiLanguage(page, ui);
      const main = ["#readBtn", "#guideBtn"];
      await set("practiceSet", false); await set("togetherSet", false);
      await check([...main, "#phraseToggle"], `${ui} ${width}: one extra`);
      expect((await page.locator("#dock").boundingBox())!.height, `${ui} ${width}: one extra still fits in one row`).toBeLessThanOrEqual(76);
      await set("practiceSet", true); await set("togetherSet", true);
      const all = [...main, "#practiceOpen", "#phraseToggle", "#togetherBtn"];
      await check(all, `${ui} ${width}: three extras`);
      const dock = page.locator("#dock");
      for (const name of [practice, phrases, together]) await expect(dock.getByRole("button", { name, exact: true })).toHaveText("");
      await page.click("#guideBtn");
      await check([...all, "#guideTools"], `${ui} ${width}: three extras and line help`);
      if (ui === "de") await dock.screenshot({ path: info.outputPath(`bar-${width}.png`) });
      await page.click("#guideBtn");
    }
  }
});

test("Reading aids from the reader's adult entry shows the syllable aid and who it affects on screen, in every language (#267)", async ({ page }) => {
  await seedBooks(page, [{ id: "aids-layout", title: "En prøvebog", texts: ["Den lille mus løber hjem."] }]);
  await page.locator(".book").click();
  const viewport = page.viewportSize()!;
  for (const [lang, name] of [["da", "Læsehjælp"], ["de", "Lesehilfen"], ["en", "Reading aids"]]) {
    await setUiLanguage(page, lang);
    await page.click("#editBookBtn");
    const entry = (await page.locator("#editEntry").boundingBox())!;
    expect(entry.x).toBeGreaterThanOrEqual(0);
    expect(entry.x + entry.width).toBeLessThanOrEqual(viewport.width);
    await expect.poll(() => smallControls(page, 44, ".reading-entry")).toEqual([]);
    await page.locator("#editEntry").getByRole("menuitem", { name, exact: true }).click();
    for (const id of ["#setupScope", "#setup-aids > summary", '#mode button[data-v="farbe"]']) {
      await expect(page.locator(id), id).toBeInViewport({ ratio: 1 });
      const b = (await page.locator(id).boundingBox())!;
      expect(b.x, id).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width, id).toBeLessThanOrEqual(viewport.width);
    }
    await expect.poll(() => smallControls(page, 44, "#mode")).toEqual([]);
    expect(await sidewaysScroll(page)).toBe(0);
    await page.click("#setClose");
  }
});

test("With a named reader, the longer note on who a change affects stays on screen above the controls, in every language (#267)", async ({ page }) => {
  await seedBooks(page, [{ id: "aids-reader-layout", title: "En prøvebog", texts: ["Den lille mus løber hjem."] }]);
  await page.locator(".book").click();
  const viewport = page.viewportSize()!;
  await page.click("#editBookBtn");
  await page.locator("#editEntry").getByRole("menuitem", { name: "Læsehjælp", exact: true }).click();
  const readers = page.locator("#setup-readers");
  if (!await readers.evaluate(el => (el as HTMLDetailsElement).open)) await readers.locator(":scope > summary").click();
  await page.locator("#profileName").fill("Emma");
  await page.locator("#profileAdd").click();
  await page.click("#setClose");
  for (const [lang, name, reader] of [["da", "Læsehjælp", "Læser: Emma"], ["de", "Lesehilfen", "Leser: Emma"], ["en", "Reading aids", "Reader: Emma"]]) {
    await setUiLanguage(page, lang);
    await page.click("#editBookBtn");
    await page.locator("#editEntry").getByRole("menuitem", { name, exact: true }).click();
    const scope = page.locator("#setupScope");
    await expect(scope).toContainText(reader);
    for (const id of ["#setupScope", "#setup-aids > summary", '#mode button[data-v="farbe"]']) {
      await expect(page.locator(id), `${lang} ${id}`).toBeInViewport({ ratio: 1 });
      const b = (await page.locator(id).boundingBox())!;
      expect(b.x, `${lang} ${id}`).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width, `${lang} ${id}`).toBeLessThanOrEqual(viewport.width);
    }
    // The note sits above the scrolling controls and covers none of them.
    const note = (await scope.boundingBox())!, controls = (await page.locator(".settings-content").boundingBox())!;
    expect(note.y + note.height, lang).toBeLessThanOrEqual(controls.y + 0.5);
    expect(await sidewaysScroll(page)).toBe(0);
    await page.click("#setClose");
  }
});

/**
 * Visible controls under `scope` that are smaller than `min` px in either direction.
 * Links inside running text are exempt, as in WCAG 2.5.5; a colour picker's label is its target.
 */
const smallControls = (page: Page, min = 44, scope = "body") =>
  page.evaluate(([min, scope]) => {
    const sel = "button, select, input:not([type=color]), textarea, summary, a, label.linkbtn, label.add, .pick, [role=button], .grip";
    return [...document.querySelector(scope)!.querySelectorAll<HTMLElement>(sel)].flatMap(el => {
      if (el.tagName === "A" && el.closest("p")) return [];
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return [];
      const r = el.getBoundingClientRect();
      let { left, right, top, bottom } = r;
      // An ancestor can clip a nominally large target down to a much smaller hit area. Inside a
      // scroll container the target can be scrolled into view, so clipping stops there.
      let clipX = true, clipY = true;
      for (let parent = el.parentElement; parent && (clipX || clipY); parent = parent.parentElement) {
        const style = getComputedStyle(parent), clip = parent.getBoundingClientRect();
        if (["auto", "scroll"].includes(style.overflowX)) clipX = false;
        else if (clipX && ["hidden", "clip"].includes(style.overflowX)) { left = Math.max(left, clip.left); right = Math.min(right, clip.right); }
        if (["auto", "scroll"].includes(style.overflowY)) clipY = false;
        else if (clipY && ["hidden", "clip"].includes(style.overflowY)) { top = Math.max(top, clip.top); bottom = Math.min(bottom, clip.bottom); }
      }
      const width = Math.max(0, right - left), height = Math.max(0, bottom - top);
      if (width >= min && height >= min) return [];
      const name = el.id ? `#${el.id}` : `${el.tagName.toLowerCase()}.${el.className} "${(el.textContent || "").trim().slice(0, 16)}"`;
      return [`${name} ${Math.round(width)}×${Math.round(height)}`];
    });
  }, [min, scope] as const);

/** How far the page can be scrolled sideways, in CSS pixels. */
const sidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("The start screen fits the screen width", async ({ page }) => {
  expect(await sidewaysScroll(page)).toBe(0);
});

test("A book page fits the screen width", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg"]);
  expect(await sidewaysScroll(page)).toBe(0);
});

test("Syllable bows fit the book-page boxes at every screen size and after rotation", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg"]);
  await toggleReadingSetup(page);
  await page.click('#mode button[data-v="beides"]');
  await page.locator("#size").fill("64");
  await toggleReadingSetup(page);
  await expectSyllableBowsInsideBoxes(page);
  const { width, height } = page.viewportSize()!;
  await page.setViewportSize({ width: height, height: width });
  await expectSyllableBowsInsideBoxes(page);
});

test("The toolbar fits on one line inside the screen in every language", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg"]);
  const viewport = page.viewportSize()!;
  // Check both sides of the compact-toolbar breakpoint without repeating OCR.
  const widths = viewport.width === 360 ? [360, 440, 441, 600, 601] : [viewport.width];
  for (const width of widths) {
    await page.setViewportSize({ width, height: viewport.height });
    for (const lang of ["da", "de", "en"]) {
      await setUiLanguage(page, lang);
      for (const button of await page.locator("#dock button:visible").all()) {
        const box = (await button.boundingBox())!;
        expect(box.x, `${width}px, ${lang}: ${await button.getAttribute("id")}`).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, `${width}px, ${lang}: ${await button.getAttribute("id")}`).toBeLessThanOrEqual(width);
      }
      // The read-aloud label does not wrap onto a second line.
      const lines = await page.locator("#readBtn span").evaluate(el => {
        const r = document.createRange(); r.selectNodeContents(el);
        return new Set([...r.getClientRects()].map(rect => Math.round(rect.top))).size;
      });
      expect(lines, `${width}px, ${lang}`).toBeLessThanOrEqual(1);
    }
  }
});

test("The crop dialog fills the screen and keeps its buttons after turning the device", async ({ page }, info) => {
  test.skip(!info.project.use.hasTouch, "Laptops are not turned.");
  await page.setInputFiles("#file", fixture("side-da.jpg"));
  await expect(page.locator("#crop")).toBeVisible();
  await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
  const { width, height } = page.viewportSize()!;
  await page.setViewportSize({ width: height, height: width });   // Rotate.
  await expect(async () => {
    const dlg = (await page.locator("#crop").boundingBox())!;
    expect(Math.round(dlg.y), "dialog top").toBe(0);
    expect(Math.round(dlg.height), "dialog height").toBe(width);
    for (const id of ["#cropOk", "#cropWhole"]) {
      const b = (await page.locator(id).boundingBox())!;
      expect(b.y + b.height, id).toBeLessThanOrEqual(width);
    }
  }).toPass({ timeout: 5_000 });
});

test("The crop footer fits Skip, Whole photo and Use in every language, also on a phone", async ({ page }) => {
  for (const lang of ["da", "de", "en"]) {
    await setUiLanguage(page, lang);
    await page.setInputFiles("#file", [fixture("foto-bord.jpg"), fixture("side-illustration.jpg")]);   // Several: the longer "skip" label.
    await expect(page.locator("#cropCancel")).toBeVisible();
    const { width, height } = page.viewportSize()!;
    const boxes = await Promise.all(["#cropCancel", "#cropWhole", "#cropOk"].map(async id => ({ id, ...(await page.locator(id).boundingBox())! })));
    for (const b of boxes) {
      expect(b.x, `${b.id} (${lang})`).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width, `${b.id} (${lang})`).toBeLessThanOrEqual(width);
      expect(b.y + b.height, `${b.id} (${lang})`).toBeLessThanOrEqual(height);
      expect(b.height, `${b.id} (${lang})`).toBeGreaterThanOrEqual(44);
    }
    for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) {
      const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
      expect(apart, `${a.id} and ${b.id} do not overlap (${lang})`).toBe(true);
    }
    expect(await sidewaysScroll(page)).toBe(0);
    await page.keyboard.press("Escape");
    await expect(page.locator("#cropMsg")).toContainText(/2\D+2/);   // The next photo opens.
    await page.keyboard.press("Escape");
    await expect(page.locator("#crop")).toBeHidden();
  }
});

test("The book language on a new book's first photo can be changed by touch in every language, also on a phone", async ({ page }) => {
  for (const [lang, label, names] of [
    ["da", "Bogens sprog", ["Dansk", "Tysk", "Engelsk"]],
    ["de", "Sprache des Buchs", ["Dänisch", "Deutsch", "Englisch"]],
    ["en", "Language of the book", ["Danish", "German", "English"]],
  ] as const) {
    await setUiLanguage(page, lang);
    await page.setInputFiles("#file", fixture("side-da.jpg"));
    const button = page.getByRole("button", { name: new RegExp(`^${label} · ${names[0]}`) });
    await expect(button, `the language action is named by its label and the language (${lang})`).toBeVisible();
    await button.click();
    await expect(button).toHaveAttribute("aria-expanded", "true");
    const group = page.getByRole("group", { name: label });
    const targets = [button, ...names.map(name => group.getByRole("button", { name, exact: true }))];
    const { width, height } = page.viewportSize()!;
    const footer = (await page.locator(".crop-foot").boundingBox())!;
    for (const [i, target] of targets.entries()) {
      const b = (await target.boundingBox())!;
      const what = `${i ? names[i - 1] : label} (${lang})`;
      expect(b.x, what).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width, what).toBeLessThanOrEqual(width);
      expect(b.y + b.height, `${what} stays above the crop buttons`).toBeLessThanOrEqual(Math.min(height, footer.y));
      expect(b.height, what).toBeGreaterThanOrEqual(44);
      expect(b.width, what).toBeGreaterThanOrEqual(44);
    }
    // The corner handles reach 22 px beyond the photo: none may lie over the language action.
    const handles = await page.locator("#cropStage .h").evaluateAll(hs => hs.map(h => h.getBoundingClientRect().toJSON() as DOMRect));
    for (const target of targets) {
      const b = (await target.boundingBox())!;
      for (const h of handles) {
        const apart = h.x + h.width <= b.x || b.x + b.width <= h.x || h.y + h.height <= b.y || b.y + b.height <= h.y;
        expect(apart, `no crop handle covers the language action (${lang})`).toBe(true);
      }
    }
    expect(await sidewaysScroll(page)).toBe(0);
    await page.keyboard.press("Escape");   // Closes the choice.
    await page.keyboard.press("Escape");   // Leaves the photo.
    await expect(page.locator("#crop")).toBeHidden();
  }
});

test("The undo message for a deleted page fits the screen with a large Undo button in every language", async ({ page }) => {
  await seedBooks(page, [{ id: "undo-fit", title: "Sider", texts: ["En side.", "To sider.", "Tre sider."] }]);
  await page.locator(".book").click();
  await openWorkshop(page);
  const { width } = page.viewportSize()!;
  for (const lang of ["de", "da", "en"]) {
    await setUiLanguage(page, lang);
    await pageAction(page, "deletePageBtn", 0);
    const button = page.locator("#toast button");
    await expect(button).toBeVisible();
    await expect(async () => {
      const toast = (await page.locator("#toast").boundingBox())!, b = (await button.boundingBox())!;
      expect(toast.x, `toast (${lang})`).toBeGreaterThanOrEqual(0);
      expect(toast.x + toast.width, `toast (${lang})`).toBeLessThanOrEqual(width);
      expect(b.height, `Undo (${lang})`).toBeGreaterThanOrEqual(44);
      expect(b.width, `Undo (${lang})`).toBeGreaterThanOrEqual(44);
      expect(b.x + b.width, `Undo inside the toast (${lang})`).toBeLessThanOrEqual(toast.x + toast.width);
      const lines = await page.locator("#toastMsg").evaluate(el => {
        const range = document.createRange(); range.selectNodeContents(el);
        return new Set([...range.getClientRects()].map(r => Math.round(r.top))).size;
      });
      expect(lines, `the message stays on one line (${lang})`).toBe(1);
    }).toPass({ timeout: 2000 });
    expect(await sidewaysScroll(page)).toBe(0);
    await button.click();   // Bring the page back for the next language.
    await expect(page.locator("#thumbs .thumb")).toHaveCount(3);
  }
});

/** Do two boxes on screen overlap? */
const overlap = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
  a.x < b.x + b.width - .5 && b.x < a.x + a.width - .5 && a.y < b.y + b.height - .5 && b.y < a.y + a.height - .5;

test("The message that a book could not be deleted fits the screen beside Undo in every language", async ({ page }) => {
  await seedBooks(page, [{ id: "kept", title: "En bog med en ganske lang titel om en bjørn i skoven", texts: ["En side.", "To sider.", "Tre sider.", "Fire sider."] }]);
  await page.locator(".book").click();
  await openWorkshop(page);
  await failWrites(page, "books", ["delete"]);
  const { width } = page.viewportSize()!, toast = page.locator("#toast"), notice = page.locator("#notices");
  for (const lang of ["de", "da", "en"]) {
    await setUiLanguage(page, lang);
    await pageAction(page, "deletePageBtn", 0);
    await bookAction(page, "delBookBtn"); await page.click("#delBookBtn");
    await expect(notice.locator("p")).toHaveCount(1);
    await expect(notice.locator(".failed")).toBeVisible();
    const box = (await notice.boundingBox())!;
    expect([box.x >= 0, box.x + box.width <= width, await sidewaysScroll(page)], lang).toEqual([true, true, 0]);
    expect(overlap(box, (await toast.boundingBox())!), `${lang}: beside Undo`).toBe(false);
    await toast.locator("button").click();
    await expect(page.locator("#thumbs .thumb")).toHaveCount(4);
    await expect(notice).toBeEmpty({ timeout: 15_000 });
  }
});

test("Undo stays in sight under every message about failures, also on a phone held sideways", async ({ page }) => {
  const own = page.viewportSize()!, sizes = own.width < 600 ? [own, { width: 640, height: 360 }] : [own];
  const title = "En bog med en ganske lang titel om en bjørn i skoven", undo = page.locator("#toastAction"), notices = page.locator("#notices p");
  await seedBooks(page, [{ id: "kept", title: "Kort", texts: ["En side.", "To sider.", "Tre sider."] }]);
  await page.locator(".book").click();
  await openWorkshop(page);
  await page.clock.install(); await page.clock.pauseAt(new Date(Date.now() + 60_000));   // Undo and the messages stay as long as it takes.
  await pageAction(page, "deletePageBtn", 0);
  await expect(undo).toBeVisible();
  await failWrites(page, "all", ["put", "delete"]);
  await page.fill("#bookTitle", title); await page.clock.fastForward(1_000);
  await expect(notices).toHaveCount(1);
  for (let i = 0; i < 3; i++) {
    await bookAction(page, "delBookBtn"); await page.click("#delBookBtn");
    await expect(notices.last()).toHaveText(`„${title}“ kunne ikke slettes. Bogen er her stadig.`);
  }
  await expect(notices, "the storage warning, and one about this book").toHaveCount(2);
  for (const place of ["the workshop", "reading"]) {
    if (place === "reading") await page.click("#readBookBtn");
    for (const size of sizes) {
      await page.setViewportSize(size);
      const box = (await undo.boundingBox())!, others = (await notices.evaluateAll(ps => ps.map(p => p.getBoundingClientRect().toJSON()))) as typeof box[];
      expect(others.filter(other => overlap(box, other)), `${size.width}×${size.height}, ${place}: nothing lies on it`).toEqual([]);
    }
  }
  // Many more, as for several books: they reach Undo, and it lies on top of them.
  await page.locator("#notices").evaluate(el => { for (let i = 0; i < 30; i++) el.append(el.lastElementChild!.cloneNode(true)); });
  await page.addStyleTag({ content: "#notices * { pointer-events: auto !important; }" });   // So that they count in the next line.
  for (const size of sizes) {
    await page.setViewportSize(size);
    const there = await undo.evaluate(el => { const b = el.getBoundingClientRect(); return document.elementsFromPoint(b.x + b.width / 2, b.y + b.height / 2).map(e => e.id || e.className); });
    expect([there[0], there.includes("failed")], `${size.width}×${size.height}: on top`).toEqual(["toastAction", true]);
  }
  await undo.click();
  await expect(page.locator("#count")).toContainText("/ 3");
});

test("The storage warning fits the screen beside the message about a check in every language", async ({ page }) => {
  await seedBooks(page, [{ id: "full", title: "Sider", texts: ["En side.", "To sider.", "Tre sider.", "Fire sider."] }]);
  await page.locator(".book").click();
  const { width } = page.viewportSize()!, toast = page.locator("#toast"), notice = page.locator("#notices");
  for (const lang of ["de", "da", "en"]) {
    await setUiLanguage(page, lang);
    await checkText(page);
    await failWrites(page, "all");
    await page.waitForTimeout(600);   // Taps right after a page appears do not count.
    await page.locator(".thumb > button").nth(1).click();
    await expect(notice.locator("p")).toHaveCount(1);
    await page.waitForTimeout(600);
    await page.click("#checkNext");
    await expect(toast).toHaveClass(/show/);
    const box = (await notice.boundingBox())!;
    expect([box.x >= 0, box.x + box.width <= width, await sidewaysScroll(page)], lang).toEqual([true, true, 0]);
    expect(overlap(box, (await toast.boundingBox())!), `${lang}: both can be read`).toBe(false);
    await page.reload();   // The warning comes once until then.
  }
});

test("The parent gate's questions fit the screen in every language and leave Undo in reach", async ({ page }) => {
  await seedBooks(page, [{ id: "ask-fit", title: "Sider", texts: ["En side.", "To sider.", "Tre sider."] }]);
  await page.locator(".book").click();
  const viewport = page.viewportSize()!, entry = page.locator("#editBookBtn"), ask = page.locator("#gateAsk"), toast = page.locator("#toast");
  for (const lang of ["da", "de", "en"]) {
    await setUiLanguage(page, lang);
    await openWorkshop(page);
    await pageAction(page, "deletePageBtn", 0);
    await page.click("#readBookBtn");
    await page.evaluate(() => document.querySelector<HTMLElement>('#gateSet [data-v="an"]')!.click());
    await expect(toast.locator("button")).toBeVisible();
    await expect(async () => {
      expect(overlap((await toast.boundingBox())!, (await entry.boundingBox())!), `${lang}: Undo beside the adult entry`).toBe(false);
    }).toPass({ timeout: 2000 });
    await entry.click();
    for (const id of ["#gateNoHold", "#gateOpen"]) {
      await expect(page.locator(id)).toBeVisible();
      const box = (await ask.boundingBox())!;
      expect(box.x, `${lang} ${id}`).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, `${lang} ${id}`).toBeLessThanOrEqual(viewport.width);
      expect(overlap(box, (await toast.boundingBox())!), `${lang} ${id}: the question beside Undo`).toBe(false);
      expect(await smallControls(page, 48, "#gateAsk")).toEqual([]);
      if (id === "#gateNoHold") await page.click(id);
    }
    expect(await sidewaysScroll(page)).toBe(0);
    await toast.locator("button").click();
    await expect(page.locator("#count")).toHaveText("1 / 3");
    await page.evaluate(() => document.querySelector<HTMLElement>('#gateSet [data-v="aus"]')!.click());
  }
});

test("Tapping the same spot again never opens the adult area, in every language and with larger text", async ({ page }, info) => {
  await seedBooks(page, [{ id: "ask-tap", title: "Sider", texts: ["En side.", "To sider."] }]);
  await page.locator(".book").click();
  const entry = page.locator("#editBookBtn"), menu = page.locator("#editEntry"), first = page.locator("#gateNoHold"), cancel = page.locator("#gateCancel"), open = page.locator("#gateOpen");
  const tap = (x: number, y: number) => (info.project.use.hasTouch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  for (const large of [false, true]) {
    if (large) await page.addStyleTag({ content: "#gateAsk p { font-size: 24px; }" });   // Another font or text size wraps differently.
    for (const lang of ["da", "de", "en"]) {
      await setUiLanguage(page, lang);
      await page.evaluate(() => document.querySelector<HTMLElement>('#gateSet [data-v="an"]')!.click());
      const where = `${lang}${large ? ", large" : ""}`;
      await entry.click();
      const target = (await first.boundingBox())!;
      await first.click();
      const safe = (await cancel.boundingBox())!, opens = (await open.boundingBox())!;
      for (const k of ["x", "y", "width", "height"] as const) expect(safe[k], `${where}: Cancel takes the place of the first answer (${k})`).toBeCloseTo(target[k], 0);
      expect(opens.y, `${where}: Open is below the whole first answer`).toBeGreaterThanOrEqual(target.y + target.height);
      await cancel.click();
      for (const y of [target.y + 2, target.y + target.height / 2, target.y + target.height - 2]) {
        await entry.click();
        await tap(target.x + target.width / 2, y);
        await expect(cancel).toBeVisible();
        await tap(target.x + target.width / 2, y);
        await expect(cancel, `${where}: the second tap cancels`).toBeHidden();
        await expect(menu, where).toBeHidden();
      }
      // On purpose it still opens.
      await entry.click(); await first.click(); await open.click();
      await expect(menu, where).toBeVisible();
      await page.keyboard.press("Escape");
      await page.evaluate(() => document.querySelector<HTMLElement>('#gateSet [data-v="aus"]')!.click());
    }
  }
});

test("The automatic curved frame and its controls fit the crop photo", async ({ page }) => {
  await page.setInputFiles("#file", fixture("foto-curved-auto.jpg"));
  await expect(page.locator("#cropMsg")).toContainText("Siden er fundet", { timeout: 120_000 });
  const image = (await page.locator("#cropCanvas").boundingBox())!;
  const handles = await page.locator("#cropStage .h").evaluateAll(hs => hs.map(h => {
    const r = h.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }));
  expect(handles).toHaveLength(8);
  expect((handles[6].y - (handles[2].y + handles[3].y) / 2) / (image.width / 1200)).toBeGreaterThan(40);
  for (const p of handles) {
    expect(p.x).toBeGreaterThanOrEqual(image.x); expect(p.x).toBeLessThanOrEqual(image.x + image.width);
    expect(p.y).toBeGreaterThanOrEqual(image.y); expect(p.y).toBeLessThanOrEqual(image.y + image.height);
  }
  for (const id of ["#cropOk", "#cropWhole"]) {
    const b = (await page.locator(id).boundingBox())!;
    expect(b.y + b.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  }
});

test("On touch screens every control is at least 44 px", async ({ page }, info) => {
  test.skip(!info.project.use.hasTouch, "A mouse pointer hits smaller targets.");
  await expect.poll(() => smallControls(page), { message: "start screen" }).toEqual([]);
  await openRecognisedBook(page, ["side-da.jpg", "side-overskrift.jpg"]);
  await expect.poll(() => smallControls(page), { message: "reading" }).toEqual([]);
  await expect.poll(() => smallControls(page, 48, "#dock"), { message: "reading toolbar" }).toEqual([]);
  await toggleReadingSetup(page);
  // Measure the open sheet, not the first frame of its fade-in (all controls still invisible).
  await expect(page.locator("#settings")).toHaveCSS("opacity", "1");
  await expect.poll(() => smallControls(page), { message: "settings" }).toEqual([]);
  await toggleReadingSetup(page);
  await openWorkshop(page);
  await expect.poll(() => smallControls(page), { message: "workshop" }).toEqual([]);
  await checkText(page);
  await pageAction(page, "moveBtn");
  await expect.poll(() => smallControls(page), { message: "editing pages and text boxes" }).toEqual([]);
});

test("On touch screens taps do not zoom and words keep no hover colour", async ({ page }, info) => {
  test.skip(!info.project.use.hasTouch, "Only touch screens zoom on double tap and keep hover after a tap.");
  await page.click("#demoBtn");
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).touchAction)).toBe("manipulation");
  const word = page.locator("#reader .w").first();
  await word.hover();
  await page.waitForTimeout(300);   // Longer than the colour transition.
  expect(await word.evaluate(el => getComputedStyle(el).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
});

/** Check that the whole book page is visible between the book bar and the toolbar, and all text fits its boxes. */
async function expectPageOnScreen(page: Page) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(async () => {
    const bar = (await page.locator(".bookbar").boundingBox())!;
    const dock = (await page.locator("#dock").boundingBox())!;
    const pv = (await page.locator("#reader .pageview").boundingBox())!;
    expect(pv.y, "page top below the book bar").toBeGreaterThanOrEqual(bar.y + bar.height);
    expect(pv.y + pv.height, "page bottom above the toolbar").toBeLessThanOrEqual(dock.y);
    const overflow = await page.locator("#reader .tbox-text").evaluateAll(texts => texts.filter(t => t.scrollHeight > t.clientHeight + 1).length);
    expect(overflow, "text boxes whose text does not fit").toBe(0);
  }).toPass({ timeout: 5_000 });
}

test("The whole book page is on screen on tablets and laptops; phones use the full width", async ({ page }, info) => {
  await openRecognisedBook(page, ["side-da.jpg"]);
  const { width, height } = page.viewportSize()!;
  if (width < 600) {
    const reader = (await page.locator("#reader").boundingBox())!;
    expect((await page.locator("#reader .pageview").boundingBox())!.width).toBeGreaterThan(reader.width - 2);
    return;
  }
  await expectPageOnScreen(page);
  // The page stays on screen in reading mode too.
  await page.click("#focusBtn");
  const pv = (await page.locator("#reader .pageview").boundingBox())!, dock = (await page.locator("#dock").boundingBox())!;
  expect(pv.y, "reading mode: page top").toBeGreaterThanOrEqual(0);
  expect(pv.y + pv.height, "reading mode: page bottom above the toolbar").toBeLessThanOrEqual(dock.y);
  await page.click("#focusBtn");
  if (!info.project.use.hasTouch) return;
  await page.setViewportSize({ width: height, height: width });   // Rotate.
  await expectPageOnScreen(page);
});

test("The sample page and its photo are shown one at a time, legibly, with large sample controls on every screen", async ({ page }) => {
  for (const lang of ["de", "en", "da"]) {
    await setUiLanguage(page, lang);
    await page.click("#demoBtn");
    const bar = page.locator("#sampleBar"), photo = page.locator("#samplePhotoBtn"), reading = page.locator("#sampleReadBtn");
    await expect(page.locator("#reader .tbox").first()).toBeVisible();
    expect(await sidewaysScroll(page)).toBe(0);
    await expect.poll(() => smallControls(page, 44, "#sampleBar")).toEqual([]);
    // Each compare choice reads as one line, so the two are seen as a pair.
    for (const choice of [photo, reading]) expect(await choice.evaluate(el => {
      const text = document.createRange(); text.selectNodeContents(el);
      return new Set([...text.getClientRects()].map(r => Math.round(r.top))).size;
    }), `${lang}: ${await choice.textContent()} on one line`).toBe(1);
    const { width } = page.viewportSize()!;
    const fitted = async (selector: string) => {
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(async () => {
        const top = (await bar.boundingBox())!, dock = (await page.locator("#dock").boundingBox())!;
        const reader = (await page.locator("#reader").boundingBox())!, shown = (await page.locator(selector).boundingBox())!;
        if (width < 600) {
          // Phones: the full width, as for every book page; the rest is a short scroll away.
          expect(shown.width, `${lang}: ${selector} uses the full width`).toBeGreaterThan(reader.width - 2);
          return;
        }
        expect(shown.y, `${lang}: ${selector} starts below the sample bar`).toBeGreaterThanOrEqual(top.y + top.height);
        expect(shown.y + shown.height, `${lang}: ${selector} ends above the reading bar`).toBeLessThanOrEqual(dock.y + 1);
      }).toPass({ timeout: 5_000 });
    };
    await fitted("#reader .pageview");
    await photo.click();
    await expect(page.locator("#reader .tbox")).toHaveCount(0);
    await fitted("#reader img.origfull");
    await page.locator("#homeBtn").click();
  }
});

test("Scrolled to the end, the toolbar covers nothing that can be tapped", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-overskrift.jpg"]);
  await openWorkshop(page);   // Editing adds the most controls below the page.
  await checkText(page);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const dock = (await page.locator("#dock").boundingBox())!;
  for (const el of await page.locator("#app button:visible, #app summary:visible, #app label:visible").all()) {
    const b = await el.boundingBox();
    if (!b) continue;   // Not rendered, so nothing to cover.
    const overlaps = b.x < dock.x + dock.width && dock.x < b.x + b.width && b.y < dock.y + dock.height && dock.y < b.y + b.height;
    expect(overlaps, await el.evaluate(e => e.outerHTML.slice(0, 80))).toBe(false);
  }
});

/** A real touch move on the reader, starting near its top, by (dx, dy) px. */
async function swipeOnReader(page: Page, dx: number, dy: number) {
  const r = (await page.locator("#reader").boundingBox())!;
  const x = r.x + r.width / 2, y = r.y + 80;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let i = 1; i <= 5; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + dx * i / 5, y: y + dy * i / 5 }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

test("Swiping turns the page; taps, scrolling and moving text boxes do not", async ({ page }, info) => {
  test.skip(!info.project.use.hasTouch, "Swiping needs a touch screen.");
  await openRecognisedBook(page, ["side-da.jpg", "side-overskrift.jpg"]);
  const count = page.locator("#count");
  await expect(count).toHaveText("1 / 2");
  await swipeOnReader(page, -150, 0);
  await expect(count).toHaveText("2 / 2");
  await swipeOnReader(page, 150, 0);
  await expect(count).toHaveText("1 / 2");
  await swipeOnReader(page, -10, 0);    // A tap.
  await swipeOnReader(page, -60, 200);  // Scrolling.
  await expect(count).toHaveText("1 / 2");
  await openWorkshop(page);
  await checkText(page);
  await pageAction(page, "moveBtn");
  await page.evaluate(() => window.scrollTo(0, 0));
  await swipeOnReader(page, -150, 0);
  await expect(count).toHaveText("1 / 2");
});

test("Large page-turn buttons sit below the page on narrow screens and at the screen edges on wide ones, never over the page", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-overskrift.jpg", "side-da.jpg"]);
  // Only the buttons in use are shown; the others are not in the accessibility tree.
  const prev = page.getByRole("button", { name: "Forrige side", exact: true });
  const next = page.getByRole("button", { name: "Næste side", exact: true });
  const viewport = page.viewportSize()!, wide = viewport.width >= 840;
  await expect(prev).toBeDisabled();
  expect(Number(await prev.evaluate(b => getComputedStyle(b).opacity)), "a disabled button is clearly inactive").toBeLessThan(.6);
  await next.click();
  await expect(page.locator("#count")).toHaveText("2 / 3");
  await expect(prev).toBeEnabled();
  /** The buttons are large, on screen and beside or below the page area `free`, never over it. */
  const expectBesidePage = async (free: Locator) => {
    const area = (await free.boundingBox())!;
    for (const [name, button] of [["previous", prev], ["next", next]] as const) {
      const b = (await button.boundingBox())!;
      expect(Math.min(b.width, b.height), `${name}: at least 56 px`).toBeGreaterThanOrEqual(56);
      expect(b.x, name).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width, name).toBeLessThanOrEqual(viewport.width);
      expect(b.y + b.height, `${name} on screen`).toBeLessThanOrEqual(viewport.height);
      const covers = b.x < area.x + area.width && area.x < b.x + b.width && b.y < area.y + area.height && area.y < b.y + b.height;
      expect(covers, `${name} covers no part of the page`).toBe(false);
    }
  };
  await expect(async () => {
    await expectBesidePage(page.locator("#reader .pageview"));
    const paper = (await page.locator("#reader .pageview").boundingBox())!;
    const p = (await prev.boundingBox())!, n = (await next.boundingBox())!;
    if (wide) {
      // Where the thumbs rest when holding a tablet by its sides (Hoober & Shank).
      expect(p.x, "previous at the left screen edge").toBeLessThanOrEqual(24);
      expect(n.x + n.width, "next at the right screen edge").toBeGreaterThanOrEqual(viewport.width - 24);
      for (const b of [p, n]) expect(Math.abs(b.y + b.height / 2 - (paper.y + paper.height / 2)), "vertically centred beside the page").toBeLessThan(paper.height / 6);
    } else {
      for (const b of [p, n]) expect(b.y, "below the page").toBeGreaterThanOrEqual(paper.y + paper.height);
    }
  }).toPass({ timeout: 5000 });
  // "Next" is filled with ink, "previous" is light with an outline.
  const style = (l: Locator) => l.evaluate(b => { const c = getComputedStyle(b); return { bg: c.backgroundColor, outline: c.boxShadow !== "none" || parseFloat(c.borderTopWidth) > 0 }; });
  const brightness = (c: string) => { const [r, g, b, a = 1] = c.match(/[\d.]+/g)!.map(Number); return a === 0 ? 765 : r + g + b; };
  const [p, n] = [await style(prev), await style(next)];
  expect(brightness(n.bg), "next is filled").toBeLessThan(200);
  expect(brightness(p.bg), "previous is not filled").toBeGreaterThan(600);
  expect(p.outline, "previous has an outline").toBe(true);
  // The reading bar keeps read aloud and line help.
  await expect(page.locator("#readBtn")).toBeVisible();
  await expect(page.locator("#guideBtn")).toBeVisible();
  // With Aa open, pages can still be turned.
  await page.click("#setBtn");
  await expect(prev).toBeInViewport();
  await expect(next).toBeInViewport();
  await page.click('#viewSet button[data-v="tekst"]');
  await page.click("#setClose");
  // On wide screens the text view leaves room for the buttons at the edges too.
  // (Narrow screens scroll a long text behind the fixed bar, as before.)
  if (wide) await expect(async () => { await expectBesidePage(page.locator("#reader")); }).toPass({ timeout: 5000 });
  await prev.click();
  await expect(page.locator("#count")).toHaveText("1 / 3");
});

test("The end of the book fits the screen without scrolling, with both choices on screen", async ({ page }) => {
  await seedBooks(page, [{ id: "end-fits", title: "En prøvebog med en ret lang titel til slutningen", texts: ["Den sidste side."] }]);
  await page.locator(".book").click();
  await page.getByRole("button", { name: "Næste side", exact: true }).click();
  const end = page.getByRole("region", { name: "Slut" });
  await expect(end).toBeVisible();
  const viewport = page.viewportSize()!;
  await expect(async () => {
    const bar = (await page.locator("#dock").boundingBox())!;
    for (const name of ["Tilbage til dine bøger", "Læs igen fra starten"]) {
      const b = (await end.getByRole("button", { name, exact: true }).boundingBox())!;
      expect(b.height, name).toBeGreaterThanOrEqual(56);
      expect(b.x, name).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width, name).toBeLessThanOrEqual(viewport.width);
      expect(b.y + b.height, `${name} above the reading bar`).toBeLessThanOrEqual(bar.y);
    }
    expect(await page.evaluate(() => document.documentElement.scrollHeight), "no scrolling").toBeLessThanOrEqual(viewport.height + 1);
  }).toPass({ timeout: 5000 });
  // The title is set like the rest of the screen, not with the reader's letter and word spacing.
  expect(await end.locator(".book-end-book").evaluate(el => getComputedStyle(el).wordSpacing)).toBe("0px");
});

test("In text view on wide screens the photo sits beside the text, otherwise above it", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg"]);
  await toggleReadingSetup(page);
  await page.click("#viewSet button[data-v=tekst]");
  await toggleReadingSetup(page);
  const photo = page.locator("#orig"), text = page.locator("#reader");
  await expect(photo).toBeVisible();
  const p = (await photo.boundingBox())!, r = (await text.boundingBox())!;
  if (page.viewportSize()!.width >= 840) {
    expect(p.x + p.width, "photo left of the text").toBeLessThanOrEqual(r.x + 1);
    expect(Math.abs(p.y - r.y), "photo and text start at the same height").toBeLessThan(2);
    const prev = (await page.locator(".pagecard").boundingBox())!;
    expect(prev.x, "the text view keeps a small outer gap").toBeGreaterThanOrEqual(0);
  } else {
    expect(p.y + p.height, "photo above the text").toBeLessThanOrEqual(r.y + 1);
  }
  // Reading mode hides the photo and uses the whole card too.
  await page.click("#focusBtn");
  await expect(photo).toBeHidden();
  const focusedCard = (await page.locator(".pagecard").boundingBox())!, focusedText = (await text.boundingBox())!;
  expect(focusedText.width, "reading-mode text uses the whole card").toBeGreaterThan(focusedCard.width - 4);
  if (page.viewportSize()!.width >= 840) await expectBetweenEdgeButtons(page, focusedCard, "reading mode");
  else expect(focusedCard.width, "reading mode uses the screen width").toBeGreaterThan(page.viewportSize()!.width - 4);
  await page.click("#focusBtn");
  // Without the photo, the text uses the whole card.
  await toggleReadingSetup(page);
  await page.click("#origToggle button[data-v=aus]");
  await toggleReadingSetup(page);
  await expect(photo).toBeHidden();
  const card = (await page.locator(".pagecard").boundingBox())!, alone = (await text.boundingBox())!;
  expect(alone.width).toBeGreaterThan(card.width - 4);
});

test("On wide screens the settings open beside the page, which stays visible; otherwise as a bottom sheet", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg"]);
  await toggleReadingSetup(page);
  const { width, height } = page.viewportSize()!;
  const panel = page.locator("#settings");
  await expect(panel).toHaveClass(/open/);
  await expect(async () => {
    const s = (await panel.boundingBox())!, dock = (await page.locator("#dock").boundingBox())!;
    expect(s.y + s.height, "settings end above the toolbar").toBeLessThanOrEqual(dock.y);
    if (width >= 840) {
      const card = (await page.locator(".pagecard").boundingBox())!;
      expect(s.x, "settings beside the page").toBeGreaterThanOrEqual(card.x + card.width);
      expect(s.x + s.width, "settings at the right edge").toBeGreaterThan(width - 30);
      expect(s.height, "settings use the height of the screen").toBeGreaterThan(height * 0.6);
    } else {
      expect(s.height, "bottom sheet covers at most 60 % of the screen").toBeLessThanOrEqual(height * 0.6 + 1);
    }
  }).toPass({ timeout: 5_000 });
  if (width < 840) return;
  // Beside the page, the settings stay open while the child taps a word to hear the change.
  await page.locator("#reader .w").first().click();
  await expect(panel).toHaveClass(/open/);
  await page.click("#focusBtn");
  await expect(panel).not.toHaveClass(/open/);
  await expect(page.locator("body")).not.toHaveClass(/settings-open/);
  // Reading mode reserves no invisible settings panel: the page uses all the room between the page-turn buttons.
  await expectBetweenEdgeButtons(page, (await page.locator(".pagecard").boundingBox())!, "reading mode");
  await page.keyboard.press("Escape");
  await expect(page.locator("body")).not.toHaveClass(/focus/);
});

// One header row in the workshop (#206): back to reading, the editable title and the book menu.
test("The workshop header is one row with Back to reading, the visibly editable title and the book menu", async ({ page }) => {
  await seedBooks(page, [{ id: "header", title: "En bog med en ret lang titel om pindsvinet", texts: ["Første side."] }]);
  await page.locator(".book").click();
  await expect(page.locator("#app")).toBeVisible();   // The language switch moves once the book is open.
  const { width } = page.viewportSize()!;
  for (const [ui, back, menu] of [["da", "Tilbage til læsning", "Bog"], ["de", "Zurück zum Lesen", "Buch"], ["en", "Back to reading", "Book"]]) {
    await setUiLanguage(page, ui);
    await openWorkshop(page);
    for (const hidden of ["header.top", "#homeBtn", "#count", "#setBtn", "#focusBtn"]) await expect(page.locator(hidden), hidden).toBeHidden();
    const row = ["#readBookBtn", "#bookTitle", "#bookMenuBtn"];
    await expect(page.locator("#readBookBtn")).toHaveAccessibleName(back);
    await expect(page.locator("#bookMenuBtn")).toHaveAccessibleName(menu);
    await expect(page.locator("#bookTitle")).toHaveAccessibleName(/./);
    const boxes = await Promise.all(row.map(async id => (await page.locator(id).boundingBox())!));
    const middle = (b: { y: number; height: number }) => b.y + b.height / 2;
    for (const [i, b] of boxes.entries()) {
      expect(Math.abs(middle(b) - middle(boxes[0])), `${row[i]} on the same row (${ui})`).toBeLessThanOrEqual(4);
      expect(b.x, `${row[i]} on screen (${ui})`).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width, `${row[i]} on screen (${ui})`).toBeLessThanOrEqual(width);
      if (i) expect(b.x, `${row[i]} after ${row[i - 1]} (${ui})`).toBeGreaterThanOrEqual(boxes[i - 1].x + boxes[i - 1].width);
    }
    expect(boxes[1].width, `room for about ten letters of the title (${ui})`).toBeGreaterThanOrEqual(140);
    expect((await page.locator(".bookbar").boundingBox())!.y, "nothing above the header row").toBeLessThanOrEqual(24);
    // Visibly editable: an underline and a pencil, which also puts the cursor in the title.
    const field = page.locator(".title-edit");
    expect(await field.evaluate(el => parseFloat(getComputedStyle(el).borderBottomWidth))).toBeGreaterThanOrEqual(1.5);
    await expect(field.locator("svg")).toBeVisible();
    await field.locator("svg").click();
    await expect(page.locator("#bookTitle")).toBeFocused();
    await expect.poll(() => smallControls(page, 48, ".bookbar"), { message: `header row (${ui})` }).toEqual([]);
    expect(await sidewaysScroll(page)).toBe(0);
    await page.click("#readBookBtn");
  }
});

test("The workshop puts the page list beside its editor on wide screens and above it on narrow screens", async ({ page }) => {
  await seedBooks(page, [{ id: "workshop", title: "En bog til værkstedet", texts: ["Første prøveside.", "Anden prøveside."] }]);
  await page.locator(".book").click();
  await openWorkshop(page);
  await page.click("#bookMenuBtn");
  const menu = (await page.locator("#bookMenu").boundingBox())!;
  expect(menu.x, "the book menu fits the screen").toBeGreaterThanOrEqual(0);
  expect(menu.x + menu.width, "the book menu fits the screen").toBeLessThanOrEqual(page.viewportSize()!.width);
  expect(menu.y + menu.height, "the book menu fits the screen").toBeLessThanOrEqual(page.viewportSize()!.height);
  await expect.poll(() => smallControls(page, 48, "#bookMenu"), { message: "book menu items" }).toEqual([]);
  await page.keyboard.press("Escape");
  const list = (await page.locator("#thumbs").boundingBox())!, editor = (await page.locator(".pagecard").boundingBox())!;
  if (page.viewportSize()!.width >= 840) {
    expect(list.x + list.width, "list left of editor").toBeLessThanOrEqual(editor.x);
  } else {
    expect(list.y + list.height, "list before editor").toBeLessThanOrEqual(editor.y);
  }
  expect(await sidewaysScroll(page)).toBe(0);
  await expect.poll(() => smallControls(page), { message: "workshop controls" }).toEqual([]);
  await page.locator(".thumb > button").nth(1).click();
  await page.click("#readBookBtn");
  await expect(page.locator("#reader")).toContainText("Anden prøveside.");
  await expect(page.locator("#bookMenuBtn")).toBeHidden();
  await expect(page).toHaveURL(/#read\/workshop\/workshop-1$/);
});

test("Holding the adult entry with a finger shows its progress beside the finger, also after a short tap", async ({ page }, info) => {
  test.skip(!info.project.use.hasTouch, "Touch input needs a touch screen.");
  await seedBooks(page, [{ id: "touch-gate", title: "En original prøvebog", texts: ["En original prøveside."] }]);
  await page.locator(".book").click();
  await toggleReadingSetup(page);
  await page.click('#gateSet button[data-v="an"]');
  await page.click("#setClose");
  const button = page.locator("#editBookBtn"), bar = page.locator("#holdBar"), fill = bar.locator("span");
  const r = (await button.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const down = () => cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: r.x + r.width / 2, y: r.y + r.height / 2 }] });
  const up = () => cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await button.tap();
  await expect(page.locator("#gateAskText")).toBeVisible();
  await expect(bar).toBeHidden();
  await down();
  await expect(bar).toBeVisible();
  await expect(page.locator("#gateAskText")).toBeHidden();
  const box = (await bar.boundingBox())!, early = (await fill.boundingBox())!.width;
  // The finger hides the icon and a little around it.
  expect(box.y, "below the finger").toBeGreaterThanOrEqual(r.y + r.height);
  expect(box.width, "wider than a finger").toBeGreaterThanOrEqual(150);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  const covered = await bar.evaluate(el => {
    el.style.pointerEvents = "auto";   // Only so that elementFromPoint can find it.
    const b = el.getBoundingClientRect();
    return [.05, .5, .95].filter(x => !el.contains(document.elementFromPoint(b.x + b.width * x, b.y + b.height / 2)));
  });
  expect(covered, "nothing lies over the bar").toEqual([]);
  await expect.poll(async () => (await fill.boundingBox())!.width, { intervals: [50] }).toBeGreaterThan(early + 20);
  await up();
  await expect(bar, "gone when the hold is cancelled").toBeHidden();
  await expect(page.locator("#editEntry")).toBeHidden();
  await down();
  await expect(page.locator("#editEntry")).toBeVisible();
  await expect(bar, "gone once the menu is open").toBeHidden();
  await up();
  await cdp.detach();
  await expect(page.locator("#editEntry")).toBeVisible();
  await page.click("#correctPageBtn");
  await expect(page.locator("#text")).toBeFocused();
});

test("Page photo actions fit the workshop in every language and stay out of reading", async ({ page }) => {
  await seedBooks(page, [{ id: "photo-tools", title: "Original book", texts: ["En original side."] }]);
  for (const [ui, labels] of [
    ["da", ["Indsæt side før", "Indsæt side efter", "Erstat foto"]],
    ["de", ["Seite davor einfügen", "Seite danach einfügen", "Foto ersetzen"]],
    ["en", ["Insert page before", "Insert page after", "Replace photo"]],
  ] as const) {
    await setUiLanguage(page, ui);
    await page.locator(".book").click();
    await expect(page.locator("#pagePhotoTools")).toBeHidden();
    await openWorkshop(page);
    await page.click("#pageMenuBtn");
    for (const [i, id] of ["insertBeforeBtn", "insertAfterBtn", "replacePhotoBtn"].entries()) {
      const button = page.locator(`#${id}`);
      await expect(button).toHaveText(labels[i]);
      await button.scrollIntoViewIfNeeded();
      const box = (await button.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(48);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    }
    await pageAction(page, "replacePhotoBtn");
    await expect(page.locator("#pagePhotoDialog")).toBeVisible();
    await expect(page.locator("#replacePhotoHint")).toHaveCSS("font-size", "14px");
    await page.keyboard.press("Escape");
    await page.click("#readBookBtn");
    await expect(page.locator("#pagePhotoTools")).toBeHidden();
    await goShelf(page);
    await expect(page.locator("#start")).toBeVisible();
  }
});


test("The compact page list leaves the page and Check text visible on a portrait tablet", async ({ page }) => {
  await openRecognisedBook(page, Array.from({ length: 10 }, () => "side-da.jpg"));
  await openWorkshop(page);
  await expect(page.locator(".thumb .ctl")).toHaveCount(0);
  const list = (await page.locator("#thumbs").boundingBox())!;
  if (page.viewportSize()!.width < 840) expect(list.height).toBeLessThanOrEqual(165);
  const check = (await page.locator("#checkTextBtn").boundingBox())!;
  expect(check.height).toBeGreaterThanOrEqual(48);
  expect(check.y).toBeGreaterThanOrEqual(0);
  expect(check.y + check.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  if (page.viewportSize()!.width === 820) {
    // The bottom bar covers the end of the screen: the page ends above it.
    await expect.poll(async () => {
      const photo = (await page.locator("#reader .pageview").boundingBox())!, bar = (await page.locator("#dock").boundingBox())!;
      return photo.y + photo.height - bar.y;
    }).toBeLessThanOrEqual(0);
  }
  await page.click("#pageMenuBtn");
  const menu = (await page.locator("#pageMenu").boundingBox())!;
  expect(menu.x).toBeGreaterThanOrEqual(0);
  expect(menu.x + menu.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect(menu.y + menu.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  for (const item of await page.locator('#pageMenu [role="menuitem"]').all()) {
    expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  }
  expect(await sidewaysScroll(page)).toBe(0);
});

/** The photo and the text of the page being checked, and the bar below them. */
const checkBoxes = async (page: Page) => ({
  photo: (await page.locator("#origImg").boundingBox())!, text: (await page.locator("#text").boundingBox())!, bar: (await page.locator("#dock").boundingBox())!,
});

// Checking a page (#208) compares the photo with its text, so both must be on screen at once.
test("While checking, the photo and its text are on screen together: one above the other, or side by side from 840 px", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-overskrift.jpg"]);
  await checkText(page);
  const { width, height } = page.viewportSize()!;
  await expect.poll(() => page.locator("#origImg").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await expect(async () => {
    const { photo, text, bar } = await checkBoxes(page);
    for (const [name, b] of Object.entries({ photo, text })) {
      expect(b.x, name).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width, name).toBeLessThanOrEqual(width);
      expect(b.y, name).toBeGreaterThanOrEqual(0);
      expect(b.y + b.height, name).toBeLessThanOrEqual(bar.y);
    }
    if (width >= 840) expect(photo.x + photo.width, "photo beside the text").toBeLessThanOrEqual(text.x);
    else expect(photo.y + photo.height, "photo above the text").toBeLessThanOrEqual(text.y);
    expect(photo.height, "a photo large enough to compare").toBeGreaterThanOrEqual(height * (width >= 840 ? 0.6 : width < 600 ? 0.28 : 0.4));
    expect(text.height, "several lines of text").toBeGreaterThanOrEqual(width < 600 ? 90 : 200);
  }).toPass({ timeout: 5000 });
  expect(await sidewaysScroll(page)).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight), "no scrolling").toBeLessThanOrEqual(1);
  await expect.poll(() => smallControls(page), { message: "check view controls" }).toEqual([]);
});

test("The page being checked stays in view in the list of a long book, also after turning the device", async ({ page }) => {
  await openRecognisedBook(page, Array.from({ length: 24 }, () => "side-da.jpg"));
  await checkText(page);
  const current = page.locator('#thumbs [aria-current="step"]');
  /** The whole step is inside the list and above the bottom bar; nothing here scrolls to it. */
  const expectStepInView = (name: string) => expect(async () => {
    const step = (await current.boundingBox())!, list = (await page.locator("#thumbs").boundingBox())!, bar = (await page.locator("#dock").boundingBox())!;
    expect(step.x, name).toBeGreaterThanOrEqual(list.x);
    expect(step.x + step.width, name).toBeLessThanOrEqual(list.x + list.width);
    expect(step.y, name).toBeGreaterThanOrEqual(list.y);
    expect(step.y + step.height, name).toBeLessThanOrEqual(Math.min(list.y + list.height, bar.y));
    expect(list.x + list.width, name).toBeLessThanOrEqual(page.viewportSize()!.width);
  }).toPass({ timeout: 3000 });
  for (let n = 2; n <= 16; n++) {
    await page.waitForTimeout(550);   // Taps right after a page appears do not count.
    await page.evaluate(() => document.getElementById("checkNext")!.click());
    await expect(page.locator("#checkPage")).toHaveText(`Side ${n} / 24`);
    await expectStepInView(`page ${n}`);
  }
  const { width, height } = page.viewportSize()!;
  await page.setViewportSize({ width: height, height: width });
  await expectStepInView("turned");
  await page.setViewportSize({ width, height });
  await expectStepInView("turned back");
  await expect(page.locator("#origImg")).toBeVisible();
  await expect(page.locator("#text")).toBeEnabled();
  // Looking through the list is not interrupted when it is drawn again without another page being chosen.
  await page.locator("#thumbs").evaluate(list => list.scrollTo(0, 0));
  await setUiLanguage(page, "en");
  await expect(page.locator("#checkPage")).toHaveText("Page 16 / 24");
  expect(await page.locator("#thumbs").evaluate(list => [list.scrollLeft, list.scrollTop])).toEqual([0, 0]);
  await pageAction(page, "pageLaterBtn");
  await expect(page.locator("#checkPage")).toHaveText("Page 17 / 24");
  await expectStepInView("moved");
  await leaveCheck(page); await checkText(page);
  await expectStepInView("opened on a late page");
});

test("The actions for checking fit the bottom bar in every language", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-overskrift.jpg"]);
  await openWorkshop(page);
  for (const lang of ["da", "de", "en"]) {
    await setUiLanguage(page, lang);
    if (await page.locator("#text").isHidden()) await page.click("#checkTextBtn");
    const { width, height } = page.viewportSize()!, buttons = await page.locator("#checkActions button:visible").all();
    expect(buttons).toHaveLength(2);
    const boxes = await Promise.all(buttons.map(async b => (await b.boundingBox())!));
    for (const b of boxes) {
      expect(b.height, lang).toBeGreaterThanOrEqual(48);
      expect(b.x, lang).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width, lang).toBeLessThanOrEqual(width);
      expect(b.y + b.height, lang).toBeLessThanOrEqual(height);
    }
    expect(boxes[1].y, `${lang}: in one row`).toBe(boxes[0].y);
    for (const b of buttons) expect(await b.evaluate(el => el.scrollWidth - el.clientWidth), lang).toBeLessThanOrEqual(0);
    const label = await page.locator("#checkNext").evaluate(el => {
      const range = document.createRange(); range.selectNodeContents(el);
      const text = range.getBoundingClientRect(), button = el.getBoundingClientRect();
      return Math.abs(text.left + text.width / 2 - (button.left + button.width / 2));
    });
    expect(label, `${lang}: the label is centred`).toBeLessThanOrEqual(2);
    expect(await sidewaysScroll(page), lang).toBe(0);
    await expect.poll(() => smallControls(page), { message: lang }).toEqual([]);
  }
});

test("How many pages are not checked yet fits above the page list in every language (#209)", async ({ page }) => {
  await openRecognisedBook(page, Array.from({ length: 12 }, () => "side-da.jpg"));
  await openWorkshop(page);
  for (const lang of ["da", "de", "en"]) {
    await setUiLanguage(page, lang);
    const count = (await page.locator("#checkCount").boundingBox())!, go = (await page.locator("#continueChecking").boundingBox())!;
    const list = (await page.locator("#thumbs").boundingBox())!;
    expect(count.x, lang).toBeGreaterThanOrEqual(0);
    expect(count.x + count.width, `${lang}: the count ends before its button`).toBeLessThanOrEqual(go.x);
    expect(go.x + go.width, lang).toBeLessThanOrEqual(page.viewportSize()!.width);
    expect(go.y + go.height, lang).toBeLessThanOrEqual(list.y);
    expect(await sidewaysScroll(page), lang).toBe(0);
    await expect.poll(() => smallControls(page, 48, "#checkNotice"), { message: lang }).toEqual([]);
  }
});

test.describe(() => {
  test.use({ outdated: true });
  for (const enlarged of [false, true]) {
    test(`The notice about a book changed in another tab fits every screen in every language${enlarged ? ", also with enlarged text" : ""} (#285)`, async ({ page }) => {
      await openRecognisedBook(page, ["side-da.jpg", "side-da.jpg"]);
      const other = await page.context().newPage();
      await other.goto(page.url()); await openWorkshop(other);
      // Texts of two pages and the title wait here, so that all three are refused together.
      await failWrites(page, "all"); await openWorkshop(page);
      await page.fill("#bookTitle", "En ret lang titel på en bog om et pindsvin, der gerne vil sove hele vinteren");
      await checkText(page);
      for (const [n, text] of [[1, "En kort tekst."], [2, Array.from({ length: 12 }, (_, i) => `Afsnit ${i + 1} med et par ord mere.`).join("\n\n")]] as const) {
        await page.locator(".thumb").nth(n - 1).locator("> button").first().click(); await page.fill("#text", text);
        await expect(page.locator(".thumb .unsaved")).toHaveCount(n);
      }
      await other.fill("#bookTitle", "Fra den anden fane");
      await expect.poll(async () => (await storedRows(page)).book!.title).toBe("Fra den anden fane");
      await storageWorks(page); await page.locator(".save-again").first().click();
      const notice = page.locator("#outdated");
      await expect(notice.locator("textarea")).toHaveCount(3);
      if (enlarged) await page.addStyleTag({ content: "#outdated { zoom: 1.6; }" });
      for (const lang of ["da", "de", "en"]) {
        // The settings are out of reach here: load the notice again from the shelf, in the next language.
        await page.click("#outdatedStart"); await setUiLanguage(page, lang); await page.locator(".book").first().click();
        await expect(page.locator("#outdatedTitle")).toBeFocused();
        expect(await sidewaysScroll(page), lang).toBe(0);
        await expect.poll(() => smallControls(page, 44, "#outdated"), { message: lang }).toEqual([]);
        const width = page.viewportSize()!.width;
        for (const part of await notice.locator("h2, p:visible, label, textarea, button:visible").all()) {
          const box = (await part.boundingBox())!;
          expect(box.x >= 0 && box.x + box.width <= width, `${lang}: ${await part.innerText()}`).toBe(true);
        }
        expect(await page.evaluate(() => scrollY), "it starts at its heading").toBe(0);
        const heading = (await page.locator("#outdatedTitle").boundingBox())!, warning = await page.locator("#notices p").first().boundingBox({ timeout: 100 }).catch(() => null);
        if (lang === "da") expect(warning, "the device had refused something just before").not.toBeNull();
        if (warning) expect(warning.y + warning.height, `${lang}: the storage warning covers no heading`).toBeLessThanOrEqual(heading.y);
      }
    });
  }
});

test("The finish step fits every screen in every language, also with pages left, Undo and an unsaved title (#209)", async ({ page }) => {
  await openRecognisedBook(page, Array.from({ length: 4 }, () => "side-da.jpg"));
  await openWorkshop(page);
  await page.click("#continueChecking");
  // The settings are open when the last page goes: the step stands alone all the same.
  for (let left = 3; left > 1; left--) { await page.waitForTimeout(600); await page.click("#checkNext"); await expect(page.locator("#checkPage")).toHaveText(`Side ${5 - left} / 4`); }
  await pageAction(page, "reocrBtn", 0);
  await page.locator(".thumb > button").nth(3).click();
  await page.evaluate(() => { for (const id of ["bookReadingSetupBtn", "deletePageBtn"]) document.getElementById(id)!.click(); });
  const finish = page.locator("#finish");
  await expect(finish).toBeVisible();
  await expect(page.locator("#settings")).not.toHaveClass(/open/);
  await expect(page.locator("#toastAction")).toBeVisible();
  for (const id of ["dock", "thumbs", "reader", "edgeNext"]) await expect(page.locator(`#${id}`)).toBeHidden();
  // As if the title could not be saved; every redraw would hide it again.
  await page.addStyleTag({ content: "#finishUnsaved { display: flex !important; }" });
  for (const lang of ["da", "de", "en"]) {
    await page.evaluate(lang => document.querySelector<HTMLElement>(`#uiLang [data-v="${lang}"]`)!.click(), lang);
    expect(await sidewaysScroll(page), lang).toBe(0);
    await expect.poll(() => smallControls(page, 48, "#app"), { message: lang }).toEqual([]);
    const done = (await page.locator("#finishRead").boundingBox())!, toast = (await page.locator("#toast").boundingBox())!;
    const heading = (await page.locator("#finishHeading").boundingBox())!;
    expect(done.y + done.height, `${lang}: the main button is on screen`).toBeLessThanOrEqual(page.viewportSize()!.height);
    expect(toast.y + toast.height, `${lang}: Undo covers no heading`).toBeLessThanOrEqual(heading.y);
    await expect(page.locator("#checkNotice"), lang).toBeVisible();
  }
  await page.locator("#finishHeading").focus();   // As when the step opens.
  const order: string[] = [];
  for (let i = 0; i < 6; i++) { await page.keyboard.press("Tab"); order.push(await page.evaluate(() => document.activeElement!.id)); }
  expect(order).toEqual(["finishTitle", "finishSaveAgain", "finishRead", "finishAdd", "finishBack", "continueChecking"]);
  // The hidden bar must not lose its height: the next check view ends above it, also after turning the tablet.
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: size.width, height: size.height - 40 });
  await page.click("#continueChecking");
  await expect(page.locator("#checkActions")).toBeVisible();
  await expect.poll(async () => {
    const card = (await page.locator(".pagecard").boundingBox())!, bar = (await page.locator("#dock").boundingBox())!;
    return card.y + card.height - bar.y;
  }).toBeLessThanOrEqual(0);
});
