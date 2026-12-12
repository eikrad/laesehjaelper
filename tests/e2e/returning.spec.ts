import { expect, test } from "./fixtures";
import { fresh, seedBooks, storedPages } from "./helpers";

// Without the back/forward cache, returning loads the page again, as when Android discards a tab in the background.
test.use({ launchOptions: { args: ["--disable-features=BackForwardCache"] } });

test.beforeEach(async ({ page }) => { await fresh(page); });

test("The browser does not put an old page text back into the page editor", async ({ page }) => {
  // Chrome restores form fields after the app has shown the page; an old text there could replace the page's own.
  await page.addInitScript(() => addEventListener("pageshow", () => {
    sessionStorage.setItem("editorOnReturn", (document.getElementById("text") as HTMLTextAreaElement).value);
  }));
  await seedBooks(page, [{ id: "b", title: "Bog", texts: ["Første side.", "Anden side."] }]);
  await page.locator(".book").click();
  await page.click("#next");
  await expect(page.locator("#reader")).toContainText("Anden side.");
  await page.locator("#text").evaluate((t: HTMLTextAreaElement) => { t.value = "Første side."; });
  await page.goto("/licenses.html");
  await page.goBack();
  await expect(page.locator("#reader")).toContainText("Anden side.");
  expect(await page.evaluate(() => sessionStorage.getItem("editorOnReturn"))).not.toBe("Første side.");
});

test("A change in the closed page editor does not replace the page text", async ({ page }) => {
  // Some browsers report restored form fields as input; only the open editor may change the page.
  await seedBooks(page, [{ id: "b", title: "Bog", texts: ["Første side.", "Anden side."] }]);
  await page.locator(".book").click();
  await page.click("#next");
  await expect(page.locator("#reader")).toContainText("Anden side.");
  await page.locator("#text").evaluate((t: HTMLTextAreaElement) => { t.value = "Første side."; t.dispatchEvent(new Event("input", { bubbles: true })); });
  await page.waitForTimeout(400);   // The editor redraws the page 250 ms after typing.
  await expect(page.locator("#reader")).toContainText("Anden side.");
  expect((await storedPages(page, "b")).map(p => p.text)).toEqual(["Første side.", "Anden side."]);
});
