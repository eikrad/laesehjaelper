/**
 * Checking a book page by page (#208): the state of each page, as the workshop's page list shows it.
 */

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

/** Where every new recognition of a page starts: its text will be another one, so nobody has checked it yet. */
export const RESTARTED = { status: "wait", progress: 0, checked: undefined } as const;
