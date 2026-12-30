/** Zero-based page to open when continuing a stored book. */
export function resumePage(lastPage: number | undefined, pageCount: number): number {
  return Math.max(0, Math.min(lastPage ?? 0, pageCount - 1));
}

/**
 * Where in the book the page it opens on lies, for the bar on its cover (#211): 0 on the first page, 1 on the last.
 * It does not say what was read. Null without a page to turn: a bar that never moves would say something wrong.
 */
export function bookPosition(lastPage: number | undefined, pageCount: number): number | null {
  return pageCount > 1 ? resumePage(lastPage, pageCount) / (pageCount - 1) : null;
}
