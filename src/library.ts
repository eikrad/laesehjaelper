// The library: books and pages kept on this device, and what has not reached device storage yet.
//
// Every write for a book is one transaction that also carries the book's unsaved pages and, if it
// is unsaved, its book record. So a later successful save of a book saves what failed before, and a
// book record is never stored without the pages it lists. Writes for one book run one after
// another, in the order they were asked for. Deletion wins: a deleted page or book is never written
// again, not even by a save that was already waiting.
//
// Another tab may have the same book open. A page is stored with the revision it was made from, so that
// storage can keep a check that tab has put on the same text (`DB.saveBook`). What recognition does to a page,
// starting again (`restart`) or ending (`saveResult`), is stored only on that revision: a page changed or
// deleted elsewhere wins. An adult's own change is stored in any case.
//
// Where a book was left and that a page was checked are no content: they are put on the stored records as
// they are now (`keepPlace`), so they never bring back what another tab has changed or deleted since.
//
// A page whose latest write failed is an unsaved page (GLOSSARY.md). It stays in memory for the
// session, attached to its book, until a later write of that book succeeds or it is deleted.

import type { PageChange, PageOutcome } from "./db";

/** "superseded": the page is newer or deleted on the device, so what recognition did to it was not stored. */
export type SaveResult = "saved" | "unsaved" | "skipped" | "superseded";

/** Where a book was left, and when. */
export interface Place { pageId: string; updated: number }

/** Device storage, as the library uses it. */
export interface LibraryStore<P, B, R> {
  /** Store the page records and, if given, the book record, all in one transaction. Returns what became of each page. */
  write(book: B | null, pages: readonly PageChange<R>[]): Promise<PageOutcome<R>[]>;
  /**
   * Put the place on the stored book and, if given, the check on a stored page this tab knows the latest
   * version of. Returns the newer record that kept the page from being checked, or null if it was deleted.
   */
  keepPlace(bookId: string, place: Place, checked?: P): Promise<R | null | undefined>;
  /** Delete page records and, if given, the book record. */
  remove(pageIds: readonly string[], bookId?: string): Promise<void>;
}

export interface LibraryDeps<P, B, R> {
  store: LibraryStore<P, B, R>;
  /** The record to store for a page; null when the page changed meanwhile and a newer save follows. */
  encode(pg: P, bookId: string): Promise<R | null>;
  /** A page's record is stored now, as given: perhaps with a check from another tab. */
  saved(pg: P, rec: R): void;
  /** What recognition did to a page was not stored: here is the newer page, or null if it was deleted. */
  superseded(pg: P, newer: R | null): void;
  /** A write or deletion failed. */
  failed(error: unknown): void;
  /** The unsaved state of a book changed. */
  changed(bookId: string): void;
}

export interface Unsaved<P, B> {
  /** The latest book record that failed to save, or null when the stored one is current. */
  book: B | null;
  /** Unsaved pages, in the order they first failed. */
  pages: P[];
}

export interface Library<P, B, R> {
  /** Save an adult's change to a page of its book (`bookId`). */
  save(pg: P): Promise<SaveResult>;
  /** Save a page with its recognition result, unless the stored page is a newer one. */
  saveResult(pg: P): Promise<SaveResult>;
  /**
   * Save what a page becomes when its recognition starts again, after everything still unsaved of the book. The
   * page itself changes only once that is stored, and only while `current` says nothing else has changed it.
   */
  restart(pg: P, change: Partial<P>, current: () => boolean): Promise<SaveResult>;
  /** Save the book record as it is now, together with the given pages. */
  saveBook(book: B, pages?: readonly P[]): Promise<SaveResult>;
  /**
   * Save where a book was left and, if given, that a page was checked, after everything still unsaved of the
   * book. The page counts as checked once that is stored, and only while `current` says it is what the adult
   * saw. Rejects when nothing could be stored: a later save then stores the place, but never the check.
   */
  keepPlace(bookId: string, place: Place, check?: { pg: P; current(): boolean }): Promise<R | null | undefined>;
  /** Try once more to save a book's unsaved pages and record. */
  retry(bookId: string): Promise<SaveResult>;
  remove(pg: P): Promise<void>;
  removeBook(book: B, pages: readonly P[]): Promise<void>;
  isRemoved(pg: P): boolean;
  isUnsaved(pg: P): boolean;
  /** What of a book has not been saved, or undefined when everything is saved. */
  unsaved(bookId: string): Unsaved<P, B> | undefined;
  unsavedBookIds(): string[];
  hasUnsaved(): boolean;
}

interface PageLike { id?: string; bookId?: string | null; checked?: boolean; revision?: string }
interface BookLike { id: string; pageIds: string[] }

export function createLibrary<P extends PageLike, B extends BookLike, R>(deps: LibraryDeps<P, B, R>): Library<P, B, R> {
  const unsaved = new Map<string, Unsaved<P, B>>();
  const removedPages = new Set<string>();
  const removedBooks = new Set<string>();
  const queues = new Map<string, Promise<unknown>>();
  /** Per book, the latest place that is not stored yet. */
  const places = new Map<string, Place>();
  /** Pages with an adult's change that is not stored yet. */
  const edited = new Set<P>();

  const isRemoved = (pg: P) => !!pg.id && removedPages.has(pg.id);

  /** Run after everything already asked for this book. */
  function queued<T>(bookId: string, job: () => Promise<T>): Promise<T> {
    const next = (queues.get(bookId) ?? Promise.resolve()).then(job);
    const tail = next.catch(() => {});
    queues.set(bookId, tail);
    tail.then(() => { if (queues.get(bookId) === tail) queues.delete(bookId); });
    return next;
  }

  function entry(bookId: string): Unsaved<P, B> {
    let e = unsaved.get(bookId);
    if (!e) unsaved.set(bookId, e = { book: null, pages: [] });
    return e;
  }

  /** Forget saved or deleted pages and, once a book record is stored, the unsaved older one. */
  function forget(bookId: string, pages: readonly P[], recordSaved: boolean): boolean {
    const e = unsaved.get(bookId);
    if (!e) return false;
    const before = e.pages.length + (e.book ? 1 : 0);
    e.pages = e.pages.filter(p => !pages.includes(p) && !isRemoved(p));
    if (recordSaved) e.book = null;
    if (!e.pages.length && !e.book) unsaved.delete(bookId);
    return before !== e.pages.length + (e.book ? 1 : 0);
  }

  async function write(bookId: string, book: B | null, asked: readonly P[]): Promise<SaveResult> {
    if (removedBooks.has(bookId)) return "skipped";
    const e = unsaved.get(bookId);
    // A newer book record replaces an unsaved older one.
    const record = book ?? e?.book ?? null;
    const pages = [...new Set([...asked, ...(e?.pages ?? [])])].filter(p => p.id && !isRemoved(p));
    const encoded: { pg: P; change: PageChange<R> }[] = [];
    for (const pg of pages) {
      // Taken off before the page is read: a change that comes later is marked again, for its own save.
      const base = pg.revision, ifCurrent = !edited.delete(pg), page = await deps.encode(pg, bookId);
      if (page !== null) encoded.push({ pg, change: { page, base, ifCurrent } });
      else if (!ifCurrent) edited.add(pg);
    }
    // Pages or the book may have been deleted while their records were being made.
    if (removedBooks.has(bookId)) return "skipped";
    const written = encoded.filter(({ pg }) => !isRemoved(pg));
    if (!record && !written.length) return "skipped";
    let outcomes: PageOutcome<R>[];
    try {
      outcomes = await deps.store.write(record, written.map(w => w.change));
    } catch (err) {
      if (removedBooks.has(bookId)) return "skipped";
      const u = entry(bookId);
      for (const { pg, change } of written) {
        if (isRemoved(pg)) continue;
        if (!change.ifCurrent) edited.add(pg);
        if (!u.pages.includes(pg)) u.pages.push(pg);
      }
      if (record) u.book = record;
      deps.failed(err);
      deps.changed(bookId);
      return "unsaved";
    }
    const superseded = written.filter(({ pg }, i) => !settle(pg, outcomes[i])).map(w => w.pg);
    // Writes for a book run in order, so a stored record is never older than an unsaved one.
    if (forget(bookId, written.map(w => w.pg), !!record)) deps.changed(bookId);
    // A book record carries its own place; anything else that can be stored takes the waiting one along.
    const place = places.get(bookId);
    if (record) places.delete(bookId);
    else if (place) await storePlace(bookId, place).catch(deps.failed);
    return asked.some(pg => superseded.includes(pg)) ? "superseded" : "saved";
  }

  /** Tell what became of a page. Returns whether it was stored. */
  function settle(pg: P, outcome: PageOutcome<R>): boolean {
    // An adult who has changed the page here meanwhile keeps seeing that change, which its own save stores.
    if ("newer" in outcome) { if (!edited.has(pg)) deps.superseded(pg, outcome.newer); return false; }
    deps.saved(pg, outcome.page);
    return true;
  }

  const savePage = (pg: P, edit: boolean): Promise<SaveResult> => {
    const bookId = pg.bookId;
    if (!bookId || !pg.id || isRemoved(pg) || removedBooks.has(bookId)) return Promise.resolve("skipped");
    if (edit) edited.add(pg);
    return queued(bookId, () => write(bookId, null, [pg]));
  };

  async function storePlace(bookId: string, place: Place, checked?: P) {
    const newer = await deps.store.keepPlace(bookId, place, checked);
    places.delete(bookId);
    return newer;
  }

  return {
    save: pg => savePage(pg, true),
    saveResult: pg => savePage(pg, false),
    restart(pg, change, current) {
      const bookId = pg.bookId;
      if (!bookId) return Promise.resolve("skipped");
      return queued(bookId, async () => {
        if (unsaved.has(bookId)) await write(bookId, null, []);
        if (unsaved.has(bookId)) return "unsaved";
        const blocked = () => isRemoved(pg) || removedBooks.has(bookId) || !current();
        if (blocked()) return "skipped";
        const base = pg.revision, page = await deps.encode({ ...pg, ...change }, bookId);
        if (page === null || blocked()) return "skipped";
        let outcome: PageOutcome<R>;
        try { [outcome] = await deps.store.write(null, [{ page, base, ifCurrent: true }]); } catch (e) { deps.failed(e); return "unsaved"; }
        const applies = current();
        if (applies && "page" in outcome) Object.assign(pg, change);
        if (!settle(pg, outcome)) return "superseded";
        if (applies) return "saved";
        // Changed here meanwhile: the page as it is now takes the place of the restart just stored.
        edited.add(pg);
        await write(bookId, null, [pg]);
        return "skipped";
      });
    },
    saveBook(book, pages = []) {
      if (removedBooks.has(book.id)) return Promise.resolve("skipped");
      const snapshot = { ...book, pageIds: [...book.pageIds] };
      for (const pg of pages) edited.add(pg);
      return queued(book.id, () => write(book.id, snapshot, pages));
    },
    keepPlace(bookId, place, check) {
      return queued(bookId, async () => {
        if (removedBooks.has(bookId)) return undefined;
        if (unsaved.has(bookId)) await write(bookId, null, []);
        places.set(bookId, place);
        if (unsaved.has(bookId)) throw new Error("The book has changes that could not be saved");
        const pg = check?.current() ? check.pg : undefined;
        const newer = await storePlace(bookId, place, pg);
        if (pg && newer === undefined && check?.current()) pg.checked = true;
        return newer;
      });
    },
    retry(bookId) {
      return queued(bookId, () => write(bookId, null, []));
    },
    remove(pg) {
      if (!pg.id) return Promise.resolve();
      const id = pg.id, bookId = pg.bookId;
      removedPages.add(id); edited.delete(pg);
      if (bookId && forget(bookId, [pg], false)) deps.changed(bookId);
      const del = () => deps.store.remove([id]).catch(deps.failed);
      return bookId ? queued(bookId, del) : del();
    },
    removeBook(book, pages) {
      removedBooks.add(book.id);
      const ids = new Set(book.pageIds);
      for (const pg of [...pages, ...(unsaved.get(book.id)?.pages ?? [])]) if (pg.id) { ids.add(pg.id); removedPages.add(pg.id); }
      if (unsaved.delete(book.id)) deps.changed(book.id);
      return queued(book.id, () => deps.store.remove([...ids], book.id).catch(deps.failed));
    },
    isRemoved,
    isUnsaved: pg => !!pg.bookId && !!unsaved.get(pg.bookId)?.pages.includes(pg),
    unsaved: bookId => {
      const e = unsaved.get(bookId);
      return e && { book: e.book, pages: [...e.pages] };
    },
    unsavedBookIds: () => [...unsaved.keys()],
    hasUnsaved: () => unsaved.size > 0,
  };
}
