import { readFileSync } from "node:fs";
import { expect, test } from "./fixtures";
import { pageAction, addPhotos, bookAction, checkText, fixture, fresh, goShelf, openRecognisedBook, openWorkshop, readBook, storedPages, toggleReadingSetup, waitForText, leaveCheck, leaveNewPages } from "./helpers";

test.beforeEach(async ({ page }) => { await fresh(page); });

test("Photo → crop → text recognition → book page", async ({ page }) => {
  await addPhotos(page, ["side-da.jpg"]);
  await leaveNewPages(page);
  await waitForText(page);
  const text = await page.locator("#text").inputValue();
  expect(text).toContain("Pindsvinet");
  expect(text).toContain("haven");
  expect(text).toContain("mus");
  await expect(page.locator("#reader")).toHaveClass(/pagemode/);
  // Show the original for comparison, then switch back.
  await page.click("#compareBtn");
  await expect(page.locator("#reader .origfull")).toBeVisible();
  await page.click("#compareBtn");
  await expect(page.locator("#reader")).toHaveClass(/pagemode/);
  // The original-photo toggle is available and effective only in text-only view.
  await toggleReadingSetup(page);
  await expect(page.locator("#origToggle")).toBeHidden();
  await page.click("#viewSet button[data-v=tekst]");
  await expect(page.locator("#reader")).not.toHaveClass(/pagemode/);
  await expect(page.locator("#orig")).toBeVisible();
  await page.click("#origToggle button[data-v=aus]");
  await expect(page.locator("#orig")).toBeHidden();
  await page.click("#origToggle button[data-v=an]");
  await expect(page.locator("#orig")).toBeVisible();
});

test("A picture-only page gets no text, so reading shows the picture instead of symbols from it", async ({ page }) => {
  await page.click('#langStart button[data-v="en"]');
  await addPhotos(page, ["side-eng-uden-tekst.jpg"]);
  await leaveNewPages(page);
  // Recognition finds only shapes in the meadow; none of it is kept as text.
  await expect.poll(async () => (await storedPages(page))[0]?.status, { timeout: 200_000 }).toBe("done");
  expect((await storedPages(page))[0].text).toBe("");
  await readBook(page);
  await expect(page.locator("#reader .pageview > img")).toBeVisible();
  await expect(page.locator("#reader")).toHaveText("");
  await expect(page.locator("#readBtn")).toBeDisabled();
});

test("Recognizes text over an illustration while excluding the page number", async ({ page }) => {
  await addPhotos(page, ["side-illustration.jpg"]);
  await leaveNewPages(page);
  await waitForText(page);
  const text = await page.locator("#text").inputValue();
  expect(text).toContain("Søren går en tur");
  expect(text).toContain("bedste ven");
  expect(text).not.toMatch(/\b12\b/);
});

test("Fills in the illustration under text on a picture, without a patch or a panel", async ({ page }) => {
  await addPhotos(page, ["side-eng.jpg"]);
  await leaveNewPages(page);
  await waitForText(page);
  expect(await page.locator("#text").inputValue()).toContain("Engen er fuld af blomster");
  const box = page.locator("#reader .pageview .tbox").first();
  await expect(box).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(box).not.toHaveCSS("text-shadow", "none");   // A soft halo keeps the new text readable.
  // Where the old text was, the cleaned page should show the meadow, as on the same page without text.
  const plain = `data:image/jpeg;base64,${readFileSync(fixture("side-eng-uden-tekst.jpg")).toString("base64")}`;
  const diff = await page.evaluate(async plain => {
    const load = (src: string) => new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
    const clean = await load(document.querySelector<HTMLImageElement>("#reader .pageview img")!.src), ref = await load(plain);
    const W = clean.naturalWidth, H = clean.naturalHeight;
    const pixels = (img: HTMLImageElement) => {
      const c = document.createElement("canvas"); c.width = W; c.height = H;
      const x = c.getContext("2d")!; x.drawImage(img, 0, 0, W, H);
      return x.getImageData(0, 0, W, H).data;
    };
    const a = pixels(clean), b = pixels(ref), el = document.querySelector<HTMLElement>("#reader .pageview .tbox")!;
    const pc = (v: string) => parseFloat(v) / 100;
    const x0 = Math.round(pc(el.style.left) * W), y0 = Math.round(pc(el.style.top) * H);
    const x1 = x0 + Math.round(pc(el.style.width) * W), y1 = y0 + Math.round(pc(el.style.height) * H);
    let s = 0, n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * W + x) * 4;
      s += (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])) / 3; n++;
    }
    return s / n;
  }, plain);
  expect(diff).toBeLessThan(15);   // Painting it over with one colour gave 35.
});

test("Keeps the first word of lines that start right beside an illustration", async ({ page }) => {
  await addPhotos(page, ["side-bjorn.jpg"]);
  await leaveNewPages(page);
  await waitForText(page);
  const text = await page.locator("#text").inputValue();
  expect(text).toContain("Bjørne-far synger en sang");
  expect(text).toContain("Så falder lille bjørn i søvn.");
});

test("Bookshelf: save, reload, reorder and delete", async ({ page }) => {
  await addPhotos(page, ["side-da.jpg", "side-illustration.jpg"]);
  await leaveNewPages(page);
  await page.fill("#bookTitle", "Min testbog");
  await waitForText(page);
  await page.click("#next");
  await waitForText(page);
  await goShelf(page);
  await expect(page.locator(".book b")).toHaveText("Min testbog");
  await expect(page.locator(".book")).toContainText("2 sider");

  await page.reload();
  await page.click(".book");
  await waitForText(page);
  await expect(page.locator("#readingTitle")).toHaveText("Min testbog");
  await expect(page.locator("#count")).toHaveText("2 / 2");   // Resume where reading stopped.

  await openWorkshop(page);
  await pageAction(page, "pageEarlierBtn", 1);   // Move page 2 to the left.
  await expect(page.locator("#count")).toHaveText("1 / 2");
  await expect(page.locator("#text")).toHaveValue(/Søren går en tur/);
  await pageAction(page, "deletePageBtn", 0);               // Delete the page.
  await expect(page.locator("#count")).toHaveText("1 / 1");
  await bookAction(page, "delBookBtn");
  await bookAction(page, "delBookBtn");                                              // Click twice to confirm.
  await expect(page.locator("#start")).toBeVisible();
  await expect(page.locator("#shelf")).toBeHidden();
  await expect(page.locator("#drop")).toContainText("Fotografér en side");
});

test("Saves text corrections", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg"]);
  await checkText(page);
  const t = await page.locator("#text").inputValue();
  await page.fill("#text", t.replace("Pindsvinet", "Pind·svi·net"));
  await leaveCheck(page);
  await expect(page.locator('.w[data-word="Pindsvinet"] .s')).toHaveCount(3);
  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.locator('.w[data-word="Pindsvinet"] .s')).toHaveCount(3);
  await checkText(page);
  await expect(page.locator("#text")).toHaveValue(/Pind·svi·net/);
});

test("Keeps headings larger and bold words bold", async ({ page }) => {
  await addPhotos(page, ["side-overskrift.jpg"]);
  await leaveNewPages(page);
  await waitForText(page);
  const text = await page.locator("#text").inputValue();
  expect(text).toContain("*meget*");
  expect(text).not.toMatch(/\*(Om|Ved|Bjørnens)\b/);
  await expect(page.locator('#reader .w.b[data-word="meget"]')).toHaveCount(1);
  await expect(page.locator("#reader .w.b")).toHaveCount(1);
  const size = (word: string) => page.locator(`#reader .tbox:has(.w[data-word="${word}"])`).evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  expect(await size("Bjørnens")).toBeGreaterThan((await size("morgenen")) * 1.3);
});

test("Moves, saves and resets text boxes on the book page", async ({ page }) => {
  await openRecognisedBook(page, ["side-da.jpg"]);
  await checkText(page);
  await pageAction(page, "moveBtn");
  await expect(page.locator("#reader")).toHaveClass(/moving/);
  const box = page.locator("#reader .tbox").first();
  const top0 = await box.evaluate(el => el.getBoundingClientRect().top - el.parentElement!.getBoundingClientRect().top);
  const r = (await box.boundingBox())!;
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  await page.mouse.down();
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2 + 60, { steps: 5 });
  await page.mouse.up();
  const top1 = await box.evaluate(el => el.getBoundingClientRect().top - el.parentElement!.getBoundingClientRect().top);
  expect(top1 - top0).toBeGreaterThan(40);
  // Tapping a word in move mode does not read it aloud; resize using the handle.
  const g = (await box.locator(".grip").boundingBox())!;
  const h0 = r.height;
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down();
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2 + 50, { steps: 5 });
  await page.mouse.up();
  expect((await box.boundingBox())!.height).toBeGreaterThan(h0 + 30);
  // The position survives reloading.
  await page.reload();
  await waitForText(page);
  const top2 = await page.locator("#reader .tbox").first().evaluate(el => el.getBoundingClientRect().top - el.parentElement!.getBoundingClientRect().top);
  expect(Math.abs(top2 - top1)).toBeLessThan(3);
  // Reset the position.
  await checkText(page);
  await pageAction(page, "resetPlaceBtn");
  const top3 = await page.locator("#reader .tbox").first().evaluate(el => el.getBoundingClientRect().top - el.parentElement!.getBoundingClientRect().top);
  expect(Math.abs(top3 - top0)).toBeLessThan(3);
});
