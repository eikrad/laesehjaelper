import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { allSaved, failWrites, fresh, goShelf, holdStorage, openWorkshop, seedBooks, setUiLanguage } from "./helpers";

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
