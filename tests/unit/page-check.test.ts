import { describe, expect, it } from "vitest";
import { allChecked, createTapGuard, nextToCheck, nextUnchecked, pageState, restarted, uncheckedCount } from "../../src/page-check";

describe("The state of a page while an adult prepares a book", () => {
  it("Follows recognition: waiting, recognising, ready or failed", () => {
    expect((["wait", "ocr", "done", "error"] as const).map(status => pageState({ status })))
      .toEqual(["waiting", "recognising", "ready", "failed"]);
  });
  it("Counts a page as checked only while its text is recognised", () => {
    expect((["wait", "ocr", "done", "error"] as const).map(status => pageState({ status, checked: true })))
      .toEqual(["waiting", "recognising", "checked", "failed"]);
  });
  it("Reads a page from an older book, or one with an unusable mark, as ready", () => {
    expect(pageState({ status: "done", checked: undefined })).toBe("ready");
    expect(pageState({ status: "done", checked: "true" as unknown as boolean })).toBe("ready");
  });
});

describe("Recognising a page again", () => {
  it("Takes its check back, and tells its new text from the earlier one", () => {
    const page = { status: "done", progress: 1, checked: true, recognition: "first" };
    expect({ ...page, ...restarted("second") }).toEqual({ status: "wait", progress: 0, checked: undefined, recognition: "second" });
  });
});

describe("Going through a book page by page", () => {
  const checked = { status: "done", checked: true } as const, ready = { status: "done" } as const, waiting = { status: "wait" } as const, failed = { status: "error" } as const;
  /** The pages visited when every page is confirmed or skipped, from `start` until the overview. */
  const visits = (pages: readonly unknown[], start: number) => {
    const seen = [start];
    for (let at = nextToCheck(pages, start); at !== null && seen.length < 20; at = nextToCheck(pages, at)) seen.push(at);
    return seen;
  };
  it("Visits the pages in book order, whatever their state, and then stops", () => {
    expect(visits([ready, checked, waiting, failed, ready], 0)).toEqual([0, 1, 2, 3, 4]);
  });
  it("Skips two pages in a row without coming back to them", () => {
    expect(visits([waiting, waiting], 0)).toEqual([0, 1]);
  });
  it("Starts in the middle without returning to earlier pages", () => {
    expect(visits([ready, ready, ready], 1)).toEqual([1, 2]);
  });
  it("Has nowhere to go from the only page, or in a book without pages", () => {
    expect(nextToCheck([ready], 0)).toBeNull();
    expect(nextToCheck([], 0)).toBeNull();
  });
  it("Calls a book checked only when every page is, wherever checking ended", () => {
    expect(allChecked([checked, checked])).toBe(true);
    expect(allChecked([ready, checked])).toBe(false);
    expect(allChecked([checked, waiting])).toBe(false);
    expect(allChecked([checked, { status: "ocr", checked: true }])).toBe(false);
    expect(allChecked([])).toBe(false);
  });
});

describe("Being led to the pages that are not checked yet", () => {
  const checked = { status: "done", checked: true } as const, ready = { status: "done" } as const, waiting = { status: "wait" } as const, failed = { status: "error" } as const;
  it("Counts every page nobody has checked, whatever recognition made of it", () => {
    expect(uncheckedCount([ready, checked, waiting, failed])).toBe(3);
    expect(uncheckedCount([checked])).toBe(0);
    expect(uncheckedCount([])).toBe(0);
  });
  it("Starts at the first page not checked", () => {
    expect(nextUnchecked([checked, waiting, ready], -1)).toBe(1);
  });
  it("Passes checked pages over and never leads back", () => {
    const pages = [ready, waiting, checked, ready];
    expect(nextUnchecked(pages, 1)).toBe(3);
    expect(nextUnchecked(pages, 3)).toBeNull();
  });
  it("Leads only through the chosen pages, in the order they have in the book now", () => {
    const first = { ...ready }, second = { ...ready }, old = { ...ready }, added = new Set([first, second]);
    expect(nextUnchecked([old, second, old, first, old], -1, added)).toBe(1);
    expect(nextUnchecked([old, second, old, first, old], 1, added)).toBe(3);
    expect(nextUnchecked([old, second, old, first, old], 3, added)).toBeNull();
  });
});

describe("A tap counts only for what the adult has seen", () => {
  const first = { name: "first" }, second = { name: "second" };
  function guard() {
    const clock = { now: 0 };
    const taps = createTapGuard<{ name: string }>(() => clock.now);
    return { taps, wait: (ms: number) => { clock.now += ms; } };
  }
  it("Accepts a press and release on the page and action on screen", () => {
    const { taps, wait } = guard();
    taps.show(first, 1, "confirm"); wait(600);
    taps.press();
    expect(taps.accepts(first, 1, "confirm")).toBe(true);
  });
  it("Refuses a press on another page, another version of the text or another action than at release", () => {
    for (const [page, version, action] of [[second, 1, "skip"], [first, 2, "skip"], [first, 1, "confirm"]] as const) {
      const { taps, wait } = guard();
      taps.show(first, 1, "skip"); wait(600); taps.press();
      taps.show(page, version, action); wait(600);
      expect(taps.accepts(page, version, action), `${page.name} ${version} ${action}`).toBe(false);
      expect(taps.accepts(page, version, action), "the next tap counts").toBe(true);
    }
  });
  it("Refuses taps right after something new appears, as the second of two quick taps", () => {
    const { taps, wait } = guard();
    taps.show(first, 1, "confirm"); wait(600); taps.press();
    expect(taps.accepts(first, 1, "confirm")).toBe(true);
    taps.show(second, 1, "confirm"); wait(150); taps.press(); wait(500);
    expect(taps.accepts(second, 1, "confirm"), "pressed too early, however late the release").toBe(false);
    taps.press();
    expect(taps.accepts(second, 1, "confirm")).toBe(true);
  });
  it("Drawing the same page again does not start the wait anew", () => {
    const { taps, wait } = guard();
    taps.show(first, 1, "confirm"); wait(400); taps.show(first, 1, "confirm"); wait(200); taps.press();
    taps.show(first, 1, "confirm");
    expect(taps.accepts(first, 1, "confirm")).toBe(true);
  });
  it("The adult's own correction is not something new, also when it arrives during the tap", () => {
    const { taps, wait } = guard();
    taps.show(first, 1, "confirm"); wait(600); taps.press();
    taps.edited(first, 2);
    expect(taps.accepts(first, 2, "confirm")).toBe(true);
  });
  it("Accepts an activation without a press, as from a screen reader, once the page has been there a moment", () => {
    const { taps, wait } = guard();
    taps.show(first, 1, "confirm"); wait(100);
    expect(taps.accepts(first, 1, "confirm")).toBe(false);
    wait(500);
    expect(taps.accepts(first, 1, "confirm")).toBe(true);
  });
  it("Forgets a press that was given up, and what was shown before leaving the check view", () => {
    const { taps, wait } = guard();
    taps.show(first, 1, "confirm"); taps.press(); taps.release(); wait(600);
    expect(taps.accepts(first, 1, "confirm")).toBe(true);
    taps.hide();
    expect(taps.accepts(first, 1, "confirm")).toBe(false);
    taps.show(first, 1, "confirm"); taps.press();
    expect(taps.accepts(first, 1, "confirm")).toBe(false);
  });
  it("Knows the second of two quick taps after the first one closed the check view", () => {
    const { taps, wait } = guard();
    taps.show(first, 1, "confirm"); wait(600);
    expect(taps.repeats(), "nothing accepted yet").toBe(false);
    taps.press(); taps.accepts(first, 1, "confirm");
    taps.show(second, 1, "confirm"); wait(150);
    expect(taps.repeats(), "the next page refuses it by itself").toBe(false);
    wait(500); taps.press(); taps.accepts(second, 1, "confirm"); taps.hide();
    wait(150);
    expect(taps.repeats()).toBe(true);
    wait(400);
    expect(taps.repeats()).toBe(false);
  });
});
