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
 * The language of a saved book: photos added to it are read in it, Book settings shows it and the
 * e-book export declares it. It is stored on the book, set by its first accepted photo and changed in
 * Book settings. Books stored before they had one take the language of their first page.
 */
export function bookLanguage(book: { lang?: string } | null | undefined, pages: readonly { lang: string }[], fallback: string): string {
  return book?.lang || pages[0]?.lang || fallback;
}
