// The library: books and pages kept on this device, and what has not reached device storage yet.
//
// Every write for a book is one transaction that also carries the book's unsaved pages and, if it
// is unsaved, its book record. So a later successful save of a book saves what failed before, and a
// book record is never stored without the pages it lists. Writes for one book run one after
// another, in the order they were asked for. Deletion wins: a deleted page or book is never written
// again, not even by a save that was already waiting. A book is deleted only once the device has confirmed
// it; until then everything of it is kept, because it may have to stay.
//
// Another tab may have the same book open. A page is stored with the revision it was made from, so that
// storage can keep a check that tab has put on the same text (`DB.saveBook`). A page that is to be read
// in another language and every recognition result (`saveResult`) are stored only on that revision: a page
// changed or deleted elsewhere wins. An adult's own change is stored in any case.
//
// Where a book was left and that a page was checked are no content: they are put on the stored records as
// they are now (`keepPlace`), so they never bring back what another tab has changed or deleted since.
// Nor does a book record move a stored book to another page: only a change that itself goes to a page brings
// that place (`saveBook`), or one the device has refused before.
//
// What was asked for and is not settled yet is outstanding work, held per book until storage has answered:
// it can still be lost with the tab. Leaving and reopening a book meanwhile therefore goes on with it (`held`):
// with the latest book record asked for, because that is what the device will hold in the end, and with the
// same page objects, but only while the device holds nothing newer from another tab. That something is still to
// be done to a page, a check for example, says nothing about whose text is the latest.
//
// A page whose latest write failed is an unsaved page (GLOSSARY.md). It stays in memory for the
// session, attached to its book, until a later write of that book succeeds or it is deleted.

import { type PageChange, type PageOutcome, revisionOf } from "./db";

/** "superseded": the page is newer or deleted on the device, so what recognition did to it was not stored. */
export type SaveResult = "saved" | "unsaved" | "skipped" | "superseded";

/** Where a book was left, and when. The pages shown become its page list only if the stored book has none (older versions). */
export interface Place { pageId: string; updated: number; pageIds?: string[] }

/** Device storage, as the library uses it. */
export interface LibraryStore<P, B, R> {
  /** Store the page records and, if given, the book record and the place, all in one transaction. Returns what became of each page. */
  write(book: B | null, pages: readonly PageChange<R>[], place?: Place): Promise<PageOutcome<R>[]>;
  /**
   * Put the place, if any, on the stored book and, if given, the check on a stored page this tab knows the latest
   * version of. Returns the newer record that kept the page from being checked, or null if it was deleted.
   */
  keepPlace(bookId: string, place: Place | undefined, checked?: P): Promise<R | null | undefined>;
  /** Delete page records and, if given, the book record: all of them or none. */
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
  /** Work for a book was asked for, or has settled. */
  progress(bookId: string): void;
}

export interface Unsaved<P, B> {
  /** The latest book record that failed to save, or null when the stored one is current. */
  book: B | null;
  /** Unsaved pages, in the order they first failed. */
  pages: P[];
}

/** What of a book is unsaved or still on its way. */
export interface Held<P, B> {
  /** The latest book record asked for, or null when the stored one is current. */
  book: B | null;
  pages: P[];
}

export interface Library<P, B, R> {
  /** Save an adult's change to a page of its book (`bookId`). */
  save(pg: P): Promise<SaveResult>;
  /** Save a page that waits for a new recognition, or its result, unless the stored page is a newer one. */
  saveResult(pg: P): Promise<SaveResult>;
  /** Save the book record as it is now, together with the given pages and, if the change went to a page, that place. */
  saveBook(book: B, pages?: readonly P[], place?: Place): Promise<SaveResult>;
  /**
   * Save where a book was left and, if given, that a page was checked, after everything still unsaved of the
   * book. The page counts as checked once that is stored, and only while `current` says it is what the adult
   * saw. Rejects when nothing could be stored: a later save then stores the place, but never the check.
   */
  keepPlace(bookId: string, place: Place, check?: { pg: P; current(): boolean }): Promise<R | null | undefined>;
  /** Try once more to save a book's unsaved pages and record. */
  retry(bookId: string): Promise<SaveResult>;
  remove(pg: P): Promise<void>;
  /** Delete a book with these pages. Rejects when the device refuses: then everything stays as it was. */
  removeBook(book: B, pages: readonly P[]): Promise<void>;
  isRemoved(pg: { id?: string }): boolean;
  isUnsaved(pg: P): boolean;
  /** What of a book has not been saved, or undefined when everything is saved. */
  unsaved(bookId: string): Unsaved<P, B> | undefined;
  unsavedBookIds(): string[];
  /** Whether anything would be lost with this tab: unsaved, or still on its way. A place alone does not count. */
  hasUnsaved(): boolean;
  /**
   * What of a book is not settled yet, or undefined when the device has everything. With the page records
   * stored now: only pages none of them is newer than, or which failed to save. A page the device has lost
   * was deleted in another tab.
   */
  held(bookId: string, stored?: readonly PageLike[]): Held<P, B> | undefined;
  /** The latest records of all books whose record the device does not hold yet. */
  heldBooks(): B[];
  /** Whether work for a book is on its way: a check among it, only other work, or none. */
  saving(bookId: string): "check" | "other" | null;
}

interface PageLike { id?: string; bookId?: string | null; checked?: boolean; revision?: string }
interface BookLike { id: string; pageIds: string[] }

export function createLibrary<P extends PageLike, B extends BookLike, R>(deps: LibraryDeps<P, B, R>): Library<P, B, R> {
  interface Work { book?: B; pages: readonly P[]; check?: boolean }
  const unsaved = new Map<string, Unsaved<P, B>>();
  const removedPages = new Set<string>();
  const removedBooks = new Set<string>();
  const queues = new Map<string, Promise<unknown>>();
  /** Per book, the work that has not settled yet, in the order it was asked for. */
  const outstanding = new Map<string, Set<Work>>();
  /** Per book, the latest place that is not stored yet. */
  const places = new Map<string, Place>();
  /** Pages with an adult's change that is not stored yet; weak, so that a deleted book's photos can go. */
  const edited = new WeakSet<P>();

  const isRemoved = (pg: { id?: string }) => !!pg.id && removedPages.has(pg.id);

  /** Run after everything already asked for this book. */
  function queued<T>(bookId: string, job: () => Promise<T>): Promise<T> {
    const next = (queues.get(bookId) ?? Promise.resolve()).then(job);
    const tail = next.catch(() => {});
    queues.set(bookId, tail);
    tail.then(() => { if (queues.get(bookId) === tail) queues.delete(bookId); });
    return next;
  }

  /** Run like `queued`, and hold what it is about until it has settled. A failed write is unsaved by then. */
  function tracked<T>(bookId: string, work: Work, job: () => Promise<T>): Promise<T> {
    const all = outstanding.get(bookId) ?? new Set();
    outstanding.set(bookId, all.add(work));
    const settled = queued(bookId, job).finally(() => {
      all.delete(work);
      if (!all.size && outstanding.get(bookId) === all) outstanding.delete(bookId);
      deps.progress(bookId);
    });
    // Told only once it is under way: an error in showing it must not keep the work from being stored.
    try { deps.progress(bookId); } catch (e) { settled.catch(() => {}); return Promise.reject(e); }
    return settled;
  }

  function held(bookId: string, stored?: readonly PageLike[]): Held<P, B> | undefined {
    const failed = unsaved.get(bookId), work = [...(outstanding.get(bookId) ?? [])];
    // Later work is newer, and all of it is newer than what failed before.
    const book = work.reduce((latest, w) => w.book ?? latest, failed?.book ?? null);
    const pages = [...new Set([...(failed?.pages ?? []), ...work.flatMap(w => w.pages)])]
      .filter(p => !isRemoved(p) && (!stored || failed?.pages.includes(p) || revisionOf(stored.find(r => r.id === p.id)) === p.revision));
    return book || pages.length ? { book, pages } : undefined;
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

  async function write(bookId: string, book: B | null, asked: readonly P[], place = places.get(bookId)): Promise<SaveResult> {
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
    // Pages may have been deleted while their records were being made.
    const written = encoded.filter(({ pg }) => !isRemoved(pg));
    if (!record && !written.length) return "skipped";
    let outcomes: PageOutcome<R>[];
    try {
      outcomes = await deps.store.write(record, written.map(w => w.change), place);
    } catch (err) {
      const u = entry(bookId);
      for (const { pg, change } of written) {
        if (isRemoved(pg)) continue;
        if (!change.ifCurrent) edited.add(pg);
        if (!u.pages.includes(pg)) u.pages.push(pg);
      }
      if (record) u.book = record;
      if (place) places.set(bookId, place);
      deps.failed(err);
      deps.changed(bookId);
      return "unsaved";
    }
    const superseded = written.filter(({ pg }, i) => !settle(pg, outcomes[i])).map(w => w.pg);
    // Writes for a book run in order, so a stored record is never older than an unsaved one.
    if (forget(bookId, written.map(w => w.pg), !!record)) deps.changed(bookId);
    // A book record takes the place along; after anything else that can be stored, the waiting one follows.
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
    return tracked(bookId, { pages: [pg] }, () => write(bookId, null, [pg]));
  };

  async function storePlace(bookId: string, place: Place | undefined, checked?: P) {
    const newer = await deps.store.keepPlace(bookId, place, checked);
    places.delete(bookId);
    return newer;
  }

  return {
    save: pg => savePage(pg, true),
    saveResult: pg => savePage(pg, false),
    saveBook(book, pages = [], place) {
      if (removedBooks.has(book.id)) return Promise.resolve("skipped");
      const snapshot = { ...book, pageIds: [...book.pageIds] };
      for (const pg of pages) edited.add(pg);
      return tracked(book.id, { book: snapshot, pages: [...pages] }, () => write(book.id, snapshot, pages, place));
    },
    keepPlace(bookId, place, check) {
      const job = async () => {
        if (removedBooks.has(bookId)) return undefined;
        places.set(bookId, place);
        if (unsaved.has(bookId)) await write(bookId, null, []);
        if (unsaved.has(bookId)) throw new Error("The book has changes that could not be saved");
        const pg = check?.current() ? check.pg : undefined;
        // The place may be stored already, with what failed before. Not again: another tab may have moved on.
        const waiting = places.get(bookId);
        if (!waiting && !pg) return undefined;
        const newer = await storePlace(bookId, waiting, pg);
        if (pg && newer === undefined && check?.current()) pg.checked = true;
        return newer;
      };
      return check && !removedBooks.has(bookId) ? tracked(bookId, { pages: [check.pg], check: true }, job) : queued(bookId, job);
    },
    retry(bookId) {
      return queued(bookId, () => write(bookId, null, []));
    },
    remove(pg) {
      if (!pg.id) return Promise.resolve();
      const id = pg.id, bookId = pg.bookId;
      removedPages.add(id);
      if (bookId && forget(bookId, [pg], false)) deps.changed(bookId);
      const del = () => deps.store.remove([id]).catch(deps.failed);
      return bookId ? queued(bookId, del) : del();
    },
    removeBook(book, pages) {
      const bookId = book.id, known = [...book.pageIds, ...pages.map(pg => pg.id)];
      return queued(bookId, async () => {
        const ids = [...new Set([...known, ...(unsaved.get(bookId)?.pages ?? []).map(pg => pg.id)])].filter(id => id !== undefined);
        await deps.store.remove(ids, bookId);
        removedBooks.add(bookId); outstanding.delete(bookId); places.delete(bookId);
        for (const id of ids) removedPages.add(id);
        if (unsaved.delete(bookId)) deps.changed(bookId);
      });
    },
    isRemoved,
    isUnsaved: pg => !!pg.bookId && !!unsaved.get(pg.bookId)?.pages.includes(pg),
    unsaved: bookId => {
      const e = unsaved.get(bookId);
      return e && { book: e.book, pages: [...e.pages] };
    },
    unsavedBookIds: () => [...unsaved.keys()],
    hasUnsaved: () => unsaved.size > 0 || outstanding.size > 0,
    held,
    heldBooks: () => [...new Set([...unsaved.keys(), ...outstanding.keys()])].flatMap(id => held(id)?.book ?? []),
    saving(bookId) {
      const work = outstanding.get(bookId);
      return !work ? null : [...work].some(w => w.check) ? "check" : "other";
    },
  };
}
