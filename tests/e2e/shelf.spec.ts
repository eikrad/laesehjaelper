import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { allSaved, fresh, goShelf, holdStorage, openRecognisedBook, openWorkshop, seedBooks } from "./helpers";

// The bookshelf with books (#211): a child's covers first, a "New book" tile, adult links in the footer.
// The empty shelf is in first-visit.spec.ts.

test.beforeEach(async ({ page }) => { await fresh(page); });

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
