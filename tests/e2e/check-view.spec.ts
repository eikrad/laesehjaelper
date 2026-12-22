import { expect, test } from "./fixtures";
import { fresh, openRecognisedBook, openWorkshop, setUiLanguage } from "./helpers";

// Checking a book (#208): the page photo and its recognised text together, page by page.
// The fake text recognition must not come from the service worker's cache.
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => { await fresh(page); });

test("The page list names the pages an adult has checked; pages of older books are ready", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg", "side-overskrift.jpg"], [{ checked: true }]);
  await openWorkshop(page);
  for (const [lang, checked, ready] of [["da", "Tjekket", "Klar"], ["de", "Geprüft", "Bereit"], ["en", "Checked", "Ready"]]) {
    await setUiLanguage(page, lang);
    await expect(page.locator(".thumb .recognition")).toHaveText([checked, ready]);
  }
  await expect(page.locator(".thumb > button").first()).toHaveAccessibleName("Page 1, Checked");
});
