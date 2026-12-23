import type { Locator } from "@playwright/test";
import { expect, test } from "./fixtures";
import { fresh, goShelf, openWorkshop, pageAction, readBook, seedBooks, setUiLanguage, storedPages, toggleReadingSetup } from "./helpers";

test.beforeEach(async ({ page }) => {
  await fresh(page, { gate: "default" });
  await seedBooks(page, [{ id: "gate", title: "En original prøvebog", texts: ["En original prøveside."] }]);
  await page.locator(".book").click();
  // The book opens asynchronously; until then the language switch is still on the shelf and moves while clicked.
  await expect(page.locator("#app")).toBeVisible();
});

test("The parent gate requires a deliberate mouse hold and cancels a short hold", async ({ page }) => {
  await page.click("#editBookBtn");
  await expect(page.locator("#editEntry")).toBeHidden();
  await expect(page.locator("#gateAsk")).toContainText("Hold");
  const button = page.locator("#editBookBtn"), r = (await button.boundingBox())!;
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(400);
  await expect(page.locator("#holdBar")).toBeVisible();
  expect((await page.locator("#holdBar span").boundingBox())!.width).toBeGreaterThan(0);
  await page.mouse.up();
  await expect(page.locator("#holdBar")).toBeHidden();
  await page.waitForTimeout(2100);
  await expect(page.locator("#editEntry")).toBeHidden();
  await page.mouse.down();
  await expect(page.locator("#editEntry")).toBeVisible();   // Released only then: a slow frame must not cancel the hold.
  await page.mouse.up();
  await expect(page.locator("#editEntry")).toBeVisible();
  await page.click("#openWorkshopBtn");
  await expect(page.locator("#bookTitle")).toBeVisible();
});

for (const key of ["Enter", "Space"]) {
  test(`The parent gate accepts a deliberate ${key} hold and cancels a short key press`, async ({ page }) => {
    const button = page.locator("#editBookBtn");
    await button.focus();
    await page.keyboard.down(key);
    await page.waitForTimeout(300);
    await page.keyboard.up(key);
    await expect(page.locator("#editEntry")).toBeHidden();
    await page.keyboard.down(key);
    await expect(page.locator("#editEntry")).toBeVisible();
    await page.keyboard.up(key);
    await expect(page.locator("#editEntry")).toBeVisible({ timeout: 1500 });
    await page.click("#openWorkshopBtn");
    await expect(page.locator("#bookTitle")).toBeVisible();
  });
}

test("The parent-gate setting and short-press explanation are translated", async ({ page }) => {
  for (const [ui, label, hint] of [
    ["da", "Forældresikring", "Hold knappen nede i to sekunder"],
    ["de", "Elternschutz", "zwei Sekunden gedrückt halten"],
    ["en", "Parent gate", "Hold for two seconds"],
  ]) {
    await setUiLanguage(page, ui);
    await toggleReadingSetup(page);
    await expect(page.locator("#gateSet").locator("..")).toContainText(label);
    await page.click("#setClose");
    await page.click("#editBookBtn");
    await expect(page.locator("#gateAskText")).toContainText(hint);
    await expect(page.locator("#editEntry")).toBeHidden();
  }
});

test("Holding the gated entry opens no browser menu or text selection", async ({ page }) => {
  // Tablets turn a long press into a context menu, a callout or a text selection, which can cancel the hold.
  const press = await page.locator("#editBookBtn").evaluate(el => {
    const menu = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    el.dispatchEvent(menu);
    return { menuPrevented: menu.defaultPrevented, selectable: getComputedStyle(el).userSelect };
  });
  expect(press).toEqual({ menuPrevented: true, selectable: "none" });
});

test("With the parent gate on, tapping the open entry closes it again", async ({ page }) => {
  const button = page.locator("#editBookBtn");
  await button.focus();
  await page.keyboard.down("Enter");
  await expect(page.locator("#editEntry")).toBeVisible();
  await page.keyboard.up("Enter");
  await expect(page.locator("#editEntry")).toBeVisible({ timeout: 1500 });
  await page.keyboard.press("Enter");
  await expect(page.locator("#editEntry")).toBeHidden();
  await expect(page.locator("#gateAskText")).toBeHidden();
  await expect(button).not.toHaveClass(/holding/);
  const r = (await button.boundingBox())!;
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  await page.mouse.down();
  await expect(page.locator("#editEntry")).toBeVisible();   // Released only then: a slow frame must not cancel the hold.
  await page.mouse.up();
  await expect(page.locator("#editEntry")).toBeVisible();
  await button.click();
  await expect(page.locator("#editEntry")).toBeHidden();
  await expect(page.locator("#gateAskText")).toBeHidden();
});

test("On a new install a tap on the adult entry explains the hold, and only a hold opens it", async ({ page }) => {
  await fresh(page, { gate: "default" });   // Nothing stored, and no reload or setting in between.
  await page.click("#demoBtn");
  const entry = page.locator("#editBookBtn"), menu = page.locator("#editEntry");
  await entry.click();
  await expect(page.locator("#gateAskText")).toContainText("Hold knappen nede i to sekunder");
  await expect(menu).toBeHidden();
  const r = (await entry.boundingBox())!;
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  await page.mouse.down();
  await expect(menu).toBeVisible();
  await page.mouse.up();
  await expect(menu).toBeVisible();
});

for (const [device, settings, opens] of [
  ["had the gate off", { gate: "aus" }, true],
  ["was used before the gate existed", {}, true],
  ["had the gate on", { gate: "an" }, false],
] as const) {
  test(`A device that ${device} keeps it that way after the update`, async ({ page }) => {
    await page.evaluate(own => localStorage.setItem("lesehelfer", JSON.stringify({ ui: "da", lang: "da", size: 40, ...own })), settings);
    await page.reload();
    await page.click("#editBookBtn");
    await expect(page.locator(opens ? "#editEntry" : "#gateAskText")).toBeVisible();
    await expect(page.locator(opens ? "#gateAskText" : "#editEntry")).toBeHidden();
    await expect(page.locator("#size")).toHaveValue("40");
  });
}

test("The adult entry's icon announces the hold only while the gate is on, in every language", async ({ page }) => {
  const entry = page.locator("#editBookBtn");
  for (const [ui, name, hint] of [["da", "Til voksne", "Hold knappen nede"], ["de", "Für Erwachsene", "zwei Sekunden"], ["en", "For adults", "Hold for two seconds"]]) {
    await setUiLanguage(page, ui);
    await expect(entry).toHaveAccessibleName(name);
    await expect(entry).toHaveAccessibleDescription(new RegExp(hint));
  }
  await toggleReadingSetup(page);
  await page.click('#gateSet button[data-v="aus"]');
  await page.click("#setClose");
  await expect(entry).toHaveAccessibleName("For adults");
  await expect(entry).not.toHaveAccessibleDescription(/Hold/);
});

test("Switching the gate off, and on again, each survives a reload", async ({ page }) => {
  for (const [value, answer] of [["aus", "#editEntry"], ["an", "#gateAskText"]]) {
    await toggleReadingSetup(page);
    await page.click(`#gateSet button[data-v="${value}"]`);
    await page.click("#setClose");
    await page.reload();
    await page.click("#editBookBtn");
    await expect(page.locator(answer)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(answer)).toBeHidden();
  }
});

/** A click without any press before it, as switch access, voice control and some screen readers send. */
const clickOnly = (button: Locator) => button.evaluate(el => (el as HTMLElement).click());

test("An adult who cannot hold a button reaches setup by clicks alone and can switch the gate off for good", async ({ page }) => {
  const entry = page.locator("#editBookBtn"), menu = page.locator("#editEntry");
  await clickOnly(entry);
  await expect(page.locator("#gateAskText")).toContainText("Hold knappen nede i to sekunder");
  await expect(menu).toBeHidden();
  await clickOnly(page.getByRole("button", { name: "Jeg kan ikke holde den nede", exact: true }));
  await expect(page.locator("#gateAskText")).toHaveText("Åbn voksenområdet?");
  await expect(menu, "the first answer only asks for a confirmation").toBeHidden();
  await expect(entry).toHaveAttribute("aria-expanded", "false");
  await clickOnly(page.getByRole("button", { name: "Åbn", exact: true }));
  await expect(menu).toBeVisible();
  await expect(page.locator("#gateAskText")).toBeHidden();
  await expect(entry).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#readingAidsBtn"), "the confirmation is gone; the menu takes the focus").toBeFocused();
  await clickOnly(page.locator("#readingSetupBtn"));
  await clickOnly(page.locator("#setup-app > summary"));
  await clickOnly(page.locator('#gateSet button[data-v="aus"]'));
  await clickOnly(page.locator("#setClose"));
  await expect(entry).toBeFocused();
  await page.reload();
  await entry.click();
  await expect(menu).toBeVisible();
});

test("The way without holding can be cancelled, returns the focus and never survives leaving the page", async ({ page }) => {
  const entry = page.locator("#editBookBtn"), text = page.locator("#gateAskText"), menu = page.locator("#editEntry");
  const cannotHold = page.locator("#gateNoHold"), cancel = page.getByRole("button", { name: "Annuller", exact: true });
  await entry.click();
  await cannotHold.click();
  await expect(cancel, "the safe answer has the focus").toBeFocused();
  await cancel.click();
  await expect(text).toBeHidden();
  await expect(menu).toBeHidden();
  await expect(entry).toBeFocused();
  // Escape does the same from both questions.
  await entry.click();
  await page.keyboard.press("Escape");
  await expect(text).toBeHidden();
  await entry.click(); await cannotHold.click();
  await page.keyboard.press("Escape");
  await expect(text).toBeHidden();
  await expect(entry).toBeFocused();
  // Tapping the same place twice, as a child might, opens nothing.
  await entry.click();
  await cannotHold.dblclick();
  await expect(menu).toBeHidden();
  // A tap on the page takes the question away, and so does leaving the book.
  await entry.click(); await cannotHold.click();
  await page.locator("#reader").click({ position: { x: 5, y: 60 } });
  await expect(text).toBeHidden();
  await entry.click(); await cannotHold.click();
  await page.goBack();
  await expect(page.locator("#start")).toBeVisible();
  await page.locator(".book").click();
  await expect(entry).toBeVisible();
  await expect(text).toBeHidden();
  await expect(menu).toBeHidden();
});

test("An open question does not follow the reader to another page, the end of the book or reading mode", async ({ page }) => {
  await goShelf(page);
  await seedBooks(page, [{ id: "moving", title: "Sider", texts: ["Den første side.", "Den anden side."] }]);
  await page.locator(".book", { hasText: "Sider" }).click();
  const entry = page.locator("#editBookBtn"), text = page.locator("#gateAskText"), menu = page.locator("#editEntry"), count = page.locator("#count");
  const ask = async () => { await clickOnly(entry); await clickOnly(page.locator("#gateNoHold")); await expect(text).toHaveText("Åbn voksenområdet?"); };
  const gone = async () => { await expect(text).toBeHidden(); await expect(page.locator("#gateOpen")).toBeHidden(); await expect(menu).toBeHidden(); };
  await ask();
  await page.keyboard.press("ArrowRight");
  await expect(count).toHaveText("2 / 2");
  await gone();
  await expect(entry, "the focus was on Cancel, which is gone").toBeFocused();
  await ask();
  await clickOnly(page.locator("#prev"));
  await expect(count).toHaveText("1 / 2");
  await gone();
  await ask();
  await page.keyboard.press("ArrowLeft");   // There is no page before the first one: nothing moves.
  await expect(text).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await ask();
  await clickOnly(page.locator("#next"));
  await expect(page.locator(".book-end")).toBeVisible();
  await gone();
  await ask();
  await clickOnly(page.getByRole("button", { name: "Læs igen fra starten", exact: true }));
  await expect(count).toHaveText("1 / 2");
  await gone();
  // Reading mode hides the entry; its question must not wait behind it.
  await ask();
  await clickOnly(page.locator("#focusBtn"));
  await gone();
  await clickOnly(page.locator("#focusBtn"));
  await expect(entry).toBeVisible();
  await gone();
  await ask();
  await page.locator("#focusBtn").focus(); await page.keyboard.press("Enter");
  await expect(page.locator("body")).toHaveClass(/\bfocus\b/);
  await page.keyboard.press("Enter");
  await expect(entry).toBeVisible();
  await gone();
  // The open menu, though, is about the page shown and follows it; only reading mode closes it.
  await ask(); await clickOnly(page.locator("#gateOpen"));
  await clickOnly(page.locator("#next"));
  await expect(count).toHaveText("2 / 2");
  await expect(menu).toBeVisible();
  await clickOnly(page.locator("#focusBtn")); await clickOnly(page.locator("#focusBtn"));
  await expect(entry).toBeVisible();
  await gone();
});

for (const by of ["Space", "Enter", "mouse"]) {
  test(`Escape cancels a hold with ${by}, and letting go afterwards asks nothing`, async ({ page }) => {
    const entry = page.locator("#editBookBtn"), bar = page.locator("#holdBar"), text = page.locator("#gateAskText"), menu = page.locator("#editEntry");
    const r = (await entry.boundingBox())!;
    if (by === "mouse") { await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await page.mouse.down(); }
    else { await entry.focus(); await page.keyboard.down(by); }
    await expect(bar).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(bar).toBeHidden({ timeout: 1000 });
    await page.waitForTimeout(2100);   // Longer than the whole hold.
    await expect(menu).toBeHidden();
    if (by === "mouse") await page.mouse.up(); else await page.keyboard.up(by);
    await expect(menu).toBeHidden();
    await expect(text).toBeHidden();
    // The next short press is a new one and explains the hold again.
    await entry.click();
    await expect(text).toContainText("Hold");
  });
}

test("A short press on the gated entry keeps the Undo of a deleted page", async ({ page }) => {
  await goShelf(page);
  await seedBooks(page, [{ id: "undo", title: "Sider", texts: ["Den første side.", "Den anden side."] }]);
  await page.locator(".book", { hasText: "Sider" }).click();
  await page.goto("/#edit/undo/undo-0");   // A link opens the workshop directly.
  await openWorkshop(page);
  await pageAction(page, "deletePageBtn", 0);
  const undo = page.locator("#toast").getByRole("button", { name: "Fortryd", exact: true });
  await expect(undo).toBeVisible();
  await readBook(page);
  await expect(page.locator("#reader")).toHaveText("Den anden side.");
  const r = (await page.locator("#editBookBtn").boundingBox())!;
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  await page.mouse.down(); await page.waitForTimeout(300); await page.mouse.up();
  await expect(page.locator("#gateAskText")).toContainText("Hold");
  await undo.click();
  await expect(page.locator("#reader")).toHaveText("Den første side.");
  await expect(page.locator("#count")).toHaveText("1 / 2");
  await expect.poll(async () => (await storedPages(page, "undo")).map(p => p.id)).toEqual(["undo-0", "undo-1"]);
});
