import { expect, test } from "./fixtures";
import { fixture, fresh, seedBooks, setUiLanguage } from "./helpers";

// The first visit (#259): the empty shelf is the introduction. It says what happens to a page,
// shows a self-made example and offers two ways to start: a sample or a photo of one's own page.

test.beforeEach(async ({ page }) => { await fresh(page); });

for (const [lang, outcome, privacy, sample, photo, tip] of [
  ["da", "Gør en side fra dit barns bog lettere at læse", "Fotos og bøger bliver på denne enhed.", "Prøv et eksempel", "Fotografér en side", /godt lys/],
  ["de", "Mach eine Seite aus dem Buch deines Kindes leichter lesbar", "Fotos und Bücher bleiben auf diesem Gerät.", "Beispiel ausprobieren", "Eine Seite fotografieren", /hell/],
  ["en", "Make a page from your child's book easier to read", "Photos and books stay on this device.", "Try a sample", "Photograph a page", /good light/],
] as const) test(`An empty shelf introduces the app in ${lang} with an example and two ways to start`, async ({ page }) => {
  await setUiLanguage(page, lang);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(outcome);
  await expect(page.locator("#startPrivacy")).toHaveText(privacy);
  // The example shows the page as it is read by default: the reader's font, no syllable colours.
  const example = page.locator("#startExample");
  await expect(example).toBeVisible();
  // Screen readers get the example as one described picture, not two bare captions.
  await expect(example).toHaveRole("img");
  await expect(example).toHaveAccessibleName(/.{20,}/);
  const reading = example.locator(".ex-read .ex-text");
  await expect(reading).not.toBeEmpty();
  expect(await reading.evaluate(el => getComputedStyle(el).fontFamily)).toMatch(/^"?Andika/);
  await expect(reading.locator(".s0, .s1")).toHaveCount(0);
  // Optional aids are described as choices.
  await expect(page.locator("#startExplain")).toContainText(/(farvede stavelser|farbige Silben|coloured syllables)/);
  await expect(page.getByRole("button", { name: sample, exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: photo, exact: true })).toBeVisible();
  // The only advice on taking a good photo sits where the photo is taken.
  await expect(page.getByRole("button", { name: photo, exact: true })).toHaveAccessibleDescription(tip);
});

test("Try a sample opens the sample reader in one action, and Back or Home return to the introduction", async ({ page }) => {
  await setUiLanguage(page, "en");
  await page.getByRole("button", { name: "Try a sample", exact: true }).click();
  await expect(page.locator("#app")).toBeVisible();
  await expect(page.locator("#reader")).toContainText("Det lille pindsvin");   // The book language stays Danish.
  await page.goBack();
  await expect(page.locator("#start")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Try a sample", exact: true }).click();
  await page.click("#homeBtn");
  await expect(page.locator("#startExample")).toBeVisible();
  await expect(page.locator(".book")).toHaveCount(0);   // Trying the sample leaves no book behind.
});

test("Photograph a page reaches the camera in one action, and cancelling keeps the introduction", async ({ page }) => {
  await setUiLanguage(page, "en");
  const photo = page.getByRole("button", { name: "Photograph a page", exact: true });
  // Cancelling the device's camera chooses nothing: the shelf stays as it was.
  const [picker] = await Promise.all([page.waitForEvent("filechooser"), photo.click()]);
  // Android Chrome only offers the camera for an image input that asks for it (#270).
  expect(await picker.element().getAttribute("capture")).toBe("environment");
  expect(await picker.element().getAttribute("accept")).toBe("image/*");
  expect(picker.isMultiple()).toBe(false);
  await expect(page.locator("#startExample")).toBeVisible();
  // Cancelling the chosen photo returns to the introduction without an empty book.
  const [again] = await Promise.all([page.waitForEvent("filechooser"), photo.click()]);
  await again.setFiles(fixture("foto-bord.jpg"));
  await expect(page.locator("#crop")).toBeVisible();
  await page.click("#cropCancel");
  await expect(page.locator("#start")).toBeVisible();
  await expect(page.locator("#startExample")).toBeVisible();
  await expect(page.locator(".book")).toHaveCount(0);
});

for (const [lang, saved] of [["da", "Vælg gemte fotos"], ["de", "Gespeicherte Fotos wählen"], ["en", "Choose saved photos"]] as const) {
  test(`Saved photos can still be chosen several at once from the start in ${lang}`, async ({ page }) => {
    await setUiLanguage(page, lang);
    const choose = page.getByRole("button", { name: saved, exact: true });
    const [picker] = await Promise.all([page.waitForEvent("filechooser"), choose.click()]);
    expect(picker.isMultiple()).toBe(true);
    expect(await picker.element().getAttribute("accept")).toBe("image/*");
    expect(await picker.element().getAttribute("capture")).toBeNull();
    await picker.setFiles([fixture("foto-bord.jpg"), fixture("side-illustration.jpg")]);
    await expect(page.locator("#cropMsg")).toContainText(/1\D+2/);
  });
}

test("A photo taken with the camera goes through cropping into a new book", async ({ page }) => {
  await setUiLanguage(page, "en");
  const [camera] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Photograph a page", exact: true }).click()]);
  await camera.setFiles(fixture("side-da.jpg"));
  await expect(page.locator("#crop")).toBeVisible();
  await expect(page.locator("#cropMsg")).not.toContainText("…", { timeout: 120_000 });
  await page.click("#cropWhole");
  await expect(page.locator(".thumb")).toHaveCount(1);
});

test("A shelf with books offers the camera for a new book and saved photos next to it", async ({ page }) => {
  await setUiLanguage(page, "en");
  await seedBooks(page, [{ id: "kept", title: "Kept book", texts: ["A self-made page."] }]);
  const [camera] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "New book", exact: true }).click()]);
  expect(await camera.element().getAttribute("capture")).toBe("environment");
  await camera.setFiles([]);
  const [saved] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Choose saved photos", exact: true }).click()]);
  expect(saved.isMultiple()).toBe(true);
});

test("App language and e-book import sit in a quieter, labelled place below the two choices", async ({ page }) => {
  await setUiLanguage(page, "en");
  const more = page.getByRole("region", { name: "Other options" });
  await expect(more.getByRole("group", { name: "App language" })).toBeVisible();
  await expect(page.locator("header.top #uiLang")).toHaveCount(0);
  const actions = (await page.locator(".start-actions").boundingBox())!, options = (await more.boundingBox())!;
  expect(options.y, "the options come after the two choices").toBeGreaterThan(actions.y + actions.height);
  const [picker] = await Promise.all([page.waitForEvent("filechooser"), more.getByRole("button", { name: "Open a Læsehjælper e-book (EPUB)" }).click()]);
  expect(picker.isMultiple()).toBe(false);
  await more.getByRole("button", { name: "DE" }).click();
  await expect(page.getByRole("region", { name: "Weitere Möglichkeiten" })).toBeVisible();
});

test("A returning family sees its covers first, keeps its settings and continues where it stopped", async ({ page }) => {
  await setUiLanguage(page, "en");
  await seedBooks(page, [{ id: "ours", title: "Our book", texts: ["The first page.", "The second page.", "The last page."], lastPage: 1 }]);
  // Covers lead; the introduction waits behind "How does it work?".
  await expect(page.locator(".book")).toContainText("Continue on page 2 of 3");
  const cover = (await page.locator(".book").boundingBox())!, actions = (await page.locator(".start-actions").boundingBox())!;
  expect(cover.y + cover.height).toBeLessThanOrEqual(actions.y);
  await expect(page.locator("#startExample")).toBeHidden();
  await expect(page.getByRole("button", { name: "Try a sample", exact: true })).toBeVisible();
  const help = page.getByRole("button", { name: "How does it work?" });
  await expect(help).toHaveAttribute("aria-expanded", "false");
  await help.click();
  await expect(help).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#startExample")).toBeVisible();
  await expect(page.locator("#startExplain")).toBeVisible();
  await help.click();
  await expect(page.locator("#startExample")).toBeHidden();
  // The saved app language and reading position survive; the book opens where reading stopped.
  await page.locator(".book").click();
  await expect(page.locator("#count")).toHaveText("2 / 3");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

test("A direct book link opens its page, not the introduction", async ({ page }) => {
  await seedBooks(page, [{ id: "linked", title: "Linked book", texts: ["One.", "Two.", "Three."] }]);
  await page.goto("/#read/linked/linked-2");
  await expect(page.locator("#app")).toBeVisible();
  await expect(page.locator("#count")).toHaveText("3 / 3");
  await expect(page.locator("#start")).toBeHidden();
});
