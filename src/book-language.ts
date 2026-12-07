import type { Language } from "./languages";

/**
 * The language of a new book, shown beside its first photo before recognition (#266). It starts as
 * the language chosen for new books (#212) and can be changed until a photo is accepted; a skipped
 * photo leaves it open for the next one. The first accepted photo settles it for the whole batch.
 */
export function firstPhotoLanguage(start: Language) {
  let language = start, asking = true;
  return {
    get language() { return language; },
    /** Whether the crop screen still offers the choice: no photo of the new book has been accepted. */
    get asking() { return asking; },
    choose(next: Language) { if (asking) language = next; },
    /** The language of an accepted photo; settles the choice. */
    accept(): Language { asking = false; return language; },
  };
}
export type FirstPhotoLanguage = ReturnType<typeof firstPhotoLanguage>;

/**
 * Photos added to a saved book are read in the book's language, not in the language chosen for new
 * books: the language of its first page, as for the e-book export.
 */
export function bookLanguage(pages: readonly { lang: string }[], fallback: string): string {
  return pages[0]?.lang || fallback;
}
