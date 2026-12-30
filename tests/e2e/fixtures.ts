import { test as base, expect, type Page } from "@playwright/test";
import { CoverageReport } from "monocart-coverage-reports";
import { e2eCoverage } from "./coverage-options";
import { appSource } from "./coverage-sources";

/**
 * Playwright `test` with automatic coverage collection (only with COVERAGE=1):
 * Chromium reports which application code ran in the browser.
 *
 * Reloading discards coverage counts from the previous page, so they are saved before each
 * `goto`/`reload`.
 */
export const test = base.extend<{ autoCoverage: void; camera: boolean; cameraSupport: void; outdated: boolean; outdatedCheck: void; recognition: "older" | "standard"; recognitionChoice: void }>({
  /**
   * Which text recognition reads new pages. Most tests put a stand-in in the place of the older one
   * (tesseract.min.js) and are about what happens around it, so they start with that one chosen.
   * `test.use({ recognition: "standard" })` leaves the app as families get it: for tests with real photos.
   */
  recognition: ["older", { option: true }],
  recognitionChoice: [async ({ context, recognition }, use) => {
    if (recognition === "older") await context.addInitScript(() => {
      try { if (localStorage.getItem("laesehjaelper-ppocr") === null) localStorage.setItem("laesehjaelper-ppocr", "aus"); } catch { /* A page without storage. */ }
    });
    await use();
  }, { auto: true }],
  /**
   * Whether the notice that a book was changed in another tab may come up (#285). With one tab it never may: a
   * test that shows it there has found an adult being told off for their own change. The tag "@outdated" allows it for
   * one test, `test.use({ outdated: true })` for those tests of a file that open a second tab.
   */
  outdated: [false, { option: true }],
  outdatedCheck: [async ({ page, outdated }, use, info) => {
    const mark = "The notice about another tab came up", seen: string[] = [];
    let tabs = 1; page.context().on("page", () => { tabs++; });
    if (!info.tags.includes("@outdated")) {
      page.on("console", m => { if (m.text() === mark) seen.push(page.url()); });
      await page.addInitScript(mark => document.addEventListener("DOMContentLoaded", () => {
        const notice = document.getElementById("outdated");
        if (notice) new MutationObserver(() => { if (!notice.hidden) console.debug(mark); }).observe(notice, { attributeFilter: ["hidden"] });
      }), mark);
    }
    await use();
    if (!outdated || tabs === 1) expect(seen, mark).toEqual([]);
  }, { auto: true }],
  /**
   * Whether file inputs support `capture`, as on phones and tablets (#270). The tests run in desktop
   * Chromium, which ignores it; by default they act as the main device, a tablet with a camera.
   * `test.use({ camera: false })` checks a laptop.
   */
  camera: [true, { option: true }],
  cameraSupport: [async ({ page, camera }, use) => {
    if (camera) await page.addInitScript(() => {
      if (!("capture" in HTMLInputElement.prototype)) Object.defineProperty(HTMLInputElement.prototype, "capture", {
        configurable: true,
        get(this: HTMLInputElement) { return this.getAttribute("capture") ?? ""; },
        set(this: HTMLInputElement, v: string) { this.setAttribute("capture", v); },
      });
    });
    await use();
  }, { auto: true }],
  autoCoverage: [async ({ page }, use) => {
    if (!process.env.COVERAGE) { await use(); return; }
    // Straight from V8. `page.coverage` also fetches the source of the whole app each time a page loads, which
    // slows every test down; the sources are read from dist/ instead (coverage-sources.ts). The debugger stays
    // on as there: without it V8 forgets the counts of a page that was left other than by `goto` or `reload`.
    const report = new CoverageReport(e2eCoverage), v8 = await page.context().newCDPSession(page);
    await v8.send("Debugger.enable");
    await v8.send("Debugger.setSkipAllPauses", { skip: true });
    await v8.send("Profiler.enable");
    await v8.send("Profiler.startPreciseCoverage", { callCount: true, detailed: true });
    const save = async () => {
      const { result } = await v8.send("Profiler.takePreciseCoverage");   // Counts from zero again afterwards.
      for (const script of result) {
        const source = appSource(script.url);
        if (source !== undefined) await report.add([{ ...script, source }]);   // One by one, so matching scripts are merged.
      }
    };
    for (const m of ["goto", "reload"] as const) {
      const orig = page[m].bind(page) as (...a: unknown[]) => ReturnType<Page[typeof m]>;
      (page as unknown as Record<string, unknown>)[m] = async (...args: unknown[]) => { await save(); return orig(...args); };
    }
    await use();
    await save();
  }, { auto: true }],
});
export { expect };
