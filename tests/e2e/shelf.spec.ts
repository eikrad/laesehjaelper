import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { allSaved, bookAction, failWrites, fixture, fresh, goShelf, holdStorage, openWorkshop, seedBooks, setUiLanguage, storedPages } from "./helpers";

// The bookshelf with books (#211): a child's covers first, a "New book" tile, adult links in the footer.
// The empty shelf is in first-visit.spec.ts.

test.beforeEach(async ({ page }) => { await fresh(page); });

/** Books at the start, halfway and at the end, and one without a page to turn. */
const FOUR = [
  { id: "start", title: "Ulæst", texts: ["En.", "To.", "Tre."] },
  { id: "half", title: "Halvvejs", texts: ["En.", "To.", "Tre."], lastPage: 1 },
  { id: "end", title: "Sidste", texts: ["En.", "To.", "Tre."], lastPage: 2 },
  { id: "one", title: "Kort", texts: ["En."] },
];
/** How full the bar on a cover is, from 0 to 1. */
const filled = (page: Page, title: string) => cover(page, title).locator(".progress").evaluate(el => {
  const track = el.getBoundingClientRect(), style = getComputedStyle(el), room = track.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  return Math.round(el.firstElementChild!.getBoundingClientRect().width / room * 100) / 100;
});

const cover = (page: Page, title: string) => page.locator(".book", { hasText: title });

test("Arrow keys on the shelf do not turn the page of the book read last", async ({ page }) => {
  await seedBooks(page, [{ id: "a", title: "Bog A", texts: ["En.", "To.", "Tre."] }]);
  await cover(page, "Bog A").click();
  await page.click("#next");
  await expect(page.locator("#count")).toHaveText("2 / 3");
  await page.click("#homeBtn");
  await expect(page.locator("#start")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await allSaved(page);
  await page.reload();
  await expect(page.locator(".book .resume")).toHaveText("Fortsæt på side 2 af 3");
  await cover(page, "Bog A").click();
  await expect(page.locator("#count")).toHaveText("2 / 3");
});

for (const [lang, half, one] of [
  ["da", "Halvvejs 3 sider Fortsæt på side 2 af 3", "Kort 1 side Fortsæt på side 1 af 1"],
  ["de", "Halvvejs 3 Seiten Auf Seite 2 von 3 weiterlesen", "Kort 1 Seite Auf Seite 1 von 1 weiterlesen"],
  ["en", "Halvvejs 3 pages Continue on page 2 of 3", "Kort 1 page Continue on page 1 of 1"],
] as const) test(`A cover shows only its title below it, and screen readers hear the pages in ${lang}`, async ({ page }) => {
  await setUiLanguage(page, lang);
  await seedBooks(page, FOUR);
  await expect(page.getByRole("button", { name: half, exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: one, exact: true })).toBeVisible();
  // Below the cover there is room for the title and nothing else.
  const below = await cover(page, "Halvvejs").evaluate(el => {
    const title = el.querySelector("b")!.getBoundingClientRect(), all = el.getBoundingClientRect();
    return { title: title.bottom, button: all.bottom, hidden: [...el.querySelectorAll("b ~ span")].map(s => Math.max(s.clientWidth, s.clientHeight)) };
  });
  expect(below.button - below.title).toBeLessThan(2);
  expect(below.hidden, "page count and position are there for screen readers only").toEqual([1, 1]);
});

test("The bar on a cover shows where the book opens, and a book without a page to turn has none", async ({ page }) => {
  await seedBooks(page, FOUR);
  expect(await filled(page, "Ulæst")).toBe(0);
  expect(await filled(page, "Halvvejs")).toBe(.5);
  expect(await filled(page, "Sidste")).toBe(1);
  await expect(cover(page, "Kort")).toBeVisible();
  await expect(cover(page, "Kort").locator(".progress")).toHaveCount(0);
  await expect(page.locator(".progress").first(), "the name says it in words").toHaveAttribute("aria-hidden", "true");
  // Also a full bar keeps a light rim and a dark line around it, so that it shows on any cover.
  const look = await cover(page, "Sidste").locator(".progress").evaluate(el => { const s = getComputedStyle(el); return { rim: parseFloat(s.paddingLeft), track: s.backgroundColor, line: s.boxShadow }; });
  expect(look.rim).toBeGreaterThanOrEqual(1); expect(look.track).toBe("rgb(255, 255, 255)"); expect(look.line).not.toBe("none");
});

test("Turning a page moves the bar, and the book opens on that page", async ({ page }) => {
  await seedBooks(page, FOUR);
  await cover(page, "Ulæst").click();
  await page.click("#next");
  await expect(page.locator("#count")).toHaveText("2 / 3");
  await page.click("#homeBtn");
  await expect.poll(() => filled(page, "Ulæst")).toBe(.5);
  await cover(page, "Ulæst").click();
  await expect(page.locator("#count")).toHaveText("2 / 3");
});

test("A book that could not be saved says so on its cover, readable on any picture", async ({ page }) => {
  await seedBooks(page, FOUR);
  await cover(page, "Halvvejs").click(); await openWorkshop(page);
  await failWrites(page, "books");
  await page.fill("#bookTitle", "Halvvejs igen");
  await goShelf(page);
  const badge = cover(page, "Halvvejs igen").locator(".unsaved"), picture = cover(page, "Halvvejs igen").locator(".cover");
  await expect(badge).toBeVisible();
  await expect(badge).toHaveText("Ikke gemt");
  await expect(cover(page, "Halvvejs igen")).toHaveAccessibleName(/^Halvvejs igen .* Ikke gemt$/);
  expect(await badge.evaluate(el => { const s = getComputedStyle(el); return [s.color, s.backgroundColor]; })).toEqual(["rgb(179, 38, 30)", "rgb(255, 255, 255)"]);
  const at = (await badge.boundingBox())!, bar = (await cover(page, "Halvvejs igen").locator(".progress").boundingBox())!;
  expect(at.y + at.height, "on the cover, above the bar").toBeLessThanOrEqual(bar.y);
  expect(at.y).toBeGreaterThanOrEqual((await picture.boundingBox())!.y);
});

test("The focus stays on a cover while something is saved in the background", async ({ page }) => {
  await seedBooks(page, FOUR);
  await cover(page, "Halvvejs").click(); await openWorkshop(page);
  await page.fill("#bookTitle", "Halvvejs igen");
  const release = await holdStorage(page);
  await page.evaluate(() => { location.hash = "#shelf"; });
  await expect(page.locator("#start")).toBeVisible();
  await expect(cover(page, "Sidste")).toBeVisible();
  await cover(page, "Sidste").focus();
  const before = await cover(page, "Sidste").elementHandle();
  await release(); await allSaved(page);
  await expect.poll(() => before!.evaluate(el => el.isConnected), "the shelf has been drawn again").toBe(false);
  await expect(cover(page, "Sidste")).toBeFocused();
});

// ---------- A new book: the last tile and its dialog ----------
const tile = (page: Page) => page.locator("#newBookBtn"), dialog = (page: Page) => page.locator("#newBookDialog");
/** Tap a photo choice in the dialog; returns the file chooser it opens. */
async function choose(page: Page, button: string) {
  await tile(page).click();
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), dialog(page).locator(button).click()]);
  return chooser;
}

for (const [lang, name, take, saved] of [
  ["da", "Ny bog", "Tag et foto", "Vælg gemte fotos"],
  ["de", "Neues Buch", "Foto aufnehmen", "Gespeicherte Fotos wählen"],
  ["en", "New book", "Take a photo", "Choose saved photos"],
] as const) test(`The last tile on the shelf starts a new book in ${lang}, from the camera or from saved photos`, async ({ page }) => {
  await setUiLanguage(page, lang);
  await seedBooks(page, FOUR);
  await expect(page.locator("#books > *").last()).toHaveAttribute("id", "newBookBtn");
  await expect(page.locator("#drop"), "the first action of the empty shelf").toBeHidden();
  await page.getByRole("button", { name, exact: true }).click();
  const asked = page.getByRole("dialog", { name, exact: true });
  await expect(asked).toBeVisible();
  await expect(asked.getByRole("button", { name: take, exact: true }), "one more tap goes on").toBeFocused();
  await asked.locator(".close").click();
  await expect(asked).toBeHidden();
  await expect(tile(page)).toBeFocused();
  const camera = await choose(page, "#newBookCamera");
  expect(await camera.element().getAttribute("capture")).toBe("environment");
  await expect(dialog(page)).toBeHidden();
  await camera.setFiles([]);   // Nothing was chosen.
  await expect(tile(page)).toBeFocused();
  await expect(page.locator(".book")).toHaveCount(4);
  await tile(page).click();
  await expect(asked.getByRole("button", { name: saved, exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  const photos = await choose(page, "#newBookSaved");
  expect(photos.isMultiple()).toBe(true);
  expect(await photos.element().getAttribute("capture")).toBeNull();
});

test("The language chosen for a new book is used for its first photo, stays chosen and leaves other books alone", async ({ page }) => {
  await page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body: "window.Tesseract = { createWorker: () => new Promise(() => {}) };" }));
  await seedBooks(page, [FOUR[0]]);
  await tile(page).click();
  const language = dialog(page).getByRole("group", { name: "Bogen er på" });
  await expect(language.getByRole("button", { name: "Dansk" })).toHaveAttribute("aria-pressed", "true");
  await language.getByRole("button", { name: "Tysk" }).click();
  await expect(language.getByRole("button", { name: "Tysk" })).toHaveAttribute("aria-pressed", "true");
  await expect(language.getByRole("button", { name: "Dansk" })).toHaveAttribute("aria-pressed", "false");
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click("#newBookSaved")]);
  await chooser.setFiles(fixture("sample-de.jpg"));
  await expect(page.locator("#cropLangBtn")).toContainText("Bogens sprog · Tysk");
  await expect(page.locator("#cropMsg")).not.toContainText("…");
  await page.click("#cropWhole");
  await goShelf(page); await allSaved(page);
  const id = await page.locator('.book:not([data-id="start"])').getAttribute("data-id");
  expect((await storedPages(page, id!)).map(p => p.lang)).toEqual(["de"]);
  expect((await storedPages(page, "start")).map(p => p.lang)).toEqual(["da", "da", "da"]);
  await page.reload();
  await expect(page.locator(".book")).toHaveCount(2);
  await expect(page.locator("#books > *").last(), "still the last one").toHaveAttribute("id", "newBookBtn");
  await tile(page).click();
  await expect(dialog(page).getByRole("button", { name: "Tysk" })).toHaveAttribute("aria-pressed", "true");
});

test("A new book can be started with the keyboard, and Escape leads back to the tile", async ({ page }) => {
  await seedBooks(page, [FOUR[0]]);
  await cover(page, "Ulæst").focus();
  await page.keyboard.press("Tab");
  await expect(tile(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#newBookCamera")).toBeFocused();
  await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Enter");
  await expect(dialog(page).getByRole("button", { name: "Engelsk" })).toHaveAttribute("aria-pressed", "true");
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
  await expect(tile(page)).toBeFocused();
});

test("Forward to a book closes the dialog of the shelf", async ({ page }) => {
  await seedBooks(page, [FOUR[0]]);
  await cover(page, "Ulæst").click(); await page.click("#homeBtn");
  await tile(page).click();
  await page.goForward();
  await expect(page.locator("#app")).toBeVisible();
  await expect(dialog(page), "a dialog of the shelf does not stay open over a book").toBeHidden();
});

test("While a tapped book is still opening, the tile starts nothing over it", async ({ page }) => {
  await seedBooks(page, FOUR);
  const release = await holdStorage(page); await release.active();
  await cover(page, "Halvvejs").click();
  await tile(page).click();
  await expect(dialog(page)).toBeHidden();
  await release();
  await expect(page.locator("#count")).toHaveText("2 / 3");
  await page.click("#homeBtn");
  await tile(page).click();
  await expect(dialog(page), "back on the shelf it works again").toBeVisible();
});

test("Photos chosen for a new book do not replace a book opened meanwhile", async ({ page }) => {
  await seedBooks(page, [FOUR[1]]);
  await cover(page, "Halvvejs").click(); await page.click("#homeBtn");
  const late = await choose(page, "#newBookSaved");
  await page.goForward();
  await expect(page.locator("#count")).toHaveText("2 / 3");
  await late.setFiles(fixture("side-da.jpg"));
  await expect(page.locator("#crop")).toBeHidden();
  await expect(page.locator("#readingTitle")).toHaveText("Halvvejs");
  await expect(page).toHaveURL(/#read\/half/);
  await page.click("#homeBtn");
  const photos = await choose(page, "#newBookSaved");
  await photos.setFiles(fixture("side-da.jpg"));
  await expect(page.locator("#crop"), "from the shelf they start a new book").toBeVisible();
});

test.describe("With a slow connection", () => {
  test.use({ serviceWorkers: "block" });   // It would have the sample already.
  test("A photo can be taken while the sample is slow to open", async ({ page }) => {
    await page.route("**/sample/*.json", () => { /* Never answered. */ });
    await page.reload();
    await page.click("#demoBtn");
    const [camera] = await Promise.all([page.waitForEvent("filechooser"), page.click("#drop")]);
    await camera.setFiles(fixture("side-da.jpg"));
    await expect(page.locator("#crop")).toBeVisible();
  });
});

test("Something saved in the background does not disturb the open dialog", async ({ page }) => {
  await seedBooks(page, FOUR);
  await cover(page, "Halvvejs").click(); await openWorkshop(page);
  await page.fill("#bookTitle", "Halvvejs igen");
  const release = await holdStorage(page);
  await page.evaluate(() => { location.hash = "#shelf"; });
  const before = await cover(page, "Sidste").elementHandle();
  await tile(page).click();
  const language = dialog(page).getByRole("button", { name: "Tysk" });
  await language.focus();   // The language is what moves between the two states of the shelf.
  await release(); await allSaved(page);
  await expect.poll(() => before!.evaluate(el => el.isConnected), "the shelf has been drawn again").toBe(false);
  await expect(dialog(page)).toBeVisible();
  await expect(language).toBeFocused();
});

test("A photo dropped on the tile starts a new book", async ({ page }) => {
  await seedBooks(page, [FOUR[0]]);
  const data = await page.evaluateHandle(async url => {
    const blob = await (await fetch(url)).blob(), data = new DataTransfer();
    data.items.add(new File([blob], "side.jpg", { type: "image/jpeg" }));
    return data;
  }, "sample/da-photo.jpg");
  await tile(page).dispatchEvent("dragover", { dataTransfer: data });
  await expect(tile(page)).toHaveClass(/over/);
  await tile(page).dispatchEvent("drop", { dataTransfer: data });
  await expect(tile(page)).not.toHaveClass(/over/);
  await expect(page.locator("#crop")).toBeVisible();
});

test.describe("On a laptop without a camera choice", () => {
  test.use({ camera: false });
  test("A new book offers only photos on the device, with the language beside them", async ({ page }) => {
    await seedBooks(page, [FOUR[0]]);
    await tile(page).click();
    await expect(page.locator("#newBookCamera")).toBeHidden();
    await expect(page.locator("#newBookSaved")).toBeFocused();
    await expect(dialog(page).getByRole("group", { name: "Bogen er på" })).toBeVisible();
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click("#newBookSaved")]);
    expect(chooser.isMultiple()).toBe(true);
  });
});

// ---------- The adult's row at the foot ----------
test("The adult's actions sit in a quiet row below the covers, and each one works", async ({ page }) => {
  await setUiLanguage(page, "en");
  await seedBooks(page, FOUR);
  await page.evaluate(() => window.dispatchEvent(Object.assign(new Event("beforeinstallprompt"), { prompt: () => { document.body.dataset.asked = "yes"; return Promise.resolve(); } })));
  const row = page.getByRole("region", { name: "Other options" }), button = (name: string) => row.getByRole("button", { name, exact: true });
  const shelf = (await page.locator("#shelf").boundingBox())!, below = (await row.boundingBox())!;
  expect(below.y).toBeGreaterThanOrEqual(shelf.y + shelf.height);
  await button("How does it work?").click();
  await expect(page.locator("#startExample")).toBeVisible();
  await expect(page.locator(".start-actions"), "the introduction repeats no action").toBeHidden();
  await button("How does it work?").click();
  await expect(page.locator("#startExample")).toBeHidden();
  const [epub] = await Promise.all([page.waitForEvent("filechooser"), button("Open a Læsehjælper e-book (EPUB)").click()]);
  expect(await epub.element().getAttribute("accept")).toContain(".epub");
  await button("Install as an app on this device").click();
  await expect(page.locator("body")).toHaveAttribute("data-asked", "yes");
  await row.getByText("About Læsehjælper and disclaimer").click();
  await expect(row.getByRole("link", { name: "Licences and fonts" })).toBeVisible();
  await button("Try a sample").click();
  await expect(page.locator("#sampleBar")).toBeVisible();
  await page.click("#homeBtn");
  await row.getByRole("group", { name: "App language" }).getByRole("button", { name: "DE" }).click();
  await expect(page.getByRole("button", { name: "Neues Buch", exact: true })).toBeVisible();
});

test("Deleting the last book brings back the introduction as it was", async ({ page }) => {
  await page.route("**/tesseract.min.js", route => route.fulfill({ contentType: "text/javascript", body: "window.Tesseract = { createWorker: () => new Promise(() => {}) };" }));
  const start = () => page.locator("#start .hero").evaluate(el => el.outerHTML.replace(/>\s+</g, "><"));
  await expect(page.locator("#demoBtn")).toBeVisible();
  const before = await start();
  await seedBooks(page, [FOUR[0]]);
  await expect(tile(page)).toBeVisible();
  await page.click("#startHelpBtn");
  await cover(page, "Ulæst").click();
  await bookAction(page, "delBookBtn"); await bookAction(page, "delBookBtn");
  await expect(page.locator("#start")).toBeVisible();
  await expect(tile(page)).toBeHidden();
  expect(await start()).toBe(before);
  await expect(page.locator("#langStart")).toBeVisible();
  await expect(page.locator("#startHelpBtn")).toBeHidden();
  await expect(page.locator("#drop strong")).toHaveText("Fotografér en side");
  // The next first book finds the introduction closed again.
  await page.setInputFiles("#file", fixture("side-da.jpg"));
  await expect(page.locator("#cropMsg")).not.toContainText("…");
  await page.click("#cropWhole");
  await goShelf(page);
  await expect(tile(page)).toBeVisible();
  await expect(page.locator("#startExample")).toBeHidden();
  await expect(page.locator("#startHelpBtn")).toHaveAttribute("aria-expanded", "false");
});
