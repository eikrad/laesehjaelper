import { test as base, expect, type Page } from "@playwright/test";
import { CoverageReport } from "monocart-coverage-reports";
import { e2eCoverage } from "./coverage-options";

/**
 * Playwright `test` with automatic coverage collection (only with COVERAGE=1):
 * Chromium reports which application code ran in the browser.
 *
 * Reloading discards coverage counts from the previous page. Before each
 * `goto`/`reload`, save the current counts and restart coverage collection.
 */
export const test = base.extend<{ autoCoverage: void; camera: boolean; cameraSupport: void; outdated: boolean; outdatedCheck: void }>({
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
    const report = new CoverageReport(e2eCoverage);
    const start = () => page.coverage.startJSCoverage({ resetOnNavigation: false });
    const save = async () => {
      const data = await page.coverage.stopJSCoverage();
      for (const entry of data) await report.add([entry]);   // Add entries individually so matching scripts are merged.
    };
    for (const m of ["goto", "reload"] as const) {
      const orig = page[m].bind(page) as (...a: unknown[]) => ReturnType<Page[typeof m]>;
      (page as unknown as Record<string, unknown>)[m] = async (...args: unknown[]) => { await save(); await start(); return orig(...args); };
    }
    await start();
    await use();
    await save();
  }, { auto: true }],
});
export { expect };
