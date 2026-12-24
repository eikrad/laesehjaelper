/**
 * Checking a book page by page (#208): the state of each page, as the workshop's page list shows it.
 */

import { turn } from "./pageturn";

/** What the page list says about a page. */
export type PageState = "waiting" | "recognising" | "ready" | "checked" | "failed";

interface CheckedPage {
  status: "wait" | "ocr" | "done" | "error";
  /** An adult has compared the text with the photo; missing in older books, whose pages are ready. */
  checked?: boolean;
}

/** The state follows recognition; only a recognised page can be checked. */
export function pageState(page: CheckedPage): PageState {
  switch (page.status) {
    case "wait": return "waiting";
    case "ocr": return "recognising";
    case "error": return "failed";
    case "done": return page.checked === true ? "checked" : "ready";
  }
}

/**
 * Where every new recognition of a page starts: its text will be another one, so nobody has checked it yet.
 * `recognition` names it, so that no check of the earlier text is taken over, not even one from another tab.
 */
export const restarted = (recognition: string) => ({ status: "wait", progress: 0, checked: undefined, recognition }) as const;

/**
 * The page after `at` when going through the book, or null after its last page. Strictly in book order,
 * checked pages included, so that two pages passed over in a row do not send the adult back and forth.
 */
export function nextToCheck(pages: readonly unknown[], at: number): number | null {
  return turn({ page: at, end: false }, "next", pages.length, false)?.page ?? null;
}

/** How many pages no adult has checked, among them those still without a text. */
export const uncheckedCount = (pages: readonly CheckedPage[]) => pages.filter(page => pageState(page) !== "checked").length;

/**
 * Where an adult is led from `at` (-1: from the start) when only what is left is to be checked (#209): the
 * next page not checked yet, or null. Only forwards, like nextToCheck, so that a page passed over does not
 * come back at once. With `only`, just those pages count, such as newly photographed ones.
 */
export function nextUnchecked<P extends CheckedPage>(pages: readonly P[], at: number, only?: ReadonlySet<P>): number | null {
  const next = pages.findIndex((page, i) => i > at && pageState(page) !== "checked" && (!only || only.has(page)));
  return next < 0 ? null : next;
}

/** Whether an adult has checked every page; reaching the last page alone does not say so. */
export const allChecked = (pages: readonly CheckedPage[]) => pages.length > 0 && pages.every(page => pageState(page) === "checked");

/** How long a page must have been on screen before a tap on its buttons counts, in milliseconds. */
const SETTLE_MS = 500;

/**
 * Lets a tap count only for the page, the text and the action that were on screen when the finger went
 * down. Recognition can finish while a finger rests on "Skip", and the next page's button stands where
 * the last one was, so a late or second tap would otherwise check a page nobody has looked at.
 */
export function createTapGuard<P>(now: () => number) {
  interface Shown { page: P; version: number; action: string; since: number }
  let shown: Shown | null = null, pressed: { on: Shown | null; settled: boolean } | null = null, acceptedAt = -Infinity;
  const settled = () => !!shown && now() - shown.since >= SETTLE_MS;
  return {
    /** The page, the version of its text and the action now on screen; drawing the same again changes nothing. */
    show(page: P, version: number, action: string) {
      if (shown && shown.page === page && shown.version === version && shown.action === action) return;
      shown = { page, version, action, since: now() };
    },
    /** The adult changed the text themselves, so they have seen it. */
    edited(page: P, version: number) { if (shown?.page === page) shown.version = version; },
    press() { pressed = { on: shown, settled: settled() }; },
    release() { pressed = null; },
    hide() { shown = pressed = null; },
    /** Whether an activation counts. Without a press, as from a screen reader, what is shown must have settled. */
    accepts(page: P, version: number, action: string): boolean {
      const press = pressed ?? { on: shown, settled: settled() };
      pressed = null;
      const accepted = press.settled && press.on === shown && shown?.page === page && shown.version === version && shown.action === action;
      if (accepted) acceptedAt = now();
      return accepted;
    },
    /** Whether an accepted tap has only just closed the check view, so that a second one was still meant for its buttons. */
    repeats: () => !shown && now() - acceptedAt < SETTLE_MS,
  };
}
