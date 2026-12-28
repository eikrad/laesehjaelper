import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { fresh, openReadingSetup, seedBooks, setUiLanguage } from "./helpers";

// Reading aids for the current reader, from the reader's adult entry (#267).

test.beforeEach(async ({ page }) => {
  await fresh(page);
  await seedBooks(page, [{ id: "aids", title: "En prøvebog", texts: ["Den første side.", "Den anden side om en lille hund."] }]);
  await page.locator(".book").click();
  await expect(page.locator("#count")).toHaveText("1 / 2");
  await page.locator("#next").click();
  await expect(page.locator("#count")).toHaveText("2 / 2");
});

const entry = (page: Page) => page.locator("#editBookBtn");
const aidsAction = (page: Page, name = "Læsehjælp") => page.locator("#editEntry").getByRole("menuitem", { name, exact: true });
const syllables = (page: Page, mode: string) => page.locator(`#mode button[data-v="${mode}"]`);
const scope = (page: Page) => page.locator("#setupScope");

/** Open the reader's adult entry (no gate) and choose "Reading aids". */
async function openAids(page: Page, name = "Læsehjælp") {
  await entry(page).click();
  await aidsAction(page, name).click();
  await expect(page.locator("#settings")).toHaveClass(/\bopen\b/);
}

/** Show the setup's readers, which the adult may have expanded already. */
async function showReaders(page: Page) {
  const readers = page.locator("#setup-readers");
  if (!await readers.evaluate(el => (el as HTMLDetailsElement).open)) await readers.locator(":scope > summary").click();
}

async function expectSamePage(page: Page) {
  await expect(page.locator("#count")).toHaveText("2 / 2");
  await expect(page.locator("#reader")).toContainText("Den anden side");
}

test("With the default reader, Reading aids opens on the syllable aid, says it also applies to other books, and keeps the page", async ({ page }) => {
  await openAids(page);
  await expect(page.locator("#setup-aids")).toHaveAttribute("open", "");
  await expect(syllables(page, "farbe")).toBeInViewport();
  await expect(scope(page)).toHaveText("Ændringer gælder også for andre bøger, der læses med disse indstillinger.");
  await expect(scope(page)).not.toContainText("Læser 1");
  await syllables(page, "farbe").click();
  await page.locator("#setClose").click();
  await expect(page.locator("#settings")).not.toHaveClass(/\bopen\b/);
  await expect(entry(page)).toBeFocused();
  await expectSamePage(page);
  await expect(page.locator("#reader")).toHaveClass(/mode-farbe/);

  await page.reload();
  await expectSamePage(page);
  await openAids(page);
  await expect(syllables(page, "farbe")).toHaveClass(/\bon\b/);
  // Closing without choosing leaves the aid as it was.
  await page.locator("#setClose").click();
  await expect(page.locator("#reader")).toHaveClass(/mode-farbe/);
  await openAids(page);
  await expect(syllables(page, "farbe")).toHaveClass(/\bon\b/);
});

test("With two named readers, Reading aids names the active reader and a change applies to that reader only", async ({ page }) => {
  await openAids(page);
  await showReaders(page);
  const first = await page.locator("#profileSel").inputValue();
  await page.locator("#profileName").fill("Emma");
  await page.locator("#profileAdd").click();
  await expect(scope(page)).toContainText("Læser: Emma");
  await expect(scope(page)).toContainText("Alt andet gælder kun for Emma, i alle bøger.");
  await expect(syllables(page, "aus"), "a new reader starts without syllable colours").toHaveClass(/\bon\b/);
  await syllables(page, "farbe").click();
  await page.locator("#setClose").click();
  await expectSamePage(page);
  await expect(page.locator("#reader")).toHaveClass(/mode-farbe/);

  await openAids(page);
  await page.locator("#profileSel").selectOption(first);
  await expect(scope(page)).toContainText("Læser: Læser 1");
  await expect(syllables(page, "aus"), "Emma's choice did not change the first reader").toHaveClass(/\bon\b/);
  await page.keyboard.press("Escape");
  await expectSamePage(page);
  await expect(page.locator("#reader")).not.toHaveClass(/mode-farbe/);

  await page.reload();
  await openAids(page);
  await expect(scope(page)).toContainText("Læser: Læser 1");
  await expect(syllables(page, "aus")).toHaveClass(/\bon\b/);
  await showReaders(page);
  await page.locator("#profileSel").selectOption({ label: "Emma" });
  await expect(syllables(page, "farbe")).toHaveClass(/\bon\b/);
});

test("Behind the parent gate, a keyboard user reaches Reading aids, leaves with Escape and is back on the entry and the same page", async ({ page }) => {
  await openReadingSetup(page);
  await page.locator('#gateSet button[data-v="an"]').click();
  await page.locator("#setClose").click();
  await entry(page).click();
  await expect(page.locator("#editEntry"), "a tap does not pass the gate").toBeHidden();

  await entry(page).focus();
  await page.keyboard.down("Enter");
  await expect(page.locator("#editEntry")).toBeVisible();
  await page.keyboard.up("Enter");
  await page.keyboard.press("Tab");
  await expect(aidsAction(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#settings")).toHaveClass(/\bopen\b/);
  await expect(page.locator("#setup-aids > summary")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator("#settings")).not.toHaveClass(/\bopen\b/);
  await expect(entry(page)).toBeFocused();
  await expectSamePage(page);
});

test("The adult entry keeps reading setup and groups the book's own actions apart from the reader's aids", async ({ page }) => {
  await entry(page).click();
  const menu = page.locator("#editEntry");
  await expect(menu.getByRole("menuitem")).toHaveText(["Læsehjælp", "Læseindstillinger", "Ret denne side", "Rediger bog"]);
  const book = menu.getByRole("group", { name: "Denne bog" });
  await expect(book.getByRole("menuitem")).toHaveText(["Ret denne side", "Rediger bog"]);
  await menu.getByRole("menuitem", { name: "Læseindstillinger" }).click();
  await expect(page.locator("#settings")).toHaveAccessibleName("Læseindstillinger");
});

test("Reading aids, its note on who a change affects and the book group are translated", async ({ page }) => {
  const languages = [
    { ui: "da", aids: "Læsehjælp", book: "Denne bog", shared: "Ændringer gælder også for andre bøger", reader: "Læser: Emma", only: "Visning, originalsiden, læs sammen, forældresikring, forsøget med ny tekstgenkendelse og appens sprog er fælles for alle læsere. Alt andet gælder kun for Emma, i alle bøger." },
    { ui: "de", aids: "Lesehilfen", book: "Dieses Buch", shared: "Änderungen gelten auch für andere Bücher", reader: "Leser: Emma", only: "Ansicht, Originalseite, gemeinsames Lesen, Elternschutz, der Versuch mit neuer Texterkennung und App-Sprache sind für alle Leser gleich. Alles andere gilt nur für Emma, in allen Büchern." },
    { ui: "en", aids: "Reading aids", book: "This book", shared: "Changes also apply to other books", reader: "Reader: Emma", only: "Reading settings apply only to Emma, in every book. View, the original page, reading together, the parent gate, the text recognition trial and the app language are shared by all readers." },
  ];
  for (const { ui, aids, book, shared } of languages) {
    await setUiLanguage(page, ui);
    await entry(page).click();
    await expect(page.locator("#editEntry").getByRole("group", { name: book })).toBeVisible();
    await aidsAction(page, aids).click();
    await expect(scope(page)).toContainText(shared);
    await expect(page.locator("#setup-aids > summary")).toHaveText(aids);
    await page.locator("#setClose").click();
  }
  await openAids(page, "Reading aids");
  await showReaders(page);
  await page.locator("#profileName").fill("Emma");
  await page.locator("#profileAdd").click();
  await page.locator("#setClose").click();
  for (const { ui, aids, reader, only } of languages) {
    await setUiLanguage(page, ui);
    await openAids(page, aids);
    await expect(scope(page)).toContainText(reader);
    await expect(scope(page)).toContainText(only);
    await page.locator("#setClose").click();
  }
});

test("With two readers, the note says which settings all readers share, and a shared setting changed for one reader shows for the other", async ({ page }) => {
  await openAids(page, "Læsehjælp");
  await showReaders(page);
  for (const name of ["Liam", "Emma"]) {
    await page.locator("#profileName").fill(name);
    await page.locator("#profileAdd").click();
  }
  await expect(scope(page)).toContainText("Læser: Emma");
  await expect(scope(page)).toContainText("Alt andet gælder kun for Emma, i alle bøger.");
  await expect(scope(page)).toContainText("Visning, originalsiden, læs sammen, forældresikring, forsøget med ny tekstgenkendelse og appens sprog er fælles for alle læsere.");

  // View is not a reading setting of Emma's: Liam gets it too.
  const appearance = page.locator("#setup-appearance");
  if (!await appearance.evaluate(el => (el as HTMLDetailsElement).open)) await appearance.locator(":scope > summary").click();
  await page.locator('#viewSet button[data-v="tekst"]').click();
  await page.locator("#profileSel").selectOption({ label: "Liam" });
  await expect(scope(page)).toContainText("Læser: Liam");
  await expect(page.locator('#viewSet button[data-v="tekst"]')).toHaveClass(/\bon\b/);
});
